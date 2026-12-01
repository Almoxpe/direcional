/**
 * Feedbacks — tipos de operação e como cada uma aparece na cópia local enquanto não chega ao servidor
 * (modo offline). A nota é calculada com a mesma regra do servidor (calculo.js). Quando o servidor confirma,
 * a versão dele substitui a local; se recusar, tudo volta ao estado anterior.
 */
import { registrarTipo, registrarAplicador } from '../../core/sync.js';
import { db } from '../../core/db.js';
import { LocCalculo } from '../locacoes/calculo.js';
import { FbCalculo } from './calculo.js';

const TIPOS = {
  'fb.membro.salvar': 'MEMBROS_FB', 'fb.membro.sair': 'MEMBROS_FB', 'fb.ciencia': 'MEMBROS_FB',
  'fb.avaliacao.salvar': 'AVALIACOES_FB', 'fb.conversar': 'AVALIACOES_FB', 'fb.retificar': 'AVALIACOES_FB',
  'fb.acao.salvar': 'ACOES_FB', 'fb.acao.situacao': 'ACOES_FB', 'fb.criterio.salvar': 'CRITERIOS_FB'
};
Object.entries(TIPOS).forEach(([t, e]) => registrarTipo(t, e));

const TEXTOS = ['pontos_positivos', 'pontos_melhoria', 'observacoes'];
const textos = (p) => Object.fromEntries(TEXTOS.map((k) => [k, String(p?.[k] || '').trim()]));
const limpar = (notas) => Object.fromEntries(Object.entries(notas || {}).filter(([, v]) => FbCalculo.notaValida(v)).map(([k, v]) => [k, Number(v)]));

async function criteriosAtivos() {
  return (await db.todos('CRITERIOS_FB')).filter((c) => c.ativo !== false)
    .sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0)).map((c) => ({ id: c.id, nome: c.nome, peso: Number(c.peso) > 0 ? Number(c.peso) : 1 }));
}

async function equipeDa(obraId) {
  return (await db.todos('EQUIPES_FB')).find((e) => e.obra_id === obraId && e.ativo !== false) || { id: '' };
}

async function mediaIndividual(L, avId) {
  const fs = (await db.todos('INDIVIDUAIS_FB')).filter((f) => f.ativo !== false && f.avaliacao_id === avId && f.situacao === 'CONCLUIDA');
  return FbCalculo.media(fs.map((f) => f.nota));
}

registrarAplicador('fb.membro.salvar', async (op, L) => {
  const p = op.payload;
  const atual = await L.get('MEMBROS_FB', p.id);
  if (atual) await L.put('MEMBROS_FB', { id: p.id, lider: !!p.lider });
  else {
    const f = await L.get('FB_FUNCIONARIOS', p.funcionario_id) || await L.get('FUNCIONARIOS', p.funcionario_id) || {};
    const eq = await equipeDa(op.obra_id);
    await L.put('MEMBROS_FB', { id: p.id, obra_id: op.obra_id, equipe_id: eq.id, funcionario_id: p.funcionario_id, nome: f.nome || '', funcao: f.funcao || '',
      email: String(f.email || '').toLowerCase(), lider: !!p.lider, entrada: p.entrada || LocCalculo.hoje(new Date()), saida: '', motivo_saida: '',
      ativo: true, usuario_nome: p._nome || '', criado_em: op.criado_local_em });
  }
  if (p.lider) {
    const outros = (await db.todos('MEMBROS_FB')).filter((m) => m.obra_id === op.obra_id && m.lider && !m.saida && m.id !== p.id);
    for (const m of outros) await L.put('MEMBROS_FB', { id: m.id, lider: false });
  }
});

registrarAplicador('fb.membro.sair', async (op, L) => {
  const p = op.payload;
  await L.put('MEMBROS_FB', { id: p.membro_id, saida: p.saida, motivo_saida: p.motivo || '', lider: false });
});

registrarAplicador('fb.ciencia', async (op, L) => {
  const p = op.payload;
  await L.put('MEMBROS_FB', { id: p.membro_id, ciencia_em: p.ciencia_em || op.criado_local_em, ciencia_versao: String(p.versao || ''),
    ciencia_assinatura_id: p.assinatura_id || '', ciencia_por_nome: p._nome || '' });
});

async function novaAcao(op, L, ac, av) {
  const eq = await equipeDa(op.obra_id);
  await L.put('ACOES_FB', { id: ac.id, obra_id: op.obra_id, avaliacao_id: av ? av.id : (ac.avaliacao_id || ''), equipe_id: eq.id, membro_id: ac.membro_id || '',
    semana_inicio: av ? av.semana_inicio : '', descricao: ac.descricao, responsavel: ac.responsavel, prazo: ac.prazo || '', situacao: 'ABERTA', comentario: '',
    ativo: true, usuario_nome: ac._nome || '', criado_em: op.criado_local_em });
}

