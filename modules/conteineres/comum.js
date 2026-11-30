/**
 * Contêineres — utilitários das telas: dados locais, permissões por obra, situações, custo
 * calculado no aparelho (mesma regra do servidor, em calculo.js), contratos, faturas e documentos.
 */
import { h, icone, selo, modal, toast, vazio, dataHora } from '../../core/ui.js';
import { db } from '../../core/db.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { baixarBase64 } from '../ferramentaria/comum.js';
import { LocCalculo } from '../locacoes/calculo.js';
import { ContCalculo } from './calculo.js';

export { LocCalculo, ContCalculo };
export { ficha, moeda, lerValor, mensagemFila, pendente } from '../reobra/comum.js';
export { memoriaCalculo } from '../locacoes/comum.js';

export const SITUACOES = {
  INSTALADO: { nome: 'Instalado', tipo: 'ok' },
  RETIRADA_PEDIDA: { nome: 'Retirada pedida', tipo: 'alerta' },
  RETIRADO: { nome: 'Retirado', tipo: 'neutro' },
  TRANSFERIDO: { nome: 'Transferido', tipo: 'neutro' },
  DISPONIVEL: { nome: 'Disponível', tipo: 'info' },
  MANUTENCAO: { nome: 'Em manutenção', tipo: 'alerta' },
  EM_TRANSFERENCIA: { nome: 'Em transferência', tipo: 'info' },
  BAIXADO: { nome: 'Baixado', tipo: 'neutro' }
};
export const ENCERRADOS = ['RETIRADO', 'TRANSFERIDO', 'BAIXADO'];
export const ATIVOS_LOCADO = ['INSTALADO', 'RETIRADA_PEDIDA'];
export const TIPOS_DOC = { CONTRATO: 'Contrato', NOTA: 'Nota fiscal', FATURA: 'Fatura', FOTO: 'Foto', LAUDO: 'Laudo', OUTRO: 'Outro', FOTO_RETIRADA: 'Foto da retirada' };
export const TIPOS_CUSTO = { FRETE_ENTREGA: 'Frete de entrega', FRETE_RETIRADA: 'Frete de retirada', MOBILIZACAO: 'Mobilização', LIMPEZA: 'Limpeza', AVARIA: 'Avaria', OUTRO: 'Outro' };
export const INDICES = { IPCA: 'IPCA', IGPM: 'IGP-M', FIXO: 'Valor fixo', OUTRO: 'Outro' };
export const TAMANHOS = ['6 m', '12 m'];

export const seloSituacao = (s) => selo(SITUACOES[s]?.nome || s, SITUACOES[s]?.tipo || 'neutro');
export const ativo = (c) => c.ativo !== false && !ENCERRADOS.includes(c.situacao);

/** Dia de hoje no horário de Recife (AAAA-MM-DD). */
export const hoje = () => LocCalculo.hoje(new Date());
/** AAAA-MM-DD → DD/MM/AAAA */
export const fmtDia = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—');
/** AAAA-MM → MM/AAAA */
export const fmtMes = (m) => (m ? m.slice(5, 7) + '/' + m.slice(0, 4) : '—');
export const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (m) => NOMES_MES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(0, 4);
export const valorTxt = (v) => (Number(v) > 0 ? String(v).replace('.', ',') : '');
export const mesAnterior = (m) => { const a = Number(m.slice(0, 4)), n = Number(m.slice(5, 7)); return n === 1 ? (a - 1) + '-12' : a + '-' + String(n - 1).padStart(2, '0'); };

/** Meses (AAAA-MM) de "de" até "ate", do mais recente para o mais antigo. */
export function mesesEntre(de, ate) {
  const r = [];
  let m = ate.slice(0, 7);
  const ini = de.slice(0, 7);
  while (m >= ini && r.length < 120) { r.push(m); m = mesAnterior(m); }
  return r;
}

async function diasMes() {
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === 'CONT_DIAS_MES' && x.escopo === 'GLOBAL');
  return Number(p?.valor) || 30;
}

async function diasRetirada() {
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === 'CONT_DIAS_RETIRADA' && x.escopo === 'GLOBAL');
  return Number(p?.valor) || 5;
}

