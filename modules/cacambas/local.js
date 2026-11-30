/**
 * Caçambas — tipos de operação e como cada uma aparece na cópia local enquanto não chega ao
 * servidor (modo offline). Os valores são calculados com a mesma regra do servidor (calculo.js).
 * Quando o servidor confirma, a versão dele substitui a local; se recusar, tudo volta ao estado anterior.
 */
import { registrarTipo, registrarAplicador } from '../../core/sync.js';
import { db } from '../../core/db.js';
import { LocCalculo } from '../locacoes/calculo.js';
import { CacCalculo } from './calculo.js';

const TIPOS = {
  'cac.solicitar': 'CACAMBAS', 'cac.cancelar': 'CACAMBAS', 'cac.entrada': 'CACAMBAS', 'cac.troca': 'CACAMBAS', 'cac.saida': 'CACAMBAS',
  'cac.viagens': 'CACAMBAS', 'cac.comprovante': 'RETIRADAS_CACAMBA', 'cac.valor.corrigir': 'RETIRADAS_CACAMBA', 'cac.estornar': 'CACAMBAS',
  'cac.editar': 'CACAMBAS', 'cac.documento.anexar': 'CACAMBAS', 'cac.tipo.salvar': 'TIPOS_CACAMBA', 'cac.fornecedor.salvar': 'FORNECEDORES',
  'cac.config.salvar': 'CONFIG_FORN_CACAMBA', 'cac.preco.salvar': 'PRECOS_CACAMBA', 'cac.preco.cancelar': 'PRECOS_CACAMBA',
  'cac.medicao.criar': 'MEDICOES_CACAMBA', 'cac.medicao.cobranca': 'MEDICOES_CACAMBA', 'cac.medicao.cancelar': 'MEDICOES_CACAMBA'
};
Object.entries(TIPOS).forEach(([t, e]) => registrarTipo(t, e));

