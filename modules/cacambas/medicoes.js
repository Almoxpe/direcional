/**
 * Caçambas — medições por fornecedor e período: lista (com os períodos a fechar), criação,
 * ficha com os lançamentos, fechamento (PDF para o fornecedor), aprovação, reabertura,
 * valor cobrado e cancelamento. Fechar, aprovar e reabrir precisam de internet.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, selo } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import { db } from '../../core/db.js';
import { baixarBase64 } from '../ferramentaria/comum.js';
import {
  dadosCac, cabecalhoCac, rotulo, seloMedicao, hoje, fmtDia, volTxt, ficha, moeda, lerValor, mensagemFila, pendente, nomeUsuario,
  medicoesAFechar, selosPendencia, abrirArquivo, areaAnexos, listaArquivos, LocCalculo, CacCalculo, EVENTOS, PERIODICIDADES
} from './comum.js';

const FILTROS = [['abertas', 'Abertas'], ['fechadas', 'Fechadas'], ['aprovadas', 'Aprovadas'], ['canceladas', 'Canceladas'], ['todas', 'Todas']];
const SIT_FILTRO = { abertas: 'ABERTA', fechadas: 'FECHADA', aprovadas: 'APROVADA', canceladas: 'CANCELADA' };
const NOMES_PER = { SEMANAL: 'Semanal', QUINZENAL: 'Quinzenal', MENSAL: 'Mensal' };
const periodoTxt = (m) => `${fmtDia(m.de)} a ${fmtDia(m.ate)}`;

/** Totais da medição: congelados quando fechada ou aprovada; calculados agora quando aberta. */
function totaisMedicao(m, d) {
  const itens = d.itensMedicao(m);
  const t = CacCalculo.totais(itens);
  if (m.situacao === 'FECHADA' || m.situacao === 'APROVADA') {
    return { itens, t, valor: Number(m.total_valor || 0), retiradas: Number(m.total_retiradas || 0), viagens: Number(m.total_viagens || 0),
      volume: Number(m.total_volume || 0) };
  }
  return { itens, t, valor: t.valor, retiradas: t.retiradas, viagens: t.viagens, volume: t.volume };
}

const diferenca = (m, valor) => (m.valor_cobrado !== '' && m.valor_cobrado !== null && m.valor_cobrado !== undefined
  ? LocCalculo.arred(Number(m.valor_cobrado) - valor) : null);

