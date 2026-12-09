/**
 * Painel Gerencial Integrado — tela principal (#/painel), modo TV/Telão (#/painel/tv) e tetos mensais (#/painel/tetos).
 * Os números são calculados no aparelho com os dados da última sincronização (funciona sem internet).
 */
import { h, trocar, icone, vazio, selo, toast, relativo } from '../../core/ui.js';
import { db } from '../../core/db.js';
import { auth } from '../../core/auth.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import { obraAtiva } from '../menu/menu.js';
import { baixarBase64, baixarBlob } from '../ferramentaria/comum.js';
import { moeda } from '../reobra/comum.js';
import { PainelCalculo } from './calculo.js';
import { coletar, atencao, numeros, serieMensal, tetosPeriodo, tendenciaNotas, agora, obrasDoPainel, podePainel, paramNum, MODULOS_PAINEL } from './coleta.js';
import { barrasMensais, linha, barraTeto, CORES } from './graficos.js';
import './local.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const fmtDia = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—');
const nomeMes = (m) => MESES[Number(m.slice(5, 7)) - 1] + '/' + m.slice(0, 4);
const pct = (v) => (v === null || v === undefined ? '—' : String(v).replace('.', ',') + '%');
const nota = (v) => (v ? (Math.round(v * 100) / 100).toLocaleString('pt-BR') : '—');
const inteiro = (v) => Math.round(Number(v) || 0).toLocaleString('pt-BR');
const CATS = [['MAQUINAS', 'Máquinas', 'custo_maquinas', 'maquinas'], ['CONTEINERES', 'Contêineres', 'custo_conteineres', 'conteineres'], ['CACAMBAS', 'Caçambas', 'custo_cacambas', 'cacambas']];
const MOD_CUSTO = { MAQUINAS: 'LOC_MAQUINAS', CONTEINERES: 'LOC_CONTEINERES', CACAMBAS: 'CACAMBAS' };

/* ------------------------------ filtros guardados no aparelho ------------------------------ */
async function filtro() {
  const f = (await db.meta('painel_filtro')) || {};
  return { codigo: f.codigo || 'MES', de: f.de || '', ate: f.ate || '' };
}
const salvarFiltro = (f) => db.meta('painel_filtro', f);

/** Abre a tela de um módulo; na visão de várias obras, antes troca a obra ativa para a obra do item. */
async function abrirNoModulo(navegar, obraIdAtual, obraIdItem, destino) {
  if (obraIdItem && obraIdItem !== obraIdAtual) {
    await db.meta('obra_ativa', obraIdItem);
    toast('Obra ativa trocada para ' + ((await db.get('OBRAS', obraIdItem))?.codigo || '') + '.', 'info');
  }
  navegar(destino);
}

/* ================================== ROTEAMENTO ================================== */
export async function telaPainel(raiz, ctx) {
  if (!auth.tem('painel.ver')) return ctx.navegar('/menu');
  const obra = await obraAtiva();
  if (!obra) return ctx.navegar('/obras');
  if (ctx.params[0] === 'tv') return telaTv(raiz, { ...ctx, obra });
  if (ctx.params[0] === 'tetos') return telaTetos(raiz, { ...ctx, obra });
  return telaPrincipal(raiz, { ...ctx, obra });
}

