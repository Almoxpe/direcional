/**
 * Ferramentaria — tela inicial do módulo e roteamento das subtelas (#/ferr/<tela>/...).
 */
import { h, trocar, icone, vazio } from '../../core/ui.js';
import { auth } from '../../core/auth.js';
import { sync } from '../../core/sync.js';
import { obraDoModulo, dadosObra, pode } from './comum.js';
import './local.js';
import { telaLiberar } from './liberar.js';
import { telaDevolver } from './devolver.js';
import { telaConsulta, telaEquipamento, telaFuncionario } from './consulta.js';
import { telaGestao } from './gestao.js';
import { telaCadastros } from './cadastros.js';
import { telaRelatorios } from './relatorios.js';

const SUBTELAS = {
  liberar: { tela: telaLiberar, perm: 'ferr.operar', obra: true },
  devolver: { tela: telaDevolver, perm: 'ferr.operar', obra: true },
  consulta: { tela: telaConsulta, perm: 'ferr.consultar' },
  equipamento: { tela: telaEquipamento, perm: 'ferr.consultar' },
  funcionario: { tela: telaFuncionario, perm: 'ferr.consultar' },
  gestao: { tela: telaGestao, perm: 'ferr.consultar', obra: true },
  cadastros: { tela: telaCadastros, perm: 'ferr.consultar' },
  relatorios: { tela: telaRelatorios, perm: 'ferr.relatorios' }
};

export async function telaFerramentaria(raiz, ctx) {
  if (!pode('ferr.consultar')) return ctx.navegar('/menu');
  const obra = await obraDoModulo();
  if (!obra) return ctx.navegar('/obras');
  const sub = SUBTELAS[ctx.params[0]];
  if (sub) {
    if (!pode(sub.perm)) return ctx.navegar('/ferr');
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
    const d = await dadosObra(obra.id);
    const regional = obra.id === 'REGIONAL';
    const manutAbertas = d.manutencoes.filter((m) => m.aberta);
    const pendAbertas = d.pendencias.filter((p) => !p.resolvida);
    const solPend = d.solicitacoes.filter((s) => s.status === 'PENDENTE');
    const ind = (rotulo, valor, sub, cls, destino) => h(destino ? 'button' : 'div', { class: 'indicador ' + (cls || ''), onclick: destino ? () => navegar(destino) : null,
      'data-teste': 'ind-' + rotulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, '-') },
    h('span', { class: 'ind-rotulo' }, rotulo), h('strong', {}, String(valor)), sub ? h('span', { class: 'ind-sub' }, sub) : null);
    const acao = (rotulo, ic, destino, perm, cls = '') => (perm && !pode(perm)) || (regional && ['liberar', 'devolver', 'gestao'].some((x) => destino.includes(x))) ? null
      : h('a', { class: 'card-modulo card-acao ' + cls, href: '#' + destino, 'data-teste': 'acao-' + destino.split('/').pop() }, icone(ic, 'ico ico-modulo'), h('strong', {}, rotulo));
    trocar(raiz, h('section', { class: 'conteudo' },
      h('div', { class: 'ferr-cab' }, h('a', { href: '#/menu', class: 'btn-link' }, icone('voltar'), 'Início'),
        h('h1', { class: 'titulo-tela' }, 'Ferramentaria', h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo))),
      h('div', { class: 'grade-modulos grade-acoes' },
        acao('Liberar', 'liberar', '/ferr/liberar', 'ferr.operar', 'card-destaque'),
        acao('Devolver', 'devolver', '/ferr/devolver', 'ferr.operar', 'card-destaque-2'),
        acao('Consultar', 'busca', '/ferr/consulta', 'ferr.consultar'),
        acao('Manutenção e pendências', 'ferramenta', '/ferr/gestao', 'ferr.consultar'),
        acao('Cadastros', 'lista', '/ferr/cadastros', 'ferr.consultar'),
        acao('Relatórios e termos', 'relatorio', '/ferr/relatorios', 'ferr.relatorios')),
      h('div', { class: 'indicadores indicadores-ferr' },
        ind('Em uso', d.abertos.length, d.equipamentos.filter((e) => e.ativo).length + ' equipamentos cadastrados', '', '/ferr/consulta/emuso'),
        ind('Atrasados', d.atrasados.length, d.atrasados.length ? 'Devolução vencida' : 'Nenhum atraso', d.atrasados.length ? 'ind-erro' : 'ind-ok', regional ? '/ferr/relatorios' : '/ferr/gestao/atrasados'),
        ind('Manutenção', manutAbertas.length, manutAbertas.filter((m) => m.previsao && m.previsao < new Date().toISOString()).length + ' com retorno vencido', manutAbertas.length ? 'ind-alerta' : '', regional ? null : '/ferr/gestao/manutencao'),
        ind('Pendências', pendAbertas.length, 'Extensões e itens de maleta', pendAbertas.length ? 'ind-alerta' : '', regional ? null : '/ferr/gestao/pendencias'),
        solPend.length || d.aReceber.length ? ind('Aguardando', solPend.length + d.aReceber.length, `${solPend.length} aprovação(ões) · ${d.aReceber.length} a receber`, 'ind-alerta', '/ferr/gestao/solicitacoes') : null)));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

export const permissaoModulo = () => auth.tem('ferr.consultar');
