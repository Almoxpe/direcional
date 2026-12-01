/**
 * Feedbacks — planos de ação (da equipe ou de um componente): responsável, prazo, situação e atraso.
 * Funciona sem internet.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { dadosFb, cabecalhoFb, seloAcao, fmtDia, fmtSemana, nomeUsuario, mensagemFila, pendente, FbCalculo, SIT_ACAO } from './comum.js';

/** Campos de uma ação nova (usados no formulário da semana e no modal). */
export function formAcaoCampos(ac, membros, individual, aoMudar) {
  const liga = (k, el, ev = 'input') => { el.value = ac[k] || ''; el.addEventListener(ev, () => { ac[k] = el.value; aoMudar?.(); }); return el; };
  return h('div', { class: 'form form-grade' },
    individual ? campo('Para', liga('membro_id', h('select', { 'data-teste': 'acao-para' }, h('option', { value: '' }, 'Equipe'),
      membros.map((m) => h('option', { value: m.id }, m.nome))), 'change')) : null,
    campo('O que fazer', liga('descricao', h('input', { type: 'text', maxlength: 500, 'data-teste': 'acao-descricao' }))),
    campo('Responsável', liga('responsavel', h('input', { type: 'text', maxlength: 120, 'data-teste': 'acao-responsavel' }))),
    campo('Prazo', liga('prazo', h('input', { type: 'date', 'data-teste': 'acao-prazo' }), 'change')));
}

/** Modal de nova ação (fora do formulário da semana). Devolve true quando registrada. */
export function formAcao(d, oid, av, membros) {
  const ac = { id: crypto.randomUUID(), membro_id: '', descricao: '', responsavel: '', prazo: '' };
  const individual = d.pode('fb.individual', oid);
  return modal('Nova ação' + (av ? ' · semana ' + fmtSemana(av.semana_inicio) : ''), (fechar) => h('div', {},
    formAcaoCampos(ac, membros || d.ativos.filter((m) => m.obra_id === oid), individual),
    h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', onclick: () => fechar(null) }, 'Cancelar'),
      h('button', { class: 'btn btn-pri', 'data-teste': 'acao-salvar', onclick: async () => {
        if (!ac.descricao.trim() || !ac.responsavel.trim()) return toast('Preencha o que fazer e o responsável.', 'erro');
        try {
          await sync.enfileirar('fb.acao.salvar', { ...ac, descricao: ac.descricao.trim(), responsavel: ac.responsavel.trim(), avaliacao_id: av ? av.id : '', _nome: nomeUsuario() },
            { obra_id: oid, descricao: 'Nova ação: ' + ac.descricao.trim().slice(0, 60) });
          toast(mensagemFila(), 'ok');
          fechar(true);
        } catch (e) { toast(e.message, 'erro'); }
      } }, 'Registrar ação'))));
}

function mudarSituacao(a, nova, depois) {
  const comentario = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'acao-comentario',
    placeholder: nova === 'CANCELADA' ? 'Motivo do cancelamento (obrigatório)' : 'Comentário (opcional)' });
  modal(SIT_ACAO[nova].nome + ': ' + a.descricao.slice(0, 50), (fechar) => h('div', { class: 'form' }, campo('Comentário', comentario),
    h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', onclick: () => fechar(null) }, 'Voltar'),
      h('button', { class: 'btn btn-pri', 'data-teste': 'acao-confirmar', onclick: async () => {
        if (nova === 'CANCELADA' && !comentario.value.trim()) return toast('Informe o motivo do cancelamento.', 'erro');
        try {
          await sync.enfileirar('fb.acao.situacao', { acao_id: a.id, situacao: nova, comentario: comentario.value.trim(), _nome: nomeUsuario() },
            { obra_id: a.obra_id, descricao: `Ação ${SIT_ACAO[nova].nome.toLowerCase()}: ${a.descricao.slice(0, 60)}` });
          toast(mensagemFila(), 'ok');
          fechar(true);
          depois();
        } catch (e) { toast(e.message, 'erro'); }
      } }, 'Confirmar'))));
}

