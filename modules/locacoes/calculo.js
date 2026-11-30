/**
 * Locações — cálculo do custo da locação no aparelho (funciona sem internet).
 * CÓPIA FIEL de backend/LocCalculo.gs: o teste automático confere que o código é o mesmo
 * e que os resultados são iguais nos dois lados. Altere os dois juntos.
 */
var LocCalculo = {
  FUSO_HORAS: -3,

  /** Número do dia (dias desde 1970-01-01) de um texto AAAA-MM-DD. */
  dn: function (txt) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(txt || ''));
    if (!m) return NaN;
    return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
  },

  txt: function (n) {
    var d = new Date(n * 86400000);
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  },

  /** Data local (Recife) de um instante ISO. */
  dataLocal: function (iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) return '';
    return LocCalculo.txt(Math.floor((t + LocCalculo.FUSO_HORAS * 3600000) / 86400000));
  },

  hoje: function (agora) {
    return LocCalculo.dataLocal((agora || new Date()).toISOString());
  },

  /** Soma k meses ao dia n; se o dia não existir no mês de destino, usa o último dia do mês. */
  somarMeses: function (n, k) {
    var d = new Date(n * 86400000);
    var a = d.getUTCFullYear(), m = d.getUTCMonth() + k, dia = d.getUTCDate();
    var ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
    return Math.round(Date.UTC(a, m, Math.min(dia, ultimo)) / 86400000);
  },

  arred: function (v) { return Math.round(Number(v) * 100) / 100; },

  /** Valores em vigor, em ordem: [{ ini (dia), modalidade, valor_diario, valor_mensal, motivo }]. */
  vigencias: function (maq, valores, ini) {
    var lista = (valores || []).filter(function (v) { return v && v.ativo !== false && v.maquina_id === maq.id; })
      .map(function (v) {
        return { ini: Math.max(LocCalculo.dn(v.vigencia_inicio), ini), modalidade: v.modalidade, valor_diario: Number(v.valor_diario || 0),
          valor_mensal: Number(v.valor_mensal || 0), motivo: v.motivo || '', ordem: String(v.criado_em || v.criado_local_em || '') + '|' + String(v.id || '') };
      })
      .filter(function (v) { return !isNaN(v.ini); });
    if (!lista.length) {
      lista.push({ ini: ini, modalidade: maq.modalidade, valor_diario: Number(maq.valor_diario || 0), valor_mensal: Number(maq.valor_mensal || 0), motivo: '', ordem: '' });
    }
    lista.sort(function (a, b) { return a.ini !== b.ini ? a.ini - b.ini : (a.ordem < b.ordem ? -1 : (a.ordem > b.ordem ? 1 : 0)); });
    // dois valores na mesma data: vale o lançado por último
    var unicos = [];
    lista.forEach(function (v) {
      if (unicos.length && unicos[unicos.length - 1].ini === v.ini) unicos[unicos.length - 1] = v;
      else unicos.push(v);
    });
    if (unicos[0].ini > ini) unicos[0].ini = ini;
    return unicos;
  },

  /** Conjunto (objeto) dos dias descontados por parada com desconto, até o dia fim. */
  diasDescontados: function (maq, paradas, fim) {
    var set = {};
    (paradas || []).forEach(function (p) {
      if (!p || p.ativo === false || p.maquina_id !== maq.id || !p.desconta) return;
      var a = LocCalculo.dn(LocCalculo.dataLocal(p.inicio));
      if (isNaN(a)) return;
      var b;
      if (p.fim) {
        var f = LocCalculo.dn(LocCalculo.dataLocal(p.fim));
        b = f > a ? f - 1 : a; // o dia da retomada é cobrado; parada no mesmo dia desconta aquele dia
      } else {
        b = fim; // parada em aberto: desconta até hoje (ou até a devolução)
      }
      for (var d = a; d <= Math.min(b, fim); d++) set[d] = true;
    });
    return set;
  },

  /**
   * Custo da locação de maq até o dia "ate" (AAAA-MM-DD; padrão: hoje), limitado à devolução.
   * Devolve { total, dias_corridos, dias_descontados, dias_cobrados, inicio, fim, trechos: [...] }.
   */
  calcular: function (maq, valores, paradas, opcoes) {
    opcoes = opcoes || {};
    var diasMes = Number(opcoes.diasMes) || 30;
    var r = { total: 0, dias_corridos: 0, dias_descontados: 0, dias_cobrados: 0, inicio: maq.data_inicio || '', fim: '', trechos: [] };
    if (maq.tipo !== 'LOCADA') return r;
    var ini = LocCalculo.dn(maq.data_inicio);
    if (isNaN(ini)) return r;
    var fim = LocCalculo.dn(opcoes.ate || LocCalculo.hoje(opcoes.agora));
    var dev = LocCalculo.dn(maq.data_devolucao);
    if (!isNaN(dev) && dev < fim) fim = dev;
    if (isNaN(fim) || fim < ini) return r;
    r.fim = LocCalculo.txt(fim);
    var desc = LocCalculo.diasDescontados(maq, paradas, fim);
    var vig = LocCalculo.vigencias(maq, valores, ini);
    var total = 0;
    for (var i = 0; i < vig.length; i++) {
      var a = vig[i].ini;
      var b = i + 1 < vig.length ? Math.min(vig[i + 1].ini - 1, fim) : fim;
      if (a > fim) break;
      if (b < a) continue;
      var nDesc = 0;
      for (var d = a; d <= b; d++) if (desc[d]) nDesc++;
      var dias = b - a + 1;
      var t = { de: LocCalculo.txt(a), ate: LocCalculo.txt(b), modalidade: vig[i].modalidade, dias: dias, dias_descontados: nDesc, motivo: vig[i].motivo };
      if (vig[i].modalidade === 'MENSAL') {
        var v = vig[i].valor_mensal;
        var meses = 0;
        while (LocCalculo.somarMeses(a, meses + 1) <= b + 1) meses++;
        var resto = b - LocCalculo.somarMeses(a, meses) + 1;
        var base = meses * v + Math.min(resto * v / diasMes, v);
        t.valor = v; t.meses = meses; t.dias_restantes = resto;
        t.desconto = Math.min(base, nDesc * v / diasMes);
        t.custo = LocCalculo.arred(base - t.desconto);
      } else {
        var vd = vig[i].valor_diario;
        t.valor = vd; t.meses = 0; t.dias_restantes = dias;
        t.desconto = nDesc * vd;
        t.custo = LocCalculo.arred((dias - nDesc) * vd);
      }
      t.desconto = LocCalculo.arred(t.desconto);
      total += t.custo;
      r.dias_descontados += nDesc;
      r.trechos.push(t);
    }
    r.dias_corridos = fim - ini + 1;
    r.dias_cobrados = r.dias_corridos - r.dias_descontados;
    r.total = LocCalculo.arred(total);
    return r;
  },

  /** Custo dentro de um período [de, ate] (AAAA-MM-DD): C(ate) − C(de − 1). */
  custoNoPeriodo: function (maq, valores, paradas, de, ate, opcoes) {
    var o = {};
    for (var k in (opcoes || {})) o[k] = opcoes[k];
    o.ate = ate;
    var fimC = LocCalculo.calcular(maq, valores, paradas, o).total;
    var antes = LocCalculo.dn(de) - 1;
    o.ate = LocCalculo.txt(antes);
    var iniC = antes < LocCalculo.dn(maq.data_inicio) ? 0 : LocCalculo.calcular(maq, valores, paradas, o).total;
    return LocCalculo.arred(fimC - iniC);
  },

  /** Valores em vigor num dia (para exibir na tela). */
  valorVigente: function (maq, valores, dia) {
    var ini = LocCalculo.dn(maq.data_inicio);
    if (isNaN(ini)) return null;
    var vig = LocCalculo.vigencias(maq, valores, ini);
    var d = LocCalculo.dn(dia);
    var atual = vig[0];
    vig.forEach(function (v) { if (v.ini <= d) atual = v; });
    return atual;
  }
};

export { LocCalculo };
