/**
 * Feedbacks — semanas (segunda a sexta), prazo para avaliar e notas no aparelho (funciona sem internet).
 * CÓPIA FIEL de backend/FbCalculo.gs: o teste automático confere que o código é o mesmo
 * e que os resultados são iguais nos dois lados. Altere os dois juntos.
 */
import { LocCalculo } from '../locacoes/calculo.js';

var FbCalculo = {
  NOTA_MIN: 1,
  NOTA_MAX: 5,

  /** Segunda-feira da semana de um dia AAAA-MM-DD. */
  segunda: function (dia) {
    var n = LocCalculo.dn(dia);
    if (isNaN(n)) return '';
    var dow = (n + 4) % 7; // 0 = domingo (1970-01-01 foi quinta-feira)
    return LocCalculo.txt(n - ((dow + 6) % 7));
  },

  ehSegunda: function (dia) { return !!dia && FbCalculo.segunda(dia) === dia; },

  /** Sexta-feira da semana que começa na segunda informada. */
  sexta: function (segunda) { return LocCalculo.txt(LocCalculo.dn(segunda) + 4); },

  /** Último dia para avaliar a semana sem motivo: N dias úteis depois da sexta (sem contar fins de semana). */
  prazo: function (segunda, diasUteis) {
    var n = LocCalculo.dn(segunda) + 4;
    var faltam = Math.max(0, Math.floor(Number(diasUteis) || 0));
    while (faltam > 0) {
      n++;
      var dow = (n + 4) % 7;
      if (dow !== 0 && dow !== 6) faltam--;
    }
    return LocCalculo.txt(n);
  },

  /** A semana já passou do prazo no dia "hoje"? */
  foraDoPrazo: function (segunda, hoje, diasUteis) { return hoje > FbCalculo.prazo(segunda, diasUteis); },

  /** Segunda-feira da semana anterior à do dia. */
  semanaAnterior: function (dia) { return LocCalculo.txt(LocCalculo.dn(FbCalculo.segunda(dia)) - 7); },

  /** Segundas-feiras de todas as semanas que tocam o período [de, ate]. */
  semanas: function (de, ate) {
    var r = [];
    var n = LocCalculo.dn(FbCalculo.segunda(de)), fim = LocCalculo.dn(ate);
    for (; n <= fim && r.length < 600; n += 7) r.push(LocCalculo.txt(n));
    return r;
  },

  /** Nota válida: inteiro de 1 a 5. */
  notaValida: function (v) {
    var n = Number(v);
    return v !== '' && v !== null && v !== undefined && Math.floor(n) === n && n >= FbCalculo.NOTA_MIN && n <= FbCalculo.NOTA_MAX;
  },

  /** Critérios que faltam receber nota. */
  faltando: function (notas, criterios) {
    notas = notas || {};
    return (criterios || []).filter(function (c) { return !FbCalculo.notaValida(notas[c.id]); });
  },

  /** Média ponderada das notas dadas (0 quando nenhuma). */
  nota: function (notas, criterios) {
    notas = notas || {};
    var soma = 0, pesos = 0;
    (criterios || []).forEach(function (c) {
      if (!FbCalculo.notaValida(notas[c.id])) return;
      var p = Number(c.peso) > 0 ? Number(c.peso) : 1;
      soma += Number(notas[c.id]) * p;
      pesos += p;
    });
    return pesos ? Math.round((soma / pesos) * 100) / 100 : 0;
  },

  /** Média simples de uma lista de notas (ignora zeros), com 2 casas. */
  media: function (lista) {
    var v = (lista || []).filter(function (x) { return Number(x) > 0; });
    if (!v.length) return 0;
    var s = 0;
    v.forEach(function (x) { s += Number(x); });
    return Math.round((s / v.length) * 100) / 100;
  },

  /** O componente estava na equipe em algum dia da semana (segunda a sexta)? */
  naSemana: function (membro, segunda) {
    if (!membro || membro.ativo === false) return false;
    var fim = FbCalculo.sexta(segunda);
    if (membro.entrada && membro.entrada > fim) return false;
    if (membro.saida && membro.saida < segunda) return false;
    return true;
  },

  /** Ação aberta com prazo vencido. */
  acaoAtrasada: function (acao, hoje) {
    return !!acao && acao.ativo !== false && (acao.situacao === 'ABERTA' || acao.situacao === 'ANDAMENTO') && !!acao.prazo && acao.prazo < hoje;
  }
};
export { FbCalculo };
