/**
 * Reobra — tipos de operação e como cada uma aparece na cópia local enquanto não chega ao
 * servidor (modo offline). Quando o servidor confirma, a versão dele substitui a local; se
 * recusar (por exemplo, saldo que mudou), tudo volta ao estado anterior.
 */
import { registrarTipo, registrarAplicador } from '../../core/sync.js';
import { db } from '../../core/db.js';
import { arred, calcularPrazoBuild } from './comum.js';

const TIPOS = {
  'reobra.sobra.salvar': 'SOBRAS', 'reobra.sobra.ajustar': 'SOBRAS', 'reobra.sobra.retirar': 'SOBRAS',
  'reobra.solicitar': 'SOLICITACOES_REOBRA', 'reobra.decidir': 'SOLICITACOES_REOBRA', 'reobra.decidirOrigem': 'SOLICITACOES_REOBRA', 'reobra.build.informar': 'SOLICITACOES_REOBRA',
  'reobra.receber': 'SOLICITACOES_REOBRA', 'reobra.cancelar': 'SOLICITACOES_REOBRA',
  'reobra.insumo.salvar': 'INSUMOS', 'reobra.feriado.salvar': 'FERIADOS',
  'reobra.estoque.avaliar': 'ESTOQUE_PARADO', 'reobra.estoque.interesse': 'ESTOQUE_PARADO'
};
Object.entries(TIPOS).forEach(([t, e]) => registrarTipo(t, e));

const agora = () => new Date().toISOString();
const n = (v) => Number(v) || 0;

registrarAplicador('reobra.sobra.salvar', async (op, L) => {
  const p = op.payload;
  const atual = await L.get('SOBRAS', p.id);
  const campos = { id: p.id, obra_id: op.obra_id, codigo_insumo: p.codigo_insumo, descricao: p.descricao, unidade: p.unidade,
    valor_medio: p.valor_medio === '' ? '' : n(p.valor_medio), localizacao: p.localizacao || '', observacao: p.observacao || '',
    foto_ids: p.foto_ids && p.foto_ids.length ? p.foto_ids : null, alterado_em: agora() };
  if (!atual) {
    const q = arred(p.quantidade);
    Object.assign(campos, { qtd_cadastrada: q, qtd_disponivel: q, qtd_reservada: 0, qtd_transferida: 0, qtd_baixada: 0, situacao: 'DISPONIVEL',
      ativo: true, responsavel_id: op.usuario_id, responsavel_nome: p._responsavel_nome || '', data_cadastro: op.criado_local_em, criado_em: op.criado_local_em });
  }
  await L.put('SOBRAS', campos);
  if (p._novo_insumo) await L.put('INSUMOS', { id: 'local-' + p.codigo_insumo, codigo: p.codigo_insumo, descricao: p.descricao, unidade: p.unidade, ativo: true });
});

registrarAplicador('reobra.sobra.ajustar', async (op, L) => {
  const p = op.payload;
  const s = await L.get('SOBRAS', p.id);
  if (!s) return;
  const nova = arred(p.nova_disponivel);
  const delta = arred(nova - n(s.qtd_disponivel));
  await L.put('SOBRAS', { id: s.id, qtd_disponivel: nova, qtd_cadastrada: arred(n(s.qtd_cadastrada) + delta), ativo: nova > 0 ? true : s.ativo });
});

registrarAplicador('reobra.sobra.retirar', async (op, L) => {
  const s = await L.get('SOBRAS', op.payload.id);
  if (!s) return;
  await L.put('SOBRAS', { id: s.id, ativo: false, qtd_disponivel: 0, qtd_baixada: arred(n(s.qtd_baixada) + n(s.qtd_disponivel)) });
});

