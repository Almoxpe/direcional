/**
 * Feedbacks — relatórios (tela, Excel, CSV e PDF) e critérios de avaliação (Administrador).
 * Relatórios precisam de internet; os critérios podem ser editados sem internet.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, selo } from '../../core/ui.js';
import { chamar } from '../../core/api.js';
import { sync } from '../../core/sync.js';
import { exportarXlsx, baixarBase64, baixarBlob } from '../ferramentaria/comum.js';
import { dadosFb, cabecalhoFb, pode, hoje, fmtDia, mensagemFila, pendente, LocCalculo } from './comum.js';

export async function telaRelatoriosFb(raiz, { obra, params }) {
  const abas = [pode('fb.relatorios') ? ['relatorios', 'Relatórios', 'relatorio'] : null, pode('fb.criterios') ? ['criterios', 'Critérios', 'lista'] : null].filter(Boolean);
  if (!abas.length) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoFb('Relatórios', obra), vazio('Sem permissão.', 'cadeado')));
  let aba = abas.find((a) => a[0] === params[0])?.[0] || abas[0][0];
  const nav = h('nav', { class: 'abas' });
  const area = h('div');
  const desenhar = async () => {
    trocar(nav, abas.map(([id, n, ic]) => h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), 'data-teste': 'aba-' + id, onclick: () => { aba = id; desenhar(); } }, icone(ic), h('span', {}, n))));
    if (aba === 'criterios') criterios(area);
    else relatorios(area, obra, await dadosFb(obra.id));
  };
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoFb('Relatórios', obra), nav, area));
  await desenhar();
}

function baixarCsv(colunas, linhas, nome) {
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(typeof v === 'number' ? String(v).replace('.', ',') : v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const txt = [colunas, ...linhas].map((l) => l.map(esc).join(';')).join('\r\n');
  baixarBlob(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }), nome);
}

/* ============================== relatórios ============================== */
function relatorios(area, obra, d) {
  const regional = obra.id === 'REGIONAL';
  const TIPOS = [['EVOLUCAO', 'Evolução semanal da equipe', true], d.pode('fb.individual') ? ['INDIVIDUAL', 'Avaliações individuais', true] : null,
    d.pode('fb.comparar') ? ['COMPARATIVO', 'Comparativo (ranking)', true] : null, ['ACOES', 'Planos de ação', true], ['PENDENCIAS', 'Pendências', false]].filter(Boolean);
  const tipo = h('select', { 'data-teste': 'rel-tipo' }, TIPOS.map(([k, n]) => h('option', { value: k }, n)));
  const agrupar = h('select', { 'data-teste': 'rel-agrupar' }, h('option', { value: 'PESSOA' }, 'Entre componentes'), h('option', { value: 'OBRA' }, 'Entre obras'));
  const abrangencia = h('select', { 'data-teste': 'rel-obra' }, regional ? null : h('option', { value: obra.id }, 'Esta obra (' + obra.codigo + ')'), h('option', { value: '' }, 'Todas as minhas obras'));
  const membro = h('select', { 'data-teste': 'rel-membro' }, h('option', { value: '' }, 'Todos'),
    d.membrosObra.map((m) => h('option', { value: m.id }, m.nome + (regional ? ' · ' + d.codObra(m.obra_id) : ''))));
  const de = h('input', { type: 'date', value: LocCalculo.txt(LocCalculo.dn(hoje()) - 7 * 12), 'data-teste': 'rel-de' });
  const ate = h('input', { type: 'date', value: hoje(), 'data-teste': 'rel-ate' });
  const cDe = campo('De', de), cAte = campo('Até', ate), cAg = campo('Comparar', agrupar), cMem = campo('Componente', membro);
  const saida = h('div');
  const ajustar = () => {
    const p = TIPOS.find((t) => t[0] === tipo.value)[2];
    cDe.hidden = !p; cAte.hidden = !p; cAg.hidden = tipo.value !== 'COMPARATIVO'; cMem.hidden = tipo.value !== 'INDIVIDUAL';
  };
  tipo.addEventListener('change', ajustar); ajustar();
  const dados = () => ({ tipo: tipo.value, obra_id: abrangencia.value, de: de.value, ate: ate.value, agrupar: agrupar.value, membro_id: membro.value });
  const gerar = async () => {
    if (!navigator.onLine) return trocar(saida, h('p', { class: 'aviso' }, icone('nuvemOff'), 'Relatórios precisam de internet.'));
    if (de.value && ate.value && ate.value < de.value) return trocar(saida, h('p', { class: 'msg-erro' }, 'O fim do período deve ser depois do início.'));
    trocar(saida, h('p', { class: 'carregando' }, 'Gerando…'));
    try {
      const r = await chamar('fb.relatorio', dados());
      const nome = `${r.titulo} ${hoje()}`;
      trocar(saida,
        h('p', { class: 'ajuda' }, `${r.titulo} · ${r.linhas.length} linha(s) · obra(s) ${r.obras.join(', ')}` +
          (r.semPeriodo ? '' : ` · ${fmtDia(r.periodo.de)} a ${fmtDia(r.periodo.ate)}`) + ` · gerado ${dataHora(r.gerado_em)}`),
        r.total ? h('p', { class: 'total-pedido' }, r.total.rotulo + ': ', h('strong', { 'data-teste': 'rel-total' }, String(r.total.valor))) : null,
        h('div', { class: 'barra-botoes' },
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-excel', onclick: () => exportarXlsx(r.titulo, r.colunas, r.linhas, nome + '.xlsx') }, icone('download'), 'Excel'),
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-csv', onclick: () => baixarCsv(r.colunas, r.linhas, nome + '.csv') }, icone('download'), 'CSV'),
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-pdf', onclick: async (ev) => {
            const bt = ev.currentTarget;
            bt.disabled = true;
            try { const p = await chamar('fb.relatorio', { ...dados(), formato: 'pdf' }); baixarBase64(p.pdf_base64, p.pdf_nome, 'application/pdf'); } catch (e) { toast(e.message, 'erro'); }
            bt.disabled = false;
          } }, icone('download'), 'PDF')),
        r.linhas.length ? h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': 'rel-tabela' }, h('tr', {}, r.colunas.map((c) => h('th', {}, c))),
          r.linhas.slice(0, 500).map((l) => h('tr', {}, l.map((c) => h('td', {}, c === null || c === undefined ? '' : (typeof c === 'number' ? c.toLocaleString('pt-BR') : String(c))))))))
          : vazio('Nenhum registro.', 'relatorio'),
        r.nota ? h('p', { class: 'ajuda' }, r.nota) : null,
        r.linhas.length > 500 ? h('p', { class: 'ajuda' }, 'Mostrando 500 linhas. Baixe o Excel para ver todas.') : null);
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };
  trocar(area, h('div', { class: 'filtros' }, campo('Relatório', tipo), campo('Abrangência', abrangencia), cMem, cAg, cDe, cAte,
    h('div', { class: 'filtros-botoes' }, h('button', { class: 'btn btn-pri', 'data-teste': 'rel-gerar', onclick: gerar }, 'Gerar'))), saida);
}

