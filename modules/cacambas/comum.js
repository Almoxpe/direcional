/**
 * Caçambas — utilitários das telas: dados locais, permissões por obra, situações, preço vigente e
 * totais calculados no aparelho (mesma regra do servidor, em calculo.js), arquivos e histórico.
 */
import { h, icone, selo, modal, toast, vazio, dataHora } from '../../core/ui.js';
import { db } from '../../core/db.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { baixarBase64 } from '../ferramentaria/comum.js';
import { LocCalculo } from '../locacoes/calculo.js';
import { CacCalculo } from './calculo.js';

export { LocCalculo, CacCalculo };
export { ficha, moeda, lerValor, mensagemFila, pendente } from '../reobra/comum.js';

export const SITUACOES = {
  SOLICITADA: { nome: 'Solicitada', tipo: 'alerta' },
  NA_OBRA: { nome: 'Na obra', tipo: 'ok' },
  ENCERRADA: { nome: 'Encerrada', tipo: 'neutro' },
  CANCELADA: { nome: 'Cancelada', tipo: 'neutro' }
};
export const SIT_MEDICAO = {
  ABERTA: { nome: 'Aberta', tipo: 'info' },
  FECHADA: { nome: 'Fechada', tipo: 'alerta' },
  APROVADA: { nome: 'Aprovada', tipo: 'ok' },
  CANCELADA: { nome: 'Cancelada', tipo: 'neutro' }
};
export const MODALIDADES = { ESTACIONARIA: 'Estacionária', BASCULANTE: 'Basculante' };
export const CLASSES = { CLASSE_A: 'Classe A – entulho (concreto, alvenaria, argamassa)', CLASSE_B: 'Classe B – madeira, plástico, papel, metal',
  GESSO: 'Gesso', MISTO: 'Misto', OUTRO: 'Outros' };
export const CLASSES_CURTAS = { CLASSE_A: 'Classe A', CLASSE_B: 'Classe B', GESSO: 'Gesso', MISTO: 'Misto', OUTRO: 'Outros' };
export const COMPROVANTES = { TICKET: 'Ticket', CTR: 'CTR', MTR: 'MTR', NOTA: 'Nota fiscal', OUTRO: 'Outro' };
export const EVENTOS = { TROCA: 'Troca', SAIDA: 'Saída', VIAGENS: 'Viagens', ESTORNO: 'Estorno' };
export const PERIODICIDADES = { SEMANAL: 'Semanal (segunda a domingo)', QUINZENAL: 'Quinzenal (1 a 15 e 16 ao fim do mês)', MENSAL: 'Mensal' };
export const PENDENCIAS = { SEM_COMPROVANTE: 'Sem comprovante', SEM_PRECO: 'Sem preço', VALOR_ALTERADO: 'Valor alterado à mão' };
export const TIPOS_ARQ = { COMPROVANTE: 'Comprovante', FOTO: 'Foto', NOTA: 'Nota fiscal', MEDICAO: 'PDF da medição', OUTRO: 'Outro' };
export const MAX_ARQ = 5;

export const seloSituacao = (s) => selo(SITUACOES[s]?.nome || s, SITUACOES[s]?.tipo || 'neutro');
export const seloMedicao = (s) => selo(SIT_MEDICAO[s]?.nome || s, SIT_MEDICAO[s]?.tipo || 'neutro');

/** Dia de hoje no horário de Recife (AAAA-MM-DD). */
export const hoje = () => LocCalculo.hoje(new Date());
export const fmtDia = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—');
export const diaDe = (iso) => LocCalculo.dataLocal(iso);
export const valorTxt = (v) => (Number(v) > 0 ? String(v).replace('.', ',') : '');
export const volTxt = (v) => (Math.round(Number(v || 0) * 100) / 100).toLocaleString('pt-BR') + ' m³';

/** Valor de um <input type="datetime-local"> com a data e hora de agora (do aparelho). */
export function agoraLocal() {
  const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}
