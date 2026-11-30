/**
 * Caçambas — relatórios (tela, Excel, CSV e PDF), tabela de preços por fornecedor e tipo,
 * tipos de caçamba/caminhão e fornecedores (com a periodicidade da medição).
 * Relatórios precisam de internet; preços e cadastros funcionam offline.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, normalizar, selo } from '../../core/ui.js';
import { chamar } from '../../core/api.js';
import { sync } from '../../core/sync.js';
import { exportarXlsx, baixarBase64, baixarBlob } from '../ferramentaria/comum.js';
import {
  dadosCac, cabecalhoCac, pode, moeda, lerValor, mensagemFila, pendente, hoje, fmtDia, volTxt, nomeUsuario, MODALIDADES, PERIODICIDADES
} from './comum.js';
import { novoFornecedor } from './cacambas.js';

const TIPOS = [
  ['FINANCEIRO', 'Financeiro por período', true], ['FORNECEDORES', 'Comparação por fornecedor', true], ['MEDICOES', 'Medições', true],
  ['NA_OBRA', 'Na obra e pedidos em aberto', false], ['RESIDUOS', 'Resíduos por classe e destino', true], ['PENDENCIAS', 'Pendências', true]
];
const AGRUPAR = [['LANCAMENTO', 'Cada lançamento'], ['CACAMBA', 'Por caçamba ou caminhão'], ['TIPO', 'Por tipo'], ['FORNECEDOR', 'Por fornecedor'],
  ['MES', 'Por mês'], ['OBRA', 'Por obra']];
const ordenarNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
const ehAdmin = () => pode('*');

export async function telaRelatoriosCac(raiz, { obra, params }) {
  const d = await dadosCac(obra.id);
  const abas = [pode('cac.relatorios') ? ['relatorios', 'Relatórios', 'relatorio'] : null,
    ['precos', 'Tabela de preços', 'carrinho'], ['tipos', 'Tipos', 'lista'], ['fornecedores', 'Fornecedores', 'caminhao']].filter(Boolean);
  let aba = abas.find((a) => a[0] === params[0])?.[0] || abas[0][0];
  const nav = h('nav', { class: 'abas' });
  const area = h('div');
  const desenhar = () => {
    trocar(nav, abas.map(([id, n, ic]) => h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), 'data-teste': 'aba-' + id, onclick: () => { aba = id; desenhar(); } }, icone(ic), h('span', {}, n))));
    if (aba === 'precos') precos(area, obra);
    else if (aba === 'tipos') tipos(area, obra);
    else if (aba === 'fornecedores') fornecedores(area, obra);
    else relatorios(area, obra, d);
  };
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoCac('Relatórios e cadastros', obra), nav, area));
  desenhar();
}

/* ============================== relatórios ============================== */
function relatorios(area, obra, d) {
  const regional = obra.id === 'REGIONAL';
  const tipo = h('select', { 'data-teste': 'rel-tipo' }, TIPOS.map(([k, n]) => h('option', { value: k }, n)));
  const agrupar = h('select', { 'data-teste': 'rel-agrupar' }, AGRUPAR.map(([k, n]) => h('option', { value: k }, n)));
  const abrangencia = h('select', {}, regional ? null : h('option', { value: obra.id }, 'Esta obra (' + obra.codigo + ')'), h('option', { value: '' }, 'Todas as minhas obras'));
  const forn = h('select', { 'data-teste': 'rel-fornecedor' }, h('option', { value: '' }, 'Todos'), d.fornecedores.slice().sort(ordenarNome).map((f) => h('option', { value: f.id }, f.nome)));
  const de = h('input', { type: 'date', value: hoje().slice(0, 8) + '01', 'data-teste': 'rel-de' });
  const ate = h('input', { type: 'date', value: hoje(), 'data-teste': 'rel-ate' });
  const cDe = campo('De', de), cAte = campo('Até', ate), cAg = campo('Abertura', agrupar);
  const saida = h('div');
  const ajustar = () => { const p = TIPOS.find((t) => t[0] === tipo.value)[2]; cDe.hidden = !p; cAte.hidden = !p; cAg.hidden = tipo.value !== 'FINANCEIRO'; };
  tipo.addEventListener('change', ajustar); ajustar();
  const dados = () => ({ tipo: tipo.value, obra_id: abrangencia.value, de: de.value, ate: ate.value, agrupar: agrupar.value, fornecedor_id: forn.value });
  const fmtTotal = (t) => (t.moeda === false ? String(t.valor) : moeda(t.valor));
  const gerar = async () => {
    if (!navigator.onLine) return trocar(saida, h('p', { class: 'aviso' }, icone('nuvemOff'), 'Relatórios precisam de internet.'));
    if (de.value && ate.value && ate.value < de.value) return trocar(saida, h('p', { class: 'msg-erro' }, 'O fim do período deve ser depois do início.'));
    trocar(saida, h('p', { class: 'carregando' }, 'Gerando…'));
    try {
      const r = await chamar('cac.relatorio', dados());
      const nome = `${r.titulo} ${hoje()}`;
      trocar(saida,
        h('p', { class: 'ajuda' }, `${r.titulo} · ${r.linhas.length} linha(s) · obra(s) ${r.obras.join(', ')}` +
          (r.semPeriodo ? '' : ` · ${fmtDia(r.periodo.de)} a ${fmtDia(r.periodo.ate)}`) + ` · gerado ${dataHora(r.gerado_em)}`),
        r.total ? h('p', { class: 'total-pedido' }, r.total.rotulo + ': ', h('strong', { 'data-teste': 'rel-total' }, fmtTotal(r.total))) : null,
        h('div', { class: 'barra-botoes' },
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-excel', onclick: () => exportarXlsx(r.titulo, r.colunas, r.linhas, nome + '.xlsx') }, icone('download'), 'Excel'),
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-csv', onclick: () => baixarCsv(r.colunas, r.linhas, nome + '.csv') }, icone('download'), 'CSV'),
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-pdf', onclick: async (ev) => {
            const bt = ev.currentTarget;
            bt.disabled = true;
            try { const p = await chamar('cac.relatorio', { ...dados(), formato: 'pdf' }); baixarBase64(p.pdf_base64, p.pdf_nome, 'application/pdf'); } catch (e) { toast(e.message, 'erro'); }
            bt.disabled = false;
          } }, icone('download'), 'PDF')),
        r.linhas.length ? h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': 'rel-tabela' }, h('tr', {}, r.colunas.map((c) => h('th', {}, c))),
          r.linhas.slice(0, 500).map((l) => h('tr', { class: String(l[0]).startsWith('Total') ? 'linha-total' : '' },
            l.map((c) => h('td', {}, c === null || c === undefined ? '' : (typeof c === 'number' ? c.toLocaleString('pt-BR') : String(c))))))))
          : vazio('Nenhum registro.', 'relatorio'),
        r.nota ? h('p', { class: 'ajuda' }, r.nota) : null,
        r.linhas.length > 500 ? h('p', { class: 'ajuda' }, 'Mostrando 500 linhas. Baixe o Excel para ver todas.') : null);
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };
  trocar(area, h('div', { class: 'filtros' }, campo('Relatório', tipo), campo('Abrangência', abrangencia), campo('Fornecedor', forn), cDe, cAte, cAg,
    h('div', { class: 'filtros-botoes' }, h('button', { class: 'btn btn-pri', 'data-teste': 'rel-gerar', onclick: gerar }, 'Gerar'))), saida);
}

