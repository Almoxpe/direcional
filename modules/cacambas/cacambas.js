/**
 * Caçambas — lista com busca e filtros, pedido ao fornecedor, entrada na obra (estacionária ou
 * basculante com as viagens), ficha com os lançamentos e as ações do dia a dia: troca, saída,
 * viagens, comprovante, correção de valor e estorno (Almoxarife), cancelamento do pedido e edição.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, normalizar, paginar, barraPaginas, selo } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import {
  dadosCac, cabecalhoCac, rotulo, seloSituacao, seloMedicao, hoje, fmtDia, diaDe, valorTxt, volTxt, agoraLocal, isoDe, ficha, moeda, lerValor, mensagemFila, pendente,
  pedidoAtrasado, diasSemTroca, permanenciaHoje, listaArquivos, areaAnexos, linhaTempo, selosPendencia, nomeUsuario, abrirArquivo,
  CacCalculo, MODALIDADES, CLASSES, CLASSES_CURTAS, COMPROVANTES, EVENTOS, MAX_ARQ
} from './comum.js';

const FILTROS = [['na-obra', 'Na obra'], ['solicitadas', 'Solicitadas'], ['encerradas', 'Encerradas'], ['sem-comprovante', 'Sem comprovante'], ['todas', 'Todas']];
const MAX_LOTE = 20;

const opcoes = (obj, vazioTxt, sel = '') => [vazioTxt !== null ? h('option', { value: '' }, vazioTxt) : null,
  ...Object.entries(obj).map(([k, n]) => h('option', { value: k, selected: k === sel }, n))];
const ordenarNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');

/* ============================== lista ============================== */
export async function telaLista(raiz, ctx) {
  const { obra } = ctx;
  let filtro = FILTROS.some((f) => f[0] === ctx.params[0]) ? ctx.params[0] : 'na-obra';
  let pagina = 1;
  const busca = h('input', { type: 'search', placeholder: 'Número, local, placa ou fornecedor', 'aria-label': 'Buscar', 'data-teste': 'cac-busca' });
  const selTipo = h('select', { 'aria-label': 'Tipo' });
  const selForn = h('select', { 'aria-label': 'Fornecedor' });
  const chips = h('div', { class: 'chips' });
  const lista = h('div');
  const desenhar = async () => {
    const d = await dadosCac(obra.id);
    const t = normalizar(busca.value);
    const semComp = new Set(d.retiradasObra.filter((r) => CacCalculo.pendencias(r).includes('SEM_COMPROVANTE')).map((r) => r.cacamba_id));
    const f = d.daObra.filter((c) => {
      if (filtro === 'na-obra' && c.situacao !== 'NA_OBRA') return false;
      if (filtro === 'solicitadas' && c.situacao !== 'SOLICITADA') return false;
      if (filtro === 'encerradas' && !['ENCERRADA', 'CANCELADA'].includes(c.situacao)) return false;
      if (filtro === 'sem-comprovante' && !semComp.has(c.id)) return false;
      if (selTipo.value && c.tipo_id !== selTipo.value) return false;
      if (selForn.value && c.fornecedor_id !== selForn.value) return false;
      return !t || normalizar(`${c.numero} ${d.nomeTipo(c)} ${c.local} ${d.nomeForn(c)} ${c.placa} ${c.motorista} ${c.solicitante_nome}`).includes(t);
    }).sort((a, b) => ((b.entrada_em || b.pedido_em || '') < (a.entrada_em || a.pedido_em || '') ? -1 : 1));
    trocar(chips, FILTROS.map(([id, n]) => h('button', { class: 'chip' + (filtro === id ? ' chip-ativo' : ''), 'data-teste': 'filtro-' + id,
      onclick: () => { filtro = id; pagina = 1; desenhar(); } }, n)));
    const pg = paginar(f, pagina, 30);
    const total = f.reduce((s, c) => s + Number(c.valor_total || 0), 0);
    trocar(lista, h('p', { class: 'ajuda' }, `${f.length} registro(s) · ${moeda(total)} em retiradas e viagens`),
      pg.itens.length ? h('ul', { class: 'lista-cards' }, pg.itens.map((c) => {
        const dst = diasSemTroca(c, d);
        const linha2 = c.modalidade === 'BASCULANTE'
          ? [d.nomeForn(c), c.placa, c.motorista, `${c.viagens || 0} viagem(ns)`].filter(Boolean).join(' · ')
          : [d.nomeForn(c), c.local, c.situacao === 'SOLICITADA' ? 'pedido ' + dataHora(c.pedido_em) : `${c.retiradas || 0} retirada(s)`].filter(Boolean).join(' · ');
        return h('li', {}, h('a', { class: 'item item-link', href: '#/cacambas/cacamba/' + c.id, 'data-teste': 'item-cacamba' },
          h('div', { class: 'item-principal' }, h('strong', {}, rotulo(c, d)), h('span', {}, linha2),
            h('small', {}, [d.regional ? d.codObra(c.obra_id) : '', c.entrada_em ? 'Entrada ' + dataHora(c.entrada_em) : '', dst !== null ? `${dst} dia(s) sem troca` : '',
              moeda(c.valor_total)].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, seloSituacao(c.situacao), selo(MODALIDADES[c.modalidade] || '', 'info'),
            pedidoAtrasado(c, d) ? selo('Pedido atrasado', 'erro') : null, dst !== null && dst > d.diasSemTroca ? selo('Sem troca', 'alerta') : null,
            semComp.has(c.id) ? selo('Sem comprovante', 'alerta') : null, pendente(c))));
      })) : vazio('Nenhuma caçamba encontrada.', 'cacamba'),
      barraPaginas(pg, (p) => { pagina = p; desenhar(); }));
  };
  const d0 = await dadosCac(obra.id);
  trocar(selTipo, h('option', { value: '' }, 'Todos os tipos'), d0.tipos.slice().sort(ordenarNome).map((x) => h('option', { value: x.id }, x.nome)));
  trocar(selForn, h('option', { value: '' }, 'Todos os fornecedores'), d0.fornecedores.filter((f) => d0.daObra.some((c) => c.fornecedor_id === f.id)).sort(ordenarNome)
    .map((x) => h('option', { value: x.id }, x.nome)));
  busca.addEventListener('input', () => { pagina = 1; desenhar(); });
  [selTipo, selForn].forEach((x) => x.addEventListener('change', () => { pagina = 1; desenhar(); }));
  const lanca = !d0.regional && d0.pode('cac.lancar');
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoCac('Caçambas e caminhões', obra),
    h('div', { class: 'barra' }, h('label', { class: 'busca' }, icone('busca'), busca),
      lanca ? h('a', { class: 'btn btn-sec', href: '#/cacambas/solicitar', 'data-teste': 'btn-solicitar' }, icone('relogio'), 'Solicitar') : null,
      lanca ? h('a', { class: 'btn btn-pri', href: '#/cacambas/entrada', 'data-teste': 'btn-entrada' }, icone('mais'), 'Registrar entrada') : null),
    h('div', { class: 'filtros filtros-linha' }, campo('Tipo', selTipo), campo('Fornecedor', selForn)),
    chips, lista));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== campos comuns ============================== */
