/**
 * Locações — relatórios (tela, Excel, CSV e PDF), importação por planilha, categorias de
 * máquina e locadoras. Relatórios e importação precisam de internet; cadastros funcionam offline.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, normalizar } from '../../core/ui.js';
import { chamar } from '../../core/api.js';
import { sync } from '../../core/sync.js';
import { exportarXlsx, baixarBase64, baixarBlob, carregarScript } from '../ferramentaria/comum.js';
import { dadosLoc, cabecalhoLoc, pode, moeda, mensagemFila, pendente, hoje } from './comum.js';
import { novaLocadora } from './maquinas.js';

const TIPOS = [
  ['CUSTOS', 'Custos por período', true], ['ATIVAS', 'Máquinas ativas', false], ['DEVOLVIDAS', 'Máquinas devolvidas', true],
  ['PARADAS', 'Paradas', true], ['FORNECEDORES', 'Locações por fornecedor', true], ['PROPRIAS_LOCADAS', 'Próprias × locadas', true]
];
const AGRUPAR = [['MAQUINA', 'Por máquina e mês'], ['MES', 'Por mês'], ['CATEGORIA', 'Por categoria'], ['LOCADORA', 'Por locadora'], ['OBRA', 'Por obra']];

export async function telaRelatoriosLoc(raiz, { obra, params, navegar }) {
  const d = await dadosLoc(obra.id);
  const abas = [pode('loc.relatorios') ? ['relatorios', 'Relatórios', 'relatorio'] : null,
    !d.regional && d.pode('loc.cadastros') && d.pode('loc.cadastrar') ? ['importar', 'Importar planilha', 'download'] : null,
    ['categorias', 'Categorias', 'lista'], ['locadoras', 'Locadoras', 'caminhao']].filter(Boolean);
  let aba = abas.find((a) => a[0] === params[0])?.[0] || abas[0][0];
  const nav = h('nav', { class: 'abas' });
  const area = h('div');
  const desenhar = () => {
    trocar(nav, abas.map(([id, n, ic]) => h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), 'data-teste': 'aba-' + id, onclick: () => { aba = id; desenhar(); } }, icone(ic), h('span', {}, n))));
    if (aba === 'importar') importar(area, obra);
    else if (aba === 'categorias') categorias(area, obra);
    else if (aba === 'locadoras') locadoras(area, obra);
    else relatorios(area, obra);
  };
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoLoc('Relatórios e cadastros', obra), nav, area));
  desenhar();
}

/* ============================== relatórios ============================== */
function relatorios(area, obra) {
  const regional = obra.id === 'REGIONAL';
  const tipo = h('select', { 'data-teste': 'rel-tipo' }, TIPOS.map(([k, n]) => h('option', { value: k }, n)));
  const agrupar = h('select', { 'data-teste': 'rel-agrupar' }, AGRUPAR.map(([k, n]) => h('option', { value: k }, n)));
  const abrangencia = h('select', {}, regional ? null : h('option', { value: obra.id }, 'Esta obra (' + obra.codigo + ')'), h('option', { value: '' }, 'Todas as minhas obras'));
  const de = h('input', { type: 'date', value: hoje().slice(0, 8) + '01', 'data-teste': 'rel-de' });
  const ate = h('input', { type: 'date', value: hoje(), 'data-teste': 'rel-ate' });
  const cDe = campo('De', de), cAte = campo('Até', ate), cAg = campo('Abertura', agrupar);
  const saida = h('div');
  const ajustar = () => { const p = TIPOS.find((t) => t[0] === tipo.value)[2]; cDe.hidden = !p; cAte.hidden = !p; cAg.hidden = tipo.value !== 'CUSTOS'; };
  tipo.addEventListener('change', ajustar); ajustar();
  const dados = () => ({ tipo: tipo.value, obra_id: abrangencia.value, de: de.value, ate: ate.value, agrupar: agrupar.value });
  const gerar = async () => {
    if (!navigator.onLine) return trocar(saida, h('p', { class: 'aviso' }, icone('nuvemOff'), 'Relatórios precisam de internet.'));
    trocar(saida, h('p', { class: 'carregando' }, 'Gerando…'));
    try {
      const r = await chamar('loc.relatorio', dados());
      const nome = `${r.titulo} ${hoje()}`;
      trocar(saida,
        h('p', { class: 'ajuda' }, `${r.titulo} · ${r.linhas.length} linha(s) · obra(s) ${r.obras.join(', ')} · gerado ${dataHora(r.gerado_em)}`),
        r.total ? h('p', { class: 'total-pedido' }, r.total.rotulo + ': ', h('strong', { 'data-teste': 'rel-total' }, moeda(r.total.valor))) : null,
        h('div', { class: 'barra-botoes' },
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-excel', onclick: () => exportarXlsx(r.titulo, r.colunas, r.linhas, nome + '.xlsx') }, icone('download'), 'Excel'),
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-csv', onclick: () => baixarCsv(r.colunas, r.linhas, nome + '.csv') }, icone('download'), 'CSV'),
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-pdf', onclick: async (ev) => {
            ev.target.disabled = true;
            try { const p = await chamar('loc.relatorio', { ...dados(), formato: 'pdf' }); baixarBase64(p.pdf_base64, p.pdf_nome, 'application/pdf'); } catch (e) { toast(e.message, 'erro'); }
            ev.target.disabled = false;
          } }, icone('download'), 'PDF')),
        r.linhas.length ? h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': 'rel-tabela' }, h('tr', {}, r.colunas.map((c) => h('th', {}, c))),
          r.linhas.slice(0, 500).map((l) => h('tr', { class: String(l[0]).startsWith('Total') ? 'linha-total' : '' }, l.map((c) => h('td', {}, c === null || c === undefined ? '' : (typeof c === 'number' ? c.toLocaleString('pt-BR') : String(c))))))))
          : vazio('Nenhum registro no período.', 'relatorio'),
        r.nota ? h('p', { class: 'ajuda' }, r.nota) : null,
        r.linhas.length > 500 ? h('p', { class: 'ajuda' }, 'Mostrando 500 linhas. Baixe o Excel para ver todas.') : null);
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };
  trocar(area, h('div', { class: 'filtros' }, campo('Relatório', tipo), campo('Abrangência', abrangencia), cDe, cAte, cAg,
    h('div', { class: 'filtros-botoes' }, h('button', { class: 'btn btn-pri', 'data-teste': 'rel-gerar', onclick: gerar }, 'Gerar'))), saida);
}