/* ============================== critérios (Administrador) ============================== */
async function criterios(area) {
  const d = await dadosFb('');
  const lista = d.criterios.slice().sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0));
  const voltar = () => criterios(area);
  trocar(area,
    h('p', { class: 'ajuda' }, 'Cada critério recebe de 1 a 5 estrelas; a nota é a média ponderada pelos pesos. Mudanças valem para as avaliações iniciadas depois (as já iniciadas guardam os critérios da época).'),
    h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-pri', 'data-teste': 'novo-criterio', onclick: () => editar(null, lista, voltar) }, icone('mais'), 'Novo critério')),
    h('ul', { class: 'lista-cards', 'data-teste': 'lista-criterios' }, lista.length ? lista.map((c, i) => h('li', {}, h('button', { class: 'item', 'data-teste': 'criterio-' + i, onclick: () => editar(c, lista, voltar) },
      h('div', { class: 'item-principal' }, h('strong', {}, c.nome), h('small', {}, c.descricao || '')),
      h('div', { class: 'item-selos' }, selo('Peso ' + String(c.peso).replace('.', ','), 'info'), c.ativo === false ? selo('Inativo', 'neutro') : null, pendente(c))))) : h('li', {}, vazio('Nenhum critério.', 'lista'))));
}

async function editar(c, lista, voltar) {
  const nome = h('input', { maxlength: 60, value: c?.nome || '', 'data-teste': 'crit-nome' });
  const desc = h('input', { maxlength: 300, value: c?.descricao || '' });
  const peso = h('input', { inputmode: 'decimal', value: c ? String(c.peso).replace('.', ',') : '1', 'data-teste': 'crit-peso' });
  const ordem = h('input', { type: 'number', value: c ? c.ordem : lista.length + 1 });
  const ativo = h('input', { type: 'checkbox', checked: c ? c.ativo !== false : true, 'data-teste': 'crit-ativo' });
  const v = await modal(c ? 'Editar critério' : 'Novo critério', h('div', { class: 'form' }, campo('Nome *', nome), campo('Descrição', desc),
    campo('Peso *', peso, 'De 0,1 a 10. Peso 2 conta o dobro de peso 1.'), campo('Ordem', ordem), h('label', { class: 'check' }, ativo, ' Ativo')),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => {
    const n = nome.value.trim();
    const p = Number(peso.value.replace(',', '.'));
    if (!n) return toast('Informe o nome.', 'erro');
    if (lista.some((x) => x.id !== c?.id && x.nome.toLowerCase() === n.toLowerCase())) return toast('Já existe um critério com este nome.', 'erro');
    if (!(p > 0 && p <= 10)) return toast('Peso: use um número de 0,1 a 10.', 'erro');
    if (!ativo.checked && !lista.some((x) => x.id !== c?.id && x.ativo !== false)) return toast('Mantenha pelo menos um critério ativo.', 'erro');
    f({ id: c?.id || crypto.randomUUID(), nome: n, descricao: desc.value.trim(), peso: p, ordem: Number(ordem.value) || 0, ativo: ativo.checked });
  } }]);
  if (!v) return;
  try {
    await sync.enfileirar('fb.criterio.salvar', v, { versao_base: c?.versao ?? null, descricao: 'Critério de feedback: ' + v.nome });
    toast(mensagemFila(), 'ok');
  } catch (e) { toast(e.message, 'erro'); }
  voltar();
}