function selTipos(d, sel, modalidade = null) {
  return h('select', { name: 'tipo_id', 'data-teste': 'cac-tipo' }, h('option', { value: '' }, 'Escolha o tipo'),
    d.tipos.filter((t) => (t.ativo !== false || t.id === sel) && (!modalidade || t.modalidade === modalidade)).sort(ordenarNome)
      .map((t) => h('option', { value: t.id, selected: t.id === sel }, `${t.nome} (${MODALIDADES[t.modalidade]}${Number(t.volume_m3) > 0 ? ', ' + volTxt(t.volume_m3) : ''})`)));
}

function selFornecedores(d, sel) {
  const s = h('select', { name: 'fornecedor_id', 'data-teste': 'cac-fornecedor' });
  const desenhar = (x) => trocar(s, h('option', { value: '' }, 'Escolha o fornecedor'),
    d.fornecedores.filter((f) => f.ativo !== false || f.id === x).sort(ordenarNome).map((f) => h('option', { value: f.id, selected: f.id === x }, f.nome)));
  desenhar(sel);
  s.redesenhar = desenhar;
  return s;
}

function campoFornecedor(d, forn) {
  return h('div', { class: 'form-linha form-linha-acao' }, campo('Fornecedor *', forn),
    d.pode('cac.cadastros', '') ? h('div', { class: 'campo campo-botao' }, h('label', {}, ' '), h('button', { type: 'button', class: 'btn btn-sec', 'data-teste': 'novo-fornecedor',
      onclick: async () => { const f = await novoFornecedor(); if (f) { d.fornecedores.push(f); forn.redesenhar(f.id); forn.dispatchEvent(new Event('change')); } } },
    icone('mais'), 'Novo fornecedor')) : null);
}

/** Mostra o preço da tabela para fornecedor × tipo no dia; avisa quando não há. */
function previaPreco(d, obraId, el, fornId, tipoId, dia, qtd = 1, extra = '') {
  if (!fornId || !tipoId || !dia) return trocar(el);
  const p = d.preco(obraId, fornId, tipoId, dia);
  const t = d.tipo(tipoId);
  const un = t?.modalidade === 'BASCULANTE' ? 'viagem' : 'retirada';
  if (!p) return trocar(el, h('p', { class: 'aviso' }, icone('alerta'), `Sem preço na tabela para este fornecedor e tipo em ${fmtDia(dia)}. O lançamento fica sem valor até o Almoxarife corrigir.`));
  trocar(el, h('p', { class: 'total-pedido', 'data-teste': 'previa-preco' }, `Tabela: ${moeda(p.valor_unitario)} por ${un}`,
    qtd > 1 ? ` · ${qtd} × = ${moeda(CacCalculo.total(qtd, p.valor_unitario, 0))}` : '',
    Number(p.diaria_permanencia) > 0 ? ` · diária de permanência ${moeda(p.diaria_permanencia)} após ${p.carencia_dias || 0} dia(s)` : '', extra));
}

/** Valor unitário à mão (só Almoxarife e Administrador): devolve { el, ler() }. */
function blocoValorManual(d, obraId) {
  if (!d.pode('cac.valores', obraId)) return { el: null, ler: () => ({}) };
  const chk = h('input', { type: 'checkbox', 'data-teste': 'valor-manual' });
  const valor = h('input', { inputmode: 'decimal', placeholder: 'R$', 'data-teste': 'valor-unitario' });
  const motivo = h('input', { maxlength: 300, placeholder: 'Obrigatório quando houver preço na tabela', 'data-teste': 'motivo-valor' });
  const corpo = h('div', { class: 'bloco-tipo', hidden: true }, h('div', { class: 'form-2col' }, campo('Valor unitário (R$)', valor), campo('Motivo', motivo)));
  chk.addEventListener('change', () => { corpo.hidden = !chk.checked; });
  return {
    el: h('div', {}, h('label', { class: 'check' }, chk, ' Usar outro valor unitário (fica registrado como alterado à mão)'), corpo),
    ler: () => (chk.checked ? { valor_manual: true, valor_unitario: lerValor(valor.value), motivo_valor: motivo.value.trim() } : {})
  };
}

