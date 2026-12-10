/**
 * Painel — junta, no aparelho, os dados que cada módulo já sincronizou e calcula:
 *  - "Atenção agora": o que está fora do prazo, com as mesmas regras dos alertas de cada módulo;
 *  - os números do período (PainelCalculo, mesma regra do servidor);
 *  - os indicadores de cada módulo e o comparativo entre obras.
 * Cada módulo só entra se estiver liberado e se a pessoa tiver acesso a ele naquela obra.
 */
import { db } from '../../core/db.js';
import { auth } from '../../core/auth.js';
import { PainelCalculo } from './calculo.js';
import { LocCalculo } from '../locacoes/calculo.js';
import { FbCalculo } from '../feedbacks/calculo.js';
import { dadosObra } from '../ferramentaria/comum.js';
import { dadosReobra } from '../reobra/comum.js';
import { dadosLoc } from '../locacoes/comum.js';
import { dadosCont, retiradaAtrasada, vigenciaContrato, ativo as contAtivo } from '../conteineres/comum.js';
import { dadosCac, pedidoAtrasado, diasSemTroca, medicoesAFechar } from '../cacambas/comum.js';
import { dadosFb, semanasPendentes } from '../feedbacks/comum.js';

/** Módulos que o Painel lê: código no menu, permissão de consulta e tela de destino. */
export const MODULOS_PAINEL = {
  FERRAMENTARIA: { nome: 'Ferramentaria', perm: 'ferr.consultar', rota: '/ferr', icone: 'ferramenta' },
  REOBRA: { nome: 'REOBRA', perm: 'reobra.consultar', rota: '/reobra', icone: 'reciclar' },
  LOC_MAQUINAS: { nome: 'Máquinas', perm: 'loc.consultar', rota: '/locacoes', icone: 'maquina' },
  LOC_CONTEINERES: { nome: 'Contêineres', perm: 'cont.consultar', rota: '/conteineres', icone: 'conteiner' },
  CACAMBAS: { nome: 'Caçambas', perm: 'cac.consultar', rota: '/cacambas', icone: 'cacamba' },
  FEEDBACKS: { nome: 'Feedbacks', perm: 'fb.consultar', rota: '/feedbacks', icone: 'equipe' }
};

const hojeTxt = () => LocCalculo.hoje(new Date());
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return isNaN(n) ? 0 : n; };

async function parametro(chave, padrao) {
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === chave && x.escopo === 'GLOBAL');
  return p && p.valor !== '' && p.valor !== undefined ? p.valor : padrao;
}
export const paramNum = async (chave, padrao) => num(await parametro(chave, padrao)) || padrao;
export const paramTxt = (chave, padrao) => parametro(chave, padrao);

/** Permissões do Painel na obra (o vínculo pode ter um perfil diferente do padrão). */
export function podePainel(obrasP, perm, obraId) {
  if (auth.tem('*')) return true;
  const o = obrasP[obraId];
  if (o && Array.isArray(o.minhas_perms) && o.minhas_perms.length) return o.minhas_perms.includes(perm);
  return auth.tem(perm);
}

/** Obras que a pessoa vê no Painel ('REGIONAL' = todas as dela). */
export async function obrasDoPainel(obraId, avisos = false) {
  const lista = await db.todos('PAINEL_OBRAS');
  const obrasP = Object.fromEntries(lista.map((o) => [o.id, o]));
  const permitidas = auth.sessao?.obras || [];
  const todas = (await db.todos('OBRAS')).filter((o) => o.ativo !== false && permitidas.includes(o.id)).sort((a, b) => a.codigo.localeCompare(b.codigo));
  // avisos do menu (8.2.5): valem para qualquer usuário, mesmo sem acesso ao Painel
  const veem = avisos ? todas : todas.filter((o) => podePainel(obrasP, 'painel.ver', o.id));
  return { obrasP, todas: veem, escopo: obraId === 'REGIONAL' ? veem : veem.filter((o) => o.id === obraId) };
}