/* ============================== lista ============================== */
export async function telaMedicoes(raiz, { obra, params }) {
  let filtro = FILTROS.some((f) => f[0] === params[0]) ? params[0] : 'todas';
  const chips = h('div', { class: 'chips' });
  const corpo = h('div');
  const desenhar = async () => {
    const d = await dadosCac(obra.id);
    const cria = !d.regional && d.pode('cac.medicoes');
    const sugestoes = medicoesAFechar(d);
    trocar(chips, FILTROS.map(([id, n]) => h('button', { class: 'chip' + (filtro === id ? ' chip-ativo' : ''), 'data-teste': 'filtro-med-' + id,
      onclick: () => { filtro = id; desenhar(); } }, n)));
    const lista = d.medicoesObra.filter((m) => filtro === 'todas' || m.situacao === SIT_FILTRO[filtro])
      .sort((a, b) => (a.ate < b.ate ? 1 : a.ate > b.ate ? -1 : String(a.numero) < String(b.numero) ? 1 : -1));
    trocar(corpo,
      sugestoes.length ? h('div', { class: 'bloco-alerta', 'data-teste': 'a-fechar' },
        h('h2', { class: 'subtitulo' }, icone('alerta'), ' A fechar'),
        h('ul', { class: 'lista-simples' }, sugestoes.map((s) => h('li', { class: 'doc-item' },
          h('span', {}, [d.regional ? d.codObra(s.medicao ? s.medicao.obra_id : s.obra_id) : '', d.fornecedor(s.fornecedor_id)?.nome || '—',
            `${fmtDia(s.de)} a ${fmtDia(s.ate)}`, s.medicao ? 'medição ' + s.medicao.numero + ' aberta com período encerrado' : `${s.n} lançamento(s) sem medição`].filter(Boolean).join(' · ')),
          s.medicao ? h('a', { class: 'btn btn-link', href: '#/cacambas/medicao/' + s.medicao.id }, 'Abrir')
            : (cria ? h('a', { class: 'btn btn-link', 'data-teste': 'criar-sugerida', href: `#/cacambas/nova-medicao/${s.fornecedor_id}/${s.de}/${s.ate}` }, icone('mais'), 'Criar') : null))))) : null,
      lista.length ? h('ul', { class: 'lista-cards' }, lista.map((m) => {
        const x = totaisMedicao(m, d);
        const dif = diferenca(m, x.valor);
        return h('li', {}, h('a', { class: 'item item-link', href: '#/cacambas/medicao/' + m.id, 'data-teste': 'item-medicao' },
          h('div', { class: 'item-principal' }, h('strong', {}, (m.numero || 'Nova medição') + ' · ' + d.nomeForn(m)),
            h('span', {}, [d.regional ? d.codObra(m.obra_id) : '', periodoTxt(m), NOMES_PER[m.periodicidade] || ''].filter(Boolean).join(' · ')),
            h('small', {}, [`${x.itens.length} lançamento(s)`, x.retiradas ? x.retiradas + ' retirada(s)' : '', x.viagens ? x.viagens + ' viagem(ns)' : '',
              (m.situacao === 'ABERTA' ? 'parcial ' : '') + moeda(x.valor), dif !== null ? 'cobrado ' + moeda(m.valor_cobrado) : ''].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, seloMedicao(m.situacao), dif !== null && Math.abs(dif) > 0.004 ? selo('Diferença ' + moeda(dif), 'alerta') : null,
            m.situacao === 'ABERTA' && x.t.bloqueios ? selo(`${x.t.bloqueios} pendência(s)`, 'alerta') : null, pendente(m))));
      })) : vazio('Nenhuma medição ' + (filtro === 'todas' ? 'cadastrada.' : 'nesta situação.'), 'auditoria'));
  };
  const d0 = await dadosCac(obra.id);
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoCac('Medições', obra, !d0.regional && d0.pode('cac.medicoes')
      ? h('a', { class: 'btn btn-pri', href: '#/cacambas/nova-medicao', 'data-teste': 'nova-medicao' }, icone('mais'), 'Nova medição') : null),
    h('p', { class: 'ajuda' }, 'Uma medição por fornecedor e período (semanal, quinzenal ou mensal, conforme o cadastro do fornecedor). Ao fechar, os lançamentos ficam presos a ela e o PDF é gerado para o fornecedor.'),
    chips, corpo));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== nova medição ============================== */