/* ============================== solicitar ============================== */
export async function formSolicitar(raiz, { obra, navegar }) {
  const d = await dadosCac(obra.id);
  if (!d.pode('cac.lancar')) return navegar('/cacambas');
  const tipo = selTipos(d, '');
  const forn = selFornecedores(d, '');
  const qtd = h('input', { type: 'number', min: 1, max: MAX_LOTE, value: 1, inputmode: 'numeric', 'data-teste': 'cac-qtd' });
  const local = h('input', { maxlength: 120, placeholder: 'Ex.: Torre 2, frente da rua', 'data-teste': 'cac-local' });
  const solic = h('input', { maxlength: 120, value: nomeUsuario(), 'data-teste': 'cac-solicitante' });
  const pedido = h('input', { type: 'datetime-local', value: agoraLocal(), max: agoraLocal(), 'data-teste': 'cac-pedido-em' });
  const prot = h('input', { maxlength: 60, placeholder: 'Opcional (nº do chamado, WhatsApp…)' });
  const classe = h('select', { 'data-teste': 'cac-classe' }, opcoes(CLASSES, 'Não informar'));
  const obs = h('textarea', { rows: 2, maxlength: 500 });
  const prev = h('div');
  const atual = () => previaPreco(d, obra.id, prev, forn.value, tipo.value, hoje(), Math.max(1, Number(qtd.value) || 1));
  [tipo, forn, qtd].forEach((x) => x.addEventListener('change', atual));
  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  const form = h('form', { class: 'form form-largo', 'data-teste': 'form-solicitar', onsubmit: async (e) => {
    e.preventDefault();
    trocar(msg);
    if (!tipo.value) return trocar(msg, 'Escolha o tipo.');
    if (!forn.value) return trocar(msg, 'Escolha o fornecedor.');
    const n = Number(qtd.value) || 0;
    if (n < 1 || n > MAX_LOTE) return trocar(msg, `Quantidade entre 1 e ${MAX_LOTE}.`);
    if (!pedido.value) return trocar(msg, 'Informe a data e a hora do pedido.');
    const pedidoIso = isoDe(pedido.value);
    if (Date.parse(pedidoIso) > Date.now() + 300000) return trocar(msg, 'O pedido não pode ser no futuro.');
    const ids = Array.from({ length: n }, () => crypto.randomUUID());
    const payload = { tipo_id: tipo.value, fornecedor_id: forn.value, local: local.value.trim(), solicitante_nome: solic.value.trim(), pedido_em: pedidoIso,
      protocolo: prot.value.trim(), classe_residuo: classe.value, observacao: obs.value.trim(), _nome: nomeUsuario() };
    if (n > 1) payload.itens = ids.map((id) => ({ id })); else payload.id = ids[0];
    await sync.enfileirar('cac.solicitar', payload, { obra_id: obra.id, descricao: `Pedido de ${n} caçamba(s): ${d.tipo(tipo.value)?.nome}` });
    toast(mensagemFila(), 'ok');
    navegar(n > 1 ? '/cacambas/lista/solicitadas' : '/cacambas/cacamba/' + ids[0]);
  } },
  h('p', { class: 'ajuda' }, 'Registre o pedido feito ao fornecedor. A caçamba fica "Solicitada" até a entrada na obra; se não chegar em ' + d.horasPedido +
    ' horas, o Almoxarife e o Gestor recebem aviso por e-mail.'),
  h('div', { class: 'form-2col' }, campo('Tipo *', tipo), campo('Quantidade', qtd, 'Cada caçamba vira um registro.')),
  campoFornecedor(d, forn), prev,
  h('div', { class: 'form-2col' }, campo('Pedido em *', pedido), campo('Protocolo', prot)),
  h('div', { class: 'form-2col' }, campo('Quem pediu (responsável)', solic), campo('Local na obra', local)),
  campo('Classe do resíduo', classe, 'Opcional (CONAMA 307).'), campo('Observação', obs), msg,
  h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-sec', href: '#/cacambas' }, 'Cancelar'),
    h('button', { class: 'btn btn-pri', type: 'submit', 'data-teste': 'salvar-solicitar' }, 'Registrar pedido')));
  atual();
  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoCac('Solicitar caçamba', obra), form));
}

