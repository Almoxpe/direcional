/**
 * sync.js — fila de operações offline e sincronização automática.
 *
 * Ciclo de uma operação:
 *   PENDENTE → ENVIANDO → CONFIRMADO        (servidor gravou, ou já tinha gravado: DUPLICADO)
 *                       → CONFLITO          (registro mudou no servidor; aguarda decisão do usuário)
 *                       → ERRO              (recusada pelo servidor: validação/permissão)
 *                       → PENDENTE          (falha de rede/temporária; nova tentativa com a MESMA chave)
 *   CONFLITO → REAPLICADA (gera nova operação sobre a versão atual) | DESCARTADA
 *
 * A chave de idempotência é criada junto com a operação e nunca muda, então
 * reenviar após queda de conexão não cria registros duplicados no servidor.
 */
import { CONFIG } from './config.js';
import { db, ENTIDADES } from './db.js';
import { chamar, conexao } from './api.js';
import { auth } from './auth.js';

/** Tipo de operação → entidade local afetada. Módulos futuros acrescentam aqui. */
export const TIPOS = {
  'obra.salvar': 'OBRAS',
  'usuario.salvar': 'USUARIOS',
  'vinculo.salvar': 'USUARIO_OBRA',
  'modulo.salvar': 'MODULOS',
  'parametro.salvar': 'PARAMETROS',
  'sync.descarte': null
};
export function registrarTipo(tipo, entidade) { TIPOS[tipo] = entidade; }

/**
 * Aplicadores locais: para operações que mexem em várias entidades (ex. liberação),
 * o módulo informa como refletir a operação na cópia local enquanto ela não sobe.
 * A função recebe a operação e um objeto `local` com put/get/criar, que guarda o estado
 * anterior de cada registro para desfazer se o servidor recusar.
 */
const APLICADORES = {};
export function registrarAplicador(tipo, fn) { APLICADORES[tipo] = fn; }

function registradorLocal() {
  const locais = [];
  const vistos = new Set();
  const guardar = async (entidade, id) => {
    const k = entidade + ':' + id;
    if (vistos.has(k)) return;
    vistos.add(k);
    locais.push({ entidade, id, antes: (await db.get(entidade, id)) || null });
  };
  return {
    locais,
    get: (entidade, id) => db.get(entidade, id),
    async put(entidade, registro) {
      await guardar(entidade, registro.id);
      const atual = await db.get(entidade, registro.id);
      await db.put(entidade, { ...(atual || {}), ...registro, _pendente: true });
    }
  };
}

const ESPERAS_MS = [5000, 30000, 120000, 600000];
const ouvintes = new Set();
let sincronizando = null;
let repetir = false; // pedido de sincronização chegou durante outra (8.2.6)
const SYNC_INTERVALO_VISIVEL_MS = 20000;
let seqLocal = 0;

const ouvintesStatus = new Set(); // cabeçalho e tela de sincronização: querem saber também do início e do fim
let mudouNaSync = false;
/**
 * Avisa as telas. dados=false: só mudou o estado (começou/terminou uma sincronização sem novidades); as telas
 * de conteúdo não se redesenham, para não apagar o que a pessoa está preenchendo (8.2.6: sincroniza a cada 20 s).
 */
function emitir(dados = true) {
  if (dados && sincronizando) mudouNaSync = true;
  ouvintesStatus.forEach((f) => f());
  if (dados) ouvintes.forEach((f) => f());
}

/** Desfaz as alterações otimistas de uma operação (estado anterior de cada registro tocado). */
async function desfazerLocais(o, manterIds = new Set()) {
  for (const l of (o.locais || []).slice().reverse()) {
    if (manterIds.has(l.entidade + ':' + l.id)) continue;
    if (l.antes) await db.put(l.entidade, l.antes); else await db.remover(l.entidade, l.id);
  }
}

function avisar(texto) {
  if (texto) window.dispatchEvent(new CustomEvent('sync-aviso', { detail: texto }));
}

