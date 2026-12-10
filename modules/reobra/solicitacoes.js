/**
 * Reobra — solicitações: listas por etapa (enviadas, para aprovar, para transferir na BUILD,
 * para receber e histórico) e a tela da solicitação com as ações de cada etapa.
 */
import { h, trocar, icone, toast, modal, campo, vazio, selo, dataHora, normalizar, paginar, barraPaginas } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { db } from '../../core/db.js';
import { baixarBase64 } from '../ferramentaria/comum.js';
import {
  dadosReobra, cabecalhoReobra, seloStatus, situacaoPrazo, pendente, fmtQtd, moeda, temValor, lerQtd, mensagemFila, ficha, linhaTempo,
  parametro, ABERTAS
} from './comum.js';

const ABAS = [
  ['enviadas', 'Enviadas', 'liberar'], ['aprovar', 'Para aprovar', 'ok'], ['transferir', 'Para transferir', 'caminhao'],
  ['receber', 'Para receber', 'devolver'], ['historico', 'Histórico', 'auditoria']
];

const numeroDe = (s) => s.numero || 'Pedido no aparelho';

export async function telaSolicitacoes(raiz, { obra, params }) {
  let aba = ABAS.find((a) => a[0] === params[0])?.[0] || null;
  let pagina = 1;
  const nav = h('nav', { class: 'abas' });
  const area = h('div');
  const busca = h('input', { type: 'search', placeholder: 'Número, obra, material ou ID da BUILD', 'aria-label': 'Buscar' });
  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    const listas = {
      enviadas: d.enviadas, aprovar: d.paraAprovar, transferir: d.paraTransferir, receber: d.paraReceber,
      historico: d.minhasSols.filter((s) => !ABERTAS.includes(s.status))
    };
    const abas = ABAS.filter(([id]) => !(d.regional && id === 'enviadas'));
    if (!aba) aba = (['aprovar', 'transferir', 'receber'].find((k) => listas[k].length && (k === 'aprovar' ? listas[k].some((s) => d.podeDecidir(s)) : d.pode(k === 'transferir' ? 'reobra.transferir' : 'reobra.receber')))) || (d.regional ? 'aprovar' : 'enviadas');
    trocar(nav, abas.map(([id, n, ic]) => h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), 'data-teste': 'aba-' + id, onclick: () => { aba = id; pagina = 1; desenhar(); } },
      icone(ic), h('span', {}, n), id !== 'historico' && listas[id].length ? h('b', { class: 'contagem' }, String(listas[id].length)) : null)));
    const t = normalizar(busca.value);
    const texto = (s) => normalizar([s.numero, d.codObra(s.obra_id), d.codObra(s.obra_origem_id), s.build_id, s.solicitante_nome,
      ...d.itensDe(s.id).map((i) => i.codigo_insumo + ' ' + i.descricao)].join(' '));
    const f = listas[aba].filter((s) => !t || texto(s).includes(t));
    const pg = paginar(f, pagina, 30);
    const dica = {
      enviadas: 'Pedidos feitos por esta obra que ainda não terminaram.',
      aprovar: 'Pedidos desta obra aguardando a decisão do engenheiro e pedidos de outras obras pelo estoque parado desta obra ainda não avaliado (a obra de origem aprova em até 2 dias úteis). O saldo já está reservado.',
      transferir: 'Pedidos aprovados de outras obras: faça a transferência na BUILD e informe o ID do formulário.',
      receber: 'Materiais transferidos na BUILD para esta obra: confira e registre o que chegou.',
      historico: 'Pedidos encerrados (recebidos, reprovados ou cancelados) dos últimos 60 dias no aparelho.'
    }[aba];
    trocar(area, h('p', { class: 'ajuda' }, dica),
      pg.itens.length ? h('ul', { class: 'lista-cards' }, pg.itens.map((s) => cartao(d, s))) : vazio('Nada por aqui.', 'ok'),
      barraPaginas(pg, (p) => { pagina = p; desenhar(); }));
  };
  busca.addEventListener('input', () => { pagina = 1; desenhar(); });
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoReobra('Solicitações', obra), nav,
    h('div', { class: 'barra' }, h('label', { class: 'busca' }, icone('busca'), busca)), area));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