/* ============================== entrada ============================== */
/** Entrada direta (sem pedido) ou chegada de um pedido (#/cacambas/entrada/<id>). */
export async function formEntrada(raiz, { obra, navegar, params }) {
  const d = await dadosCac(obra.id);
  if (!d.pode('cac.lancar')) return navegar('/cacambas');
  const ped = params[0] ? d.cacamba(params[0]) : null;
  if (params[0] && (!ped || ped.obra_id !== obra.id || ped.situacao !== 'SOLICITADA')) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCac('Registrar entrada', obra), vazio('Pedido não encontrado ou já atendido.', 'busca')));
    return;
  }
  const id = ped?.id || crypto.randomUUID();
  const tipo = selTipos(d, ped?.tipo_id || '');
  const forn = selFornecedores(d, ped?.fornecedor_id || '');
  if (ped) { tipo.disabled = true; forn.disabled = true; }
  const numero = h('input', { maxlength: 30, autocapitalize: 'characters', placeholder: 'Pintado na caçamba (opcional)', 'data-teste': 'cac-numero' });
  const entrada = h('input', { type: 'datetime-local', value: agoraLocal(), max: agoraLocal(), 'data-teste': 'cac-entrada-em' });
  const local = h('input', { maxlength: 120, value: ped?.local || '', 'data-teste': 'cac-local' });
  const solic = h('input', { maxlength: 120, value: ped?.solicitante_nome || nomeUsuario() });
  const placa = h('input', { maxlength: 10, autocapitalize: 'characters', placeholder: 'Opcional', 'data-teste': 'cac-placa' });
  const motorista = h('input', { maxlength: 120, placeholder: 'Opcional', 'data-teste': 'cac-motorista' });
  const viagens = h('input', { type: 'number', min: 1, max: 200, value: 1, inputmode: 'numeric', 'data-teste': 'cac-viagens' });
  const classe = h('select', { 'data-teste': 'cac-classe' }, opcoes(CLASSES, 'Não informar', ped?.classe_residuo || ''));
  const destino = h('input', { maxlength: 120, value: ped?.destino || '', placeholder: 'Área de transbordo, aterro… (opcional)' });
  const compTipo = h('select', { 'data-teste': 'cac-comp-tipo' }, opcoes(COMPROVANTES, 'Comprovante'));
  const compNum = h('input', { maxlength: 60, placeholder: 'Nº do ticket, CTR ou MTR', 'data-teste': 'cac-comp-num' });
  const obs = h('textarea', { rows: 2, maxlength: 500 });
  const anexos = areaAnexos({ obraId: obra.id, cacambaId: id, d });
  const manual = blocoValorManual(d, obra.id);
  const prev = h('div');
  const blocoBasc = h('div', { class: 'bloco-tipo' }, h('div', { class: 'form-2col' }, campo('Número de viagens *', viagens), campo('Placa', placa)), campo('Motorista', motorista),
    h('div', { class: 'form-2col' }, campo('Comprovante', compTipo), campo('Número', compNum)), manual.el);
  const blocoEst = h('div', {}, campo('Número da caçamba', numero));
  const ajustar = () => {
    const t = d.tipo(tipo.value);
    const bas = t?.modalidade === 'BASCULANTE';
    blocoBasc.hidden = !bas; blocoEst.hidden = bas;
    previaPreco(d, obra.id, prev, forn.value, tipo.value, entrada.value ? diaDe(isoDe(entrada.value)) : hoje(), bas ? Number(viagens.value) || 1 : 1,
      bas ? '' : ' · a cobrança é feita em cada troca e na saída');
  };
  [tipo, forn, viagens, entrada].forEach((x) => x.addEventListener('change', ajustar));
  viagens.addEventListener('input', ajustar);
  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  const form = h('form', { class: 'form form-largo', 'data-teste': 'form-entrada', onsubmit: async (e) => {
    e.preventDefault();
    trocar(msg);
    if (!tipo.value) return trocar(msg, 'Escolha o tipo.');
    if (!forn.value) return trocar(msg, 'Escolha o fornecedor.');
    if (!entrada.value) return trocar(msg, 'Informe a data e a hora da entrada.');
    const iso = isoDe(entrada.value);
    if (Date.parse(iso) > Date.now() + 300000) return trocar(msg, 'A entrada não pode ser no futuro.');
    if (ped?.pedido_em && iso < ped.pedido_em) return trocar(msg, 'A entrada não pode ser antes do pedido (' + dataHora(ped.pedido_em) + ').');
    const t = d.tipo(tipo.value);
    const bas = t.modalidade === 'BASCULANTE';
    const payload = { id, entrada_em: iso, local: local.value.trim(), solicitante_nome: solic.value.trim(), classe_residuo: classe.value, destino: destino.value.trim(),
      observacao: obs.value.trim(), _nome: nomeUsuario() };
    if (!ped) Object.assign(payload, { tipo_id: tipo.value, fornecedor_id: forn.value });
    if (bas) {
      const n = Number(viagens.value);
      if (!(n >= 1 && n <= 200 && Math.floor(n) === n)) return trocar(msg, 'Número de viagens: de 1 a 200.');
      const vm = manual.ler();
      if (vm.valor_manual && !(vm.valor_unitario > 0)) return trocar(msg, 'Informe o valor unitário.');
      if (vm.valor_manual && d.preco(obra.id, forn.value, tipo.value, diaDe(iso)) && !vm.motivo_valor) return trocar(msg, 'Informe o motivo da mudança do valor.');
      Object.assign(payload, vm, { retirada_id: crypto.randomUUID(), viagens: n, placa: placa.value.trim(), motorista: motorista.value.trim(),
        comprovante_tipo: compTipo.value, comprovante_numero: compNum.value.trim(), arquivo_ids: anexos.ids.slice() });
    } else {
      payload.numero = numero.value.trim().toUpperCase();
      payload.doc_ids = anexos.ids.slice();
      if (payload.numero && d.daObra.some((c) => c.id !== id && c.situacao === 'NA_OBRA' && c.fornecedor_id === forn.value && String(c.numero).toUpperCase() === payload.numero)) {
        return trocar(msg, `A caçamba nº ${payload.numero} deste fornecedor já está na obra.`);
      }
    }
    await sync.enfileirar('cac.entrada', payload, { obra_id: obra.id, descricao: (bas ? 'Viagens: ' : 'Entrada de caçamba: ') + t.nome });
    toast(mensagemFila(), 'ok');
    navegar('/cacambas/cacamba/' + id);
  } },
  ped ? h('p', { class: 'aviso' }, icone('relogio'), `Pedido de ${dataHora(ped.pedido_em)} por ${ped.solicitante_nome || ped.pedido_por_nome || '—'}` +
    (ped.protocolo_pedido ? ` · protocolo ${ped.protocolo_pedido}` : '')) :
    h('p', { class: 'ajuda' }, 'Estacionária: registre a chegada da caçamba; cada troca e a saída são lançadas depois, na ficha. Basculante: lance o caminhão do dia com o número de viagens.'),
  h('div', { class: 'form-2col' }, campo('Tipo *', tipo), campo('Entrada em *', entrada)),
  ped ? campo('Fornecedor', forn) : campoFornecedor(d, forn), prev,
  blocoEst, blocoBasc,
  h('div', { class: 'form-2col' }, campo('Local na obra', local), campo('Responsável pela solicitação', solic)),
  h('div', { class: 'form-2col' }, campo('Classe do resíduo', classe), campo('Destino', destino)),
  h('div', { class: 'campo' }, h('label', {}, 'Comprovantes e fotos'), anexos.el),
  campo('Observação', obs), msg,
  h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-sec', href: ped ? '#/cacambas/cacamba/' + ped.id : '#/cacambas' }, 'Cancelar'),
    h('button', { class: 'btn btn-pri', type: 'submit', 'data-teste': 'salvar-entrada' }, 'Registrar entrada')));
  ajustar();
  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoCac(ped ? 'Chegada do pedido' : 'Registrar entrada', obra), form));
}

/* ============================== edição ============================== */
export async function formEditar(raiz, { obra, navegar, params }) {
  const d = await dadosCac(obra.id);
  const c = d.cacamba(params[0]);
  if (!d.pode('cac.lancar') || !c || c.obra_id !== obra.id) return navegar('/cacambas/lista');
  if (c.versao === undefined || c.versao === null) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCac('Editar', obra, null, '#/cacambas/cacamba/' + c.id, 'Voltar'),
      vazio('Este registro ainda está aguardando sincronização. Edite depois que ele for enviado ao servidor.', 'sync')));
    return;
  }
  const temLanc = d.retiradasDe(c.id).some((r) => r.ativo !== false);
  const tipo = selTipos(d, c.tipo_id, c.modalidade);
  const forn = selFornecedores(d, c.fornecedor_id);
  tipo.disabled = temLanc; forn.disabled = temLanc;
  const inp = (v, extra = {}) => h('input', { value: v || '', ...extra });
  const numero = inp(c.numero, { maxlength: 30, 'data-teste': 'edit-numero' });
  const local = inp(c.local, { maxlength: 120 });
  const solic = inp(c.solicitante_nome, { maxlength: 120 });
  const prot = inp(c.protocolo_pedido, { maxlength: 60 });
  const placa = inp(c.placa, { maxlength: 10 });
  const motorista = inp(c.motorista, { maxlength: 120 });
  const classe = h('select', {}, opcoes(CLASSES, 'Não informar', c.classe_residuo));
  const destino = inp(c.destino, { maxlength: 120 });
  const obs = h('textarea', { rows: 2, maxlength: 500 }, c.observacao || '');
  const form = h('form', { class: 'form form-largo', onsubmit: async (e) => {
    e.preventDefault();
    const payload = { id: c.id, numero: numero.value.trim(), local: local.value.trim(), solicitante_nome: solic.value.trim(), protocolo_pedido: prot.value.trim(),
      placa: placa.value.trim(), motorista: motorista.value.trim(), classe_residuo: classe.value, destino: destino.value.trim(), observacao: obs.value.trim() };
    if (!temLanc) Object.assign(payload, { tipo_id: tipo.value, fornecedor_id: forn.value });
    await sync.enfileirar('cac.editar', payload, { obra_id: obra.id, versao_base: c.versao, descricao: 'Caçamba alterada: ' + rotulo(c, d) });
    toast(mensagemFila(), 'ok');
    navegar('/cacambas/cacamba/' + c.id);
  } },
  h('div', { class: 'form-2col' }, campo('Tipo', tipo, temLanc ? 'Não muda depois de haver lançamentos.' : ''), campo('Fornecedor', forn)),
  h('div', { class: 'form-2col' }, campo('Número', numero), campo('Local na obra', local)),
  h('div', { class: 'form-2col' }, campo('Responsável pela solicitação', solic), campo('Protocolo do pedido', prot)),
  c.modalidade === 'BASCULANTE' ? h('div', { class: 'form-2col' }, campo('Placa', placa), campo('Motorista', motorista)) : null,
  h('div', { class: 'form-2col' }, campo('Classe do resíduo', classe), campo('Destino', destino)),
  campo('Observação', obs),
  h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-sec', href: '#/cacambas/cacamba/' + c.id }, 'Cancelar'),
    h('button', { class: 'btn btn-pri', type: 'submit', 'data-teste': 'salvar-edicao' }, 'Salvar alterações')));
  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoCac('Editar ' + rotulo(c, d), obra, null, '#/cacambas/cacamba/' + c.id, 'Voltar'), form));
}

