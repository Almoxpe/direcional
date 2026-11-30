/**
 * Contêineres — tipos de operação e como cada uma aparece na cópia local enquanto não chega ao
 * servidor (modo offline). Quando o servidor confirma, a versão dele substitui a local; se
 * recusar, tudo volta ao estado anterior.
 */
import { registrarTipo, registrarAplicador } from '../../core/sync.js';
import { db } from '../../core/db.js';
import { ContCalculo } from './calculo.js';

const TIPOS = {
  'cont.conteiner.salvar': 'CONTEINERES', 'cont.valor.alterar': 'CONTEINERES', 'cont.reajuste.grupo': 'CONTRATOS_CONT',
  'cont.retirada.pedir': 'CONTEINERES', 'cont.retirada.cancelar': 'CONTEINERES', 'cont.retirada.registrar': 'CONTEINERES',
  'cont.retirada.estornar': 'CONTEINERES', 'cont.situacao': 'CONTEINERES', 'cont.custo.lancar': 'CUSTOS_CONT', 'cont.custo.cancelar': 'CUSTOS_CONT',
  'cont.contrato.salvar': 'CONTRATOS_CONT', 'cont.fatura.salvar': 'FATURAS_CONT', 'cont.fatura.conferir': 'FATURAS_CONT',
  'cont.documento.anexar': 'CONTEINERES', 'cont.documento.remover': 'CONTEINERES', 'cont.transferir': 'CONTEINERES', 'cont.receber': 'CONTEINERES',
  'cont.transferencia.cancelar': 'CONTEINERES', 'cont.tipo.salvar': 'TIPOS_CONTEINER', 'cont.fornecedor.salvar': 'FORNECEDORES'
};
Object.entries(TIPOS).forEach(([t, e]) => registrarTipo(t, e));

