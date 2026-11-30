/**
 * Contêineres — lista com busca e filtros, cadastro (um ou em lote, com documentos), ficha com o
 * aluguel e a memória de cálculo, e as ações do dia a dia (pedido de retirada, retirada, estorno,
 * reajuste, custos extras, situação do próprio, documentos e transferência entre obras).
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, normalizar, paginar, barraPaginas, selo } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { tirarFoto } from '../ferramentaria/comum.js';
import {
  dadosCont, cabecalhoCont, rotulo, rotuloContrato, seloSituacao, ativo, hoje, fmtDia, valorTxt, memoriaCalculo, abrirDocumento, lerArquivo, listaDocs,
  linhaTempo, ficha, moeda, lerValor, mensagemFila, pendente, retiradaAtrasada, diasUteis, SITUACOES, TIPOS_DOC, TIPOS_CUSTO, ENCERRADOS, ATIVOS_LOCADO, TAMANHOS
} from './comum.js';

const FILTROS = [['ativos', 'Ativos'], ['locados', 'Locados'], ['proprios', 'Próprios'], ['pedidos', 'Retirada pedida'], ['receber', 'A receber'],
  ['encerrados', 'Retirados e baixados'], ['todos', 'Todos']];
const nomeUsuario = () => auth.usuario?.nome || auth.usuario?.email || '';
const MAX_LOTE = 50;

/* ============================== lista ============================== */
export async function telaConteineresLista(raiz, ctx) {
  const { obra } = ctx;
  let filtro = FILTROS.some((f) => f[0] === ctx.params[0]) ? ctx.params[0] : 'ativos';
  let pagina = 1;
  const busca = h('input', { type: 'search', placeholder: 'Identificação, tipo, local ou locadora', 'aria-label': 'Buscar', 'data-teste': 'cont-busca' });
  const selTipo = h('select', { 'aria-label': 'Tipo' });
  const selContrato = h('select', { 'aria-label': 'Contrato' });
  const chips = h('div', { class: 'chips' });
  const lista = h('div');
  const desenhar = async () => {
    const d = await dadosCont(obra.id);
    const t = normalizar(busca.value);
    const recebendo = new Set(d.aReceber.map((x) => x.conteiner_id));
    const base = filtro === 'receber' ? d.conteineres.filter((c) => recebendo.has(c.id)) : d.daObra;
    const f = base.filter((c) => {
      if (filtro === 'ativos' && !ativo(c)) return false;
      if (filtro === 'locados' && !(c.posse === 'LOCADO' && ativo(c))) return false;
      if (filtro === 'proprios' && !(c.posse === 'PROPRIO' && ativo(c))) return false;
      if (filtro === 'pedidos' && c.situacao !== 'RETIRADA_PEDIDA') return false;
      if (filtro === 'encerrados' && ativo(c)) return false;
      if (selTipo.value && c.tipo_id !== selTipo.value) return false;
      if (selContrato.value && c.contrato_id !== selContrato.value) return false;
      return !t || normalizar(`${c.identificacao} ${d.nomeTipo(c)} ${c.local} ${d.nomeForn(c)} ${c.tamanho}`).includes(t);
    }).sort((a, b) => (a.identificacao || '').localeCompare(b.identificacao || '', 'pt-BR', { numeric: true }));
    trocar(chips, FILTROS.filter(([id]) => id !== 'receber' || d.aReceber.length).map(([id, n]) =>
      h('button', { class: 'chip' + (filtro === id ? ' chip-ativo' : ''), 'data-teste': 'filtro-' + id, onclick: () => { filtro = id; pagina = 1; desenhar(); } }, n)));
    const pg = paginar(f, pagina, 30);
    const total = f.filter((c) => c.posse === 'LOCADO' && ativo(c)).reduce((s, c) => s + Number(d.vigente(c) || 0), 0);
    trocar(lista, h('p', { class: 'ajuda' }, `${f.length} contêiner(es)` + (total ? ` · ${moeda(total)}/mês nos locados ativos` : '')),
      pg.itens.length ? h('ul', { class: 'lista-cards' }, pg.itens.map((c) => {
        const k = c.posse === 'LOCADO' ? d.custo(c) : null;
        const vig = d.vigente(c);
        const k2 = d.contrato(c.contrato_id);
        return h('li', {}, h('a', { class: 'item item-link', href: '#/conteineres/conteiner/' + c.id, 'data-teste': 'item-conteiner' },
          h('div', { class: 'item-principal' }, h('strong', {}, rotulo(c, d)),
            h('span', {}, c.posse === 'LOCADO'
              ? [d.nomeForn(c), k2 ? 'Contrato ' + k2.numero : '', vig ? moeda(vig) + '/mês' : ''].filter(Boolean).join(' · ')
              : ['Próprio', c.tamanho, c.local].filter(Boolean).join(' · ')),
            k ? h('small', {}, `Desde ${fmtDia(c.data_instalacao)} · ${k.dias_cobrados} dia(s) · aluguel ${moeda(k.total)}` +
              (c.situacao === 'RETIRADA_PEDIDA' ? ` · retirada pedida em ${fmtDia(c.retirada_pedida_em)}` : '')) :
              h('small', {}, [d.regional ? d.codObra(c.obra_id) : '', c.local].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, seloSituacao(c.situacao), retiradaAtrasada(c, d) ? selo('Retirada atrasada', 'erro') : null,
            c.posse === 'LOCADO' ? selo('Locado', 'info') : selo('Próprio', 'neutro'), pendente(c))));
      })) : vazio('Nenhum contêiner encontrado.', 'conteiner'),
      barraPaginas(pg, (p) => { pagina = p; desenhar(); }));
  };
  const d0 = await dadosCont(obra.id);
  trocar(selTipo, h('option', { value: '' }, 'Todos os tipos'), d0.tipos.filter((x) => x.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((x) => h('option', { value: x.id }, x.nome)));
  trocar(selContrato, h('option', { value: '' }, 'Todos os contratos'), d0.contratosObra().sort((a, b) => a.numero.localeCompare(b.numero, 'pt-BR')).map((k) => h('option', { value: k.id }, rotuloContrato(k, d0))));
  busca.addEventListener('input', () => { pagina = 1; desenhar(); });
  [selTipo, selContrato].forEach((x) => x.addEventListener('change', () => { pagina = 1; desenhar(); }));
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoCont('Contêineres', obra),
    h('div', { class: 'barra' }, h('label', { class: 'busca' }, icone('busca'), busca),
      !d0.regional && d0.pode('cont.cadastrar') ? h('a', { class: 'btn btn-pri', href: '#/conteineres/novo', 'data-teste': 'novo-conteiner' }, icone('mais'), 'Novo contêiner') : null),
    h('div', { class: 'filtros filtros-linha' }, campo('Tipo', selTipo), campo('Contrato', selContrato)),
    chips, lista));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== cadastro / edição ============================== */
/** Gera identificações em sequência: prefixo + número com 2 dígitos (SAN-01, SAN-02…). */
export function gerarIdentificacoes(prefixo, inicio, qtd) {
  const n0 = Number(inicio) || 1;
  const dig = Math.max(2, String(n0 + qtd - 1).length);
  return Array.from({ length: qtd }, (_, i) => String(prefixo || '').toUpperCase() + String(n0 + i).padStart(dig, '0'));
}

export async function formConteiner(raiz, { obra, navegar, params }, id) {
  const d = await dadosCont(obra.id);
  if (!d.pode('cont.cadastrar')) return navegar('/conteineres');
  const atual = id ? d.conteiner(id) : null;
  if (id && (!atual || atual.obra_id !== obra.id)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCont('Contêiner', obra), vazio('Contêiner não encontrado nesta obra.', 'busca')));
    return;
  }
  if (atual && (atual.versao === undefined || atual.versao === null)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCont('Editar contêiner', obra, null, '#/conteineres/conteiner/' + atual.id, 'Voltar'),
      vazio('Este contêiner ainda está aguardando sincronização. Edite depois que ele for enviado ao servidor.', 'sync')));
    return;
  }
  const contId = atual?.id || crypto.randomUUID();
  const podeValores = d.pode('cont.valores');
  let posse = atual?.posse || (params[0] === 'proprio' ? 'PROPRIO' : 'LOCADO');
  const inp = (name, extra = {}) => h('input', { name, ...extra });
  const tipos = d.tipos.filter((t) => t.ativo !== false || t.id === atual?.tipo_id).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const tipo = h('select', { name: 'tipo_id', 'data-teste': 'cont-tipo' }, h('option', { value: '' }, 'Escolha o tipo'),
    tipos.map((t) => h('option', { value: t.id, selected: atual?.tipo_id === t.id }, t.nome)));
  const tamanho = inp('tamanho', { maxlength: 20, list: 'cont-tamanhos', value: atual?.tamanho || '', placeholder: 'Ex.: 6 m', 'data-teste': 'cont-tamanho' });
  const listaTam = h('datalist', { id: 'cont-tamanhos' }, TAMANHOS.map((t) => h('option', { value: t })));
  tipo.addEventListener('change', () => { const t = d.tipo(tipo.value); if (t?.tamanho_padrao && !tamanho.value) tamanho.value = t.tamanho_padrao; });
  // identificação: um ou vários
  const qtd = inp('quantidade', { type: 'number', min: 1, max: MAX_LOTE, value: 1, inputmode: 'numeric', 'data-teste': 'cont-qtd', disabled: !!atual });
  const ident = inp('identificacao', { maxlength: 40, autocapitalize: 'characters', value: atual?.identificacao || '', 'data-teste': 'cont-ident', placeholder: 'Ex.: ESC-01' });
  const prefixo = inp('prefixo', { maxlength: 30, autocapitalize: 'characters', placeholder: 'Ex.: SAN-', 'data-teste': 'cont-prefixo' });
  const numIni = inp('inicio_num', { type: 'number', min: 0, value: 1, inputmode: 'numeric' });
  const idents = h('textarea', { rows: 4, 'data-teste': 'cont-idents', placeholder: 'Uma identificação por linha' });
  const gerar = () => { const n = Math.min(MAX_LOTE, Math.max(1, Number(qtd.value) || 1)); if (prefixo.value.trim()) idents.value = gerarIdentificacoes(prefixo.value.trim(), numIni.value, n).join('\n'); };
  [prefixo, numIni].forEach((x) => x.addEventListener('input', gerar));
  const blocoUm = h('div', {}, campo('Identificação *', ident, 'Número ou código pintado no contêiner. Único na obra.'));
  const blocoLote = h('div', { class: 'bloco-tipo' }, h('div', { class: 'form-2col' }, campo('Prefixo', prefixo), campo('Começar em', numIni)),
    campo('Identificações *', idents, 'Gere pela sequência ou digite uma por linha. Todas recebem os mesmos dados abaixo.'));
  const ajustarQtd = () => { const n = Number(qtd.value) || 1; blocoUm.hidden = n > 1; blocoLote.hidden = n <= 1; if (n > 1) gerar(); };
  qtd.addEventListener('input', ajustarQtd);
  // locado
  const contratos = d.contratosObra().filter((k) => k.ativo !== false || k.id === atual?.contrato_id).sort((a, b) => a.numero.localeCompare(b.numero, 'pt-BR'));
  const contrato = h('select', { name: 'contrato_id', 'data-teste': 'cont-contrato', disabled: atual && ENCERRADOS.includes(atual.situacao) },
    h('option', { value: '' }, 'Sem contrato cadastrado'), contratos.map((k) => h('option', { value: k.id, selected: atual?.contrato_id === k.id }, rotuloContrato(k, d))));
  if (!atual && contratos.length === 1) contrato.value = contratos[0].id;
  const forn = h('select', { name: 'fornecedor_id', 'data-teste': 'cont-fornecedor' });
  const desenharForn = (sel) => trocar(forn, h('option', { value: '' }, 'Escolha a locadora'),
    d.fornecedores.filter((f) => f.ativo !== false || f.id === sel).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((f) => h('option', { value: f.id, selected: f.id === sel }, f.nome)));
  desenharForn(atual?.fornecedor_id || '');
  const campoForn = h('div', { class: 'form-linha form-linha-acao' }, campo('Locadora *', forn),
    d.pode('cont.cadastros', '') ? h('div', { class: 'campo campo-botao' }, h('label', {}, ' '), h('button', { type: 'button', class: 'btn btn-sec', 'data-teste': 'nova-locadora', onclick: async () => {
      const f = await novaLocadora();
      if (f) { d.fornecedores.push(f); desenharForn(f.id); }
    } }, icone('mais'), 'Nova locadora')) : null);
  const ajustarContrato = () => { campoForn.hidden = !!contrato.value; };
  contrato.addEventListener('change', ajustarContrato);
  const instalacao = inp('data_instalacao', { type: 'date', max: hoje(), value: atual ? atual.data_instalacao || '' : hoje(), 'data-teste': 'cont-instalacao',
    disabled: atual && atual.posse === 'LOCADO' && !podeValores });
  const vMes = inp('valor_mensal', { inputmode: 'decimal', value: valorTxt(atual?.valor_mensal), disabled: !!atual, 'data-teste': 'cont-valor', placeholder: 'R$ por mês, cada contêiner' });
  const situacao = h('select', { name: 'situacao' }, ['INSTALADO', 'DISPONIVEL', 'MANUTENCAO'].map((s) => h('option', { value: s }, SITUACOES[s].nome)));
  const vCompra = inp('valor_compra', { inputmode: 'decimal', value: valorTxt(atual?.valor_compra), placeholder: 'R$ (opcional)', 'data-teste': 'cont-valor-compra' });
  const dCompra = inp('data_compra', { type: 'date', max: hoje(), value: atual?.data_compra || '' });
  const instProprio = inp('instalacao_proprio', { type: 'date', max: hoje(), value: atual?.data_instalacao || '' });
  const local = inp('local', { maxlength: 120, value: atual?.local || '', placeholder: 'Ex.: canteiro, bloco B' });
  const obs = h('textarea', { name: 'observacao', rows: 2, maxlength: 500 }, atual?.observacao || '');
  // documentos
  const docs = (atual?.doc_ids || []).slice();
  const areaDocs = h('div', { class: 'docs-lista' });
  const tipoDoc = h('select', { 'aria-label': 'Tipo do documento' }, Object.entries(TIPOS_DOC).filter(([k]) => !['FOTO_RETIRADA', 'FATURA'].includes(k)).map(([k, n]) => h('option', { value: k }, n)));
  const arqDoc = h('input', { type: 'file', accept: 'application/pdf,image/*', 'data-teste': 'cont-doc', hidden: true });
  const desenharDocs = () => {
    const nomes = Object.fromEntries(d.arquivos.map((a) => [a.id, a]));
    trocar(areaDocs, docs.map((x, i) => h('div', { class: 'doc-item' }, icone('lista'),
      h('button', { type: 'button', class: 'btn-link', onclick: () => abrirDocumento(x) }, (TIPOS_DOC[nomes[x]?.tipo] || 'Documento') + ' ' + (i + 1) + (nomes[x]?.nome ? ' · ' + nomes[x].nome : '')),
      h('button', { type: 'button', class: 'btn btn-link', onclick: () => { docs.splice(i, 1); desenharDocs(); } }, icone('fechar'), 'Remover'))),
    docs.length < 5 ? h('div', { class: 'form-linha form-linha-acao' }, tipoDoc, h('button', { type: 'button', class: 'btn btn-sec', onclick: () => arqDoc.click() }, icone('mais'), 'Anexar PDF ou foto')) :
      h('small', { class: 'ajuda' }, 'Limite de 5 documentos.'));
  };
  arqDoc.addEventListener('change', async () => {
    const a = await lerArquivo(arqDoc.files[0], { obraId: obra.id, conteinerId: contId, tipo: tipoDoc.value });
    arqDoc.value = '';
    if (a) { d.arquivos.push({ id: a.id, tipo: a.tipo, nome: a.nome }); docs.push(a.id); desenharDocs(); }
  });
  desenharDocs();

  const blocoLocado = h('div', { class: 'bloco-tipo' },
    campo('Contrato', contrato, contratos.length ? 'A locadora vem do contrato.' : h('span', {}, 'Nenhum contrato cadastrado nesta obra. ',
      d.pode('cont.contratos') ? h('a', { href: '#/conteineres/novo-contrato' }, 'Cadastrar contrato') : 'Peça ao Almoxarife ou ao Gestor para cadastrar.')),
    campoForn,
    h('div', { class: 'form-2col' }, campo('Data de instalação *', instalacao, atual && !podeValores ? 'Só o Almoxarife ou o Administrador alteram (muda o aluguel).' : 'Dia em que chegou na obra. O aluguel conta a partir dela.'),
      campo('Valor mensal (R$) *', vMes, atual ? 'Para mudar, use "Reajustar valor" na ficha.' : 'Valor de cada contêiner.')));
  const blocoProprio = h('div', { class: 'bloco-tipo' },
    h('div', { class: 'form-2col' }, campo('Valor de compra (R$)', vCompra), campo('Data de compra', dCompra)),
    h('div', { class: 'form-2col' }, campo('Instalado na obra em', instProprio, 'Opcional.'), atual ? null : campo('Situação inicial', situacao)));
  const chipsPosse = h('div', { class: 'chips', role: 'radiogroup' });
  const desenharPosse = () => {
    trocar(chipsPosse, [['LOCADO', 'Locado'], ['PROPRIO', 'Próprio']].map(([k, n]) => h('button', { type: 'button', class: 'chip' + (posse === k ? ' chip-ativo' : ''),
      role: 'radio', 'aria-checked': String(posse === k), disabled: !!atual && posse !== k, 'data-teste': 'posse-' + k.toLowerCase(),
      onclick: () => { posse = k; desenharPosse(); } }, n)));
    blocoLocado.hidden = posse !== 'LOCADO';
    blocoProprio.hidden = posse !== 'PROPRIO';
  };
  desenharPosse(); ajustarQtd(); ajustarContrato();

  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  const form = h('form', { class: 'form form-largo', 'data-teste': 'form-conteiner', onsubmit: async (e) => {
    e.preventDefault();
    trocar(msg);
    if (!tipo.value) return trocar(msg, 'Escolha o tipo do contêiner.');
    const n = atual ? 1 : Number(qtd.value) || 1;
    if (n < 1 || n > MAX_LOTE) return trocar(msg, `Quantidade entre 1 e ${MAX_LOTE}.`);
    const lista = n > 1 ? idents.value.split(/\r?\n/).map((x) => x.trim().toUpperCase()).filter(Boolean) : [ident.value.trim().toUpperCase()];
    if (!lista[0]) return trocar(msg, 'Informe a identificação.');
    if (n > 1 && lista.length !== n) return trocar(msg, `Informe ${n} identificações (há ${lista.length}).`);
    const repetida = lista.find((x, i) => lista.indexOf(x) !== i);
    if (repetida) return trocar(msg, `Identificação repetida: ${repetida}.`);
    const usada = lista.find((x) => d.conteineres.some((c) => c.id !== contId && c.obra_id === obra.id && String(c.identificacao).toUpperCase() === x));
    if (usada) return trocar(msg, `Já existe um contêiner com a identificação ${usada} nesta obra.`);
    const payload = { tipo_id: tipo.value, tamanho: tamanho.value.trim(), posse, local: local.value.trim(), observacao: obs.value.trim(), doc_ids: docs,
      _responsavel_nome: nomeUsuario() };
    if (n > 1) payload.itens = lista.map((x, i) => ({ id: i === 0 ? contId : crypto.randomUUID(), identificacao: x, valor_id: crypto.randomUUID() }));
    else Object.assign(payload, { id: contId, identificacao: lista[0], valor_id: crypto.randomUUID() });
    if (posse === 'LOCADO') {
      if (!contrato.value && !forn.value) return trocar(msg, 'Escolha o contrato ou a locadora.');
      if (!instalacao.value) return trocar(msg, 'Informe a data de instalação.');
      if (instalacao.value > hoje()) return trocar(msg, 'A data de instalação não pode ser no futuro.');
      const vm = lerValor(vMes.value);
      if (!atual && !(vm > 0)) return trocar(msg, 'Informe o valor mensal (maior que zero).');
      const k = d.contrato(contrato.value);
      if (k && instalacao.value < k.vigencia_inicio && !atual) toast('Atenção: instalação antes do início da vigência do contrato.', 'info');
      Object.assign(payload, { contrato_id: contrato.value, fornecedor_id: contrato.value ? '' : forn.value, data_instalacao: instalacao.value,
        valor_mensal: atual ? atual.valor_mensal : vm });
    } else {
      const vc = lerValor(vCompra.value);
      if (Number.isNaN(vc)) return trocar(msg, 'Valor de compra inválido.');
      Object.assign(payload, { valor_compra: vc, data_compra: dCompra.value, data_instalacao: instProprio.value, situacao: atual ? undefined : situacao.value });
    }
    await sync.enfileirar('cont.conteiner.salvar', payload, { obra_id: obra.id, versao_base: atual?.versao ?? null,
      descricao: (atual ? 'Contêiner alterado: ' : n > 1 ? `${n} contêineres cadastrados: ` : 'Contêiner cadastrado: ') + lista[0] + (n > 1 ? ' a ' + lista[n - 1] : '') });
    toast(mensagemFila(), 'ok');
    navegar(n > 1 ? '/conteineres/lista' : '/conteineres/conteiner/' + contId);
  } },
  campo('Posse *', chipsPosse),
  h('div', { class: 'form-2col' }, campo('Tipo *', tipo), campo('Tamanho', tamanho)), listaTam,
  atual ? null : campo('Quantidade', qtd, `Para cadastrar vários iguais de uma vez (até ${MAX_LOTE}).`),
  blocoUm, blocoLote,
  blocoLocado, blocoProprio,
  campo('Local na obra', local),
  campo('Observação', obs),
  h('div', { class: 'campo' }, h('label', {}, 'Documentos (nota de entrega, laudo, fotos)'), areaDocs, arqDoc),
  msg,
  h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-sec', href: atual ? '#/conteineres/conteiner/' + contId : '#/conteineres/lista' }, 'Cancelar'),
    h('button', { class: 'btn btn-pri', type: 'submit', 'data-teste': 'salvar-conteiner' }, atual ? 'Salvar alterações' : 'Cadastrar')));
  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoCont(atual ? 'Editar contêiner' : 'Novo contêiner', obra, null, '#/conteineres/lista', 'Contêineres'), form));
}

