/**
 * Locações — utilitários das telas: dados locais, permissões por obra, situações, custo
 * calculado no aparelho (mesma regra do servidor, em calculo.js) e documentos.
 */
import { h, icone, selo, modal, toast, vazio, dataHora } from '../../core/ui.js';
import { db } from '../../core/db.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { baixarBase64 } from '../ferramentaria/comum.js';
import { LocCalculo } from './calculo.js';

export { LocCalculo };
export { ficha, moeda, lerValor, mensagemFila, pendente, parametro } from '../reobra/comum.js';

export const SITUACOES = {
  EM_OPERACAO: { nome: 'Em operação', tipo: 'ok' },
  PARADA: { nome: 'Parada', tipo: 'alerta' },
  DEVOLVIDA: { nome: 'Devolvida', tipo: 'neutro' },
  TRANSFERIDA: { nome: 'Transferida', tipo: 'neutro' },
  DISPONIVEL: { nome: 'Disponível', tipo: 'info' },
  MANUTENCAO: { nome: 'Em manutenção', tipo: 'alerta' },
  EM_TRANSFERENCIA: { nome: 'Em transferência', tipo: 'info' },
  BAIXADA: { nome: 'Baixada', tipo: 'neutro' }
};
export const ENCERRADAS = ['DEVOLVIDA', 'TRANSFERIDA', 'BAIXADA'];
export const TIPOS_DOC = { CONTRATO: 'Contrato', NOTA: 'Nota fiscal', FOTO: 'Foto', LAUDO: 'Laudo', OUTRO: 'Outro', FOTO_DEVOLUCAO: 'Foto da devolução' };
export const TIPOS_CUSTO = { CONSERTO: 'Conserto', PECA: 'Peça', OUTRO: 'Outro' };

export const seloSituacao = (s) => selo(SITUACOES[s]?.nome || s, SITUACOES[s]?.tipo || 'neutro');
export const rotulo = (m) => (m ? (m.codigo ? m.codigo + ' – ' : '') + m.descricao : '—');
export const ativa = (m) => m.ativo !== false && !ENCERRADAS.includes(m.situacao);

/** Dia de hoje no horário de Recife (AAAA-MM-DD). */
export const hoje = () => LocCalculo.hoje(new Date());
/** AAAA-MM-DD → DD/MM/AAAA */
export const fmtDia = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—');
export const valorTxt = (v) => (Number(v) > 0 ? String(v).replace('.', ',') : '');

/** Motivos de parada (parâmetro LOC_MOTIVOS_PARADA). */
export async function motivosParada() {
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === 'LOC_MOTIVOS_PARADA' && x.escopo === 'GLOBAL');
  const txt = p?.valor || 'OPERACAO:Operação, CHUVA:Chuva, FALTA_FRENTE:Falta de frente, DEFEITO_LOCADORA:Defeito da locadora, OUTRO:Outro';
  const m = {};
  txt.split(',').forEach((x) => { const i = x.indexOf(':'); if (i > 0) m[x.slice(0, i).trim().toUpperCase()] = x.slice(i + 1).trim(); });
  if (!m.DEFEITO_LOCADORA) m.DEFEITO_LOCADORA = 'Defeito da locadora';
  return m;
}

async function diasMes() {
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === 'LOC_DIAS_MES' && x.escopo === 'GLOBAL');
  return Number(p?.valor) || 30;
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