/** ISO de um valor de <input type="datetime-local">. */
export const isoDe = (v) => (v ? new Date(v).toISOString() : '');
export const localDe = (iso) => (iso ? new Date(Date.parse(iso) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

async function param(chave, padrao) {
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === chave && x.escopo === 'GLOBAL');
  return p && p.valor !== '' && p.valor !== undefined ? Number(p.valor) : padrao;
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
export const nomeUsuario = () => auth.usuario?.nome || auth.usuario?.email || '';

export const rotulo = (c, d) => (c ? (c.numero ? 'Nº ' + c.numero : 'Sem número') + (d ? ' – ' + d.nomeTipo(c) : '') : '—');

/* ---------------- dados locais ---------------- */
export async function dadosCac(obraId) {
  const nomes = ['CAC_OBRAS', 'CACAMBAS', 'RETIRADAS_CACAMBA', 'MEDICOES_CACAMBA', 'PRECOS_CACAMBA', 'CONFIG_FORN_CACAMBA', 'ARQUIVOS_CACAMBA', 'TIPOS_CACAMBA', 'FORNECEDORES'];
  const [obras, cacambas, retiradas, medicoes, precos, config, arquivos, tipos, fornecedores] = await Promise.all(nomes.map((t) => db.todos(t)));
  const d = { obraId, cacambas, retiradas, medicoes, precos, config, arquivos, tipos, fornecedores,
    horasPedido: await param('CAC_HORAS_PEDIDO', 24), diasSemTroca: await param('CAC_DIAS_SEM_TROCA', 7), diasFechar: await param('CAC_DIAS_FECHAR_MEDICAO', 3) };
  d.regional = obraId === 'REGIONAL';
  d.obrasL = Object.fromEntries(obras.map((o) => [o.id, o]));
  const naObra = (x) => (d.regional ? !!d.obrasL[x.obra_id] : x.obra_id === obraId);
  d.codObra = (id) => d.obrasL[id]?.codigo || '—';
  d.cacamba = (id) => cacambas.find((c) => c.id === id);
  d.medicao = (id) => medicoes.find((m) => m.id === id);
  d.tipo = (id) => tipos.find((t) => t.id === id);
  d.fornecedor = (id) => fornecedores.find((f) => f.id === id);
  d.nomeTipo = (c) => d.tipo(c.tipo_id)?.nome || 'Sem tipo';
  d.nomeForn = (x) => d.fornecedor(x.fornecedor_id)?.nome || '';
  d.pode = (perm, oid = obraId) => podeNa(d, perm, oid);
  d.daObra = cacambas.filter(naObra);
  d.retiradasObra = retiradas.filter((r) => r.ativo !== false && naObra(r));
  d.medicoesObra = medicoes.filter(naObra);
  d.retiradasDe = (id) => retiradas.filter((r) => r.cacamba_id === id).sort((a, b) => (a.data_hora < b.data_hora ? -1 : 1));
  d.periodicidade = (fornId) => config.find((x) => x.ativo !== false && x.fornecedor_id === fornId)?.periodicidade || 'MENSAL';
  d.configDe = (fornId) => config.find((x) => x.fornecedor_id === fornId);
  d.preco = (oid, fornId, tipoId, dia) => CacCalculo.precoVigente(precos, oid, fornId, tipoId, dia);
  d.itensMedicao = (m) => CacCalculo.itensMedicao(m, retiradas);
  return d;
}

/** Pedido atrasado: a caçamba não chegou no prazo do parâmetro. */
export const pedidoAtrasado = (c, d) => c.situacao === 'SOLICITADA' && c.pedido_em && (Date.now() - Date.parse(c.pedido_em)) / 3600000 >= d.horasPedido;
/** Dias desde a última troca (ou a entrada) da estacionária na obra. */
export function diasSemTroca(c, d) {
  if (c.situacao !== 'NA_OBRA' || c.modalidade !== 'ESTACIONARIA') return null;
  const ini = CacCalculo.inicioCiclo(c, d.retiradas);
  return ini ? LocCalculo.dn(hoje()) - LocCalculo.dn(ini) : null;
}
/** Diária de permanência que a estacionária teria hoje (será lançada na troca ou saída). */
export function permanenciaHoje(c, d) {
  if (c.situacao !== 'NA_OBRA' || c.modalidade !== 'ESTACIONARIA') return null;
  const ini = CacCalculo.inicioCiclo(c, d.retiradas);
  return ini ? CacCalculo.permanencia(ini, hoje(), d.preco(c.obra_id, c.fornecedor_id, c.tipo_id, hoje())) : null;
}

/** Medições a fechar: abertas com período vencido e períodos com lançamentos sem medição. */
export function medicoesAFechar(d) {
  const h0 = LocCalculo.dn(hoje());
  const abertas = d.medicoesObra.filter((m) => m.situacao === 'ABERTA');
  const r = abertas.filter((m) => h0 - LocCalculo.dn(m.ate) > 0).map((m) => ({ medicao: m, fornecedor_id: m.fornecedor_id, de: m.de, ate: m.ate }));
  const sem = {};
  d.retiradasObra.forEach((x) => {
    if (x.medicao_id || !x.dia) return;
    if (abertas.some((m) => m.obra_id === x.obra_id && m.fornecedor_id === x.fornecedor_id && x.dia <= m.ate)) return;
    const p = CacCalculo.periodo(d.periodicidade(x.fornecedor_id), x.dia);
    if (h0 - LocCalculo.dn(p.ate) <= 0) return;
    const k = x.obra_id + '|' + x.fornecedor_id + '|' + p.de;
    (sem[k] = sem[k] || { medicao: null, obra_id: x.obra_id, fornecedor_id: x.fornecedor_id, de: p.de, ate: p.ate, n: 0 }).n++;
  });
  return r.concat(Object.values(sem));
}

/** Indicadores da tela inicial, calculados no aparelho. */
export function indicadores(d) {
  const h0 = hoje();
  const iniMes = h0.slice(0, 8) + '01';
  const mes = d.retiradasObra.filter((r) => r.dia >= iniMes && r.dia <= h0);
  const t = CacCalculo.totais(mes);
  return {
    naObra: d.daObra.filter((c) => c.situacao === 'NA_OBRA' && c.modalidade === 'ESTACIONARIA').length,
    pedidos: d.daObra.filter((c) => c.situacao === 'SOLICITADA').length,
    atrasados: d.daObra.filter((c) => pedidoAtrasado(c, d)).length,
    semTroca: d.daObra.filter((c) => (diasSemTroca(c, d) ?? 0) > d.diasSemTroca).length,
    retiradasMes: t.retiradas, viagensMes: t.viagens, volumeMes: t.volume, gastoMes: t.valor,
    aFechar: medicoesAFechar(d).length,
    aAprovar: d.medicoesObra.filter((m) => m.situacao === 'FECHADA').length,
    semComprovante: d.retiradasObra.filter((r) => CacCalculo.pendencias(r).includes('SEM_COMPROVANTE')).length
  };
}

/* ---------------- interface ---------------- */
export function cabecalhoCac(titulo, obra, extra = null, voltar = '#/cacambas', voltarNome = 'Caçambas') {
  return h('div', { class: 'ferr-cab' },
    h('a', { href: voltar, class: 'btn-link' }, icone('voltar'), voltarNome),
    h('h1', { class: 'titulo-tela' }, titulo, obra ? h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo) : null),
    extra);
}

export function selosPendencia(r) {
  return CacCalculo.pendencias(r).map((p) => selo(PENDENCIAS[p], p === 'VALOR_ALTERADO' ? 'info' : 'alerta'));
}

/* ---------------- arquivos ---------------- */
export async function abrirArquivo(id) {
  const local = await db.get('arquivos', id);
  let r = local?.base64 ? { mime: local.mime, base64: String(local.base64).replace(/^data:[^,]*,/, ''), nome: local.nome || 'arquivo' } : null;
  if (!r) {
    if (!navigator.onLine) return toast('Arquivo indisponível sem internet.', 'erro');
    try { r = await chamar('cac.arq.obter', { id }); } catch (e) { return toast(e.message, 'erro'); }
  }
  if (String(r.mime).startsWith('image/')) {
    modal('Arquivo', h('img', { src: `data:${r.mime};base64,${r.base64}`, alt: 'Arquivo', class: 'foto-grande' }));
  } else {
    baixarBase64(r.base64, r.nome || 'arquivo.pdf', r.mime);
  }
}

/** Lê um arquivo escolhido (PDF ou imagem) e guarda para envio. Devolve o registro guardado. */
export async function lerArquivo(file, { obraId, cacambaId = '', retiradaId = '', medicaoId = '', tipo }) {
  const MAX = 5 * 1024 * 1024;
  if (!file) return null;
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast('Use PDF, JPEG, PNG ou WebP.', 'erro'); return null; }
  if (file.size > MAX) { toast('Arquivo acima de 5 MB.', 'erro'); return null; }
  const base64 = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = falha; r.readAsDataURL(file); });
  const { sync } = await import('../../core/sync.js');
  return sync.guardarArquivo({ id: crypto.randomUUID(), obra_id: obraId, tipo, mime: file.type, base64, nome: file.name, cacamba_id: cacambaId,
    retirada_id: retiradaId, medicao_id: medicaoId, acao: 'cac.arq.enviar', capturado_em: new Date().toISOString() });
}