export async function novaLocadora() {
  const nome = h('input', { maxlength: 120, 'data-teste': 'locadora-nome' });
  const cnpj = h('input', { inputmode: 'numeric', maxlength: 18, placeholder: 'Opcional' });
  const contato = h('input', { maxlength: 120, placeholder: 'Opcional' });
  const tel = h('input', { inputmode: 'tel', maxlength: 30, placeholder: 'Opcional' });
  const v = await modal('Nova locadora', h('div', { class: 'form' }, campo('Nome *', nome), campo('CNPJ', cnpj), campo('Contato', contato), campo('Telefone', tel),
    h('p', { class: 'ajuda' }, 'O cadastro de locadoras é o mesmo da Ferramentaria e das Locações de Máquinas.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    if (!nome.value.trim()) return toast('Informe o nome.', 'erro');
    const dig = cnpj.value.replace(/\D/g, '');
    if (dig && dig.length !== 14) return toast('CNPJ deve ter 14 dígitos.', 'erro');
    f({ id: crypto.randomUUID(), nome: nome.value.trim(), cnpj: dig, contato: contato.value.trim(), telefone: tel.value.trim(), tipo: 'LOCADORA' });
  } }]);
  if (!v) return null;
  await sync.enfileirar('cont.fornecedor.salvar', v, { descricao: 'Locadora cadastrada: ' + v.nome });
  toast(mensagemFila(), 'ok');
  return { ...v, ativo: true };
}

