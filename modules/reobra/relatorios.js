/**
 * Reobra — relatórios (tela, Excel, CSV e PDF), importação por planilha (sobras e catálogo de
 * insumos), catálogo de insumos e feriados usados no prazo da BUILD.
 * Relatórios e importação precisam de internet; insumos e feriados funcionam offline.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, normalizar, paginar, barraPaginas, selo } from '../../core/ui.js';
import { chamar } from '../../core/api.js';
import { sync } from '../../core/sync.js';
import { db } from '../../core/db.js';
import { exportarXlsx, baixarBase64, baixarBlob, carregarScript } from '../ferramentaria/comum.js';
import { dadosReobra, cabecalhoReobra, pode, moeda, unidades, mensagemFila, pendente, feriadosNacionais, parametro } from './comum.js';

const TIPOS = [
  ['DISPONIVEIS', 'Sobras disponíveis', false], ['SOLICITACOES', 'Solicitações', true], ['TRANSFERENCIAS', 'Transferências realizadas', true],
  ['PRAZO_BUILD', 'Prazo da BUILD', true], ['ECONOMIA', 'Economia gerada', true]
];
const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife' }).format(new Date());

export async function telaRelatoriosReobra(raiz, { obra, params }) {
  const d = await dadosReobra(obra.id);
  const abas = [['relatorios', 'Relatórios', 'relatorio'],
    !d.regional && d.pode('reobra.cadastrar') ? ['importar', 'Importar planilha', 'download'] : null,
    ['insumos', 'Insumos', 'lista'],
    pode('parametros.editar') ? ['feriados', 'Feriados', 'relogio'] : null].filter(Boolean);
  let aba = abas.find((a) => a[0] === params[0])?.[0] || 'relatorios';
  const nav = h('nav', { class: 'abas' });
  const area = h('div');
  const desenhar = () => {
    trocar(nav, abas.map(([id, n, ic]) => h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), 'data-teste': 'aba-' + id, onclick: () => { aba = id; desenhar(); } }, icone(ic), h('span', {}, n))));
    if (aba === 'importar') importar(area, obra, d);
    else if (aba === 'insumos') insumos(area, obra);
    else if (aba === 'feriados') feriados(area, obra);
    else relatorios(area, obra);
  };
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoReobra('Relatórios e cadastros', obra), nav, area));
  desenhar();
}

/* ============================== relatórios ============================== */
function relatorios(area, obra) {
  const regional = obra.id === 'REGIONAL';
  const tipo = h('select', { 'data-teste': 'rel-tipo' }, TIPOS.map(([k, n]) => h('option', { value: k }, n)));
  const abrangencia = h('select', {}, regional ? null : h('option', { value: obra.id }, 'Esta obra (' + obra.codigo + ')'),
    h('option', { value: '' }, 'Todas as minhas obras / catálogo regional'));
  const de = h('input', { type: 'date', value: hojeIso().slice(0, 8) + '01' });
  const ate = h('input', { type: 'date', value: hojeIso() });
  const cDe = campo('De', de), cAte = campo('Até', ate);
  const saida = h('div');
  const ajustar = () => { const p = TIPOS.find((t) => t[0] === tipo.value)[2]; cDe.hidden = !p; cAte.hidden = !p; };
  tipo.addEventListener('change', ajustar); ajustar();
  const dados = () => ({ tipo: tipo.value, obra_id: abrangencia.value, de: de.value, ate: ate.value });
  const gerar = async () => {
    if (!navigator.onLine) return trocar(saida, h('p', { class: 'aviso' }, icone('nuvemOff'), 'Relatórios precisam de internet.'));
    trocar(saida, h('p', { class: 'carregando' }, 'Gerando…'));
    try {
      const r = await chamar('reobra.relatorio', dados());
      const nome = `${r.titulo} ${hojeIso()}`;
      trocar(saida,
        h('p', { class: 'ajuda' }, `${r.titulo} · ${r.linhas.length} registro(s) · obra(s) ${r.obras.join(', ')} · gerado ${dataHora(r.gerado_em)}`),
        r.total ? h('p', { class: 'total-pedido' }, r.total.rotulo + ': ', h('strong', { 'data-teste': 'rel-total' }, moeda(r.total.valor))) : null,
        h('div', { class: 'barra-botoes' },
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-excel', onclick: () => exportarXlsx(r.titulo, r.colunas, r.linhas, nome + '.xlsx') }, icone('download'), 'Excel'),
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-csv', onclick: () => baixarCsv(r.colunas, r.linhas, nome + '.csv') }, icone('download'), 'CSV'),
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-pdf', onclick: async (ev) => {
            ev.target.disabled = true;
            try { const p = await chamar('reobra.relatorio', { ...dados(), formato: 'pdf' }); baixarBase64(p.pdf_base64, p.pdf_nome, 'application/pdf'); } catch (e) { toast(e.message, 'erro'); }
            ev.target.disabled = false;
          } }, icone('download'), 'PDF')),
        r.linhas.length ? h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': 'rel-tabela' }, h('tr', {}, r.colunas.map((c) => h('th', {}, c))),
          r.linhas.slice(0, 500).map((l) => h('tr', {}, l.map((c) => h('td', {}, c === null || c === undefined ? '' : String(c)))))))
          : vazio('Nenhum registro.', 'relatorio'),
        r.linhas.length > 500 ? h('p', { class: 'ajuda' }, 'Mostrando 500 linhas. Baixe o Excel para ver todas.') : null);
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };
  trocar(area, h('div', { class: 'filtros' }, campo('Relatório', tipo), campo('Abrangência', abrangencia), cDe, cAte,
    h('div', { class: 'filtros-botoes' }, h('button', { class: 'btn btn-pri', 'data-teste': 'rel-gerar', onclick: gerar }, 'Gerar'))), saida);
}

