/**
 * Locações — tipos de operação e como cada uma aparece na cópia local enquanto não chega ao
 * servidor (modo offline). Quando o servidor confirma, a versão dele substitui a local; se
 * recusar, tudo volta ao estado anterior.
 */
import { registrarTipo, registrarAplicador } from '../../core/sync.js';
import { db } from '../../core/db.js';

const TIPOS = {
  'loc.maquina.salvar': 'MAQUINAS', 'loc.valor.alterar': 'MAQUINAS', 'loc.parar': 'MAQUINAS', 'loc.retomar': 'MAQUINAS',
  'loc.previsao': 'MAQUINAS', 'loc.devolver': 'MAQUINAS', 'loc.devolucao.estornar': 'MAQUINAS', 'loc.custo.lancar': 'CUSTOS_MAQUINA',
  'loc.custo.cancelar': 'CUSTOS_MAQUINA', 'loc.situacao': 'MAQUINAS', 'loc.documento.anexar': 'MAQUINAS', 'loc.documento.remover': 'MAQUINAS',
  'loc.transferir': 'MAQUINAS', 'loc.receber': 'MAQUINAS', 'loc.transferencia.cancelar': 'MAQUINAS',
  'loc.categoria.salvar': 'CATEGORIAS_MAQUINA', 'loc.fornecedor.salvar': 'FORNECEDORES'
};
Object.entries(TIPOS).forEach(([t, e]) => registrarTipo(t, e));