/** Permissão do usuário naquela obra (o vínculo pode ter um perfil diferente do padrão). */
export function podeNa(d, perm, obraId) {
  if (auth.tem('*')) return true;
  if (!obraId || obraId === 'REGIONAL') return auth.tem(perm);
  const o = d.obrasL[obraId];
  if (o && Array.isArray(o.minhas_perms) && o.minhas_perms.length) return o.minhas_perms.includes(perm);
  return auth.tem(perm);
}
export const pode = (perm) => auth.tem(perm);

export const rotulo = (c, d) => (c ? c.identificacao + (d && c.tipo_id ? ' – ' + d.nomeTipo(c) : '') : '—');
export const rotuloContrato = (k, d) => (k ? 'Contrato ' + k.numero + (d ? ' · ' + (d.fornecedor(k.fornecedor_id)?.nome || '') : '') : 'Sem contrato');

/* ---------------- dados locais ---------------- */
export async function dadosCont(obraId) {
  const nomes = ['CONT_OBRAS', 'CONTEINERES', 'VALORES_CONT', 'CUSTOS_CONT', 'CONTRATOS_CONT', 'FATURAS_CONT', 'TRANSF_CONT', 'ARQUIVOS_CONT', 'TIPOS_CONTEINER', 'FORNECEDORES'];
  const [obras, conteineres, valores, custos, contratos, faturas, transf, arquivos, tipos, fornecedores] = await Promise.all(nomes.map((t) => db.todos(t)));
  const dm = await diasMes();
  const d = { obraId, conteineres, valores, custos, contratos, faturas, transf, arquivos, tipos, fornecedores, diasMes: dm, diasRetirada: await diasRetirada() };
  d.regional = obraId === 'REGIONAL';
  d.obrasL = Object.fromEntries(obras.map((o) => [o.id, o]));
  d.codObra = (id) => d.obrasL[id]?.codigo || '—';
  d.conteiner = (id) => conteineres.find((c) => c.id === id);
  d.contrato = (id) => contratos.find((k) => k.id === id);
  d.tipo = (id) => tipos.find((t) => t.id === id);
  d.fornecedor = (id) => fornecedores.find((f) => f.id === id);
  d.nomeTipo = (c) => d.tipo(c.tipo_id)?.nome || 'Sem tipo';
  d.nomeForn = (c) => d.fornecedor(c.fornecedor_id)?.nome || '';
  d.valoresDe = (id) => valores.filter((v) => v.conteiner_id === id);
  d.custosDe = (id) => custos.filter((x) => x.conteiner_id === id).sort((a, b) => (a.data < b.data ? 1 : -1));
  d.custo = (c, ate) => ContCalculo.calcular(c, valores, { ate: ate || hoje(), diasMes: dm });
  d.custoPeriodo = (c, de, ate) => ContCalculo.custoNoPeriodo(c, valores, de, ate, { diasMes: dm });
  d.vigente = (c) => (c.posse === 'LOCADO' ? ContCalculo.valorVigente(c, valores, hoje()) : null);
  d.gastoMes = (contratoId, oid, mes) => ContCalculo.gastoContratoMes(contratoId, oid, mes, conteineres, valores, custos, { diasMes: dm, hoje: hoje() });
  d.pode = (perm, oid = obraId) => podeNa(d, perm, oid);
  d.daObra = d.regional ? conteineres.filter((c) => d.obrasL[c.obra_id]) : conteineres.filter((c) => c.obra_id === obraId);
  d.contratosObra = (oid = obraId) => contratos.filter((k) => (oid === 'REGIONAL' ? !!d.obrasL[k.obra_id] : k.obra_id === oid) ||
    conteineres.some((c) => c.contrato_id === k.id && (oid === 'REGIONAL' ? !!d.obrasL[c.obra_id] : c.obra_id === oid)));
  d.doContrato = (kid, oid = obraId) => conteineres.filter((c) => c.contrato_id === kid && (oid === 'REGIONAL' ? !!d.obrasL[c.obra_id] : c.obra_id === oid));
  d.fatura = (kid, oid, mes) => faturas.find((f) => f.contrato_id === kid && f.obra_id === oid && f.mes === mes && f.ativo !== false);
  d.aReceber = d.regional ? [] : transf.filter((t) => t.status === 'ENVIADA' && t.obra_destino_id === obraId);
  return d;
}