function baixarCsv(colunas, linhas, nome) {
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(typeof v === 'number' ? String(v).replace('.', ',') : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const txt = [colunas, ...linhas].map((l) => l.map(esc).join(';')).join('\r\n');
  baixarBlob(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }), nome);
}

/* ============================== importação ============================== */
const MODELOS = {
  SOBRAS: { titulo: 'Sobras', colunas: ['codigo_insumo', 'descricao', 'unidade', 'quantidade', 'valor_medio', 'localizacao', 'observacao'],
    exemplo: ['(apague esta linha) 1020304', 'Cimento CP II 50 kg', 'SC', '12', '38,90', 'Almoxarifado', ''] },
  INSUMOS: { titulo: 'Insumos', colunas: ['codigo', 'descricao', 'unidade'], exemplo: ['(apague esta linha) 1020304', 'Cimento CP II 50 kg', 'SC'] }
};

function importar(area, obra, d) {
  const tipos = Object.entries(MODELOS).filter(([k]) => k === 'SOBRAS' || d.pode('reobra.gerir', ''));
  const tipo = h('select', { 'data-teste': 'import-tipo' }, tipos.map(([k, m]) => h('option', { value: k }, m.titulo)));
  const arquivo = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', 'data-teste': 'import-arquivo' });
  const saida = h('div');
  let linhas = [];
  const baixarModelo = async () => {
    await carregarScript('vendor/xlsx.mini.min.js');
    const m = MODELOS[tipo.value];
    const un = (await unidades()).join(', ');
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet([m.colunas, m.exemplo]), m.titulo);
    const ajuda = tipo.value === 'SOBRAS'
      ? [['Campo', 'Como preencher'], ['codigo_insumo', 'Código do insumo (obrigatório). Se já existir no catálogo, a unidade precisa ser a mesma.'],
        ['descricao', 'Obrigatória se o código ainda não existe no catálogo'], ['unidade', 'Uma destas: ' + un],
        ['quantidade', 'Maior que zero, até 3 casas decimais (vírgula ou ponto)'], ['valor_medio', 'R$ por unidade. Opcional.'], ['localizacao', 'Opcional']]
      : [['Campo', 'Como preencher'], ['codigo', 'Código único do insumo'], ['descricao', 'Obrigatória'], ['unidade', 'Uma destas: ' + un]];
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(ajuda), 'Instruções');
    window.XLSX.writeFile(wb, `Modelo importação ${m.titulo}.xlsx`);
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
      const r = await chamar('reobra.importar', { obra_id: obra.id, tipo: tipo.value, linhas, simular });
      if (r.erros.length) {
        trocar(saida, h('p', { class: 'msg-erro' }, `${r.erros.length} linha(s) com erro. Nada foi gravado. Corrija a planilha e envie de novo.`),
          h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': 'import-erros' }, h('tr', {}, h('th', {}, 'Linha'), h('th', {}, 'Problema')),
            r.erros.slice(0, 300).map((e) => h('tr', {}, h('td', {}, String(e.linha)), h('td', {}, e.mensagem))))));
      } else if (simular) {
        trocar(saida, h('p', { class: 'aviso aviso-ok' }, icone('ok'), `${r.validos} linha(s) prontas para importar.`),
          h('button', { class: 'btn btn-pri', onclick: () => enviar(false) }, 'Importar agora'));
      } else {
        trocar(saida, h('p', { class: 'aviso aviso-ok', 'data-teste': 'import-ok' }, icone('ok'), `${r.importados} registro(s) importado(s).`));
        sync.sincronizar().catch(() => {});
      }
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };
  arquivo.addEventListener('change', ler);
  trocar(area, h('div', { class: 'form form-largo' },
    h('p', {}, 'Baixe o modelo, preencha uma linha por material e envie o arquivo. Se alguma linha tiver erro, nada é gravado e o app mostra o que corrigir. Fotos podem ser incluídas depois, editando cada sobra.'),
    h('div', { class: 'form-linha' }, campo('O que importar', tipo), h('div', { class: 'campo' }, h('label', {}, ' '), h('button', { class: 'btn btn-sec', onclick: baixarModelo }, icone('download'), 'Baixar modelo (.xlsx)'))),
    campo('Arquivo preenchido (.xlsx ou .csv)', arquivo), saida));
}

