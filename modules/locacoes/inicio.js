/**
 * Locações de Máquinas — tela inicial do módulo e roteamento das subtelas (#/locacoes/<tela>/...).
 */
import { h, trocar, icone, vazio } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { obraAtiva } from '../menu/menu.js';
import { dadosLoc, indicadores, pode, moeda } from './comum.js';
import './local.js';
import { telaMaquinas, telaMaquina, formMaquina } from './maquinas.js';
import { telaRelatoriosLoc } from './relatorios.js';

const SUBTELAS = {
  maquinas: { tela: telaMaquinas },
  maquina: { tela: telaMaquina },
  nova: { tela: (r, c) => formMaquina(r, c, null), obra: true },
  editar: { tela: (r, c) => formMaquina(r, c, c.params[0]), obra: true },
  relatorios: { tela: telaRelatoriosLoc }
};

export async function telaLocacoes(raiz, ctx) {
  if (!pode('loc.consultar')) return ctx.navegar('/menu');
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
    const d = await dadosLoc(obra.id);
    const ind = indicadores(d);
    const regional = d.regional;
    const indicador = (rotulo, valor, sub, cls, destino, teste) => h(destino ? 'button' : 'div', { class: 'indicador ' + (cls || ''),
      onclick: destino ? () => navegar(destino) : null, 'data-teste': 'ind-' + teste },
    h('span', { class: 'ind-rotulo' }, rotulo), h('strong', {}, String(valor)), sub ? h('span', { class: 'ind-sub' }, sub) : null);
    const acao = (rotulo, ic, destino, mostrar, cls = '', cont = 0, teste = '') => (!mostrar ? null
      : h('a', { class: 'card-modulo card-acao ' + cls, href: '#' + destino, 'data-teste': 'acao-' + (teste || destino.split('/').pop()) },
        icone(ic, 'ico ico-modulo'), h('strong', {}, rotulo, cont ? h('b', { class: 'contagem' }, String(cont)) : null)));
    trocar(raiz, h('section', { class: 'conteudo' },
      h('div', { class: 'ferr-cab' }, h('a', { href: '#/menu', class: 'btn-link' }, icone('voltar'), 'Início'),
        h('h1', { class: 'titulo-tela' }, 'Locações de Máquinas', h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo))),
      h('div', { class: 'grade-modulos grade-acoes' },
        acao('Nova máquina', 'mais', '/locacoes/nova', !regional && d.pode('loc.cadastrar'), 'card-destaque'),
        acao('Máquinas', 'maquina', '/locacoes/maquinas', true, regional || !d.pode('loc.cadastrar') ? 'card-destaque' : ''),
        acao('Paradas', 'relogio', '/locacoes/maquinas/paradas', true, '', ind.paradas, 'paradas'),
        acao('Receber máquina', 'caminhao', '/locacoes/maquinas/receber', !regional && d.pode('loc.transferir') && ind.receber > 0, '', ind.receber, 'receber'),
        acao('Relatórios e cadastros', 'relatorio', '/locacoes/relatorios', pode('loc.relatorios') || d.pode('loc.cadastros'))),
      h('div', { class: 'indicadores indicadores-ferr' },
        indicador('Locadas ativas', ind.locadas, 'em operação ou paradas', '', '/locacoes/maquinas/locadas', 'locadas'),
        indicador('Próprias', ind.proprias, 'não baixadas', '', '/locacoes/maquinas/proprias', 'proprias'),
        indicador('Paradas', ind.paradas, 'máquinas paradas agora', ind.paradas ? 'ind-alerta' : '', '/locacoes/maquinas/paradas', 'paradas'),
        ind.previsaoVencida ? indicador('Previsão vencida', ind.previsaoVencida, 'passaram da data prevista', 'ind-alerta', '/locacoes/maquinas/locadas', 'previsao') : null,
        indicador('Custo do mês', moeda(ind.custoMes), 'locações do dia 1 até hoje', 'ind-ok', null, 'custo-mes'),
        indicador('Custo acumulado', moeda(ind.custoAcumulado), 'das locadas ativas, desde o início', '', null, 'custo-acumulado')),
      h('p', { class: 'ajuda' }, 'O custo é calculado no aparelho com os dados da última sincronização e confere com o do servidor.')));
  };
  await desenhar();
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

export const permissaoModulo = () => pode('loc.consultar');