/** Módulos liberados no menu e que a pessoa pode consultar. */
async function modulosVisiveis() {
  const ativos = (await db.todos('MODULOS')).filter((m) => m.ativo !== false && m.disponivel).map((m) => m.codigo);
  return Object.keys(MODULOS_PAINEL).filter((k) => ativos.includes(k) && auth.tem(MODULOS_PAINEL[k].perm));
}

const vazioD = () => ({ maquinas: [], valoresLoc: [], paradas: [], custosMaq: [], conteineres: [], valoresCont: [], custosCont: [], faturas: [],
  retiradas: [], medicoes: [], solicitacoes: [], sobras: [], emprestimos: [], avaliacoes: [], metas: [], diasMesLoc: 30, diasMesCont: 30, notaAlerta: 2.5 });

/**
 * Carrega tudo o que o Painel precisa para a obra escolhida (ou 'REGIONAL').
 * Devolve { obras, mods, D, m (dados de cada módulo), podeCusto(obraId), podeMod(codigo, obraId), fotos, alertaTeto }.
 */
export async function coletar(obraId, avisos = false) {
  const { obrasP, todas, escopo } = await obrasDoPainel(obraId, avisos);
  const mods = await modulosVisiveis();
  const alvo = obraId === 'REGIONAL' ? 'REGIONAL' : obraId;
  const m = {};
  const carregar = async (cod, fn) => { if (mods.includes(cod)) { try { m[cod] = await fn(alvo); } catch (e) { console.warn('Painel: ' + cod, e); } } };
  await Promise.all([
    carregar('FERRAMENTARIA', dadosObra), carregar('REOBRA', dadosReobra), carregar('LOC_MAQUINAS', dadosLoc),
    carregar('LOC_CONTEINERES', dadosCont), carregar('CACAMBAS', dadosCac), carregar('FEEDBACKS', dadosFb)
  ]);
  const podeMod = (cod, oid) => {
    if (!m[cod]) return false;
    if (cod === 'FERRAMENTARIA') return auth.tem('ferr.consultar');
    return typeof m[cod].pode === 'function' ? m[cod].pode(MODULOS_PAINEL[cod].perm, oid) : true;
  };
  const D = vazioD();
  if (m.LOC_MAQUINAS) Object.assign(D, { maquinas: m.LOC_MAQUINAS.maquinas, valoresLoc: m.LOC_MAQUINAS.valores, paradas: m.LOC_MAQUINAS.paradas,
    custosMaq: m.LOC_MAQUINAS.custos, diasMesLoc: m.LOC_MAQUINAS.diasMes });
  if (m.LOC_CONTEINERES) Object.assign(D, { conteineres: m.LOC_CONTEINERES.conteineres, valoresCont: m.LOC_CONTEINERES.valores,
    custosCont: m.LOC_CONTEINERES.custos, faturas: m.LOC_CONTEINERES.faturas, diasMesCont: m.LOC_CONTEINERES.diasMes });
  if (m.CACAMBAS) Object.assign(D, { retiradas: m.CACAMBAS.retiradas, medicoes: m.CACAMBAS.medicoes });
  if (m.REOBRA) Object.assign(D, { solicitacoes: m.REOBRA.solicitacoes, sobras: m.REOBRA.sobras });
  if (m.FERRAMENTARIA) D.emprestimos = m.FERRAMENTARIA.emprestimos;
  if (m.FEEDBACKS) Object.assign(D, { avaliacoes: m.FEEDBACKS.avaliacoes, notaAlerta: m.FEEDBACKS.limite });
  D.metas = await db.todos('PAINEL_METAS');
  const fotos = (await db.todos('PAINEL_MENSAL')).filter((f) => f.ativo !== false);
  return {
    obraId, obras: escopo, todas, obrasP, mods, m, D, fotos, hoje: hojeTxt(),
    alertaTeto: await paramNum('PAINEL_ALERTA_TETO', 80),
    podeCusto: (oid) => podePainel(obrasP, 'painel.custos', oid),
    podeMetas: (oid) => podePainel(obrasP, 'painel.metas', oid),
    podeMod
  };
}

