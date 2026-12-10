/**
 * Reobra — utilitários compartilhados pelas telas do módulo: dados locais, permissões por obra,
 * rótulos de situação, formatação de quantidades e valores, prazo da BUILD (mesma regra do servidor)
 * e o carrinho de pedido (guardado no aparelho).
 */
import { h, icone, selo, modal, toast, vazio, dataHora } from '../../core/ui.js';
import { db } from '../../core/db.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';

export const STATUS = {
  AGUARDANDO_APROVACAO: { nome: 'Aguardando aprovação', tipo: 'alerta' },
  AGUARDANDO_ORIGEM: { nome: 'Aguardando aprovação da obra de origem', tipo: 'alerta' },
  APROVADA: { nome: 'Aprovada – aguardando BUILD', tipo: 'info' },
  REPROVADA: { nome: 'Reprovada', tipo: 'erro' },
  TRANSFERIDA: { nome: 'Transferida – aguardando recebimento', tipo: 'info' },
  RECEBIDA: { nome: 'Recebida', tipo: 'ok' },
  CANCELADA: { nome: 'Cancelada', tipo: 'neutro' }
};
export const SIT_SOBRA = {
  DISPONIVEL: { nome: 'Disponível', tipo: 'ok' },
  RESERVADA: { nome: 'Reservada', tipo: 'alerta' },
  ESGOTADA: { nome: 'Esgotada', tipo: 'neutro' },
  RETIRADA: { nome: 'Retirada do catálogo', tipo: 'neutro' }
};
export const ABERTAS = ['AGUARDANDO_APROVACAO', 'AGUARDANDO_ORIGEM', 'APROVADA', 'TRANSFERIDA'];

export const seloStatus = (s) => selo(STATUS[s]?.nome || s, STATUS[s]?.tipo || 'neutro');
export const seloSobra = (s) => { const k = situacaoSobra(s); return selo(SIT_SOBRA[k].nome, SIT_SOBRA[k].tipo); };
export const pendente = (r) => (r?._pendente ? selo('Aguardando sincronização', 'alerta') : null);
export const rotulo = (s) => (s ? (s.codigo_insumo ? s.codigo_insumo + ' – ' : '') + s.descricao : '—');

export function situacaoSobra(s) {
  if (!s.ativo) return 'RETIRADA';
  if (Number(s.qtd_disponivel) > 0) return 'DISPONIVEL';
  if (Number(s.qtd_reservada) > 0) return 'RESERVADA';
  return 'ESGOTADA';
}

/* ---------------- números ---------------- */
export const arred = (n) => Math.round(Number(n) * 1000) / 1000;
const n = (v) => Number(v) || 0;
export const temValor = (v) => v !== '' && v !== null && v !== undefined && Number(v) > 0;
const fmtN = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const fmtR = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtQtd = (n, u) => fmtN.format(arred(n || 0)) + (u ? ' ' + u : '');
export const moeda = (v) => fmtR.format(Number(v) || 0);

/** Lê quantidade digitada ("2,5" ou "2.5"). Devolve número ou NaN. */
export function lerQtd(txt) {
  const t = String(txt ?? '').trim().replace(/\s/g, '');
  if (!t) return NaN;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  if (!isFinite(n) || n < 0) return NaN;
  return arred(n);
}
export function lerValor(txt) {
  const t = String(txt ?? '').trim().replace(/[R$\s]/g, '');
  if (!t) return '';
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
}

/* ---------------- parâmetros e permissões ---------------- */
export async function parametro(chave, padrao) {
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === chave && x.escopo === 'GLOBAL');
  return p && p.valor !== '' ? p.valor : padrao;
}
export async function unidades() {
  return String(await parametro('REOBRA_UNIDADES', 'UN, M, M², M³, KG, L, SC, CX, PC, BR, RL, TON')).split(',').map((x) => x.trim()).filter(Boolean);
}

/** Permissão do usuário naquela obra (o vínculo pode ter um perfil diferente do padrão). */
export function podeNa(d, perm, obraId) {
  if (auth.tem('*')) return true;
  if (!obraId || obraId === 'REGIONAL') return auth.tem(perm);
  const o = d.obrasR[obraId];
  if (o && Array.isArray(o.minhas_perms) && o.minhas_perms.length) return o.minhas_perms.includes(perm);
  return auth.tem(perm);
}
export const pode = (perm) => auth.tem(perm);

