/**
 * Locações — máquinas: lista com busca e filtros, cadastro (com documentos), dossiê com o custo
 * e a memória de cálculo, e as ações do dia a dia (parar, retomar, prorrogar previsão, reajustar,
 * devolver, estornar, conserto, situação da própria, documentos e transferência entre obras).
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, normalizar, paginar, barraPaginas, selo, confirmar } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { tirarFoto } from '../ferramentaria/comum.js';
import {
  dadosLoc, cabecalhoLoc, rotulo, seloSituacao, ativa, hoje, fmtDia, valorTxt, motivosParada, memoriaCalculo, abrirDocumento, lerArquivo,
  linhaTempo, ficha, moeda, lerValor, mensagemFila, pendente, SITUACOES, TIPOS_DOC, TIPOS_CUSTO, ENCERRADAS, LocCalculo
} from './comum.js';

const FILTROS = [['ativas', 'Ativas'], ['locadas', 'Locadas'], ['proprias', 'Próprias'], ['paradas', 'Paradas'], ['receber', 'A receber'], ['encerradas', 'Devolvidas e baixadas'], ['todas', 'Todas']];
const nomeUsuario = () => auth.usuario?.nome || auth.usuario?.email || '';
const paraIsoLocal = (v) => (v ? new Date(v).toISOString() : '');
const agoraLocalInput = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

/* ============================== lista ============================== */
export async function telaMaquinas(raiz, ctx) {
  const { obra } = ctx;
  let filtro = FILTROS.some((f) => f[0] === ctx.params[0]) ? ctx.params[0] : 'ativas';
  let pagina = 1;
  const busca = h('input', { type: 'search', placeholder: 'Código, descrição, patrimônio ou locadora', 'aria-label': 'Buscar', 'data-teste': 'maq-busca' });
  const selCat = h('select', { 'aria-label': 'Categoria' });
  const selForn = h('select', { 'aria-label': 'Locadora' });
  const chips = h('div', { class: 'chips' });
  const lista = h('div');
  const desenhar = async () => {
    const d = await dadosLoc(obra.id);
    const t = normalizar(busca.value);
    const recebendo = new Set(d.aReceber.map((x) => x.maquina_id));
    const base = filtro === 'receber' ? d.maquinas.filter((m) => recebendo.has(m.id)) : d.daObra;
    const f = base.filter((m) => {
      if (filtro === 'ativas' && !ativa(m)) return false;
      if (filtro === 'locadas' && !(m.tipo === 'LOCADA' && ativa(m))) return false;
      if (filtro === 'proprias' && !(m.tipo === 'PROPRIA' && ativa(m))) return false;
      if (filtro === 'paradas' && m.situacao !== 'PARADA') return false;
      if (filtro === 'encerradas' && ativa(m)) return false;
      if (selCat.value && m.categoria_id !== selCat.value) return false;
      if (selForn.value && m.fornecedor_id !== selForn.value) return false;
      return !t || normalizar(`${m.codigo} ${m.descricao} ${m.patrimonio} ${d.nomeForn(m)} ${m.marca} ${m.modelo}`).includes(t);
    }).sort((a, b) => (a.codigo || '').localeCompare(b.codigo || '', 'pt-BR'));
    trocar(chips, FILTROS.filter(([id]) => id !== 'receber' || d.aReceber.length).map(([id, n]) =>
      h('button', { class: 'chip' + (filtro === id ? ' chip-ativo' : ''), 'data-teste': 'filtro-' + id, onclick: () => { filtro = id; pagina = 1; desenhar(); } }, n)));
    const pg = paginar(f, pagina, 30);
    trocar(lista, h('p', { class: 'ajuda' }, `${f.length} máquina(s)`),
      pg.itens.length ? h('ul', { class: 'lista-cards' }, pg.itens.map((m) => {
        const c = m.tipo === 'LOCADA' ? d.custo(m) : null;
        const vig = d.vigente(m);
        return h('li', {}, h('a', { class: 'item item-link', href: '#/locacoes/maquina/' + m.id, 'data-teste': 'item-maquina' },
          h('div', { class: 'item-principal' }, h('strong', {}, rotulo(m)),
            h('span', {}, m.tipo === 'LOCADA'
              ? [d.nomeForn(m), vig ? (vig.modalidade === 'MENSAL' ? moeda(vig.valor_mensal) + '/mês' : moeda(vig.valor_diario) + '/dia') : ''].filter(Boolean).join(' · ')
              : ['Própria', d.nomeCat(m), m.patrimonio].filter(Boolean).join(' · ')),
            c ? h('small', {}, `Desde ${fmtDia(m.data_inicio)} · ${c.dias_cobrados} dia(s) · custo ${moeda(c.total)}`) :
              h('small', {}, d.regional ? d.codObra(m.obra_id) : (m.patrimonio ? 'Patrimônio ' + m.patrimonio : ''))),
          h('div', { class: 'item-selos' }, seloSituacao(m.situacao), m.tipo === 'LOCADA' ? selo('Locada', 'info') : selo('Própria', 'neutro'), pendente(m))));
      })) : vazio('Nenhuma máquina encontrada.', 'maquina'),
      barraPaginas(pg, (p) => { pagina = p; desenhar(); }));
  };
  const d0 = await dadosLoc(obra.id);
  trocar(selCat, h('option', { value: '' }, 'Todas as categorias'), d0.categorias.filter((c) => c.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((c) => h('option', { value: c.id }, c.nome)));
  const fornUsados = new Set(d0.daObra.map((m) => m.fornecedor_id).filter(Boolean));
  trocar(selForn, h('option', { value: '' }, 'Todas as locadoras'), d0.fornecedores.filter((f) => fornUsados.has(f.id)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((f) => h('option', { value: f.id }, f.nome)));
  [busca].forEach((x) => x.addEventListener('input', () => { pagina = 1; desenhar(); }));
  [selCat, selForn].forEach((x) => x.addEventListener('change', () => { pagina = 1; desenhar(); }));
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoLoc('Máquinas', obra),
    h('div', { class: 'barra' }, h('label', { class: 'busca' }, icone('busca'), busca),
      !d0.regional && d0.pode('loc.cadastrar') ? h('a', { class: 'btn btn-pri', href: '#/locacoes/nova', 'data-teste': 'nova-maquina' }, icone('mais'), 'Nova máquina') : null),
    h('div', { class: 'filtros filtros-linha' }, campo('Categoria', selCat), campo('Locadora', selForn)),
    chips, lista));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== cadastro / edição ============================== */
export async function formMaquina(raiz, { obra, navegar, params }, id) {
  const d = await dadosLoc(obra.id);
  if (!d.pode('loc.cadastrar')) return navegar('/locacoes');
  const atual = id ? d.maquina(id) : null;
  if (id && (!atual || atual.obra_id !== obra.id)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoLoc('Máquina', obra), vazio('Máquina não encontrada nesta obra.', 'busca')));
    return;
  }
  if (atual && (atual.versao === undefined || atual.versao === null)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoLoc('Editar máquina', obra, null, '#/locacoes/maquina/' + atual.id, 'Voltar'),
      vazio('Esta máquina ainda está aguardando sincronização. Edite depois que ela for enviada ao servidor.', 'sync')));
    return;
  }
  const maqId = atual?.id || crypto.randomUUID();
  const podeValores = d.pode('loc.valores');
  let tipoAtual = atual?.tipo || (params[0] === 'propria' ? 'PROPRIA' : 'LOCADA');
  const inp = (name, extra = {}) => h('input', { name, ...extra });
  const codigo = inp('codigo', { required: true, maxlength: 30, autocapitalize: 'characters', value: atual?.codigo || '', 'data-teste': 'maq-codigo' });
  const descricao = inp('descricao', { required: true, maxlength: 150, value: atual?.descricao || '', 'data-teste': 'maq-descricao', placeholder: 'Ex.: Retroescavadeira 4x4' });
  const categoria = h('select', { name: 'categoria_id', 'data-teste': 'maq-categoria' }, h('option', { value: '' }, 'Sem categoria'),
    d.categorias.filter((c) => c.ativo !== false || c.id === atual?.categoria_id).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      .map((c) => h('option', { value: c.id, selected: atual?.categoria_id === c.id }, c.nome)));
  const marca = inp('marca', { maxlength: 60, value: atual?.marca || '' });
  const modelo = inp('modelo', { maxlength: 60, value: atual?.modelo || '' });
  const serie = inp('numero_serie', { maxlength: 60, value: atual?.numero_serie || '' });
  const patrimonio = inp('patrimonio', { maxlength: 40, autocapitalize: 'characters', value: atual?.patrimonio || '', 'data-teste': 'maq-patrimonio' });
  const tipo = h('div', { class: 'chips', role: 'radiogroup' });
  const forn = h('select', { name: 'fornecedor_id', 'data-teste': 'maq-fornecedor' });
  const desenharForn = (sel) => trocar(forn, h('option', { value: '' }, 'Escolha a locadora'),
    d.fornecedores.filter((f) => f.ativo !== false || f.id === sel).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((f) => h('option', { value: f.id, selected: f.id === sel }, f.nome)));
  desenharForn(atual?.fornecedor_id || '');
  const contrato = inp('contrato', { maxlength: 60, value: atual?.contrato || '' });
  const inicio = inp('data_inicio', { type: 'date', max: hoje(), value: atual?.data_inicio || (atual ? '' : hoje()), 'data-teste': 'maq-inicio',
    disabled: atual && atual.tipo === 'LOCADA' && !podeValores });
  const modalidade = h('select', { name: 'modalidade', disabled: !!atual, 'data-teste': 'maq-modalidade' },
    h('option', { value: 'DIARIA', selected: atual?.modalidade === 'DIARIA' }, 'Diária'), h('option', { value: 'MENSAL', selected: atual?.modalidade === 'MENSAL' }, 'Mensal'));
  const vDia = inp('valor_diario', { inputmode: 'decimal', value: valorTxt(atual?.valor_diario), disabled: !!atual, 'data-teste': 'maq-valor-diario', placeholder: 'R$ por dia' });
  const vMes = inp('valor_mensal', { inputmode: 'decimal', value: valorTxt(atual?.valor_mensal), disabled: !!atual, 'data-teste': 'maq-valor-mensal', placeholder: 'R$ por mês' });
  const previsao = inp('previsao_devolucao', { type: 'date', value: atual?.previsao_devolucao || '' });
  const situacao = h('select', { name: 'situacao' }, ['DISPONIVEL', 'EM_OPERACAO', 'MANUTENCAO'].map((s) => h('option', { value: s }, SITUACOES[s].nome)));
  const vCompra = inp('valor_compra', { inputmode: 'decimal', value: valorTxt(atual?.valor_compra), placeholder: 'R$ (opcional)', 'data-teste': 'maq-valor-compra' });
  const dCompra = inp('data_compra', { type: 'date', max: hoje(), value: atual?.data_compra || '' });
  const equipamentos = d.equipamentos.filter((e) => e.obra_id === obra.id && e.ativo !== false);
  const equip = h('select', { name: 'equipamento_ferr_id' }, h('option', { value: '' }, 'Sem vínculo'),
    equipamentos.sort((a, b) => String(a.patrimonio || a.codigo).localeCompare(String(b.patrimonio || b.codigo), 'pt-BR'))
      .map((e) => h('option', { value: e.id, selected: atual?.equipamento_ferr_id === e.id }, [e.patrimonio, e.codigo, e.descricao].filter(Boolean).join(' – '))));
  patrimonio.addEventListener('change', () => {
    const p = patrimonio.value.trim().toUpperCase();
    const e = p && equipamentos.find((x) => String(x.patrimonio || '').toUpperCase() === p);
    if (e && !equip.value) { equip.value = e.id; toast('Vinculada ao equipamento da Ferramentaria de mesmo patrimônio.', 'info'); }
  });
  const obs = h('textarea', { name: 'observacao', rows: 2, maxlength: 500 }, atual?.observacao || '');
  let docs = (atual?.doc_ids || []).slice();
  const areaDocs = h('div', { class: 'docs-lista' });
  const tipoDoc = h('select', { 'aria-label': 'Tipo do documento' }, Object.entries(TIPOS_DOC).filter(([k]) => k !== 'FOTO_DEVOLUCAO').map(([k, n]) => h('option', { value: k }, n)));
  const arqDoc = h('input', { type: 'file', accept: 'application/pdf,image/*', 'data-teste': 'maq-doc', hidden: true });
  const desenharDocs = async () => {
    const nomes = Object.fromEntries(d.arquivos.map((a) => [a.id, a]));
    trocar(areaDocs, docs.map((id, i) => h('div', { class: 'doc-item' }, icone('lista'),
      h('button', { type: 'button', class: 'btn-link', onclick: () => abrirDocumento(id) }, (TIPOS_DOC[nomes[id]?.tipo] || 'Documento') + ' ' + (i + 1) + (nomes[id]?.nome ? ' · ' + nomes[id].nome : '')),
      h('button', { type: 'button', class: 'btn btn-link', onclick: () => { docs.splice(i, 1); desenharDocs(); } }, icone('fechar'), 'Remover'))),
    docs.length < 5 ? h('div', { class: 'form-linha form-linha-acao' }, tipoDoc, h('button', { type: 'button', class: 'btn btn-sec', onclick: () => arqDoc.click() }, icone('mais'), 'Anexar PDF ou foto')) :
      h('small', { class: 'ajuda' }, 'Limite de 5 documentos.'));
  };
  arqDoc.addEventListener('change', async () => {
    const a = await lerArquivo(arqDoc.files[0], { obraId: obra.id, maquinaId: maqId, tipo: tipoDoc.value });
    arqDoc.value = '';
    if (a) { d.arquivos.push({ id: a.id, tipo: a.tipo, nome: a.nome }); docs.push(a.id); desenharDocs(); }
  });
  desenharDocs();

  const blocoLocada = h('div', { class: 'bloco-tipo' },
    h('div', { class: 'form-linha form-linha-acao' }, campo('Locadora *', forn),
      d.pode('loc.cadastros', '') ? h('div', { class: 'campo campo-botao' }, h('label', {}, ' '), h('button', { type: 'button', class: 'btn btn-sec', 'data-teste': 'nova-locadora', onclick: async () => {
        const f = await novaLocadora();
        if (f) { d.fornecedores.push(f); desenharForn(f.id); }
      } }, icone('mais'), 'Nova locadora')) : null),
    h('div', { class: 'form-2col' }, campo('Número do contrato', contrato), campo('Início da locação *', inicio, atual && !podeValores ? 'Só o Almoxarife ou o Administrador alteram a data de início.' : 'Dia em que a máquina chegou.')),
    h('div', { class: 'form-2col' }, campo('Modalidade *', modalidade, atual ? 'Para mudar valor ou modalidade, use "Alterar valor" no dossiê.' : ''), campo('Previsão de devolução', previsao, 'Opcional.')),
    h('div', { class: 'form-2col' }, campo('Valor diário (R$)', vDia), campo('Valor mensal (R$)', vMes, 'O valor da outra modalidade fica só como referência.')));
  const blocoPropria = h('div', { class: 'bloco-tipo' },
    h('div', { class: 'form-2col' }, campo('Valor de compra (R$)', vCompra, 'Opcional. Usado na comparação com as locações.'), campo('Data de compra', dCompra)),
    h('div', { class: 'form-2col' }, campo('Chegou na obra em', h('input', { type: 'date', max: hoje(), value: atual?.data_inicio || '', name: 'inicio_propria' })), atual ? null : campo('Situação inicial', situacao)));
  const desenharTipo = () => {
    trocar(tipo, [['LOCADA', 'Locada'], ['PROPRIA', 'Própria']].map(([k, n]) => h('button', { type: 'button', class: 'chip' + (tipoAtual === k ? ' chip-ativo' : ''),
      role: 'radio', 'aria-checked': String(tipoAtual === k), disabled: !!atual && tipoAtual !== k, 'data-teste': 'tipo-' + k.toLowerCase(),
      onclick: () => { tipoAtual = k; desenharTipo(); } }, n)));
    blocoLocada.hidden = tipoAtual !== 'LOCADA';
    blocoPropria.hidden = tipoAtual !== 'PROPRIA';
  };
  desenharTipo();

  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  const form = h('form', { class: 'form form-largo', 'data-teste': 'form-maquina', onsubmit: async (e) => {
    e.preventDefault();
    trocar(msg);
    const cod = codigo.value.trim().toUpperCase();
    if (!cod) return trocar(msg, 'Informe o código da máquina.');
    if (!descricao.value.trim()) return trocar(msg, 'Informe a descrição.');
    const dup = d.maquinas.find((m) => m.id !== maqId && m.obra_id === obra.id && String(m.codigo).toUpperCase() === cod);
    if (dup) return trocar(msg, `Já existe a máquina ${rotulo(dup)} com este código nesta obra.`);
    const pat = patrimonio.value.trim().toUpperCase();
    const dupP = pat && d.maquinas.find((m) => m.id !== maqId && ativa(m) && String(m.patrimonio).toUpperCase() === pat);
    if (dupP && !(atual && !ativa(atual))) return trocar(msg, `O patrimônio ${pat} já está na máquina ${rotulo(dupP)}.`);
    const payload = { id: maqId, codigo: cod, descricao: descricao.value.trim(), categoria_id: categoria.value, marca: marca.value.trim(), modelo: modelo.value.trim(),
      numero_serie: serie.value.trim(), patrimonio: pat, tipo: tipoAtual, observacao: obs.value.trim(), doc_ids: docs, equipamento_ferr_id: equip.value,
      _responsavel_nome: nomeUsuario() };
    if (tipoAtual === 'LOCADA') {
      if (!forn.value) return trocar(msg, 'Escolha a locadora.');
      if (!inicio.value) return trocar(msg, 'Informe a data de início da locação.');
      if (inicio.value > hoje()) return trocar(msg, 'A data de início não pode ser no futuro.');
      if (previsao.value && previsao.value < inicio.value) return trocar(msg, 'A previsão de devolução não pode ser anterior ao início.');
      const vd = lerValor(vDia.value), vm = lerValor(vMes.value);
      if (Number.isNaN(vd) || Number.isNaN(vm)) return trocar(msg, 'Valor inválido.');
      if (!atual && modalidade.value === 'DIARIA' && !(vd > 0)) return trocar(msg, 'Informe o valor diário (maior que zero).');
      if (!atual && modalidade.value === 'MENSAL' && !(vm > 0)) return trocar(msg, 'Informe o valor mensal (maior que zero).');
      Object.assign(payload, { fornecedor_id: forn.value, contrato: contrato.value.trim(), data_inicio: inicio.value, modalidade: atual ? atual.modalidade : modalidade.value,
        valor_diario: atual ? atual.valor_diario : vd, valor_mensal: atual ? atual.valor_mensal : vm, previsao_devolucao: previsao.value, valor_id: crypto.randomUUID() });
    } else {
      const vc = lerValor(vCompra.value);
      if (Number.isNaN(vc)) return trocar(msg, 'Valor de compra inválido.');
      Object.assign(payload, { valor_compra: vc, data_compra: dCompra.value, data_inicio: form.querySelector('[name=inicio_propria]').value, situacao: situacao.value });
    }
    await sync.enfileirar('loc.maquina.salvar', payload, { obra_id: obra.id, versao_base: atual?.versao ?? null,
      descricao: (atual ? 'Máquina alterada: ' : 'Máquina cadastrada: ') + cod });
    toast(mensagemFila(), 'ok');
    navegar('/locacoes/maquina/' + maqId);
  } },
  campo('Tipo *', tipo),
  h('div', { class: 'form-2col' }, campo('Código *', codigo, 'Único na obra.'), campo('Categoria', categoria)),
  campo('Descrição *', descricao),
  h('div', { class: 'form-2col' }, campo('Marca', marca), campo('Modelo', modelo)),
  h('div', { class: 'form-2col' }, campo('Número de série', serie), campo('Patrimônio', patrimonio)),
  blocoLocada, blocoPropria,
  equipamentos.length ? campo('Equipamento da Ferramentaria', equip, 'Opcional: liga a máquina ao equipamento de mesmo patrimônio.') : null,
  campo('Observação', obs),
  h('div', { class: 'campo' }, h('label', {}, 'Documentos (contrato, nota, laudo)'), areaDocs, arqDoc),
  msg,
  h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-sec', href: atual ? '#/locacoes/maquina/' + maqId : '#/locacoes/maquinas' }, 'Cancelar'),
    h('button', { class: 'btn btn-pri', type: 'submit', 'data-teste': 'salvar-maquina' }, atual ? 'Salvar alterações' : 'Cadastrar máquina')));
  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoLoc(atual ? 'Editar máquina' : 'Nova máquina', obra, null, '#/locacoes/maquinas', 'Máquinas'), form));
}