function baixarCsv(colunas, linhas, nome) {
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(typeof v === 'number' ? String(v).replace('.', ',') : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const txt = [colunas, ...linhas].map((l) => l.map(esc).join(';')).join('\r\n');
  baixarBlob(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }), nome);
}

/* ============================== tabela de preços ============================== */
async function precos(area, obra) {
  const d = await dadosCac(obra.id);
  const edita = !d.regional && d.pode('cac.precos');
  const verCancelados = h('input', { type: 'checkbox', 'data-teste': 'ver-cancelados' });
  const lista = h('div');
  const desenhar = () => {
    const h0 = hoje();
    const visiveis = d.precos.filter((p) => (verCancelados.checked || p.ativo !== false) && (d.regional ? (!p.obra_id || d.obrasL[p.obra_id]) : (!p.obra_id || p.obra_id === obra.id)));
    const grupos = {};
    visiveis.forEach((p) => { (grupos[p.fornecedor_id + '|' + p.tipo_id] = grupos[p.fornecedor_id + '|' + p.tipo_id] || []).push(p); });
    const chaves = Object.keys(grupos).sort((a, b) => {
      const [fa, ta] = a.split('|'); const [fb, tb] = b.split('|');
      return (d.fornecedor(fa)?.nome || '').localeCompare(d.fornecedor(fb)?.nome || '', 'pt-BR') || (d.tipo(ta)?.nome || '').localeCompare(d.tipo(tb)?.nome || '', 'pt-BR');
    });
    trocar(lista, chaves.length ? chaves.map((k) => {
      const [f, t] = k.split('|');
      const tipoX = d.tipo(t);
      const un = tipoX?.modalidade === 'BASCULANTE' ? 'viagem' : 'retirada';
      const vig = d.regional ? null : d.preco(obra.id, f, t, h0);
      return h('div', { class: 'bloco-tipo', 'data-teste': 'grupo-preco' },
        h('h3', {}, (d.fornecedor(f)?.nome || '—') + ' · ' + (tipoX?.nome || '—')),
        h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta tabela-cartoes' },
          h('tr', {}, ['A partir de', 'Por ' + un, 'Diária de permanência', 'Abrangência', 'Motivo', 'Registrado por', ''].map((c) => h('th', {}, c))),
          grupos[k].sort((a, b) => (a.vigencia_inicio < b.vigencia_inicio ? 1 : -1)).map((p) => h('tr', { class: p.ativo === false ? 'linha-cancelada' : '' },
            h('td', { 'data-rotulo': 'A partir de' }, fmtDia(p.vigencia_inicio)),
            h('td', { 'data-rotulo': 'Por ' + un }, h('strong', {}, moeda(p.valor_unitario))),
            h('td', { 'data-rotulo': 'Diária' }, Number(p.diaria_permanencia) > 0 ? `${moeda(p.diaria_permanencia)} após ${p.carencia_dias || 0} dia(s)` : '—'),
            h('td', { 'data-rotulo': 'Abrangência' }, p.obra_id ? (d.regional ? d.codObra(p.obra_id) : 'Esta obra') : 'Geral (todas as obras)'),
            h('td', { 'data-rotulo': 'Motivo' }, p.motivo || ''),
            h('td', { 'data-rotulo': 'Registrado por' }, [p.usuario_nome, p.criado_em ? dataHora(p.criado_em) : ''].filter(Boolean).join(' · ')),
            h('td', { class: 'celula-acoes' }, p.ativo === false ? selo('Cancelado', 'neutro') : null, vig && vig.id === p.id ? selo('Vigente hoje', 'ok') : null, pendente(p),
              edita && p.ativo !== false && p.versao !== undefined && (p.obra_id || ehAdmin())
                ? h('button', { class: 'btn btn-link', 'data-teste': 'cancelar-preco', onclick: () => cancelarPreco(obra, d, p, () => precos(area, obra)) }, 'Cancelar') : null))))));
    }) : vazio('Nenhum preço cadastrado. Sem preço, os lançamentos ficam com valor zero até o Almoxarife corrigir.', 'carrinho'));
  };
  verCancelados.addEventListener('change', desenhar);
  trocar(area, h('p', { class: 'ajuda' }, 'O preço vale a partir da data de vigência. Um preço desta obra prevalece sobre o geral. Mudar o preço não altera lançamentos já feitos.'),
    h('div', { class: 'barra' }, edita ? h('button', { class: 'btn btn-pri', 'data-teste': 'novo-preco', onclick: () => novoPreco(obra, d, () => precos(area, obra)) }, icone('mais'), 'Novo preço') : null,
      h('label', { class: 'check' }, verCancelados, ' Mostrar cancelados')),
    lista);
  desenhar();
}

