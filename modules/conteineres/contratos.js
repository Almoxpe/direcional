/**
 * Contêineres — contratos com as locadoras: lista com a vigência, cadastro (com o PDF), ficha com os
 * contêineres, o gasto mês a mês comparado com a fatura, o reajuste em grupo e os custos extras do contrato.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, selo } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import {
  dadosCont, cabecalhoCont, rotulo, rotuloContrato, seloSituacao, ativo, hoje, fmtDia, fmtMes, nomeMes, mesesEntre, mesAnterior, valorTxt, abrirDocumento, lerArquivo,
  listaDocs, linhaTempo, ficha, moeda, lerValor, mensagemFila, pendente, vigenciaContrato, ContCalculo, INDICES, TIPOS_DOC, ATIVOS_LOCADO
} from './comum.js';
import { novaLocadora, lancarCusto, listaCustos } from './conteineres.js';

const nomeUsuario = () => auth.usuario?.nome || auth.usuario?.email || '';

/* ============================== lista ============================== */
export async function telaContratos(raiz, { obra }) {
  const desenhar = async () => {
    const d = await dadosCont(obra.id);
    const lista = d.contratosObra().sort((a, b) => (a.ativo === false) - (b.ativo === false) || a.numero.localeCompare(b.numero, 'pt-BR'));
    const semContrato = d.daObra.filter((c) => c.posse === 'LOCADO' && ativo(c) && !c.contrato_id);
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoCont('Contratos e faturas', obra),
      !d.regional && d.pode('cont.contratos') ? h('div', { class: 'barra' }, h('a', { class: 'btn btn-pri', href: '#/conteineres/novo-contrato', 'data-teste': 'novo-contrato' }, icone('mais'), 'Novo contrato')) : null,
      semContrato.length ? h('p', { class: 'aviso' }, icone('alerta'), `${semContrato.length} contêiner(es) locado(s) sem contrato cadastrado: ${semContrato.map((c) => c.identificacao).join(', ')}. Eles não entram na conferência das faturas.`) : null,
      lista.length ? h('ul', { class: 'lista-cards' }, lista.map((k) => {
        const cs = d.doContrato(k.id).filter(ativo);
        const v = vigenciaContrato(k);
        const mensal = cs.reduce((t, c) => t + Number(d.vigente(c) || 0), 0);
        const ant = mesAnterior(hoje().slice(0, 7));
        const oid = d.regional ? k.obra_id : obra.id;
        const fAnt = d.fatura(k.id, oid, ant);
        return h('li', {}, h('a', { class: 'item item-link', href: '#/conteineres/contrato/' + k.id, 'data-teste': 'item-contrato' },
          h('div', { class: 'item-principal' }, h('strong', {}, 'Contrato ' + k.numero), h('span', {}, d.fornecedor(k.fornecedor_id)?.nome || ''),
            h('small', {}, [`Vigência ${fmtDia(k.vigencia_inicio)} a ${k.vigencia_fim ? fmtDia(k.vigencia_fim) : 'sem fim'}`, `${cs.length} contêiner(es) ativo(s)`,
              mensal ? moeda(mensal) + '/mês' : '', d.regional || k.obra_id !== obra.id ? 'obra ' + d.codObra(k.obra_id) : ''].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, k.ativo === false ? selo('Inativo', 'neutro') : selo(v.nome, v.tipo),
            fAnt ? selo('Fatura ' + fmtMes(ant) + (fAnt.conferida ? ' conferida' : ' lançada'), fAnt.conferida ? 'ok' : 'info') : null, pendente(k))));
      })) : vazio('Nenhum contrato cadastrado. Cadastre o contrato com a locadora para conferir as faturas e reajustar em grupo.', 'auditoria')));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== cadastro / edição ============================== */
export async function formContrato(raiz, { obra, navegar }, id) {
  const d = await dadosCont(obra.id);
  if (!d.pode('cont.contratos')) return navegar('/conteineres/contratos');
  const atual = id ? d.contrato(id) : null;
  if (id && (!atual || atual.obra_id !== obra.id)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCont('Contrato', obra, null, '#/conteineres/contratos', 'Contratos'),
      vazio('Contrato não encontrado ou cadastrado por outra obra (só ela pode alterá-lo).', 'busca')));
    return;
  }
  if (atual && (atual.versao === undefined || atual.versao === null)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCont('Editar contrato', obra, null, '#/conteineres/contrato/' + atual.id, 'Voltar'),
      vazio('Este contrato ainda está aguardando sincronização. Edite depois que ele for enviado ao servidor.', 'sync')));
    return;
  }
  const kid = atual?.id || crypto.randomUUID();
  const temConteineres = atual && d.conteineres.some((c) => c.contrato_id === atual.id);
  const numero = h('input', { maxlength: 60, autocapitalize: 'characters', value: atual?.numero || '', 'data-teste': 'contrato-numero' });
  const forn = h('select', { 'data-teste': 'contrato-fornecedor', disabled: !!temConteineres });
  const desenharForn = (sel) => trocar(forn, h('option', { value: '' }, 'Escolha a locadora'),
    d.fornecedores.filter((f) => f.ativo !== false || f.id === sel).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map((f) => h('option', { value: f.id, selected: f.id === sel }, f.nome)));
  desenharForn(atual?.fornecedor_id || '');
  const ini = h('input', { type: 'date', value: atual?.vigencia_inicio || '', 'data-teste': 'contrato-inicio' });
  const fim = h('input', { type: 'date', value: atual?.vigencia_fim || '', 'data-teste': 'contrato-fim' });
  const indice = h('select', { 'data-teste': 'contrato-indice' }, Object.entries(INDICES).map(([k, n]) => h('option', { value: k, selected: (atual?.indice || 'IPCA') === k }, n)));
  const indOutro = h('input', { maxlength: 60, value: atual?.indice_outro || '', placeholder: 'Ex.: INCC' });
  const cOutro = campo('Qual índice *', indOutro);
  const ajustarInd = () => { cOutro.hidden = indice.value !== 'OUTRO'; };
  indice.addEventListener('change', ajustarInd); ajustarInd();
  const dataBase = h('input', { type: 'date', value: atual?.data_base || '' });
  const obs = h('textarea', { rows: 3, maxlength: 1000 }, atual?.observacao || '');
  const ativoChk = h('input', { type: 'checkbox', checked: atual ? atual.ativo !== false : true });
  const docs = (atual?.doc_ids || []).slice();
  const areaDocs = h('div', { class: 'docs-lista' });
  const arqDoc = h('input', { type: 'file', accept: 'application/pdf,image/*', 'data-teste': 'contrato-doc', hidden: true });
  const desenharDocs = () => {
    const nomes = Object.fromEntries(d.arquivos.map((a) => [a.id, a]));
    trocar(areaDocs, docs.map((x, i) => h('div', { class: 'doc-item' }, icone('lista'),
      h('button', { type: 'button', class: 'btn-link', onclick: () => abrirDocumento(x) }, (TIPOS_DOC[nomes[x]?.tipo] || 'Documento') + ' ' + (i + 1) + (nomes[x]?.nome ? ' · ' + nomes[x].nome : '')),
      h('button', { type: 'button', class: 'btn btn-link', onclick: () => { docs.splice(i, 1); desenharDocs(); } }, icone('fechar'), 'Remover'))),
    docs.length < 5 ? h('button', { type: 'button', class: 'btn btn-sec', onclick: () => arqDoc.click() }, icone('mais'), 'Anexar contrato ou aditivo (PDF ou foto)') :
      h('small', { class: 'ajuda' }, 'Limite de 5 documentos.'));
  };
  arqDoc.addEventListener('change', async () => {
    const a = await lerArquivo(arqDoc.files[0], { obraId: obra.id, contratoId: kid, tipo: 'CONTRATO' });
    arqDoc.value = '';
    if (a) { d.arquivos.push({ id: a.id, tipo: a.tipo, nome: a.nome }); docs.push(a.id); desenharDocs(); }
  });
  desenharDocs();
  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  const form = h('form', { class: 'form form-largo', 'data-teste': 'form-contrato', onsubmit: async (e) => {
    e.preventDefault();
    trocar(msg);
    const num = numero.value.trim().toUpperCase();
    if (!num) return trocar(msg, 'Informe o número do contrato.');
    if (!forn.value) return trocar(msg, 'Escolha a locadora.');
    const dup = d.contratos.find((k) => k.id !== kid && k.ativo !== false && k.obra_id === obra.id && k.fornecedor_id === forn.value && String(k.numero).toUpperCase() === num);
    if (dup) return trocar(msg, `Já existe o contrato ${num} com esta locadora nesta obra.`);
    if (!ini.value) return trocar(msg, 'Informe o início da vigência.');
    if (fim.value && fim.value < ini.value) return trocar(msg, 'O fim da vigência não pode ser antes do início.');
    if (indice.value === 'OUTRO' && !indOutro.value.trim()) return trocar(msg, 'Informe qual é o índice de reajuste.');
    if (atual && !ativoChk.checked && atual.ativo !== false && d.conteineres.some((c) => c.contrato_id === kid && ATIVOS_LOCADO.includes(c.situacao))) {
      return trocar(msg, 'O contrato ainda tem contêineres instalados. Registre as retiradas antes de desativá-lo.');
    }
    const payload = { id: kid, numero: num, fornecedor_id: forn.value, vigencia_inicio: ini.value, vigencia_fim: fim.value, indice: indice.value,
      indice_outro: indOutro.value.trim(), data_base: dataBase.value, observacao: obs.value.trim(), doc_ids: docs, ativo: ativoChk.checked, _responsavel_nome: nomeUsuario() };
    await sync.enfileirar('cont.contrato.salvar', payload, { obra_id: obra.id, versao_base: atual?.versao ?? null, descricao: (atual ? 'Contrato alterado: ' : 'Contrato cadastrado: ') + num });
    toast(mensagemFila(), 'ok');
    navegar('/conteineres/contrato/' + kid);
  } },
  campo('Número do contrato *', numero),
  h('div', { class: 'form-linha form-linha-acao' }, campo('Locadora *', forn, temConteineres ? 'Não muda depois que o contrato tem contêineres.' : ''),
    !temConteineres && d.pode('cont.cadastros', '') ? h('div', { class: 'campo campo-botao' }, h('label', {}, ' '), h('button', { type: 'button', class: 'btn btn-sec', 'data-teste': 'nova-locadora', onclick: async () => {
      const f = await novaLocadora();
      if (f) { d.fornecedores.push(f); desenharForn(f.id); }
    } }, icone('mais'), 'Nova locadora')) : null),
  h('div', { class: 'form-2col' }, campo('Início da vigência *', ini), campo('Fim da vigência', fim, 'O Almoxarife e o Gestor recebem aviso por e-mail 30, 15 e 7 dias antes e no vencimento.')),
  h('div', { class: 'form-2col' }, campo('Índice de reajuste', indice), campo('Data-base do reajuste', dataBase, 'Opcional. Dia a partir do qual o reajuste anual vale.')),
  cOutro,
  campo('Observação', obs),
  h('div', { class: 'campo' }, h('label', {}, 'Documentos do contrato'), areaDocs, arqDoc),
  atual ? h('label', { class: 'check' }, ativoChk, ' Contrato ativo') : null,
  msg,
  h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-sec', href: atual ? '#/conteineres/contrato/' + kid : '#/conteineres/contratos' }, 'Cancelar'),
    h('button', { class: 'btn btn-pri', type: 'submit', 'data-teste': 'salvar-contrato' }, atual ? 'Salvar alterações' : 'Cadastrar contrato')));
  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoCont(atual ? 'Editar contrato' : 'Novo contrato', obra, null, '#/conteineres/contratos', 'Contratos'), form));
}

