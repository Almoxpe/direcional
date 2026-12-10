/**
 * Ferramentaria — Relatórios (tela, Excel e PDF) e termos semanais (zip por obra, PDF por colaborador).
 * Precisa de internet: os relatórios são montados no servidor com todo o histórico.
 */
import { h, trocar, icone, toast, campo, vazio, dataHora } from '../../core/ui.js';
import { chamar } from '../../core/api.js';
import { db } from '../../core/db.js';
import { cabecalhoModulo, exportarXlsx, baixarBase64, pode } from './comum.js';

const TIPOS = [
  ['EM_USO', 'Equipamentos em uso', false], ['ATRASADOS', 'Devoluções em atraso', false], ['MOVIMENTACOES', 'Movimentações no período', true],
  ['PENDENCIAS', 'Pendências de funcionários', false], ['MANUTENCAO', 'Manutenções', true], ['INVENTARIO', 'Inventário de equipamentos', false],
  ['LACRES', 'Lacres', false], ['FUNCIONARIOS', 'Funcionários e equipamentos', false]
];

export async function telaRelatorios(raiz, { obra, params }) {
  let aba = params[0] === 'termos' ? 'termos' : 'relatorios';
  const nav = h('nav', { class: 'abas' });
  const area = h('div');
  const desenhar = () => {
    trocar(nav, [['relatorios', 'Relatórios', 'relatorio'], ['termos', 'Termos semanais', 'auditoria']].map(([id, n, ic]) =>
      h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), 'data-teste': 'aba-' + id, onclick: () => { aba = id; desenhar(); } }, icone(ic), h('span', {}, n))));
    if (aba === 'termos') termos(area, obra); else relatorios(area, obra);
  };
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoModulo('Relatórios e termos', obra), nav, area));
  desenhar();
}

const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife' }).format(new Date());

function relatorios(area, obra) {
  const tipo = h('select', { 'data-teste': 'rel-tipo' }, TIPOS.map(([k, n]) => h('option', { value: k }, n)));
  const inicioMes = hojeIso().slice(0, 8) + '01';
  const de = h('input', { type: 'date', value: inicioMes });
  const ate = h('input', { type: 'date', value: hojeIso() });
  const cDe = campo('De', de), cAte = campo('Até', ate);
  const saida = h('div');
  const ajustar = () => { const p = TIPOS.find((t) => t[0] === tipo.value)[2]; cDe.hidden = !p; cAte.hidden = !p; };
  tipo.addEventListener('change', ajustar); ajustar();
  let ultimo = null;
  const dados = () => ({ tipo: tipo.value, obra_id: obra.id === 'REGIONAL' ? '' : obra.id, de: de.value, ate: ate.value });
  const gerar = async () => {
    if (!navigator.onLine) return trocar(saida, h('p', { class: 'aviso' }, icone('nuvemOff'), 'Relatórios precisam de internet.'));
    trocar(saida, h('p', { class: 'carregando' }, 'Gerando…'));
    try {
      ultimo = await chamar('ferr.relatorio', dados());
      trocar(saida, h('p', { class: 'ajuda' }, `${ultimo.titulo} · ${ultimo.linhas.length} registro(s) · obra(s) ${ultimo.obras.join(', ')} · gerado ${dataHora(ultimo.gerado_em)}`),
        h('div', { class: 'barra-botoes' },
          h('button', { class: 'btn btn-sec', 'data-teste': 'rel-excel', onclick: () => exportarXlsx(ultimo.titulo, ultimo.colunas, ultimo.linhas, `${ultimo.titulo} ${hojeIso()}.xlsx`) }, icone('download'), 'Excel'),
          h('button', { class: 'btn btn-sec', onclick: async () => {
            try { const r = await chamar('ferr.relatorio', { ...dados(), formato: 'pdf' }); baixarBase64(r.pdf_base64, r.pdf_nome, 'application/pdf'); } catch (e) { toast(e.message, 'erro'); }
          } }, icone('download'), 'PDF')),
        ultimo.linhas.length ? h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela', 'data-teste': 'rel-tabela' }, h('tr', {}, ultimo.colunas.map((c) => h('th', {}, c))),
          ultimo.linhas.slice(0, 500).map((l) => h('tr', {}, l.map((c) => h('td', {}, c === null || c === undefined ? '' : String(c)))))))
          : vazio('Nenhum registro.', 'relatorio'),
        ultimo.linhas.length > 500 ? h('p', { class: 'ajuda' }, 'Mostrando 500 linhas. Baixe o Excel para ver todas.') : null);
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };
  trocar(area, h('div', { class: 'filtros' }, campo('Relatório', tipo), cDe, cAte,
    h('div', { class: 'filtros-botoes' }, h('button', { class: 'btn btn-pri', 'data-teste': 'rel-gerar', onclick: gerar }, 'Gerar'))), saida);
}