function cartao(d, s) {
  const itens = d.itensDe(s.id);
  return h('li', {}, h('a', { class: 'item item-link', href: '#/reobra/solicitacao/' + s.id, 'data-teste': 'item-solicitacao-reobra' },
    h('div', { class: 'item-principal' },
      h('strong', {}, numeroDe(s), ' · ', d.codObra(s.obra_origem_id), ' → ', d.codObra(s.obra_id)),
      h('span', {}, itens.slice(0, 3).map((i) => `${i.descricao} (${fmtQtd(i.qtd_solicitada, i.unidade)})`).join(', ') + (itens.length > 3 ? ` e mais ${itens.length - 3}` : '')),
      h('small', {}, [dataHora(s.criado_local_em || s.criado_em), s.solicitante_nome, temValor(s.valor_total) ? moeda(s.valor_total) : '',
        s.status === 'APROVADA' && s.prazo_build ? 'BUILD até ' + dataHora(s.prazo_build) : '', s.status === 'AGUARDANDO_ORIGEM' && s.prazo_origem ? 'aprovação da origem até ' + dataHora(s.prazo_origem) : '', s.build_id ? 'ID BUILD ' + s.build_id : ''].filter(Boolean).join(' · '))),
    h('div', { class: 'item-selos' }, seloStatus(s.status), situacaoPrazo(s), s.divergencia ? selo('Com divergência', 'alerta') : null, pendente(s))));
}

