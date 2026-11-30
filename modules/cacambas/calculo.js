/**
 * Caçambas — preço vigente, diária de permanência, períodos de medição e totais no aparelho (funciona sem internet).
 * CÓPIA FIEL de backend/CacCalculo.gs: o teste automático confere que o código é o mesmo
 * e que os resultados são iguais nos dois lados. Altere os dois juntos.
 */
import { LocCalculo } from '../locacoes/calculo.js';

var CacCalculo = {
  PERIODICIDADES: ['SEMANAL', 'QUINZENAL', 'MENSAL'],

  /** Preço vigente no dia: o mais recente da obra; se a obra não tiver, o mais recente geral. */
  precoVigente: function (precos, obraId, fornecedorId, tipoId, dia) {
    var melhor = null;
    (precos || []).forEach(function (p) {
      if (!p || p.ativo === false || p.fornecedor_id !== fornecedorId || p.tipo_id !== tipoId || !p.vigencia_inicio || p.vigencia_inicio > dia) return;
      if (p.obra_id && p.obra_id !== obraId) return;
      if (!melhor) { melhor = p; return; }
      var po = p.obra_id ? 1 : 0, mo = melhor.obra_id ? 1 : 0;
      if (po !== mo) { if (po > mo) melhor = p; return; }
      if (p.vigencia_inicio !== melhor.vigencia_inicio) { if (p.vigencia_inicio > melhor.vigencia_inicio) melhor = p; return; }
      if (String(p.criado_em || '') > String(melhor.criado_em || '')) melhor = p;
    });
    return melhor;
  },

  /** Diária de permanência de um ciclo [inicio, fim] (dias AAAA-MM-DD). */
  permanencia: function (inicio, fim, preco) {
    var r = { dias: 0, carencia: 0, cobrados: 0, diaria: 0, valor: 0 };
    if (!inicio || !fim || fim < inicio) return r;
    r.dias = LocCalculo.dn(fim) - LocCalculo.dn(inicio) + 1;
    if (!preco || !(Number(preco.diaria_permanencia) > 0)) return r;
    r.diaria = Number(preco.diaria_permanencia);
    r.carencia = Math.max(0, Math.floor(Number(preco.carencia_dias || 0)));
    r.cobrados = Math.max(0, r.dias - r.carencia);
    r.valor = LocCalculo.arred(r.cobrados * r.diaria);
    return r;
  },

  /** Total de um lançamento. */
  total: function (quantidade, valorUnitario, valorPermanencia) {
    return LocCalculo.arred(Number(quantidade || 0) * Number(valorUnitario || 0) + Number(valorPermanencia || 0));
  },

  /** Período de medição que contém o dia. */
  periodo: function (periodicidade, dia) {
    var n = LocCalculo.dn(dia);
    var a = Number(dia.slice(0, 4)), m = Number(dia.slice(5, 7)) - 1, d = Number(dia.slice(8, 10));
    if (periodicidade === 'SEMANAL') {
      var sem = new Date(n * 86400000).getUTCDay(); // 0 = domingo
      var ini = n - (sem === 0 ? 6 : sem - 1);
      return { de: LocCalculo.txt(ini), ate: LocCalculo.txt(ini + 6) };
    }
    var fimMes = LocCalculo.txt(Math.round(Date.UTC(a, m + 1, 0) / 86400000));
    var iniMes = dia.slice(0, 8) + '01';
    if (periodicidade === 'QUINZENAL') return d <= 15 ? { de: iniMes, ate: dia.slice(0, 8) + '15' } : { de: dia.slice(0, 8) + '16', ate: fimMes };
    return { de: iniMes, ate: fimMes };
  },

  /** Período seguinte ao que termina em "ate". */
  proximoPeriodo: function (periodicidade, ate) {
    return CacCalculo.periodo(periodicidade, LocCalculo.txt(LocCalculo.dn(ate) + 1));
  },

  /** O lançamento é de retirada (estacionária) ou de viagem (basculante)? Estorno conta no tipo original. */
  base: function (r) { return r.tipo_evento === 'ESTORNO' ? (r.estorno_tipo || '') : r.tipo_evento; },

  temComprovante: function (r) { return !!(r.comprovante_numero || (r.arquivo_ids && r.arquivo_ids.length)); },

  /** Pendências do lançamento: SEM_COMPROVANTE e SEM_PRECO impedem a aprovação; VALOR_ALTERADO só aparece. */
  pendencias: function (r) {
    var p = [];
    if (r.tipo_evento === 'ESTORNO') return p;
    if (!CacCalculo.temComprovante(r)) p.push('SEM_COMPROVANTE');
    if (!(Number(r.valor_unitario) > 0)) p.push('SEM_PRECO');
    if (r.valor_alterado) p.push('VALOR_ALTERADO');
    return p;
  },

  /**
   * Lançamentos de uma medição. Aberta: os da obra e do fornecedor ainda sem medição com data até o fim do período
   * (os anteriores ao início ficam marcados "fora do período"). Fechada ou aprovada: os que ficaram presos a ela.
   */
  itensMedicao: function (med, retiradas) {
    return (retiradas || []).filter(function (r) {
      if (!r || r.ativo === false) return false;
      if (med.situacao === 'ABERTA') return r.obra_id === med.obra_id && r.fornecedor_id === med.fornecedor_id && !r.medicao_id && !!r.dia && r.dia <= med.ate;
      return r.medicao_id === med.id;
    }).sort(function (a, b) { return a.data_hora < b.data_hora ? -1 : a.data_hora > b.data_hora ? 1 : 0; });
  },

  foraDoPeriodo: function (med, r) { return !!r.dia && r.dia < med.de; },

  /** Totais de uma lista de lançamentos (com os estornos negativos), em geral e por tipo de caçamba. */
  totais: function (itens) {
    var t = { lancamentos: 0, retiradas: 0, viagens: 0, volume: 0, valor: 0, permanencia: 0, pendencias: 0, bloqueios: 0, porTipo: {} };
    (itens || []).forEach(function (r) {
      if (!r || r.ativo === false) return;
      var q = Number(r.quantidade || 0);
      var b = CacCalculo.base(r);
      var x = t.porTipo[r.tipo_id || ''] = t.porTipo[r.tipo_id || ''] || { retiradas: 0, viagens: 0, volume: 0, valor: 0 };
      t.lancamentos++;
      if (b === 'VIAGENS') { t.viagens += q; x.viagens += q; } else { t.retiradas += q; x.retiradas += q; }
      t.volume += Number(r.volume_m3 || 0);
      x.volume += Number(r.volume_m3 || 0);
      t.valor += Number(r.valor_total || 0);
      x.valor += Number(r.valor_total || 0);
      t.permanencia += Number(r.valor_permanencia || 0);
      var p = CacCalculo.pendencias(r);
      if (p.length) t.pendencias++;
      if (p.indexOf('SEM_COMPROVANTE') >= 0 || p.indexOf('SEM_PRECO') >= 0) t.bloqueios++;
    });
    var arr = function (o) { o.volume = Math.round(o.volume * 100) / 100; o.valor = LocCalculo.arred(o.valor); };
    arr(t);
    t.permanencia = LocCalculo.arred(t.permanencia);
    Object.keys(t.porTipo).forEach(function (k) { arr(t.porTipo[k]); });
    return t;
  },

  /** Início do ciclo atual da estacionária na obra: a última troca ou a entrada. */
  inicioCiclo: function (cacamba, retiradas) {
    var ini = cacamba.entrada_em ? LocCalculo.dataLocal(cacamba.entrada_em) : '';
    (retiradas || []).forEach(function (r) {
      if (r && r.ativo !== false && r.cacamba_id === cacamba.id && r.tipo_evento === 'TROCA' && r.dia > ini) ini = r.dia;
    });
    return ini;
  },

  /** Gasto (soma dos lançamentos) da obra no período [de, ate]. */
  gasto: function (retiradas, obraId, de, ate) {
    var v = 0;
    (retiradas || []).forEach(function (r) {
      if (r && r.ativo !== false && r.obra_id === obraId && r.dia >= de && r.dia <= ate) v += Number(r.valor_total || 0);
    });
    return LocCalculo.arred(v);
  }
};

export { CacCalculo };