const agora = () => new Date().toISOString();
const num = (v) => (v === '' || v === null || v === undefined ? '' : Number(v));
const diaSeguinte = (d) => new Date(Date.parse(d + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);
const ordenar = (vs) => vs.filter((v) => v.ativo !== false)
  .sort((a, b) => (a.vigencia_inicio !== b.vigencia_inicio ? (a.vigencia_inicio < b.vigencia_inicio ? -1 : 1) : ((a.criado_em || '') < (b.criado_em || '') ? -1 : 1)));

async function valorMaisRecente(L, id) {
  const ult = ordenar((await db.todos('VALORES_CONT')).filter((v) => v.conteiner_id === id)).pop();
  if (ult) await L.put('CONTEINERES', { id, valor_mensal: ult.valor_mensal });
}

registrarAplicador('cont.conteiner.salvar', async (op, L) => {
  const p = op.payload;
  const itens = Array.isArray(p.itens) && p.itens.length ? p.itens : [{ id: p.id, identificacao: p.identificacao, valor_id: p.valor_id }];
  const k = p.contrato_id ? await L.get('CONTRATOS_CONT', p.contrato_id) : null;
  const comuns = { obra_id: op.obra_id, tipo_id: p.tipo_id, tamanho: p.tamanho || '', local: p.local || '', observacao: p.observacao || '',
    doc_ids: p.doc_ids && p.doc_ids.length ? p.doc_ids : null, alterado_em: agora() };
  if (p.posse === 'LOCADO') Object.assign(comuns, { contrato_id: p.contrato_id || '', fornecedor_id: k ? k.fornecedor_id : (p.fornecedor_id || '') });
  else Object.assign(comuns, { valor_compra: num(p.valor_compra), data_compra: p.data_compra || '' });
  const atual = await L.get('CONTEINERES', itens[0].id);
  if (!atual) {
    const lote = itens.length > 1 ? (p.lote_id || op.id) : '';
    for (const it of itens) {
      await L.put('CONTEINERES', { ...comuns, id: it.id, identificacao: String(it.identificacao).toUpperCase(), posse: p.posse, ativo: true, lote_id: lote,
        data_instalacao: p.data_instalacao || '', criado_em: op.criado_local_em, responsavel_nome: p._responsavel_nome || '',
        situacao: p.posse === 'LOCADO' ? 'INSTALADO' : (p.situacao || (p.data_instalacao ? 'INSTALADO' : 'DISPONIVEL')),
        valor_mensal: p.posse === 'LOCADO' ? num(p.valor_mensal) : '' });
      if (p.posse === 'LOCADO') {
        await L.put('VALORES_CONT', { id: it.valor_id, obra_id: op.obra_id, conteiner_id: it.id, vigencia_inicio: p.data_instalacao, valor_mensal: num(p.valor_mensal),
          motivo: 'Valor do cadastro', ativo: true, criado_em: op.criado_local_em });
      }
    }
    return;
  }
  if (atual.posse === 'LOCADO' && p.data_instalacao !== atual.data_instalacao) {
    const primeiro = ordenar((await db.todos('VALORES_CONT')).filter((v) => v.conteiner_id === atual.id))[0];
    if (primeiro && primeiro.vigencia_inicio === atual.data_instalacao) await L.put('VALORES_CONT', { id: primeiro.id, vigencia_inicio: p.data_instalacao });
  }
  await L.put('CONTEINERES', { ...comuns, id: atual.id, identificacao: String(itens[0].identificacao).toUpperCase(), data_instalacao: p.data_instalacao || '' });
});

registrarAplicador('cont.valor.alterar', async (op, L) => {
  const p = op.payload;
  await L.put('VALORES_CONT', { id: p.id, obra_id: op.obra_id, conteiner_id: p.conteiner_id, vigencia_inicio: p.vigencia_inicio, valor_mensal: num(p.valor_mensal),
    motivo: p.motivo, ativo: true, criado_em: op.criado_local_em });
  await valorMaisRecente(L, p.conteiner_id);
});

registrarAplicador('cont.reajuste.grupo', async (op, L) => {
  const p = op.payload;
  const todos = await db.todos('VALORES_CONT');
  for (const it of p.itens || []) {
    const c = await L.get('CONTEINERES', it.conteiner_id);
    if (!c || c.contrato_id !== p.contrato_id || !['INSTALADO', 'RETIRADA_PEDIDA'].includes(c.situacao) || p.vigencia_inicio < c.data_instalacao) continue;
    const atual = ContCalculo.valorVigente(c, todos, p.vigencia_inicio);
    const novo = ContCalculo.reajustar(atual, p.modo, String(p.numero).replace(',', '.'));
    if (!(novo > 0)) continue;
    await L.put('VALORES_CONT', { id: it.valor_id, obra_id: op.obra_id, conteiner_id: c.id, vigencia_inicio: p.vigencia_inicio, valor_mensal: novo,
      motivo: p.motivo, reajuste_id: p.reajuste_id, ativo: true, criado_em: op.criado_local_em });
    await valorMaisRecente(L, c.id);
  }
});

registrarAplicador('cont.retirada.pedir', async (op, L) => {
  const p = op.payload;
  await L.put('CONTEINERES', { id: p.conteiner_id, situacao: 'RETIRADA_PEDIDA', retirada_pedida_em: p.data, protocolo_retirada: p.protocolo || '',
    pedido_retirada_por_nome: p._nome || '' });
});

registrarAplicador('cont.retirada.cancelar', async (op, L) => {
  await L.put('CONTEINERES', { id: op.payload.conteiner_id, situacao: 'INSTALADO', retirada_pedida_em: '', protocolo_retirada: '', pedido_retirada_por_nome: '' });
});

registrarAplicador('cont.retirada.registrar', async (op, L) => {
  const p = op.payload;
  await L.put('CONTEINERES', { id: p.conteiner_id, situacao: 'RETIRADO', data_retirada: p.data_retirada, nota_retirada: p.nota || '',
    obs_retirada: p.observacao || '', foto_retirada_id: p.foto_id || '', retirado_por_nome: p._nome || '' });
});

registrarAplicador('cont.retirada.estornar', async (op, L) => {
  const c = await L.get('CONTEINERES', op.payload.conteiner_id);
  if (!c) return;
  await L.put('CONTEINERES', { id: c.id, situacao: c.retirada_pedida_em ? 'RETIRADA_PEDIDA' : 'INSTALADO', data_retirada: '', nota_retirada: '',
    obs_retirada: '', foto_retirada_id: '', retirado_por_nome: '' });
});

registrarAplicador('cont.situacao', async (op, L) => {
  const c = await L.get('CONTEINERES', op.payload.conteiner_id);
  if (!c) return;
  const mud = { id: c.id, situacao: op.payload.situacao };
  if (op.payload.situacao === 'INSTALADO' && !c.data_instalacao) mud.data_instalacao = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  await L.put('CONTEINERES', mud);
});

registrarAplicador('cont.custo.lancar', async (op, L) => {
  const p = op.payload;
  const c = p.conteiner_id ? await L.get('CONTEINERES', p.conteiner_id) : null;
  await L.put('CUSTOS_CONT', { id: p.id, obra_id: op.obra_id, conteiner_id: p.conteiner_id || '', contrato_id: c ? (c.contrato_id || '') : (p.contrato_id || ''),
    data: p.data, tipo: p.tipo || 'OUTRO', descricao: p.descricao, valor: Number(p.valor) || 0, nota: p.nota || '', doc_id: p.doc_id || '',
    ativo: true, usuario_nome: p._nome || '', criado_em: op.criado_local_em });
});

registrarAplicador('cont.custo.cancelar', async (op, L) => { await L.put('CUSTOS_CONT', { id: op.payload.id, ativo: false }); });

registrarAplicador('cont.contrato.salvar', async (op, L) => {
  const p = op.payload;
  const atual = await L.get('CONTRATOS_CONT', p.id);
  const campos = { id: p.id, obra_id: op.obra_id, numero: String(p.numero || '').toUpperCase(), fornecedor_id: p.fornecedor_id, vigencia_inicio: p.vigencia_inicio,
    vigencia_fim: p.vigencia_fim || '', indice: p.indice || 'FIXO', indice_outro: p.indice === 'OUTRO' ? p.indice_outro || '' : '', data_base: p.data_base || '',
    observacao: p.observacao || '', doc_ids: p.doc_ids && p.doc_ids.length ? p.doc_ids : null, ativo: p.ativo !== false, alterado_em: agora() };
  if (!atual) Object.assign(campos, { criado_em: op.criado_local_em, responsavel_nome: p._responsavel_nome || '', avisos_enviados: [] });
  await L.put('CONTRATOS_CONT', campos);
});

registrarAplicador('cont.fatura.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('FATURAS_CONT', { id: p.id, obra_id: op.obra_id, contrato_id: p.contrato_id, mes: p.mes, valor: Number(p.valor) || 0,
    valor_calculado: p._calculado ?? '', numero_nota: p.numero_nota || '', doc_id: p.doc_id || '', observacao: p.observacao || '',
    conferida: false, conferida_por_nome: '', conferida_em: '', ativo: true, usuario_nome: p._nome || '', criado_em: op.criado_local_em });
});

