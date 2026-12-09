/**
 * REOBRA — Estoque parado (planilha do BI de Estoque).
 *  #/reobra/estoque               lista (da obra ou de todas as obras), avaliação, interesse e pedido
 *  #/reobra/estoque/importar      importar a planilha do BI (confere antes de gravar)
 *  #/reobra/estoque/unidades      importar a planilha de estoque com a unidade de cada código
 *  #/reobra/estoque/importacoes   histórico das importações
 * A avaliação e o interesse funcionam sem internet (fila de sincronização). As importações precisam de internet.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, normalizar, paginar, barraPaginas, selo } from '../../core/ui.js';
import { chamar } from '../../core/api.js';
import { sync } from '../../core/sync.js';
import { db } from '../../core/db.js';
import { auth } from '../../core/auth.js';
import { exportarXlsx, carregarScript } from '../ferramentaria/comum.js';
import {
  dadosReobra, cabecalhoReobra, pendente, fmtQtd, moeda, lerQtd, carrinho, mensagemFila, dataCurta, unidades,
  AVALIACOES, FAIXAS, diasParado, faixaDe, prazoVencido, sobraDoItem, seloAvaliacao
} from './comum.js';
import { adicionarAoPedido } from './sobras.js';

const voltarEstoque = ['#/reobra/estoque', 'Estoque parado'];

/** Só quem está vinculado à obra (ou o Administrador) avalia o item. */
function podeNaObra(d, perm, obraId) {
  if (auth.tem('*')) return true;
  const o = d.obrasR[obraId];
  return !!(o && Array.isArray(o.minhas_perms) && o.minhas_perms.includes(perm));
}
const podeImportar = (d) => auth.tem('*') || auth.tem('reobra.estoque.importar') ||
  Object.values(d.obrasR).some((o) => (o.minhas_perms || []).includes('reobra.estoque.importar'));

export async function telaEstoque(raiz, ctx) {
  const sub = ctx.params[0];
  if (sub === 'importar') return telaImportar(raiz, ctx, 'ESTOQUE');
  if (sub === 'unidades') return telaImportar(raiz, ctx, 'UNIDADES');
  if (sub === 'importacoes') return telaImportacoes(raiz, ctx);
  return telaLista(raiz, ctx);
}

/* ============================== lista ============================== */
const FILTRO = 'reobra_estoque_filtro';