/* ============================== ficha ============================== */
export async function telaConteiner(raiz, { obra, params, navegar }) {
  const id = params[0];
  const hist = h('div', {}, h('p', { class: 'carregando' }, navigator.onLine ? 'Carregando histórico…' : ''));
  let versaoHist = null;
  const carregarHist = () => {
    if (!navigator.onLine) { trocar(hist, h('p', { class: 'aviso' }, icone('nuvemOff'), 'O histórico completo precisa de internet.')); return; }
    chamar('cont.dossie', { id }).then((r) => {
      trocar(hist,
        r.anterior?.length || r.seguinte?.length ? h('p', { class: 'ajuda' },
          [...(r.anterior || []).map((x) => `Antes na obra ${x.obra} (${fmtDia(x.inicio)} a ${fmtDia(x.fim)}): ${moeda(x.total)}`),
            ...(r.seguinte || []).map((x) => `Depois na obra ${x.obra} desde ${fmtDia(x.inicio)}: ${moeda(x.total)}`)].join(' · ')) : null,
        linhaTempo(r.movimentacoes, moeda));
    }).catch((e) => trocar(hist, h('p', { class: 'ajuda' }, 'Histórico indisponível: ' + e.message)));
  };
  const desenhar = async () => {
    const d = await dadosCont(obra.id);
    const c = d.conteiner(id);
    if (!c) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCont('Contêiner', obra), vazio('Contêiner não encontrado no aparelho.', 'busca')));
    if (versaoHist !== c.versao) { versaoHist = c.versao; carregarHist(); }
    const daObra = c.obra_id === obra.id;
    const locado = c.posse === 'LOCADO';
    const k = locado ? d.custo(c) : null;
    const vig = d.vigente(c);
    const ct = d.contrato(c.contrato_id);
    const transf = d.transf.find((t) => t.id === c.transferencia_id && t.status === 'ENVIADA');
    const podeCad = daObra && d.pode('cont.cadastrar');
    const naoSinc = c.versao === undefined || c.versao === null;
    const b = (rot, teste, fn, cls = 'btn-sec', mostrar = true) => (mostrar ? h('button', { class: 'btn ' + cls, 'data-teste': teste, onclick: () => fn(d, c) }, rot) : null);
    const ctxA = { obra, voltar: desenhar, navegar };
    const custosC = d.custosDe(c.id);
    const totalExtras = custosC.filter((x) => x.ativo !== false).reduce((t, x) => t + Number(x.valor || 0), 0);
    const espera = c.retirada_pedida_em ? diasUteis(c.retirada_pedida_em, c.data_retirada || hoje()) : 0;
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoCont(rotulo(c, d), obra, h('div', { class: 'item-selos' }, seloSituacao(c.situacao), locado ? selo('Locado', 'info') : selo('Próprio', 'neutro'), pendente(c)), '#/conteineres/lista', 'Contêineres'),
      locado ? h('div', { class: 'indicadores' },
        h('div', { class: 'indicador ind-ok' }, h('span', { class: 'ind-rotulo' }, ENCERRADOS.includes(c.situacao) ? 'Aluguel total' : 'Aluguel acumulado'), h('strong', { 'data-teste': 'ficha-custo' }, moeda(k.total)),
          h('span', { class: 'ind-sub' }, `${k.dias_cobrados} dia(s) desde ${fmtDia(c.data_instalacao)}`)),
        vig ? h('div', { class: 'indicador' }, h('span', { class: 'ind-rotulo' }, 'Valor vigente'), h('strong', { 'data-teste': 'ficha-vigente' }, moeda(vig)), h('span', { class: 'ind-sub' }, 'por mês')) : null,
        totalExtras ? h('div', { class: 'indicador' }, h('span', { class: 'ind-rotulo' }, 'Custos extras'), h('strong', {}, moeda(totalExtras)), h('span', { class: 'ind-sub' }, 'fretes, limpeza, avarias…')) : null) : null,
      c.situacao === 'RETIRADA_PEDIDA' ? h('p', { class: 'aviso' + (retiradaAtrasada(c, d) ? ' aviso-erro' : '') }, icone('relogio'),
        `Retirada pedida em ${fmtDia(c.retirada_pedida_em)}` + (c.protocolo_retirada ? ` (protocolo ${c.protocolo_retirada})` : '') +
        ` · ${espera} dia(s) útil(eis) de espera. O aluguel continua contando até a retirada.`) : null,
      transf ? h('p', { class: 'aviso' }, icone('caminhao'), `Em transferência para a obra ${d.codObra(transf.obra_destino_id)} desde ${dataHora(transf.enviado_em)}.`) : null,
      ficha([
        ['Obra', d.codObra(c.obra_id)], ['Identificação', c.identificacao], ['Tipo', d.nomeTipo(c)], ['Tamanho', c.tamanho], ['Local na obra', c.local],
        locado ? ['Contrato', ct ? h('a', { href: '#/conteineres/contrato/' + ct.id }, rotuloContrato(ct)) : 'Sem contrato cadastrado'] : null,
        locado ? ['Locadora', d.nomeForn(c)] : null,
        ['Instalado em', c.data_instalacao ? fmtDia(c.data_instalacao) : ''],
        c.retirada_pedida_em ? ['Pedido de retirada', fmtDia(c.retirada_pedida_em) + (c.protocolo_retirada ? ' · protocolo ' + c.protocolo_retirada : '') + (c.pedido_retirada_por_nome ? ' · ' + c.pedido_retirada_por_nome : '')] : null,
        c.data_retirada ? [c.situacao === 'TRANSFERIDO' ? 'Encerrado nesta obra em' : 'Retirado em', fmtDia(c.data_retirada) + (c.retirado_por_nome ? ' · ' + c.retirado_por_nome : '') +
          (c.retirada_pedida_em && c.situacao === 'RETIRADO' ? ` · ${espera} dia(s) útil(eis) após o pedido` : '')] : null,
        c.nota_retirada ? ['Nota / romaneio da retirada', c.nota_retirada] : null,
        c.obs_retirada ? ['Observação da retirada', c.obs_retirada] : null,
        !locado ? ['Valor de compra', Number(c.valor_compra) > 0 ? moeda(c.valor_compra) + (c.data_compra ? ' em ' + fmtDia(c.data_compra) : '') : 'Não informado'] : null,
        c.lote_id ? ['Cadastro em lote', d.conteineres.filter((x) => x.lote_id === c.lote_id).map((x) => x.identificacao).sort().join(', ')] : null,
        ['Observação', c.observacao]
      ].filter(Boolean)),
      naoSinc ? h('p', { class: 'aviso' }, icone('sync'), 'Aguardando sincronização. As ações ficam disponíveis depois que o contêiner chegar ao servidor.') : h('div', { class: 'barra-botoes barra-acoes' },
        b('Pedir retirada', 'acao-pedir', (dd, cc) => pedirRetirada(ctxA, dd, cc), 'btn-sec', podeCad && locado && c.situacao === 'INSTALADO'),
        b('Registrar retirada', 'acao-retirada', (dd, cc) => registrarRetirada(ctxA, dd, cc), c.situacao === 'RETIRADA_PEDIDA' ? 'btn-pri' : 'btn-sec', podeCad && locado && ATIVOS_LOCADO.includes(c.situacao)),
        b('Cancelar pedido', 'acao-cancelar-pedido', (dd, cc) => cancelarPedido(ctxA, dd, cc), 'btn-sec', podeCad && c.situacao === 'RETIRADA_PEDIDA'),
        b('Reajustar valor', 'acao-valor', (dd, cc) => alterarValor(ctxA, dd, cc), 'btn-sec', daObra && locado && ATIVOS_LOCADO.includes(c.situacao) && d.pode('cont.valores')),
        b('Estornar retirada', 'acao-estornar', (dd, cc) => estornar(ctxA, dd, cc), 'btn-perigo', daObra && c.situacao === 'RETIRADO' && d.pode('cont.valores')),
        b('Mudar situação', 'acao-situacao', (dd, cc) => mudarSituacao(ctxA, dd, cc), 'btn-sec', podeCad && !locado && ['INSTALADO', 'DISPONIVEL', 'MANUTENCAO', 'BAIXADO'].includes(c.situacao)),
        b('Transferir', 'acao-transferir', (dd, cc) => transferir(ctxA, dd, cc), 'btn-sec', daObra && d.pode('cont.transferir') &&
          (locado ? c.situacao === 'INSTALADO' : ['INSTALADO', 'DISPONIVEL', 'MANUTENCAO'].includes(c.situacao))),
        transf && transf.obra_destino_id === obra.id && d.pode('cont.transferir') ? h('button', { class: 'btn btn-pri', 'data-teste': 'acao-receber', onclick: () => receber(ctxA, d, c, transf) }, 'Confirmar recebimento') : null,
        transf && transf.obra_origem_id === obra.id && d.pode('cont.transferir') ? h('button', { class: 'btn btn-perigo', onclick: () => cancelarTransf(ctxA, d, c, transf) }, 'Cancelar transferência') : null,
        b('Lançar custo extra', 'acao-custo', (dd, cc) => lancarCusto(ctxA, dd, { conteiner: cc }), 'btn-sec', podeCad),
        podeCad ? h('a', { class: 'btn btn-sec', href: '#/conteineres/editar/' + c.id, 'data-teste': 'editar-conteiner' }, icone('editar'), 'Editar') : null),
      locado ? [h('h2', { class: 'subtitulo' }, 'Memória de cálculo'), memoriaCalculo(k, moeda)] : null,
      locado && d.valoresDe(c.id).filter((v) => v.ativo !== false).length > 1 ? [h('h2', { class: 'subtitulo' }, 'Valores e reajustes'), h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta' },
        h('tr', {}, ['Vigência', 'Valor', 'Motivo'].map((x) => h('th', {}, x))),
        d.valoresDe(c.id).filter((v) => v.ativo !== false).sort((a, b2) => (a.vigencia_inicio < b2.vigencia_inicio ? -1 : 1)).map((v) => h('tr', {},
          h('td', {}, 'A partir de ' + fmtDia(v.vigencia_inicio)), h('td', {}, moeda(v.valor_mensal) + '/mês'), h('td', {}, v.motivo || '')))))] : null,
      h('h2', { class: 'subtitulo' }, 'Documentos'),
      listaDocs(c.doc_ids, d, podeCad && !naoSinc ? (x) => removerDoc(ctxA, c, x) : null),
      podeCad && !naoSinc && (c.doc_ids || []).length < 5 ? h('button', { class: 'btn btn-sec', 'data-teste': 'anexar-doc', onclick: () => anexarDoc(ctxA, c) }, icone('mais'), 'Anexar documento') : null,
      c.foto_retirada_id ? h('p', {}, h('button', { class: 'btn-link', onclick: () => abrirDocumento(c.foto_retirada_id) }, icone('camera'), 'Foto da retirada')) : null,
      custosC.length ? [h('h2', { class: 'subtitulo' }, 'Custos extras'), listaCustos(custosC, d, ctxA, daObra)] : null,
      h('h2', { class: 'subtitulo' }, 'Histórico'), hist));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