/** Lista de arquivos com botão para abrir. */
export function listaArquivos(ids, d) {
  const arqs = Object.fromEntries(d.arquivos.map((a) => [a.id, a]));
  if (!ids || !ids.length) return h('p', { class: 'ajuda' }, 'Nenhum arquivo.');
  return h('ul', { class: 'lista-simples' }, ids.map((x, i) => h('li', { class: 'doc-item' }, icone(arqs[x]?.tipo === 'FOTO' ? 'camera' : 'lista'),
    h('button', { class: 'btn-link', 'data-teste': 'abrir-arquivo', onclick: () => abrirArquivo(x) },
      (TIPOS_ARQ[arqs[x]?.tipo] || 'Arquivo') + ' ' + (i + 1) + (arqs[x]?.nome ? ' · ' + arqs[x].nome : '')))));
}

/**
 * Área para anexar comprovantes e fotos num formulário: devolve { el, ids }.
 * Tirar foto usa a câmera; anexar aceita PDF ou imagem.
 */
export function areaAnexos({ obraId, cacambaId = '', retiradaId = '', d, rotuloBotao = 'Anexar comprovante ou foto' }) {
  const ids = [];
  const el = h('div', { class: 'docs-lista' });
  const tipo = h('select', { 'aria-label': 'Tipo do arquivo' }, ['COMPROVANTE', 'FOTO', 'NOTA', 'OUTRO'].map((k) => h('option', { value: k }, TIPOS_ARQ[k])));
  const arq = h('input', { type: 'file', accept: 'application/pdf,image/*', hidden: true, 'data-teste': 'cac-arquivo' });
  const desenhar = () => {
    const nomes = Object.fromEntries(d.arquivos.map((a) => [a.id, a]));
    el.replaceChildren(...ids.map((x, i) => h('div', { class: 'doc-item' }, icone('lista'), h('span', {}, (TIPOS_ARQ[nomes[x]?.tipo] || 'Arquivo') + ' ' + (i + 1) + (nomes[x]?.nome ? ' · ' + nomes[x].nome : '')),
      h('button', { type: 'button', class: 'btn btn-link', onclick: () => { ids.splice(i, 1); desenhar(); } }, icone('fechar'), 'Remover'))),
    ids.length < MAX_ARQ ? h('div', { class: 'form-linha form-linha-acao' }, tipo, h('button', { type: 'button', class: 'btn btn-sec', 'data-teste': 'cac-anexar', onclick: () => arq.click() },
      icone('camera'), rotuloBotao)) : h('small', { class: 'ajuda' }, `Limite de ${MAX_ARQ} arquivos.`), arq);
  };
  arq.addEventListener('change', async () => {
    const a = await lerArquivo(arq.files[0], { obraId, cacambaId, retiradaId, tipo: tipo.value });
    arq.value = '';
    if (a) { d.arquivos.push({ id: a.id, tipo: a.tipo, nome: a.nome }); ids.push(a.id); desenhar(); }
  });
  desenhar();
  return { el, ids };
}

