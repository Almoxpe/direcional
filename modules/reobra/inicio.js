/**
 * Reobra — tela inicial do módulo e roteamento das subtelas (#/reobra/<tela>/...).
 */
import { h, trocar, icone, vazio } from '../../core/ui.js';
import { db } from '../../core/db.js';
import { chamar } from '../../core/api.js';
import { sync } from '../../core/sync.js';
import { obraAtiva } from '../menu/menu.js';
import { dadosReobra, pode, moeda, carrinho, prazoVencido } from './comum.js';
import './local.js';
import { telaSobras, telaSobra } from './sobras.js';
import { telaCatalogo, telaCarrinho } from './catalogo.js';
import { telaSolicitacoes, telaSolicitacao } from './solicitacoes.js';
import { telaRelatoriosReobra } from './relatorios.js';
import { telaEstoque } from './estoque.js';

const SUBTELAS = {
  sobras: { tela: telaSobras, obra: true },
  sobra: { tela: telaSobra },
  catalogo: { tela: telaCatalogo },
  carrinho: { tela: telaCarrinho, obra: true },
  solicitacoes: { tela: telaSolicitacoes },
  solicitacao: { tela: telaSolicitacao },
  relatorios: { tela: telaRelatoriosReobra, perm: 'reobra.relatorios' },
  estoque: { tela: telaEstoque }
};