/* ---------------- dados locais ---------------- */
export async function dadosLoc(obraId) {
  const nomes = ['LOC_OBRAS', 'MAQUINAS', 'VALORES_LOCACAO', 'PARADAS', 'CUSTOS_MAQUINA', 'TRANSF_MAQUINAS', 'ARQUIVOS_LOCACAO', 'CATEGORIAS_MAQUINA', 'FORNECEDORES', 'EQUIPAMENTOS'];
  const [obras, maquinas, valores, paradas, custos, transf, arquivos, categorias, fornecedores, equipamentos] = await Promise.all(nomes.map((t) => db.todos(t)));
  const dm = await diasMes();
  const d = { obraId, maquinas, valores, paradas, custos, transf, arquivos, categorias, fornecedores, equipamentos, diasMes: dm };
  d.regional = obraId === 'REGIONAL';
  d.obrasL = Object.fromEntries(obras.map((o) => [o.id, o]));
  d.codObra = (id) => d.obrasL[id]?.codigo || '—';
  d.maquina = (id) => maquinas.find((m) => m.id === id);
  d.categoria = (id) => categorias.find((c) => c.id === id);
  d.fornecedor = (id) => fornecedores.find((f) => f.id === id);
  d.nomeCat = (m) => d.categoria(m.categoria_id)?.nome || 'Sem categoria';
  d.nomeForn = (m) => d.fornecedor(m.fornecedor_id)?.nome || '';
  d.valoresDe = (id) => valores.filter((v) => v.maquina_id === id);
  d.paradasDe = (id) => paradas.filter((p) => p.maquina_id === id).sort((a, b) => (a.inicio < b.inicio ? 1 : -1));
  d.custosDe = (id) => custos.filter((c) => c.maquina_id === id).sort((a, b) => (a.data < b.data ? 1 : -1));
  d.paradaAberta = (id) => paradas.find((p) => p.maquina_id === id && p.aberta && p.ativo !== false) || null;
  d.custo = (m, ate) => LocCalculo.calcular(m, d.valoresDe(m.id), d.paradasDe(m.id), { ate: ate || hoje(), diasMes: dm });
  d.custoPeriodo = (m, de, ate) => LocCalculo.custoNoPeriodo(m, d.valoresDe(m.id), d.paradasDe(m.id), de, ate, { diasMes: dm });
  d.vigente = (m) => (m.tipo === 'LOCADA' ? LocCalculo.valorVigente(m, d.valoresDe(m.id), hoje()) : null);
  d.pode = (perm, oid = obraId) => podeNa(d, perm, oid);
  d.daObra = d.regional ? maquinas.filter((m) => d.obrasL[m.obra_id]) : maquinas.filter((m) => m.obra_id === obraId);
  d.aReceber = d.regional ? [] : transf.filter((t) => t.status === 'ENVIADA' && t.obra_destino_id === obraId);
  d.enviadas = d.regional ? [] : transf.filter((t) => t.status === 'ENVIADA' && t.obra_origem_id === obraId);
  return d;
}

/** Indicadores da tela inicial, calculados no aparelho. */
export function indicadores(d) {
  const ativas = d.daObra.filter(ativa);
  const locadas = ativas.filter((m) => m.tipo === 'LOCADA');
  const h0 = hoje();
  const iniMes = h0.slice(0, 8) + '01';
  let mes = 0, acumulado = 0;
  d.daObra.filter((m) => m.tipo === 'LOCADA' && m.situacao !== 'BAIXADA').forEach((m) => {
    if (!m.data_devolucao || m.data_devolucao >= iniMes) mes += d.custoPeriodo(m, iniMes, h0);
  });
  locadas.forEach((m) => { acumulado += d.custo(m).total; });
  return {
    locadas: locadas.length, proprias: ativas.filter((m) => m.tipo === 'PROPRIA').length,
    paradas: ativas.filter((m) => m.situacao === 'PARADA').length,
    previsaoVencida: locadas.filter((m) => m.previsao_devolucao && m.previsao_devolucao < h0).length,
    custoMes: Math.round(mes * 100) / 100, custoAcumulado: Math.round(acumulado * 100) / 100, receber: d.aReceber.length
  };
}

/* ---------------- interface ---------------- */
export function cabecalhoLoc(titulo, obra, extra = null, voltar = '#/locacoes', voltarNome = 'Locações') {
  return h('div', { class: 'ferr-cab' },
    h('a', { href: voltar, class: 'btn-link' }, icone('voltar'), voltarNome),
    h('h1', { class: 'titulo-tela' }, titulo, obra ? h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo) : null),
    extra);
}

/** Memória de cálculo do custo, trecho a trecho. */
export function memoriaCalculo(c, moedaFn) {
  if (!c.trechos.length) return h('p', { class: 'ajuda' }, 'Sem custo de locação.');
  return h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta tabela-memoria', 'data-teste': 'memoria-calculo' },
    h('tr', {}, ['Período', 'Modalidade', 'Valor', 'Cálculo', 'Custo'].map((x) => h('th', {}, x))),
    c.trechos.map((t) => h('tr', {},
      h('td', { 'data-rotulo': 'Período' }, fmtDia(t.de) + ' a ' + fmtDia(t.ate)),
      h('td', { 'data-rotulo': 'Modalidade' }, t.modalidade === 'MENSAL' ? 'Mensal' : 'Diária'),
      h('td', { 'data-rotulo': 'Valor' }, moedaFn(t.valor) + (t.modalidade === 'MENSAL' ? '/mês' : '/dia')),
      h('td', { 'data-rotulo': 'Cálculo' }, (t.modalidade === 'MENSAL'
        ? `${t.meses} mês(es) + ${t.dias_restantes} dia(s)`
        : `${t.dias} dia(s)`) + (t.dias_descontados ? ` − ${t.dias_descontados} dia(s) por defeito da locadora (${moedaFn(t.desconto)})` : '')),
      h('td', { 'data-rotulo': 'Custo' }, moedaFn(t.custo)))),
    h('tr', { class: 'linha-total' }, h('td', { colspan: 4 }, `Total: ${c.dias_corridos} dia(s) corridos, ${c.dias_cobrados} cobrado(s)`), h('td', {}, h('strong', { 'data-teste': 'custo-total' }, moedaFn(c.total))))));
}