/* ============================== ficha ============================== */
export async function telaContrato(raiz, { obra, params, navegar }) {
  const id = params[0];
  const hist = h('div', {}, h('p', { class: 'carregando' }, navigator.onLine ? 'Carregando histórico…' : ''));
  let versaoHist = null;
  const carregarHist = () => {
    if (!navigator.onLine) { trocar(hist, h('p', { class: 'aviso' }, icone('nuvemOff'), 'O histórico completo precisa de internet.')); return; }
    chamar('cont.contrato.dossie', { id }).then((r) => trocar(hist, linhaTempo(r.movimentacoes, moeda)))
      .catch((e) => trocar(hist, h('p', { class: 'ajuda' }, 'Histórico indisponível: ' + e.message)));
  };
  const desenhar = async () => {
    const d = await dadosCont(obra.id);
    const k = d.contrato(id);
    if (!k) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCont('Contrato', obra, null, '#/conteineres/contratos', 'Contratos'), vazio('Contrato não encontrado no aparelho.', 'busca')));
    if (versaoHist !== k.versao) { versaoHist = k.versao; carregarHist(); }
    const naoSinc = k.versao === undefined || k.versao === null;
    const v = vigenciaContrato(k);
    const ctxA = { obra, voltar: desenhar, navegar };
    const daObra = !d.regional;
    const cs = d.doContrato(k.id).sort((a, b) => (a.identificacao || '').localeCompare(b.identificacao || '', 'pt-BR', { numeric: true }));
    const ativos = cs.filter(ativo);
    const mensal = ativos.reduce((t, c) => t + Number(d.vigente(c) || 0), 0);
    const custosK = d.custos.filter((x) => x.contrato_id === k.id && (d.regional ? !!d.obrasL[x.obra_id] : x.obra_id === obra.id)).sort((a, b) => (a.data < b.data ? 1 : -1));
    // obras que pagam por este contrato (na visão regional, todas as minhas)
    const obrasMes = d.regional ? [...new Set(cs.map((c) => c.obra_id).concat(k.obra_id))].filter((o) => d.obrasL[o]) : [obra.id];
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoCont('Contrato ' + k.numero, obra, h('div', { class: 'item-selos' }, k.ativo === false ? selo('Inativo', 'neutro') : selo(v.nome, v.tipo), pendente(k)), '#/conteineres/contratos', 'Contratos'),
      h('div', { class: 'indicadores' },
        h('div', { class: 'indicador' }, h('span', { class: 'ind-rotulo' }, 'Contêineres ativos'), h('strong', { 'data-teste': 'contrato-ativos' }, String(ativos.length)), h('span', { class: 'ind-sub' }, d.regional ? 'nas minhas obras' : 'nesta obra')),
        h('div', { class: 'indicador ind-ok' }, h('span', { class: 'ind-rotulo' }, 'Valor mensal'), h('strong', { 'data-teste': 'contrato-mensal' }, moeda(mensal)), h('span', { class: 'ind-sub' }, 'soma dos valores vigentes'))),
      ficha([
        ['Locadora', d.fornecedor(k.fornecedor_id)?.nome || ''], ['Cadastrado pela obra', d.codObra(k.obra_id)],
        ['Vigência', `${fmtDia(k.vigencia_inicio)} a ${k.vigencia_fim ? fmtDia(k.vigencia_fim) : 'sem data de fim'}`],
        ['Índice de reajuste', k.indice === 'OUTRO' ? k.indice_outro : INDICES[k.indice] || k.indice], k.data_base ? ['Data-base', fmtDia(k.data_base)] : null,
        ['Observação', k.observacao]
      ].filter(Boolean)),
      naoSinc ? h('p', { class: 'aviso' }, icone('sync'), 'Aguardando sincronização. As ações ficam disponíveis depois que o contrato chegar ao servidor.') : h('div', { class: 'barra-botoes barra-acoes' },
        daObra && d.pode('cont.faturas') ? h('button', { class: 'btn btn-pri', 'data-teste': 'acao-fatura', onclick: () => lancarFatura(ctxA, d, k, null, null) }, 'Lançar fatura') : null,
        daObra && d.pode('cont.valores') && ativos.some((c) => c.obra_id === obra.id) ? h('button', { class: 'btn btn-sec', 'data-teste': 'acao-reajuste', onclick: () => reajusteGrupo(ctxA, d, k) }, 'Reajuste em grupo') : null,
        daObra && d.pode('cont.cadastrar') ? h('button', { class: 'btn btn-sec', 'data-teste': 'acao-custo-contrato', onclick: () => lancarCusto(ctxA, d, { contrato: k }) }, 'Lançar custo extra') : null,
        daObra && k.obra_id === obra.id && d.pode('cont.contratos') ? h('a', { class: 'btn btn-sec', href: '#/conteineres/editar-contrato/' + k.id, 'data-teste': 'editar-contrato' }, icone('editar'), 'Editar') : null),
      h('h2', { class: 'subtitulo' }, 'Mês a mês: calculado × fatura'),
      h('p', { class: 'ajuda' }, 'Aluguel dos contêineres do contrato (mês de aniversário + dias ÷ 30) mais os custos extras lançados no mês. O mês atual vai até hoje.'),
      obrasMes.map((oid) => tabelaMeses(d, k, oid, ctxA, obrasMes.length > 1)),
      h('h2', { class: 'subtitulo' }, `Contêineres (${cs.length})`),
      cs.length ? h('ul', { class: 'lista-cards' }, cs.map((c) => h('li', {}, h('a', { class: 'item item-link', href: '#/conteineres/conteiner/' + c.id },
        h('div', { class: 'item-principal' }, h('strong', {}, rotulo(c, d)),
          h('small', {}, [d.regional ? d.codObra(c.obra_id) : '', `${fmtDia(c.data_instalacao)} a ${c.data_retirada ? fmtDia(c.data_retirada) : 'hoje'}`, d.vigente(c) ? moeda(d.vigente(c)) + '/mês' : ''].filter(Boolean).join(' · '))),
        h('div', { class: 'item-selos' }, seloSituacao(c.situacao), pendente(c)))))) : h('p', { class: 'ajuda' }, 'Nenhum contêiner neste contrato.'),
      h('h2', { class: 'subtitulo' }, 'Documentos'), listaDocs(k.doc_ids, d),
      custosK.length ? [h('h2', { class: 'subtitulo' }, 'Custos extras'), listaCustos(custosK, d, ctxA, daObra)] : null,
      h('h2', { class: 'subtitulo' }, 'Histórico do contrato'), hist));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/** Status de um mês do contrato: fatura × calculado. */
