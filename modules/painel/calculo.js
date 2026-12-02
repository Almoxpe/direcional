/**
 * Painel Gerencial — períodos, custos do período por obra, indicadores do mês e semáforo, no aparelho (funciona sem internet).
 * CÓPIA FIEL de backend/PainelCalculo.gs: o teste automático confere que o código é o mesmo
 * e que os resultados são iguais nos dois lados. Altere os dois juntos.
 */
import { LocCalculo } from '../locacoes/calculo.js';
import { ContCalculo } from '../conteineres/calculo.js';
import { CacCalculo } from '../cacambas/calculo.js';

var PainelCalculo = {
  CATEGORIAS: ['MAQUINAS', 'CONTEINERES', 'CACAMBAS', 'TOTAL'],
  NOMES_CATEGORIA: { MAQUINAS: 'Máquinas', CONTEINERES: 'Contêineres', CACAMBAS: 'Caçambas', TOTAL: 'Total' },
  PERIODOS: { MES: 'Mês atual', MES_ANTERIOR: 'Mês anterior', TRIMESTRE: 'Últimos 3 meses', ANO: 'Ano atual', LIVRE: 'Datas livres' },

  /* ------------------------------ datas ------------------------------ */
  mes: function (dia) { return String(dia || '').slice(0, 7); },

  fimMes: function (mes) {
    var a = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7));
    return LocCalculo.txt(Math.round(Date.UTC(a, m, 0) / 86400000));
  },

  somarMeses: function (mes, n) {
    var t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1 + n;
    return Math.floor(t / 12) + '-' + ('0' + ((t % 12) + 1)).slice(-2);
  },

  /** Desloca um dia em n meses; o último dia do mês continua sendo o último dia do mês. */
  somarMesesDia: function (dia, n) {
    var mes = PainelCalculo.somarMeses(PainelCalculo.mes(dia), n);
    var fim = PainelCalculo.fimMes(mes);
    if (dia === PainelCalculo.fimMes(PainelCalculo.mes(dia))) return fim;
    var d = mes + '-' + dia.slice(8, 10);
    return d > fim ? fim : d;
  },

  /** Meses (AAAA-MM) de um período, do primeiro ao último. */
  meses: function (de, ate) {
    var r = [];
    var m = PainelCalculo.mes(de), fim = PainelCalculo.mes(ate);
    for (var i = 0; m <= fim && i < 240; i++) { r.push(m); m = PainelCalculo.somarMeses(m, 1); }
    return r;
  },

  /**
   * Período do filtro e o período anterior de mesmo tamanho (para a comparação).
   * O fim nunca passa de hoje. codigo: MES | MES_ANTERIOR | TRIMESTRE | ANO | LIVRE.
   */
  periodo: function (codigo, hoje, de, ate) {
    var mesHoje = PainelCalculo.mes(hoje);
    var p, k = 0;
    if (codigo === 'MES_ANTERIOR') {
      var ma = PainelCalculo.somarMeses(mesHoje, -1);
      p = { de: ma + '-01', ate: PainelCalculo.fimMes(ma) };
      k = 1;
    } else if (codigo === 'TRIMESTRE') {
      p = { de: PainelCalculo.somarMeses(mesHoje, -2) + '-01', ate: hoje };
      k = 3;
    } else if (codigo === 'ANO') {
      p = { de: hoje.slice(0, 4) + '-01-01', ate: hoje };
      k = 12;
    } else if (codigo === 'LIVRE' && de && ate) {
      var a = ate > hoje ? hoje : ate;
      var b = de > a ? a : de;
      var n = LocCalculo.dn(a) - LocCalculo.dn(b) + 1;
      return { codigo: 'LIVRE', de: b, ate: a, anterior: { de: LocCalculo.txt(LocCalculo.dn(b) - n), ate: LocCalculo.txt(LocCalculo.dn(b) - 1) } };
    } else {
      codigo = 'MES';
      p = { de: mesHoje + '-01', ate: hoje };
      k = 1;
    }
    p.codigo = codigo;
    p.anterior = { de: PainelCalculo.somarMesesDia(p.de, -k), ate: PainelCalculo.somarMesesDia(p.ate, -k) };
    return p;
  },

  dentro: function (dia, de, ate) { return !!dia && dia >= de && dia <= ate; },
  ativo: function (r) { return !!r && r.ativo !== false; },
  num: function (v) { var n = Number(v); return isNaN(n) ? 0 : n; },
  arred: function (v) { return Math.round(Number(v || 0) * 100) / 100; },

  /** Agrupa uma lista por um campo (uma vez por conjunto de dados). */
  grupo: function (D, nome, lista, campo) {
    D._g = D._g || {};
    if (!D._g[nome]) {
      var g = {};
      (lista || []).forEach(function (x) { (g[x[campo]] = g[x[campo]] || []).push(x); });
      D._g[nome] = g;
    }
    return D._g[nome];
  },

  /* ------------------------------ custos ------------------------------ */
  /** Custo das máquinas LOCADAS no período e consertos das PRÓPRIAS (separados). */
  custoMaquinas: function (D, obraId, de, ate) {
    var val = PainelCalculo.grupo(D, 'valoresLoc', D.valoresLoc, 'maquina_id');
    var par = PainelCalculo.grupo(D, 'paradas', D.paradas, 'maquina_id');
    var r = { locacao: 0, locadas: 0, consertos: 0 };
    var proprias = {};
    (D.maquinas || []).forEach(function (m) {
      if (m.obra_id !== obraId || !PainelCalculo.ativo(m)) return;
      if (m.tipo === 'PROPRIA') { proprias[m.id] = true; return; }
      if (m.tipo !== 'LOCADA' || m.situacao === 'BAIXADA' || !m.data_inicio) return;
      if (m.data_inicio > ate || (m.data_devolucao && m.data_devolucao < de)) return;
      r.locadas++;
      r.locacao += LocCalculo.custoNoPeriodo(m, val[m.id] || [], par[m.id] || [], de, ate, { diasMes: D.diasMesLoc || 30 });
    });
    (D.custosMaq || []).forEach(function (c) {
      if (PainelCalculo.ativo(c) && proprias[c.maquina_id] && PainelCalculo.dentro(c.data, de, ate)) r.consertos += PainelCalculo.num(c.valor);
    });
    r.locacao = PainelCalculo.arred(r.locacao);
    r.consertos = PainelCalculo.arred(r.consertos);
    return r;
  },

  /** Aluguel dos contêineres LOCADOS e custos extras no período; faturas lançadas nos meses do período. */
  custoConteineres: function (D, obraId, de, ate) {
    var r = { aluguel: 0, extras: 0, total: 0, locados: 0, faturado: 0, faturado_calculado: 0, faturas: 0 };
    (D.conteineres || []).forEach(function (c) {
      if (c.obra_id !== obraId || !PainelCalculo.ativo(c) || c.posse !== 'LOCADO' || !c.data_instalacao) return;
      if (c.data_instalacao > ate || (c.data_retirada && c.data_retirada < de)) return;
      r.locados++;
      r.aluguel += ContCalculo.custoNoPeriodo(c, D.valoresCont || [], de, ate, { diasMes: D.diasMesCont || 30 });
    });
    (D.custosCont || []).forEach(function (x) {
      if (PainelCalculo.ativo(x) && x.obra_id === obraId && PainelCalculo.dentro(x.data, de, ate)) r.extras += PainelCalculo.num(x.valor);
    });
    var meses = PainelCalculo.meses(de, ate);
    (D.faturas || []).forEach(function (f) {
      if (!PainelCalculo.ativo(f) || f.obra_id !== obraId || meses.indexOf(f.mes) < 0) return;
      r.faturas++;
      r.faturado += PainelCalculo.num(f.valor);
      r.faturado_calculado += PainelCalculo.num(f.valor_calculado);
    });
    r.aluguel = PainelCalculo.arred(r.aluguel);
    r.extras = PainelCalculo.arred(r.extras);
    r.total = PainelCalculo.arred(r.aluguel + r.extras);
    r.faturado = PainelCalculo.arred(r.faturado);
    r.faturado_calculado = PainelCalculo.arred(r.faturado_calculado);
    return r;
  },

  /** Lançamentos de caçamba no período (com estornos) e medições fechadas/aprovadas que terminam no período. */
  custoCacambas: function (D, obraId, de, ate) {
    var lista = (D.retiradas || []).filter(function (x) { return PainelCalculo.ativo(x) && x.obra_id === obraId && PainelCalculo.dentro(x.dia, de, ate); });
    var t = CacCalculo.totais(lista);
    var r = { valor: t.valor, retiradas: t.retiradas, viagens: t.viagens, volume: t.volume, cobrado: 0, cobrado_calculado: 0, medicoes: 0 };
    (D.medicoes || []).forEach(function (m) {
      if (!PainelCalculo.ativo(m) || m.obra_id !== obraId || (m.situacao !== 'FECHADA' && m.situacao !== 'APROVADA')) return;
      if (!PainelCalculo.dentro(m.ate, de, ate) || !(PainelCalculo.num(m.valor_cobrado) > 0)) return;
      r.medicoes++;
      r.cobrado += PainelCalculo.num(m.valor_cobrado);
      r.cobrado_calculado += PainelCalculo.num(m.total_valor);
    });
    r.cobrado = PainelCalculo.arred(r.cobrado);
    r.cobrado_calculado = PainelCalculo.arred(r.cobrado_calculado);
    return r;
  },

  /* ------------------------------ outros módulos ------------------------------ */
  /** REOBRA: materiais recebidos (economia) e cedidos no período, pelo valor médio informado na sobra. */
  reobra: function (D, obraId, de, ate) {
    var r = { recebidas: 0, economia: 0, cedidas: 0, economia_cedida: 0, sobras_disponiveis: 0, valor_disponivel: 0 };
    (D.solicitacoes || []).forEach(function (s) {
      if (!PainelCalculo.ativo(s) || s.status !== 'RECEBIDA' || !s.recebido_em) return;
      if (!PainelCalculo.dentro(LocCalculo.dataLocal(s.recebido_em), de, ate)) return;
      if (s.obra_id === obraId) { r.recebidas++; r.economia += PainelCalculo.num(s.valor_recebido); }
      if (s.obra_origem_id === obraId) { r.cedidas++; r.economia_cedida += PainelCalculo.num(s.valor_recebido); }
    });
    (D.sobras || []).forEach(function (s) {
      if (!PainelCalculo.ativo(s) || s.obra_id !== obraId || !(PainelCalculo.num(s.qtd_disponivel) > 0)) return;
      r.sobras_disponiveis++;
      r.valor_disponivel += PainelCalculo.num(s.qtd_disponivel) * PainelCalculo.num(s.valor_medio);
    });
    r.economia = PainelCalculo.arred(r.economia);
    r.economia_cedida = PainelCalculo.arred(r.economia_cedida);
    r.valor_disponivel = PainelCalculo.arred(r.valor_disponivel);
    return r;
  },

  /** Ferramentaria: devoluções no período e quantas foram dentro do prazo. */
  ferramentaria: function (D, obraId, de, ate) {
    var r = { liberacoes: 0, devolucoes: 0, no_prazo: 0, pct_no_prazo: null };
    (D.emprestimos || []).forEach(function (e) {
      if (!PainelCalculo.ativo(e) || e.estornado || e.obra_id !== obraId) return;
      if (e.liberado_em && PainelCalculo.dentro(LocCalculo.dataLocal(e.liberado_em), de, ate)) r.liberacoes++;
      if (!e.devolvido_em || !PainelCalculo.dentro(LocCalculo.dataLocal(e.devolvido_em), de, ate)) return;
      r.devolucoes++;
      if (!e.prazo || e.devolvido_em <= e.prazo) r.no_prazo++;
    });
    if (r.devolucoes) r.pct_no_prazo = Math.round(r.no_prazo * 1000 / r.devolucoes) / 10;
    return r;
  },

  /** Feedbacks: média da nota da equipe nas semanas (segunda) do período, só avaliações concluídas. */
  feedbacks: function (D, obraId, de, ate) {
    var soma = 0, n = 0, abaixo = 0;
    (D.avaliacoes || []).forEach(function (a) {
      if (!PainelCalculo.ativo(a) || a.obra_id !== obraId || a.situacao === 'RASCUNHO') return;
      if (!PainelCalculo.dentro(a.semana_inicio, de, ate) || !(PainelCalculo.num(a.nota) > 0)) return;
      soma += PainelCalculo.num(a.nota);
      n++;
      if (D.notaAlerta && PainelCalculo.num(a.nota) < D.notaAlerta) abaixo++;
    });
    return { avaliacoes: n, nota_media: n ? Math.round(soma * 100 / n) / 100 : null, abaixo_alerta: abaixo };
  },

  /* ------------------------------ resumo e tetos ------------------------------ */
  /** Todos os números de uma obra num período (é o que a foto mensal guarda). */
  resumo: function (D, obraId, de, ate) {
    var maq = PainelCalculo.custoMaquinas(D, obraId, de, ate);
    var cont = PainelCalculo.custoConteineres(D, obraId, de, ate);
    var cac = PainelCalculo.custoCacambas(D, obraId, de, ate);
    var reo = PainelCalculo.reobra(D, obraId, de, ate);
    var fer = PainelCalculo.ferramentaria(D, obraId, de, ate);
    var fb = PainelCalculo.feedbacks(D, obraId, de, ate);
    return {
      obra_id: obraId, de: de, ate: ate,
      custo_maquinas: maq.locacao, consertos_proprias: maq.consertos, maquinas_locadas: maq.locadas,
      custo_conteineres: cont.total, conteineres_aluguel: cont.aluguel, conteineres_extras: cont.extras, conteineres_locados: cont.locados,
      conteineres_faturado: cont.faturado, conteineres_faturado_calculado: cont.faturado_calculado,
      custo_cacambas: cac.valor, cac_retiradas: cac.retiradas, cac_viagens: cac.viagens, cac_volume: cac.volume,
      cacambas_cobrado: cac.cobrado, cacambas_cobrado_calculado: cac.cobrado_calculado,
      custo_total: PainelCalculo.arred(maq.locacao + cont.total + cac.valor),
      reobra_recebidas: reo.recebidas, reobra_economia: reo.economia, reobra_cedidas: reo.cedidas, reobra_economia_cedida: reo.economia_cedida,
      ferr_liberacoes: fer.liberacoes, ferr_devolucoes: fer.devolucoes, ferr_no_prazo: fer.no_prazo, ferr_pct_no_prazo: fer.pct_no_prazo,
      fb_avaliacoes: fb.avaliacoes, fb_nota_media: fb.nota_media, fb_abaixo_alerta: fb.abaixo_alerta
    };
  },

  /** Soma os resumos de várias obras (visão regional). Médias e percentuais são recalculados. */
  somar: function (lista) {
    var t = {};
    var notas = 0, nAv = 0;
    (lista || []).forEach(function (r) {
      Object.keys(r).forEach(function (k) {
        if (typeof r[k] === 'number' && k !== 'ferr_pct_no_prazo' && k !== 'fb_nota_media') t[k] = (t[k] || 0) + r[k];
      });
      if (r.fb_nota_media && r.fb_avaliacoes) { notas += r.fb_nota_media * r.fb_avaliacoes; nAv += r.fb_avaliacoes; }
    });
    Object.keys(t).forEach(function (k) { t[k] = PainelCalculo.arred(t[k]); });
    t.ferr_pct_no_prazo = t.ferr_devolucoes ? Math.round((t.ferr_no_prazo || 0) * 1000 / t.ferr_devolucoes) / 10 : null;
    t.fb_nota_media = nAv ? Math.round(notas * 100 / nAv) / 100 : null;
    return t;
  },

  /** Teto mensal em vigor de uma obra por categoria ({ MAQUINAS: 5000, ... }); valor 0 = sem teto. */
  tetos: function (metas, obraId) {
    var r = {};
    (metas || []).forEach(function (m) {
      if (PainelCalculo.ativo(m) && m.obra_id === obraId && PainelCalculo.num(m.valor) > 0) r[m.categoria] = PainelCalculo.num(m.valor);
    });
    return r;
  },

  /** Teto do período = teto mensal × número de meses (o mês em andamento conta inteiro). */
  tetoPeriodo: function (tetoMensal, de, ate) {
    if (!(tetoMensal > 0)) return 0;
    return PainelCalculo.arred(tetoMensal * PainelCalculo.meses(de, ate).length);
  },

  /** Semáforo do consumo do teto: VERDE, AMARELO (a partir do alerta, em %), VERMELHO (acima de 100%) ou '' (sem teto). */
  semaforo: function (valor, teto, alertaPct) {
    if (!(teto > 0)) return '';
    var pct = Number(valor || 0) * 100 / teto;
    if (pct > 100) return 'VERMELHO';
    if (pct >= (alertaPct || 80)) return 'AMARELO';
    return 'VERDE';
  },

  /** Semáforo da nota da equipe: VERMELHO abaixo do alerta, AMARELO até 1 ponto acima, VERDE acima disso. */
  semaforoNota: function (nota, alerta) {
    if (!(nota > 0)) return '';
    var a = alerta || 2.5;
    if (nota < a) return 'VERMELHO';
    if (nota < a + 1) return 'AMARELO';
    return 'VERDE';
  },

  /** Linha da foto mensal com os vazios corrigidos (sem devolução não há percentual; sem avaliação não há nota). */
  daFoto: function (f) {
    var r = {};
    Object.keys(f || {}).forEach(function (k) { r[k] = f[k]; });
    r.ferr_pct_no_prazo = PainelCalculo.num(f.ferr_devolucoes) > 0 ? PainelCalculo.num(f.ferr_pct_no_prazo) : null;
    r.fb_nota_media = PainelCalculo.num(f.fb_avaliacoes) > 0 ? PainelCalculo.num(f.fb_nota_media) : null;
    return r;
  },

  /** Custo por categoria de um resumo. */
  custoCategoria: function (r, cat) {
    if (cat === 'MAQUINAS') return r.custo_maquinas || 0;
    if (cat === 'CONTEINERES') return r.custo_conteineres || 0;
    if (cat === 'CACAMBAS') return r.custo_cacambas || 0;
    return r.custo_total || 0;
  }
};
export { PainelCalculo };