/** Dias úteis (segunda a sexta) entre dois dias, sem contar o primeiro. */
export function diasUteis(de, ate) {
  let n = 0;
  for (let x = LocCalculo.dn(de) + 1; x <= LocCalculo.dn(ate); x++) { const w = new Date(x * 86400000).getUTCDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}

/** Pedido de retirada atrasado: passou do prazo (dias úteis) e a locadora não retirou. */
export const retiradaAtrasada = (c, d) => c.situacao === 'RETIRADA_PEDIDA' && c.retirada_pedida_em && diasUteis(c.retirada_pedida_em, hoje()) > d.diasRetirada;

/** Situação da vigência de um contrato. */
export function vigenciaContrato(k) {
  if (!k.vigencia_fim) return { nome: 'Sem prazo final', tipo: 'neutro', dias: null };
  const dias = LocCalculo.dn(k.vigencia_fim) - LocCalculo.dn(hoje());
  if (dias < 0) return { nome: 'Vencido', tipo: 'erro', dias };
  if (dias <= 30) return { nome: `Vence em ${dias} dia(s)`, tipo: 'alerta', dias };
  return { nome: 'Vigente', tipo: 'ok', dias };
}

/** Indicadores da tela inicial, calculados no aparelho. */
export function indicadores(d) {
  const ativos = d.daObra.filter(ativo);
  const locados = ativos.filter((c) => c.posse === 'LOCADO');
  const h0 = hoje();
  const iniMes = h0.slice(0, 8) + '01';
  let mes = 0;
  d.daObra.filter((c) => c.posse === 'LOCADO' && c.ativo !== false).forEach((c) => {
    if (!c.data_retirada || c.data_retirada >= iniMes) mes += d.custoPeriodo(c, iniMes, h0);
  });
  const extras = d.custos.filter((x) => x.ativo !== false && x.data >= iniMes && x.data <= h0 && (d.regional ? !!d.obrasL[x.obra_id] : x.obra_id === d.obraId))
    .reduce((t, x) => t + Number(x.valor || 0), 0);
  const contratos = d.contratosObra().filter((k) => k.ativo !== false);
  return {
    locados: locados.length, proprios: ativos.filter((c) => c.posse === 'PROPRIO').length,
    pedidos: locados.filter((c) => c.situacao === 'RETIRADA_PEDIDA').length,
    atrasados: locados.filter((c) => retiradaAtrasada(c, d)).length,
    vencendo: contratos.filter((k) => { const v = vigenciaContrato(k); return v.dias !== null && v.dias <= 30 && d.doContrato(k.id).some(ativo); }).length,
    custoMes: Math.round(mes * 100) / 100, extrasMes: Math.round(extras * 100) / 100,
    mensal: Math.round(locados.reduce((t, c) => t + Number(d.vigente(c) || 0), 0) * 100) / 100,
    receber: d.aReceber.length
  };
}

/* ---------------- interface ---------------- */
export function cabecalhoCont(titulo, obra, extra = null, voltar = '#/conteineres', voltarNome = 'Contêineres') {
  return h('div', { class: 'ferr-cab' },
    h('a', { href: voltar, class: 'btn-link' }, icone('voltar'), voltarNome),
    h('h1', { class: 'titulo-tela' }, titulo, obra ? h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo) : null),
    extra);
}

/* ---------------- documentos ---------------- */
export async function abrirDocumento(id) {
  const local = await db.get('arquivos', id);
  let r = local?.base64 ? { mime: local.mime, base64: String(local.base64).replace(/^data:[^,]*,/, ''), nome: local.nome || 'documento' } : null;
  if (!r) {
    if (!navigator.onLine) return toast('Documento indisponível sem internet.', 'erro');
    try { r = await chamar('cont.arq.obter', { id }); } catch (e) { return toast(e.message, 'erro'); }
  }
  if (String(r.mime).startsWith('image/')) {
    modal('Documento', h('img', { src: `data:${r.mime};base64,${r.base64}`, alt: 'Documento', class: 'foto-grande' }));
  } else {
    baixarBase64(r.base64, r.nome || 'documento.pdf', r.mime);
  }
}