const num = (v) => {
  if (v === '' || v === null || v === undefined) return 0;
  let s = String(v).trim();
  if (/,/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  return Number(s) || 0;
};
const placa = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Recalcula na caçamba retiradas, viagens, valor e última troca. */
async function totaisCacamba(L, id, extra = {}) {
  const rs = (await db.todos('RETIRADAS_CACAMBA')).filter((r) => r.cacamba_id === id);
  const t = CacCalculo.totais(rs);
  let ult = '';
  rs.forEach((r) => { if (r.ativo !== false && r.tipo_evento === 'TROCA' && r.data_hora > ult) ult = r.data_hora; });
  await L.put('CACAMBAS', { id, retiradas: t.retiradas, viagens: t.viagens, valor_total: t.valor, ultima_troca_em: ult, ...extra });
}

/** Lançamento (troca, saída ou viagens) com o preço da tabela no dia, como no servidor. */
async function lancar(op, L, c, evento, p) {
  const dia = LocCalculo.dataLocal(p.data_hora);
  const tipo = await L.get('TIPOS_CACAMBA', c.tipo_id) || {};
  const qtd = evento === 'VIAGENS' ? Number(p.viagens) || 0 : 1;
  const preco = CacCalculo.precoVigente(await db.todos('PRECOS_CACAMBA'), c.obra_id, c.fornecedor_id, c.tipo_id, dia);
  const tabela = preco ? Number(preco.valor_unitario) : 0;
  const unit = p.valor_manual ? num(p.valor_unitario) : tabela;
  const alterado = !!p.valor_manual && (!preco || Math.abs(unit - tabela) > 0.004);
  let perm = { dias: 0, cobrados: 0, valor: 0 };
  if (c.modalidade === 'ESTACIONARIA') {
    const ini = CacCalculo.inicioCiclo(c, await db.todos('RETIRADAS_CACAMBA'));
    perm = CacCalculo.permanencia(ini || dia, dia, preco);
  }
  await L.put('RETIRADAS_CACAMBA', { id: p.retirada_id, obra_id: c.obra_id, cacamba_id: c.id, fornecedor_id: c.fornecedor_id, tipo_id: c.tipo_id, tipo_evento: evento,
    data_hora: p.data_hora, dia, quantidade: qtd, volume_m3: Math.round(qtd * Number(tipo.volume_m3 || 0) * 100) / 100, valor_unitario: unit, valor_tabela: tabela,
    preco_id: preco ? preco.id : '', valor_alterado: alterado, motivo_valor: alterado ? (p.motivo_valor || 'Sem preço na tabela') : '', dias_permanencia: perm.dias,
    dias_cobrados: perm.cobrados, valor_permanencia: perm.valor, valor_total: CacCalculo.total(qtd, unit, perm.valor), comprovante_tipo: p.comprovante_tipo || '',
    comprovante_numero: p.comprovante_numero || '', arquivo_ids: p.arquivo_ids && p.arquivo_ids.length ? p.arquivo_ids : null,
    classe_residuo: p.classe_residuo || c.classe_residuo || '', destino: p.destino || c.destino || '', numero_cacamba: String(p.numero_cacamba || '').toUpperCase() || c.numero || '',
    observacao: p.observacao || '', medicao_id: '', ativo: true, usuario_nome: p._nome || '', criado_em: op.criado_local_em });
}

registrarAplicador('cac.solicitar', async (op, L) => {
  const p = op.payload;
  const tipo = await L.get('TIPOS_CACAMBA', p.tipo_id) || {};
  const itens = Array.isArray(p.itens) && p.itens.length ? p.itens : [{ id: p.id }];
  const lote = itens.length > 1 ? (p.lote_id || op.id) : '';
  for (const it of itens) {
    await L.put('CACAMBAS', { id: it.id, obra_id: op.obra_id, numero: '', tipo_id: p.tipo_id, modalidade: tipo.modalidade || 'ESTACIONARIA', fornecedor_id: p.fornecedor_id,
      situacao: 'SOLICITADA', local: p.local || '', solicitante_nome: p.solicitante_nome || p._nome || '', pedido_em: p.pedido_em || op.criado_local_em,
      pedido_por_nome: p._nome || '', protocolo_pedido: p.protocolo || '', classe_residuo: p.classe_residuo || '', destino: p.destino || '', observacao: p.observacao || '',
      retiradas: 0, viagens: 0, valor_total: 0, lote_id: lote, ativo: true, criado_em: op.criado_local_em });
  }
});

registrarAplicador('cac.cancelar', async (op, L) => {
  await L.put('CACAMBAS', { id: op.payload.cacamba_id, situacao: 'CANCELADA', cancelamento_motivo: op.payload.motivo || '' });
});

registrarAplicador('cac.entrada', async (op, L) => {
  const p = op.payload;
  const atual = await L.get('CACAMBAS', p.id);
  const tipo = await L.get('TIPOS_CACAMBA', atual ? atual.tipo_id : p.tipo_id) || {};
  const campos = { id: p.id, numero: String(p.numero || '').toUpperCase(), local: p.local || atual?.local || '', entrada_em: p.entrada_em, entrada_por_nome: p._nome || '',
    placa: placa(p.placa), motorista: p.motorista || '', classe_residuo: p.classe_residuo || atual?.classe_residuo || '', destino: p.destino || atual?.destino || '',
    observacao: p.observacao || atual?.observacao || '', situacao: 'NA_OBRA' };
  if (p.doc_ids && p.doc_ids.length) campos.doc_ids = [...new Set([...(atual?.doc_ids || []), ...p.doc_ids])].slice(0, 5);
  if (!atual) {
    Object.assign(campos, { obra_id: op.obra_id, tipo_id: p.tipo_id, modalidade: tipo.modalidade || 'ESTACIONARIA', fornecedor_id: p.fornecedor_id,
      solicitante_nome: p.solicitante_nome || p._nome || '', retiradas: 0, viagens: 0, valor_total: 0, ativo: true, criado_em: op.criado_local_em });
  }
  await L.put('CACAMBAS', campos);
  if (tipo.modalidade === 'BASCULANTE') {
    const c = await L.get('CACAMBAS', p.id);
    await lancar(op, L, c, 'VIAGENS', { ...p, data_hora: p.entrada_em, observacao: '' });
    await totaisCacamba(L, p.id, { situacao: 'ENCERRADA', saida_em: p.entrada_em, saida_por_nome: p._nome || '' });
  }
});

for (const evento of ['TROCA', 'SAIDA', 'VIAGENS']) {
  registrarAplicador('cac.' + evento.toLowerCase(), async (op, L) => {
    const p = op.payload;
    const c = await L.get('CACAMBAS', p.cacamba_id);
    if (!c) return;
    await lancar(op, L, c, evento, p);
    const extra = {};
    if (evento === 'TROCA' && p.numero_cacamba) extra.numero = String(p.numero_cacamba).toUpperCase();
    if (evento === 'SAIDA') Object.assign(extra, { situacao: 'ENCERRADA', saida_em: p.data_hora, saida_por_nome: p._nome || '' });
    if (!c.classe_residuo && p.classe_residuo) extra.classe_residuo = p.classe_residuo;
    await totaisCacamba(L, c.id, extra);
  });
}

registrarAplicador('cac.comprovante', async (op, L) => {
  const p = op.payload;
  const r = await L.get('RETIRADAS_CACAMBA', p.retirada_id);
  if (!r) return;
  const mud = { id: r.id, arquivo_ids: [...new Set([...(r.arquivo_ids || []), ...(p.arquivo_ids || [])])] };
  if (!mud.arquivo_ids.length) mud.arquivo_ids = null;
  if (p.comprovante_numero) mud.comprovante_numero = p.comprovante_numero;
  if (p.comprovante_tipo) mud.comprovante_tipo = p.comprovante_tipo;
  if (p.classe_residuo) mud.classe_residuo = p.classe_residuo;
  if (p.destino) mud.destino = p.destino;
  await L.put('RETIRADAS_CACAMBA', mud);
});

registrarAplicador('cac.valor.corrigir', async (op, L) => {
  const p = op.payload;
  const r = await L.get('RETIRADAS_CACAMBA', p.retirada_id);
  if (!r) return;
  const unit = num(p.valor_unitario);
  await L.put('RETIRADAS_CACAMBA', { id: r.id, valor_unitario: unit, valor_alterado: !r.preco_id || Math.abs(unit - Number(r.valor_tabela)) > 0.004, motivo_valor: p.motivo,
    valor_total: CacCalculo.total(r.quantidade, unit, r.valor_permanencia) });
  await totaisCacamba(L, r.cacamba_id);
});

registrarAplicador('cac.estornar', async (op, L) => {
  const p = op.payload;
  const r = await L.get('RETIRADAS_CACAMBA', p.retirada_id);
  if (!r) return;
  const marca = { id: r.id, estorno_motivo: p.motivo, estornado_por_nome: p._nome || '', estornado_em: op.criado_local_em };
  const c = await L.get('CACAMBAS', r.cacamba_id);
  if (!r.medicao_id) {
    await L.put('RETIRADAS_CACAMBA', { ...marca, ativo: false });
    await totaisCacamba(L, r.cacamba_id, r.tipo_evento === 'SAIDA' && c?.situacao === 'ENCERRADA' ? { situacao: 'NA_OBRA', saida_em: '', saida_por_nome: '' } : {});
    return;
  }
  await L.put('RETIRADAS_CACAMBA', marca);
  await L.put('RETIRADAS_CACAMBA', { ...r, id: p.estorno_id, tipo_evento: 'ESTORNO', data_hora: op.criado_local_em, dia: LocCalculo.dataLocal(op.criado_local_em),
    quantidade: -Number(r.quantidade), volume_m3: -Number(r.volume_m3 || 0), valor_permanencia: -Number(r.valor_permanencia || 0), valor_total: -Number(r.valor_total || 0),
    valor_alterado: false, motivo_valor: '', comprovante_tipo: '', comprovante_numero: '', arquivo_ids: null, medicao_id: '', estorno_de: r.id, estorno_tipo: r.tipo_evento,
    estorno_motivo: p.motivo, observacao: 'Estorno do lançamento de ' + r.dia, versao: undefined, criado_em: op.criado_local_em });
  await totaisCacamba(L, r.cacamba_id);
});

registrarAplicador('cac.editar', async (op, L) => {
  const p = op.payload;
  const mud = { id: p.id, numero: String(p.numero || '').toUpperCase(), local: p.local || '', protocolo_pedido: p.protocolo_pedido || '', placa: placa(p.placa),
    motorista: p.motorista || '', classe_residuo: p.classe_residuo || '', destino: p.destino || '', observacao: p.observacao || '' };
  if (p.solicitante_nome) mud.solicitante_nome = p.solicitante_nome;
  if (p.tipo_id) mud.tipo_id = p.tipo_id;
  if (p.fornecedor_id) mud.fornecedor_id = p.fornecedor_id;
  await L.put('CACAMBAS', mud);
});

registrarAplicador('cac.documento.anexar', async (op, L) => {
  const c = await L.get('CACAMBAS', op.payload.cacamba_id);
  if (!c) return;
  const docs = (c.doc_ids || []).slice();
  if (!docs.includes(op.payload.arquivo_id)) docs.push(op.payload.arquivo_id);
  await L.put('CACAMBAS', { id: c.id, doc_ids: docs });
});

registrarAplicador('cac.tipo.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('TIPOS_CACAMBA', { id: p.id, obra_id: '', nome: p.nome, modalidade: p.modalidade, volume_m3: num(p.volume_m3), descricao: p.descricao || '', ativo: p.ativo !== false });
});