export async function novoFornecedor() {
  const nome = h('input', { maxlength: 120, 'data-teste': 'fornecedor-nome' });
  const cnpj = h('input', { inputmode: 'numeric', maxlength: 18, placeholder: 'Opcional' });
  const contato = h('input', { maxlength: 120, placeholder: 'Opcional' });
  const tel = h('input', { inputmode: 'tel', maxlength: 30, placeholder: 'Opcional' });
  const v = await modal('Novo fornecedor', h('div', { class: 'form' }, campo('Nome *', nome), campo('CNPJ', cnpj), campo('Contato', contato), campo('Telefone', tel),
    h('p', { class: 'ajuda' }, 'O cadastro de fornecedores é o mesmo das outras fases. A periodicidade da medição fica em Relatórios e cadastros › Fornecedores.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    if (!nome.value.trim()) return toast('Informe o nome.', 'erro');
    const dig = cnpj.value.replace(/\D/g, '');
    if (dig && dig.length !== 14) return toast('CNPJ deve ter 14 dígitos.', 'erro');
    f({ id: crypto.randomUUID(), nome: nome.value.trim(), cnpj: dig, contato: contato.value.trim(), telefone: tel.value.trim(), tipo: 'CACAMBAS' });
  } }]);
  if (!v) return null;
  await sync.enfileirar('cac.fornecedor.salvar', v, { descricao: 'Fornecedor cadastrado: ' + v.nome });
  toast(mensagemFila(), 'ok');
  return { ...v, ativo: true };
}