registrarAplicador('reobra.solicitar', async (op, L) => {
  const p = op.payload;
  const auto = !!p._auto_local;
  const pendentes = new Set((await db.todos('ESTOQUE_PARADO')).filter((r) => r.sobra_id && r.presente !== false && (r.avaliacao || 'PENDENTE') === 'PENDENTE').map((r) => r.sobra_id));
  for (const sol of p.solicitacoes) {
    const precisa = sol.itens.some((it) => pendentes.has(it.sobra_id));
    const origem = auto && precisa;
    let valor = 0;
    for (const it of sol.itens) {
      const s = await L.get('SOBRAS', it.sobra_id);
      if (!s) continue;
      const q = arred(it.quantidade);
      if (n(s.valor_medio) > 0) valor += q * n(s.valor_medio);
      await L.put('ITENS_REOBRA', { id: it.id, obra_id: op.obra_id, solicitacao_id: sol.id, sobra_id: s.id, obra_origem_id: sol.obra_origem_id,
        codigo_insumo: s.codigo_insumo, descricao: s.descricao, unidade: s.unidade, qtd_solicitada: q, qtd_recebida: 0, valor_medio: s.valor_medio });
      await L.put('SOBRAS', { id: s.id, qtd_disponivel: arred(n(s.qtd_disponivel) - q), qtd_reservada: arred(n(s.qtd_reservada) + q) });
    }
    const quando = new Date(op.criado_local_em);
    await L.put('SOLICITACOES_REOBRA', {
      id: sol.id, obra_id: op.obra_id, numero: '', grupo_id: p.grupo_id, obra_origem_id: sol.obra_origem_id, solicitante_id: op.usuario_id,
      solicitante_nome: p._solicitante_nome || '', status: origem ? 'AGUARDANDO_ORIGEM' : auto ? 'APROVADA' : 'AGUARDANDO_APROVACAO', qtd_itens: sol.itens.length, precisa_origem: precisa,
      valor_total: Math.round(valor * 100) / 100, observacao: p.observacao || '', auto_aprovada: auto,
      aprovado_em: auto ? op.criado_local_em : '', aprovador_nome: auto ? p._solicitante_nome || '' : '',
      prazo_build: auto && !origem ? await calcularPrazoBuild(quando, sol.obra_origem_id) : '', criado_em: op.criado_local_em, criado_local_em: op.criado_local_em
    });
  }
});

async function liberar(L, solId) {
  const lista = (await db.todos('ITENS_REOBRA')).filter((i) => i.solicitacao_id === solId);
  for (const it of lista) {
    const s = await L.get('SOBRAS', it.sobra_id);
    if (!s) continue;
    const q = Math.min(n(it.qtd_solicitada), n(s.qtd_reservada));
    const mud = { id: s.id, qtd_reservada: arred(n(s.qtd_reservada) - q) };
    if (s.ativo) mud.qtd_disponivel = arred(n(s.qtd_disponivel) + q); else mud.qtd_baixada = arred(n(s.qtd_baixada) + q);
    await L.put('SOBRAS', mud);
  }
  return lista;
}

registrarAplicador('reobra.decidir', async (op, L) => {
  const p = op.payload;
  const sol = await L.get('SOLICITACOES_REOBRA', p.id);
  if (!sol) return;
  if (p.aprovar && sol.precisa_origem) {
    await L.put('SOLICITACOES_REOBRA', { id: sol.id, status: 'AGUARDANDO_ORIGEM', aprovado_em: op.criado_local_em, aprovador_nome: p._nome || '' });
  } else if (p.aprovar) {
    await L.put('SOLICITACOES_REOBRA', { id: sol.id, status: 'APROVADA', aprovado_em: op.criado_local_em, aprovador_nome: p._nome || '',
      prazo_build: await calcularPrazoBuild(new Date(op.criado_local_em), sol.obra_origem_id) });
  } else {
    await liberar(L, sol.id);
    await L.put('SOLICITACOES_REOBRA', { id: sol.id, status: 'REPROVADA', aprovado_em: op.criado_local_em, aprovador_nome: p._nome || '', motivo_reprovacao: p.motivo });
  }
});

registrarAplicador('reobra.decidirOrigem', async (op, L) => {
  const p = op.payload;
  const sol = await L.get('SOLICITACOES_REOBRA', p.id);
  if (!sol) return;
  if (p.aprovar) {
    await L.put('SOLICITACOES_REOBRA', { id: sol.id, status: 'APROVADA', origem_aprovado_em: op.criado_local_em, origem_aprovador_nome: p._nome || '',
      prazo_build: await calcularPrazoBuild(new Date(op.criado_local_em), sol.obra_origem_id) });
  } else {
    await liberar(L, sol.id);
    await L.put('SOLICITACOES_REOBRA', { id: sol.id, status: 'REPROVADA', origem_aprovado_em: op.criado_local_em, origem_aprovador_nome: p._nome || '',
      motivo_reprovacao: 'Recusada pela obra de origem: ' + p.motivo });
  }
});

registrarAplicador('reobra.build.informar', async (op, L) => {
  const p = op.payload;
  const itens = (await db.todos('ITENS_REOBRA')).filter((i) => i.solicitacao_id === p.id);
  for (const it of itens) {
    const s = await L.get('SOBRAS', it.sobra_id);
    if (!s) continue;
    await L.put('SOBRAS', { id: s.id, qtd_reservada: arred(n(s.qtd_reservada) - n(it.qtd_solicitada)), qtd_transferida: arred(n(s.qtd_transferida) + n(it.qtd_solicitada)) });
  }
  await L.put('SOLICITACOES_REOBRA', { id: p.id, status: 'TRANSFERIDA', build_id: String(p.build_id).toUpperCase().trim(),
    transferido_em: op.criado_local_em, transferido_por_nome: p._nome || '' });
});