export async function novaLocadora() {
  const nome = h('input', { maxlength: 120, 'data-teste': 'locadora-nome' });
  const cnpj = h('input', { inputmode: 'numeric', maxlength: 18, placeholder: 'Opcional' });
  const contato = h('input', { maxlength: 120, placeholder: 'Opcional' });
  const tel = h('input', { inputmode: 'tel', maxlength: 30, placeholder: 'Opcional' });
  const v = await modal('Nova locadora', h('div', { class: 'form' }, campo('Nome *', nome), campo('CNPJ', cnpj), campo('Contato', contato), campo('Telefone', tel),
    h('p', { class: 'ajuda' }, 'O cadastro de locadoras é o mesmo da Ferramentaria.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    if (!nome.value.trim()) return toast('Informe o nome.', 'erro');
    const dig = cnpj.value.replace(/\D/g, '');
    if (dig && dig.length !== 14) return toast('CNPJ deve ter 14 dígitos.', 'erro');
    f({ id: crypto.randomUUID(), nome: nome.value.trim(), cnpj: dig, contato: contato.value.trim(), telefone: tel.value.trim(), tipo: 'LOCADORA' });
  } }]);
  if (!v) return null;
  await sync.enfileirar('loc.fornecedor.salvar', v, { descricao: 'Locadora cadastrada: ' + v.nome });
  toast(mensagemFila(), 'ok');
  return { ...v, ativo: true };
}

