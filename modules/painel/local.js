/**
 * Painel — tipo de operação dos tetos mensais e como ele aparece na cópia local enquanto não chega ao servidor.
 */
import { registrarTipo, registrarAplicador } from '../../core/sync.js';

registrarTipo('painel.meta.salvar', 'PAINEL_METAS');

const valor = (v) => {
  let s = String(v ?? '').trim().replace(/^R\$\s*/, '');
  if (!s) return 0;
  if (/,/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  return Math.round((Number(s) || 0) * 100) / 100;
};

registrarAplicador('painel.meta.salvar', async (op, L) => {
  const p = op.payload;
  const atual = await L.get('PAINEL_METAS', p.id);
  await L.put('PAINEL_METAS', { id: p.id, obra_id: op.obra_id, categoria: p.categoria, valor: valor(p.valor), observacao: p.observacao || '',
    ativo: true, ...(atual ? {} : { criado_em: op.criado_local_em }) });
});