/** Estoque parado (planilha do BI): itens, valor, % avaliado, prazos vencidos e o que já foi transferido. */
export function estoqueParado(rb, incluir) {
  const itens = (rb.estoque || []).filter(incluir);
  const agoraIso = new Date().toISOString();
  const pend = itens.filter((r) => (r.avaliacao || 'PENDENTE') === 'PENDENTE');
  const sobras = Object.fromEntries((rb.sobras || []).map((s) => [s.id, s]));
  const transferido = (rb.estoqueTodos || []).filter((r) => r.sobra_id && incluir(r)).reduce((t, r) => {
    const s = sobras[r.sobra_id];
    return t + (s ? num(s.qtd_transferida) * num(s.valor_medio) : 0);
  }, 0);
  return {
    parados: itens.length, valorParado: itens.reduce((t, r) => t + num(r.valor_bi), 0),
    pctAvaliado: itens.length ? Math.round(((itens.length - pend.length) * 1000) / itens.length) / 10 : null,
    epVencidos: pend.filter((r) => r.prazo_avaliacao && r.prazo_avaliacao < agoraIso).length, epTransferido: transferido
  };
}

/* ============================== ATENÇÃO AGORA ============================== */
/**
 * Itens fora do prazo agora, um por obra e tipo: { obra_id, modulo, nivel ('erro' | 'alerta'), qtd, texto, destino }.
 * Usa as regras e os parâmetros que os e-mails de alerta de cada módulo usam.
 */