/* ============================== dossiê ============================== */
export async function telaMaquina(raiz, { obra, params, navegar }) {
  const id = params[0];
  const hist = h('div', {}, h('p', { class: 'carregando' }, navigator.onLine ? 'Carregando histórico…' : ''));
  let versaoHist = null;
  const carregarHist = () => {
    if (!navigator.onLine) { trocar(hist, h('p', { class: 'aviso' }, icone('nuvemOff'), 'O histórico completo precisa de internet.')); return; }
    chamar('loc.dossie', { id }).then((r) => {
      trocar(hist,
        r.locacao_anterior?.length || r.locacao_seguinte?.length ? h('p', { class: 'ajuda' },
          [...(r.locacao_anterior || []).map((x) => `Antes na obra ${x.obra} (${fmtDia(x.inicio)} a ${fmtDia(x.fim)}): ${moeda(x.total)}`),
            ...(r.locacao_seguinte || []).map((x) => `Depois na obra ${x.obra} desde ${fmtDia(x.inicio)}: ${moeda(x.total)}`)].join(' · ')) : null,
        linhaTempo(r.movimentacoes, moeda));
    }).catch((e) => trocar(hist, h('p', { class: 'ajuda' }, 'Histórico indisponível: ' + e.message)));
  };
  const desenhar = async () => {
    const d = await dadosLoc(obra.id);
    const m = d.maquina(id);
    if (!m) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoLoc('Máquina', obra), vazio('Máquina não encontrada no aparelho.', 'busca')));
    if (versaoHist !== m.versao) { versaoHist = m.versao; carregarHist(); }
    const daObra = m.obra_id === obra.id;
    const locada = m.tipo === 'LOCADA';
    const c = d.custo(m);
    const vig = d.vigente(m);
    const par = d.paradaAberta(m.id);
    const motivos = await motivosParada();
    const transf = d.transf.find((t) => t.id === m.transferencia_id && t.status === 'ENVIADA');
    const podeOp = daObra && d.pode('loc.operar');
    const naoSinc = m.versao === undefined || m.versao === null;
    const b = (rot, teste, fn, cls = 'btn-sec', mostrar = true) => (mostrar ? h('button', { class: 'btn ' + cls, 'data-teste': teste, onclick: () => fn(d, m) }, rot) : null);
    const ctxA = { obra, voltar: desenhar, motivos, navegar };
    const docs = (m.doc_ids || []);
    const arqs = Object.fromEntries(d.arquivos.map((a) => [a.id, a]));
    const custosM = d.custosDe(m.id);
    const totalConsertos = custosM.filter((x) => x.ativo !== false).reduce((t, x) => t + Number(x.valor || 0), 0);
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoLoc(rotulo(m), obra, h('div', { class: 'item-selos' }, seloSituacao(m.situacao), locada ? selo('Locada', 'info') : selo('Própria', 'neutro'), pendente(m)), '#/locacoes/maquinas', 'Máquinas'),
      locada ? h('div', { class: 'indicadores' },
        h('div', { class: 'indicador ind-ok' }, h('span', { class: 'ind-rotulo' }, ENCERRADAS.includes(m.situacao) ? 'Custo total' : 'Custo acumulado'), h('strong', { 'data-teste': 'dossie-custo' }, moeda(c.total)),
          h('span', { class: 'ind-sub' }, `${c.dias_cobrados} dia(s) cobrado(s)` + (c.dias_descontados ? ` · ${c.dias_descontados} descontado(s)` : ''))),
        vig ? h('div', { class: 'indicador' }, h('span', { class: 'ind-rotulo' }, 'Valor vigente'), h('strong', {}, vig.modalidade === 'MENSAL' ? moeda(vig.valor_mensal) : moeda(vig.valor_diario)),
          h('span', { class: 'ind-sub' }, vig.modalidade === 'MENSAL' ? 'por mês' : 'por dia')) : null) : null,
      par ? h('p', { class: 'aviso' }, icone('alerta'), `Parada desde ${dataHora(par.inicio)} · ${motivos[par.motivo] || par.motivo}` + (par.desconta ? ' · os dias saem do custo' : ' · continua sendo cobrada')) : null,
      transf ? h('p', { class: 'aviso' }, icone('caminhao'), `Em transferência para a obra ${d.codObra(transf.obra_destino_id)} desde ${dataHora(transf.enviado_em)}.`) : null,
      ficha([
        ['Obra', d.codObra(m.obra_id)], ['Código', m.codigo], ['Descrição', m.descricao], ['Categoria', d.nomeCat(m)],
        ['Marca / modelo', [m.marca, m.modelo].filter(Boolean).join(' / ')], ['Número de série', m.numero_serie], ['Patrimônio', m.patrimonio],
        locada ? ['Locadora', d.nomeForn(m)] : null, locada ? ['Contrato', m.contrato] : null,
        [locada ? 'Início da locação' : 'Chegou na obra', m.data_inicio ? fmtDia(m.data_inicio) : ''],
        locada ? ['Modalidade', vig ? (vig.modalidade === 'MENSAL' ? 'Mensal' : 'Diária') : ''] : null,
        locada ? ['Valores do cadastro', [Number(m.valor_diario) > 0 ? moeda(m.valor_diario) + '/dia' : '', Number(m.valor_mensal) > 0 ? moeda(m.valor_mensal) + '/mês' : ''].filter(Boolean).join(' · ')] : null,
        locada ? ['Previsão de devolução', m.previsao_devolucao ? fmtDia(m.previsao_devolucao) + (m.previsao_devolucao < hoje() && ativa(m) ? ' (vencida)' : '') : 'Sem previsão'] : null,
        m.data_devolucao ? [m.situacao === 'TRANSFERIDA' ? 'Encerrada nesta obra em' : 'Devolvida em', fmtDia(m.data_devolucao) + (m.devolvido_por_nome ? ' · ' + m.devolvido_por_nome : '')] : null,
        m.nota_devolucao ? ['Nota / romaneio', m.nota_devolucao] : null,
        Number(m.horimetro_devolucao) > 0 ? ['Horímetro na devolução', String(m.horimetro_devolucao).replace('.', ',')] : null,
        m.obs_devolucao ? ['Observação da devolução', m.obs_devolucao] : null,
        !locada ? ['Valor de compra', Number(m.valor_compra) > 0 ? moeda(m.valor_compra) + (m.data_compra ? ' em ' + fmtDia(m.data_compra) : '') : 'Não informado'] : null,
        totalConsertos ? ['Consertos e peças', moeda(totalConsertos)] : null,
        m.equipamento_ferr_id ? ['Equipamento da Ferramentaria', (() => { const e = d.equipamentos.find((x) => x.id === m.equipamento_ferr_id); return e ? [e.patrimonio, e.codigo, e.descricao].filter(Boolean).join(' – ') : 'Vinculado'; })()] : null,
        ['Observação', m.observacao]
      ].filter(Boolean)),
      naoSinc ? h('p', { class: 'aviso' }, icone('sync'), 'Aguardando sincronização. As ações ficam disponíveis depois que a máquina chegar ao servidor.') : h('div', { class: 'barra-botoes barra-acoes' },
        b('Parar', 'acao-parar', (dd, mm) => parar(ctxA, dd, mm), 'btn-sec', podeOp && m.situacao === 'EM_OPERACAO'),
        b('Retomar', 'acao-retomar', (dd, mm) => retomar(ctxA, dd, mm), 'btn-pri', podeOp && m.situacao === 'PARADA'),
        b('Devolver máquina', 'acao-devolver', (dd, mm) => devolver(ctxA, dd, mm), 'btn-pri', podeOp && locada && ['EM_OPERACAO', 'PARADA'].includes(m.situacao)),
        b('Prorrogar previsão', 'acao-previsao', (dd, mm) => prorrogar(ctxA, dd, mm), 'btn-sec', podeOp && locada && ativa(m)),
        b('Alterar valor', 'acao-valor', (dd, mm) => alterarValor(ctxA, dd, mm), 'btn-sec', daObra && locada && ativa(m) && d.pode('loc.valores')),
        b('Estornar devolução', 'acao-estornar', (dd, mm) => estornar(ctxA, dd, mm), 'btn-perigo', daObra && m.situacao === 'DEVOLVIDA' && d.pode('loc.valores')),
        b('Mudar situação', 'acao-situacao', (dd, mm) => mudarSituacao(ctxA, dd, mm), 'btn-sec', podeOp && !locada && ['DISPONIVEL', 'EM_OPERACAO', 'MANUTENCAO', 'BAIXADA'].includes(m.situacao)),
        b('Transferir', 'acao-transferir', (dd, mm) => transferir(ctxA, dd, mm), 'btn-sec', daObra && d.pode('loc.transferir') &&
          (locada ? m.situacao === 'EM_OPERACAO' : ['DISPONIVEL', 'EM_OPERACAO', 'MANUTENCAO'].includes(m.situacao))),
        transf && transf.obra_destino_id === obra.id && d.pode('loc.transferir') ? h('button', { class: 'btn btn-pri', 'data-teste': 'acao-receber', onclick: () => receber(ctxA, d, m, transf) }, 'Confirmar recebimento') : null,
        transf && transf.obra_origem_id === obra.id && d.pode('loc.transferir') ? h('button', { class: 'btn btn-perigo', onclick: () => cancelarTransf(ctxA, d, m, transf) }, 'Cancelar transferência') : null,
        b('Lançar conserto', 'acao-custo', (dd, mm) => lancarCusto(ctxA, dd, mm), 'btn-sec', daObra && d.pode('loc.cadastrar')),
        daObra && d.pode('loc.cadastrar') ? h('a', { class: 'btn btn-sec', href: '#/locacoes/editar/' + m.id, 'data-teste': 'editar-maquina' }, icone('editar'), 'Editar') : null),
      locada ? [h('h2', { class: 'subtitulo' }, 'Memória de cálculo'), memoriaCalculo(c, moeda)] : null,
      h('h2', { class: 'subtitulo' }, 'Documentos'),
      docs.length ? h('ul', { class: 'lista-simples' }, docs.map((x, i) => h('li', { class: 'doc-item' }, icone('lista'),
        h('button', { class: 'btn-link', 'data-teste': 'abrir-doc', onclick: () => abrirDocumento(x) }, (TIPOS_DOC[arqs[x]?.tipo] || 'Documento') + ' ' + (i + 1) + (arqs[x]?.nome ? ' · ' + arqs[x].nome : '')),
        daObra && d.pode('loc.cadastrar') && !naoSinc ? h('button', { class: 'btn btn-link', onclick: () => removerDoc(ctxA, m, x) }, 'Retirar') : null))) : h('p', { class: 'ajuda' }, 'Nenhum documento.'),
      daObra && d.pode('loc.cadastrar') && !naoSinc && docs.length < 5 ? h('button', { class: 'btn btn-sec', 'data-teste': 'anexar-doc', onclick: () => anexarDoc(ctxA, m) }, icone('mais'), 'Anexar documento') : null,
      m.foto_devolucao_id ? h('p', {}, h('button', { class: 'btn-link', onclick: () => abrirDocumento(m.foto_devolucao_id) }, icone('camera'), 'Foto da devolução')) : null,
      d.paradasDe(m.id).length ? [h('h2', { class: 'subtitulo' }, 'Paradas'), h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta' },
        h('tr', {}, ['Início', 'Fim', 'Motivo', 'Desconta'].map((x) => h('th', {}, x))),
        d.paradasDe(m.id).filter((p) => p.ativo !== false).map((p) => h('tr', {}, h('td', {}, dataHora(p.inicio)), h('td', {}, p.fim ? dataHora(p.fim) : 'Em aberto'),
          h('td', {}, (motivos[p.motivo] || p.motivo) + (p.observacao ? ' – ' + p.observacao : '')), h('td', {}, p.desconta ? 'Sim' : 'Não')))))] : null,
      locada && d.valoresDe(m.id).length > 1 ? [h('h2', { class: 'subtitulo' }, 'Valores e reajustes'), h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta' },
        h('tr', {}, ['Vigência', 'Modalidade', 'Valor', 'Motivo'].map((x) => h('th', {}, x))),
        d.valoresDe(m.id).filter((v) => v.ativo !== false).sort((a, b2) => (a.vigencia_inicio < b2.vigencia_inicio ? -1 : 1)).map((v) => h('tr', {},
          h('td', {}, 'A partir de ' + fmtDia(v.vigencia_inicio)), h('td', {}, v.modalidade === 'MENSAL' ? 'Mensal' : 'Diária'),
          h('td', {}, v.modalidade === 'MENSAL' ? moeda(v.valor_mensal) + '/mês' : moeda(v.valor_diario) + '/dia'), h('td', {}, v.motivo || '')))))] : null,
      custosM.length ? [h('h2', { class: 'subtitulo' }, 'Consertos e outros custos'), h('ul', { class: 'lista-cards' }, custosM.map((x) => h('li', { class: 'item' },
        h('div', { class: 'item-principal' }, h('strong', {}, `${TIPOS_CUSTO[x.tipo] || x.tipo}: ${x.descricao}`),
          h('small', {}, [fmtDia(x.data), moeda(x.valor), x.nota ? 'Nota ' + x.nota : '', d.fornecedor(x.fornecedor_id)?.nome].filter(Boolean).join(' · '))),
        h('div', { class: 'item-selos' }, x.ativo === false ? selo('Cancelado', 'neutro') : null, pendente(x),
          x.ativo !== false && daObra && d.pode('loc.valores') && x.versao !== undefined ? h('button', { class: 'btn btn-link', onclick: () => cancelarCusto(ctxA, x) }, 'Cancelar') : null))))] : null,
      h('h2', { class: 'subtitulo' }, 'Histórico'), hist));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== ações ============================== */