export function listaCustos(custos, d, ctxA, daObra) {
  return h('ul', { class: 'lista-cards' }, custos.map((x) => h('li', { class: 'item' },
    h('div', { class: 'item-principal' }, h('strong', {}, `${TIPOS_CUSTO[x.tipo] || x.tipo}: ${x.descricao}`),
      h('small', {}, [fmtDia(x.data), moeda(x.valor), x.nota ? 'Nota ' + x.nota : '', x.conteiner_id && d.conteiner(x.conteiner_id) ? d.conteiner(x.conteiner_id).identificacao : ''].filter(Boolean).join(' · '))),
    h('div', { class: 'item-selos' }, x.ativo === false ? selo('Cancelado', 'neutro') : null, pendente(x),
      x.doc_id ? h('button', { class: 'btn btn-link', onclick: () => abrirDocumento(x.doc_id) }, 'Nota') : null,
      x.ativo !== false && daObra && d.pode('cont.valores') && x.versao !== undefined ? h('button', { class: 'btn btn-link', onclick: () => cancelarCusto(ctxA, x) }, 'Cancelar') : null))));
}

/* ============================== ações ============================== */
async function enfileirar(tipo, payload, obra, descricao, voltar) {
  await sync.enfileirar(tipo, payload, { obra_id: obra.id, descricao });
  toast(mensagemFila(), 'ok');
  voltar();
}