/** Lê um arquivo escolhido (PDF ou imagem) e guarda para envio. Devolve o registro guardado. */
export async function lerArquivo(file, { obraId, conteinerId = '', contratoId = '', tipo }) {
  const MAX = 5 * 1024 * 1024;
  if (!file) return null;
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast('Use PDF, JPEG, PNG ou WebP.', 'erro'); return null; }
  if (file.size > MAX) { toast('Arquivo acima de 5 MB.', 'erro'); return null; }
  const base64 = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = falha; r.readAsDataURL(file); });
  const { sync } = await import('../../core/sync.js');
  return sync.guardarArquivo({ id: crypto.randomUUID(), obra_id: obraId, tipo, mime: file.type, base64, nome: file.name, conteiner_id: conteinerId,
    contrato_id: contratoId, acao: 'cont.arq.enviar', capturado_em: new Date().toISOString() });
}

/** Lista de documentos com botão para abrir. */
export function listaDocs(ids, d, remover = null) {
  const arqs = Object.fromEntries(d.arquivos.map((a) => [a.id, a]));
  if (!ids || !ids.length) return h('p', { class: 'ajuda' }, 'Nenhum documento.');
  return h('ul', { class: 'lista-simples' }, ids.map((x, i) => h('li', { class: 'doc-item' }, icone('lista'),
    h('button', { class: 'btn-link', 'data-teste': 'abrir-doc', onclick: () => abrirDocumento(x) }, (TIPOS_DOC[arqs[x]?.tipo] || 'Documento') + ' ' + (i + 1) + (arqs[x]?.nome ? ' · ' + arqs[x].nome : '')),
    remover ? h('button', { class: 'btn btn-link', onclick: () => remover(x) }, 'Retirar') : null)));
}

export function linhaTempo(movs, moedaFn) {
  if (!movs || !movs.length) return vazio('Sem movimentações registradas.', 'auditoria');
  return h('ol', { class: 'linha-tempo' }, movs.map((m) => {
    const det = m.detalhes || {};
    const dp = m.depois || {};
    const txt = [
      m.situacao_anterior && m.situacao_nova && m.situacao_anterior !== m.situacao_nova ? `${SITUACOES[m.situacao_anterior]?.nome || m.situacao_anterior} → ${SITUACOES[m.situacao_nova]?.nome || m.situacao_nova}` : '',
      m.tipo === 'VALOR' && dp.valor_mensal !== undefined ? `A partir de ${fmtDia(dp.vigencia_inicio)}: ${moedaFn(dp.valor_mensal)}/mês` : '',
      m.tipo === 'PEDIDO_RETIRADA' ? 'Pedido em ' + fmtDia(det.data) + (det.protocolo ? ' · protocolo ' + det.protocolo : '') : '',
      det.data_retirada ? 'Retirado em ' + fmtDia(det.data_retirada) : '',
      det.dias_apos_pedido !== undefined && det.dias_apos_pedido !== '' ? det.dias_apos_pedido + ' dia(s) após o pedido' : '',
      det.custo_total !== undefined && det.custo_total !== '' ? 'Aluguel ' + moedaFn(det.custo_total) : '',
      det.nota ? 'Nota ' + det.nota : '', det.obra_destino ? 'Para ' + det.obra_destino : '', det.obra_origem ? 'Da obra ' + det.obra_origem : '',
      m.tipo === 'FATURA' && det.valor !== undefined ? `Fatura ${moedaFn(det.valor)} · calculado ${moedaFn(det.calculado)}` : (det.valor ? moedaFn(det.valor) : ''),
      m.motivo
    ].filter(Boolean);
    return h('li', { class: 'lt-item lt-l-' + String(m.tipo).toLowerCase() },
      h('div', { class: 'lt-cab' }, h('strong', {}, m.tipo_nome || m.tipo), h('small', {}, dataHora(m.data_hora) + (m.obra ? ' · ' + m.obra : ''))),
      txt.length ? h('p', {}, txt.join(' · ')) : null,
      h('small', { class: 'ajuda' }, 'Registrado por ' + (m.usuario || '—')));
  }));
}