async function telaLista(raiz, { obra, navegar }) {
  const regional = obra.id === 'REGIONAL';
  const salvo = (await db.meta(FILTRO)) || {};
  let escopo = regional ? 'TODAS' : (salvo.escopo || 'OBRA');
  let pagina = 1;
  const busca = h('input', { type: 'search', placeholder: 'Código ou descrição do material', 'aria-label': 'Buscar no estoque parado', 'data-teste': 'ep-busca' });
  const selObra = h('select', { 'aria-label': 'Obra', 'data-teste': 'ep-obra' });
  const selSit = h('select', { 'aria-label': 'Situação', 'data-teste': 'ep-situacao' },
    h('option', { value: '' }, 'Todas'), h('option', { value: 'PENDENTE' }, 'Aguardando avaliação'), h('option', { value: 'VENCIDO' }, 'Prazo para avaliar vencido'),
    h('option', { value: 'UTILIZAR' }, 'Será utilizado'), h('option', { value: 'SOBRA' }, 'Disponível para transferência'),
    h('option', { value: 'INTERESSE' }, 'Com interesse de outras obras'));
  const selFaixa = h('select', { 'aria-label': 'Dias parado', 'data-teste': 'ep-faixa' }, h('option', { value: '' }, 'Todas'), FAIXAS.map((f) => h('option', { value: f.id }, f.nome)));
  const selOrdem = h('select', { 'aria-label': 'Ordenar' },
    h('option', { value: 'valor' }, 'Maior valor parado'), h('option', { value: 'dias' }, 'Mais dias parado'),
    h('option', { value: 'obra' }, 'Obra e código'), h('option', { value: 'desc' }, 'Ordem alfabética'));
  if (salvo.situacao) selSit.value = salvo.situacao;
  if (salvo.faixa) selFaixa.value = salvo.faixa;
  if (salvo.ordem) selOrdem.value = salvo.ordem;
  const abas = h('div', { class: 'abas', role: 'tablist' });
  const indicadores = h('div', { class: 'indicadores indicadores-ferr' });
  const ultima = h('p', { class: 'ajuda' });
  const resumo = h('p', { class: 'ajuda' });
  const lista = h('div');
  const botoes = h('div', { class: 'barra-botoes' });
  let primeira = true;
  let filtrados = [];
  let D = null;

  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    D = d;
    const c = regional ? { itens: [] } : await carrinho(obra.id);
    const noPedido = new Set(c.itens.map((i) => i.sobra_id));
    if (primeira) {
      const obrasEp = [...new Set(d.estoque.map((r) => r.obra_id))].map((id) => d.obra(id) || { id, codigo: id }).sort((a, b) => String(a.codigo).localeCompare(String(b.codigo)));
      trocar(selObra, h('option', { value: '' }, 'Todas as obras'), obrasEp.map((o) => h('option', { value: o.id }, o.codigo + (o.nome ? ' – ' + o.nome : ''))));
      if (salvo.obra && escopo === 'TODAS' && obrasEp.some((o) => o.id === salvo.obra)) selObra.value = salvo.obra;
      primeira = false;
    }
    trocar(abas, regional ? null : [
      h('button', { class: 'aba' + (escopo === 'OBRA' ? ' aba-ativa' : ''), role: 'tab', 'data-teste': 'ep-aba-obra', onclick: () => { escopo = 'OBRA'; pagina = 1; guardar(); desenhar(); } }, 'Obra ' + obra.codigo),
      h('button', { class: 'aba' + (escopo === 'TODAS' ? ' aba-ativa' : ''), role: 'tab', 'data-teste': 'ep-aba-todas', onclick: () => { escopo = 'TODAS'; pagina = 1; guardar(); desenhar(); } }, 'Todas as obras')]);
    selObra.closest('.campo')?.toggleAttribute('hidden', escopo === 'OBRA');
    const base = d.estoque.filter((r) => (escopo === 'OBRA' ? r.obra_id === obra.id : (!selObra.value || r.obra_id === selObra.value)));
    const t = normalizar(busca.value);
    const sitOk = (r) => {
      const a = r.avaliacao || 'PENDENTE';
      switch (selSit.value) {
        case 'PENDENTE': return a === 'PENDENTE';
        case 'VENCIDO': return prazoVencido(r);
        case 'UTILIZAR': return a === 'UTILIZAR';
        case 'SOBRA': { const s = sobraDoItem(d, r); return !!(s && s.ativo && Number(s.qtd_disponivel) > 0); }
        case 'INTERESSE': return Array.isArray(r.interesses) && r.interesses.length > 0;
        default: return true;
      }
    };
    filtrados = base.filter((r) => sitOk(r) && (!selFaixa.value || faixaDe(diasParado(r)).id === selFaixa.value) &&
      (!t || normalizar(`${r.codigo_insumo} ${r.descricao}`).includes(t)));
    const ord = selOrdem.value;
    filtrados.sort(ord === 'dias' ? (a, b) => diasParado(b) - diasParado(a)
      : ord === 'obra' ? (a, b) => d.codObra(a.obra_id).localeCompare(d.codObra(b.obra_id)) || String(a.codigo_insumo).localeCompare(String(b.codigo_insumo))
        : ord === 'desc' ? (a, b) => String(a.descricao).localeCompare(String(b.descricao), 'pt-BR')
          : (a, b) => Number(b.valor_bi) - Number(a.valor_bi));

    // indicadores do escopo (sem os filtros de situação e faixa)
    const valor = base.reduce((s, r) => s + Number(r.valor_bi || 0), 0);
    const avaliados = base.filter((r) => (r.avaliacao || 'PENDENTE') !== 'PENDENTE');
    const vencidos = base.filter(prazoVencido);
    const sobras = base.filter((r) => { const s = sobraDoItem(d, r); return s && s.ativo && Number(s.qtd_disponivel) > 0; });
    const valorSobras = sobras.reduce((s, r) => { const so = sobraDoItem(d, r); return s + Number(so.qtd_disponivel) * Number(so.valor_medio || 0); }, 0);
    const ind = (rot, v, subt, cls, teste, sit) => h('button', { class: 'indicador ' + (cls || ''), 'data-teste': 'ep-ind-' + teste,
      onclick: () => { selSit.value = sit; pagina = 1; guardar(); desenhar(); } },
    h('span', { class: 'ind-rotulo' }, rot), h('strong', {}, String(v)), subt ? h('span', { class: 'ind-sub' }, subt) : null);
    trocar(indicadores,
      ind('Itens parados', base.length, moeda(valor) + ' parado', '', 'itens', ''),
      ind('Avaliados', base.length ? Math.round((avaliados.length * 100) / base.length) + '%' : '—', `${avaliados.length} de ${base.length}`, avaliados.length === base.length && base.length ? 'ind-ok' : '', 'avaliados', ''),
      ind('Aguardando avaliação', base.length - avaliados.length, vencidos.length ? vencidos.length + ' com prazo vencido' : 'sem prazo vencido', vencidos.length ? 'ind-erro' : (base.length - avaliados.length ? 'ind-alerta' : ''), 'pendentes', vencidos.length ? 'VENCIDO' : 'PENDENTE'),
      ind('Disponível para transferir', sobras.length, valorSobras ? moeda(valorSobras) : '', 'ind-ok', 'sobras', 'SOBRA'));
    const imps = (await db.todos('IMPORTACOES_ESTOQUE')).filter((i) => i.tipo === 'ESTOQUE').sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1));
    trocar(ultima, imps[0] ? `Última importação do BI: ${dataHora(imps[0].criado_em)} por ${imps[0].usuario_nome || '—'} (${imps[0].itens} itens).` : 'Nenhuma planilha do BI importada ainda.');
    const totalF = filtrados.reduce((s, r) => s + Number(r.valor_bi || 0), 0);
    trocar(resumo, `${filtrados.length} item(ns) · ${moeda(totalF)} parado`);
    trocar(botoes,
      podeImportar(d) ? h('a', { class: 'btn btn-pri', href: '#/reobra/estoque/importar', 'data-teste': 'ep-importar' }, icone('relatorio'), 'Importar planilha do BI') : null,
      podeImportar(d) ? h('a', { class: 'btn btn-sec', href: '#/reobra/estoque/unidades', 'data-teste': 'ep-unidades' }, icone('relatorio'), 'Importar unidades') : null,
      h('button', { class: 'btn btn-sec', 'data-teste': 'ep-excel', onclick: exportar }, icone('download'), 'Excel'),
      h('a', { class: 'btn btn-link', href: '#/reobra/estoque/importacoes' }, 'Histórico de importações'));

    const pg = paginar(filtrados, pagina, 30);
    trocar(lista, pg.itens.length ? h('ul', { class: 'lista-cards' }, pg.itens.map((r) => cartao(d, r, noPedido)))
      : vazio(d.estoque.length ? 'Nenhum item encontrado com esse filtro.' : 'O estoque parado aparece aqui depois da primeira importação da planilha do BI.', 'reciclar'),
    barraPaginas(pg, (p) => { pagina = p; desenhar(); window.scrollTo(0, 0); }));
  };

  const cartao = (d, r, noPedido) => {
    const dias = diasParado(r);
    const fx = faixaDe(dias);
    const a = r.avaliacao || 'PENDENTE';
    const propria = r.obra_id === obra.id;
    const podeAval = podeNaObra(d, 'reobra.estoque.avaliar', r.obra_id);
    const podePedir = !regional && !propria && d.pode('reobra.solicitar');
    const s = sobraDoItem(d, r);
    const sobraDisp = s && s.ativo && Number(s.qtd_disponivel) > 0 ? s : null;
    const interesses = Array.isArray(r.interesses) ? r.interesses : [];
    const meuInteresse = interesses.some((x) => x.obra_id === obra.id);
    return h('li', { class: 'item ep-item' + (a === 'UTILIZAR' ? ' ep-utilizar' : '') + (sobraDisp && a !== 'PENDENTE' ? ' ep-sobra' : '') + (prazoVencido(r) ? ' ep-vencido' : ''), 'data-teste': 'ep-item' },
      h('div', { class: 'item-principal' },
        h('strong', {}, r.codigo_insumo + ' – ' + r.descricao),
        h('span', {}, `Obra ${d.codObra(r.obra_id)} · ${fmtQtd(r.qtd_bi, r.unidade)}${r.unidade ? '' : ' (sem unidade)'} · ${moeda(r.valor_bi)} parado`),
        h('small', {}, [r.data_entrada ? 'Entrada ' + dataCurta(r.data_entrada + 'T15:00:00Z') : r.faixa, dias + ' dias parado',
          a === 'PENDENTE' && r.prazo_avaliacao ? 'Avaliar até ' + dataCurta(r.prazo_avaliacao) : '',
          a !== 'PENDENTE' && r.avaliado_por_nome ? 'Avaliado por ' + r.avaliado_por_nome + ' em ' + dataCurta(r.avaliado_em) : ''].filter(Boolean).join(' · ')),
        sobraDisp ? h('small', { class: 'texto-ok' }, `Disponível para transferência: ${fmtQtd(sobraDisp.qtd_disponivel, sobraDisp.unidade)}` +
          (Number(sobraDisp.qtd_reservada) > 0 ? ` · ${fmtQtd(sobraDisp.qtd_reservada, sobraDisp.unidade)} reservado em pedidos` : '')) : null,
        interesses.length ? h('small', { class: 'ep-interesse' }, icone('alerta'), 'Interesse: ' + interesses.map((x) => 'obra ' + d.codObra(x.obra_id)).join(', ')) : null,
        r.aviso ? h('small', { class: 'texto-alerta' }, r.aviso) : null),
      h('div', { class: 'item-selos' }, h('span', { class: 'selo ' + fx.cls }, fx.nome), seloAvaliacao(r, d), pendente(r)),
      h('div', { class: 'ep-acoes' },
        podeAval ? h('button', { class: 'btn ' + (a === 'PENDENTE' ? 'btn-pri' : 'btn-sec'), 'data-teste': 'ep-avaliar', onclick: () => avaliar(d, r) },
          a === 'PENDENTE' ? 'Avaliar' : 'Alterar avaliação') : null,
        podePedir && sobraDisp ? h('button', { class: 'btn ' + (noPedido.has(sobraDisp.id) ? 'btn-sec' : 'btn-pri'), 'data-teste': 'ep-solicitar',
          onclick: async () => { if (await adicionarAoPedido(obra, sobraDisp, navegar)) desenhar(); } }, icone('carrinho'), noPedido.has(sobraDisp.id) ? 'No pedido ✓' : 'Solicitar transferência') : null,
        podePedir && a === 'PENDENTE' && !sobraDisp ? h('button', { class: 'btn btn-sec', 'data-teste': 'ep-interesse', onclick: () => interesse(r, !meuInteresse) },
          meuInteresse ? 'Retirar interesse' : 'Tenho interesse') : null,
        s ? h('a', { class: 'btn btn-link', href: '#/reobra/sobra/' + s.id }, 'Ver sobra') : null));
  };

  const avaliar = async (d, r) => {
    const unid = await unidades();
    const opcao = (valor, titulo, texto) => h('label', { class: 'ep-opcao' }, h('input', { type: 'radio', name: 'ep-av', value: valor, checked: (r.avaliacao || '') === valor }),
      h('span', {}, h('strong', {}, titulo), h('small', {}, texto)));
    const q = h('input', { inputmode: 'decimal', placeholder: 'Até ' + fmtQtd(r.qtd_bi, r.unidade), 'data-teste': 'ep-qtd-sobra',
      value: r.avaliacao === 'SOBRA_PARCIAL' ? String(r.qtd_sobra).replace('.', ',') : '' });
    const selU = h('select', { 'data-teste': 'ep-unidade' }, h('option', { value: '' }, 'Escolha'), unid.map((u) => h('option', { value: u }, u)));
    const loc = h('input', { maxlength: 120, placeholder: 'Ex.: Almoxarifado, baia 3 (opcional)' });
    const blocoQtd = campo('Quantidade de sobra (' + (r.unidade || 'unidade') + ')', q, 'O restante fica como "será utilizado pela obra".');
    const blocoU = r.unidade ? null : campo('Unidade *', selU, 'Este código ainda não tem unidade cadastrada.');
    const blocoLoc = r.sobra_id ? null : campo('Localização da sobra', loc);
    const extras = h('div', { class: 'form' }, blocoQtd, blocoU, blocoLoc);
    const form = h('form', { class: 'form', onsubmit: (e) => e.preventDefault() },
      h('p', {}, h('strong', {}, r.codigo_insumo + ' – ' + r.descricao), h('br'),
        `Saldo no BI: ${fmtQtd(r.qtd_bi, r.unidade)} · ${moeda(r.valor_bi)} · ${diasParado(r)} dias parado`),
      h('p', { class: 'ajuda' }, 'Enquanto não for avaliado, todo o saldo fica disponível para outras obras pedirem.'),
      h('fieldset', { class: 'ep-opcoes' },
        opcao('UTILIZAR', 'Vou utilizar na obra', 'O item sai da lista de transferência e fica destacado para todos os engenheiros.'),
        opcao('SOBRA_TOTAL', 'Sobra total', 'Toda a quantidade continua disponível para outras obras pedirem.'),
        opcao('SOBRA_PARCIAL', 'Sobra parcial', 'Informe quanto sobra; o restante será utilizado.')),
      extras);
    const atualizar = () => {
      const v = form.querySelector('input[name=ep-av]:checked')?.value || '';
      blocoQtd.hidden = v !== 'SOBRA_PARCIAL';
      if (blocoU) blocoU.hidden = !v || v === 'UTILIZAR';
      if (blocoLoc) blocoLoc.hidden = !v || v === 'UTILIZAR';
    };
    form.addEventListener('change', atualizar);
    atualizar();
    const v = await modal('Avaliar estoque parado', form, [{ texto: 'Cancelar', valor: null },
      { texto: 'Salvar', classe: 'btn-pri', fn: (f) => f(form.querySelector('input[name=ep-av]:checked')?.value || '') }]);
    if (v === null || v === undefined) return;
    if (!v) return toast('Escolha uma opção.', 'erro');
    const payload = { id: r.id, avaliacao: v, _nome: auth.usuario?.nome || '' };
    if (v === 'SOBRA_PARCIAL') {
      const n = lerQtd(q.value);
      if (!(n > 0)) return toast('Informe a quantidade de sobra.', 'erro');
      if (n > Number(r.qtd_bi)) return toast(`A sobra não pode passar de ${fmtQtd(r.qtd_bi, r.unidade)}.`, 'erro');
      payload.qtd_sobra = n;
      if (n === Number(r.qtd_bi)) payload.avaliacao = 'SOBRA_TOTAL';
    }
    if (v !== 'UTILIZAR') {
      if (!r.unidade) {
        if (!selU.value) return toast('Escolha a unidade.', 'erro');
        payload.unidade = selU.value;
      }
      if (!r.sobra_id) { payload.sobra_id = crypto.randomUUID(); payload.localizacao = loc.value.trim(); }
      const s = r.sobra_id ? d.sobra(r.sobra_id) : null;
      const alvo = payload.avaliacao === 'SOBRA_TOTAL' ? Number(r.qtd_bi) : payload.qtd_sobra;
      if (s && alvo < Number(s.qtd_reservada)) return toast(`Há ${fmtQtd(s.qtd_reservada, s.unidade)} reservado em pedidos: a sobra não pode ser menor.`, 'erro');
    } else {
      const s = r.sobra_id ? d.sobra(r.sobra_id) : null;
      if (s && Number(s.qtd_reservada) > 0) return toast(`Há ${fmtQtd(s.qtd_reservada, s.unidade)} reservado em pedidos de outras obras. Cancele os pedidos antes.`, 'erro');
    }
    await sync.enfileirar('reobra.estoque.avaliar', payload, { obra_id: r.obra_id,
      descricao: 'Estoque parado: ' + (AVALIACOES[payload.avaliacao]?.nome || payload.avaliacao) + ' – ' + r.codigo_insumo });
    toast(mensagemFila(), 'ok');
    desenhar();
  };

  const interesse = async (r, quer) => {
    await sync.enfileirar('reobra.estoque.interesse', { id: r.id, interesse: quer, _nome: auth.usuario?.nome || '' }, { obra_id: obra.id,
      descricao: (quer ? 'Interesse em ' : 'Interesse retirado: ') + r.codigo_insumo });
    toast(quer ? 'Interesse registrado. O engenheiro da obra será avisado.' : 'Interesse retirado.', 'ok');
    desenhar();
  };

  const exportar = async () => {
    const d = D;
    const colunas = ['Obra', 'Cód. Insumo', 'Insumo', 'Unidade', 'Saldo no BI', 'Valor parado (R$)', 'Valor unitário (R$)', 'Data de entrada', 'Dias parado', 'Faixa',
      'Situação', 'Sobra informada', 'Disponível para transferência', 'Avaliado por', 'Avaliado em', 'Prazo para avaliar', 'Interesse de'];
    const linhas = filtrados.map((r) => {
      const s = sobraDoItem(d, r);
      const a = r.avaliacao || 'PENDENTE';
      return [d.codObra(r.obra_id), r.codigo_insumo, r.descricao, r.unidade || '', Number(r.qtd_bi), Number(r.valor_bi), Number(r.valor_unit), r.data_entrada || '',
        diasParado(r), faixaDe(diasParado(r)).nome, a === 'PENDENTE' && prazoVencido(r) ? 'Prazo vencido' : AVALIACOES[a].nome, a.startsWith('SOBRA') ? Number(r.qtd_sobra) : '',
        s && s.ativo ? Number(s.qtd_disponivel) : '', r.avaliado_por_nome || '', r.avaliado_em ? dataCurta(r.avaliado_em) : '',
        r.prazo_avaliacao ? dataCurta(r.prazo_avaliacao) : '', (r.interesses || []).map((x) => d.codObra(x.obra_id)).join(', ')];
    });
    if (!linhas.length) return toast('Nada para exportar com esse filtro.', 'erro');
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife' }).format(new Date());
    await exportarXlsx('Estoque parado', colunas, linhas, `Estoque parado ${escopo === 'OBRA' ? obra.codigo : 'regional'} ${hoje}.xlsx`);
  };

  const guardar = () => db.meta(FILTRO, { escopo, situacao: selSit.value, faixa: selFaixa.value, ordem: selOrdem.value, obra: selObra.value });
  [busca, selObra, selSit, selFaixa, selOrdem].forEach((el) => el.addEventListener(el === busca ? 'input' : 'change', () => { pagina = 1; guardar(); desenhar(); }));
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoReobra('Estoque parado', regional ? null : obra),
    abas, indicadores, ultima, botoes,
    h('div', { class: 'barra' }, h('label', { class: 'busca' }, icone('busca'), busca)),
    h('div', { class: 'filtros' }, campo('Obra', selObra), campo('Situação', selSit), campo('Dias parado', selFaixa), campo('Ordenar', selOrdem)),
    resumo, lista));
  await desenhar();
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== importação ============================== */
const chave = (k) => normalizar(k).replace(/[^a-z0-9]+/g, ' ').trim();
/** Colunas reconhecidas em cada planilha (pelo nome do cabeçalho, sem acento). */
const COLUNAS = {
  ESTOQUE: {
    obra: (k) => /^cod obra$|^codigo obra$|^cod da obra$|^obra$/.test(k), codigo: (k) => /^cod insumo$|^codigo insumo$|^cod do insumo$/.test(k),
    descricao: (k) => k === 'insumo' || k === 'descricao', ano: (k) => k === 'ano', mes: (k) => k === 'mes', dia: (k) => k === 'dia',
    qtd: (k) => /saldo/.test(k), valor: (k) => k === 'estoque parado' || /^valor/.test(k), faixa: (k) => k === 'dias parado'
  },
  UNIDADES: { codigo: (k) => /^cod insumo$|^codigo insumo$|^cod do insumo$|^codigo$/.test(k), descricao: (k) => k === 'insumo' || k === 'descricao', unidade: (k) => /^unidade|^und$|^un$/.test(k) }
};
const OBRIGATORIAS = { ESTOQUE: ['obra', 'codigo', 'qtd'], UNIDADES: ['codigo', 'unidade'] };
const NOMES_COL = { obra: 'Cód. Obra', codigo: 'Cód. Insumo', qtd: 'Soma de Saldo Est.', unidade: 'Unidade' };