/* ============================== tela da solicitação ============================== */
export async function telaSolicitacao(raiz, { obra, params }) {
  const id = params[0];
  const hist = h('div');
  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    const s = d.sol(id);
    if (!s) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoReobra('Solicitação', obra, null, '#/reobra/solicitacoes', 'Solicitações'),
      vazio('Solicitação não encontrada no aparelho.', 'busca')));
    const itens = d.itensDe(s.id);
    const ehDestino = obra.id === s.obra_id, ehOrigem = obra.id === s.obra_origem_id;
    const acoes = [];
    if (s.status === 'AGUARDANDO_APROVACAO' && ehDestino && d.pode('reobra.aprovar', s.obra_id)) {
      acoes.push(h('button', { class: 'btn btn-sec', 'data-teste': 'reprovar', onclick: () => decidir(obra, s, false, desenhar) }, 'Reprovar'),
        h('button', { class: 'btn btn-pri', 'data-teste': 'aprovar', onclick: () => decidir(obra, s, true, desenhar) }, icone('ok'), 'Aprovar'));
    }
    if (s.status === 'AGUARDANDO_ORIGEM' && ehOrigem && d.pode('reobra.estoque.avaliar', s.obra_origem_id)) {
      acoes.push(h('button', { class: 'btn btn-sec', 'data-teste': 'recusar-origem', onclick: () => decidirOrigem(obra, s, false, desenhar) }, 'Recusar'),
        h('button', { class: 'btn btn-pri', 'data-teste': 'aprovar-origem', onclick: () => decidirOrigem(obra, s, true, desenhar) }, icone('ok'), 'Aprovar'));
    }
    if (s.status === 'APROVADA' && ehOrigem && d.pode('reobra.transferir', s.obra_origem_id)) {
      acoes.push(h('button', { class: 'btn btn-pri', 'data-teste': 'informar-build', onclick: () => informarBuild(obra, s, d, desenhar) }, icone('caminhao'), 'Informar ID da BUILD'));
    }
    if (s.status === 'TRANSFERIDA' && ehDestino && d.pode('reobra.receber', s.obra_id)) {
      acoes.push(h('button', { class: 'btn btn-pri', 'data-teste': 'receber-reobra', onclick: () => receber(obra, s, itens, desenhar) }, icone('devolver'), 'Registrar recebimento'));
    }
    const meu = s.solicitante_id === auth.usuario?.id;
    const podeCancelar = ['AGUARDANDO_APROVACAO', 'AGUARDANDO_ORIGEM', 'APROVADA'].includes(s.status) && (
      (meu && ehDestino && d.pode('reobra.solicitar', s.obra_id)) ||
      (ehDestino && (d.pode('reobra.aprovar', s.obra_id) || d.pode('reobra.gerir', s.obra_id))) ||
      (ehOrigem && d.pode('reobra.gerir', s.obra_origem_id)));
    if (podeCancelar) acoes.push(h('button', { class: 'btn btn-link', 'data-teste': 'cancelar-reobra', onclick: () => cancelar(obra, s, desenhar) }, 'Cancelar solicitação'));
    const origem = d.obra(s.obra_origem_id), destino = d.obra(s.obra_id);
    const nomeObra = (o, oid) => (o ? o.codigo + (o.nome ? ' – ' + o.nome : '') : d.codObra(oid));
    const recebida = s.status === 'RECEBIDA';
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoReobra('Solicitação ' + numeroDe(s), obra, h('div', { class: 'item-selos' }, seloStatus(s.status), situacaoPrazo(s), s.divergencia ? selo('Com divergência', 'alerta') : null, pendente(s)),
        '#/reobra/solicitacoes', 'Solicitações'),
      acoes.length ? h('div', { class: 'barra-botoes barra-acoes' }, acoes) : null,
      s.status === 'APROVADA' && ehOrigem ? h('p', { class: 'aviso' }, icone('relogio'), 'Transferir na BUILD até ' + dataHora(s.prazo_build) + '.') : null,
      s.status === 'AGUARDANDO_ORIGEM' ? h('p', { class: 'aviso' }, icone('relogio'), (ehOrigem ? 'Material do estoque parado desta obra ainda não avaliado: aprove ou recuse até ' : 'Aguardando a aprovação do engenheiro da obra de origem até ') +
        dataHora(s.prazo_origem) + '.') : null,
      ficha([
        ['Obra de origem', nomeObra(origem, s.obra_origem_id)], ['Obra solicitante (destino)', nomeObra(destino, s.obra_id)],
        ['Pedido', [dataHora(s.criado_local_em || s.criado_em), s.solicitante_nome].filter(Boolean).join(' · ')],
        ['Observação', s.observacao],
        ['Aprovação', s.aprovado_em && s.status !== 'REPROVADA' ? `${s.aprovador_nome || ''} em ${dataHora(s.aprovado_em)}` + (s.auto_aprovada ? ' (automática: pedido do engenheiro)' : '') : ''],
        ['Aprovação da obra de origem', s.origem_aprovado_em && s.status !== 'REPROVADA' ? `${s.origem_aprovador_nome || ''} em ${dataHora(s.origem_aprovado_em)}` : (s.precisa_origem && s.prazo_origem ? 'Prazo até ' + dataHora(s.prazo_origem) : '')],
        ['Reprovação', s.status === 'REPROVADA' ? `${s.origem_aprovado_em ? s.origem_aprovador_nome || '' : s.aprovador_nome || ''} em ${dataHora(s.origem_aprovado_em || s.aprovado_em)} · ${s.motivo_reprovacao}` : ''],
        ['Prazo da BUILD', s.prazo_build ? dataHora(s.prazo_build) : ''],
        ['ID da BUILD', s.build_id],
        ['Transferência', s.transferido_em ? `${s.transferido_por_nome || ''} em ${dataHora(s.transferido_em)}` : ''],
        ['Recebimento', s.recebido_em ? `${s.recebido_por_nome || ''} em ${dataHora(s.recebido_em)}` : ''],
        ['Observação do recebimento', s.obs_recebimento],
        ['Cancelamento', s.status === 'CANCELADA' ? `${s.cancelado_por_nome || ''} em ${dataHora(s.cancelado_em)} · ${s.motivo_cancelamento}` : ''],
        ['Valor médio', temValor(s.valor_total) ? moeda(s.valor_total) : 'Sem valor médio'],
        ['Valor recebido', recebida ? moeda(s.valor_recebido) : '']
      ]),
      h('h2', { class: 'subtitulo' }, `Materiais (${itens.length})`),
      h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': 'itens-solicitacao' },
        h('tr', {}, ['Código', 'Descrição', 'Pedido', recebida ? 'Recebido' : null, 'Valor médio', 'Total'].filter(Boolean).map((c) => h('th', {}, c))),
        itens.map((i) => h('tr', { class: i.divergencia ? 'dif' : null },
          h('td', {}, i.codigo_insumo), h('td', {}, i.descricao, i.divergencia ? h('small', { class: 'texto-alerta' }, ' · ' + i.divergencia) : null),
          h('td', {}, fmtQtd(i.qtd_solicitada, i.unidade)), recebida ? h('td', {}, fmtQtd(i.qtd_recebida, i.unidade)) : null,
          h('td', {}, temValor(i.valor_medio) ? moeda(i.valor_medio) : '—'),
          h('td', {}, temValor(i.valor_medio) ? moeda(Number(i.valor_medio) * Number(recebida ? i.qtd_recebida : i.qtd_solicitada)) : '—'))))),
      h('div', { class: 'barra-botoes' }, s.numero ? h('button', { class: 'btn btn-sec', 'data-teste': 'baixar-formulario', onclick: async (ev) => {
        if (!navigator.onLine) return toast('O formulário em PDF precisa de internet.', 'erro');
        ev.target.disabled = true;
        try { const r = await chamar('reobra.formulario', { id: s.id }); baixarBase64(r.pdf_base64, r.nome, 'application/pdf'); } catch (e) { toast(e.message, 'erro'); }
        ev.target.disabled = false;
      } }, icone('download'), 'Formulário em PDF') : null),
      h('h2', { class: 'subtitulo' }, 'Histórico'), hist));
  };
  await desenhar();
  const carregarHist = () => {
    if (!navigator.onLine) return trocar(hist, h('p', { class: 'aviso' }, icone('nuvemOff'), 'O histórico completo precisa de internet.'));
    chamar('reobra.dossie', { tipo: 'SOLICITACAO', id }).then((r) => trocar(hist, linhaTempo(r.movimentacoes)))
      .catch((e) => trocar(hist, h('p', { class: 'ajuda' }, e.codigo === 'NAO_ENCONTRADO' ? 'O histórico aparece depois que o pedido sincronizar.' : 'Histórico indisponível: ' + e.message)));
  };
  carregarHist();
  // quando a solicitação muda (ação confirmada pelo servidor), o histórico é recarregado
  let versao = (await db.get('SOLICITACOES_REOBRA', id))?.versao;
  return sync.ouvir(async () => {
    if (sync.emAndamento || !raiz.isConnected) return;
    await desenhar();
    const v = (await db.get('SOLICITACOES_REOBRA', id))?.versao;
    if (v !== versao) { versao = v; carregarHist(); }
  });
}