function baixarCsv(colunas, linhas, nome) {
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(typeof v === 'number' ? String(v).replace('.', ',') : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const txt = [colunas, ...linhas].map((l) => l.map(esc).join(';')).join('\r\n');
  baixarBlob(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }), nome);
}

/* ============================== importação ============================== */
const COLUNAS = ['codigo', 'descricao', 'categoria', 'marca', 'modelo', 'numero_serie', 'patrimonio', 'tipo', 'locadora', 'contrato', 'data_inicio',
  'modalidade', 'valor_diario', 'valor_mensal', 'previsao_devolucao', 'valor_compra', 'data_compra', 'observacao'];
const EXEMPLO = ['(apague esta linha) RETRO-01', 'Retroescavadeira 4x4', 'Escavação', 'JCB', '3CX', '', 'LOC-778', 'LOCADA', 'Nome ou CNPJ da locadora', 'CT-2026/15',
  '05/11/2026', 'MENSAL', '', '9000,00', '', '', '', ''];

function importar(area, obra) {
  const arquivo = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', 'data-teste': 'import-arquivo' });
  const saida = h('div');
  let linhas = [];
  const baixarModelo = async () => {
    await carregarScript('vendor/xlsx.mini.min.js');
    const d = await dadosLoc(obra.id);
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet([COLUNAS, EXEMPLO]), 'Máquinas');
    const ajuda = [['Campo', 'Como preencher'], ['codigo', 'Obrigatório, único na obra'], ['descricao', 'Obrigatória'],
      ['categoria', 'Uma destas: ' + d.categorias.filter((c) => c.ativo !== false).map((c) => c.nome).join(', ')], ['tipo', 'LOCADA ou PROPRIA'],
      ['locadora', 'Locada: nome ou CNPJ de uma locadora já cadastrada'], ['data_inicio', 'Locada: obrigatória (DD/MM/AAAA), não pode ser futura'],
      ['modalidade', 'Locada: DIARIA ou MENSAL'], ['valor_diario / valor_mensal', 'O da modalidade é obrigatório; o outro, opcional (referência)'],
      ['previsao_devolucao', 'Opcional'], ['valor_compra / data_compra', 'Própria: opcionais'], ['patrimonio', 'Opcional; não pode repetir entre máquinas ativas']];
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(ajuda), 'Instruções');
    window.XLSX.writeFile(wb, 'Modelo importação Máquinas.xlsx');
  };
  const ler = async () => {
    const f = arquivo.files[0];
    if (!f) return;
    await carregarScript('vendor/xlsx.mini.min.js');
    const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
    const bruto = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
    const chave = (k) => normalizar(k).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    linhas = bruto.map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [chave(k), String(v).trim()])))
      .filter((l) => Object.values(l).some((v) => v) && !String(Object.values(l)[0]).startsWith('(apague'));
    trocar(saida, h('p', {}, `${linhas.length} linha(s) lidas de "${f.name}".`), h('div', { class: 'barra-botoes' },
      h('button', { class: 'btn btn-sec', onclick: () => enviar(true) }, 'Conferir'), h('button', { class: 'btn btn-pri', 'data-teste': 'import-enviar', onclick: () => enviar(false) }, 'Importar')));
  };
  const enviar = async (simular) => {
    if (!navigator.onLine) return toast('A importação precisa de internet.', 'erro');
    trocar(saida, h('p', { class: 'carregando' }, simular ? 'Conferindo…' : 'Importando…'));
    try {
      const r = await chamar('loc.importar', { obra_id: obra.id, linhas, simular });
      if (r.erros.length) {
        trocar(saida, h('p', { class: 'msg-erro' }, `${r.erros.length} linha(s) com erro. Nada foi gravado. Corrija a planilha e envie de novo.`),
          h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': 'import-erros' }, h('tr', {}, h('th', {}, 'Linha'), h('th', {}, 'Problema')),
            r.erros.slice(0, 300).map((e) => h('tr', {}, h('td', {}, String(e.linha)), h('td', {}, e.mensagem))))));
      } else if (simular) {
        trocar(saida, h('p', { class: 'aviso aviso-ok' }, icone('ok'), `${r.validos} linha(s) prontas para importar.`), h('button', { class: 'btn btn-pri', onclick: () => enviar(false) }, 'Importar agora'));
      } else {
        trocar(saida, h('p', { class: 'aviso aviso-ok', 'data-teste': 'import-ok' }, icone('ok'), `${r.importados} máquina(s) importada(s).`));
        sync.sincronizar().catch(() => {});
      }
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };
  arquivo.addEventListener('change', ler);
  trocar(area, h('div', { class: 'form form-largo' },
    h('p', {}, 'Baixe o modelo, preencha uma linha por máquina e envie o arquivo. Se alguma linha tiver erro, nada é gravado e o app mostra o que corrigir. Cadastre as locadoras antes.'),
    h('button', { class: 'btn btn-sec', onclick: baixarModelo }, icone('download'), 'Baixar modelo (.xlsx)'),
    campo('Arquivo preenchido (.xlsx ou .csv)', arquivo), saida));
}