registrarAplicador('fb.avaliacao.salvar', async (op, L) => {
  const p = op.payload;
  let a = await L.get('AVALIACOES_FB', p.id);
  const criterios = a && Array.isArray(a.criterios) && a.criterios.length ? a.criterios : await criteriosAtivos();
  const semana = a ? a.semana_inicio : p.semana_inicio;
  const quem = { avaliador_id: p._uid || '', avaliador_nome: p._nome || '' };
  if (!a) {
    const eq = await equipeDa(op.obra_id);
    a = { id: p.id, obra_id: op.obra_id, equipe_id: eq.id, semana_inicio: semana, semana_fim: FbCalculo.sexta(semana), situacao: 'RASCUNHO', notas: null,
      criterios, nota: 0, media_individual: 0, pontos_positivos: '', pontos_melhoria: '', observacoes: '', foto_ids: null, fora_prazo_motivo: p.fora_prazo_motivo || '',
      retificacoes: 0, ativo: true, usuario_nome: p._nome || '', criado_em: op.criado_local_em, ...quem };
    await L.put('AVALIACOES_FB', a);
  }
  if (p.equipe) {
    const notas = limpar(p.equipe.notas);
    const fotos = (p.equipe.foto_ids || []).filter(Boolean);
    await L.put('AVALIACOES_FB', { id: a.id, notas, nota: FbCalculo.nota(notas, criterios), ...textos(p.equipe), foto_ids: fotos.length ? fotos : null, ...quem,
      ...(p.fora_prazo_motivo && !a.fora_prazo_motivo ? { fora_prazo_motivo: p.fora_prazo_motivo } : {}) });
  }
  const existentes = (await db.todos('INDIVIDUAIS_FB')).filter((f) => f.ativo !== false && f.avaliacao_id === a.id);
  for (const fi of p.individuais || []) {
    const ex = existentes.find((f) => f.membro_id === fi.membro_id);
    const m = await L.get('MEMBROS_FB', fi.membro_id) || {};
    const notas = limpar(fi.notas);
    const campos = { notas, nota: FbCalculo.nota(notas, criterios), ...textos(fi), situacao: p.concluir ? 'CONCLUIDA' : 'RASCUNHO',
      concluida_em: p.concluir ? op.criado_local_em : '', ...quem };
    if (ex) await L.put('INDIVIDUAIS_FB', { id: ex.id, ...campos });
    else {
      await L.put('INDIVIDUAIS_FB', { id: fi.id, obra_id: op.obra_id, avaliacao_id: a.id, membro_id: fi.membro_id, funcionario_id: m.funcionario_id || '', nome: m.nome || '',
        semana_inicio: semana, criterios, retificacoes: 0, ativo: true, criado_em: op.criado_local_em, ...campos });
    }
  }
  for (const ac of p.acoes || []) await novaAcao(op, L, { ...ac, _nome: p._nome }, a);
  const fim = {};
  if (p.concluir && p.equipe) Object.assign(fim, { situacao: 'CONCLUIDA', concluida_em: op.criado_local_em });
  fim.media_individual = await mediaIndividual(L, a.id);
  await L.put('AVALIACOES_FB', { id: a.id, ...fim });
});

registrarAplicador('fb.conversar', async (op, L) => {
  const p = op.payload;
  await L.put('AVALIACOES_FB', { id: p.avaliacao_id, situacao: 'CONVERSADA', conversada_em: op.criado_local_em, conversada_dia: p.dia,
    conversada_por_nome: p._nome || '', assinatura_id: p.assinatura_id || '', conversa_obs: p.observacao || '' });
});

registrarAplicador('fb.retificar', async (op, L) => {
  const p = op.payload;
  const tabela = p.individual_id ? 'INDIVIDUAIS_FB' : 'AVALIACOES_FB';
  const alvo = await L.get(tabela, p.individual_id || p.avaliacao_id);
  if (!alvo) return;
  const crit = Array.isArray(alvo.criterios) && alvo.criterios.length ? alvo.criterios : await criteriosAtivos();
  const notas = limpar(p.notas);
  await L.put(tabela, { id: alvo.id, notas, nota: FbCalculo.nota(notas, crit), ...textos(p), retificacoes: Number(alvo.retificacoes || 0) + 1,
    retificada_por_nome: p._nome || '', retificada_em: op.criado_local_em, retificacao_motivo: p.motivo });
  if (p.individual_id) await L.put('AVALIACOES_FB', { id: p.avaliacao_id, media_individual: await mediaIndividual(L, p.avaliacao_id) });
});

registrarAplicador('fb.acao.salvar', async (op, L) => {
  const p = op.payload;
  const av = p.avaliacao_id ? await L.get('AVALIACOES_FB', p.avaliacao_id) : null;
  await novaAcao(op, L, p, av);
});

registrarAplicador('fb.acao.situacao', async (op, L) => {
  const p = op.payload;
  const ac = await L.get('ACOES_FB', p.acao_id) || {};
  await L.put('ACOES_FB', { id: p.acao_id, situacao: p.situacao, comentario: p.comentario || ac.comentario || '',
    concluida_em: p.situacao === 'CONCLUIDA' ? op.criado_local_em : '', atualizada_por_nome: p._nome || '' });
});

registrarAplicador('fb.criterio.salvar', async (op, L) => {
  const p = op.payload;
  await L.put('CRITERIOS_FB', { id: p.id, obra_id: '', nome: p.nome, descricao: p.descricao || '', peso: Number(String(p.peso || 1).replace(',', '.')) || 1,
    ordem: Number(p.ordem) || 0, ativo: p.ativo !== false });
});