export async function formMedicao(raiz, { obra, navegar, params }) {
  const d = await dadosCac(obra.id);
  if (!d.pode('cac.medicoes')) return navegar('/cacambas/medicoes');
  const usados = new Set(d.retiradasObra.map((r) => r.fornecedor_id));
  const fornList = d.fornecedores.filter((f) => (f.ativo !== false || usados.has(f.id))).sort((a, b) => (usados.has(b.id) - usados.has(a.id)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const forn = h('select', { 'data-teste': 'med-fornecedor' }, h('option', { value: '' }, 'Escolha o fornecedor'),
    fornList.map((f) => h('option', { value: f.id, selected: f.id === params[0] }, f.nome + (usados.has(f.id) ? '' : ' (sem lançamentos nesta obra)'))));
  const de = h('input', { type: 'date', 'data-teste': 'med-de' });
  const ate = h('input', { type: 'date', 'data-teste': 'med-ate' });
  const obs = h('textarea', { rows: 2, maxlength: 500 });
  const info = h('div');
  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  const ativas = (f) => d.medicoesObra.filter((m) => m.obra_id === obra.id && m.fornecedor_id === f && m.situacao !== 'CANCELADA');
  const sugerir = () => {
    const f = forn.value;
    if (!f) return;
    const per = d.periodicidade(f);
    const ult = ativas(f).sort((a, b) => (a.ate < b.ate ? 1 : -1))[0];
    let p;
    if (ult) p = CacCalculo.proximoPeriodo(per, ult.ate);
    else {
      const livres = d.retiradasObra.filter((r) => r.obra_id === obra.id && r.fornecedor_id === f && !r.medicao_id && r.dia).map((r) => r.dia).sort();
      p = CacCalculo.periodo(per, livres[0] || hoje());
    }
    de.value = p.de; ate.value = p.ate;
  };
  const mostrar = () => {
    const f = forn.value;
    if (!f || !de.value || !ate.value) return trocar(info);
    const per = d.periodicidade(f);
    const cfg = d.configDe(f);
    const prev = { situacao: 'ABERTA', obra_id: obra.id, fornecedor_id: f, de: de.value, ate: ate.value };
    const itens = d.itensMedicao(prev);
    const t = CacCalculo.totais(itens);
    const fora = itens.filter((r) => CacCalculo.foraDoPeriodo(prev, r)).length;
    trocar(info, h('p', { class: 'ajuda' }, `Periodicidade do fornecedor: ${PERIODICIDADES[per]}${cfg ? '' : ' (padrão; ajuste em Relatórios e cadastros › Fornecedores)'}.`),
      h('p', { class: 'total-pedido', 'data-teste': 'med-previa' }, `${itens.length} lançamento(s) até ${fmtDia(ate.value)} · ${moeda(t.valor)}`,
        fora ? ` · ${fora} de antes do início (entram como fora do período)` : '', t.bloqueios ? ` · ${t.bloqueios} com pendência` : ''));
  };
  forn.addEventListener('change', () => { sugerir(); mostrar(); });
  [de, ate].forEach((x) => x.addEventListener('change', mostrar));
  if (params[1] && params[2]) { de.value = params[1]; ate.value = params[2]; } else sugerir();
  mostrar();
  const form = h('form', { class: 'form form-largo', 'data-teste': 'form-medicao', onsubmit: async (e) => {
    e.preventDefault();
    trocar(msg);
    if (!forn.value) return trocar(msg, 'Escolha o fornecedor.');
    if (!de.value || !ate.value) return trocar(msg, 'Informe o período.');
    if (ate.value < de.value) return trocar(msg, 'O fim do período deve ser depois do início.');
    if (LocCalculo.dn(ate.value) - LocCalculo.dn(de.value) > 62) return trocar(msg, 'O período da medição pode ter no máximo 2 meses.');
    const sobre = ativas(forn.value).find((m) => !(m.ate < de.value || m.de > ate.value));
    if (sobre) return trocar(msg, `O período cruza com a medição ${sobre.numero} (${periodoTxt(sobre)}).`);
    const seq = d.medicoesObra.filter((m) => m.obra_id === obra.id && m.fornecedor_id === forn.value).length + 1;
    const id = crypto.randomUUID();
    const payload = { id, fornecedor_id: forn.value, de: de.value, ate: ate.value, observacao: obs.value.trim(),
      _numero: `${obra.codigo}-${de.value.slice(0, 4)}-${String(seq).padStart(3, '0')}`, _periodicidade: d.periodicidade(forn.value), _nome: nomeUsuario() };
    await sync.enfileirar('cac.medicao.criar', payload, { obra_id: obra.id, descricao: `Medição ${d.fornecedor(forn.value)?.nome}: ${fmtDia(de.value)} a ${fmtDia(ate.value)}` });
    toast(mensagemFila(), 'ok');
    navegar('/cacambas/medicao/' + id);
  } },
  h('p', { class: 'ajuda' }, 'O período é sugerido pela periodicidade do fornecedor, a partir da última medição. Lançamentos antigos ainda sem medição entram nesta (marcados como fora do período).'),
  campo('Fornecedor *', forn), h('div', { class: 'form-2col' }, campo('De *', de), campo('Até *', ate)), info, campo('Observação', obs), msg,
  h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-sec', href: '#/cacambas/medicoes' }, 'Cancelar'),
    h('button', { class: 'btn btn-pri', type: 'submit', 'data-teste': 'salvar-medicao' }, 'Criar medição')));
  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoCac('Nova medição', obra, null, '#/cacambas/medicoes', 'Medições'), form));
}