registrarAplicador('reobra.receber', async (op, L) => {
  const p = op.payload;
  let valor = 0, divergencia = false;
  for (const i of p.itens) {
    const it = await L.get('ITENS_REOBRA', i.id);
    if (!it) continue;
    const q = arred(i.qtd_recebida);
    const dif = arred(n(it.qtd_solicitada) - q);
    if (dif > 0) divergencia = true;
    if (n(it.valor_medio) > 0) valor += q * n(it.valor_medio);
    await L.put('ITENS_REOBRA', { id: it.id, qtd_recebida: q, divergencia: dif > 0 ? 'Faltou ' + String(dif).replace('.', ',') + ' ' + it.unidade : '' });
  }
  await L.put('SOLICITACOES_REOBRA', { id: p.id, status: 'RECEBIDA', recebido_em: op.criado_local_em, recebido_por_nome: p._nome || '',
    divergencia, obs_recebimento: p.observacao || '', valor_recebido: Math.round(valor * 100) / 100 });
});

registrarAplicador('reobra.cancelar', async (op, L) => {
  const p = op.payload;
  await liberar(L, p.id);
  await L.put('SOLICITACOES_REOBRA', { id: p.id, status: 'CANCELADA', cancelado_em: op.criado_local_em, cancelado_por_nome: p._nome || '', motivo_cancelamento: p.motivo });
});

/* ---------------- estoque parado ---------------- */
registrarAplicador('reobra.estoque.avaliar', async (op, L) => {
  const p = op.payload;
  const r = await L.get('ESTOQUE_PARADO', p.id);
  if (!r) return;
  const q = p.avaliacao === 'SOBRA_TOTAL' ? n(r.qtd_bi) : p.avaliacao === 'SOBRA_PARCIAL' ? arred(p.qtd_sobra) : 0;
  const unidade = r.unidade || p.unidade || '';
  let sobraId = r.sobra_id || '';
  if (q > 0) {
    const s = sobraId ? await L.get('SOBRAS', sobraId) : null;
    if (s) {
      const novaDisp = arred(q - n(s.qtd_reservada));
      const delta = arred(novaDisp - n(s.qtd_disponivel));
      await L.put('SOBRAS', { id: s.id, qtd_disponivel: novaDisp, qtd_cadastrada: arred(n(s.qtd_cadastrada) + delta), ativo: true });
    } else {
      sobraId = p.sobra_id;
      await L.put('SOBRAS', { id: sobraId, obra_id: op.obra_id, codigo_insumo: r.codigo_insumo, descricao: String(r.descricao || '').slice(0, 150), unidade,
        valor_medio: n(r.valor_unit) > 0 ? Math.round(n(r.valor_unit) * 100) / 100 : '', localizacao: p.localizacao || '', observacao: 'Estoque parado (BI)',
        qtd_cadastrada: q, qtd_disponivel: q, qtd_reservada: 0, qtd_transferida: 0, qtd_baixada: 0, situacao: 'DISPONIVEL', ativo: true,
        responsavel_id: op.usuario_id, responsavel_nome: p._nome || '', data_cadastro: op.criado_local_em, criado_em: op.criado_local_em });
    }
  } else if (sobraId) {
    const s = await L.get('SOBRAS', sobraId);
    if (s && n(s.qtd_disponivel) > 0) await L.put('SOBRAS', { id: s.id, ativo: false, qtd_disponivel: 0, qtd_baixada: arred(n(s.qtd_baixada) + n(s.qtd_disponivel)) });
  }
  await L.put('ESTOQUE_PARADO', { id: r.id, avaliacao: p.avaliacao, qtd_sobra: q, unidade, sobra_id: sobraId,
    avaliado_em: op.criado_local_em, avaliado_por_nome: p._nome || '', aviso: '' });
});

registrarAplicador('reobra.estoque.interesse', async (op, L) => {
  const p = op.payload;
  const r = await L.get('ESTOQUE_PARADO', p.id);
  if (!r) return;
  let lista = Array.isArray(r.interesses) ? r.interesses.filter((x) => x.obra_id !== op.obra_id) : [];
  if (p.interesse !== false) lista = lista.concat([{ obra_id: op.obra_id, usuario_id: op.usuario_id, nome: p._nome || '', em: op.criado_local_em }]);
  await L.put('ESTOQUE_PARADO', { id: r.id, interesses: lista.length ? lista : null });
});