registrarAplicador('cont.fatura.conferir', async (op, L) => {
  const p = op.payload;
  await L.put('FATURAS_CONT', { id: p.id, conferida: p.conferida !== false, conferida_por_nome: p.conferida !== false ? p._nome || '' : '',
    conferida_em: p.conferida !== false ? op.criado_local_em : '' });
});

registrarAplicador('cont.documento.anexar', async (op, L) => {
  const c = await L.get('CONTEINERES', op.payload.conteiner_id);
  if (!c) return;
  const docs = (c.doc_ids || []).slice();
  if (!docs.includes(op.payload.arquivo_id)) docs.push(op.payload.arquivo_id);
  await L.put('CONTEINERES', { id: c.id, doc_ids: docs });
});

registrarAplicador('cont.documento.remover', async (op, L) => {
  const c = await L.get('CONTEINERES', op.payload.conteiner_id);
  if (!c) return;
  await L.put('CONTEINERES', { id: c.id, doc_ids: (c.doc_ids || []).filter((x) => x !== op.payload.arquivo_id) });
});

registrarAplicador('cont.transferir', async (op, L) => {
  const p = op.payload;
  const c = await L.get('CONTEINERES', p.conteiner_id);
  if (!c) return;
  if (c.posse === 'PROPRIO') {
    await L.put('TRANSF_CONT', { id: p.id, obra_id: op.obra_id, conteiner_id: c.id, posse: 'PROPRIO', obra_origem_id: op.obra_id, obra_destino_id: p.obra_destino_id,
      status: 'ENVIADA', enviado_em: op.criado_local_em, motivo: p.motivo || '', ativo: true });
    await L.put('CONTEINERES', { id: c.id, situacao: 'EM_TRANSFERENCIA', obra_destino_id: p.obra_destino_id, transferencia_id: p.id });
  } else {
    const ini = diaSeguinte(p.data);
    const vigente = ContCalculo.valorVigente(c, await db.todos('VALORES_CONT'), ini);
    await L.put('TRANSF_CONT', { id: p.id, obra_id: op.obra_id, conteiner_id: c.id, posse: 'LOCADO', obra_origem_id: op.obra_id, obra_destino_id: p.obra_destino_id,
      status: 'CONCLUIDA', data: p.data, enviado_em: op.criado_local_em, motivo: p.motivo || '', novo_conteiner_id: p.novo_conteiner_id, ativo: true });
    await L.put('CONTEINERES', { id: c.id, situacao: 'TRANSFERIDO', data_retirada: p.data, obra_destino_id: p.obra_destino_id, transferencia_id: p.id });
    await L.put('CONTEINERES', { ...c, id: p.novo_conteiner_id, obra_id: p.obra_destino_id, identificacao: String(p.nova_identificacao || c.identificacao).toUpperCase(),
      data_instalacao: ini, valor_mensal: vigente, situacao: 'INSTALADO', data_retirada: '', local: '', origem_conteiner_id: c.id, transferencia_id: p.id,
      retirada_pedida_em: '', protocolo_retirada: '', versao: undefined });
    await L.put('VALORES_CONT', { id: 'local-' + p.novo_conteiner_id, obra_id: p.obra_destino_id, conteiner_id: p.novo_conteiner_id, vigencia_inicio: ini,
      valor_mensal: vigente, ativo: true, criado_em: op.criado_local_em });
  }
});