/* ============================== ficha da medição ============================== */
export async function telaMedicao(raiz, { obra, params }) {
  const id = params[0];
  const desenhar = async () => {
    const d = await dadosCac(obra.id);
    const m = d.medicao(id);
    if (!m) {
      trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCac('Medição', obra, null, '#/cacambas/medicoes', 'Medições'), vazio('Medição não encontrada.', 'auditoria')));
      return;
    }
    const daObra = !d.regional && m.obra_id === obra.id;
    const naoSinc = m.versao === undefined || m.versao === null;
    const x = totaisMedicao(m, d);
    const dif = diferenca(m, x.valor);
    const tot = m.totais || {};
    const ctxA = { obra, d, m, x, redesenhar: desenhar };
    const b = (txt, teste, fn, cls, mostrar) => (mostrar ? h('button', { class: 'btn ' + cls, 'data-teste': teste, onclick: () => fn(ctxA) }, txt) : null);
    const venceu = m.ate < hoje();
    const porTipo = m.situacao === 'ABERTA' || !tot.porTipo ? x.t.porTipo : tot.porTipo;
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoCac('Medição ' + (m.numero || ''), obra, h('div', { class: 'item-selos' }, seloMedicao(m.situacao), pendente(m)), '#/cacambas/medicoes', 'Medições'),
      h('div', { class: 'indicadores' },
        h('div', { class: 'indicador ind-ok' }, h('span', { class: 'ind-rotulo' }, m.situacao === 'ABERTA' ? 'Total parcial' : 'Total medido'),
          h('strong', { 'data-teste': 'med-total' }, moeda(x.valor)), h('span', { class: 'ind-sub' }, `${x.retiradas} retirada(s) · ${x.viagens} viagem(ns) · ${volTxt(x.volume)}`)),
        h('div', { class: 'indicador' + (dif !== null && Math.abs(dif) > 0.004 ? ' ind-alerta' : '') }, h('span', { class: 'ind-rotulo' }, 'Cobrado pelo fornecedor'),
          h('strong', { 'data-teste': 'med-cobrado' }, dif !== null ? moeda(m.valor_cobrado) : '—'),
          h('span', { class: 'ind-sub' }, dif === null ? 'lance depois de fechar' : (Math.abs(dif) > 0.004 ? 'diferença ' + moeda(dif) : 'igual ao medido'))),
        h('div', { class: 'indicador' + (x.t.bloqueios ? ' ind-alerta' : '') }, h('span', { class: 'ind-rotulo' }, 'Pendências'),
          h('strong', { 'data-teste': 'med-pendencias' }, String(x.t.pendencias)), h('span', { class: 'ind-sub' }, x.t.bloqueios ? `${x.t.bloqueios} impedem a aprovação` : 'nenhuma impede a aprovação'))),
      m.situacao === 'ABERTA' && venceu && daObra ? h('p', { class: 'aviso' }, icone('alerta'), 'O período terminou. Confira os lançamentos e feche a medição.') : null,
      m.situacao === 'ABERTA' && !venceu ? h('p', { class: 'ajuda' }, `O período vai até ${fmtDia(m.ate)}. A medição pode ser fechada a partir do dia seguinte; até lá os valores são parciais.`) : null,
      m.situacao === 'FECHADA' && x.t.bloqueios ? h('p', { class: 'aviso aviso-erro' }, icone('alerta'), `${x.t.bloqueios} lançamento(s) sem comprovante ou sem preço. Anexe os comprovantes ou o Gestor de obra aprova com justificativa.`) : null,
      ficha([
        ['Obra', d.codObra(m.obra_id)], ['Fornecedor', d.nomeForn(m)], ['Período', periodoTxt(m)], ['Periodicidade', NOMES_PER[m.periodicidade] || ''],
        ['Criada por', m.usuario_nome], m.fechada_em ? ['Fechada', dataHora(m.fechada_em) + (m.fechada_por_nome ? ' · ' + m.fechada_por_nome : '')] : null,
        m.aprovada_em ? ['Aprovada', dataHora(m.aprovada_em) + (m.aprovada_por_nome ? ' · ' + m.aprovada_por_nome : '')] : null,
        ['Justificativa das pendências', m.justificativa], ['Nota ou boletim do fornecedor', m.numero_nota],
        [m.situacao === 'CANCELADA' ? 'Motivo do cancelamento' : 'Motivo da última reabertura', m.reaberta_motivo], ['Observação', m.observacao]
      ].filter(Boolean)),
      naoSinc ? h('p', { class: 'aviso' }, icone('sync'), 'Aguardando sincronização. As ações ficam disponíveis depois que a medição chegar ao servidor.') : h('div', { class: 'barra-botoes barra-acoes' },
        b('Fechar medição', 'acao-fechar', fechar, 'btn-pri', daObra && m.situacao === 'ABERTA' && d.pode('cac.medicoes') && venceu),
        b('Aprovar', 'acao-aprovar', aprovar, 'btn-pri', daObra && m.situacao === 'FECHADA' && d.pode('cac.aprovar')),
        b('Valor cobrado', 'acao-cobranca', cobranca, 'btn-sec', daObra && ['FECHADA', 'APROVADA'].includes(m.situacao) && d.pode('cac.medicoes')),
        b('Desfazer fechamento', 'acao-reabrir', reabrir, 'btn-sec', daObra && m.situacao === 'FECHADA' && d.pode('cac.medicoes')),
        b('Reabrir medição aprovada', 'acao-reabrir', reabrir, 'btn-perigo', daObra && m.situacao === 'APROVADA' && d.pode('cac.reabrir')),
        b('Cancelar medição', 'acao-cancelar-med', cancelar, 'btn-perigo', daObra && m.situacao === 'ABERTA' && d.pode('cac.medicoes')),
        m.situacao !== 'CANCELADA' ? h('button', { class: 'btn btn-sec', 'data-teste': 'med-pdf', onclick: (ev) => baixarPdf(ev, m) }, icone('download'),
          m.situacao === 'ABERTA' ? 'Prévia em PDF' : 'PDF da medição') : null),
      Object.keys(porTipo).length ? [h('h2', { class: 'subtitulo' }, 'Por tipo'), h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta tabela-cartoes', 'data-teste': 'med-por-tipo' },
        h('tr', {}, ['Tipo', 'Retiradas', 'Viagens', 'Volume', 'Valor'].map((c) => h('th', {}, c))),
        Object.entries(porTipo).map(([k, v]) => h('tr', {}, h('td', {}, h('strong', {}, v.nome || d.tipo(k)?.nome || '—')), h('td', { 'data-rotulo': 'Retiradas' }, String(v.retiradas)),
          h('td', { 'data-rotulo': 'Viagens' }, String(v.viagens)), h('td', { 'data-rotulo': 'Volume' }, volTxt(v.volume)), h('td', { 'data-rotulo': 'Valor' }, moeda(v.valor)))),
        h('tr', { class: 'linha-total' }, h('td', {}, 'Total'), h('td', { 'data-rotulo': 'Retiradas' }, String(x.retiradas)), h('td', { 'data-rotulo': 'Viagens' }, String(x.viagens)),
          h('td', { 'data-rotulo': 'Volume' }, volTxt(x.volume)), h('td', { 'data-rotulo': 'Valor' }, moeda(x.valor)))))] : null,
      h('h2', { class: 'subtitulo' }, m.situacao === 'ABERTA' ? 'Lançamentos que entram nesta medição' : 'Lançamentos da medição'),
      tabelaItens(x.itens, m, d),
      h('h2', { class: 'subtitulo' }, 'Arquivos'),
      listaArquivos([m.pdf_id, m.doc_id, ...d.arquivos.filter((a) => a.medicao_id === m.id && a.id !== m.pdf_id && a.id !== m.doc_id).map((a) => a.id)].filter(Boolean), d)));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