async function enfileirar(tipo, payload, obra, descricao, voltar) {
  await sync.enfileirar(tipo, payload, { obra_id: obra.id, descricao });
  toast(mensagemFila(), 'ok');
  voltar();
}

async function parar({ obra, voltar, motivos }, d, m) {
  const ini = h('input', { type: 'datetime-local', value: agoraLocalInput(), max: agoraLocalInput(), 'data-teste': 'parada-inicio' });
  const mot = h('select', { 'data-teste': 'parada-motivo' }, Object.entries(motivos).map(([k, n]) => h('option', { value: k }, n)));
  const obs = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Ex.: vazamento no hidráulico; aguardando técnico da locadora' });
  const aviso = h('p', { class: 'ajuda' });
  const atualizar = () => trocar(aviso, m.tipo === 'LOCADA' ? (mot.value === 'DEFEITO_LOCADORA' ? 'Os dias parados por defeito da locadora saem do custo.' : 'A máquina continua sendo cobrada durante a parada.') : '');
  mot.addEventListener('change', atualizar); atualizar();
  const v = await modal('Parar máquina', h('div', { class: 'form' }, h('p', {}, rotulo(m)), campo('Início da parada *', ini), campo('Motivo *', mot), aviso, campo('Observação', obs)),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Registrar parada', classe: 'btn-pri', fn: (f) => {
      if (!ini.value) return toast('Informe o início.', 'erro');
      const iso = paraIsoLocal(ini.value);
      if (iso > new Date(Date.now() + 60000).toISOString()) return toast('O início não pode ser no futuro.', 'erro');
      if (m.data_inicio && LocCalculo.dataLocal(iso) < m.data_inicio) return toast('A parada não pode começar antes do início da locação.', 'erro');
      const ultima = d.paradasDe(m.id).filter((p) => p.fim && p.ativo !== false).map((p) => p.fim).sort().pop();
      if (ultima && iso < ultima) return toast('A parada não pode começar antes do fim da anterior (' + dataHora(ultima) + ').', 'erro');
      f({ id: crypto.randomUUID(), maquina_id: m.id, inicio: iso, motivo: mot.value, observacao: obs.value.trim() });
    } }]);
  if (v) await enfileirar('loc.parar', v, obra, 'Parada: ' + m.codigo, voltar);
}