/* ============================== insumos ============================== */
async function insumos(area, obra) {
  let pagina = 1;
  const busca = h('input', { type: 'search', placeholder: 'Código ou descrição', 'aria-label': 'Buscar insumo' });
  const lista = h('div');
  const d0 = await dadosReobra(obra.id);
  const gerir = d0.pode('reobra.gerir', '');
  const desenhar = async () => {
    const t = normalizar(busca.value);
    const todos = (await db.todos('INSUMOS')).filter((i) => !t || normalizar(i.codigo + ' ' + i.descricao).includes(t))
      .sort((a, b) => String(a.codigo).localeCompare(String(b.codigo), 'pt-BR', { numeric: true }));
    const pg = paginar(todos, pagina, 40);
    trocar(lista, h('p', { class: 'ajuda' }, `${todos.length} insumo(s). O catálogo é formado pelos códigos usados nos cadastros de sobras e pode ser importado por planilha.`),
      pg.itens.length ? h('ul', { class: 'lista-cards' }, pg.itens.map((i) => h('li', { class: 'item' + (i.ativo === false ? ' inativo' : '') },
        h('div', { class: 'item-principal' }, h('strong', {}, i.codigo + ' – ' + i.descricao), h('small', {}, 'Unidade ' + i.unidade)),
        h('div', { class: 'item-selos' }, i.ativo === false ? selo('Inativo', 'neutro') : null, pendente(i)),
        gerir && !String(i.id).startsWith('local-') ? h('button', { class: 'btn btn-sec', onclick: () => editarInsumo(obra, i, desenhar) }, 'Editar') : null)))
        : vazio('Nenhum insumo encontrado.', 'lista'),
      barraPaginas(pg, (p) => { pagina = p; desenhar(); }));
  };
  busca.addEventListener('input', () => { pagina = 1; desenhar(); });
  trocar(area, h('div', { class: 'barra' }, h('label', { class: 'busca' }, icone('busca'), busca),
    gerir ? h('button', { class: 'btn btn-pri', onclick: () => editarInsumo(obra, null, desenhar) }, icone('mais'), 'Novo insumo') : null), lista);
  await desenhar();
}

async function editarInsumo(obra, i, voltar) {
  const listaUn = await unidades();
  const cod = h('input', { maxlength: 40, value: i?.codigo || '', disabled: !!i, autocapitalize: 'characters' });
  const desc = h('input', { maxlength: 150, value: i?.descricao || '' });
  const un = h('select', {}, listaUn.map((u) => h('option', { value: u, selected: i?.unidade === u }, u)));
  const ativo = h('input', { type: 'checkbox', checked: i ? i.ativo !== false : true });
  const v = await modal(i ? 'Editar insumo' : 'Novo insumo', h('div', { class: 'form' }, campo('Código *', cod), campo('Descrição *', desc), campo('Unidade *', un),
    h('label', { class: 'check' }, ativo, 'Ativo')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => (!cod.value.trim() || !desc.value.trim() ? toast('Preencha código e descrição.', 'erro') : f(true)) }]);
  if (!v) return;
  await sync.enfileirar('reobra.insumo.salvar', { id: i?.id || crypto.randomUUID(), codigo: cod.value.trim().toUpperCase(), descricao: desc.value.trim(), unidade: un.value, ativo: ativo.checked },
    { obra_id: obra.id === 'REGIONAL' ? '' : obra.id, versao_base: i?.versao ?? null, descricao: 'Insumo ' + cod.value.trim() });
  toast(mensagemFila(), 'ok'); voltar();
}