/* ============================== ficha ============================== */
export async function telaCacamba(raiz, { obra, params, navegar }) {
  const id = params[0];
  const hist = h('div', {}, h('p', { class: 'carregando' }, navigator.onLine ? 'Carregando histórico…' : ''));
  let versaoHist = null;
  const carregarHist = () => {
    if (!navigator.onLine) { trocar(hist, h('p', { class: 'aviso' }, icone('nuvemOff'), 'O histórico completo precisa de internet.')); return; }
    chamar('cac.dossie', { id }).then((r) => trocar(hist, linhaTempo(r.movimentacoes, moeda)))
      .catch((e) => trocar(hist, h('p', { class: 'ajuda' }, 'Histórico indisponível: ' + e.message)));
  };
  const desenhar = async () => {
    const d = await dadosCac(obra.id);
    const c = d.cacamba(id);
    if (!c) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCac('Caçamba', obra), vazio('Registro não encontrado no aparelho.', 'busca')));
    if (versaoHist !== c.versao) { versaoHist = c.versao; carregarHist(); }
    const daObra = c.obra_id === obra.id;
    const lanca = daObra && d.pode('cac.lancar');
    const naoSinc = c.versao === undefined || c.versao === null;
    const bas = c.modalidade === 'BASCULANTE';
    const rs = d.retiradasDe(c.id);
    const perm = permanenciaHoje(c, d);
    const dst = diasSemTroca(c, d);
    const ctxA = { obra, voltar: desenhar, navegar };
    const b = (rot, teste, fn, cls = 'btn-sec', mostrar = true) => (mostrar ? h('button', { class: 'btn ' + cls, 'data-teste': teste, onclick: () => fn(ctxA, d, c) }, rot) : null);
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoCac(rotulo(c, d), obra, h('div', { class: 'item-selos' }, seloSituacao(c.situacao), selo(MODALIDADES[c.modalidade], 'info'), pendente(c)), '#/cacambas/lista', 'Caçambas'),
      h('div', { class: 'indicadores' },
        h('div', { class: 'indicador ind-ok' }, h('span', { class: 'ind-rotulo' }, 'Total gasto'), h('strong', { 'data-teste': 'ficha-total' }, moeda(c.valor_total)),
          h('span', { class: 'ind-sub' }, bas ? `${c.viagens || 0} viagem(ns)` : `${c.retiradas || 0} retirada(s)`)),
        perm ? h('div', { class: 'indicador' + (dst > d.diasSemTroca ? ' ind-alerta' : '') }, h('span', { class: 'ind-rotulo' }, 'Ciclo atual'),
          h('strong', {}, `${perm.dias} dia(s)`), h('span', { class: 'ind-sub' }, perm.valor ? `permanência acumulando ${moeda(perm.valor)}` : 'desde a entrada ou a última troca')) : null),
      pedidoAtrasado(c, d) ? h('p', { class: 'aviso aviso-erro' }, icone('relogio'), `Pedido feito em ${dataHora(c.pedido_em)} e a caçamba ainda não chegou.`) : null,
      ficha([
        ['Obra', d.codObra(c.obra_id)], ['Tipo', d.nomeTipo(c)], ['Fornecedor', d.nomeForn(c)], ['Número', c.numero], ['Local na obra', c.local],
        ['Responsável pela solicitação', c.solicitante_nome],
        c.pedido_em ? ['Pedido', dataHora(c.pedido_em) + (c.protocolo_pedido ? ' · protocolo ' + c.protocolo_pedido : '') + (c.pedido_por_nome ? ' · registrado por ' + c.pedido_por_nome : '')] : null,
        c.entrada_em ? ['Entrada', dataHora(c.entrada_em) + (c.entrada_por_nome ? ' · ' + c.entrada_por_nome : '')] : null,
        !bas && c.ultima_troca_em ? ['Última troca', dataHora(c.ultima_troca_em)] : null,
        c.saida_em && !bas ? ['Saída', dataHora(c.saida_em) + (c.saida_por_nome ? ' · ' + c.saida_por_nome : '')] : null,
        bas ? ['Caminhão', [c.placa, c.motorista].filter(Boolean).join(' · ') || 'Não informado'] : null,
        ['Classe do resíduo', CLASSES[c.classe_residuo] || ''], ['Destino', c.destino],
        c.situacao === 'CANCELADA' ? ['Motivo do cancelamento', c.cancelamento_motivo] : null,
        ['Observação', c.observacao]
      ].filter(Boolean)),
      naoSinc ? h('p', { class: 'aviso' }, icone('sync'), 'Aguardando sincronização. As ações ficam disponíveis depois que o registro chegar ao servidor.') : h('div', { class: 'barra-botoes barra-acoes' },
        lanca && c.situacao === 'SOLICITADA' ? h('a', { class: 'btn btn-pri', href: '#/cacambas/entrada/' + c.id, 'data-teste': 'acao-entrada' }, 'Registrar entrada') : null,
        b('Cancelar pedido', 'acao-cancelar', cancelarPedido, 'btn-perigo', lanca && c.situacao === 'SOLICITADA'),
        b('Registrar troca', 'acao-troca', (x, dd, cc) => lancarEvento(x, dd, cc, 'TROCA'), 'btn-pri', lanca && !bas && c.situacao === 'NA_OBRA'),
        b('Registrar saída', 'acao-saida', (x, dd, cc) => lancarEvento(x, dd, cc, 'SAIDA'), 'btn-sec', lanca && !bas && c.situacao === 'NA_OBRA'),
        b('Lançar viagens', 'acao-viagens', (x, dd, cc) => lancarEvento(x, dd, cc, 'VIAGENS'), 'btn-sec', lanca && bas && ['NA_OBRA', 'ENCERRADA'].includes(c.situacao)),
        b('Anexar arquivo', 'acao-anexar', anexarDoc, 'btn-sec', lanca && (c.doc_ids || []).length < MAX_ARQ),
        lanca && c.situacao !== 'CANCELADA' ? h('a', { class: 'btn btn-sec', href: '#/cacambas/editar/' + c.id, 'data-teste': 'editar-cacamba' }, icone('editar'), 'Editar') : null),
      h('h2', { class: 'subtitulo' }, bas ? 'Viagens' : 'Retiradas'),
      tabelaLancamentos(rs, d, ctxA, daObra),
      h('h2', { class: 'subtitulo' }, 'Arquivos da caçamba'), listaArquivos(c.doc_ids, d),
      h('h2', { class: 'subtitulo' }, 'Histórico'), hist));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

function tabelaLancamentos(rs, d, ctxA, daObra) {
  if (!rs.length) return h('p', { class: 'ajuda' }, 'Nenhum lançamento ainda.');
  const lanca = daObra && d.pode('cac.lancar');
  const valores = daObra && d.pode('cac.valores');
  return h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta tabela-cartoes', 'data-teste': 'tabela-lancamentos' },
    h('tr', {}, ['Data e hora', 'Evento', 'Qtd.', 'Valor unit.', 'Permanência', 'Total', 'Comprovante', 'Medição', ''].map((x) => h('th', {}, x))),
    rs.map((r) => {
      const med = r.medicao_id ? d.medicao(r.medicao_id) : null;
      const sinc = r.versao !== undefined && r.versao !== null;
      const ativo = r.ativo !== false;
      return h('tr', { class: ativo ? '' : 'linha-cancelada', 'data-teste': 'lancamento' },
        h('td', { 'data-rotulo': 'Data e hora' }, dataHora(r.data_hora)),
        h('td', { 'data-rotulo': 'Evento' }, EVENTOS[r.tipo_evento] || r.tipo_evento, r.numero_cacamba && r.tipo_evento === 'TROCA' ? ' · nova nº ' + r.numero_cacamba : '',
          !ativo ? h('small', { class: 'ajuda' }, ' Estornado: ' + (r.estorno_motivo || '')) : null, ativo && r.estorno_motivo && r.tipo_evento !== 'ESTORNO' ? h('small', { class: 'ajuda' }, ' Estornado na medição seguinte') : null),
        h('td', { 'data-rotulo': 'Qtd.' }, String(r.quantidade)),
        h('td', { 'data-rotulo': 'Valor unit.' }, moeda(r.valor_unitario)),
        h('td', { 'data-rotulo': 'Permanência' }, Number(r.valor_permanencia) ? `${moeda(r.valor_permanencia)} (${r.dias_cobrados} d)` : '—'),
        h('td', { 'data-rotulo': 'Total', 'data-teste': 'lanc-total' }, h('strong', {}, moeda(r.valor_total))),
        h('td', { 'data-rotulo': 'Comprovante' }, [COMPROVANTES[r.comprovante_tipo] || '', r.comprovante_numero].filter(Boolean).join(' ') || '—',
          (r.arquivo_ids || []).map((a, i) => h('button', { class: 'btn-link', onclick: () => abrirArquivo(a) }, ' arquivo ' + (i + 1)))),
        h('td', { 'data-rotulo': 'Medição' }, med ? h('a', { href: '#/cacambas/medicao/' + med.id }, med.numero, ' ', seloMedicao(med.situacao)) : '—'),
        h('td', { 'data-rotulo': 'Ações', class: 'celula-acoes' }, ativo ? selosPendencia(r) : null, pendente(r),
          ativo && sinc && lanca && r.tipo_evento !== 'ESTORNO' ? h('button', { class: 'btn btn-link', 'data-teste': 'acao-comprovante', onclick: () => comprovante(ctxA, d, r) }, 'Comprovante') : null,
          ativo && sinc && valores && !med && r.tipo_evento !== 'ESTORNO' ? h('button', { class: 'btn btn-link', 'data-teste': 'acao-corrigir', onclick: () => corrigirValor(ctxA, d, r) }, 'Corrigir valor') : null,
          ativo && sinc && valores && r.tipo_evento !== 'ESTORNO' && !r.estorno_motivo && (!med || med.situacao === 'APROVADA')
            ? h('button', { class: 'btn btn-link', 'data-teste': 'acao-estornar', onclick: () => estornar(ctxA, d, r, med) }, 'Estornar') : null));
    })));
}