async function novoPreco(obra, d, voltar) {
  const forn = h('select', { 'data-teste': 'preco-fornecedor' }, h('option', { value: '' }, 'Escolha o fornecedor'),
    d.fornecedores.filter((f) => f.ativo !== false).sort(ordenarNome).map((f) => h('option', { value: f.id }, f.nome)));
  const tipo = h('select', { 'data-teste': 'preco-tipo' }, h('option', { value: '' }, 'Escolha o tipo'),
    d.tipos.filter((t) => t.ativo !== false).sort(ordenarNome).map((t) => h('option', { value: t.id }, `${t.nome} (${MODALIDADES[t.modalidade]})`)));
  const vig = h('input', { type: 'date', value: hoje(), 'data-teste': 'preco-vigencia' });
  const valor = h('input', { inputmode: 'decimal', placeholder: 'R$', 'data-teste': 'preco-valor' });
  const diaria = h('input', { inputmode: 'decimal', placeholder: 'R$ (opcional)', 'data-teste': 'preco-diaria' });
  const carencia = h('input', { type: 'number', min: 0, max: 365, value: 0, inputmode: 'numeric', 'data-teste': 'preco-carencia' });
  const abr = h('select', { 'data-teste': 'preco-abrangencia' }, h('option', { value: 'OBRA' }, 'Só esta obra (' + obra.codigo + ')'),
    ehAdmin() ? h('option', { value: 'GERAL' }, 'Geral (todas as obras sem preço próprio)') : null);
  const motivo = h('input', { maxlength: 300, placeholder: 'Ex.: reajuste anual', 'data-teste': 'preco-motivo' });
  const rotUnit = h('label', {}, 'Valor por retirada (R$) *');
  const cDiaria = h('div', { class: 'form-2col' }, campo('Diária de permanência (R$)', diaria, 'Cobrada por dia além da carência, na troca ou na saída.'),
    campo('Carência (dias)', carencia));
  const atual = h('p', { class: 'ajuda' });
  const escopo = () => (abr.value === 'GERAL' ? '' : obra.id);
  const mesmos = () => d.precos.filter((p) => p.ativo !== false && p.fornecedor_id === forn.value && p.tipo_id === tipo.value && (p.obra_id || '') === escopo());
  const ajustar = () => {
    const t = d.tipo(tipo.value);
    const bas = t?.modalidade === 'BASCULANTE';
    rotUnit.textContent = bas ? 'Valor por viagem (R$) *' : 'Valor por retirada (R$) *';
    cDiaria.hidden = bas;
    const p = forn.value && tipo.value ? d.preco(obra.id, forn.value, tipo.value, vig.value || hoje()) : null;
    trocar(atual, p ? `Preço em vigor nessa data: ${moeda(p.valor_unitario)}${p.obra_id ? '' : ' (geral)'} desde ${fmtDia(p.vigencia_inicio)}.` : (forn.value && tipo.value ? 'Sem preço em vigor nessa data.' : ''));
  };
  [forn, tipo, vig, abr].forEach((x) => x.addEventListener('change', ajustar));
  const corpoValor = h('div', { class: 'campo' }, rotUnit, valor);
  rotUnit.setAttribute('for', valor.id = 'preco-valor-' + Math.random().toString(36).slice(2, 7));
  ajustar();
  const v = await modal('Novo preço', h('div', { class: 'form' }, campo('Fornecedor *', forn), campo('Tipo *', tipo),
    h('div', { class: 'form-2col' }, campo('A partir de *', vig), campo('Abrangência', abr)), atual, corpoValor, cDiaria,
    campo('Motivo', motivo, 'Obrigatório quando já existe preço (reajuste).')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    if (!forn.value || !tipo.value) return toast('Escolha o fornecedor e o tipo.', 'erro');
    if (!vig.value) return toast('Informe o início da vigência.', 'erro');
    const vu = lerValor(valor.value);
    if (!(vu > 0)) return toast('Informe o valor.', 'erro');
    const bas = d.tipo(tipo.value)?.modalidade === 'BASCULANTE';
    const di = bas || !diaria.value.trim() ? 0 : lerValor(diaria.value);
    if (!(di >= 0)) return toast('Diária de permanência inválida.', 'erro');
    const car = bas ? 0 : Number(carencia.value || 0);
    if (!(car >= 0 && car <= 365 && Math.floor(car) === car)) return toast('Carência: número inteiro de dias, de 0 a 365.', 'erro');
    const ms = mesmos();
    if (ms.some((p) => p.vigencia_inicio === vig.value)) return toast(`Já existe preço com vigência em ${fmtDia(vig.value)}. Cancele-o antes.`, 'erro');
    if (ms.length && !motivo.value.trim()) return toast('Informe o motivo do reajuste.', 'erro');
    f({ id: crypto.randomUUID(), fornecedor_id: forn.value, tipo_id: tipo.value, vigencia_inicio: vig.value, valor_unitario: vu, diaria_permanencia: di,
      carencia_dias: car, abrangencia: abr.value, motivo: motivo.value.trim(), _nome: nomeUsuario() });
  } }]);
  if (!v) return;
  await sync.enfileirar('cac.preco.salvar', v, { obra_id: obra.id, descricao: `Preço ${d.tipo(v.tipo_id)?.nome}: ${moeda(v.valor_unitario)} a partir de ${fmtDia(v.vigencia_inicio)}` });
  toast(mensagemFila(), 'ok'); voltar();
}