/** Lê a 1ª aba que tiver o cabeçalho esperado (o cabeçalho pode estar abaixo de linhas de título). */
async function lerPlanilha(arquivo, tipo) {
  await carregarScript('vendor/xlsx.mini.min.js');
  const wb = window.XLSX.read(await arquivo.arrayBuffer(), { type: 'array' });
  const regras = COLUNAS[tipo];
  for (const nomeAba of wb.SheetNames) {
    const matriz = window.XLSX.utils.sheet_to_json(wb.Sheets[nomeAba], { header: 1, raw: true, defval: '', blankrows: false });
    for (let i = 0; i < Math.min(matriz.length, 30); i++) {
      const cab = matriz[i].map((c) => chave(c));
      const mapa = {};
      Object.entries(regras).forEach(([campoR, teste]) => { const j = cab.findIndex((k) => k && teste(k)); if (j >= 0) mapa[campoR] = j; });
      if (OBRIGATORIAS[tipo].every((c) => c in mapa)) {
        const linhas = matriz.slice(i + 1).map((l) => Object.fromEntries(Object.entries(mapa).map(([c, j]) => [c, typeof l[j] === 'string' ? l[j].trim() : l[j]])))
          .filter((l) => Object.values(l).some((v) => v !== '' && v !== null && v !== undefined));
        return { linhas, aba: nomeAba, linhaCabecalho: i + 1 };
      }
    }
  }
  throw new Error('Não encontrei as colunas ' + OBRIGATORIAS[tipo].map((c) => NOMES_COL[c]).join(', ') + ' em nenhuma aba da planilha.');
}