registrarAplicador('cac.fornecedor.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('FORNECEDORES', { id: p.id, obra_id: '', nome: p.nome, cnpj: String(p.cnpj || '').replace(/\D/g, ''), tipo: p.tipo || 'CACAMBAS',
    contato: p.contato || '', telefone: p.telefone || '', email: p.email || '', ativo: p.ativo !== false });
});

registrarAplicador('cac.config.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('CONFIG_FORN_CACAMBA', { id: p.id, obra_id: '', fornecedor_id: p.fornecedor_id, periodicidade: p.periodicidade, contato_medicao: p.contato_medicao || '',
    email_medicao: p.email_medicao || '', observacao: p.observacao || '', ativo: true });
});

registrarAplicador('cac.preco.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('PRECOS_CACAMBA', { id: p.id, obra_id: p.abrangencia === 'GERAL' ? '' : op.obra_id, fornecedor_id: p.fornecedor_id, tipo_id: p.tipo_id,
    vigencia_inicio: p.vigencia_inicio, valor_unitario: num(p.valor_unitario), diaria_permanencia: num(p.diaria_permanencia), carencia_dias: Number(p.carencia_dias) || 0,
    motivo: p.motivo || 'Preço inicial', usuario_nome: p._nome || '', ativo: true, criado_em: op.criado_local_em });
});

