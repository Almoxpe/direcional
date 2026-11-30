/**
 * Caçambas — tela inicial do módulo e roteamento das subtelas (#/cacambas/<tela>/...).
 */
import { h, trocar, icone, vazio } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { obraAtiva } from '../menu/menu.js';
import { dadosCac, indicadores, pode, moeda, volTxt } from './comum.js';
import './local.js';
import { telaLista, telaCacamba, formSolicitar, formEntrada, formEditar } from './cacambas.js';
import { telaMedicoes, telaMedicao, formMedicao } from './medicoes.js';
import { telaRelatoriosCac } from './relatorios.js';

const SUBTELAS = {
  lista: { tela: telaLista },
  cacamba: { tela: telaCacamba },
  solicitar: { tela: formSolicitar, obra: true },
  entrada: { tela: formEntrada, obra: true },
  editar: { tela: formEditar, obra: true },
  medicoes: { tela: telaMedicoes },
  medicao: { tela: telaMedicao },
  'nova-medicao': { tela: formMedicao, obra: true },
  relatorios: { tela: telaRelatoriosCac }
};

export async function telaCacambas(raiz, ctx) {
  if (!pode('cac.consultar')) return ctx.navegar('/menu');
  const obra = await obraAtiva();
  if (!obra) return ctx.navegar('/obras');
  const sub = SUBTELAS[ctx.params[0]];
  if (sub) {
    if (sub.obra && obra.id === 'REGIONAL') {
      trocar(raiz, h('section', { class: 'conteudo' }, vazio('Selecione uma obra para esta operação (a visão regional é só para consulta).', 'obra'),
        h('p', { class: 'centro' }, h('a', { class: 'btn btn-pri', href: '#/obras' }, 'Escolher obra'))));
      return;
    }
    return sub.tela(raiz, { ...ctx, params: ctx.params.slice(1), obra });
  }
  return inicio(raiz, { ...ctx, obra });
}

async function inicio(raiz, { obra, navegar }) {
  const desenhar = async () => {
    const d = await dadosCac(obra.id);
    const ind = indicadores(d);
    const regional = d.regional;
    const lanca = !regional && d.pode('cac.lancar');
    const indicador = (rotulo, valor, sub, cls, destino, teste) => h(destino ? 'button' : 'div', { class: 'indicador ' + (cls || ''),
      onclick: destino ? () => navegar(destino) : null, 'data-teste': 'ind-' + teste },
    h('span', { class: 'ind-rotulo' }, rotulo), h('strong', {}, String(valor)), sub ? h('span', { class: 'ind-sub' }, sub) : null);
    const acao = (rotulo, ic, destino, mostrar, cls = '', cont = 0, teste = '') => (!mostrar ? null
      : h('a', { class: 'card-modulo card-acao ' + cls, href: '#' + destino, 'data-teste': 'acao-' + (teste || destino.split('/').pop()) },
        icone(ic, 'ico ico-modulo'), h('strong', {}, rotulo, cont ? h('b', { class: 'contagem' }, String(cont)) : null)));
    trocar(raiz, h('section', { class: 'conteudo' },
      h('div', { class: 'ferr-cab' }, h('a', { href: '#/menu', class: 'btn-link' }, icone('voltar'), 'Início'),
        h('h1', { class: 'titulo-tela' }, 'Caçambas', h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo))),
      h('div', { class: 'grade-modulos grade-acoes' },
        acao('Solicitar caçamba', 'relogio', '/cacambas/solicitar', lanca, 'card-destaque'),
        acao('Registrar entrada', 'caminhao', '/cacambas/entrada', lanca, 'card-destaque'),
        acao('Na obra agora', 'cacamba', '/cacambas/lista/na-obra', true, regional || !lanca ? 'card-destaque' : '', ind.naObra, 'na-obra'),
        acao('Pedidos aguardando', 'relogio', '/cacambas/lista/solicitadas', ind.pedidos > 0, '', ind.pedidos, 'solicitadas'),
        acao('Medições', 'auditoria', '/cacambas/medicoes', true, '', ind.aFechar + ind.aAprovar, 'medicoes'),
        acao('Relatórios e cadastros', 'relatorio', '/cacambas/relatorios', pode('cac.relatorios') || d.pode('cac.cadastros') || d.pode('cac.precos'), '', 0, 'relatorios')),
      h('div', { class: 'indicadores indicadores-ferr' },
        indicador('Na obra agora', ind.naObra, ind.semTroca ? `${ind.semTroca} há mais de ${d.diasSemTroca} dias sem troca` : 'caçambas estacionárias',
          ind.semTroca ? 'ind-alerta' : '', '/cacambas/lista/na-obra', 'na-obra'),
        indicador('Pedidos aguardando', ind.pedidos, ind.atrasados ? `${ind.atrasados} há mais de ${d.horasPedido} h` : 'ainda não chegaram',
          ind.atrasados ? 'ind-alerta' : '', '/cacambas/lista/solicitadas', 'pedidos'),
        indicador('Retiradas e viagens do mês', `${ind.retiradasMes} / ${ind.viagensMes}`, volTxt(ind.volumeMes), '', '/cacambas/lista/todas', 'mes'),
        indicador('Gasto do mês', moeda(ind.gastoMes), 'do dia 1 até hoje', 'ind-ok', null, 'gasto-mes'),
        indicador('Medições a fechar', ind.aFechar, ind.aAprovar ? `${ind.aAprovar} fechada(s) aguardando aprovação` : 'períodos já encerrados',
          ind.aFechar ? 'ind-alerta' : '', '/cacambas/medicoes', 'a-fechar'),
        indicador('Sem comprovante', ind.semComprovante, 'retiradas e viagens', ind.semComprovante ? 'ind-alerta' : '', '/cacambas/lista/sem-comprovante', 'sem-comprovante')),
      h('p', { class: 'ajuda' }, 'Os valores são calculados no aparelho com a tabela de preços da última sincronização e conferem com os do servidor.')));
  };
  await desenhar();
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

export const permissaoModulo = () => pode('cac.consultar');