async function cancelarPreco(obra, d, p, voltar) {
  const mot = h('input', { maxlength: 300, 'data-teste': 'preco-motivo-cancelar' });
  const v = await modal('Cancelar preço', h('div', { class: 'form' },
    h('p', {}, `${d.fornecedor(p.fornecedor_id)?.nome || '—'} · ${d.tipo(p.tipo_id)?.nome || '—'} · ${moeda(p.valor_unitario)} a partir de ${fmtDia(p.vigencia_inicio)}`),
    h('p', { class: 'ajuda' }, 'Lançamentos já feitos com este preço não mudam. Os próximos usam o preço anterior (se houver).'), campo('Motivo *', mot)),
  [{ texto: 'Voltar', valor: null }, { texto: 'Cancelar preço', classe: 'btn-perigo', fn: (f) => {
    if (!mot.value.trim()) return toast('Informe o motivo.', 'erro');
    f({ id: p.id, motivo: mot.value.trim() });
  } }]);
  if (!v) return;
  await sync.enfileirar('cac.preco.cancelar', v, { obra_id: obra.id, descricao: 'Preço cancelado: ' + (d.tipo(p.tipo_id)?.nome || '') });
  toast(mensagemFila(), 'ok'); voltar();
}

/* ============================== tipos ============================== */
async function tipos(area, obra) {
  const d = await dadosCac(obra.id);
  const podeEditar = d.pode('cac.cadastros', '');
  const lista = d.tipos.slice().sort(ordenarNome);
  trocar(area, podeEditar ? h('div', { class: 'barra' }, h('button', { class: 'btn btn-pri', 'data-teste': 'novo-tipo', onclick: () => editarTipo(null, d, () => tipos(area, obra)) }, icone('mais'), 'Novo tipo')) : null,
    lista.length ? h('ul', { class: 'lista-cards' }, lista.map((t) => h('li', { class: 'item' },
      h('div', { class: 'item-principal' }, h('strong', {}, t.nome),
        h('small', {}, [MODALIDADES[t.modalidade], Number(t.volume_m3) > 0 ? volTxt(t.volume_m3) : '', t.descricao].filter(Boolean).join(' · ')),
        h('small', {}, d.cacambas.filter((c) => c.tipo_id === t.id).length + ' registro(s)')),
      h('div', { class: 'item-selos' }, t.ativo === false ? selo('Inativo', 'neutro') : null, pendente(t),
        podeEditar && t.versao !== undefined ? h('button', { class: 'btn btn-link', onclick: () => editarTipo(t, d, () => tipos(area, obra)) }, icone('editar'), 'Editar') : null))))
      : vazio('Nenhum tipo.', 'lista'));
}