async function telaImportar(raiz, { obra }, tipo) {
  const d = await dadosReobra(obra.id);
  const titulo = tipo === 'ESTOQUE' ? 'Importar planilha do BI' : 'Importar unidades';
  if (!podeImportar(d)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoReobra(titulo, null, null, ...voltarEstoque), vazio('Seu perfil não importa planilhas do estoque parado.', 'alerta')));
    return;
  }
  const arquivo = h('input', { type: 'file', accept: '.xlsx,.xls,.xlsb,.csv', 'data-teste': 'ep-arquivo' });
  const saida = h('div');
  let lido = null;
  const acao = tipo === 'ESTOQUE' ? 'reobra.estoque.importar' : 'reobra.estoque.unidades';
  const tabela = (cols, linhas, teste) => h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': teste },
    h('tr', {}, cols.map((c) => h('th', {}, c))), linhas.map((l) => h('tr', {}, l.map((c) => h('td', {}, String(c)))))));

  const ler = async () => {
    const f = arquivo.files[0];
    if (!f) return;
    trocar(saida, h('p', { class: 'carregando' }, 'Lendo a planilha…'));
    try {
      lido = await lerPlanilha(f, tipo);
      lido.nome = f.name;
      if (tipo === 'UNIDADES') {
        // a planilha de estoque repete o código em várias linhas: manda cada código + unidade uma vez só
        const vistos = new Set();
        lido.linhas = lido.linhas.filter((l) => { const k = String(l.codigo).trim().toUpperCase() + '|' + String(l.unidade).trim().toUpperCase(); if (vistos.has(k)) return false; vistos.add(k); return true; });
      }
      await enviar(true);
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };

  const enviar = async (simular) => {
    if (!navigator.onLine) return trocar(saida, h('p', { class: 'msg-erro' }, 'A importação precisa de internet.'));
    trocar(saida, h('p', { class: 'carregando' }, simular ? `Conferindo ${lido.linhas.length} linha(s)…` : 'Gravando…'));
    try {
      const r = await chamar(acao, { arquivo: lido.nome, simular, linhas: lido.linhas, linha_inicial: lido.linhaCabecalho });
      trocar(saida, tipo === 'ESTOQUE' ? resumoEstoque(r, simular) : resumoUnidades(r, simular));
      if (!simular) sync.sincronizar().catch(() => {});
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };

  const avisos = (r) => (r.total_avisos ? [h('h3', { class: 'subtitulo' }, `${r.total_avisos} linha(s) ignorada(s)`),
    tabela(['Linha', 'Motivo'], r.avisos.map((a) => [a.linha, a.mensagem]), 'ep-avisos')] : null);

  const resumoEstoque = (r, simular) => [
    h('p', { class: 'aviso ' + (simular ? 'aviso-info' : 'aviso-ok'), 'data-teste': simular ? 'ep-conferido' : 'ep-importado' }, icone('ok'),
      simular ? `Planilha conferida: ${r.itens} item(ns) em ${r.por_obra.length} obra(s), ${moeda(r.valor_total)} parado. Nada foi gravado ainda.`
        : `Importação concluída: ${r.itens} item(ns), ${moeda(r.valor_total)} parado.`),
    h('ul', { class: 'lista-simples' },
      h('li', {}, `${r.linhas} linha(s) lidas` + (r.ignoradas ? `, ${r.ignoradas} em branco` : '') + '. Itens repetidos na mesma obra foram somados.'),
      h('li', {}, `${r.novos} item(ns) novo(s) no estoque parado; ${r.saidos} item(ns) saíram da planilha desde a última importação.`),
      r.sem_unidade ? h('li', {}, `${r.sem_unidade} código(s) ainda sem unidade: importe a planilha de unidades.`) : null,
      r.obras_novas.length ? h('li', { class: 'texto-alerta' }, (simular ? 'Obras que serão criadas: ' : 'Obras criadas: ') + r.obras_novas.join(', ') +
        '. O Administrador precisa vincular o engenheiro responsável.') : null,
      r.obras_inativas.length ? h('li', { class: 'texto-alerta' }, 'Obras inativas na planilha: ' + r.obras_inativas.join(', ') + '.') : null,
      !simular && r.ajustes?.length ? h('li', { class: 'texto-alerta' }, `${r.ajustes.length} sobra(s) reduzida(s) porque o saldo no BI caiu: ` +
        r.ajustes.slice(0, 10).map((a) => `${a.obra} ${a.codigo} (${fmtQtd(a.de)} → ${fmtQtd(a.para)})`).join('; ')) : null),
    tabela(['Obra', 'Itens', 'Valor parado'], r.por_obra.map((p) => [p.obra, p.itens, moeda(p.valor)]), 'ep-por-obra'),
    avisos(r),
    simular ? h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-pri', 'data-teste': 'ep-confirmar', onclick: () => enviar(false) }, 'Importar agora'))
      : h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-pri', href: '#/reobra/estoque' }, 'Ver estoque parado'))];

  const resumoUnidades = (r, simular) => [
    h('p', { class: 'aviso ' + (simular ? 'aviso-info' : 'aviso-ok'), 'data-teste': simular ? 'ep-conferido' : 'ep-importado' }, icone('ok'),
      simular ? `Planilha conferida: ${r.codigos} código(s) com unidade. Nada foi gravado ainda.` : `Unidades importadas: ${r.codigos} código(s).`),
    h('ul', { class: 'lista-simples' },
      h('li', {}, `${r.novos} código(s) novo(s) no catálogo de insumos, ${r.atualizados} com a unidade corrigida, ${r.iguais} já estavam certos.`),
      h('li', {}, `${r.estoque_atualizado} item(ns) do estoque parado ${simular ? 'vão receber' : 'receberam'} a unidade.`),
      r.unidades_novas.length ? h('li', {}, 'Unidades que entram na lista do app: ' + r.unidades_novas.join(', ') + '.') : null,
      r.total_conflitos ? h('li', { class: 'texto-alerta' }, `${r.total_conflitos} código(s) não mudaram porque já têm sobras com outra unidade: ` +
        r.conflitos.slice(0, 10).map((c) => `${c.codigo} (${c.atual} → ${c.planilha})`).join('; ')) : null),
    avisos(r),
    simular ? h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-pri', 'data-teste': 'ep-confirmar', onclick: () => enviar(false) }, 'Importar agora'))
      : h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-pri', href: '#/reobra/estoque' }, 'Ver estoque parado'))];

  arquivo.addEventListener('change', ler);
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoReobra(titulo, null, null, ...voltarEstoque),
    h('div', { class: 'form form-largo' },
      tipo === 'ESTOQUE'
        ? h('p', {}, 'Exporte a planilha do BI de Estoque em Excel e escolha o arquivo. O app reconhece as colunas Cód. Obra, Cód. Insumo, Insumo, Ano, Mês, Dia, ',
          'Soma de Saldo Est., Estoque Parado e Dias Parado, mesmo com linhas de título acima do cabeçalho. Antes de gravar, ele mostra o resumo para você conferir. ',
          'As avaliações dos engenheiros continuam valendo para os itens que já estavam na planilha.')
        : h('p', {}, 'Escolha a planilha de estoque que tem as colunas Cód. Insumo e Unidade. O app guarda a unidade de cada código no catálogo de insumos ',
          'e passa a usar essa unidade no estoque parado e nas sobras.'),
      campo('Arquivo (.xlsx, .xls ou .csv)', arquivo), saida)));
}

/* ============================== histórico ============================== */
async function telaImportacoes(raiz) {
  const imps = (await db.todos('IMPORTACOES_ESTOQUE')).sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1));
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoReobra('Histórico de importações', null, null, ...voltarEstoque),
    imps.length ? h('ul', { class: 'lista-cards' }, imps.map((i) => h('li', { class: 'item', 'data-teste': 'ep-importacao' },
      h('div', { class: 'item-principal' },
        h('strong', {}, (i.tipo === 'UNIDADES' ? 'Unidades' : 'Planilha do BI') + ' · ' + dataHora(i.criado_em)),
        h('span', {}, i.tipo === 'UNIDADES' ? `${i.itens} código(s): ${i.novos} novo(s), ${i.ajustes} corrigido(s)`
          : `${i.itens} item(ns) · ${moeda(i.valor_total)} · ${i.novos} novo(s) · ${i.saidos} saíram` + (i.ajustes ? ` · ${i.ajustes} sobra(s) ajustada(s)` : '')),
        h('small', {}, [i.usuario_nome, i.arquivo, i.obras_criadas ? 'Obras criadas: ' + i.obras_criadas.join(', ') : ''].filter(Boolean).join(' · '))),
      selo(i.tipo === 'UNIDADES' ? 'Unidades' : 'Estoque', i.tipo === 'UNIDADES' ? 'neutro' : 'info'))))
      : vazio('Nenhuma importação registrada.', 'relatorio')));
}