/* ============================== categorias ============================== */
async function categorias(area, obra) {
  const d = await dadosLoc(obra.id);
  const podeEditar = d.pode('loc.cadastros', '');
  const lista = d.categorias.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  trocar(area, podeEditar ? h('div', { class: 'barra' }, h('button', { class: 'btn btn-pri', 'data-teste': 'nova-categoria', onclick: () => editarCategoria(null, () => categorias(area, obra)) }, icone('mais'), 'Nova categoria')) : null,
    lista.length ? h('ul', { class: 'lista-cards' }, lista.map((c) => h('li', { class: 'item' },
      h('div', { class: 'item-principal' }, h('strong', {}, c.nome), c.descricao ? h('small', {}, c.descricao) : null,
        h('small', {}, d.maquinas.filter((m) => m.categoria_id === c.id).length + ' máquina(s)')),
      h('div', { class: 'item-selos' }, c.ativo === false ? h('span', { class: 'selo selo-neutro' }, 'Inativa') : null, pendente(c),
        podeEditar && c.versao !== undefined ? h('button', { class: 'btn btn-link', onclick: () => editarCategoria(c, () => categorias(area, obra)) }, icone('editar'), 'Editar') : null)))) : vazio('Nenhuma categoria.', 'lista'));
}

async function editarCategoria(c, voltar) {
  const nome = h('input', { maxlength: 60, value: c?.nome || '', 'data-teste': 'categoria-nome' });
  const desc = h('input', { maxlength: 200, value: c?.descricao || '' });
  const ativo = h('input', { type: 'checkbox', checked: c ? c.ativo !== false : true });
  const v = await modal(c ? 'Editar categoria' : 'Nova categoria', h('div', { class: 'form' }, campo('Nome *', nome), campo('Descrição', desc),
    h('label', { class: 'check' }, ativo, ' Ativa')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => (nome.value.trim() ? f({ id: c?.id || crypto.randomUUID(), nome: nome.value.trim(), descricao: desc.value.trim(), ativo: ativo.checked }) : toast('Informe o nome.', 'erro')) }]);
  if (!v) return;
  await sync.enfileirar('loc.categoria.salvar', v, { versao_base: c?.versao ?? null, descricao: 'Categoria de máquina: ' + v.nome });
  toast(mensagemFila(), 'ok'); voltar();
}

/* ============================== locadoras ============================== */
async function locadoras(area, obra) {
  const d = await dadosLoc(obra.id);
  const podeEditar = d.pode('loc.cadastros', '');
  const uso = (id) => d.maquinas.filter((m) => m.fornecedor_id === id).length;
  const lista = d.fornecedores.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  trocar(area, h('p', { class: 'ajuda' }, 'Mesmo cadastro de fornecedores e locadoras da Ferramentaria.'),
    podeEditar ? h('div', { class: 'barra' }, h('button', { class: 'btn btn-pri', onclick: async () => { if (await novaLocadora()) locadoras(area, obra); } }, icone('mais'), 'Nova locadora')) : null,
    lista.length ? h('ul', { class: 'lista-cards' }, lista.map((f) => h('li', { class: 'item' },
      h('div', { class: 'item-principal' }, h('strong', {}, f.nome), h('small', {}, [f.cnpj, f.contato, f.telefone].filter(Boolean).join(' · ') || '—'),
        h('small', {}, uso(f.id) + ' locação(ões)')),
      h('div', { class: 'item-selos' }, f.ativo === false ? h('span', { class: 'selo selo-neutro' }, 'Inativa') : null, pendente(f))))) : vazio('Nenhuma locadora cadastrada.', 'caminhao'));
}