/* ============================== ações ============================== */
const nome = () => auth.usuario?.nome || '';

async function decidir(obra, s, aprovar, voltar) {
  const t = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'decisao-motivo', placeholder: aprovar ? 'Opcional' : 'Ex.: material já comprado' });
  const v = await modal(aprovar ? 'Aprovar ' + numeroDe(s) : 'Reprovar ' + numeroDe(s), h('div', { class: 'form' },
    h('p', {}, aprovar ? 'A obra de origem será avisada para transferir na BUILD dentro do prazo de horas úteis.' : 'O saldo reservado volta para a obra de origem.'),
    campo(aprovar ? 'Observação' : 'Motivo da reprovação *', t)),
  [{ texto: 'Cancelar', valor: null }, { texto: aprovar ? 'Aprovar' : 'Reprovar', classe: aprovar ? 'btn-pri' : 'btn-perigo', fn: (f) => (!aprovar && !t.value.trim() ? toast('Informe o motivo.', 'erro') : f({ m: t.value.trim() })) }]);
  if (!v) return;
  await sync.enfileirar('reobra.decidir', { id: s.id, aprovar, motivo: v.m, _nome: nome() }, { obra_id: obra.id, versao_base: s.versao ?? null,
    descricao: (aprovar ? 'Aprovação ' : 'Reprovação ') + numeroDe(s) });
  toast(mensagemFila(), 'ok'); voltar();
}

async function decidirOrigem(obra, s, aprovar, voltar) {
  const t = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'decisao-motivo', placeholder: aprovar ? 'Opcional' : 'Ex.: a obra vai utilizar o material' });
  const v = await modal(aprovar ? 'Aprovar ' + numeroDe(s) : 'Recusar ' + numeroDe(s), h('div', { class: 'form' },
    h('p', {}, aprovar ? 'Depois de aprovar, faça a transferência na BUILD dentro do prazo de horas úteis.' : 'O saldo reservado volta para o estoque parado desta obra.'),
    campo(aprovar ? 'Observação' : 'Motivo da recusa *', t)),
  [{ texto: 'Cancelar', valor: null }, { texto: aprovar ? 'Aprovar' : 'Recusar', classe: aprovar ? 'btn-pri' : 'btn-perigo', fn: (f) => (!aprovar && !t.value.trim() ? toast('Informe o motivo.', 'erro') : f({ m: t.value.trim() })) }]);
  if (!v) return;
  await sync.enfileirar('reobra.decidirOrigem', { id: s.id, aprovar, motivo: v.m, _nome: nome() }, { obra_id: obra.id, versao_base: s.versao ?? null,
    descricao: (aprovar ? 'Aprovação (origem) ' : 'Recusa (origem) ') + numeroDe(s) });
  toast(mensagemFila(), 'ok'); voltar();
}