export async function telaReobra(raiz, ctx) {
  if (!pode('reobra.consultar')) return ctx.navegar('/menu');
  const obra = await obraAtiva();
  if (!obra) return ctx.navegar('/obras');
  const sub = SUBTELAS[ctx.params[0]];
  if (sub) {
    if (sub.perm && !pode(sub.perm)) return ctx.navegar('/reobra');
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
  const chaveInd = 'reobra_ind_' + obra.id;
  let ind = await db.meta(chaveInd);
  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    const regional = d.regional;
    const c = regional ? { itens: [] } : await carrinho(obra.id);
    const indicador = (rotulo, valor, sub, cls, destino, teste) => h(destino ? 'button' : 'div', { class: 'indicador ' + (cls || ''),
      onclick: destino ? () => navegar(destino) : null, 'data-teste': 'ind-' + teste },
    h('span', { class: 'ind-rotulo' }, rotulo), h('strong', {}, String(valor)), sub ? h('span', { class: 'ind-sub' }, sub) : null);
    const acao = (rotulo, ic, destino, mostrar, cls = '', cont = 0) => (!mostrar ? null
      : h('a', { class: 'card-modulo card-acao ' + cls, href: '#' + destino, 'data-teste': 'acao-' + destino.split('/').pop() },
        icone(ic, 'ico ico-modulo'), h('strong', {}, rotulo, cont ? h('b', { class: 'contagem' }, String(cont)) : null)));
    const tarefas = d.paraAprovar.filter((s) => d.podeDecidir(s)).length +
      d.paraTransferir.filter((s) => d.pode('reobra.transferir', s.obra_origem_id)).length +
      d.paraReceber.filter((s) => d.pode('reobra.receber', s.obra_id)).length;
    const ativas = d.minhasSobras.filter((s) => s.ativo && Number(s.qtd_disponivel) > 0);
    const epObra = regional ? d.estoque : d.estoque.filter((r) => r.obra_id === obra.id);
    const epPend = epObra.filter((r) => (r.avaliacao || 'PENDENTE') === 'PENDENTE');
    const epVenc = epPend.filter(prazoVencido);
    const epValor = epObra.reduce((t, r) => t + Number(r.valor_bi || 0), 0);
    // catálogo regional = sobras disponíveis + todo o estoque parado das outras obras (sem contar duas vezes)
    const epOutras = d.estoqueBi.filter((r) => r.obra_id !== obra.id);
    const ligadasCat = new Set(epOutras.map((r) => r.sobra_id).filter(Boolean));
    const catLigadas = d.catalogo.filter((s) => ligadasCat.has(s.id)).length;
    const catTotal = d.catalogo.length - catLigadas + epOutras.length;
    // aviso no app: pedidos de estoque parado ainda não avaliado aguardando a aprovação do engenheiro desta obra (origem)
    const origemPend = d.paraAprovar.filter((s) => s.status === 'AGUARDANDO_ORIGEM' && d.podeDecidir(s));
    const agoraIso = new Date().toISOString();
    const origemAtras = origemPend.filter((s) => s.prazo_origem && s.prazo_origem < agoraIso);
    const avisos = origemPend.length ? [h('button', { class: 'aviso aviso-erro aviso-ep', 'data-teste': 'aviso-ep-aprovar', onclick: () => navegar('/reobra/solicitacoes/aprovar') },
      icone('alerta'), h('span', {}, h('strong', {}, `${origemPend.length} pedido(s) do estoque parado desta obra aguardando sua aprovação. `),
        origemAtras.length ? `${origemAtras.length} com prazo vencido.` : `Prazo de ${'2'} dias úteis para aprovar ou recusar.`))] : [];
    trocar(raiz, h('section', { class: 'conteudo' },
      h('div', { class: 'ferr-cab' }, h('a', { href: '#/menu', class: 'btn-link' }, icone('voltar'), 'Início'),
        h('h1', { class: 'titulo-tela' }, 'REOBRA', h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo))),
      avisos.length ? h('div', { class: 'avisos-ep' }, avisos) : null,
      h('div', { class: 'grade-modulos grade-acoes' },
        acao('Cadastrar sobra', 'mais', '/reobra/sobras/nova', !regional && d.pode('reobra.cadastrar'), 'card-destaque'),
        acao('Catálogo regional', 'busca', '/reobra/catalogo', true, regional || !d.pode('reobra.cadastrar') ? 'card-destaque' : ''),
        acao('Estoque parado', 'relogio', '/reobra/estoque', true, '', d.pode('reobra.estoque.avaliar') ? epPend.length : 0),
        acao('Meu pedido', 'carrinho', '/reobra/carrinho', !regional && d.pode('reobra.solicitar'), '', c.itens.length),
        acao('Solicitações', 'lista', '/reobra/solicitacoes', true, '', tarefas),
        acao('Sobras da obra', 'reciclar', '/reobra/sobras', !regional),
        acao('Relatórios', 'relatorio', '/reobra/relatorios', pode('reobra.relatorios'))),
      h('div', { class: 'indicadores indicadores-ferr' },
        indicador('Catálogo regional', catTotal, (d.catalogo.length - catLigadas) + ' sobra(s) e ' + epOutras.length + ' do estoque parado', '', '/reobra/catalogo', 'catalogo'),
        d.estoqueTodos.length ? indicador('Estoque parado', epObra.length, moeda(epValor) + ' · ' + epPend.length + ' aguardando avaliação' + (epVenc.length ? ' (' + epVenc.length + ' com prazo vencido)' : ''),
          epVenc.length ? 'ind-erro' : (epPend.length ? 'ind-alerta' : ''), '/reobra/estoque', 'estoque') : null,
        regional ? null : indicador('Sobras da obra', ativas.length, d.minhasSobras.filter((s) => Number(s.qtd_reservada) > 0).length + ' com reserva', '', '/reobra/sobras', 'sobras'),
        indicador('Para aprovar', d.paraAprovar.length, origemPend.length ? origemPend.length + ' do estoque parado (origem)' : 'pedidos aguardando o engenheiro', d.paraAprovar.length ? 'ind-alerta' : '', '/reobra/solicitacoes/aprovar', 'aprovar'),
        indicador('Para transferir', d.paraTransferir.length, d.atrasadasBuild.length ? d.atrasadasBuild.length + ' com prazo da BUILD vencido' : 'na BUILD',
          d.atrasadasBuild.length ? 'ind-erro' : (d.paraTransferir.length ? 'ind-alerta' : ''), '/reobra/solicitacoes/transferir', 'transferir'),
        indicador('Para receber', d.paraReceber.length, 'materiais a caminho', d.paraReceber.length ? 'ind-alerta' : '', '/reobra/solicitacoes/receber', 'receber'),
        ind ? indicador('Economia ' + ind.ano, moeda(regional ? ind.economia_regional : ind.economia_recebida),
          regional ? ind.transferencias_regional + ' transferência(s) recebida(s)' : `recebida · cedida ${moeda(ind.economia_cedida)}`, 'ind-ok', null, 'economia') : null)));
  };
  await desenhar();
  // pedidos e transferências chegam de outras obras: ao abrir o módulo, busca as novidades
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  if (navigator.onLine) {
    chamar('reobra.indicadores', { obra_id: obra.id === 'REGIONAL' ? '' : obra.id })
      .then(async (r) => { ind = r; await db.meta(chaveInd, r); if (raiz.isConnected) desenhar(); }).catch(() => {});
  }
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

export const permissaoModulo = () => pode('reobra.consultar');