/* ============================== ações ============================== */
async function enfileirar(tipo, payload, obra, descricao, voltar) {
  await sync.enfileirar(tipo, payload, { obra_id: obra.id, descricao });
  toast(mensagemFila(), 'ok');
  voltar();
}

async function lancarEvento({ obra, voltar }, d, c, evento) {
  const bas = evento === 'VIAGENS';
  const titulo = { TROCA: 'Registrar troca', SAIDA: 'Registrar saída', VIAGENS: 'Lançar viagens' }[evento];
  const quando = h('input', { type: 'datetime-local', value: agoraLocal(), max: agoraLocal(), 'data-teste': 'ev-data' });
  const viagens = h('input', { type: 'number', min: 1, max: 200, value: 1, inputmode: 'numeric', 'data-teste': 'ev-viagens' });
  const numNova = h('input', { maxlength: 30, autocapitalize: 'characters', placeholder: 'Opcional', 'data-teste': 'ev-numero' });
  const compTipo = h('select', { 'data-teste': 'ev-comp-tipo' }, opcoes(COMPROVANTES, 'Tipo do comprovante'));
  const compNum = h('input', { maxlength: 60, placeholder: 'Nº do ticket, CTR ou MTR', 'data-teste': 'ev-comp-num' });
  const classe = h('select', {}, opcoes(CLASSES, 'Igual ao da caçamba', ''));
  const destino = h('input', { maxlength: 120, value: c.destino || '', placeholder: 'Opcional' });
  const obs = h('input', { maxlength: 500, placeholder: 'Opcional' });
  const retiradaId = crypto.randomUUID();
  const anexos = areaAnexos({ obraId: obra.id, cacambaId: c.id, retiradaId, d, rotuloBotao: 'Foto ou comprovante' });
  const manual = blocoValorManual(d, obra.id);
  const prev = h('div');
  const calc = () => {
    if (!quando.value) return trocar(prev);
    const dia = diaDe(isoDe(quando.value));
    const p = d.preco(c.obra_id, c.fornecedor_id, c.tipo_id, dia);
    const q = bas ? Number(viagens.value) || 1 : 1;
    let perm = { valor: 0, dias: 0, cobrados: 0 };
    if (!bas) perm = CacCalculo.permanencia(CacCalculo.inicioCiclo(c, d.retiradas) || dia, dia, p);
    if (!p) return trocar(prev, h('p', { class: 'aviso' }, icone('alerta'), `Sem preço na tabela em ${fmtDia(dia)}. ` + (manual.el ? 'Informe o valor abaixo.' : 'O Almoxarife deve corrigir depois.')));
    trocar(prev, h('p', { class: 'total-pedido' }, `${q} × ${moeda(p.valor_unitario)}`, perm.valor ? ` + permanência ${moeda(perm.valor)} (${perm.cobrados} de ${perm.dias} dia(s))` : '',
      ' = ', h('strong', { 'data-teste': 'ev-total' }, moeda(CacCalculo.total(q, p.valor_unitario, perm.valor)))));
  };
  [quando, viagens].forEach((x) => { x.addEventListener('change', calc); x.addEventListener('input', calc); });
  calc();
  const v = await modal(titulo, h('div', { class: 'form' }, h('p', {}, rotulo(c, d) + ' · ' + d.nomeForn(c)),
    campo('Data e hora *', quando), bas ? campo('Número de viagens *', viagens) : null, prev,
    evento === 'TROCA' ? campo('Número da caçamba vazia que chegou', numNova) : null,
    h('div', { class: 'form-2col' }, campo('Comprovante', compTipo), campo('Número', compNum)),
    h('div', { class: 'campo' }, h('label', {}, 'Arquivos'), anexos.el),
    h('div', { class: 'form-2col' }, campo('Classe do resíduo', classe), campo('Destino', destino)), campo('Observação', obs), manual.el,
    evento === 'SAIDA' ? h('p', { class: 'ajuda' }, 'A saída é a última retirada: o registro desta caçamba fica encerrado.') : null),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Confirmar', classe: 'btn-pri', fn: (f) => {
    if (!quando.value) return toast('Informe a data e a hora.', 'erro');
    const iso = isoDe(quando.value);
    if (Date.parse(iso) > Date.now() + 300000) return toast('A data e a hora não podem ser no futuro.', 'erro');
    if (!bas && c.entrada_em && iso < c.entrada_em) return toast('Não pode ser antes da entrada (' + dataHora(c.entrada_em) + ').', 'erro');
    const n = Number(viagens.value);
    if (bas && !(n >= 1 && n <= 200 && Math.floor(n) === n)) return toast('Número de viagens: de 1 a 200.', 'erro');
    const vm = manual.ler();
    if (vm.valor_manual && !(vm.valor_unitario > 0)) return toast('Informe o valor unitário.', 'erro');
    if (vm.valor_manual && d.preco(c.obra_id, c.fornecedor_id, c.tipo_id, diaDe(iso)) && !vm.motivo_valor) return toast('Informe o motivo da mudança do valor.', 'erro');
    f({ cacamba_id: c.id, retirada_id: retiradaId, data_hora: iso, viagens: bas ? n : undefined, numero_cacamba: numNova.value.trim().toUpperCase(),
      comprovante_tipo: compTipo.value, comprovante_numero: compNum.value.trim(), arquivo_ids: anexos.ids.slice(), classe_residuo: classe.value,
      destino: destino.value.trim(), observacao: obs.value.trim(), _nome: nomeUsuario(), ...vm });
  } }]);
  if (v) await enfileirar('cac.' + evento.toLowerCase(), v, obra, `${EVENTOS[evento]}: ${rotulo(c, d)}`, voltar);
}