export function statusMes(gasto, f) {
  if (!f) return { nome: 'Não lançada', tipo: 'neutro', dif: null };
  const dif = Math.round((Number(f.valor) - gasto.total) * 100) / 100;
  if (f.conferida) return { nome: 'Conferida', tipo: 'ok', dif };
  if (Math.abs(dif) > 1) return { nome: 'Com diferença', tipo: 'alerta', dif };
  return { nome: 'Lançada', tipo: 'info', dif };
}

function tabelaMeses(d, k, oid, ctxA, mostrarObra) {
  const cs = d.doContrato(k.id, oid);
  const inicio = cs.map((c) => c.data_instalacao).filter(Boolean).sort()[0] || k.vigencia_inicio;
  const fatMeses = d.faturas.filter((f) => f.contrato_id === k.id && f.obra_id === oid && f.ativo !== false).map((f) => f.mes);
  const custosMeses = d.custos.filter((x) => x.contrato_id === k.id && x.obra_id === oid && x.ativo !== false).map((x) => x.data.slice(0, 7));
  const primeiro = [inicio.slice(0, 7), ...fatMeses, ...custosMeses].sort()[0];
  const ultimo = cs.some((c) => !c.data_retirada && ATIVOS_LOCADO.includes(c.situacao)) ? hoje().slice(0, 7)
    : [...cs.map((c) => (c.data_retirada || '').slice(0, 7)), ...fatMeses, ...custosMeses].filter(Boolean).sort().pop() || hoje().slice(0, 7);
  const meses = primeiro && primeiro <= hoje().slice(0, 7) ? mesesEntre(primeiro, ultimo > hoje().slice(0, 7) ? hoje().slice(0, 7) : ultimo) : [];
  const daObra = oid === d.obraId;
  const podeFat = daObra && d.pode('cont.faturas');
  if (!meses.length) return h('p', { class: 'ajuda' }, 'Sem meses com aluguel neste contrato' + (mostrarObra ? ' na obra ' + d.codObra(oid) : '') + '.');
  return h('div', {}, mostrarObra ? h('h3', { class: 'subtitulo-menor' }, 'Obra ' + d.codObra(oid)) : null,
    h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta tabela-memoria', 'data-teste': 'tabela-meses' },
      h('tr', {}, ['Mês', 'Contêineres', 'Aluguel', 'Extras', 'Calculado', 'Fatura', 'Diferença', 'Situação', ''].map((x) => h('th', {}, x))),
      meses.map((mes) => {
        const g = d.gastoMes(k.id, oid, mes);
        const f = d.fatura(k.id, oid, mes);
        const st = statusMes(g, f);
        return h('tr', { 'data-mes': mes },
          h('td', { 'data-rotulo': 'Mês' }, nomeMes(mes) + (mes === hoje().slice(0, 7) ? ' (até hoje)' : '')),
          h('td', { 'data-rotulo': 'Contêineres' }, String(g.conteineres)),
          h('td', { 'data-rotulo': 'Aluguel' }, moeda(g.aluguel)), h('td', { 'data-rotulo': 'Extras' }, moeda(g.extras)),
          h('td', { 'data-rotulo': 'Calculado' }, h('strong', { 'data-teste': 'mes-calculado' }, moeda(g.total))),
          h('td', { 'data-rotulo': 'Fatura' }, f ? h('button', { class: 'btn-link', onclick: () => verFatura(ctxA, d, k, f, g) }, moeda(f.valor)) : '—'),
          h('td', { 'data-rotulo': 'Diferença', class: st.dif && Math.abs(st.dif) > 1 ? 'texto-alerta' : '' }, st.dif === null ? '—' : (st.dif > 0 ? '+' : '') + moeda(st.dif)),
          h('td', { 'data-rotulo': 'Situação' }, selo(st.nome, st.tipo), f ? pendente(f) : null),
          h('td', { 'data-rotulo': 'Ações' }, podeFat && (!f || f.versao !== undefined) ? h('button', { class: 'btn btn-link', 'data-teste': 'mes-fatura',
            onclick: () => lancarFatura(ctxA, d, k, mes, f) }, f ? 'Corrigir' : 'Lançar fatura') : null,
          podeFat && f && f.versao !== undefined ? h('button', { class: 'btn btn-link', 'data-teste': 'mes-conferir', onclick: () => conferir(ctxA, d, k, f, g) }, f.conferida ? 'Desfazer' : 'Conferir') : null));
      }))));
}