async function retomar({ obra, voltar }, d, m) {
  const par = d.paradaAberta(m.id);
  const fim = h('input', { type: 'datetime-local', value: agoraLocalInput(), max: agoraLocalInput(), 'data-teste': 'retomar-fim' });
  const obs = h('textarea', { rows: 2, maxlength: 500 });
  const v = await modal('Retomar operação', h('div', { class: 'form' }, h('p', {}, rotulo(m) + (par ? ' · parada desde ' + dataHora(par.inicio) : '')), campo('Fim da parada *', fim), campo('Observação', obs)),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Retomar', classe: 'btn-pri', fn: (f) => {
      const iso = paraIsoLocal(fim.value);
      if (!iso) return toast('Informe o fim da parada.', 'erro');
      if (par && iso < par.inicio) return toast('O fim não pode ser antes do início da parada.', 'erro');
      f({ maquina_id: m.id, fim: iso, observacao: obs.value.trim() });
    } }]);
  if (v) await enfileirar('loc.retomar', v, obra, 'Retomada: ' + m.codigo, voltar);
}

async function prorrogar({ obra, voltar }, d, m) {
  const p = h('input', { type: 'date', min: m.data_inicio, value: m.previsao_devolucao || '', 'data-teste': 'previsao-data' });
  const mot = h('input', { maxlength: 300, placeholder: 'Opcional' });
  const v = await modal('Previsão de devolução', h('div', { class: 'form' }, h('p', {}, rotulo(m) + ' · atual: ' + (m.previsao_devolucao ? fmtDia(m.previsao_devolucao) : 'sem previsão')),
    campo('Nova previsão', p, 'Deixe em branco para ficar sem previsão. Não gera aviso automático.'), campo('Motivo', mot)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    if (p.value === (m.previsao_devolucao || '')) return toast('A previsão é igual à atual.', 'erro');
    if (p.value && p.value < m.data_inicio) return toast('A previsão não pode ser anterior ao início.', 'erro');
    f({ maquina_id: m.id, previsao_devolucao: p.value, motivo: mot.value.trim() });
  } }]);
  if (v) await enfileirar('loc.previsao', v, obra, 'Previsão: ' + m.codigo, voltar);
}