async function editarTipo(t, d, voltar) {
  const emUso = t && d.cacambas.some((c) => c.tipo_id === t.id);
  const nome = h('input', { maxlength: 60, value: t?.nome || '', 'data-teste': 'tipo-nome' });
  const mod = h('select', { 'data-teste': 'tipo-modalidade', disabled: !!emUso }, Object.entries(MODALIDADES).map(([k, n]) => h('option', { value: k, selected: t?.modalidade === k }, n)));
  const vol = h('input', { inputmode: 'decimal', value: t && Number(t.volume_m3) > 0 ? String(t.volume_m3).replace('.', ',') : '', placeholder: 'Ex.: 5', 'data-teste': 'tipo-volume' });
  const desc = h('input', { maxlength: 200, value: t?.descricao || '' });
  const ativoChk = h('input', { type: 'checkbox', checked: t ? t.ativo !== false : true });
  const v = await modal(t ? 'Editar tipo' : 'Novo tipo de caçamba ou caminhão', h('div', { class: 'form' }, campo('Nome *', nome),
    campo('Modalidade *', mod, emUso ? 'Não pode mudar: já há registros deste tipo.' : 'Estacionária: cobrada por retirada. Basculante: cobrado por viagem.'),
    campo('Volume (m³)', vol), campo('Descrição', desc), h('label', { class: 'check' }, ativoChk, ' Ativo')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    const n = nome.value.trim();
    if (!n) return toast('Informe o nome.', 'erro');
    if (d.tipos.some((x) => x.id !== t?.id && normalizar(x.nome) === normalizar(n))) return toast('Já existe um tipo com este nome.', 'erro');
    const vm = vol.value.trim() ? lerValor(vol.value) : 0;
    if (!(vm >= 0 && vm <= 100)) return toast('Volume (m³): valor inválido.', 'erro');
    f({ id: t?.id || crypto.randomUUID(), nome: n, modalidade: mod.value, volume_m3: vm, descricao: desc.value.trim(), ativo: ativoChk.checked });
  } }]);
  if (!v) return;
  await sync.enfileirar('cac.tipo.salvar', v, { versao_base: t?.versao ?? null, descricao: 'Tipo de caçamba: ' + v.nome });
  toast(mensagemFila(), 'ok'); voltar();
}