async function verFatura({ obra }, d, k, f, g) {
  await modal('Fatura de ' + fmtMes(f.mes), h('div', { class: 'form' }, ficha([
    ['Contrato', rotuloContrato(k, d)], ['Valor da fatura', moeda(f.valor)], ['Calculado agora', moeda(g.total) + ` (aluguel ${moeda(g.aluguel)} + extras ${moeda(g.extras)})`],
    f.valor_calculado !== '' && f.valor_calculado !== undefined ? ['Calculado no lançamento', moeda(f.valor_calculado)] : null,
    ['Nota fiscal', f.numero_nota], ['Lançada por', f.usuario_nome],
    ['Conferência', f.conferida ? `Conferida por ${f.conferida_por_nome || '—'} em ${dataHora(f.conferida_em)}` : 'Não conferida'],
    ['Observação', f.observacao]
  ].filter(Boolean)), f.doc_id ? h('button', { class: 'btn btn-sec', onclick: () => abrirDocumento(f.doc_id) }, icone('download'), 'Abrir fatura') : null),
  [{ texto: 'Fechar', valor: null }]);
}

async function lancarFatura({ obra, voltar }, d, k, mesIni, f) {
  const mesAtual = hoje().slice(0, 7);
  const mes = h('input', { type: 'month', max: mesAtual, value: mesIni || f?.mes || mesAnteriorOuAtual(), disabled: !!f, 'data-teste': 'fatura-mes' });
  const valor = h('input', { inputmode: 'decimal', value: f ? valorTxt(f.valor) : '', 'data-teste': 'fatura-valor' });
  const nota = h('input', { maxlength: 60, value: f?.numero_nota || '', placeholder: 'Opcional', 'data-teste': 'fatura-nota' });
  const obs = h('textarea', { rows: 2, maxlength: 500 }, f?.observacao || '');
  const arq = h('input', { type: 'file', accept: 'application/pdf,image/*', 'data-teste': 'fatura-arquivo' });
  const calc = h('p', { class: 'total-pedido' });
  const comparar = () => {
    if (!mes.value) return trocar(calc);
    const g = d.gastoMes(k.id, obra.id, mes.value);
    const vv = lerValor(valor.value);
    const dif = vv > 0 ? Math.round((vv - g.total) * 100) / 100 : null;
    trocar(calc, 'Calculado: ', h('strong', { 'data-teste': 'fatura-calculado' }, moeda(g.total)), ` (aluguel ${moeda(g.aluguel)} de ${g.conteineres} contêiner(es) + extras ${moeda(g.extras)})`,
      dif !== null ? h('span', { class: Math.abs(dif) > 1 ? 'texto-alerta' : '' }, Math.abs(dif) > 1 ? ` · diferença de ${moeda(dif)}` : ' · igual ao calculado') : null);
  };
  [mes, valor].forEach((x) => x.addEventListener('input', comparar)); comparar();
  const v = await modal(f ? 'Corrigir fatura' : 'Lançar fatura', h('div', { class: 'form' }, h('p', {}, rotuloContrato(k, d)),
    h('div', { class: 'form-2col' }, campo('Mês de referência *', mes), campo('Valor da fatura (R$) *', valor)), calc,
    campo('Número da nota fiscal', nota), campo(f?.doc_id ? 'Trocar o arquivo da fatura' : 'Arquivo da fatura (PDF ou foto)', arq), campo('Observação', obs),
    f?.conferida ? h('p', { class: 'aviso' }, icone('alerta'), 'Ao corrigir, a conferência é desfeita e precisa ser feita de novo.') : null),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (fn) => {
    const vv = lerValor(valor.value);
    if (!mes.value || mes.value > mesAtual) return toast('Mês inválido.', 'erro');
    if (!(vv > 0)) return toast('Informe o valor da fatura.', 'erro');
    const outra = !f && d.fatura(k.id, obra.id, mes.value);
    if (outra) return toast(`A fatura de ${fmtMes(mes.value)} já foi lançada. Use "Corrigir".`, 'erro');
    fn({ id: f?.id || crypto.randomUUID(), contrato_id: k.id, mes: mes.value, valor: vv, numero_nota: nota.value.trim(), observacao: obs.value.trim(),
      doc_id: f?.doc_id || '', _arq: arq.files[0] || null, _calculado: d.gastoMes(k.id, obra.id, mes.value).total, _nome: nomeUsuario() });
  } }]);
  if (!v) return;
  if (v._arq) {
    const a = await lerArquivo(v._arq, { obraId: obra.id, contratoId: k.id, tipo: 'FATURA' });
    if (!a) return;
    v.doc_id = a.id;
  }
  delete v._arq;
  await sync.enfileirar('cont.fatura.salvar', v, { obra_id: obra.id, versao_base: f?.versao ?? null, descricao: `Fatura ${fmtMes(v.mes)}: contrato ${k.numero}` });
  toast(mensagemFila(), 'ok');
  voltar();
}