async function pedirRetirada({ obra, voltar }, d, c) {
  const data = h('input', { type: 'date', min: c.data_instalacao, max: hoje(), value: hoje(), 'data-teste': 'pedido-data' });
  const prot = h('input', { maxlength: 60, placeholder: 'Opcional', 'data-teste': 'pedido-protocolo' });
  const obs = h('textarea', { rows: 2, maxlength: 500 });
  const v = await modal('Pedir retirada', h('div', { class: 'form' }, h('p', {}, rotulo(c, d) + ' · ' + d.nomeForn(c)),
    campo('Data do pedido à locadora *', data), campo('Protocolo ou nº do chamado', prot), campo('Observação', obs),
    h('p', { class: 'ajuda' }, `O aluguel continua contando até a retirada física. Se a locadora não retirar em ${d.diasRetirada} dia(s) útil(eis), o Almoxarife e o Gestor recebem aviso por e-mail.`)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Registrar pedido', classe: 'btn-pri', fn: (f) => {
    if (!data.value || data.value > hoje() || data.value < c.data_instalacao) return toast('Data inválida.', 'erro');
    f({ conteiner_id: c.id, data: data.value, protocolo: prot.value.trim(), observacao: obs.value.trim(), _nome: nomeUsuario() });
  } }]);
  if (v) await enfileirar('cont.retirada.pedir', v, obra, 'Pedido de retirada: ' + c.identificacao, voltar);
}