/* ---------------- dados locais ---------------- */
export async function dadosReobra(obraId) {
  const [obras, sobras, sols, itens, insumos, feriados, estoque] = await Promise.all(
    ['REOBRA_OBRAS', 'SOBRAS', 'SOLICITACOES_REOBRA', 'ITENS_REOBRA', 'INSUMOS', 'FERIADOS', 'ESTOQUE_PARADO'].map((t) => db.todos(t)));
  const d = { obraId, sobras, solicitacoes: sols, itens, insumos, feriados };
  d.estoqueTodos = estoque;
  d.obrasR = Object.fromEntries(obras.map((o) => [o.id, o]));
  // 8.2.5: a sobra cadastrada na REOBRA (fora da planilha do BI) também conta no Estoque parado,
  // para o Estoque parado e o Catálogo regional mostrarem o mesmo quantitativo
  const ligadas = new Set(estoque.map((r) => r.sobra_id).filter(Boolean));
  const manuais = sobras.filter((s) => s.ativo && !ligadas.has(s.id) && n(s.qtd_disponivel) + n(s.qtd_reservada) > 0 && d.obrasR[s.obra_id]?.ativo !== false)
    .map((s) => {
      const q = arred(n(s.qtd_disponivel) + n(s.qtd_reservada));
      const vu = n(s.valor_medio);
      return { id: 'sobra:' + s.id, _sobraManual: true, obra_id: s.obra_id, codigo_insumo: s.codigo_insumo || '', descricao: s.descricao, unidade: s.unidade,
        qtd_bi: q, valor_bi: Math.round(q * vu * 100) / 100, valor_unit: vu, data_entrada: String(s.data_cadastro || s.criado_em || '').slice(0, 10),
        presente: true, avaliacao: 'SOBRA_TOTAL', qtd_sobra: q, sobra_id: s.id, avaliado_por_nome: s.responsavel_nome || '', avaliado_em: s.data_cadastro || s.criado_em || '',
        prazo_avaliacao: '', interesses: null, aviso: '' };
    });
  d.estoque = estoque.filter((r) => r.ativo !== false && r.presente !== false).concat(manuais);
  /** Só os itens da planilha do BI (sem as sobras cadastradas). */
  d.estoqueBi = d.estoque.filter((r) => !r._sobraManual);
  d.obra = (id) => d.obrasR[id] || null;
  d.codObra = (id) => d.obrasR[id]?.codigo || '—';
  d.sobra = (id) => sobras.find((s) => s.id === id);
  d.sol = (id) => sols.find((s) => s.id === id);
  d.itensDe = (solId) => itens.filter((i) => i.solicitacao_id === solId);
  d.regional = obraId === 'REGIONAL';
  d.minhasSobras = d.regional ? [] : sobras.filter((s) => s.obra_id === obraId);
  d.catalogo = sobras.filter((s) => s.ativo && Number(s.qtd_disponivel) > 0 && s.obra_id !== obraId)
    .filter((s) => d.obrasR[s.obra_id]?.ativo !== false);
  d.pode = (perm, oid = obraId) => podeNa(d, perm, oid);
  const daObra = (s) => d.regional || s.obra_id === obraId || s.obra_origem_id === obraId;
  d.minhasSols = sols.filter(daObra).sort((a, b) => ((a.criado_local_em || a.criado_em || '') < (b.criado_local_em || b.criado_em || '') ? 1 : -1));
  if (!d.regional) {
    // para aprovar: pedidos desta obra (engenheiro da obra que pede) e pedidos de estoque parado ainda não avaliado desta obra (engenheiro da origem)
    d.paraAprovar = d.minhasSols.filter((s) => (s.obra_id === obraId && s.status === 'AGUARDANDO_APROVACAO') || (s.obra_origem_id === obraId && s.status === 'AGUARDANDO_ORIGEM'));
    d.paraTransferir = d.minhasSols.filter((s) => s.obra_origem_id === obraId && s.status === 'APROVADA');
    d.paraReceber = d.minhasSols.filter((s) => s.obra_id === obraId && s.status === 'TRANSFERIDA');
    d.enviadas = d.minhasSols.filter((s) => s.obra_id === obraId && ABERTAS.includes(s.status));
  } else {
    d.paraAprovar = d.minhasSols.filter((s) => ['AGUARDANDO_APROVACAO', 'AGUARDANDO_ORIGEM'].includes(s.status));
    d.paraTransferir = d.minhasSols.filter((s) => s.status === 'APROVADA');
    d.paraReceber = d.minhasSols.filter((s) => s.status === 'TRANSFERIDA');
    d.enviadas = [];
  }
  /** Quem decide o pedido que está aguardando aprovação (engenheiro da obra que pediu ou, no estoque parado, da origem). */
  d.podeDecidir = (s) => (s.status === 'AGUARDANDO_ORIGEM' ? d.pode('reobra.estoque.avaliar', s.obra_origem_id) : d.pode('reobra.aprovar', s.obra_id));
  const agora = new Date().toISOString();
  d.atrasadasBuild = d.paraTransferir.filter((s) => s.prazo_build && s.prazo_build < agora);
  return d;
}