function tabelaItens(itens, m, d) {
  if (!itens.length) return h('p', { class: 'ajuda' }, m.situacao === 'ABERTA' ? 'Nenhum lançamento deste fornecedor até o fim do período.' : 'Nenhum lançamento.');
  return h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta tabela-cartoes', 'data-teste': 'med-itens' },
    h('tr', {}, ['Data', 'Caçamba', 'Evento', 'Qtd.', 'Valor unit.', 'Permanência', 'Total', 'Comprovante', ''].map((c) => h('th', {}, c))),
    itens.map((r) => {
      const c = d.cacamba(r.cacamba_id);
      return h('tr', { class: r.tipo_evento === 'ESTORNO' ? 'linha-cancelada' : '' },
        h('td', { 'data-rotulo': 'Data' }, fmtDia(r.dia)),
        h('td', { 'data-rotulo': 'Caçamba' }, c ? h('a', { href: '#/cacambas/cacamba/' + c.id }, rotulo(c, d)) : '—'),
        h('td', { 'data-rotulo': 'Evento' }, EVENTOS[r.tipo_evento] || r.tipo_evento),
        h('td', { 'data-rotulo': 'Qtd.' }, String(r.quantidade)),
        h('td', { 'data-rotulo': 'Valor unit.' }, moeda(r.valor_unitario)),
        h('td', { 'data-rotulo': 'Permanência' }, Number(r.valor_permanencia) ? moeda(r.valor_permanencia) + ` (${r.dias_cobrados || 0} d)` : '—'),
        h('td', { 'data-rotulo': 'Total' }, h('strong', {}, moeda(r.valor_total))),
        h('td', { 'data-rotulo': 'Comprovante' }, [r.comprovante_tipo, r.comprovante_numero].filter(Boolean).join(' ') || ((r.arquivo_ids || []).length ? 'Anexo' : '—')),
        h('td', { class: 'celula-acoes' }, CacCalculo.foraDoPeriodo(m, r) ? selo('Fora do período', 'info') : null, ...selosPendencia(r), pendente(r)));
    })));
}