async function alterarValor({ obra, voltar }, d, m) {
  const vig = d.vigente(m);
  const data = h('input', { type: 'date', min: m.data_inicio, value: hoje(), 'data-teste': 'valor-vigencia' });
  const mod = h('select', { 'data-teste': 'valor-modalidade' }, h('option', { value: 'DIARIA', selected: vig?.modalidade === 'DIARIA' }, 'Diária'), h('option', { value: 'MENSAL', selected: vig?.modalidade === 'MENSAL' }, 'Mensal'));
  const vd = h('input', { inputmode: 'decimal', value: valorTxt(vig?.valor_diario), 'data-teste': 'valor-diario' });
  const vm = h('input', { inputmode: 'decimal', value: valorTxt(vig?.valor_mensal), 'data-teste': 'valor-mensal' });
  const mot = h('input', { maxlength: 300, placeholder: 'Ex.: reajuste anual do contrato', 'data-teste': 'valor-motivo' });
  const v = await modal('Alterar valor ou modalidade', h('div', { class: 'form' },
    h('p', {}, rotulo(m) + ' · vigente: ' + (vig ? (vig.modalidade === 'MENSAL' ? moeda(vig.valor_mensal) + '/mês' : moeda(vig.valor_diario) + '/dia') : '—')),
    campo('Vale a partir de *', data, 'O custo usa cada valor no seu período.'), campo('Modalidade *', mod),
    h('div', { class: 'form-2col' }, campo('Valor diário (R$)', vd), campo('Valor mensal (R$)', vm)), campo('Motivo *', mot)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    const d1 = lerValor(vd.value), m1 = lerValor(vm.value);
    if (!data.value || data.value < m.data_inicio) return toast('A vigência não pode ser anterior ao início da locação.', 'erro');
    if (Number.isNaN(d1) || Number.isNaN(m1)) return toast('Valor inválido.', 'erro');
    if (mod.value === 'DIARIA' && !(d1 > 0)) return toast('Informe o valor diário.', 'erro');
    if (mod.value === 'MENSAL' && !(m1 > 0)) return toast('Informe o valor mensal.', 'erro');
    if (!mot.value.trim()) return toast('Informe o motivo.', 'erro');
    f({ id: crypto.randomUUID(), maquina_id: m.id, vigencia_inicio: data.value, modalidade: mod.value, valor_diario: d1, valor_mensal: m1, motivo: mot.value.trim() });
  } }]);
  if (v) await enfileirar('loc.valor.alterar', v, obra, 'Reajuste: ' + m.codigo, voltar);
}