export function atencao(C) {
  const itens = [];
  const obras = C.obras.map((o) => o.id);
  const add = (modulo, oid, nivel, lista, singular, plural, destino) => {
    const n = Array.isArray(lista) ? lista.length : lista;
    if (!n || !obras.includes(oid) || !C.podeMod(modulo, oid)) return;
    itens.push({ obra_id: oid, modulo, nivel, qtd: n, texto: n === 1 ? singular : plural.replace('{n}', n), destino });
  };
  const porObra = (lista, campo = 'obra_id') => {
    const g = {};
    (lista || []).forEach((x) => { (g[x[campo]] = g[x[campo]] || []).push(x); });
    return g;
  };
  const agoraIso = new Date().toISOString();

  const f = C.m.FERRAMENTARIA;
  if (f) {
    const atr = porObra(f.atrasados);
    const man = porObra(f.manutencoes.filter((x) => x.aberta && x.previsao && x.previsao < agoraIso));
    const sol = porObra(f.solicitacoes.filter((s) => s.status === 'PENDENTE'));
    obras.forEach((o) => {
      add('FERRAMENTARIA', o, 'erro', atr[o], '1 ferramenta com devolução atrasada', '{n} ferramentas com devolução atrasada', '/ferr/gestao/atrasados');
      add('FERRAMENTARIA', o, 'alerta', man[o], '1 item com retorno da manutenção vencido', '{n} itens com retorno da manutenção vencido', '/ferr/gestao/manutencao');
      add('FERRAMENTARIA', o, 'alerta', sol[o], '1 solicitação aguardando aprovação', '{n} solicitações aguardando aprovação', '/ferr/gestao/solicitacoes');
    });
  }

  const r = C.m.REOBRA;
  if (r) {
    const abertas = r.solicitacoes.filter((s) => s.ativo !== false);
    const aprovar = porObra(abertas.filter((s) => s.status === 'AGUARDANDO_APROVACAO'));
    const build = porObra(abertas.filter((s) => s.status === 'APROVADA' && s.prazo_build && s.prazo_build < agoraIso), 'obra_origem_id');
    // 8.2.5: avisos no aplicativo no lugar dos e-mails
    const buildNoPrazo = porObra(abertas.filter((s) => s.status === 'APROVADA' && !(s.prazo_build && s.prazo_build < agoraIso)), 'obra_origem_id');
    const origemAtras = porObra(abertas.filter((s) => s.status === 'AGUARDANDO_ORIGEM' && s.prazo_origem && s.prazo_origem < agoraIso), 'obra_origem_id');
    const origemPrazo = porObra(abertas.filter((s) => s.status === 'AGUARDANDO_ORIGEM' && !(s.prazo_origem && s.prazo_origem < agoraIso)), 'obra_origem_id');
    const seteDias = new Date(Date.now() - 7 * 86400000).toISOString();
    const quandoFim = (s) => (s.status === 'CANCELADA' ? s.cancelado_em : s.origem_aprovado_em || s.aprovado_em) || '';
    const recusadas = porObra(abertas.filter((s) => ['REPROVADA', 'CANCELADA'].includes(s.status) && quandoFim(s) >= seteDias));
    const receber = porObra(abertas.filter((s) => s.status === 'TRANSFERIDA'));
    const epVenc = porObra((r.estoque || []).filter((x) => (x.avaliacao || 'PENDENTE') === 'PENDENTE' && x.prazo_avaliacao && x.prazo_avaliacao < agoraIso));
    obras.forEach((o) => {
      add('REOBRA', o, 'erro', build[o], '1 transferência com prazo da BUILD vencido', '{n} transferências com prazo da BUILD vencido', '/reobra/solicitacoes/transferir');
      add('REOBRA', o, 'alerta', aprovar[o], '1 solicitação aguardando o engenheiro', '{n} solicitações aguardando o engenheiro', '/reobra/solicitacoes/aprovar');
      add('REOBRA', o, 'erro', origemAtras[o], '1 pedido do estoque parado com prazo de aprovação vencido', '{n} pedidos do estoque parado com prazo de aprovação vencido', '/reobra/solicitacoes/aprovar');
      add('REOBRA', o, 'alerta', origemPrazo[o], '1 pedido do estoque parado aguardando sua aprovação (2 dias úteis)', '{n} pedidos do estoque parado aguardando sua aprovação (2 dias úteis)', '/reobra/solicitacoes/aprovar');
      add('REOBRA', o, 'alerta', buildNoPrazo[o], '1 pedido aprovado para transferir na BUILD', '{n} pedidos aprovados para transferir na BUILD', '/reobra/solicitacoes/transferir');
      add('REOBRA', o, 'alerta', recusadas[o], '1 pedido reprovado ou cancelado nos últimos 7 dias', '{n} pedidos reprovados ou cancelados nos últimos 7 dias', '/reobra/solicitacoes/historico');
      add('REOBRA', o, 'alerta', receber[o], '1 recebimento de material pendente', '{n} recebimentos de material pendentes', '/reobra/solicitacoes/receber');
      add('REOBRA', o, 'erro', epVenc[o], '1 item do estoque parado com prazo de avaliação vencido', '{n} itens do estoque parado com prazo de avaliação vencido', '/reobra/estoque');
    });
  }

  const l = C.m.LOC_MAQUINAS;
  if (l) {
    const limite = new Date(Date.now() - 2 * 86400000).toISOString();
    const ativas = l.maquinas.filter((x) => x.ativo !== false && !['DEVOLVIDA', 'TRANSFERIDA', 'BAIXADA'].includes(x.situacao));
    const paradas = porObra(ativas.filter((x) => x.situacao === 'PARADA' && (l.paradaAberta(x.id)?.inicio || '') < limite && l.paradaAberta(x.id)));
    const previsao = porObra(ativas.filter((x) => x.tipo === 'LOCADA' && x.previsao_devolucao && x.previsao_devolucao < C.hoje));
    const receber = porObra(l.transf.filter((t) => t.status === 'ENVIADA'), 'obra_destino_id');
    obras.forEach((o) => {
      add('LOC_MAQUINAS', o, 'erro', paradas[o], '1 máquina parada há mais de 2 dias', '{n} máquinas paradas há mais de 2 dias', '/locacoes/maquinas/paradas');
      add('LOC_MAQUINAS', o, 'alerta', previsao[o], '1 máquina passou da previsão de devolução', '{n} máquinas passaram da previsão de devolução', '/locacoes/maquinas/locadas');
      add('LOC_MAQUINAS', o, 'alerta', receber[o], '1 máquina transferida aguardando recebimento', '{n} máquinas transferidas aguardando recebimento', '/locacoes/maquinas/receber');
    });
  }

  const c = C.m.LOC_CONTEINERES;
  if (c) {
    const atrasados = porObra(c.conteineres.filter((x) => x.ativo !== false && retiradaAtrasada(x, c)));
    const vencidos = {}, vencendo = {};
    c.contratos.filter((k) => k.ativo !== false).forEach((k) => {
      const v = vigenciaContrato(k);
      if (v.dias === null || v.dias > 30) return;
      const comAtivos = new Set(c.conteineres.filter((x) => x.contrato_id === k.id && contAtivo(x)).map((x) => x.obra_id));
      comAtivos.forEach((o) => { const alvo = v.dias < 0 ? vencidos : vencendo; (alvo[o] = alvo[o] || []).push(k); });
    });
    const difFatura = porObra(c.faturas.filter((x) => x.ativo !== false && !x.conferida && Math.abs(num(x.valor) - num(x.valor_calculado)) >= 0.01));
    const receber = porObra(c.transf.filter((t) => t.status === 'ENVIADA'), 'obra_destino_id');
    obras.forEach((o) => {
      add('LOC_CONTEINERES', o, 'erro', atrasados[o], '1 contêiner com retirada pedida e não feita', '{n} contêineres com retirada pedida e não feita', '/conteineres/lista/pedidos');
      add('LOC_CONTEINERES', o, 'erro', vencidos[o], '1 contrato vencido com contêiner na obra', '{n} contratos vencidos com contêiner na obra', '/conteineres/contratos');
      add('LOC_CONTEINERES', o, 'alerta', vencendo[o], '1 contrato vence em até 30 dias', '{n} contratos vencem em até 30 dias', '/conteineres/contratos');
      add('LOC_CONTEINERES', o, 'alerta', difFatura[o], '1 fatura com diferença para conferir', '{n} faturas com diferença para conferir', '/conteineres/contratos');
      add('LOC_CONTEINERES', o, 'alerta', receber[o], '1 contêiner transferido aguardando recebimento', '{n} contêineres transferidos aguardando recebimento', '/conteineres/lista/receber');
    });
  }

  const k = C.m.CACAMBAS;
  if (k) {
    const ativas = k.cacambas.filter((x) => x.ativo !== false);
    const pedidos = porObra(ativas.filter((x) => pedidoAtrasado(x, k)));
    const semTroca = porObra(ativas.filter((x) => (diasSemTroca(x, k) ?? 0) > k.diasSemTroca));
    const fechar = porObra(medicoesAFechar({ ...k, medicoesObra: k.medicoes.filter((x) => obras.includes(x.obra_id)),
      retiradasObra: k.retiradas.filter((x) => x.ativo !== false && obras.includes(x.obra_id)) }).map((x) => ({ ...x, obra_id: x.obra_id || x.medicao?.obra_id })));
    const aprovar = porObra(k.medicoes.filter((x) => x.ativo !== false && x.situacao === 'FECHADA'));
    obras.forEach((o) => {
      add('CACAMBAS', o, 'erro', pedidos[o], `1 pedido de caçamba sem entrega há mais de ${k.horasPedido}h`, `{n} pedidos de caçamba sem entrega há mais de ${k.horasPedido}h`, '/cacambas/lista/solicitadas');
      add('CACAMBAS', o, 'alerta', semTroca[o], `1 caçamba estacionária sem troca há mais de ${k.diasSemTroca} dias`, `{n} caçambas estacionárias sem troca há mais de ${k.diasSemTroca} dias`, '/cacambas/lista/todas');
      add('CACAMBAS', o, 'alerta', fechar[o], '1 medição a fechar', '{n} medições a fechar', '/cacambas/medicoes');
      add('CACAMBAS', o, 'alerta', aprovar[o], '1 medição fechada aguardando aprovação', '{n} medições fechadas aguardando aprovação', '/cacambas/medicoes');
    });
  }

  const b = C.m.FEEDBACKS;
  if (b) {
    const desde = LocCalculo.txt(LocCalculo.dn(C.hoje) - 28);
    const baixas = porObra(b.avaliacoes.filter((a) => a.ativo !== false && a.situacao !== 'RASCUNHO' && a.semana_inicio >= desde && num(a.nota) > 0 && num(a.nota) < b.limite));
    const acoes = porObra(b.acoes.filter((a) => FbCalculo.acaoAtrasada(a, C.hoje)));
    obras.forEach((o) => {
      add('FEEDBACKS', o, 'erro', baixas[o], `1 avaliação recente com nota abaixo de ${String(b.limite).replace('.', ',')}`, `{n} avaliações recentes com nota abaixo de ${String(b.limite).replace('.', ',')}`, '/feedbacks/avaliacoes');
      add('FEEDBACKS', o, 'alerta', semanasPendentes(b, o), '1 semana sem avaliação (prazo vencido)', '{n} semanas sem avaliação (prazo vencido)', '/feedbacks');
      add('FEEDBACKS', o, 'alerta', acoes[o], '1 ação do plano com prazo vencido', '{n} ações do plano com prazo vencido', '/feedbacks/acoes');
    });
  }
  const peso = (x) => (x.nivel === 'erro' ? 0 : 1);
  const cod = (id) => C.obras.find((o) => o.id === id)?.codigo || '';
  return itens.sort((x, y) => peso(x) - peso(y) || cod(x.obra_id).localeCompare(cod(y.obra_id)) || y.qtd - x.qtd);
}