async function cancelarPedido({ obra, voltar }, d, c) {
  const mot = h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'cancelar-pedido-motivo' });
  const v = await modal('Cancelar pedido de retirada', h('div', { class: 'form' }, h('p', {}, rotulo(c, d) + ' volta a ficar instalado.'), campo('Motivo *', mot)),
    [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar pedido', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('cont.retirada.cancelar', { conteiner_id: c.id, motivo: v }, obra, 'Pedido de retirada cancelado: ' + c.identificacao, voltar);
}

async function registrarRetirada({ obra, voltar }, d, c) {
  const min = c.retirada_pedida_em || c.data_instalacao;
  const data = h('input', { type: 'date', min, max: hoje(), value: hoje(), 'data-teste': 'retirada-data' });
  const nota = h('input', { maxlength: 60, placeholder: 'Opcional', 'data-teste': 'retirada-nota' });
  const obs = h('textarea', { rows: 2, maxlength: 500 });
  const prev = h('p', { class: 'total-pedido' });
  let foto = null;
  const areaFoto = h('div');
  const desenharFoto = () => trocar(areaFoto, foto ? h('p', { class: 'aviso aviso-ok' }, icone('ok'), 'Foto registrada.') :
    h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => {
      try { const f = await tirarFoto({ tipo: 'FOTO_RETIRADA', obraId: obra.id, carimbo: 'Retirada · ' + c.identificacao, extra: { acao: 'cont.arq.enviar', conteiner_id: c.id } }); if (f) { foto = f.id; desenharFoto(); } } catch (e) { /* já avisado */ }
    } }, icone('camera'), 'Tirar foto (opcional)'));
  desenharFoto();
  const calc = () => { if (data.value) { const k = d.custo({ ...c, data_retirada: data.value }, data.value); trocar(prev, 'Aluguel total: ', h('strong', { 'data-teste': 'retirada-custo' }, moeda(k.total)), ` (${k.dias_cobrados} dia(s))`); } };
  data.addEventListener('change', calc); calc();
  const v = await modal('Registrar retirada', h('div', { class: 'form' }, h('p', {}, rotulo(c, d) + ' · ' + d.nomeForn(c)),
    campo('Data da retirada física *', data, c.retirada_pedida_em ? 'Pedido feito em ' + fmtDia(c.retirada_pedida_em) + '.' : 'Dia em que a locadora levou o contêiner.'), prev,
    campo('Nota ou romaneio', nota), h('div', { class: 'campo' }, h('label', {}, 'Foto'), areaFoto), campo('Observação', obs)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Confirmar retirada', classe: 'btn-pri', fn: (f) => {
    if (!data.value) return toast('Informe a data da retirada.', 'erro');
    if (data.value > hoje()) return toast('A retirada não pode ser no futuro.', 'erro');
    if (data.value < min) return toast(c.retirada_pedida_em ? 'A retirada não pode ser antes do pedido.' : 'A retirada não pode ser antes da instalação.', 'erro');
    f({ conteiner_id: c.id, data_retirada: data.value, nota: nota.value.trim(), foto_id: foto || '', observacao: obs.value.trim(), _nome: nomeUsuario() });
  } }]);
  if (v) await enfileirar('cont.retirada.registrar', v, obra, 'Retirada: ' + c.identificacao, voltar);
}