registrarAplicador('cont.receber', async (op, L) => {
  const p = op.payload;
  const t = await L.get('TRANSF_CONT', p.transferencia_id);
  if (!t) return;
  await L.put('TRANSF_CONT', { id: t.id, status: 'RECEBIDA', recebido_em: op.criado_local_em });
  const c = await L.get('CONTEINERES', t.conteiner_id);
  if (c) await L.put('CONTEINERES', { id: c.id, obra_id: op.obra_id, situacao: 'DISPONIVEL', obra_destino_id: '', transferencia_id: '', local: '',
    identificacao: String(p.nova_identificacao || c.identificacao).toUpperCase() });
});

registrarAplicador('cont.transferencia.cancelar', async (op, L) => {
  const t = await L.get('TRANSF_CONT', op.payload.transferencia_id);
  if (!t) return;
  await L.put('TRANSF_CONT', { id: t.id, status: 'CANCELADA' });
  await L.put('CONTEINERES', { id: t.conteiner_id, situacao: 'DISPONIVEL', obra_destino_id: '', transferencia_id: '' });
});

registrarAplicador('cont.tipo.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('TIPOS_CONTEINER', { id: p.id, obra_id: '', nome: p.nome, tamanho_padrao: p.tamanho_padrao || '', descricao: p.descricao || '', ativo: p.ativo !== false });
});

registrarAplicador('cont.fornecedor.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('FORNECEDORES', { id: p.id, obra_id: '', nome: p.nome, cnpj: String(p.cnpj || '').replace(/\D/g, ''), tipo: p.tipo || 'LOCADORA',
    contato: p.contato || '', telefone: p.telefone || '', email: p.email || '', ativo: p.ativo !== false });
});
