/**
 * Locações de Contêineres — tela inicial do módulo e roteamento das subtelas (#/conteineres/<tela>/...).
 */
import { h, trocar, icone, vazio } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { obraAtiva } from '../menu/menu.js';
import { dadosCont, indicadores, pode, moeda } from './comum.js';
import './local.js';
import { telaConteineresLista, telaConteiner, formConteiner } from './conteineres.js';
import { telaContratos, telaContrato, formContrato } from './contratos.js';
import { telaRelatoriosCont } from './relatorios.js';

const SUBTELAS = {
  lista: { tela: telaConteineresLista },
  conteiner: { tela: telaConteiner },
  novo: { tela: (r, c) => formConteiner(r, c, null), obra: true },
  editar: { tela: (r, c) => formConteiner(r, c, c.params[0]), obra: true },
  contratos: { tela: telaContratos },
  contrato: { tela: telaContrato },
  'novo-contrato': { tela: (r, c) => formContrato(r, c, null), obra: true },
  'editar-contrato': { tela: (r, c) => formContrato(r, c, c.params[0]), obra: true },
  relatorios: { tela: telaRelatoriosCont }
};

export async function telaConteineres(raiz, ctx) {
  if (!pode('cont.consultar')) return ctx.navegar('/menu');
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
    const d = await dadosCont(obra.id);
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
        h('h1', { class: 'titulo-tela' }, 'Locações de Contêineres', h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo))),
      h('div', { class: 'grade-modulos grade-acoes' },
        acao('Novo contêiner', 'mais', '/conteineres/novo', !regional && d.pode('cont.cadastrar'), 'card-destaque'),
        acao('Contêineres', 'conteiner', '/conteineres/lista', true, regional || !d.pode('cont.cadastrar') ? 'card-destaque' : ''),
        acao('Contratos e faturas', 'auditoria', '/conteineres/contratos', true, '', ind.vencendo, 'contratos'),
        acao('Retiradas pedidas', 'relogio', '/conteineres/lista/pedidos', ind.pedidos > 0, '', ind.pedidos, 'pedidos'),
        acao('Receber contêiner', 'caminhao', '/conteineres/lista/receber', !regional && d.pode('cont.transferir') && ind.receber > 0, '', ind.receber, 'receber'),
        acao('Relatórios e cadastros', 'relatorio', '/conteineres/relatorios', pode('cont.relatorios') || d.pode('cont.cadastros'))),
      h('div', { class: 'indicadores indicadores-ferr' },
        indicador('Locados instalados', ind.locados, 'inclui os com retirada pedida', '', '/conteineres/lista/locados', 'locados'),
        indicador('Próprios', ind.proprios, 'não baixados', '', '/conteineres/lista/proprios', 'proprios'),
        indicador('Retiradas pedidas', ind.pedidos, ind.atrasados ? `${ind.atrasados} com mais de ${d.diasRetirada} dia(s) útil(eis)` : 'aguardando a locadora',
          ind.atrasados ? 'ind-alerta' : '', '/conteineres/lista/pedidos', 'pedidos'),
        ind.vencendo ? indicador('Contratos vencendo', ind.vencendo, 'vencidos ou em até 30 dias', 'ind-alerta', '/conteineres/contratos', 'vencendo') : null,
        indicador('Aluguel do mês', moeda(ind.custoMes), 'do dia 1 até hoje', 'ind-ok', null, 'custo-mes'),
        indicador('Custos extras do mês', moeda(ind.extrasMes), 'fretes, limpeza, avarias…', '', null, 'extras-mes'),
        indicador('Valor mensal contratado', moeda(ind.mensal), 'soma dos valores vigentes', '', null, 'mensal')),
      h('p', { class: 'ajuda' }, 'O aluguel é calculado no aparelho com os dados da última sincronização e confere com o do servidor.')));
  };
  await desenhar();
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

export const permissaoModulo = () => pode('cont.consultar');