/* ============================== ações ============================== */
/** Ações online: envia antes o que estiver na fila (a medição precisa dos lançamentos no servidor). */
async function online(acao, dados) {
  if (!navigator.onLine) { toast('Esta ação precisa de internet.', 'erro'); return null; }
  try { await sync.sincronizar(); } catch (e) { /* segue e confere a fila */ }
  const c = await sync.contadores();
  if (c.aguardando || c.CONFLITO || c.ERRO) {
    toast('Há lançamentos aguardando envio ou com erro neste aparelho. Resolva a fila de sincronização antes.', 'erro');
    return null;
  }
  try {
    const r = await chamar(acao, dados);
    for (const [ent, lista] of Object.entries(r.entidades || {})) if (lista.length) await db.putVarios(ent, lista);
    if (r.aviso) toast(r.aviso, 'ok');
    return r;
  } catch (e) { toast(e.message, 'erro'); return null; }
}

async function fechar({ m, x, d, redesenhar }) {
  const fora = x.itens.filter((r) => CacCalculo.foraDoPeriodo(m, r)).length;
  const v = await modal('Fechar medição', h('div', { class: 'form' },
    h('p', {}, `${m.numero} · ${d.nomeForn(m)} · ${periodoTxt(m)}`),
    h('p', { class: 'total-pedido' }, `${x.itens.length} lançamento(s) · ${moeda(x.valor)}`),
    fora ? h('p', { class: 'ajuda' }, `${fora} lançamento(s) de antes do início entram como fora do período.`) : null,
    x.t.bloqueios ? h('p', { class: 'aviso' }, icone('alerta'), `${x.t.bloqueios} lançamento(s) sem comprovante ou sem preço. A medição fecha, mas a aprovação vai exigir justificativa.`) : null,
    h('p', { class: 'ajuda' }, 'Os lançamentos ficam presos a esta medição e o PDF é gerado para enviar ao fornecedor. Precisa de internet.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Fechar medição', classe: 'btn-pri', valor: true }]);
  if (!v) return;
  const r = await online('cac.medicao.fechar', { id: m.id });
  if (!r) return;
  if (r.pdf_base64) baixarBase64(r.pdf_base64, r.pdf_nome, 'application/pdf');
  redesenhar();
}

async function aprovar({ m, x, redesenhar }) {
  const just = h('textarea', { rows: 3, maxlength: 500, 'data-teste': 'med-justificativa' });
  const dif = diferenca(m, x.valor);
  const v = await modal('Aprovar medição', h('div', { class: 'form' },
    h('p', {}, `${m.numero} · ${periodoTxt(m)} · ${moeda(x.valor)}`),
    dif !== null && Math.abs(dif) > 0.004 ? h('p', { class: 'aviso' }, icone('alerta'), `O fornecedor cobrou ${moeda(m.valor_cobrado)} (diferença de ${moeda(dif)}).`) : null,
    dif === null ? h('p', { class: 'ajuda' }, 'O valor cobrado pelo fornecedor ainda não foi lançado.') : null,
    x.t.bloqueios ? [h('p', { class: 'aviso aviso-erro' }, icone('alerta'), `${x.t.bloqueios} lançamento(s) sem comprovante ou sem preço.`),
      campo('Justificativa *', just, 'Só o Gestor de obra ou o Administrador aprovam com pendências.')] : null,
    h('p', { class: 'ajuda' }, 'Depois de aprovada, os lançamentos ficam travados; correções só por estorno. Precisa de internet.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Aprovar', classe: 'btn-pri', fn: (f) => {
    if (x.t.bloqueios && !just.value.trim()) return toast('Informe a justificativa das pendências.', 'erro');
    f({ justificativa: just.value.trim() });
  } }]);
  if (!v) return;
  if (await online('cac.medicao.aprovar', { id: m.id, ...v })) redesenhar();
}