function mesAnteriorOuAtual() {
  const h0 = hoje();
  // até o dia 10 a fatura costuma ser a do mês anterior
  if (Number(h0.slice(8, 10)) <= 10) { const a = Number(h0.slice(0, 4)), m = Number(h0.slice(5, 7)); return m === 1 ? (a - 1) + '-12' : a + '-' + String(m - 1).padStart(2, '0'); }
  return h0.slice(0, 7);
}

async function conferir({ obra, voltar }, d, k, f, g) {
  const desfazer = !!f.conferida;
  const obs = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'conferir-obs' });
  const dif = Math.round((Number(f.valor) - g.total) * 100) / 100;
  const v = await modal(desfazer ? 'Desfazer conferência' : 'Conferir fatura', h('div', { class: 'form' },
    h('p', {}, `${rotuloContrato(k, d)} · ${fmtMes(f.mes)}`),
    h('p', {}, `Fatura ${moeda(f.valor)} · calculado ${moeda(g.total)}` + (Math.abs(dif) > 1 ? ` · diferença de ${moeda(dif)}` : ' · sem diferença')),
    campo(desfazer ? 'Motivo *' : 'Observação', obs, !desfazer && Math.abs(dif) > 1 ? 'Explique a diferença (ex.: desconto negociado, cobrança indevida contestada).' : '')),
  [{ texto: 'Cancelar', valor: null }, { texto: desfazer ? 'Desfazer' : 'Marcar como conferida', classe: desfazer ? 'btn-perigo' : 'btn-pri', fn: (fn) => {
    if (desfazer && !obs.value.trim()) return toast('Informe o motivo.', 'erro');
    fn({ id: f.id, conferida: !desfazer, observacao: obs.value.trim(), _nome: nomeUsuario() });
  } }]);
  if (!v) return;
  await sync.enfileirar('cont.fatura.conferir', v, { obra_id: obra.id, descricao: (desfazer ? 'Conferência desfeita: ' : 'Fatura conferida: ') + fmtMes(f.mes) });
  toast(mensagemFila(), 'ok');
  voltar();
}