async function estornar({ obra, voltar }, d, c) {
  const mot = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'estorno-motivo' });
  const v = await modal('Estornar retirada', h('div', { class: 'form' },
    h('p', {}, `${rotulo(c, d)} volta a ficar ${c.retirada_pedida_em ? 'com retirada pedida' : 'instalado'} e o aluguel volta a correr.`), campo('Motivo *', mot)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Estornar', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('cont.retirada.estornar', { conteiner_id: c.id, motivo: v }, obra, 'Estorno de retirada: ' + c.identificacao, voltar);
}

async function alterarValor({ obra, voltar }, d, c) {
  const vig = d.vigente(c);
  const data = h('input', { type: 'date', min: c.data_instalacao, value: hoje(), 'data-teste': 'valor-vigencia' });
  const vm = h('input', { inputmode: 'decimal', value: valorTxt(vig), 'data-teste': 'valor-mensal' });
  const mot = h('input', { maxlength: 300, placeholder: 'Ex.: reajuste anual pelo IPCA', 'data-teste': 'valor-motivo' });
  const v = await modal('Reajustar valor', h('div', { class: 'form' },
    h('p', {}, rotulo(c, d) + ' · vigente: ' + (vig ? moeda(vig) + '/mês' : '—')),
    campo('Vale a partir de *', data, 'O passado não muda: cada valor vale no seu período.'), campo('Novo valor mensal (R$) *', vm), campo('Motivo *', mot),
    h('p', { class: 'ajuda' }, 'Para reajustar todos os contêineres de um contrato de uma vez, use "Reajuste em grupo" no contrato.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    const m1 = lerValor(vm.value);
    if (!data.value || data.value < c.data_instalacao) return toast('A vigência não pode ser anterior à instalação.', 'erro');
    if (!(m1 > 0)) return toast('Informe o valor mensal.', 'erro');
    if (!mot.value.trim()) return toast('Informe o motivo.', 'erro');
    f({ id: crypto.randomUUID(), conteiner_id: c.id, vigencia_inicio: data.value, valor_mensal: m1, motivo: mot.value.trim() });
  } }]);
  if (v) await enfileirar('cont.valor.alterar', v, obra, 'Reajuste: ' + c.identificacao, voltar);
}

async function mudarSituacao({ obra, voltar }, d, c) {
  const sel = h('select', { 'data-teste': 'situacao-nova' }, ['INSTALADO', 'DISPONIVEL', 'MANUTENCAO', 'BAIXADO'].filter((s) => s !== c.situacao).map((s) => h('option', { value: s }, SITUACOES[s].nome)));
  const mot = h('textarea', { rows: 2, maxlength: 500 });
  const v = await modal('Mudar situação', h('div', { class: 'form' }, h('p', {}, rotulo(c, d) + ' · ' + SITUACOES[c.situacao].nome), campo('Nova situação', sel), campo('Motivo', mot, 'Obrigatório para manutenção e baixa.')),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
      if ((sel.value === 'BAIXADO' || sel.value === 'MANUTENCAO' || c.situacao === 'BAIXADO') && !mot.value.trim()) return toast('Informe o motivo.', 'erro');
      f({ conteiner_id: c.id, situacao: sel.value, motivo: mot.value.trim() });
    } }]);
  if (v) await enfileirar('cont.situacao', v, obra, 'Situação: ' + c.identificacao, voltar);
}

async function transferir({ obra, voltar }, d, c) {
  const obras = Object.values(d.obrasL).filter((o) => o.ativo !== false && o.id !== obra.id).sort((a, b) => a.codigo.localeCompare(b.codigo));
  const dest = h('select', { 'data-teste': 'transf-destino' }, h('option', { value: '' }, 'Escolha'), obras.map((o) => h('option', { value: o.id }, o.codigo + (o.nome ? ' – ' + o.nome : ''))));
  const data = h('input', { type: 'date', min: c.data_instalacao, max: hoje(), value: hoje() });
  const ident = h('input', { maxlength: 40, value: c.identificacao, autocapitalize: 'characters' });
  const mot = h('textarea', { rows: 2, maxlength: 500 });
  const locado = c.posse === 'LOCADO';
  const v = await modal('Transferir para outra obra', h('div', { class: 'form' }, h('p', {}, rotulo(c, d)),
    campo('Obra de destino *', dest),
    locado ? [campo('Último dia nesta obra *', data, 'O aluguel fica nesta obra até esse dia e passa para a obra de destino no dia seguinte, com o mesmo contrato e valor.'),
      campo('Identificação no destino', ident, 'Pode manter a mesma.')] :
      h('p', { class: 'ajuda' }, 'A obra de destino confirma o recebimento no aplicativo.'),
    campo('Observação', mot)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Transferir', classe: 'btn-pri', fn: (f) => {
    if (!dest.value) return toast('Escolha a obra de destino.', 'erro');
    if (locado && (!data.value || data.value > hoje() || data.value < c.data_instalacao)) return toast('Data inválida.', 'erro');
    f({ id: crypto.randomUUID(), conteiner_id: c.id, obra_destino_id: dest.value, data: locado ? data.value : '', motivo: mot.value.trim(),
      novo_conteiner_id: locado ? crypto.randomUUID() : '', nova_identificacao: locado ? ident.value.trim().toUpperCase() : '' });
  } }]);
  if (v) await enfileirar('cont.transferir', v, obra, 'Transferência: ' + c.identificacao, voltar);
}