/* ============================== NÚMEROS DO PERÍODO ============================== */
/** Resumo do período por obra e somado (só as obras do escopo). */
export function numeros(C, de, ate) {
  const porObra = Object.fromEntries(C.obras.map((o) => [o.id, PainelCalculo.resumo(C.D, o.id, de, ate)]));
  return { porObra, total: PainelCalculo.somar(Object.values(porObra)) };
}

/**
 * Série mensal (custo por categoria) dos 12 meses que terminam no mês de "ate".
 * Mês fechado com foto gravada usa a foto; os demais são calculados na hora.
 */
export function serieMensal(C, ate, n = 12) {
  const fim = PainelCalculo.mes(ate);
  const mesHoje = PainelCalculo.mes(C.hoje);
  const meses = [];
  for (let i = n - 1; i >= 0; i--) meses.push(PainelCalculo.somarMeses(fim, -i));
  const fotos = {};
  C.fotos.forEach((f) => { fotos[f.obra_id + '|' + f.mes] = PainelCalculo.daFoto(f); });
  return meses.map((mes) => {
    let foto = true;
    const lista = C.obras.map((o) => {
      const f = mes < mesHoje ? fotos[o.id + '|' + mes] : null;
      if (f) return f;
      foto = false;
      const ateMes = mes === mesHoje ? C.hoje : PainelCalculo.fimMes(mes);
      return mes > mesHoje ? PainelCalculo.resumo(C.D, o.id, '9999-01-01', '9999-01-01') : PainelCalculo.resumo(C.D, o.id, mes + '-01', ateMes);
    });
    const t = PainelCalculo.somar(lista);
    return { mes, foto, maquinas: t.custo_maquinas || 0, conteineres: t.custo_conteineres || 0, cacambas: t.custo_cacambas || 0, total: t.custo_total || 0,
      nota: t.fb_nota_media };
  });
}