/* ================================== BLOCOS ================================== */
/** Monta os dados e os blocos do Painel (usados na tela e no modo TV). */
async function montar(obra, f, navegar, { tv = false } = {}) {
  const C = await coletar(obra.id);
  const per = PainelCalculo.periodo(f.codigo, C.hoje, f.de, f.ate);
  const A = atencao(C);
  const obrasCusto = C.obras.filter((o) => C.podeCusto(o.id));
  const modsCusto = CATS.filter(([cat]) => C.mods.includes(MOD_CUSTO[cat]));
  const Ccusto = { ...C, obras: obrasCusto };
  const N = numeros(C, per.de, per.ate);
  const blocos = {};

  /* ---------- 1. Atenção agora ---------- */
  const varias = C.obras.length > 1;
  const codigo = (id) => C.obras.find((o) => o.id === id)?.codigo || '';
  blocos.atencao = h('section', { class: 'painel-bloco', 'data-teste': 'bloco-atencao' },
    h('h2', { class: 'painel-titulo' }, icone('alerta'), 'Atenção agora', A.length ? h('span', { class: 'contagem' }, String(A.length)) : null),
    A.length ? h('ul', { class: 'lista-atencao' }, A.slice(0, tv ? 12 : 200).map((x) => h('li', {},
      h('button', { class: 'item-atencao atencao-' + x.nivel, 'data-teste': 'atencao-item', onclick: tv ? null : () => abrirNoModulo(navegar, obra.id, x.obra_id, x.destino) },
        h('span', { class: 'atencao-marca' }, x.nivel === 'erro' ? 'Atrasado' : 'Atenção'),
        varias ? h('strong', { class: 'atencao-obra' }, codigo(x.obra_id)) : null,
        h('span', { class: 'atencao-texto' }, x.texto),
        h('span', { class: 'atencao-modulo' }, MODULOS_PAINEL[x.modulo].nome)))),
    tv && A.length > 12 ? h('li', { class: 'ajuda' }, `e mais ${A.length - 12} item(ns)…`) : null)
      : h('p', { class: 'painel-tudo-ok', 'data-teste': 'atencao-vazio' }, icone('ok'), 'Nada fora do prazo agora.'));

  /* ---------- 2. Custos do período ---------- */
  if (obrasCusto.length && modsCusto.length) {
    const Nc = numeros(Ccusto, per.de, per.ate);
    const ant = numeros(Ccusto, per.anterior.de, per.anterior.ate).total;
    const t = Nc.total;
    const tetos = tetosPeriodo(Ccusto, per.de, per.ate);
    const varPct = ant.custo_total > 0 ? Math.round(((t.custo_total - ant.custo_total) * 1000) / ant.custo_total) / 10 : null;
    const serie = serieMensal(Ccusto, per.ate);
    const tetoMensal = obrasCusto.reduce((s, o) => s + (PainelCalculo.tetos(C.D.metas, o.id).TOTAL || 0), 0);
    const cartao = (rot, valor, teto, cls, extra, teste) => {
      const sem = PainelCalculo.semaforo(valor, teto, C.alertaTeto);
      return h('div', { class: 'indicador painel-custo ' + (sem === 'VERMELHO' ? 'ind-erro' : sem === 'AMARELO' ? 'ind-alerta' : sem === 'VERDE' ? 'ind-ok' : '') + ' ' + (cls || ''), 'data-teste': 'custo-' + teste },
        h('span', { class: 'ind-rotulo' }, rot), h('strong', {}, moeda(valor)),
        teto > 0 ? [barraTeto(valor, teto, sem), h('span', { class: 'ind-sub' }, `${Math.round((valor * 100) / teto)}% do teto de ${moeda(teto)}`)] : null,
        extra ? h('span', { class: 'ind-sub' }, extra) : null);
    };
    const cobrado = [];
    if (C.mods.includes('LOC_CONTEINERES') && t.conteineres_faturado > 0) {
      const d = t.conteineres_faturado - t.conteineres_faturado_calculado;
      cobrado.push(h('li', {}, `Faturas de contêiner lançadas: ${moeda(t.conteineres_faturado)} (calculado nos mesmos meses: ${moeda(t.conteineres_faturado_calculado)}`,
        Math.abs(d) >= 0.01 ? h('strong', { class: d > 0 ? 'texto-erro' : '' }, `, diferença ${d > 0 ? '+' : ''}${moeda(d)}`) : ', sem diferença', ').'));
    }
    if (C.mods.includes('CACAMBAS') && t.cacambas_cobrado > 0) {
      const d = t.cacambas_cobrado - t.cacambas_cobrado_calculado;
      cobrado.push(h('li', {}, `Medições de caçamba cobradas: ${moeda(t.cacambas_cobrado)} (calculado: ${moeda(t.cacambas_cobrado_calculado)}`,
        Math.abs(d) >= 0.01 ? h('strong', { class: d > 0 ? 'texto-erro' : '' }, `, diferença ${d > 0 ? '+' : ''}${moeda(d)}`) : ', sem diferença', ').'));
    }
    if (C.mods.includes('LOC_MAQUINAS') && t.consertos_proprias > 0) cobrado.push(h('li', {}, `Consertos de máquinas próprias (fora do total): ${moeda(t.consertos_proprias)}.`));
    const ranking = obrasCusto.length > 1 ? obrasCusto.map((o) => ({ o, v: Nc.porObra[o.id].custo_total, teto: PainelCalculo.tetoPeriodo(PainelCalculo.tetos(C.D.metas, o.id).TOTAL || 0, per.de, per.ate) }))
      .sort((a, b) => b.v - a.v) : [];
    const maxR = Math.max(1, ...ranking.map((r) => r.v));
    blocos.custos = h('section', { class: 'painel-bloco', 'data-teste': 'bloco-custos' },
      h('h2', { class: 'painel-titulo' }, icone('relatorio'), 'Custos do período'),
      h('div', { class: 'indicadores painel-custos' },
        cartao('Total (' + modsCusto.map((c) => c[1].toLowerCase()).join(', ') + ')', t.custo_total, tetos.TOTAL, 'painel-custo-total',
          varPct === null ? 'Sem gasto no período anterior' : `${varPct >= 0 ? '+' : ''}${String(varPct).replace('.', ',')}% em relação a ${fmtDia(per.anterior.de).slice(0, 5)}–${fmtDia(per.anterior.ate)}`, 'total'),
        modsCusto.map(([cat, rot, campo]) => cartao(rot, t[campo] || 0, tetos[cat], '', null, cat.toLowerCase()))),
      cobrado.length ? h('ul', { class: 'painel-cobrado ajuda' }, cobrado) : null,
      h('h3', { class: 'subtitulo-menor' }, 'Últimos 12 meses'),
      h('div', { class: 'grafico-caixa', 'data-teste': 'grafico-mensal' }, barrasMensais(serie, { teto: tetoMensal })),
      h('div', { class: 'legenda' }, modsCusto.map(([, rot, , k]) => h('span', {}, h('i', { style: `background:${CORES[k]}` }), rot)),
        tetoMensal > 0 ? h('span', {}, h('i', { class: 'legenda-teto' }), 'Teto mensal') : null),
      ranking.length ? [h('h3', { class: 'subtitulo-menor' }, 'Obras do maior para o menor custo'),
        h('ol', { class: 'ranking', 'data-teste': 'ranking' }, ranking.map((r) => {
          const sem = PainelCalculo.semaforo(r.v, r.teto, C.alertaTeto);
          return h('li', {}, h('strong', {}, r.o.codigo), h('span', { class: 'ranking-barra' }, h('i', { class: 'teto-' + (sem || 'NEUTRO').toLowerCase(), style: `width:${Math.max(1, (r.v * 100) / maxR)}%` })),
            h('span', { class: 'ranking-valor' }, moeda(r.v), r.teto > 0 ? h('small', {}, ` · ${Math.round((r.v * 100) / r.teto)}% do teto`) : null));
        }))] : null);
  }

  /* ---------- 3. Indicadores de cada módulo ---------- */
  const ag = agora(C);
  const t = N.total;
  const verCusto = obrasCusto.length > 0;
  const tend = tendenciaNotas(C);
  const card = (cod, linhas, extra = null) => h('button', { class: 'painel-modulo', 'data-teste': 'mod-' + cod.toLowerCase(),
    onclick: tv ? null : () => navegar(MODULOS_PAINEL[cod].rota) },
  h('span', { class: 'painel-modulo-cab' }, icone(MODULOS_PAINEL[cod].icone), h('strong', {}, MODULOS_PAINEL[cod].nome)),
  h('dl', {}, linhas.filter(Boolean).map(([r, v, cls]) => [h('dt', {}, r), h('dd', { class: cls || '' }, v)])), extra);
  const cards = [];
  if (ag.FERRAMENTARIA) {
    const x = ag.FERRAMENTARIA;
    cards.push(card('FERRAMENTARIA', [['Em uso agora', inteiro(x.emUso)], ['Atrasadas', inteiro(x.atrasados), x.atrasados ? 'texto-erro' : ''],
      ['Em manutenção', inteiro(x.manutencao)], ['Devolvidas no prazo', t.ferr_devolucoes ? `${pct(t.ferr_pct_no_prazo)} (${t.ferr_no_prazo} de ${t.ferr_devolucoes})` : '—']]));
  }
  if (ag.REOBRA) {
    const x = ag.REOBRA;
    cards.push(card('REOBRA', [['Sobras disponíveis', inteiro(x.sobras) + (verCusto && x.valorSobras ? ' · ' + moeda(x.valorSobras) : '')],
      ['Recebidas no período', inteiro(t.reobra_recebidas)], verCusto ? ['Economia no período', moeda(t.reobra_economia), 'texto-ok'] : null,
      ['BUILD atrasadas', inteiro(x.build), x.build ? 'texto-erro' : ''],
      x.parados ? ['Estoque parado', inteiro(x.parados) + (verCusto ? ' · ' + moeda(x.valorParado) : '')] : null,
      x.parados ? ['Estoque parado avaliado', pct(x.pctAvaliado) + (x.epVencidos ? ` (${inteiro(x.epVencidos)} com prazo vencido)` : ''), x.epVencidos ? 'texto-erro' : ''] : null,
      verCusto && x.epTransferido ? ['Transferido do estoque parado', moeda(x.epTransferido), 'texto-ok'] : null]));
  }
  if (ag.LOC_MAQUINAS) {
    const x = ag.LOC_MAQUINAS;
    cards.push(card('LOC_MAQUINAS', [['Locadas na obra', inteiro(x.locadas)], ['Próprias', inteiro(x.proprias)], ['Paradas agora', inteiro(x.paradas), x.paradas ? 'texto-alerta' : ''],
      verCusto ? ['Custo no período', moeda(t.custo_maquinas)] : null]));
  }
  if (ag.LOC_CONTEINERES) {
    const x = ag.LOC_CONTEINERES;
    cards.push(card('LOC_CONTEINERES', [['Locados ativos', inteiro(x.locados)], ['Próprios', inteiro(x.proprios)], ['Retirada pedida', inteiro(x.pedidos)],
      verCusto ? ['Custo no período', moeda(t.custo_conteineres)] : null]));
  }
  if (ag.CACAMBAS) {
    const x = ag.CACAMBAS;
    cards.push(card('CACAMBAS', [['Estacionárias na obra', inteiro(x.naObra)], ['Retiradas + viagens no período', inteiro((t.cac_retiradas || 0) + (t.cac_viagens || 0))],
      ['Medições abertas / a aprovar', `${inteiro(x.abertas)} / ${inteiro(x.aAprovar)}`, x.aAprovar ? 'texto-alerta' : ''], verCusto ? ['Custo no período', moeda(t.custo_cacambas)] : null]));
  }
  if (ag.FEEDBACKS) {
    const x = ag.FEEDBACKS;
    const sem = PainelCalculo.semaforoNota(t.fb_nota_media, x.limite);
    cards.push(card('FEEDBACKS', [['Nota média no período', nota(t.fb_nota_media), sem === 'VERMELHO' ? 'texto-erro' : sem === 'AMARELO' ? 'texto-alerta' : sem ? 'texto-ok' : ''],
      ['Componentes na equipe', inteiro(x.componentes)], ['Ações em aberto', inteiro(x.acoesAbertas)]],
    tend.some((p) => p.nota) ? h('div', { class: 'painel-tendencia' }, h('small', {}, 'Últimas 8 semanas'),
      linha(tend.map((p) => ({ rotulo: 'Semana de ' + fmtDia(p.semana).slice(0, 5), valor: p.nota })), { alerta: x.limite })) : null));
  }
  blocos.modulos = h('section', { class: 'painel-bloco', 'data-teste': 'bloco-modulos' },
    h('h2', { class: 'painel-titulo' }, icone('modulos'), 'Indicadores de cada módulo'),
    cards.length ? h('div', { class: 'painel-modulos' }, cards) : vazio('Você não tem acesso a nenhum módulo nesta obra.', 'modulos'));

  /* ---------- 4. Comparativo entre obras ---------- */
  if (C.obras.length > 1) {
    const porObraA = {};
    A.forEach((x) => { const p = porObraA[x.obra_id] = porObraA[x.obra_id] || { erro: 0, alerta: 0 }; p[x.nivel] += x.qtd; });
    const cel = (txt, sem, teste) => h('td', { class: sem ? 'sem-' + sem.toLowerCase() : '', 'data-teste': teste || null }, txt);
    const temFb = !!ag.FEEDBACKS, temFerr = !!ag.FERRAMENTARIA;
    blocos.comparativo = h('section', { class: 'painel-bloco', 'data-teste': 'bloco-comparativo' },
      h('h2', { class: 'painel-titulo' }, icone('obra'), 'Comparativo entre obras'),
      h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-compacta painel-comparativo' },
        h('tr', {}, h('th', {}, 'Obra'), verCusto ? h('th', {}, 'Custo do período') : null, h('th', {}, 'Atrasados'), h('th', {}, 'Atenção'),
          temFerr ? h('th', {}, 'Devoluções no prazo') : null, temFb ? h('th', {}, 'Nota da equipe') : null),
        C.obras.map((o) => {
          const r = N.porObra[o.id];
          const teto = PainelCalculo.tetoPeriodo(PainelCalculo.tetos(C.D.metas, o.id).TOTAL || 0, per.de, per.ate);
          const p = porObraA[o.id] || { erro: 0, alerta: 0 };
          const fp = r.ferr_pct_no_prazo;
          return h('tr', { 'data-teste': 'comp-' + o.codigo },
            h('td', {}, h('strong', {}, o.codigo)),
            verCusto ? cel(C.podeCusto(o.id) ? moeda(r.custo_total) + (teto > 0 ? ` (${Math.round((r.custo_total * 100) / teto)}%)` : '') : '—',
              C.podeCusto(o.id) ? PainelCalculo.semaforo(r.custo_total, teto, C.alertaTeto) : '') : null,
            cel(inteiro(p.erro), p.erro ? 'VERMELHO' : 'VERDE'), cel(inteiro(p.alerta), p.alerta ? 'AMARELO' : 'VERDE'),
            temFerr ? cel(fp === null ? '—' : pct(fp), fp === null ? '' : fp >= 90 ? 'VERDE' : fp >= 70 ? 'AMARELO' : 'VERMELHO') : null,
            temFb ? cel(nota(r.fb_nota_media), PainelCalculo.semaforoNota(r.fb_nota_media, ag.FEEDBACKS.limite)) : null);
        }))),
      h('p', { class: 'ajuda' }, 'Verde: dentro do esperado. Amarelo: atenção (teto a partir de ' + C.alertaTeto + '%, devoluções no prazo abaixo de 90%, nota até 1 ponto acima do alerta). Vermelho: fora (teto estourado, atrasos, devoluções no prazo abaixo de 70%, nota abaixo do alerta).'));
  }
  return { C, per, A, N, blocos };
}