const agora = () => new Date().toISOString();
const num = (v) => (v === '' || v === null || v === undefined ? '' : Number(v));
const dataLocal = (iso) => new Date(Date.parse(iso) - 3 * 3600000).toISOString().slice(0, 10);
const diaSeguinte = (d) => new Date(Date.parse(d + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);

registrarAplicador('loc.maquina.salvar', async (op, L) => {
  const p = op.payload;
  const atual = await L.get('MAQUINAS', p.id);
  const campos = { id: p.id, obra_id: op.obra_id, codigo: String(p.codigo || '').toUpperCase(), descricao: p.descricao, categoria_id: p.categoria_id || '',
    marca: p.marca || '', modelo: p.modelo || '', numero_serie: p.numero_serie || '', patrimonio: String(p.patrimonio || '').toUpperCase(),
    contrato: p.contrato || '', previsao_devolucao: p.previsao_devolucao || '', equipamento_ferr_id: p.equipamento_ferr_id || '',
    observacao: p.observacao || '', doc_ids: p.doc_ids && p.doc_ids.length ? p.doc_ids : null, alterado_em: agora() };
  if (p.tipo === 'PROPRIA') Object.assign(campos, { valor_compra: num(p.valor_compra), data_compra: p.data_compra || '', data_inicio: p.data_inicio || '' });
  else Object.assign(campos, { fornecedor_id: p.fornecedor_id || '', data_inicio: p.data_inicio });
  if (!atual) {
    Object.assign(campos, { tipo: p.tipo, ativo: true, criado_em: op.criado_local_em, responsavel_nome: p._responsavel_nome || '',
      situacao: p.tipo === 'LOCADA' ? 'EM_OPERACAO' : (p.situacao || 'DISPONIVEL'),
      modalidade: p.tipo === 'LOCADA' ? p.modalidade : '', valor_diario: p.tipo === 'LOCADA' ? num(p.valor_diario) : '',
      valor_mensal: p.tipo === 'LOCADA' ? num(p.valor_mensal) : '' });
    if (p.tipo === 'LOCADA') {
      await L.put('VALORES_LOCACAO', { id: p.valor_id, obra_id: op.obra_id, maquina_id: p.id, vigencia_inicio: p.data_inicio, modalidade: p.modalidade,
        valor_diario: num(p.valor_diario), valor_mensal: num(p.valor_mensal), motivo: 'Valor do cadastro', ativo: true, criado_em: op.criado_local_em });
    }
  } else if (atual.tipo === 'LOCADA' && p.data_inicio !== atual.data_inicio) {
    const primeiro = (await db.todos('VALORES_LOCACAO')).filter((v) => v.maquina_id === p.id && v.ativo !== false)
      .sort((a, b) => (a.vigencia_inicio < b.vigencia_inicio ? -1 : 1))[0];
    if (primeiro && primeiro.vigencia_inicio === atual.data_inicio) await L.put('VALORES_LOCACAO', { id: primeiro.id, vigencia_inicio: p.data_inicio });
  }
  await L.put('MAQUINAS', campos);
});

registrarAplicador('loc.valor.alterar', async (op, L) => {
  const p = op.payload;
  await L.put('VALORES_LOCACAO', { id: p.id, obra_id: op.obra_id, maquina_id: p.maquina_id, vigencia_inicio: p.vigencia_inicio, modalidade: p.modalidade,
    valor_diario: num(p.valor_diario), valor_mensal: num(p.valor_mensal), motivo: p.motivo, ativo: true, criado_em: op.criado_local_em });
  const todos = (await db.todos('VALORES_LOCACAO')).filter((v) => v.maquina_id === p.maquina_id && v.ativo !== false)
    .sort((a, b) => (a.vigencia_inicio !== b.vigencia_inicio ? (a.vigencia_inicio < b.vigencia_inicio ? -1 : 1) : ((a.criado_em || '') < (b.criado_em || '') ? -1 : 1)));
  const ult = todos[todos.length - 1];
  if (ult) await L.put('MAQUINAS', { id: p.maquina_id, modalidade: ult.modalidade, valor_diario: ult.valor_diario, valor_mensal: ult.valor_mensal });
});

registrarAplicador('loc.parar', async (op, L) => {
  const p = op.payload;
  const m = await L.get('MAQUINAS', p.maquina_id);
  if (!m) return;
  await L.put('PARADAS', { id: p.id, obra_id: op.obra_id, maquina_id: m.id, inicio: p.inicio, fim: '', motivo: p.motivo, aberta: true, ativo: true,
    desconta: m.tipo === 'LOCADA' && p.motivo === 'DEFEITO_LOCADORA', observacao: p.observacao || '', situacao_anterior: m.situacao, criado_em: op.criado_local_em });
  await L.put('MAQUINAS', { id: m.id, situacao: 'PARADA' });
});

registrarAplicador('loc.retomar', async (op, L) => {
  const p = op.payload;
  const par = (await db.todos('PARADAS')).find((x) => x.maquina_id === p.maquina_id && x.aberta && x.ativo !== false);
  if (par) await L.put('PARADAS', { id: par.id, fim: p.fim, aberta: false, observacao: p.observacao || par.observacao });
  const volta = par?.situacao_anterior && par.situacao_anterior !== 'PARADA' ? par.situacao_anterior : 'EM_OPERACAO';
  await L.put('MAQUINAS', { id: p.maquina_id, situacao: volta });
});

registrarAplicador('loc.previsao', async (op, L) => {
  await L.put('MAQUINAS', { id: op.payload.maquina_id, previsao_devolucao: op.payload.previsao_devolucao || '' });
});

registrarAplicador('loc.devolver', async (op, L) => {
  const p = op.payload;
  const par = (await db.todos('PARADAS')).find((x) => x.maquina_id === p.maquina_id && x.aberta && x.ativo !== false);
  if (par) {
    let fim = new Date(Date.parse(p.data_devolucao + 'T15:00:00Z')).toISOString();
    if (fim > agora()) fim = agora();
    if (fim < par.inicio) fim = par.inicio;
    await L.put('PARADAS', { id: par.id, fim, aberta: false });
  }
  await L.put('MAQUINAS', { id: p.maquina_id, situacao: 'DEVOLVIDA', data_devolucao: p.data_devolucao, nota_devolucao: p.nota || '',
    horimetro_devolucao: p.horimetro === '' || p.horimetro === undefined ? '' : Number(String(p.horimetro).replace(',', '.')),
    foto_devolucao_id: p.foto_id || '', obs_devolucao: p.observacao || '', devolvido_por_nome: p._nome || '' });
});

registrarAplicador('loc.devolucao.estornar', async (op, L) => {
  await L.put('MAQUINAS', { id: op.payload.maquina_id, situacao: 'EM_OPERACAO', data_devolucao: '', nota_devolucao: '', horimetro_devolucao: '',
    foto_devolucao_id: '', obs_devolucao: '', devolvido_por_nome: '' });
});

registrarAplicador('loc.custo.lancar', async (op, L) => {
  const p = op.payload;
  await L.put('CUSTOS_MAQUINA', { id: p.id, obra_id: op.obra_id, maquina_id: p.maquina_id, data: p.data, tipo: p.tipo || 'CONSERTO', descricao: p.descricao,
    valor: Number(p.valor) || 0, fornecedor_id: p.fornecedor_id || '', nota: p.nota || '', ativo: true, usuario_nome: p._nome || '', criado_em: op.criado_local_em });
});

registrarAplicador('loc.custo.cancelar', async (op, L) => { await L.put('CUSTOS_MAQUINA', { id: op.payload.id, ativo: false }); });

registrarAplicador('loc.situacao', async (op, L) => { await L.put('MAQUINAS', { id: op.payload.maquina_id, situacao: op.payload.situacao }); });

registrarAplicador('loc.documento.anexar', async (op, L) => {
  const m = await L.get('MAQUINAS', op.payload.maquina_id);
  if (!m) return;
  const docs = (m.doc_ids || []).slice();
  if (!docs.includes(op.payload.arquivo_id)) docs.push(op.payload.arquivo_id);
  await L.put('MAQUINAS', { id: m.id, doc_ids: docs });
});

registrarAplicador('loc.documento.remover', async (op, L) => {
  const m = await L.get('MAQUINAS', op.payload.maquina_id);
  if (!m) return;
  await L.put('MAQUINAS', { id: m.id, doc_ids: (m.doc_ids || []).filter((x) => x !== op.payload.arquivo_id) });
});

registrarAplicador('loc.transferir', async (op, L) => {
  const p = op.payload;
  const m = await L.get('MAQUINAS', p.maquina_id);
  if (!m) return;
  if (m.tipo === 'PROPRIA') {
    await L.put('TRANSF_MAQUINAS', { id: p.id, obra_id: op.obra_id, maquina_id: m.id, tipo: 'PROPRIA', obra_origem_id: op.obra_id, obra_destino_id: p.obra_destino_id,
      status: 'ENVIADA', enviado_em: op.criado_local_em, motivo: p.motivo || '', ativo: true });
    await L.put('MAQUINAS', { id: m.id, situacao: 'EM_TRANSFERENCIA', obra_destino_id: p.obra_destino_id, transferencia_id: p.id });
  } else {
    const ini = diaSeguinte(p.data);
    await L.put('TRANSF_MAQUINAS', { id: p.id, obra_id: op.obra_id, maquina_id: m.id, tipo: 'LOCADA', obra_origem_id: op.obra_id, obra_destino_id: p.obra_destino_id,
      status: 'CONCLUIDA', data: p.data, enviado_em: op.criado_local_em, motivo: p.motivo || '', nova_maquina_id: p.nova_maquina_id, ativo: true });
    await L.put('MAQUINAS', { id: m.id, situacao: 'TRANSFERIDA', data_devolucao: p.data, obra_destino_id: p.obra_destino_id, transferencia_id: p.id });
    await L.put('MAQUINAS', { ...m, id: p.nova_maquina_id, obra_id: p.obra_destino_id, codigo: String(p.novo_codigo || m.codigo).toUpperCase(), data_inicio: ini,
      situacao: 'EM_OPERACAO', data_devolucao: '', origem_maquina_id: m.id, transferencia_id: p.id, versao: undefined, equipamento_ferr_id: '' });
    await L.put('VALORES_LOCACAO', { id: 'local-' + p.nova_maquina_id, obra_id: p.obra_destino_id, maquina_id: p.nova_maquina_id, vigencia_inicio: ini,
      modalidade: m.modalidade, valor_diario: m.valor_diario, valor_mensal: m.valor_mensal, ativo: true, criado_em: op.criado_local_em });
  }
});

registrarAplicador('loc.receber', async (op, L) => {
  const p = op.payload;
  const t = await L.get('TRANSF_MAQUINAS', p.transferencia_id);
  if (!t) return;
  await L.put('TRANSF_MAQUINAS', { id: t.id, status: 'RECEBIDA', recebido_em: op.criado_local_em });
  const m = await L.get('MAQUINAS', t.maquina_id);
  if (m) await L.put('MAQUINAS', { id: m.id, obra_id: op.obra_id, situacao: 'DISPONIVEL', obra_destino_id: '', transferencia_id: '',
    codigo: String(p.novo_codigo || m.codigo).toUpperCase() });
});

registrarAplicador('loc.transferencia.cancelar', async (op, L) => {
  const t = await L.get('TRANSF_MAQUINAS', op.payload.transferencia_id);
  if (!t) return;
  await L.put('TRANSF_MAQUINAS', { id: t.id, status: 'CANCELADA' });
  await L.put('MAQUINAS', { id: t.maquina_id, situacao: 'DISPONIVEL', obra_destino_id: '', transferencia_id: '' });
});

registrarAplicador('loc.categoria.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('CATEGORIAS_MAQUINA', { id: p.id, obra_id: '', nome: p.nome, descricao: p.descricao || '', ativo: p.ativo !== false });
});

registrarAplicador('loc.fornecedor.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('FORNECEDORES', { id: p.id, obra_id: '', nome: p.nome, cnpj: String(p.cnpj || '').replace(/\D/g, ''), tipo: p.tipo || 'LOCADORA',
    contato: p.contato || '', telefone: p.telefone || '', email: p.email || '', ativo: p.ativo !== false });
});

export { dataLocal };