/* ---------------- prazo da BUILD (mesma regra do servidor) ---------------- */
const FUSO_MS = -3 * 3600000; // America/Recife
const local = (dt) => new Date(dt.getTime() + FUSO_MS);
const deLocal = (a, m, d, hh = 0, mm = 0) => new Date(Date.UTC(a, m, d, hh, mm) - FUSO_MS);
const txtData = (a, m, d) => { const x = new Date(Date.UTC(a, m, d)); return x.toISOString().slice(0, 10); };

function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
  const mes = Math.floor((hh + l - 7 * m + 114) / 31), dia = ((hh + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(ano, mes - 1, dia);
}
export function feriadosNacionais(ano) {
  const fixos = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map((md) => ano + '-' + md);
  const p = pascoa(ano);
  return fixos.concat([-48, -47, -2, 60].map((n) => new Date(p + n * 86400000).toISOString().slice(0, 10)));
}

export async function calcularPrazoBuild(inicio, obraOrigemId, d) {
  const horas = Number(await parametro('REOBRA_PRAZO_BUILD_HORAS', '72')) || 72;
  const nacionais = String(await parametro('REOBRA_FERIADOS_NACIONAIS', 'SIM')).toUpperCase() !== 'NAO';
  const set = new Set((d?.feriados || await db.todos('FERIADOS')).filter((f) => f.ativo !== false && (!f.obra_id || f.obra_id === obraOrigemId)).map((f) => f.data));
  const anos = {};
  const eh = (txt) => {
    if (set.has(txt)) return true;
    if (!nacionais) return false;
    const a = Number(txt.slice(0, 4));
    if (!anos[a]) anos[a] = new Set(feriadosNacionais(a));
    return anos[a].has(txt);
  };
  let t = inicio.getTime();
  let resta = horas * 3600000;
  for (let i = 0; i < 400; i++) {
    const l = local(new Date(t));
    const a = l.getUTCFullYear(), m = l.getUTCMonth(), dd = l.getUTCDate();
    const fimDia = deLocal(a, m, dd + 1).getTime();
    const sem = l.getUTCDay();
    if (sem !== 0 && sem !== 6 && !eh(txtData(a, m, dd))) {
      if (resta <= fimDia - t) return new Date(t + resta).toISOString();
      resta -= fimDia - t;
    }
    t = fimDia;
  }
  return new Date(t).toISOString();
}

/** Situação do prazo da BUILD para exibir. */
export function situacaoPrazo(s) {
  if (s.status === 'AGUARDANDO_ORIGEM' && s.prazo_origem) {
    return s.prazo_origem < new Date().toISOString() ? selo('Aprovação da origem atrasada', 'erro') : selo('Aprovar até ' + dataHora(s.prazo_origem), 'alerta');
  }
  if (s.status === 'APROVADA' && s.prazo_build) {
    const agora = new Date();
    if (s.prazo_build < agora.toISOString()) return selo('BUILD atrasada', 'erro');
    const l = local(agora);
    const fimHoje = deLocal(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() + 1).toISOString();
    return s.prazo_build <= fimHoje ? selo('BUILD vence hoje', 'alerta') : selo('BUILD no prazo', 'ok');
  }
  if (s.transferido_em && s.prazo_build) return s.transferido_em <= s.prazo_build ? null : selo('Transferida com atraso', 'alerta');
  return null;
}

/* ---------------- carrinho (pedido em montagem, guardado no aparelho) ---------------- */
const CHAVE = (obraId) => 'reobra_carrinho_' + obraId;
export async function carrinho(obraId) {
  return (await db.meta(CHAVE(obraId))) || { itens: [], observacao: '' };
}
export async function salvarCarrinho(obraId, c) {
  await db.meta(CHAVE(obraId), c.itens.length || c.observacao ? c : null);
}

/* ---------------- interface ---------------- */
export function cabecalhoReobra(titulo, obra, extra = null, voltar = '#/reobra', voltarNome = 'Reobra') {
  return h('div', { class: 'ferr-cab' },
    h('a', { href: voltar, class: 'btn-link' }, icone('voltar'), voltarNome),
    h('h1', { class: 'titulo-tela' }, titulo, obra ? h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo) : null),
    extra);
}