/* ============================== fornecedores ============================== */
async function fornecedores(area, obra) {
  const d = await dadosCac(obra.id);
  const podeEditar = d.pode('cac.cadastros', '');
  const uso = (id) => d.cacambas.filter((c) => c.fornecedor_id === id).length;
  const lista = d.fornecedores.slice().sort(ordenarNome);
  trocar(area, h('p', { class: 'ajuda' }, 'Mesmo cadastro de fornecedores dos outros módulos. Aqui se define a periodicidade da medição de caçambas de cada um.'),
    podeEditar ? h('div', { class: 'barra' }, h('button', { class: 'btn btn-pri', 'data-teste': 'novo-fornecedor', onclick: async () => { if (await novoFornecedor()) fornecedores(area, obra); } },
      icone('mais'), 'Novo fornecedor')) : null,
    lista.length ? h('ul', { class: 'lista-cards' }, lista.map((f) => {
      const cfg = d.configDe(f.id);
      return h('li', { class: 'item', 'data-teste': 'item-fornecedor' },
        h('div', { class: 'item-principal' }, h('strong', {}, f.nome), h('small', {}, [f.cnpj, f.contato, f.telefone].filter(Boolean).join(' · ') || '—'),
          h('small', {}, 'Medição: ' + PERIODICIDADES[d.periodicidade(f.id)] + (cfg ? '' : ' (padrão)') +
            (cfg?.contato_medicao || cfg?.email_medicao ? ' · ' + [cfg.contato_medicao, cfg.email_medicao].filter(Boolean).join(' · ') : '')),
          h('small', {}, uso(f.id) + ' caçamba(s) ou caminhão(ões)')),
        h('div', { class: 'item-selos' }, f.ativo === false ? selo('Inativo', 'neutro') : null, pendente(f), pendente(cfg),
          podeEditar && f.versao !== undefined && (!cfg || cfg.versao !== undefined)
            ? h('button', { class: 'btn btn-link', 'data-teste': 'config-fornecedor', onclick: () => configFornecedor(f, cfg, d, () => fornecedores(area, obra)) }, icone('editar'), 'Medição') : null));
    })) : vazio('Nenhum fornecedor cadastrado.', 'caminhao'));
}

async function configFornecedor(f, cfg, d, voltar) {
  const per = h('select', { 'data-teste': 'config-periodicidade' }, Object.entries(PERIODICIDADES).map(([k, n]) => h('option', { value: k, selected: (cfg?.periodicidade || 'MENSAL') === k }, n)));
  const contato = h('input', { maxlength: 120, value: cfg?.contato_medicao || f.contato || '' });
  const email = h('input', { type: 'email', maxlength: 200, value: cfg?.email_medicao || f.email || '' });
  const obs = h('input', { maxlength: 300, value: cfg?.observacao || '' });
  const v = await modal('Medição do fornecedor', h('div', { class: 'form' }, h('p', {}, f.nome),
    campo('Periodicidade *', per, 'Semanal: segunda a domingo. Quinzenal: 1 a 15 e 16 ao fim do mês.'),
    campo('Contato para a medição', contato), campo('E-mail para a medição', email), campo('Observação', obs)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (fc) => {
    const e = email.value.trim();
    if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return toast('E-mail inválido.', 'erro');
    fc({ id: cfg?.id || crypto.randomUUID(), fornecedor_id: f.id, periodicidade: per.value, contato_medicao: contato.value.trim(), email_medicao: e, observacao: obs.value.trim() });
  } }]);
  if (!v) return;
  await sync.enfileirar('cac.config.salvar', v, { versao_base: cfg?.versao ?? null, descricao: 'Medição do fornecedor: ' + f.nome });
  toast(mensagemFila(), 'ok'); voltar();
}