registrarAplicador('cac.preco.cancelar', async (op, L) => { await L.put('PRECOS_CACAMBA', { id: op.payload.id, ativo: false }); });

registrarAplicador('cac.medicao.criar', async (op, L) => {
  const p = op.payload;
  await L.put('MEDICOES_CACAMBA', { id: p.id, obra_id: op.obra_id, numero: p._numero || 'Nova medição', fornecedor_id: p.fornecedor_id, periodicidade: p._periodicidade || '',
    de: p.de, ate: p.ate, situacao: 'ABERTA', itens: null, totais: null, total_retiradas: 0, total_viagens: 0, total_volume: 0, total_valor: 0, valor_cobrado: '',
    numero_nota: '', doc_id: '', pdf_id: '', observacao: p.observacao || '', usuario_nome: p._nome || '', ativo: true, criado_em: op.criado_local_em });
});

registrarAplicador('cac.medicao.cobranca', async (op, L) => {
  const p = op.payload;
  const m = await L.get('MEDICOES_CACAMBA', p.id);
  if (!m) return;
  await L.put('MEDICOES_CACAMBA', { id: p.id, valor_cobrado: num(p.valor_cobrado), numero_nota: p.numero_nota || '', doc_id: p.doc_id || m.doc_id || '',
    observacao: p.observacao || m.observacao || '' });
});

registrarAplicador('cac.medicao.cancelar', async (op, L) => {
  await L.put('MEDICOES_CACAMBA', { id: op.payload.id, situacao: 'CANCELADA', reaberta_motivo: op.payload.motivo || '' });
});