/* ================================== TELA PRINCIPAL ================================== */
async function telaPrincipal(raiz, { obra, navegar }) {
  let f = await filtro();
  const { todas } = await obrasDoPainel(obra.id);
  const lista = await db.todos('PAINEL_OBRAS');
  const obrasP = Object.fromEntries(lista.map((o) => [o.id, o]));
  const podeMetas = auth.tem('*') || todas.some((o) => podePainel(obrasP, 'painel.metas', o.id));
  let ultimo = null;

  const selObra = h('select', { 'data-teste': 'painel-obra', 'aria-label': 'Obra',
    onchange: async (e) => { await db.meta('obra_ativa', e.target.value); navegar('/painel'); } },
  auth.sessao?.regional ? h('option', { value: 'REGIONAL', selected: obra.id === 'REGIONAL' }, 'Todas as obras') : null,
  todas.map((o) => h('option', { value: o.id, selected: o.id === obra.id }, o.codigo + (o.nome ? ' – ' + o.nome : ''))));
  const selPer = h('select', { 'data-teste': 'painel-periodo', 'aria-label': 'Período' },
    Object.entries(PainelCalculo.PERIODOS).map(([k, v]) => h('option', { value: k, selected: k === f.codigo }, v)));
  const inDe = h('input', { type: 'date', value: f.de, 'aria-label': 'De', 'data-teste': 'painel-de' });
  const inAte = h('input', { type: 'date', value: f.ate, 'aria-label': 'Até', 'data-teste': 'painel-ate' });
  const datas = h('div', { class: 'painel-datas' }, h('label', {}, 'De ', inDe), h('label', {}, 'Até ', inAte));
  const mudar = async () => {
    f = { codigo: selPer.value, de: inDe.value, ate: inAte.value };
    await salvarFiltro(f);
    desenhar();
  };
  selPer.addEventListener('change', mudar);
  inDe.addEventListener('change', mudar);
  inAte.addEventListener('change', mudar);

  const corpo = h('div', { class: 'painel-corpo' });
  const rodape = h('p', { class: 'ajuda painel-rodape' });
  const resumoPer = h('p', { class: 'painel-periodo', 'data-teste': 'painel-periodo-txt' });

  const pdf = async (ev) => {
    if (!navigator.onLine) return toast('O PDF é gerado no servidor: conecte-se à internet. O CSV funciona offline.', 'info', 6000);
    const btn = ev.currentTarget;
    btn.disabled = true;
    try {
      const r = await chamar('painel.pdf', { obra_id: obra.id === 'REGIONAL' ? '' : obra.id, periodo: f.codigo, de: f.de, ate: f.ate });
      baixarBase64(r.pdf_base64, r.pdf_nome, 'application/pdf');
    } catch (e) { toast(e.message, 'erro'); }
    btn.disabled = false;
  };
  const csv = () => {
    if (!ultimo) return;
    const { C, per, N } = ultimo;
    const cols = ['Obra', 'De', 'Até', 'Máquinas (R$)', 'Contêineres (R$)', 'Caçambas (R$)', 'Total (R$)', 'Teto do período (R$)', 'Economia REOBRA (R$)',
      'Consertos de próprias (R$)', 'Caçambas retiradas', 'Caçambas viagens', 'Transferências REOBRA recebidas', 'Ferramentas devolvidas', 'Devolvidas no prazo (%)', 'Nota da equipe',
      'Atrasados agora', 'Atenção agora'];
    const n = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));
    const A = ultimo.A;
    const linhas = C.obras.map((o) => {
      const r = N.porObra[o.id];
      const c = C.podeCusto(o.id);
      const teto = PainelCalculo.tetoPeriodo(PainelCalculo.tetos(C.D.metas, o.id).TOTAL || 0, per.de, per.ate);
      const at = A.filter((x) => x.obra_id === o.id);
      return [o.codigo, fmtDia(per.de), fmtDia(per.ate), c ? n(r.custo_maquinas) : '', c ? n(r.custo_conteineres) : '', c ? n(r.custo_cacambas) : '', c ? n(r.custo_total) : '',
        c && teto ? n(teto) : '', c ? n(r.reobra_economia) : '', c ? n(r.consertos_proprias) : '', n(r.cac_retiradas), n(r.cac_viagens), n(r.reobra_recebidas), n(r.ferr_devolucoes),
        n(r.ferr_pct_no_prazo), n(r.fb_nota_media), at.filter((x) => x.nivel === 'erro').reduce((s, x) => s + x.qtd, 0), at.filter((x) => x.nivel === 'alerta').reduce((s, x) => s + x.qtd, 0)];
    });
    const esc = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const txt = [cols, ...linhas].map((l) => l.map(esc).join(';')).join('\r\n');
    baixarBlob(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }), `Painel ${per.de} a ${per.ate} - ${obra.codigo}.csv`);
  };
  const entrarTv = () => {
    try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch (e) { /* sem tela cheia */ }
    navegar('/painel/tv');
  };

  trocar(raiz, h('section', { class: 'conteudo painel' },
    h('div', { class: 'painel-cab' },
      h('div', {}, h('h1', { class: 'titulo-tela' }, 'Painel Gerencial'), resumoPer),
      h('div', { class: 'painel-acoes' },
        h('a', { class: 'btn btn-sec', href: '#/menu', 'data-teste': 'painel-menu' }, icone('modulos'), 'Menu'),
        h('button', { class: 'btn btn-sec', onclick: entrarTv, 'data-teste': 'painel-tv' }, icone('painel'), 'Modo TV'),
        h('button', { class: 'btn btn-sec', onclick: pdf, 'data-teste': 'painel-pdf' }, icone('download'), 'PDF'),
        h('button', { class: 'btn btn-sec', onclick: csv, 'data-teste': 'painel-csv' }, icone('download'), 'CSV'),
        podeMetas ? h('a', { class: 'btn btn-sec', href: '#/painel/tetos', 'data-teste': 'painel-tetos' }, icone('editar'), 'Tetos') : null)),
    h('div', { class: 'filtros painel-filtros' }, h('label', { class: 'campo' }, h('span', {}, 'Obra'), selObra), h('label', { class: 'campo' }, h('span', {}, 'Período'), selPer), datas),
    corpo, rodape));

  const desenhar = async () => {
    datas.hidden = selPer.value !== 'LIVRE';
    if (selPer.value === 'LIVRE' && (!inDe.value || !inAte.value)) {
      trocar(corpo, vazio('Escolha as datas de início e fim.', 'relogio'));
      return;
    }
    ultimo = await montar(obra, f, navegar);
    const { per, blocos } = ultimo;
    trocar(resumoPer, `${obra.id === 'REGIONAL' ? 'Todas as obras' : 'Obra ' + obra.codigo} · ${PainelCalculo.PERIODOS[per.codigo]}: ${fmtDia(per.de)} a ${fmtDia(per.ate)}`);
    trocar(corpo, blocos.atencao, blocos.custos || null, blocos.modulos, blocos.comparativo || null);
    trocar(rodape, `Calculado no aparelho com os dados da última sincronização (${relativo(await db.meta('ultima_sync'))}). ` +
      'Meses fechados usam a foto gravada no dia 1; o mês atual é calculado na hora.');
  };
  await desenhar();
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ================================== MODO TV / TELÃO ================================== */
async function telaTv(raiz, { obra, navegar }) {
  document.body.classList.add('modo-tv');
  const segundos = await paramNum('PAINEL_TV_SEGUNDOS', 20);
  let i = 0, timer = null, relogioT = null, wake = null, slides = [], ultimo = null;
  const area = h('div', { class: 'tv-area', 'data-teste': 'tv-area' });
  const pontos = h('div', { class: 'tv-pontos' });
  const hora = h('span', { class: 'tv-hora' });
  const titulo = h('span', { class: 'tv-titulo' });
  const sair = () => {
    try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch (e) { /* ok */ }
    navegar('/painel');
  };
  const tecla = (e) => {
    if (e.key === 'Escape') sair();
    if (e.key === 'ArrowRight') mostrar(i + 1, true);
    if (e.key === 'ArrowLeft') mostrar(i - 1, true);
  };
  trocar(raiz, h('section', { class: 'tv' },
    h('header', { class: 'tv-cab' },
      h('span', { class: 'tv-simbolo' }, h('img', { src: 'icons/simbolo-d.png', alt: '', width: 36, height: 36 })),
      h('div', {}, h('strong', {}, 'DIRECIONAL · Painel Gerencial'), titulo),
      hora,
      h('button', { class: 'btn tv-sair', onclick: sair, 'data-teste': 'tv-sair' }, icone('fechar'), 'Sair do modo TV')),
    area, pontos));
  const relogio = () => trocar(hora, new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Recife', dateStyle: 'short', timeStyle: 'short' }).format(new Date()));
  const mostrar = (n, manual = false) => {
    if (!slides.length) return;
    i = (n + slides.length) % slides.length;
    trocar(area, slides[i]);
    trocar(pontos, slides.map((_, k) => h('button', { class: 'tv-ponto' + (k === i ? ' ativo' : ''), 'aria-label': 'Tela ' + (k + 1), onclick: () => mostrar(k, true) })));
    if (manual) reiniciar();
  };
  const reiniciar = () => { clearInterval(timer); timer = setInterval(() => mostrar(i + 1), segundos * 1000); };
  const atualizar = async () => {
    const f = await filtro();
    ultimo = await montar(obra, f, navegar, { tv: true });
    const b = ultimo.blocos;
    slides = [b.atencao, b.custos, b.modulos, b.comparativo].filter(Boolean);
    trocar(titulo, `${obra.id === 'REGIONAL' ? 'Todas as obras' : 'Obra ' + obra.codigo} · ${PainelCalculo.PERIODOS[ultimo.per.codigo]} (${fmtDia(ultimo.per.de)} a ${fmtDia(ultimo.per.ate)})`);
    mostrar(Math.min(i, slides.length - 1));
  };
  const pedirWake = async () => { try { wake = await navigator.wakeLock?.request('screen'); } catch (e) { wake = null; } };
  const visivel = () => { if (document.visibilityState === 'visible') pedirWake(); };
  relogio();
  relogioT = setInterval(relogio, 30000);
  document.addEventListener('keydown', tecla);
  document.addEventListener('visibilitychange', visivel);
  pedirWake();
  await atualizar();
  reiniciar();
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  const parar = sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) atualizar(); });
  return () => {
    clearInterval(timer); clearInterval(relogioT); parar();
    document.removeEventListener('keydown', tecla);
    document.removeEventListener('visibilitychange', visivel);
    try { wake?.release(); } catch (e) { /* ok */ }
    document.body.classList.remove('modo-tv');
  };
}