async function cancelarPedido({ obra, voltar }, d, c) {
  const mot = h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'cancelar-motivo' });
  const v = await modal('Cancelar pedido', h('div', { class: 'form' }, h('p', {}, `Pedido de ${dataHora(c.pedido_em)} · ${d.nomeForn(c)}`), campo('Motivo *', mot)),
    [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar pedido', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('cac.cancelar', { cacamba_id: c.id, motivo: v }, obra, 'Pedido cancelado: ' + d.nomeTipo(c), voltar);
}

async function anexarDoc({ obra, voltar }, d, c) {
  const anexos = areaAnexos({ obraId: obra.id, cacambaId: c.id, d, rotuloBotao: 'Escolher arquivo ou foto' });
  const v = await modal('Anexar à caçamba', h('div', { class: 'form' }, anexos.el),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Anexar', classe: 'btn-pri', fn: (f) => (anexos.ids.length ? f(anexos.ids.slice()) : toast('Escolha um arquivo.', 'erro')) }]);
  if (!v) return;
  const livres = MAX_ARQ - (c.doc_ids || []).length;
  for (const a of v.slice(0, livres)) await sync.enfileirar('cac.documento.anexar', { cacamba_id: c.id, arquivo_id: a }, { obra_id: obra.id, descricao: 'Arquivo anexado: ' + rotulo(c, d) });
  toast(mensagemFila(), 'ok');
  voltar();
}

async function comprovante({ obra, voltar }, d, r) {
  const compTipo = h('select', { 'data-teste': 'comp-tipo' }, opcoes(COMPROVANTES, 'Tipo', r.comprovante_tipo || ''));
  const compNum = h('input', { maxlength: 60, value: r.comprovante_numero || '', 'data-teste': 'comp-num' });
  const classe = h('select', {}, opcoes(CLASSES, 'Manter', ''));
  const destino = h('input', { maxlength: 120, placeholder: 'Manter' });
  const anexos = areaAnexos({ obraId: obra.id, cacambaId: r.cacamba_id, retiradaId: r.id, d, rotuloBotao: 'Foto ou comprovante' });
  const v = await modal('Comprovante do lançamento', h('div', { class: 'form' },
    h('p', {}, `${EVENTOS[r.tipo_evento]} de ${dataHora(r.data_hora)} · ${moeda(r.valor_total)}` + (r.classe_residuo ? ' · ' + CLASSES_CURTAS[r.classe_residuo] : '')),
    h('div', { class: 'form-2col' }, campo('Tipo', compTipo), campo('Número', compNum)), h('div', { class: 'campo' }, h('label', {}, 'Arquivos'), anexos.el),
    h('div', { class: 'form-2col' }, campo('Classe do resíduo', classe), campo('Destino', destino))),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    const num = compNum.value.trim();
    if (!num && !anexos.ids.length && !classe.value && !destino.value.trim()) return toast('Informe o número ou anexe um arquivo.', 'erro');
    if ((r.arquivo_ids || []).length + anexos.ids.length > MAX_ARQ) return toast(`No máximo ${MAX_ARQ} arquivos por lançamento.`, 'erro');
    f({ retirada_id: r.id, comprovante_tipo: compTipo.value, comprovante_numero: num !== (r.comprovante_numero || '') ? num : '', arquivo_ids: anexos.ids.slice(),
      classe_residuo: classe.value, destino: destino.value.trim() });
  } }]);
  if (v) await enfileirar('cac.comprovante', v, obra, 'Comprovante: ' + EVENTOS[r.tipo_evento] + ' de ' + fmtDia(r.dia), voltar);
}

async function corrigirValor({ obra, voltar }, d, r) {
  const valor = h('input', { inputmode: 'decimal', value: valorTxt(r.valor_unitario), 'data-teste': 'corrigir-valor' });
  const mot = h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'corrigir-motivo' });
  const prev = h('p', { class: 'total-pedido' });
  const calc = () => { const u = lerValor(valor.value); trocar(prev, 'Novo total: ', h('strong', {}, Number.isNaN(u) ? '—' : moeda(CacCalculo.total(r.quantidade, u, r.valor_permanencia)))); };
  valor.addEventListener('input', calc); calc();
  const v = await modal('Corrigir valor unitário', h('div', { class: 'form' },
    h('p', {}, `${EVENTOS[r.tipo_evento]} de ${dataHora(r.data_hora)} · ${r.quantidade} × ${moeda(r.valor_unitario)}` + (r.preco_id ? ` (tabela ${moeda(r.valor_tabela)})` : ' (sem preço na tabela)')),
    campo('Valor unitário (R$) *', valor), prev, campo('Motivo *', mot)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Corrigir', classe: 'btn-pri', fn: (f) => {
    const u = lerValor(valor.value);
    if (!(u > 0)) return toast('Informe um valor maior que zero.', 'erro');
    if (!mot.value.trim()) return toast('Informe o motivo.', 'erro');
    f({ retirada_id: r.id, valor_unitario: u, motivo: mot.value.trim() });
  } }]);
  if (v) await enfileirar('cac.valor.corrigir', v, obra, 'Valor corrigido: ' + EVENTOS[r.tipo_evento] + ' de ' + fmtDia(r.dia), voltar);
}

async function estornar({ obra, voltar }, d, r, med) {
  const mot = h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'estorno-motivo' });
  const texto = med ? `Este lançamento está na medição aprovada ${med.numero}. O estorno entra como lançamento negativo de ${moeda(-r.valor_total)} na próxima medição.`
    : (r.tipo_evento === 'SAIDA' ? 'A saída é cancelada e a caçamba volta a constar como na obra.' : 'O lançamento é cancelado e deixa de contar no gasto.');
  const v = await modal('Estornar lançamento', h('div', { class: 'form' }, h('p', {}, `${EVENTOS[r.tipo_evento]} de ${dataHora(r.data_hora)} · ${moeda(r.valor_total)}`),
    h('p', { class: 'aviso' }, texto), campo('Motivo *', mot)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Estornar', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('cac.estornar', { retirada_id: r.id, estorno_id: crypto.randomUUID(), motivo: v, _nome: nomeUsuario() }, obra,
    'Estorno: ' + EVENTOS[r.tipo_evento] + ' de ' + fmtDia(r.dia), voltar);
}