export function ficha(pares) {
  return h('dl', { class: 'ficha' }, pares.filter((p) => p && p[1] !== undefined && p[1] !== null && p[1] !== '').map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
}

export const dataCurta = (iso) => (iso ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Recife', dateStyle: 'short' }).format(new Date(iso)) : '—');
export const mensagemFila = () => (navigator.onLine ? 'Registrado. Enviando ao servidor…' : 'Registrado no aparelho. Será enviado quando houver internet.');

/* ---------------- fotos e histórico ---------------- */
const cacheFotos = new Map();
export async function srcFoto(id) {
  if (cacheFotos.has(id)) return cacheFotos.get(id);
  const local = await db.get('arquivos', id);
  let src = local?.base64 || null;
  if (!src && navigator.onLine) {
    try { const r = await chamar('reobra.arq.obter', { id }); src = `data:${r.mime};base64,${r.base64}`; } catch (e) { src = null; }
  }
  if (src) cacheFotos.set(id, src);
  return src;
}
export async function verFoto(id) {
  const src = await srcFoto(id);
  if (!src) return toast('Foto indisponível sem internet.', 'erro');
  modal('Foto', h('img', { src, alt: 'Foto da sobra', class: 'foto-grande' }));
}
/** Miniaturas clicáveis (carregadas sob demanda). */
export function galeria(ids) {
  if (!ids || !ids.length) return null;
  return h('div', { class: 'fotos-item' }, ids.map((id) => {
    const mini = h('span', { class: 'foto-mini foto-mini-g' }, icone('camera'));
    srcFoto(id).then((src) => { if (src) mini.replaceChildren(h('img', { src, alt: 'Foto da sobra' })); });
    return h('button', { type: 'button', class: 'btn-icone btn-galeria', 'aria-label': 'Ver foto', onclick: () => verFoto(id) }, mini);
  }));
}

export function linhaTempo(movs) {
  if (!movs || !movs.length) return vazio('Sem movimentações registradas.', 'auditoria');
  return h('ol', { class: 'linha-tempo' }, movs.map((m) => {
    const det = m.detalhes || {};
    const txt = [m.quantidade !== '' && m.quantidade !== undefined && m.quantidade !== null && !['SOLICITACAO', 'APROVACAO', 'REPROVACAO', 'CANCELAMENTO'].includes(m.tipo) ? 'Quantidade: ' + fmtQtd(m.quantidade) : '',
      m.disponivel_antes !== '' && m.disponivel_depois !== '' && m.disponivel_antes !== m.disponivel_depois && m.disponivel_antes !== undefined ? `Disponível ${fmtQtd(m.disponivel_antes)} → ${fmtQtd(m.disponivel_depois)}` : '',
      det.numero && 'Solicitação ' + det.numero, det.obra_destino && 'Para ' + det.obra_destino, det.obra_origem && 'Origem ' + det.obra_origem,
      det.build_id && 'ID BUILD ' + det.build_id, det.prazo_build && 'Prazo BUILD ' + dataHora(det.prazo_build),
      det.faltou ? 'Faltou ' + fmtQtd(det.faltou) : '', m.motivo].filter(Boolean);
    return h('li', { class: 'lt-item lt-r-' + String(m.tipo).toLowerCase() },
      h('div', { class: 'lt-cab' }, h('strong', {}, m.tipo_nome || m.tipo), h('small', {}, dataHora(m.data_hora) + (m.obra ? ' · ' + m.obra : ''))),
      txt.length ? h('p', {}, txt.join(' · ')) : null,
      h('small', { class: 'ajuda' }, 'Registrado por ' + (m.usuario || '—')));
  }));
}

/* ---------------- estoque parado (planilha do BI) ---------------- */
export const AVALIACOES = {
  PENDENTE: { nome: 'Aguardando avaliação', tipo: 'alerta' },
  UTILIZAR: { nome: 'Será utilizado pela obra', tipo: 'info' },
  SOBRA_TOTAL: { nome: 'Sobra total', tipo: 'ok' },
  SOBRA_PARCIAL: { nome: 'Sobra parcial', tipo: 'ok' }
};
/** Faixas de dias parado usadas nos filtros e nas cores. */
export const FAIXAS = [
  { id: 'ATE100', nome: 'Até 100 dias', min: 0, max: 100, cls: 'faixa-1' },
  { id: 'ATE180', nome: '101 a 180 dias', min: 101, max: 180, cls: 'faixa-2' },
  { id: 'ATE300', nome: '181 a 300 dias', min: 181, max: 300, cls: 'faixa-3' },
  { id: 'MAIS300', nome: 'Acima de 300 dias', min: 301, max: Infinity, cls: 'faixa-4' }
];
const hojeRecife = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife' }).format(new Date());
/** Dias parado hoje (pela data de entrada do BI; sem data, o número da importação). */
export function diasParado(r) {
  if (r.data_entrada && /^\d{4}-\d{2}-\d{2}$/.test(r.data_entrada)) {
    return Math.round((Date.parse(hojeRecife() + 'T12:00:00Z') - Date.parse(r.data_entrada + 'T12:00:00Z')) / 86400000);
  }
  return Number(r.dias_parado) || 0;
}
export const faixaDe = (dias) => FAIXAS.find((f) => dias >= f.min && dias <= f.max) || FAIXAS[0];
/** Texto do prazo para o engenheiro responder a um interesse (2 dias úteis; sem resposta, libera sozinho). */
export function textoPrazoInteresse(r) {
  if ((r.avaliacao || 'PENDENTE') !== 'PENDENTE' || !r.prazo_interesse) return '';
  return r.prazo_interesse < new Date().toISOString() ? 'Prazo para responder vencido: será liberado automaticamente'
    : 'Responder até ' + new Date(r.prazo_interesse).toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) +
      '; sem resposta, é liberado para transferência';
}
export const prazoVencido = (r) => (r.avaliacao || 'PENDENTE') === 'PENDENTE' && !!r.prazo_avaliacao && r.prazo_avaliacao < new Date().toISOString();
/** Sobra ligada ao item (para o botão Solicitar transferência).
 *  Todo item fica disponível para transferência, salvo o que o engenheiro marcar "vai utilizar". */
export function sobraDoItem(d, r) {
  if (!r.sobra_id || (r.avaliacao || 'PENDENTE') === 'UTILIZAR') return null;
  return d.sobra(r.sobra_id) || null;
}
export function seloAvaliacao(r, d) {
  if (r._sobraManual) return selo('Sobra cadastrada: ' + fmtQtd(r.qtd_sobra, r.unidade), 'ok');
  const a = r.avaliacao || 'PENDENTE';
  if (a === 'UTILIZAR') return selo('Será utilizado pela obra ' + (d ? d.codObra(r.obra_id) : ''), 'info');
  if (a === 'PENDENTE') return prazoVencido(r) ? selo('Prazo para avaliar vencido', 'erro') : selo('Ainda não avaliado', 'alerta');
  return selo(AVALIACOES[a].nome + ': ' + fmtQtd(r.qtd_sobra, r.unidade), 'ok');
}
