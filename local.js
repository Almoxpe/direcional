/**
 * Ferramentaria — tipos de operação e como cada uma se reflete na cópia local
 * enquanto não chega ao servidor (modo offline). Quando o servidor confirma, a
 * versão dele substitui a local; se recusar, tudo volta ao estado anterior.
 */
import { registrarTipo, registrarAplicador } from '../../core/sync.js';
import { calcularPrazo, prazoDoEquipamento, normalizarLacre } from './comum.js';

const TIPOS = {
  'ferr.liberar': null, 'ferr.devolver': null, 'ferr.manutencao.enviar': 'MANUTENCOES', 'ferr.manutencao.atualizar': 'MANUTENCOES',
  'ferr.manutencao.concluir': 'MANUTENCOES', 'ferr.transferir': null, 'ferr.receber': 'EQUIPAMENTOS', 'ferr.estornar': null,
  'ferr.solicitacao.decidir': 'SOLICITACOES', 'ferr.prazo.alterar': null, 'ferr.ajuste': null, 'ferr.pendencia.resolver': 'PENDENCIAS',
  'ferr.lacre.trocar': null, 'ferr.lacres.cadastrar': null, 'ferr.funcionario.salvar': 'FUNCIONARIOS', 'ferr.equipamento.salvar': 'EQUIPAMENTOS',
  'ferr.categoria.salvar': 'CATEGORIAS', 'ferr.localizacao.salvar': 'LOCALIZACOES', 'ferr.fornecedor.salvar': 'FORNECEDORES'
};
Object.entries(TIPOS).forEach(([t, e]) => registrarTipo(t, e));

const agora = () => new Date().toISOString();

registrarAplicador('ferr.liberar', async (op, L) => {
  const p = op.payload;
  const quando = new Date(op.criado_local_em);
  for (const it of p.itens) {
    const eq = await L.get('EQUIPAMENTOS', it.equipamento_id);
    if (!eq) continue;
    const cat = eq.categoria_id ? await L.get('CATEGORIAS', eq.categoria_id) : null;
    const pz = prazoDoEquipamento(eq, cat);
    const lacre = eq.locado || it.locado ? (eq.lacre_numero || '') : (eq.lacre_numero || normalizarLacre(it.lacre_numero));
    await L.put('EMPRESTIMOS', {
      id: it.emprestimo_id, obra_id: op.obra_id, liberacao_id: p.id, equipamento_id: eq.id, funcionario_id: p.funcionario_id,
      encarregado_id: p.encarregado_id, lacre_numero: lacre, patrimonio: eq.patrimonio || it.patrimonio || '',
      descricao: (eq.codigo ? eq.codigo + ' – ' : '') + eq.descricao, extensoes_qtd: Number(it.extensoes_qtd) || 0,
      liberado_em: quando.toISOString(), prazo: it.prazo || calcularPrazo(quando, pz.tipo, pz.dias), aberto: true,
      itens_maleta: it.itens_maleta || eq.itens_maleta || null, alterado_em: agora()
    });
    await L.put('EQUIPAMENTOS', { id: eq.id, situacao: 'EM_USO', lacre_numero: lacre, locado: !!(eq.locado || it.locado) });
  }
  if (p.lgpd_aceite) await L.put('FUNCIONARIOS', { id: p.funcionario_id, lgpd_versao: p.lgpd_versao_local || '', lgpd_aceite_em: op.criado_local_em });
});

registrarAplicador('ferr.devolver', async (op, L) => {
  const p = op.payload;
  for (const it of p.itens) {
    const emp = await L.get('EMPRESTIMOS', it.emprestimo_id);
    if (!emp) continue;
    await L.put('EMPRESTIMOS', { id: emp.id, aberto: false, devolvido_em: op.criado_local_em, conservacao: it.conservacao,
      extensoes_devolvidas: it.extensoes_devolvidas, itens_faltando: it.itens_faltando || null });
    const manut = it.conservacao === 'DEFEITO' || it.lacre_rompido;
    await L.put('EQUIPAMENTOS', Object.assign({ id: emp.equipamento_id, situacao: manut ? 'MANUTENCAO' : 'DISPONIVEL' }, it.lacre_rompido ? { lacre_numero: '' } : {}));
    const falta = (emp.extensoes_qtd || 0) - (Number(it.extensoes_devolvidas) || 0);
    if (falta > 0) {
      await L.put('PENDENCIAS', { id: crypto.randomUUID(), obra_id: op.obra_id, funcionario_id: emp.funcionario_id, emprestimo_id: emp.id,
        equipamento_id: emp.equipamento_id, tipo: 'EXTENSAO', quantidade: falta, descricao: falta + ' extensão(ões) não devolvida(s) com ' + emp.descricao,
        resolvida: false, criado_em: agora() });
    }
    for (const item of it.itens_faltando || []) {
      await L.put('PENDENCIAS', { id: crypto.randomUUID(), obra_id: op.obra_id, funcionario_id: emp.funcionario_id, emprestimo_id: emp.id,
        equipamento_id: emp.equipamento_id, tipo: 'ITEM_MALETA', quantidade: 1, descricao: item + ' (maleta ' + emp.descricao + ')', resolvida: false, criado_em: agora() });
    }
    if (manut) {
      await L.put('MANUTENCOES', { id: crypto.randomUUID(), obra_id: op.obra_id, equipamento_id: emp.equipamento_id, origem: 'DEVOLUCAO_DEFEITO',
        emprestimo_id: emp.id, motivo: it.defeito || 'Lacre rompido na devolução', enviado_em: op.criado_local_em, aberta: true });
    }
  }
});