async function termos(area, obra) {
  if (!navigator.onLine) return trocar(area, h('p', { class: 'aviso' }, icone('nuvemOff'), 'Os termos precisam de internet.'));
  const obras = Object.fromEntries((await db.todos('OBRAS')).map((o) => [o.id, o.codigo]));
  trocar(area, h('p', { class: 'carregando' }, 'Carregando…'));
  const desenhar = async () => {
    let lista = [];
    try { lista = await chamar('ferr.termos.listar', { obra_id: obra.id === 'REGIONAL' ? '' : obra.id }); } catch (e) { return trocar(area, h('p', { class: 'msg-erro' }, e.message)); }
    const baixar = async (id, nomeArq) => { try { const r = await chamar('ferr.termos.baixar', { id }); baixarBase64(r.base64, nomeArq || r.nome, r.mime); } catch (e) { toast(e.message, 'erro'); } };
    // imprimir direto no aplicativo (8.2.5): abre o PDF do colaborador e chama a impressão; o arquivo mantém o nome do funcionário
    const imprimir = async (t) => {
      try {
        const r = await chamar('ferr.termos.baixar', { id: t.arquivo_id });
        const bin = atob(r.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new File([bytes], t.funcionario_nome + '.pdf', { type: 'application/pdf' }));
        const fr = h('iframe', { class: 'iframe-impressao', title: t.funcionario_nome, src: url });
        fr.addEventListener('load', () => {
          try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { window.open(url, '_blank'); }
          setTimeout(() => { fr.remove(); URL.revokeObjectURL(url); }, 60000);
        });
        document.body.append(fr);
      } catch (e) { toast(e.message, 'erro'); }
    };
    const ref = h('input', { type: 'date', value: hojeIso() });
    trocar(area,
      h('p', {}, 'Toda sexta-feira às 7h o sistema gera os termos da semana anterior (sexta a quinta), um PDF por colaborador com o nome do funcionário. Imprima direto daqui ou baixe o .zip.'),
      obra.id !== 'REGIONAL' ? h('div', { class: 'filtros' }, campo('Semana que termina antes de', ref), h('div', { class: 'filtros-botoes' },
        h('button', { class: 'btn btn-sec', 'data-teste': 'termos-gerar', onclick: async (ev) => {
          ev.target.disabled = true;
          try {
            let r;
            do { r = await chamar('ferr.termos.gerar', { obra_id: obra.id, referencia: ref.value + 'T12:00:00-03:00', enviar: false }); } while (r.pendente);
            toast(r.termos ? `${r.termos} termo(s) gerado(s).` : 'Nenhuma movimentação no período.', r.termos ? 'ok' : 'info');
            desenhar();
          } catch (e) { toast(e.message, 'erro'); ev.target.disabled = false; }
        } }, 'Gerar agora'))) : null,
      lista.length ? h('ul', { class: 'lista-cards' }, lista.map((g) => h('li', { class: 'item' },
        h('div', { class: 'item-principal' }, h('strong', {}, `${obras[g.obra_id] || ''} · ${dataHora(g.periodo_inicio).slice(0, 10)} a ${dataHora(g.periodo_fim).slice(0, 10)}`),
          h('small', {}, `${g.termos.length} colaborador(es)` + (g.enviado_em ? ' · enviado por e-mail ' + dataHora(g.enviado_em) : '')),
          h('details', {}, h('summary', {}, 'Ver colaboradores'), h('ul', { class: 'lista-simples' }, g.termos.map((t) => h('li', { class: 'termo-linha' },
            h('button', { class: 'btn btn-link', onclick: () => baixar(t.arquivo_id, t.funcionario_nome + '.pdf') }, t.funcionario_nome + '.pdf'),
            h('button', { class: 'btn btn-sec btn-peq', 'data-teste': 'termo-imprimir', onclick: () => imprimir(t) }, icone('relatorio'), 'Imprimir')))))),
        g.zip_arquivo_id ? h('button', { class: 'btn btn-pri', onclick: () => baixar(g.zip_arquivo_id) }, icone('download'), 'Baixar .zip') : null)))
        : vazio('Nenhum termo gerado ainda.', 'auditoria'));
  };
  await desenhar();
}

export const podeRelatorios = () => pode('ferr.relatorios');