/* ============================== feriados ============================== */
async function feriados(area, obra) {
  const ano = Number(hojeIso().slice(0, 4));
  const nacionaisLigado = String(await parametro('REOBRA_FERIADOS_NACIONAIS', 'SIM')).toUpperCase() !== 'NAO';
  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    const lista = d.feriados.slice().sort((a, b) => (a.data < b.data ? -1 : 1));
    const fmt = (txt) => txt.split('-').reverse().join('/');
    trocar(area,
      h('p', {}, 'O prazo de 72 horas úteis da BUILD conta só de segunda a sexta e pula os feriados. ' +
        (nacionaisLigado ? 'Os feriados nacionais (com Carnaval, Sexta-feira Santa e Corpus Christi) são calculados automaticamente. ' : 'Os feriados nacionais automáticos estão desligados (parâmetro REOBRA_FERIADOS_NACIONAIS). ') +
        'Cadastre aqui os feriados estaduais e municipais, para todas as obras ou só para uma.'),
      nacionaisLigado ? h('details', {}, h('summary', {}, 'Feriados nacionais de ' + ano), h('p', { class: 'ajuda' }, feriadosNacionais(ano).sort().map(fmt).join(' · '))) : null,
      h('div', { class: 'barra' }, h('span'), h('button', { class: 'btn btn-pri', 'data-teste': 'novo-feriado', onclick: () => editarFeriado(obra, d, null, desenhar) }, icone('mais'), 'Novo feriado')),
      lista.length ? h('ul', { class: 'lista-cards' }, lista.map((f) => h('li', { class: 'item' + (f.ativo === false ? ' inativo' : '') },
        h('div', { class: 'item-principal' }, h('strong', {}, fmt(f.data) + ' – ' + f.descricao), h('small', {}, f.obra_id ? 'Só a obra ' + d.codObra(f.obra_id) : 'Todas as obras')),
        h('div', { class: 'item-selos' }, f.ativo === false ? selo('Inativo', 'neutro') : null, pendente(f)),
        h('button', { class: 'btn btn-sec', onclick: () => editarFeriado(obra, d, f, desenhar) }, 'Editar')))) : vazio('Nenhum feriado cadastrado.', 'relogio'));
  };
  await desenhar();
}

async function editarFeriado(obra, d, f, voltar) {
  const data = h('input', { type: 'date', value: f?.data || '', 'data-teste': 'feriado-data' });
  const desc = h('input', { maxlength: 80, value: f?.descricao || '', placeholder: 'Ex.: Data Magna de Pernambuco', 'data-teste': 'feriado-desc' });
  const obras = Object.values(d.obrasR).filter((o) => o.ativo !== false).sort((a, b) => a.codigo.localeCompare(b.codigo));
  const sel = h('select', {}, h('option', { value: '' }, 'Todas as obras'), obras.map((o) => h('option', { value: o.id, selected: f?.obra_id === o.id }, o.codigo + ' – ' + (o.nome || ''))));
  const ativo = h('input', { type: 'checkbox', checked: f ? f.ativo !== false : true });
  const v = await modal(f ? 'Editar feriado' : 'Novo feriado', h('div', { class: 'form' }, campo('Data *', data), campo('Descrição *', desc), campo('Vale para', sel),
    h('label', { class: 'check' }, ativo, 'Ativo')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (fe) => (!data.value || !desc.value.trim() ? toast('Preencha a data e a descrição.', 'erro') : fe(true)) }]);
  if (!v) return;
  await sync.enfileirar('reobra.feriado.salvar', { id: f?.id || crypto.randomUUID(), data: data.value, descricao: desc.value.trim(), obra_id: sel.value, ativo: ativo.checked },
    { obra_id: '', versao_base: f?.versao ?? null, descricao: 'Feriado ' + data.value });
  toast(mensagemFila(), 'ok'); voltar();
}