registrarAplicador('ferr.manutencao.enviar', async (op, L) => {
  const p = op.payload;
  await L.put('MANUTENCOES', { id: p.id, obra_id: op.obra_id, equipamento_id: p.equipamento_id, origem: 'ENVIO_MANUAL', motivo: p.motivo,
    fornecedor_id: p.fornecedor_id || '', previsao: p.previsao || '', enviado_em: op.criado_local_em, aberta: true });
  await L.put('EQUIPAMENTOS', { id: p.equipamento_id, situacao: 'MANUTENCAO' });
});

registrarAplicador('ferr.manutencao.atualizar', async (op, L) => {
  const p = op.payload;
  await L.put('MANUTENCOES', { id: p.id, fornecedor_id: p.fornecedor_id, previsao: p.previsao, laudo: p.laudo });
});

registrarAplicador('ferr.manutencao.concluir', async (op, L) => {
  const p = op.payload;
  const m = await L.get('MANUTENCOES', p.id);
  await L.put('MANUTENCOES', { id: p.id, aberta: false, resultado: p.resultado, laudo: p.laudo, concluida_em: op.criado_local_em });
  if (m) await L.put('EQUIPAMENTOS', { id: m.equipamento_id, situacao: p.resultado === 'REPARADO' ? 'DISPONIVEL' : 'BAIXADO' });
});

registrarAplicador('ferr.transferir', async (op, L) => {
  const p = op.payload;
  if (!p.obra_destino_id || p.obra_destino_id === op.obra_id) await L.put('EQUIPAMENTOS', { id: p.equipamento_id, localizacao_id: p.localizacao_id });
  else if (p.direto) await L.put('EQUIPAMENTOS', { id: p.equipamento_id, situacao: 'EM_TRANSFERENCIA', obra_destino_id: p.obra_destino_id });
  else await L.put('SOLICITACOES', { id: p.solicitacao_id, obra_id: op.obra_id, tipo: 'TRANSFERENCIA_OBRA', status: 'PENDENTE', motivo: p.motivo,
    dados: { equipamento_id: p.equipamento_id, obra_destino_id: p.obra_destino_id }, criado_em: agora() });
});

registrarAplicador('ferr.receber', async (op, L) => {
  const p = op.payload;
  await L.put('EQUIPAMENTOS', { id: p.equipamento_id, obra_id: op.obra_id, situacao: 'DISPONIVEL', obra_destino_id: '', localizacao_id: p.localizacao_id });
});

registrarAplicador('ferr.estornar', async (op, L) => {
  const p = op.payload;
  if (p.direto) {
    const emp = await L.get('EMPRESTIMOS', p.emprestimo_id);
    await L.put('EMPRESTIMOS', { id: p.emprestimo_id, aberto: false, estornado: true });
    if (emp) await L.put('EQUIPAMENTOS', { id: emp.equipamento_id, situacao: 'DISPONIVEL' });
  } else {
    await L.put('SOLICITACOES', { id: p.solicitacao_id, obra_id: op.obra_id, tipo: 'ESTORNO', status: 'PENDENTE', motivo: p.motivo,
      dados: { emprestimo_id: p.emprestimo_id }, criado_em: agora() });
  }
});

registrarAplicador('ferr.solicitacao.decidir', async (op, L) => {
  const p = op.payload;
  await L.put('SOLICITACOES', { id: p.id, status: p.aprovar ? 'APROVADA' : 'REPROVADA', justificativa: p.justificativa || '' });
});

registrarAplicador('ferr.prazo.alterar', async (op, L) => {
  const p = op.payload;
  await L.put('EMPRESTIMOS', { id: p.emprestimo_id, prazo: p.sem_prazo ? '' : p.prazo });
});

registrarAplicador('ferr.ajuste', async (op, L) => {
  const p = op.payload;
  await L.put('EQUIPAMENTOS', { id: p.equipamento_id, situacao: p.situacao_nova, obra_destino_id: '' });
});

registrarAplicador('ferr.pendencia.resolver', async (op, L) => {
  const p = op.payload;
  await L.put('PENDENCIAS', { id: p.id, resolvida: true, resolucao: p.resolucao, resolvida_em: op.criado_local_em });
});

registrarAplicador('ferr.lacre.trocar', async (op, L) => {
  const p = op.payload;
  await L.put('EQUIPAMENTOS', { id: p.equipamento_id, lacre_numero: normalizarLacre(p.lacre_novo) });
});

registrarAplicador('ferr.lacres.cadastrar', async (op, L) => {
  for (const n of op.payload.numeros) {
    await L.put('LACRES', { id: 'local-' + n, obra_id: op.obra_id, numero: normalizarLacre(n), situacao: 'DISPONIVEL', equipamento_id: '' });
  }
});