async function reabrir({ m, redesenhar }) {
  const mot = h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'med-motivo' });
  const aprovada = m.situacao === 'APROVADA';
  const v = await modal(aprovada ? 'Reabrir medição aprovada' : 'Desfazer fechamento', h('div', { class: 'form' },
    h('p', {}, `${m.numero} · ${periodoTxt(m)}`),
    h('p', { class: 'ajuda' }, 'Os lançamentos voltam a ficar livres para correção e a medição volta a ficar aberta; ela precisa ser fechada de novo.' +
      (aprovada ? ' A aprovação é desfeita.' : '')), campo('Motivo *', mot)),
  [{ texto: 'Cancelar', valor: null }, { texto: aprovada ? 'Reabrir' : 'Desfazer', classe: aprovada ? 'btn-perigo' : 'btn-pri', fn: (f) => {
    if (!mot.value.trim()) return toast('Informe o motivo.', 'erro');
    f({ motivo: mot.value.trim() });
  } }]);
  if (!v) return;
  if (await online('cac.medicao.reabrir', { id: m.id, ...v })) redesenhar();
}

async function cobranca({ obra, m, x, d }) {
  const valor = h('input', { inputmode: 'decimal', value: m.valor_cobrado !== '' && m.valor_cobrado !== null && m.valor_cobrado !== undefined ? String(m.valor_cobrado).replace('.', ',') : '',
    'data-teste': 'med-valor-cobrado' });
  const nota = h('input', { maxlength: 60, value: m.numero_nota || '', placeholder: 'Nº da nota ou do boletim' });
  const obs = h('input', { maxlength: 500, value: m.observacao || '' });
  const anexos = areaAnexos({ obraId: obra.id, d, rotuloBotao: 'Anexar nota ou boletim' });
  const prev = h('p', { class: 'ajuda' });
  const atualizar = () => {
    const v = lerValor(valor.value);
    trocar(prev, v > 0 ? `Medido: ${moeda(x.valor)} · diferença ${moeda(LocCalculo.arred(v - x.valor))}` : `Medido: ${moeda(x.valor)}`);
  };
  valor.addEventListener('input', atualizar); atualizar();
  const v = await modal('Valor cobrado pelo fornecedor', h('div', { class: 'form' }, h('p', {}, `${m.numero} · ${periodoTxt(m)}`),
    campo('Valor cobrado (R$) *', valor), prev, campo('Nota ou boletim', nota), campo('Observação', obs), h('div', { class: 'campo' }, h('label', {}, 'Arquivo (opcional)'), anexos.el)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    const n = lerValor(valor.value);
    if (!(n >= 0) || valor.value.trim() === '') return toast('Informe o valor cobrado.', 'erro');
    f({ id: m.id, valor_cobrado: n, numero_nota: nota.value.trim(), observacao: obs.value.trim(), doc_id: anexos.ids[0] || '' });
  } }]);
  if (!v) return;
  await sync.enfileirar('cac.medicao.cobranca', v, { obra_id: obra.id, descricao: `Valor cobrado ${m.numero}: ${moeda(v.valor_cobrado)}` });
  toast(mensagemFila(), 'ok');
}

async function cancelar({ obra, m }) {
  const mot = h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'med-motivo' });
  const v = await modal('Cancelar medição', h('div', { class: 'form' }, h('p', {}, `${m.numero} · ${periodoTxt(m)}`),
    h('p', { class: 'ajuda' }, 'Os lançamentos continuam sem medição e entram na próxima.'), campo('Motivo *', mot)),
  [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar medição', classe: 'btn-perigo', fn: (f) => {
    if (!mot.value.trim()) return toast('Informe o motivo.', 'erro');
    f({ id: m.id, motivo: mot.value.trim() });
  } }]);
  if (!v) return;
  await sync.enfileirar('cac.medicao.cancelar', v, { obra_id: obra.id, descricao: 'Medição cancelada: ' + m.numero });
  toast(mensagemFila(), 'ok');
}

async function baixarPdf(ev, m) {
  if (m.pdf_id && m.situacao !== 'ABERTA') return abrirArquivo(m.pdf_id);
  if (!navigator.onLine) return toast('O PDF precisa de internet.', 'erro');
  ev.currentTarget.disabled = true;
  const bt = ev.currentTarget;
  try { const r = await chamar('cac.medicao.pdf', { id: m.id }); baixarBase64(r.pdf_base64, r.pdf_nome, 'application/pdf'); } catch (e) { toast(e.message, 'erro'); }
  bt.disabled = false;
}