async function reajusteGrupo({ obra, voltar }, d, k) {
  const alvo = d.doContrato(k.id, obra.id).filter((c) => ATIVOS_LOCADO.includes(c.situacao));
  const data = h('input', { type: 'date', value: k.data_base && k.data_base > hoje() ? k.data_base : hoje(), 'data-teste': 'reajuste-vigencia' });
  const modo = h('select', { 'data-teste': 'reajuste-modo' }, h('option', { value: 'PERCENTUAL' }, 'Percentual sobre o valor atual'), h('option', { value: 'VALOR' }, 'Mesmo novo valor para todos'));
  const numero = h('input', { inputmode: 'decimal', 'data-teste': 'reajuste-numero', placeholder: 'Ex.: 4,5' });
  const mot = h('input', { maxlength: 300, value: k.indice && k.indice !== 'FIXO' ? 'Reajuste anual – ' + (k.indice === 'OUTRO' ? k.indice_outro : INDICES[k.indice]) : '', 'data-teste': 'reajuste-motivo' });
  const sel = new Set(alvo.map((c) => c.id));
  const prev = h('div');
  const rotNum = h('label', {}, 'Percentual (%) *');
  const previa = () => {
    rotNum.textContent = modo.value === 'PERCENTUAL' ? 'Percentual (%) *' : 'Novo valor mensal (R$) *';
    const n = modo.value === 'PERCENTUAL' ? Number(String(numero.value).replace(',', '.')) : lerValor(numero.value);
    trocar(prev, h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta' },
      h('tr', {}, ['', 'Contêiner', 'Atual', 'Novo'].map((x) => h('th', {}, x))),
      alvo.map((c) => {
        const atual = data.value ? ContCalculo.valorVigente(c, d.valores, data.value) : null;
        const fora = !data.value || data.value < c.data_instalacao;
        const novo = !fora && n && !Number.isNaN(n) ? ContCalculo.reajustar(atual, modo.value, n) : null;
        const chk = h('input', { type: 'checkbox', checked: sel.has(c.id) && !fora, disabled: fora, onchange: (e) => { if (e.target.checked) sel.add(c.id); else sel.delete(c.id); } });
        return h('tr', {}, h('td', {}, chk), h('td', {}, c.identificacao), h('td', {}, atual ? moeda(atual) : '—'),
          h('td', {}, fora ? 'instalado depois da vigência' : (novo ? moeda(novo) : '—')));
      }))));
  };
  [data, modo, numero].forEach((x) => x.addEventListener('input', previa)); modo.addEventListener('change', previa); previa();
  const v = await modal('Reajuste em grupo', h('div', { class: 'form' }, h('p', {}, rotuloContrato(k, d) + ` · ${alvo.length} contêiner(es) instalado(s) nesta obra`),
    h('div', { class: 'form-2col' }, campo('Vale a partir de *', data), campo('Forma', modo)),
    h('div', { class: 'campo' }, rotNum, numero), campo('Motivo *', mot), prev,
    h('p', { class: 'ajuda' }, 'O passado não muda: o novo valor vale da data de vigência em diante.')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Aplicar reajuste', classe: 'btn-pri', fn: (fn) => {
    const n = modo.value === 'PERCENTUAL' ? Number(String(numero.value).replace(',', '.')) : lerValor(numero.value);
    if (!data.value) return toast('Informe a data de vigência.', 'erro');
    if (!n || Number.isNaN(n) || (modo.value === 'PERCENTUAL' && (n <= -100 || n > 1000)) || (modo.value === 'VALOR' && n <= 0)) return toast(modo.value === 'PERCENTUAL' ? 'Percentual inválido.' : 'Informe o novo valor.', 'erro');
    if (!mot.value.trim()) return toast('Informe o motivo.', 'erro');
    const itens = alvo.filter((c) => sel.has(c.id) && data.value >= c.data_instalacao).map((c) => ({ conteiner_id: c.id, valor_id: crypto.randomUUID() }));
    if (!itens.length) return toast('Marque pelo menos um contêiner.', 'erro');
    fn({ contrato_id: k.id, reajuste_id: crypto.randomUUID(), vigencia_inicio: data.value, modo: modo.value, numero: n, motivo: mot.value.trim(), itens });
  } }]);
  if (!v) return;
  await sync.enfileirar('cont.reajuste.grupo', v, { obra_id: obra.id, descricao: `Reajuste em grupo: contrato ${k.numero} (${v.itens.length} contêiner(es))` });
  toast(mensagemFila(), 'ok');
  voltar();
}
