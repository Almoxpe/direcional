/**
 * Feedbacks — tela inicial do módulo e roteamento das subtelas (#/feedbacks/<tela>/...).
 */
import { h, trocar, icone, vazio } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { obraAtiva } from '../menu/menu.js';
import { dadosFb, indicadores, pode, notaTxt, fmtSemana, FbCalculo, cabecalhoFb } from './comum.js';
import './local.js';
import { telaSemana, telaAvaliacoes } from './avaliar.js';
import { telaEquipe, telaComponente } from './equipe.js';
import { telaAcoes } from './acoes.js';
import { telaRelatoriosFb } from './relatorios.js';

const SUBTELAS = {
  semana: { tela: telaSemana, obra: true },
  avaliacao: { tela: (raiz, ctx) => telaSemana(raiz, { ...ctx, porId: true }) },
  avaliacoes: { tela: telaAvaliacoes },
  equipe: { tela: telaEquipe },
  componente: { tela: telaComponente },
  acoes: { tela: telaAcoes },
  relatorios: { tela: telaRelatoriosFb }
};

export async function telaFeedbacks(raiz, ctx) {
  if (!pode('fb.consultar')) return ctx.navegar('/menu');
  const obra = await obraAtiva();
  if (!obra) return ctx.navegar('/obras');
  const sub = SUBTELAS[ctx.params[0]];
  if (sub) {
    if (sub.obra && obra.id === 'REGIONAL') {
      trocar(raiz, h('section', { class: 'conteudo' }, vazio('Selecione uma obra para avaliar (a visão regional é só para consulta).', 'obra'),
        h('p', { class: 'centro' }, h('a', { class: 'btn btn-pri', href: '#/obras' }, 'Escolher obra'))));
      return;
    }
    return sub.tela(raiz, { ...ctx, params: ctx.params.slice(1), obra });
  }
  return inicio(raiz, { ...ctx, obra });
}

async function inicio(raiz, { obra, navegar }) {
  const desenhar = async () => {
    const d = await dadosFb(obra.id);
    const ind = indicadores(d);
    const regional = d.regional;
    const avalia = !regional && d.pode('fb.avaliar');
    const seg = FbCalculo.segunda(d.hoje), ant = FbCalculo.semanaAnterior(d.hoje);
    const indicador = (rotulo, valor, sub, cls, destino, teste) => h(destino ? 'button' : 'div', { class: 'indicador ' + (cls || ''),
      onclick: destino ? () => navegar(destino) : null, 'data-teste': 'ind-' + teste },
    h('span', { class: 'ind-rotulo' }, rotulo), h('strong', {}, String(valor)), sub ? h('span', { class: 'ind-sub' }, sub) : null);
    const acao = (rotulo, ic, destino, mostrar, cls = '', cont = 0, teste = '', sub = '') => (!mostrar ? null
      : h('a', { class: 'card-modulo card-acao ' + cls, href: '#' + destino, 'data-teste': 'acao-' + teste },
        icone(ic, 'ico ico-modulo'), h('strong', {}, rotulo, cont ? h('b', { class: 'contagem' }, String(cont)) : null), sub ? h('small', {}, sub) : null));
    const situ = (a, noPrazo) => (!a ? (noPrazo ? 'não iniciada' : 'fora do prazo') : a.situacao === 'RASCUNHO' ? 'rascunho' : 'nota ' + notaTxt(a.nota));
    const pendPassada = avalia && (!ind.semanaPassada || ind.semanaPassada.situacao === 'RASCUNHO');
    const semEquipe = !regional && !d.ativos.length;
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoFb('Feedbacks', obra, null, '#/menu', 'Início'),
      semEquipe ? h('div', { class: 'bloco-alerta', 'data-teste': 'sem-equipe' }, icone('alerta'),
        h('p', {}, 'A equipe do almoxarifado desta obra ainda não tem componentes. ',
          d.pode('fb.equipes') ? h('a', { href: '#/feedbacks/equipe' }, 'Montar a equipe') : 'Peça ao almoxarife para montar a equipe.')) : null,
      h('div', { class: 'grade-modulos grade-acoes' },
        acao('Avaliar semana passada', 'ok', '/feedbacks/semana/' + ant, pendPassada && !semEquipe, 'card-destaque', 0, 'avaliar-passada',
          fmtSemana(ant) + ' · ' + situ(ind.semanaPassada, ind.passadaNoPrazo)),
        acao('Avaliar esta semana', 'ok', '/feedbacks/semana/' + seg, avalia && !semEquipe && (!ind.estaSemana || ind.estaSemana.situacao === 'RASCUNHO'),
          pendPassada ? '' : 'card-destaque', 0, 'avaliar-esta', fmtSemana(seg) + ' · ' + situ(ind.estaSemana, true)),
        acao('Avaliações', 'auditoria', '/feedbacks/avaliacoes', true, '', ind.pendentes, 'avaliacoes'),
        acao('Equipe', 'equipe', '/feedbacks/equipe', true, '', ind.semCiencia, 'equipe'),
        acao('Planos de ação', 'lista', '/feedbacks/acoes', d.pode('fb.acoes') || d.pode('fb.consultar'), '', ind.atrasadas, 'acoes'),
        acao('Relatórios', 'relatorio', '/feedbacks/relatorios', pode('fb.relatorios') || pode('fb.criterios'), '', 0, 'relatorios')),
      h('div', { class: 'indicadores indicadores-ferr' },
        indicador('Última nota da equipe', ind.ultima ? notaTxt(ind.ultima.nota) : '—', ind.ultima ? (regional ? d.codObra(ind.ultima.obra_id) + ' · ' : '') + fmtSemana(ind.ultima.semana_inicio) : 'nenhuma avaliação concluída',
          ind.ultima && ind.ultima.nota < d.limite ? 'ind-alerta' : 'ind-ok', ind.ultima ? '/feedbacks/avaliacao/' + ind.ultima.id : null, 'ultima'),
        indicador('Média das 4 últimas', notaTxt(ind.media4), d.pode('fb.individual') && ind.media4ind ? 'individual: ' + notaTxt(ind.media4ind) : 'nota da equipe',
          ind.media4 && ind.media4 < d.limite ? 'ind-alerta' : '', null, 'media4'),
        indicador('Semanas sem avaliação', ind.pendentes, regional ? 'veja por obra' : 'prazo já terminou', ind.pendentes ? 'ind-alerta' : '', '/feedbacks/avaliacoes', 'pendentes'),
        indicador('Feedback a conversar', ind.naoConversadas, 'avaliações concluídas', ind.naoConversadas ? 'ind-alerta' : '', '/feedbacks/avaliacoes', 'conversar'),
        indicador('Componentes', ind.componentes, ind.semCiencia ? `${ind.semCiencia} sem ciência registrada` : 'na equipe', ind.semCiencia ? 'ind-alerta' : '', '/feedbacks/equipe', 'componentes'),
        indicador('Ações em aberto', ind.abertas, ind.atrasadas ? `${ind.atrasadas} atrasada(s)` : 'nenhuma atrasada', ind.atrasadas ? 'ind-alerta' : '', '/feedbacks/acoes', 'acoes')),
      h('p', { class: 'ajuda' }, `Semana de segunda a sexta. Prazo para avaliar: ${d.prazo} dia(s) útil(eis) depois da sexta. Notas de 1 a 5; abaixo de ${notaTxt(d.limite)} ficam em destaque.`)));
  };
  await desenhar();
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

export const permissaoModulo = () => pode('fb.consultar');