const NOMES_MOV = { SOLICITACAO: 'Pedido ao fornecedor', ENTRADA: 'Entrada na obra', TROCA: 'Troca', SAIDA: 'Saída', VIAGENS: 'Viagens', CANCELAMENTO: 'Pedido cancelado',
  ALTERACAO: 'Alteração', VALOR: 'Correção de valor', ESTORNO: 'Estorno', COMPROVANTE: 'Comprovante', DOCUMENTO: 'Arquivo', PRECO: 'Tabela de preços', MEDICAO: 'Medição' };

export function linhaTempo(movs, moedaFn) {
  if (!movs || !movs.length) return vazio('Sem movimentações registradas.', 'auditoria');
  return h('ol', { class: 'linha-tempo' }, movs.map((m) => {
    const det = m.detalhes || {};
    const txt = [
      m.situacao_anterior && m.situacao_nova && m.situacao_anterior !== m.situacao_nova ? `${SITUACOES[m.situacao_anterior]?.nome || m.situacao_anterior} → ${SITUACOES[m.situacao_nova]?.nome || m.situacao_nova}` : '',
      det.pedido_em ? 'Pedido ' + dataHora(det.pedido_em) : '', det.entrada_em ? 'Entrada ' + dataHora(det.entrada_em) : '',
      det.data_hora ? dataHora(det.data_hora) : '', det.quantidade && m.tipo === 'VIAGENS' ? det.quantidade + ' viagem(ns)' : (det.viagens ? det.viagens + ' viagem(ns)' : ''),
      det.total !== undefined ? 'Total ' + moedaFn(det.total) : '', det.permanencia ? 'Permanência ' + moedaFn(det.permanencia) : '',
      det.comprovante ? 'Comprovante ' + det.comprovante : '', det.comprovante_numero ? 'Comprovante ' + det.comprovante_numero : '',
      det.numero_nova ? 'Nova caçamba nº ' + det.numero_nova : '', det.protocolo ? 'Protocolo ' + det.protocolo : '', det.medicao ? 'Medição ' + det.medicao : '',
      m.motivo
    ].filter(Boolean);
    return h('li', { class: 'lt-item lt-l-' + String(m.tipo).toLowerCase() },
      h('div', { class: 'lt-cab' }, h('strong', {}, m.tipo_nome || NOMES_MOV[m.tipo] || m.tipo), h('small', {}, dataHora(m.data_hora))),
      txt.length ? h('p', {}, txt.join(' · ')) : null,
      h('small', { class: 'ajuda' }, 'Registrado por ' + (m.usuario || '—')));
  }));
}