/** Tetos do período por categoria (soma das obras do escopo que têm teto). */
export function tetosPeriodo(C, de, ate) {
  const r = {};
  PainelCalculo.CATEGORIAS.forEach((cat) => {
    let t = 0;
    C.obras.forEach((o) => { t += PainelCalculo.tetoPeriodo(PainelCalculo.tetos(C.D.metas, o.id)[cat] || 0, de, ate); });
    r[cat] = t;
  });
  return r;
}

/** Notas das últimas 8 semanas concluídas (para a tendência dos Feedbacks). */
export function tendenciaNotas(C) {
  const b = C.m.FEEDBACKS;
  if (!b) return [];
  const obras = C.obras.map((o) => o.id).filter((o) => C.podeMod('FEEDBACKS', o));
  const fim = FbCalculo.semanaAnterior(C.hoje);
  const semanas = [];
  for (let i = 7; i >= 0; i--) semanas.push(LocCalculo.txt(LocCalculo.dn(fim) - 7 * i));
  return semanas.map((s) => {
    const ns = b.avaliacoes.filter((a) => a.ativo !== false && a.situacao !== 'RASCUNHO' && a.semana_inicio === s && obras.includes(a.obra_id) && num(a.nota) > 0).map((a) => num(a.nota));
    return { semana: s, nota: ns.length ? Math.round(ns.reduce((x, y) => x + y, 0) * 100 / ns.length) / 100 : null };
  });
}