async function receber({ obra, voltar }, d, c, t) {
  const conflito = d.conteineres.find((x) => x.id !== c.id && x.obra_id === obra.id && String(x.identificacao).toUpperCase() === String(c.identificacao).toUpperCase());
  const ident = h('input', { maxlength: 40, value: conflito ? '' : c.identificacao, autocapitalize: 'characters' });
  const v = await modal('Confirmar recebimento', h('div', { class: 'form' }, h('p', {}, `${rotulo(c, d)} enviado pela obra ${d.codObra(t.obra_origem_id)}.`),
    campo('Identificação nesta obra *', ident, conflito ? `A identificação ${c.identificacao} já existe nesta obra: informe outra.` : 'Pode manter a mesma.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Confirmar', classe: 'btn-pri', fn: (f) => (ident.value.trim() ? f(ident.value.trim().toUpperCase()) : toast('Informe a identificação.', 'erro')) }]);
  if (v) await enfileirar('cont.receber', { transferencia_id: t.id, nova_identificacao: v }, obra, 'Recebimento: ' + c.identificacao, voltar);
}

async function cancelarTransf({ obra, voltar }, d, c, t) {
  const mot = h('textarea', { rows: 2, maxlength: 500 });
  const v = await modal('Cancelar transferência', h('div', { class: 'form' }, campo('Motivo *', mot)),
    [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar transferência', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('cont.transferencia.cancelar', { transferencia_id: t.id, motivo: v }, obra, 'Transferência cancelada: ' + c.identificacao, voltar);
}

/** Custo extra de um contêiner ou de um contrato (frete, mobilização, limpeza, avaria…). */
export async function lancarCusto({ obra, voltar }, d, { conteiner = null, contrato = null }) {
  const tipo = h('select', { 'data-teste': 'custo-tipo' }, Object.entries(TIPOS_CUSTO).map(([k, n]) => h('option', { value: k }, n)));
  const data = h('input', { type: 'date', max: hoje(), value: hoje(), 'data-teste': 'custo-data' });
  const desc = h('input', { maxlength: 300, placeholder: 'Ex.: frete de entrega de 3 contêineres', 'data-teste': 'custo-descricao' });
  const valor = h('input', { inputmode: 'decimal', 'data-teste': 'custo-valor' });
  const nota = h('input', { maxlength: 60, placeholder: 'Opcional' });
  const arq = h('input', { type: 'file', accept: 'application/pdf,image/*' });
  const v = await modal('Lançar custo extra', h('div', { class: 'form' },
    h('p', {}, conteiner ? rotulo(conteiner, d) : rotuloContrato(contrato, d)),
    h('div', { class: 'form-2col' }, campo('Tipo', tipo), campo('Data *', data)),
    campo('Descrição', desc), h('div', { class: 'form-2col' }, campo('Valor (R$) *', valor), campo('Nota fiscal', nota)), campo('Nota em PDF ou foto', arq),
    h('p', { class: 'ajuda' }, 'Entra no gasto do mês do contrato e na conferência da fatura.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Lançar', classe: 'btn-pri', fn: (f) => {
    const vv = lerValor(valor.value);
    if (!data.value || data.value > hoje()) return toast('Data inválida.', 'erro');
    if (!(vv > 0)) return toast('Informe o valor.', 'erro');
    f({ id: crypto.randomUUID(), conteiner_id: conteiner ? conteiner.id : '', contrato_id: contrato ? contrato.id : '', tipo: tipo.value, data: data.value,
      descricao: desc.value.trim(), valor: vv, nota: nota.value.trim(), _nome: nomeUsuario(), _arq: arq.files[0] || null });
  } }]);
  if (!v) return;
  if (v._arq) {
    const a = await lerArquivo(v._arq, { obraId: obra.id, conteinerId: v.conteiner_id, contratoId: v.contrato_id, tipo: 'NOTA' });
    if (!a) return;
    v.doc_id = a.id;
  }
  delete v._arq;
  await enfileirar('cont.custo.lancar', v, obra, 'Custo extra: ' + (conteiner ? conteiner.identificacao : 'contrato ' + contrato.numero), voltar);
}

export async function cancelarCusto({ obra, voltar }, x) {
  const mot = h('input', { maxlength: 300 });
  const v = await modal('Cancelar custo', h('div', { class: 'form' }, h('p', {}, `${x.descricao} · ${moeda(x.valor)}`), campo('Motivo *', mot)),
    [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar custo', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('cont.custo.cancelar', { id: x.id, motivo: v }, obra, 'Custo cancelado', voltar);
}

async function anexarDoc({ obra, voltar }, c) {
  const tipo = h('select', {}, Object.entries(TIPOS_DOC).filter(([k]) => !['FOTO_RETIRADA', 'FATURA'].includes(k)).map(([k, n]) => h('option', { value: k }, n)));
  const arq = h('input', { type: 'file', accept: 'application/pdf,image/*', 'data-teste': 'anexo-arquivo' });
  const v = await modal('Anexar documento', h('div', { class: 'form' }, campo('Tipo', tipo), campo('Arquivo (PDF ou foto, até 5 MB)', arq)),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Anexar', classe: 'btn-pri', fn: (f) => (arq.files[0] ? f({ file: arq.files[0], tipo: tipo.value }) : toast('Escolha o arquivo.', 'erro')) }]);
  if (!v) return;
  const a = await lerArquivo(v.file, { obraId: obra.id, conteinerId: c.id, tipo: v.tipo });
  if (a) await enfileirar('cont.documento.anexar', { conteiner_id: c.id, arquivo_id: a.id }, obra, 'Documento anexado: ' + c.identificacao, voltar);
}

async function removerDoc({ obra, voltar }, c, arqId) {
  const mot = h('input', { maxlength: 300 });
  const v = await modal('Retirar documento', h('div', { class: 'form' }, h('p', {}, 'O arquivo continua guardado no Drive; só deixa de aparecer no contêiner.'), campo('Motivo *', mot)),
    [{ texto: 'Voltar', valor: null }, { texto: 'Retirar', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('cont.documento.remover', { conteiner_id: c.id, arquivo_id: arqId, motivo: v }, obra, 'Documento retirado: ' + c.identificacao, voltar);
}
