/**
 * Contêineres — cálculo do aluguel no aparelho (funciona sem internet).
 * CÓPIA FIEL de backend/ContCalculo.gs: o teste automático confere que o código é o mesmo
 * e que os resultados são iguais nos dois lados. Altere os dois juntos.
 */
import { LocCalculo } from '../locacoes/calculo.js';

var ContCalculo = {
  /** Contêiner no formato do cálculo das locações (sempre mensal, sem paradas). */
  locacao: function (c) {
    return { id: c.id, tipo: c.posse === 'LOCADO' ? 'LOCADA' : 'PROPRIA', data_inicio: c.data_instalacao, data_devolucao: c.data_retirada,
      modalidade: 'MENSAL', valor_diario: 0, valor_mensal: Number(c.valor_mensal || 0) };
  },

  /** Valores (reajustes) do contêiner no formato do cálculo das locações. */
  valores: function (c, valores) {
    return (valores || []).filter(function (v) { return v && v.conteiner_id === c.id; }).map(function (v) {
      return { id: v.id, maquina_id: c.id, vigencia_inicio: v.vigencia_inicio, modalidade: 'MENSAL', valor_diario: 0, valor_mensal: Number(v.valor_mensal || 0),
        motivo: v.motivo || '', ativo: v.ativo, criado_em: v.criado_em, criado_local_em: v.criado_local_em };
    });
  },

  /** Custo do aluguel até o dia "ate" (padrão: hoje), com a memória de cálculo. */
  calcular: function (c, valores, opcoes) {
    return LocCalculo.calcular(ContCalculo.locacao(c), ContCalculo.valores(c, valores), [], opcoes);
  },

  /** Aluguel dentro de [de, ate]. */
  custoNoPeriodo: function (c, valores, de, ate, opcoes) {
    var l = ContCalculo.locacao(c);
    if (l.tipo !== 'LOCADA' || !c.data_instalacao || c.data_instalacao > ate || (c.data_retirada && c.data_retirada < de)) return 0;
    return LocCalculo.custoNoPeriodo(l, ContCalculo.valores(c, valores), [], de, ate, opcoes);
  },

  /** Valor mensal em vigor num dia (número) ou null. */
  valorVigente: function (c, valores, dia) {
    var v = LocCalculo.valorVigente(ContCalculo.locacao(c), ContCalculo.valores(c, valores), dia);
    return v ? v.valor_mensal : null;
  },

  /** Novo valor de um reajuste: percentual sobre o valor atual, ou o novo valor informado. */
  reajustar: function (atual, modo, numero) {
    return modo === 'PERCENTUAL' ? LocCalculo.arred(Number(atual || 0) * (1 + Number(numero) / 100)) : LocCalculo.arred(numero);
  },

  /** Primeiro e último dia do mês AAAA-MM. */
  limitesMes: function (mes) {
    var a = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7)) - 1;
    return { de: LocCalculo.txt(Math.round(Date.UTC(a, m, 1) / 86400000)), ate: LocCalculo.txt(Math.round(Date.UTC(a, m + 1, 0) / 86400000)) };
  },

  /**
   * Gasto de um contrato numa obra e num mês (AAAA-MM), para conferir com a fatura:
   * aluguel dos contêineres locados do contrato + custos extras lançados no mês. O mês corrente vai até hoje.
   */
  gastoContratoMes: function (contratoId, obraId, mes, conteineres, valores, custos, opcoes) {
    opcoes = opcoes || {};
    var lim = ContCalculo.limitesMes(mes);
    var hoje = opcoes.hoje || LocCalculo.hoje(opcoes.agora);
    var ate = lim.ate < hoje ? lim.ate : hoje;
    var r = { aluguel: 0, extras: 0, total: 0, conteineres: 0 };
    if (ate < lim.de) return r;
    (conteineres || []).forEach(function (c) {
      if (c.ativo === false || c.posse !== 'LOCADO' || c.contrato_id !== contratoId || c.obra_id !== obraId) return;
      var v = ContCalculo.custoNoPeriodo(c, valores, lim.de, ate, opcoes);
      if (c.data_instalacao && c.data_instalacao <= ate && (!c.data_retirada || c.data_retirada >= lim.de)) r.conteineres++;
      r.aluguel += v;
    });
    (custos || []).forEach(function (x) {
      if (x.ativo === false || x.contrato_id !== contratoId || x.obra_id !== obraId || !x.data || x.data < lim.de || x.data > lim.ate) return;
      r.extras += Number(x.valor || 0);
    });
    r.aluguel = LocCalculo.arred(r.aluguel);
    r.extras = LocCalculo.arred(r.extras);
    r.total = LocCalculo.arred(r.aluguel + r.extras);
    return r;
  }
};

export { ContCalculo };