/** Indicadores de agora de cada módulo, somados nas obras do escopo. */
export function agora(C) {
  const obras = C.obras.map((o) => o.id);
  const em = (cod, x, campo = 'obra_id') => obras.includes(x[campo]) && C.podeMod(cod, x[campo]);
  const r = {};
  const f = C.m.FERRAMENTARIA;
  if (f) {
    r.FERRAMENTARIA = { emUso: f.abertos.filter((x) => em('FERRAMENTARIA', x)).length, atrasados: f.atrasados.filter((x) => em('FERRAMENTARIA', x)).length,
      manutencao: f.manutencoes.filter((x) => x.aberta && em('FERRAMENTARIA', x)).length };
  }
  const rb = C.m.REOBRA;
  if (rb) {
    const sobras = rb.sobras.filter((s) => s.ativo !== false && num(s.qtd_disponivel) > 0 && em('REOBRA', s));
    r.REOBRA = { sobras: sobras.length, valorSobras: sobras.reduce((t, s) => t + num(s.qtd_disponivel) * num(s.valor_medio), 0),
      build: rb.solicitacoes.filter((s) => s.ativo !== false && s.status === 'APROVADA' && s.prazo_build && s.prazo_build < new Date().toISOString() && em('REOBRA', s, 'obra_origem_id')).length,
      ...estoqueParado(rb, (x) => em('REOBRA', x)) };
  }
  const l = C.m.LOC_MAQUINAS;
  if (l) {
    const at = l.maquinas.filter((m) => m.ativo !== false && !['DEVOLVIDA', 'TRANSFERIDA', 'BAIXADA'].includes(m.situacao) && em('LOC_MAQUINAS', m));
    r.LOC_MAQUINAS = { locadas: at.filter((m) => m.tipo === 'LOCADA').length, proprias: at.filter((m) => m.tipo === 'PROPRIA').length,
      paradas: at.filter((m) => m.situacao === 'PARADA').length };
  }
  const c = C.m.LOC_CONTEINERES;
  if (c) {
    const at = c.conteineres.filter((x) => contAtivo(x) && em('LOC_CONTEINERES', x));
    r.LOC_CONTEINERES = { locados: at.filter((x) => x.posse === 'LOCADO').length, proprios: at.filter((x) => x.posse === 'PROPRIO').length,
      pedidos: at.filter((x) => x.situacao === 'RETIRADA_PEDIDA').length };
  }
  const k = C.m.CACAMBAS;
  if (k) {
    const cs = k.cacambas.filter((x) => x.ativo !== false && em('CACAMBAS', x));
    r.CACAMBAS = { naObra: cs.filter((x) => x.situacao === 'NA_OBRA' && x.modalidade === 'ESTACIONARIA').length, pedidas: cs.filter((x) => x.situacao === 'SOLICITADA').length,
      abertas: k.medicoes.filter((x) => x.ativo !== false && x.situacao === 'ABERTA' && em('CACAMBAS', x)).length,
      aAprovar: k.medicoes.filter((x) => x.ativo !== false && x.situacao === 'FECHADA' && em('CACAMBAS', x)).length };
  }
  const b = C.m.FEEDBACKS;
  if (b) {
    r.FEEDBACKS = { componentes: b.membros.filter((m) => m.ativo !== false && !m.saida && em('FEEDBACKS', m)).length,
      acoesAbertas: b.acoes.filter((a) => a.ativo !== false && (a.situacao === 'ABERTA' || a.situacao === 'ANDAMENTO') && em('FEEDBACKS', a)).length,
      limite: b.limite };
  }
  return r;
}