/* ---------------- documentos ---------------- */
export async function abrirDocumento(id) {
  const local = await db.get('arquivos', id);
  let r = local?.base64 ? { mime: local.mime, base64: String(local.base64).replace(/^data:[^,]*,/, ''), nome: local.nome || 'documento' } : null;
  if (!r) {
    if (!navigator.onLine) return toast('Documento indisponível sem internet.', 'erro');
    try { r = await chamar('loc.arq.obter', { id }); } catch (e) { return toast(e.message, 'erro'); }
  }
  if (String(r.mime).startsWith('image/')) {
    modal('Documento', h('img', { src: `data:${r.mime};base64,${r.base64}`, alt: 'Documento', class: 'foto-grande' }));
  } else {
    baixarBase64(r.base64, r.nome || 'documento.pdf', r.mime);
  }
}

/** Lê um arquivo escolhido (PDF ou imagem) e guarda para envio. Devolve o registro guardado. */
export async function lerArquivo(file, { obraId, maquinaId, tipo }) {
  const MAX = 5 * 1024 * 1024;
  if (!file) return null;
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast('Use PDF, JPEG, PNG ou WebP.', 'erro'); return null; }
  if (file.size > MAX) { toast('Arquivo acima de 5 MB.', 'erro'); return null; }
  const base64 = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = falha; r.readAsDataURL(file); });
  const { sync } = await import('../../core/sync.js');
  return sync.guardarArquivo({ id: crypto.randomUUID(), obra_id: obraId, tipo, mime: file.type, base64, nome: file.name, maquina_id: maquinaId,
    acao: 'loc.arq.enviar', capturado_em: new Date().toISOString() });
}

export function linhaTempo(movs, moedaFn) {
  if (!movs || !movs.length) return vazio('Sem movimentações registradas.', 'auditoria');
  return h('ol', { class: 'linha-tempo' }, movs.map((m) => {
    const det = m.detalhes || {};
    const dp = m.depois || {};
    const txt = [
      m.situacao_anterior && m.situacao_nova && m.situacao_anterior !== m.situacao_nova ? `${SITUACOES[m.situacao_anterior]?.nome || m.situacao_anterior} → ${SITUACOES[m.situacao_nova]?.nome || m.situacao_nova}` : '',
      m.tipo === 'VALOR' ? `A partir de ${fmtDia(dp.vigencia_inicio)}: ${dp.modalidade === 'MENSAL' ? moedaFn(dp.valor_mensal) + '/mês' : moedaFn(dp.valor_diario) + '/dia'}` : '',
      m.tipo === 'PREVISAO' ? 'Previsão: ' + (dp.previsao_devolucao ? fmtDia(dp.previsao_devolucao) : 'sem previsão') : '',
      det.data_devolucao ? 'Devolução em ' + fmtDia(det.data_devolucao) : '', det.custo_total !== undefined && det.custo_total !== '' ? 'Custo ' + moedaFn(det.custo_total) : '',
      det.nota ? 'Nota ' + det.nota : '', det.obra_destino ? 'Para ' + det.obra_destino : '', det.obra_origem ? 'Da obra ' + det.obra_origem : '',
      det.valor ? moedaFn(det.valor) : '', m.motivo
    ].filter(Boolean);
    return h('li', { class: 'lt-item lt-l-' + String(m.tipo).toLowerCase() },
      h('div', { class: 'lt-cab' }, h('strong', {}, m.tipo_nome || m.tipo), h('small', {}, dataHora(m.data_hora) + (m.obra ? ' · ' + m.obra : ''))),
      txt.length ? h('p', {}, txt.join(' · ')) : null,
      h('small', { class: 'ajuda' }, 'Registrado por ' + (m.usuario || '—')));
  }));
}