export const sync = {
  ouvir(f) { ouvintes.add(f); return () => ouvintes.delete(f); },
  /** Como ouvir, mas também no início e no fim de cada sincronização (indicadores de estado). */
  ouvirStatus(f) { ouvintesStatus.add(f); return () => ouvintesStatus.delete(f); },
  get emAndamento() { return !!sincronizando; },

  /**
   * Registra uma operação na fila e aplica o resultado esperado na cópia local.
   * @param {string} tipo       ex. 'obra.salvar'
   * @param {object} payload    dados (deve conter id do registro)
   * @param {object} opcoes     { obra_id, versao_base, descricao }
   */
  async enfileirar(tipo, payload, opcoes = {}) {
    if (!(tipo in TIPOS)) throw new Error('Tipo de operação não registrado: ' + tipo);
    const usuario = auth.usuario;
    const op = {
      id: crypto.randomUUID(),
      idempotency_key: crypto.randomUUID(),
      tipo,
      entidade: TIPOS[tipo],
      payload,
      obra_id: opcoes.obra_id || '',
      versao_base: opcoes.versao_base ?? null,
      descricao: opcoes.descricao || tipo,
      usuario_id: usuario?.id,
      usuario_email: usuario?.email,
      criado_local_em: new Date().toISOString(),
      seq: Date.now() * 1000 + (seqLocal++ % 1000),
      status: 'PENDENTE',
      tentativas: 0,
      proxima_tentativa: 0,
      enviado_em: null,
      confirmado_em: null,
      erro: null
    };
    const local = registradorLocal();
    if (APLICADORES[tipo]) await APLICADORES[tipo](op, local);
    else if (op.entidade && payload?.id) await local.put(op.entidade, payload);
    op.locais = local.locais;
    await db.put('fila', op);
    emitir();
    // já sincronizando: roda de novo logo depois, para a operação nova não esperar o próximo ciclo (8.2.6)
    if (sincronizando) repetir = true;
    if (conexao.online) sync.sincronizar().catch(() => {});
    return op;
  },

  async fila() {
    const todas = await db.todos('fila');
    return todas.sort((a, b) => b.seq - a.seq);
  },

  async contadores() {
    const f = await db.todos('fila');
    const uid = auth.usuario?.id;
    const c = { PENDENTE: 0, ENVIANDO: 0, CONFIRMADO: 0, CONFLITO: 0, ERRO: 0, outros_usuarios: 0, arquivos: 0 };
    (await db.porIndice('arquivos', 'status', 'PENDENTE')).forEach((a) => { if (!uid || a.usuario_id === uid) c.arquivos++; });
    f.forEach((o) => {
      if (uid && o.usuario_id !== uid) { if (['PENDENTE', 'ENVIANDO'].includes(o.status)) c.outros_usuarios++; return; }
      if (o.status in c) c[o.status]++;
    });
    c.aguardando = c.PENDENTE + c.ENVIANDO;
    return c;
  },

  /** Ao abrir o app: operações que ficaram "ENVIANDO" voltam a PENDENTE (seguro pela idempotência). */
  async recuperar() {
    const enviando = await db.porIndice('fila', 'status', 'ENVIANDO');
    for (const o of enviando) await db.put('fila', { ...o, status: 'PENDENTE', proxima_tentativa: 0 });
    // limpeza de confirmadas antigas (mantém o histórico recente no aparelho)
    const limite = Date.now() - CONFIG.RETER_CONFIRMADAS_DIAS * 86400000;
    const confirmadas = await db.porIndice('fila', 'status', 'CONFIRMADO');
    for (const o of confirmadas) if (new Date(o.confirmado_em).getTime() < limite) await db.remover('fila', o.id);
    // fotos já enviadas ficam 7 dias no aparelho (consulta offline) e depois são apagadas
    const enviados = await db.porIndice('arquivos', 'status', 'ENVIADO');
    for (const a of enviados) if (new Date(a.enviado_em).getTime() < Date.now() - 7 * 86400000) await db.remover('arquivos', a.id);
  },

  /** Envia a fila e depois baixa as alterações do servidor. */
  sincronizar({ forcar = false } = {}) {
    if (sincronizando) return sincronizando;
    sincronizando = (async () => {
      // espera um tique: sem isso, uma saída imediata (sem sessão, PIN a trocar, offline) terminaria antes de
      // "sincronizando" receber a promessa e o app ficaria preso como "sincronizando" para sempre (8.2.6)
      await null;
      try {
        mudouNaSync = false;
        emitir(false);
        // PIN provisório: o servidor recusa a carga até a troca; não insiste (a tela do PIN não é redesenhada)
        if (!auth.sessao || auth.sessao.pin_trocar || !navigator.onLine) return { enviado: 0 };
        await auth.renovarSeNecessario();
        const enviado = await sync.enviarFila(forcar);
        await sync.baixar();
        await db.meta('ultima_sync', new Date().toISOString());
        return { enviado };
      } catch (e) {
        // falha de rede/servidor: tenta de novo em 10 s (além do ciclo normal de 60 s)
        if (e?.codigo !== 'NAO_AUTENTICADO') {
          clearTimeout(sync._retry);
          sync._retry = setTimeout(() => { if (navigator.onLine) sync.sincronizar().catch(() => {}); }, 10000);
        }
        throw e;
      } finally {
        sincronizando = null;
        const houve = mudouNaSync;
        mudouNaSync = false;
        emitir(houve);
        if (repetir) { repetir = false; if (navigator.onLine) sync.sincronizar().catch(() => {}); }
      }
    })();
    return sincronizando;
  },

  /** Sincroniza com o estado atual (ex.: logo após o login): se já houver uma em andamento, espera e roda outra. */
  async sincronizarAgora() {
    if (sincronizando) {
      repetir = true;
      try { await sincronizando; } catch (e) { /* a próxima tenta de novo */ }
      if (sincronizando) return sincronizando;
    }
    return sync.sincronizar();
  },

  /** Guarda uma foto/assinatura no aparelho para envio (antes das operações que a usam). */
  async guardarArquivo(arq) {
    const reg = { ...arq, status: 'PENDENTE', usuario_id: auth.usuario?.id, criado_local_em: new Date().toISOString(), tentativas: 0 };
    await db.put('arquivos', reg);
    emitir();
    return reg;
  },

  /** Envia as fotos pendentes, uma a uma. Falha de rede interrompe; recusa definitiva marca ERRO. */
  async enviarArquivos() {
    const uid = auth.usuario.id;
    const pend = (await db.porIndice('arquivos', 'status', 'PENDENTE')).filter((a) => a.usuario_id === uid)
      .sort((a, b) => (a.criado_local_em < b.criado_local_em ? -1 : 1));
    for (const a of pend) {
      try {
        // cada módulo indica a ação que recebe as suas fotos (padrão: Ferramentaria)
        await chamar(a.acao || 'arq.enviar', { id: a.id, obra_id: a.obra_id, tipo: a.tipo, mime: a.mime, base64: a.base64,
          funcionario_id: a.funcionario_id || '', equipamento_id: a.equipamento_id || '', sobra_id: a.sobra_id || '', maquina_id: a.maquina_id || '', conteiner_id: a.conteiner_id || '', contrato_id: a.contrato_id || '', cacamba_id: a.cacamba_id || '', retirada_id: a.retirada_id || '', medicao_id: a.medicao_id || '', avaliacao_id: a.avaliacao_id || '', membro_id: a.membro_id || '', nome: a.nome || '',
          latitude: a.latitude ?? '', longitude: a.longitude ?? '', capturado_em: a.capturado_em || a.criado_local_em });
        await db.put('arquivos', { ...a, status: 'ENVIADO', enviado_em: new Date().toISOString(), erro: null });
      } catch (e) {
        if (e.rede || e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'OCUPADO' || e.codigo === 'INTERNO') throw e;
        await db.put('arquivos', { ...a, status: 'ERRO', erro: e.message });
      }
      emitir();
    }
  },

  async enviarFila(forcar) {
    const uid = auth.usuario.id;
    let total = 0;
    try {
      await sync.enviarArquivos();
    } catch (e) {
      sync.agendarNovaTentativa();
      if (e.codigo === 'NAO_AUTENTICADO') return 0;
      throw e;
    }
    for (;;) {
      const agora = Date.now();
      const prontas = (await db.porIndice('fila', 'status', 'PENDENTE'))
        .filter((o) => o.usuario_id === uid && (forcar || o.proxima_tentativa <= agora))
        .sort((a, b) => a.seq - b.seq)
        .slice(0, CONFIG.SYNC_LOTE);
      if (!prontas.length) return total;
      for (const o of prontas) await db.put('fila', { ...o, status: 'ENVIANDO', enviado_em: new Date().toISOString() });
      emitir();
      let resp;
      try {
        resp = await chamar('sync.enviar', {
          operacoes: prontas.map((o) => ({ id: o.id, idempotency_key: o.idempotency_key, tipo: o.tipo, payload: o.payload,
            obra_id: o.obra_id, versao_base: o.versao_base, criado_local_em: o.criado_local_em }))
        });
      } catch (e) {
        // rede/servidor indisponível: volta para a fila, mesma chave, com espera crescente
        for (const o of prontas) await sync.adiar(o, e.message);
        sync.agendarNovaTentativa();
        emitir();
        if (e.codigo === 'NAO_AUTENTICADO') return total;
        throw e;
      }
      for (const r of resp.resultados) {
        const o = prontas.find((x) => x.idempotency_key === r.idempotency_key);
        if (o) await sync.aplicarResultado(o, r);
      }
      total += prontas.length;
      emitir();
    }
  },

  async adiar(o, mensagem) {
    const t = (o.tentativas || 0) + 1;
    await db.put('fila', { ...o, status: 'PENDENTE', tentativas: t,
      proxima_tentativa: Date.now() + ESPERAS_MS[Math.min(t - 1, ESPERAS_MS.length - 1)], erro: mensagem });
  },

  async aplicarResultado(o, r) {
    if (r.resultado === 'OK' || r.resultado === 'DUPLICADO') {
      await db.put('fila', { ...o, status: 'CONFIRMADO', confirmado_em: r.confirmado_em || new Date().toISOString(),
        resultado: r.resultado, erro: null, registro_servidor: r.registro || null, aviso: r.aviso || null });
      // troca a versão otimista pela do servidor (registros criados no aparelho com outro id são removidos)
      const doServidor = new Set();
      if (r.registro && r.entidade) doServidor.add(r.entidade + ':' + r.registro.id);
      for (const [ent, lista] of Object.entries(r.entidades || {})) for (const x of lista) doServidor.add(ent + ':' + x.id);
      for (const l of o.locais || []) {
        if (!l.antes && !doServidor.has(l.entidade + ':' + l.id) && ENTIDADES.includes(l.entidade)) await db.remover(l.entidade, l.id);
      }
      for (const [ent, lista] of Object.entries(r.entidades || {})) if (ENTIDADES.includes(ent)) await db.putVarios(ent, lista);
      if (r.registro && r.entidade && ENTIDADES.includes(r.entidade)) await db.put(r.entidade, r.registro);
      else if (r.registro && o.entidade && !r.entidade) await db.put(o.entidade, r.registro);
      if (r.resultado === 'OK') avisar(r.aviso);
      if (r.resultado === 'DUPLICADO' && o.locais?.length) await db.meta('desde', null);
    } else if (r.resultado === 'CONFLITO') {
      await db.put('fila', { ...o, status: 'CONFLITO', erro: r.erro?.mensagem, registro_servidor: r.registro || null });
      await desfazerLocais(o);
      const entConf = r.entidade || o.entidade;
      if (r.registro && entConf && ENTIDADES.includes(entConf)) await db.put(entConf, r.registro); // restaura a versão do servidor
    } else if (r.resultado === 'TEMPORARIO') {
      await sync.adiar(o, r.erro?.mensagem);
      sync.agendarNovaTentativa();
    } else {
      await db.put('fila', { ...o, status: 'ERRO', erro: r.erro?.mensagem || 'Recusada pelo servidor', erro_codigo: r.erro?.codigo });
      await sync.reverterLocal(o);
    }
  },

  /** Desfaz a alteração otimista de uma operação que não foi aceita. */
  async reverterLocal(o) {
    if (o.locais) { await desfazerLocais(o); await db.meta('desde', null); return; }
    if (!o.entidade) return;
    const reg = await db.get(o.entidade, o.payload.id);
    if (reg && reg._pendente && !o.versao_base) await db.remover(o.entidade, o.payload.id); // criação recusada
    await db.meta('desde', null); // força recarga completa na próxima baixa
  },

  /** Baixa do servidor só o que mudou desde a última vez, por entidade. */
  async baixar() {
    const desde = (await db.meta('desde')) || {};
    const r = await chamar('dados.carregar', { desde });
    const pendentes = new Set();
    (await db.todos('fila')).filter((o) => ['PENDENTE', 'ENVIANDO'].includes(o.status)).forEach((o) => {
      pendentes.add(o.entidade + ':' + o.payload?.id);
      (o.locais || []).forEach((l) => pendentes.add(l.entidade + ':' + l.id));
    });
    let recebeu = false;
    for (const ent of ENTIDADES) {
      const lista = r.entidades[ent];
      if (!lista) continue;
      if (lista.length) recebeu = true;
      // não sobrescreve registros com alteração local ainda não enviada
      await db.putVarios(ent, lista.filter((x) => !pendentes.has(ent + ':' + x.id)));
      desde[ent] = r.servidor_agora;
    }
    // carga completa e bem-sucedida: o servidor pula os módulos que não mudaram desde esta hora (8.2.6)
    desde._geral = r.servidor_agora;
    // remove da cópia local obras que deixaram de ser autorizadas
    if (!auth.tem('obras.editar')) {
      const obras = await db.todos('OBRAS');
      for (const o of obras) if (!r.obras_permitidas.includes(o.id)) { await db.remover('OBRAS', o.id); recebeu = true; }
    }
    await db.meta('desde', desde);
    if (auth.sessao) await auth.atualizar({ obras: r.obras_permitidas });
    emitir(recebeu);
  },

  /** Conflito: reaplica a alteração do usuário sobre a versão atual do servidor (nova operação, nova chave). */
  async reaplicar(opId) {
    const o = await db.get('fila', opId);
    const atual = o.entidade ? await db.get(o.entidade, o.payload.id) : null;
    const nova = await sync.enfileirar(o.tipo, o.payload, { obra_id: o.obra_id, versao_base: atual?.versao ?? null,
      descricao: o.descricao + ' (reaplicada)' });
    await db.put('fila', { ...o, status: 'REAPLICADA', resolvido_em: new Date().toISOString(), nova_operacao: nova.id });
    emitir();
    return nova;
  },

  /** Conflito: descarta a alteração local. O original fica guardado e o descarte vai para a auditoria. */
  async descartar(opId) {
    const o = await db.get('fila', opId);
    await db.put('fila', { ...o, status: 'DESCARTADA', resolvido_em: new Date().toISOString() });
    await sync.enfileirar('sync.descarte', { id: crypto.randomUUID(), entidade: o.entidade, entidade_id: o.payload?.id,
      operacao_descartada: { tipo: o.tipo, payload: o.payload, criado_local_em: o.criado_local_em } },
    { obra_id: o.obra_id, descricao: 'Descarte de conflito' });
    emitir();
  },

  /** Agenda uma nova tentativa para quando vencer a menor espera da fila. */
  async agendarNovaTentativa() {
    clearTimeout(sync._timer);
    const pend = await db.porIndice('fila', 'status', 'PENDENTE');
    if (!pend.length) return;
    const quando = Math.min(...pend.map((o) => o.proxima_tentativa || 0));
    sync._timer = setTimeout(() => { if (navigator.onLine) sync.sincronizar().catch(() => {}); },
      Math.max(1000, quando - Date.now()));
  },

  iniciarAutomatico() {
    window.addEventListener('online', () => { conexao.definir(true); sync.sincronizar({ forcar: true }).catch(() => {}); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) sync.sincronizar().catch(() => {});
    });
    // 8.2.6: com a tela aberta, confere a cada 20 s (a consulta sem mudanças é leve); em segundo plano, no ciclo normal
    let ultimo = Date.now();
    setInterval(() => {
      if (!navigator.onLine) return;
      const visivel = document.visibilityState === 'visible';
      if (!visivel && Date.now() - ultimo < CONFIG.SYNC_INTERVALO_MS) return;
      ultimo = Date.now();
      sync.sincronizar().catch(() => {});
    }, SYNC_INTERVALO_VISIVEL_MS);
  }
};