/* ================================== TETOS MENSAIS ================================== */
async function telaTetos(raiz, { obra, navegar }) {
  const { todas, obrasP } = await obrasDoPainel(obra.id);
  const obras = todas.filter((o) => podePainel(obrasP, 'painel.metas', o.id));
  if (!obras.length) return navegar('/painel');
  const categorias = PainelCalculo.CATEGORIAS;
  const txt = (v) => (Number(v) > 0 ? Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
  const desenhar = async () => {
    const metas = (await db.todos('PAINEL_METAS')).filter((m) => m.ativo !== false);
    const meta = (oid, cat) => metas.find((m) => m.obra_id === oid && m.categoria === cat);
    const campos = {};
    const linhas = obras.map((o) => {
      campos[o.id] = {};
      return h('tr', { 'data-teste': 'teto-' + o.codigo }, h('td', {}, h('strong', {}, o.codigo)),
        categorias.map((cat) => {
          const m = meta(o.id, cat);
          const inp = h('input', { inputmode: 'decimal', class: 'input-teto', value: txt(m?.valor), placeholder: 'sem teto', 'aria-label': `Teto de ${PainelCalculo.NOMES_CATEGORIA[cat]} da obra ${o.codigo}`,
            'data-teste': `teto-${o.codigo}-${cat}` });
          campos[o.id][cat] = { inp, m };
          return h('td', { 'data-rotulo': PainelCalculo.NOMES_CATEGORIA[cat] }, inp);
        }));
    });
    const salvar = async () => {
      let n = 0;
      try {
        for (const o of obras) {
          for (const cat of categorias) {
            const { inp, m } = campos[o.id][cat];
            const novo = inp.value.trim();
            const antes = txt(m?.valor);
            if (novo === antes) continue;
            if (novo && !/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(novo)) throw new Error(`Valor inválido em ${o.codigo} – ${PainelCalculo.NOMES_CATEGORIA[cat]}: use, por exemplo, 15000 ou 15.000,00.`);
            await sync.enfileirar('painel.meta.salvar', { id: m?.id || crypto.randomUUID(), categoria: cat, valor: novo || '0' },
              { obra_id: o.id, versao_base: m?.versao ?? null, descricao: `Teto de ${PainelCalculo.NOMES_CATEGORIA[cat]} – ${o.codigo}` });
            n++;
          }
        }
      } catch (e) { toast(e.message, 'erro', 6000); return; }
      toast(n ? `${n} teto(s) registrado(s). ` + (navigator.onLine ? 'Enviando ao servidor…' : 'Serão enviados quando houver internet.') : 'Nada mudou.', n ? 'ok' : 'info');
      if (n && navigator.onLine) sync.sincronizar().catch(() => {});
      desenhar();
    };
    const historico = async (ev) => {
      if (!navigator.onLine) return toast('Conecte-se à internet para gerar o histórico.', 'info');
      const btn = ev.currentTarget;
      btn.disabled = true;
      try {
        const r = await chamar('painel.fechar', {});
        toast(r.gravados ? `${r.gravados} foto(s) mensal(is) gravada(s) (${r.de.slice(5)}/${r.de.slice(0, 4)} a ${r.ate.slice(5)}/${r.ate.slice(0, 4)}).` : 'O histórico dos últimos 12 meses já estava completo.', 'ok', 6000);
        sync.sincronizar().catch(() => {});
      } catch (e) { toast(e.message, 'erro'); }
      btn.disabled = false;
    };
    trocar(raiz, h('section', { class: 'conteudo' },
      h('div', { class: 'ferr-cab' }, h('a', { href: '#/painel', class: 'btn-link' }, icone('voltar'), 'Painel'),
        h('h1', { class: 'titulo-tela' }, 'Tetos mensais de gasto')),
      h('p', { class: 'ajuda' }, `Valor máximo esperado por mês, em R$. No Painel, o indicador fica amarelo a partir de ${await paramNum('PAINEL_ALERTA_TETO', 80)}% do teto e vermelho acima de 100%. ` +
        'Num período de vários meses, o teto é multiplicado pelo número de meses. Deixe em branco para não ter teto.'),
      h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela tabela-tetos' },
        h('tr', {}, h('th', {}, 'Obra'), categorias.map((c) => h('th', {}, PainelCalculo.NOMES_CATEGORIA[c] + (c === 'TOTAL' ? ' (as três)' : '')))), linhas)),
      h('p', {}, h('button', { class: 'btn btn-pri', onclick: salvar, 'data-teste': 'tetos-salvar' }, icone('ok'), 'Salvar tetos')),
      h('h2', { class: 'subtitulo' }, 'Histórico do gráfico'),
      h('p', { class: 'ajuda' }, 'Todo dia 1 o sistema grava a foto do mês que fechou. Logo depois de instalar, use o botão abaixo para gravar os últimos 12 meses de uma vez (só grava os meses que faltam).'),
      h('p', {}, h('button', { class: 'btn btn-sec', onclick: historico, 'data-teste': 'tetos-historico' }, icone('sync'), 'Gerar histórico dos últimos 12 meses'))));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected && !raiz.contains(document.activeElement)) desenhar(); });
}

export const permissaoModulo = () => auth.tem('painel.ver');