async function devolver({ obra, voltar }, d, m) {
  const data = h('input', { type: 'date', min: m.data_inicio, max: hoje(), value: hoje(), 'data-teste': 'dev-data' });
  const nota = h('input', { maxlength: 60, placeholder: 'Opcional', 'data-teste': 'dev-nota' });
  const hor = h('input', { inputmode: 'decimal', placeholder: 'Opcional' });
  const obs = h('textarea', { rows: 2, maxlength: 500 });
  const prev = h('p', { class: 'total-pedido' });
  let foto = null;
  const areaFoto = h('div');
  const desenharFoto = () => trocar(areaFoto, foto ? h('p', { class: 'aviso aviso-ok' }, icone('ok'), 'Foto registrada.') :
    h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => {
      try { const f = await tirarFoto({ tipo: 'FOTO_DEVOLUCAO', obraId: obra.id, carimbo: 'Devolução · ' + m.codigo, extra: { acao: 'loc.arq.enviar', maquina_id: m.id } }); if (f) { foto = f.id; desenharFoto(); } } catch (e) { /* já avisado */ }
    } }, icone('camera'), 'Tirar foto (opcional)'));
  desenharFoto();
  const calc = () => { if (data.value) { const c = d.custo({ ...m, data_devolucao: data.value }, data.value); trocar(prev, 'Custo total: ', h('strong', { 'data-teste': 'dev-custo' }, moeda(c.total)), ` (${c.dias_cobrados} dia(s) cobrado(s))`); } };
  data.addEventListener('change', calc); calc();
  const v = await modal('Devolver máquina', h('div', { class: 'form' }, h('p', {}, rotulo(m) + ' · ' + d.nomeForn(m)),
    campo('Data da devolução *', data), prev, campo('Nota ou romaneio', nota), campo('Horímetro', hor), h('div', { class: 'campo' }, h('label', {}, 'Foto'), areaFoto), campo('Observação', obs)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Confirmar devolução', classe: 'btn-pri', fn: (f) => {
    if (!data.value) return toast('Informe a data da devolução.', 'erro');
    if (data.value > hoje()) return toast('A devolução não pode ser no futuro.', 'erro');
    if (data.value < m.data_inicio) return toast('A devolução não pode ser antes do início.', 'erro');
    const hv = hor.value.trim();
    if (hv && !(Number(hv.replace(',', '.')) >= 0)) return toast('Horímetro inválido.', 'erro');
    f({ maquina_id: m.id, data_devolucao: data.value, nota: nota.value.trim(), horimetro: hv, foto_id: foto || '', observacao: obs.value.trim(), _nome: nomeUsuario() });
  } }]);
  if (v) await enfileirar('loc.devolver', v, obra, 'Devolução: ' + m.codigo, voltar);
}

async function estornar({ obra, voltar }, d, m) {
  const mot = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'estorno-motivo' });
  const v = await modal('Estornar devolução', h('div', { class: 'form' }, h('p', {}, `${rotulo(m)} volta a ficar em operação e o custo volta a correr desde ${fmtDia(m.data_inicio)}.`), campo('Motivo *', mot)),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Estornar', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('loc.devolucao.estornar', { maquina_id: m.id, motivo: v }, obra, 'Estorno de devolução: ' + m.codigo, voltar);
}

async function mudarSituacao({ obra, voltar }, d, m) {
  const sel = h('select', {}, ['DISPONIVEL', 'EM_OPERACAO', 'MANUTENCAO', 'BAIXADA'].filter((s) => s !== m.situacao).map((s) => h('option', { value: s }, SITUACOES[s].nome)));
  const mot = h('textarea', { rows: 2, maxlength: 500 });
  const v = await modal('Mudar situação', h('div', { class: 'form' }, h('p', {}, rotulo(m) + ' · ' + SITUACOES[m.situacao].nome), campo('Nova situação', sel), campo('Motivo', mot, 'Obrigatório para manutenção e baixa.')),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
      if ((sel.value === 'BAIXADA' || sel.value === 'MANUTENCAO' || m.situacao === 'BAIXADA') && !mot.value.trim()) return toast('Informe o motivo.', 'erro');
      f({ maquina_id: m.id, situacao: sel.value, motivo: mot.value.trim() });
    } }]);
  if (v) await enfileirar('loc.situacao', v, obra, 'Situação: ' + m.codigo, voltar);
}