const FILTROS = [['abertas', 'Em aberto'], ['atrasadas', 'Atrasadas'], ['todas', 'Todas']];

export async function telaAcoes(raiz, { obra, params }) {
  let filtro = FILTROS.find((f) => f[0] === params[0])?.[0] || 'abertas';
  const desenhar = async () => {
    const d = await dadosFb(obra.id);
    const individual = (a) => d.pode('fb.individual', a.obra_id);
    const lista = d.acoesObra.filter((a) => !a.membro_id || individual(a)).filter((a) => {
      if (filtro === 'atrasadas') return FbCalculo.acaoAtrasada(a, d.hoje);
      if (filtro === 'abertas') return a.situacao === 'ABERTA' || a.situacao === 'ANDAMENTO';
      return true;
    }).sort((a, b) => ((a.prazo || '9') < (b.prazo || '9') ? -1 : 1));
    const nav = h('nav', { class: 'abas' }, FILTROS.map(([k, n]) => h('button', { class: 'aba' + (filtro === k ? ' aba-ativa' : ''), 'data-teste': 'filtro-' + k,
      onclick: () => { filtro = k; desenhar(); } }, h('span', {}, n))));
    const podeNova = !d.regional && d.pode('fb.acoes');
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoFb('Planos de ação', obra, podeNova ? h('button', { class: 'btn btn-pri', 'data-teste': 'nova-acao',
        onclick: () => formAcao(d, obra.id, null).then((ok) => { if (ok) desenhar(); }) }, icone('mais'), 'Nova ação') : null),
      nav,
      h('ul', { class: 'lista-cards', 'data-teste': 'lista-acoes' }, lista.length ? lista.map((a) => {
        const aberta = a.situacao === 'ABERTA' || a.situacao === 'ANDAMENTO';
        const pode = !d.regional && d.pode('fb.acoes', a.obra_id) && aberta;
        const m = a.membro_id ? d.membro(a.membro_id) : null;
        return h('li', { class: 'item item-coluna', 'data-teste': 'acao-item' },
          h('div', { class: 'item-principal' }, h('strong', {}, a.descricao),
            h('small', {}, [d.regional ? d.codObra(a.obra_id) : '', m ? m.nome : 'Equipe', 'Responsável: ' + a.responsavel, 'Prazo: ' + fmtDia(a.prazo),
              a.semana_inicio ? 'Semana ' + fmtSemana(a.semana_inicio) : ''].filter(Boolean).join(' · ')),
            a.comentario ? h('small', {}, 'Comentário: ' + a.comentario) : null,
            a.concluida_em ? h('small', {}, 'Concluída em ' + dataHora(a.concluida_em)) : null),
          h('div', { class: 'item-selos' }, seloAcao(a, d.hoje), pendente(a)),
          pode ? h('div', { class: 'barra-botoes' },
            a.situacao === 'ABERTA' ? h('button', { class: 'btn btn-sec', 'data-teste': 'acao-andamento', onclick: () => mudarSituacao(a, 'ANDAMENTO', desenhar) }, 'Em andamento') : null,
            h('button', { class: 'btn btn-pri', 'data-teste': 'acao-concluir', onclick: () => mudarSituacao(a, 'CONCLUIDA', desenhar) }, icone('ok'), 'Concluir'),
            h('button', { class: 'btn btn-link', 'data-teste': 'acao-cancelar', onclick: () => mudarSituacao(a, 'CANCELADA', desenhar) }, 'Cancelar')) : null);
      }) : h('li', {}, vazio(filtro === 'todas' ? 'Nenhuma ação registrada.' : 'Nenhuma ação ' + (filtro === 'atrasadas' ? 'atrasada.' : 'em aberto.'), 'lista')))));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}