async function informarBuild(obra, s, d, voltar) {
  const link = await parametro('REOBRA_LINK_BUILD', '');
  const usados = new Set(d.solicitacoes.filter((x) => x.id !== s.id && x.build_id).map((x) => String(x.build_id).toUpperCase()));
  const inp = h('input', { maxlength: 40, autocapitalize: 'characters', 'data-teste': 'build-id', placeholder: 'ID do formulário da BUILD' });
  const v = await modal('Transferência na BUILD', h('div', { class: 'form' },
    h('p', {}, `Preencha o formulário de transferência na BUILD com os materiais de ${numeroDe(s)} e informe aqui o ID gerado. O saldo sai desta obra.`),
    link ? h('a', { class: 'btn btn-sec', href: link, target: '_blank', rel: 'noopener', 'data-teste': 'link-build' }, 'Abrir formulário da BUILD') : null,
    campo('ID do formulário da BUILD *', inp)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Confirmar transferência', classe: 'btn-pri', fn: (f) => {
    const b = inp.value.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!b) return toast('Informe o ID da BUILD.', 'erro');
    if (!/^[A-Z0-9][A-Z0-9 .\-/#_]{0,39}$/.test(b)) return toast('Use letras, números, ponto, hífen ou barra.', 'erro');
    if (usados.has(b)) return toast('Este ID da BUILD já foi usado em outra solicitação.', 'erro');
    f(b);
  } }]);
  if (!v) return;
  await sync.enfileirar('reobra.build.informar', { id: s.id, build_id: v, _nome: nome() }, { obra_id: obra.id, versao_base: s.versao ?? null,
    descricao: 'BUILD ' + v + ' · ' + numeroDe(s) });
  toast(mensagemFila(), 'ok'); voltar();
}

async function receber(obra, s, itens, voltar) {
  const campos = itens.map((i) => ({ i, inp: h('input', { inputmode: 'decimal', value: String(i.qtd_solicitada).replace('.', ','), class: 'input-qtd', 'data-teste': 'recebido-qtd',
    'aria-label': 'Recebido de ' + i.descricao }) }));
  const obs = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'recebido-obs', placeholder: 'Obrigatória se chegou menos do que o transferido' });
  const v = await modal('Recebimento de ' + numeroDe(s), h('div', { class: 'form' },
    h('p', {}, 'Confira o material que chegou. Se faltar algo, corrija a quantidade e descreva na observação: os gestores das duas obras são avisados.'),
    h('ul', { class: 'lista-cards' }, campos.map(({ i, inp }) => h('li', { class: 'item' },
      h('div', { class: 'item-principal' }, h('strong', {}, i.descricao), h('small', {}, 'Transferido: ' + fmtQtd(i.qtd_solicitada, i.unidade))),
      h('label', { class: 'qtd-linha' }, inp, h('span', {}, i.unidade))))),
    campo('Observação', obs)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Confirmar recebimento', classe: 'btn-pri', fn: (f) => {
    const lst = [];
    let falta = false;
    for (const { i, inp } of campos) {
      const q = lerQtd(inp.value);
      if (Number.isNaN(q)) return toast('Quantidade inválida em ' + i.descricao + '.', 'erro');
      if (q > Number(i.qtd_solicitada)) return toast(i.descricao + ': recebido maior que o transferido.', 'erro');
      if (q < Number(i.qtd_solicitada)) falta = true;
      lst.push({ id: i.id, qtd_recebida: q });
    }
    if (falta && !obs.value.trim()) return toast('Chegou menos do que o transferido: descreva na observação.', 'erro');
    f(lst);
  } }]);
  if (!v) return;
  await sync.enfileirar('reobra.receber', { id: s.id, itens: v, observacao: obs.value.trim(), _nome: nome() }, { obra_id: obra.id, versao_base: s.versao ?? null,
    descricao: 'Recebimento ' + numeroDe(s) });
  toast(mensagemFila(), 'ok'); voltar();
}

async function cancelar(obra, s, voltar) {
  const t = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'cancelar-motivo' });
  const v = await modal('Cancelar ' + numeroDe(s), h('div', { class: 'form' },
    h('p', {}, 'O saldo reservado volta para a obra de origem.' + (s.status === 'APROVADA' ? ' A obra de origem é avisada de que não precisa mais transferir.' : '')),
    campo('Motivo *', t)),
  [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar solicitação', classe: 'btn-perigo', fn: (f) => (t.value.trim() ? f(t.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (!v) return;
  await sync.enfileirar('reobra.cancelar', { id: s.id, motivo: v, _nome: nome() }, { obra_id: obra.id, versao_base: s.versao ?? null, descricao: 'Cancelamento ' + numeroDe(s) });
  toast(mensagemFila(), 'ok'); voltar();
}