async function transferir({ obra, voltar }, d, m) {
  const obras = Object.values(d.obrasL).filter((o) => o.ativo !== false && o.id !== obra.id).sort((a, b) => a.codigo.localeCompare(b.codigo));
  const dest = h('select', { 'data-teste': 'transf-destino' }, h('option', { value: '' }, 'Escolha'), obras.map((o) => h('option', { value: o.id }, o.codigo + (o.nome ? ' – ' + o.nome : ''))));
  const data = h('input', { type: 'date', min: m.data_inicio, max: hoje(), value: hoje() });
  const mot = h('textarea', { rows: 2, maxlength: 500 });
  const locada = m.tipo === 'LOCADA';
  const v = await modal('Transferir para outra obra', h('div', { class: 'form' }, h('p', {}, rotulo(m)),
    campo('Obra de destino *', dest),
    locada ? campo('Último dia nesta obra *', data, 'O custo fica nesta obra até esse dia e passa para a obra de destino no dia seguinte.') :
      h('p', { class: 'ajuda' }, 'A obra de destino confirma o recebimento no aplicativo.'),
    campo('Observação', mot)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Transferir', classe: 'btn-pri', fn: (f) => {
    if (!dest.value) return toast('Escolha a obra de destino.', 'erro');
    if (locada && (!data.value || data.value > hoje() || data.value < m.data_inicio)) return toast('Data inválida.', 'erro');
    f({ id: crypto.randomUUID(), maquina_id: m.id, obra_destino_id: dest.value, data: locada ? data.value : '', motivo: mot.value.trim(), nova_maquina_id: locada ? crypto.randomUUID() : '' });
  } }]);
  if (v) await enfileirar('loc.transferir', v, obra, 'Transferência: ' + m.codigo, voltar);
}

async function receber({ obra, voltar }, d, m, t) {
  const conflito = d.maquinas.find((x) => x.id !== m.id && x.obra_id === obra.id && String(x.codigo).toUpperCase() === String(m.codigo).toUpperCase());
  const cod = h('input', { maxlength: 30, value: conflito ? '' : m.codigo, autocapitalize: 'characters' });
  const v = await modal('Confirmar recebimento', h('div', { class: 'form' }, h('p', {}, `${rotulo(m)} enviada pela obra ${d.codObra(t.obra_origem_id)}.`),
    campo('Código nesta obra *', cod, conflito ? `O código ${m.codigo} já existe nesta obra: informe outro.` : 'Pode manter o mesmo código.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Confirmar', classe: 'btn-pri', fn: (f) => (cod.value.trim() ? f(cod.value.trim().toUpperCase()) : toast('Informe o código.', 'erro')) }]);
  if (v) await enfileirar('loc.receber', { transferencia_id: t.id, novo_codigo: v }, obra, 'Recebimento: ' + m.codigo, voltar);
}

async function cancelarTransf({ obra, voltar }, d, m, t) {
  const mot = h('textarea', { rows: 2, maxlength: 500 });
  const v = await modal('Cancelar transferência', h('div', { class: 'form' }, campo('Motivo *', mot)),
    [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar transferência', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('loc.transferencia.cancelar', { transferencia_id: t.id, motivo: v }, obra, 'Transferência cancelada: ' + m.codigo, voltar);
}

async function lancarCusto({ obra, voltar }, d, m) {
  const tipo = h('select', {}, Object.entries(TIPOS_CUSTO).map(([k, n]) => h('option', { value: k }, n)));
  const data = h('input', { type: 'date', max: hoje(), value: hoje() });
  const desc = h('input', { maxlength: 300, placeholder: 'Ex.: troca do motor de arranque', 'data-teste': 'custo-descricao' });
  const valor = h('input', { inputmode: 'decimal', 'data-teste': 'custo-valor' });
  const nota = h('input', { maxlength: 60, placeholder: 'Opcional' });
  const forn = h('select', {}, h('option', { value: '' }, 'Não informado'), d.fornecedores.filter((f) => f.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((f) => h('option', { value: f.id }, f.nome)));
  const v = await modal('Lançar conserto ou custo', h('div', { class: 'form' }, h('p', {}, rotulo(m)), h('div', { class: 'form-2col' }, campo('Tipo', tipo), campo('Data *', data)),
    campo('Descrição *', desc), h('div', { class: 'form-2col' }, campo('Valor (R$) *', valor), campo('Nota fiscal', nota)), campo('Fornecedor', forn),
    h('p', { class: 'ajuda' }, 'Entra na comparação entre máquinas próprias e locadas.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Lançar', classe: 'btn-pri', fn: (f) => {
    const vv = lerValor(valor.value);
    if (!data.value || data.value > hoje()) return toast('Data inválida.', 'erro');
    if (!desc.value.trim()) return toast('Informe a descrição.', 'erro');
    if (!(vv > 0)) return toast('Informe o valor.', 'erro');
    f({ id: crypto.randomUUID(), maquina_id: m.id, tipo: tipo.value, data: data.value, descricao: desc.value.trim(), valor: vv, nota: nota.value.trim(), fornecedor_id: forn.value, _nome: nomeUsuario() });
  } }]);
  if (v) await enfileirar('loc.custo.lancar', v, obra, 'Custo: ' + m.codigo, voltar);
}

async function cancelarCusto({ obra, voltar }, x) {
  const mot = h('input', { maxlength: 300 });
  const v = await modal('Cancelar custo', h('div', { class: 'form' }, h('p', {}, `${x.descricao} · ${moeda(x.valor)}`), campo('Motivo *', mot)),
    [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar custo', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('loc.custo.cancelar', { id: x.id, motivo: v }, obra, 'Custo cancelado', voltar);
}

async function anexarDoc({ obra, voltar }, m) {
  const tipo = h('select', {}, Object.entries(TIPOS_DOC).filter(([k]) => k !== 'FOTO_DEVOLUCAO').map(([k, n]) => h('option', { value: k }, n)));
  const arq = h('input', { type: 'file', accept: 'application/pdf,image/*', 'data-teste': 'anexo-arquivo' });
  const v = await modal('Anexar documento', h('div', { class: 'form' }, campo('Tipo', tipo), campo('Arquivo (PDF ou foto, até 5 MB)', arq)),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Anexar', classe: 'btn-pri', fn: (f) => (arq.files[0] ? f({ file: arq.files[0], tipo: tipo.value }) : toast('Escolha o arquivo.', 'erro')) }]);
  if (!v) return;
  const a = await lerArquivo(v.file, { obraId: obra.id, maquinaId: m.id, tipo: v.tipo });
  if (a) await enfileirar('loc.documento.anexar', { maquina_id: m.id, arquivo_id: a.id }, obra, 'Documento anexado: ' + m.codigo, voltar);
}

async function removerDoc({ obra, voltar }, m, arqId) {
  const mot = h('input', { maxlength: 300 });
  const v = await modal('Retirar documento', h('div', { class: 'form' }, h('p', {}, 'O arquivo continua guardado no Drive; só deixa de aparecer na máquina.'), campo('Motivo *', mot)),
    [{ texto: 'Voltar', valor: null }, { texto: 'Retirar', classe: 'btn-perigo', fn: (f) => (mot.value.trim() ? f(mot.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (v) await enfileirar('loc.documento.remover', { maquina_id: m.id, arquivo_id: arqId, motivo: v }, obra, 'Documento retirado: ' + m.codigo, voltar);
}

export { confirmar };
