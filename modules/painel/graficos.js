/**
 * Painel — gráficos desenhados em SVG, sem biblioteca externa (funcionam offline).
 */
const NS = 'http://www.w3.org/2000/svg';
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const CORES = { maquinas: '#003DA5', conteineres: '#5B8DEF', cacambas: '#E09400' };

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => { if (v !== null && v !== undefined) e.setAttribute(k, v); });
  filhos.flat().forEach((f) => { if (f !== null && f !== undefined) e.append(typeof f === 'string' ? document.createTextNode(f) : f); });
  return e;
}

const compacto = (v) => {
  const n = Math.abs(v);
  if (n >= 1e6) return (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
  if (n >= 1e3) return (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: n >= 1e4 ? 0 : 1 }) + ' mil';
  return Math.round(v).toLocaleString('pt-BR');
};
const moeda = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Escala "redonda" para o eixo. */
function topo(max) {
  if (!(max > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  const m = max / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/**
 * Barras empilhadas por mês (máquinas, contêineres, caçambas), com o teto mensal em linha tracejada.
 * serie: [{ mes, maquinas, conteineres, cacambas, total, foto }]
 */
export function barrasMensais(serie, { teto = 0, altura = 220, onClick = null } = {}) {
  const L = 640, A = altura, mx = 66, my = 14, base = A - 40;
  const max = topo(Math.max(teto || 0, ...serie.map((s) => s.total)));
  const y = (v) => base - (v / max) * (base - my);
  const largura = (L - mx - 8) / serie.length;
  const svg = el('svg', { viewBox: `0 0 ${L} ${A}`, class: 'grafico', role: 'img', 'aria-label': 'Custo mensal dos últimos ' + serie.length + ' meses' });
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    svg.append(el('line', { x1: mx, x2: L - 4, y1: y(v), y2: y(v), class: 'graf-grade' }),
      el('text', { x: mx - 6, y: y(v) + 4, class: 'graf-eixo', 'text-anchor': 'end' }, compacto(v)));
  }
  serie.forEach((s, i) => {
    const x = mx + i * largura + largura * 0.15, w = largura * 0.7;
    let acc = 0;
    const g = el('g', { class: 'graf-barra' + (onClick ? ' clicavel' : ''), tabindex: onClick ? 0 : null });
    ['maquinas', 'conteineres', 'cacambas'].forEach((k) => {
      const v = s[k] || 0;
      if (v <= 0) return;
      g.append(el('rect', { x, width: w, y: y(acc + v), height: Math.max(0.5, y(acc) - y(acc + v)), fill: CORES[k], rx: 2 }));
      acc += v;
    });
    g.append(el('title', {}, `${MESES[Number(s.mes.slice(5, 7)) - 1]}/${s.mes.slice(0, 4)}: ${moeda(s.total)}` +
      ` (máquinas ${moeda(s.maquinas)}, contêineres ${moeda(s.conteineres)}, caçambas ${moeda(s.cacambas)})${s.foto ? ' · mês fechado' : ''}`));
    g.append(el('text', { x: x + w / 2, y: A - 21, class: 'graf-eixo', 'text-anchor': 'middle' }, MESES[Number(s.mes.slice(5, 7)) - 1]));
    if (s.mes.slice(5, 7) === '01' || i === 0) g.append(el('text', { x: x + w / 2, y: A - 2, class: 'graf-eixo graf-ano', 'text-anchor': 'middle' }, s.mes.slice(0, 4)));
    if (onClick) {
      g.addEventListener('click', () => onClick(s));
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter') onClick(s); });
    }
    svg.append(g);
  });
  if (teto > 0) {
    svg.append(el('line', { x1: mx, x2: L - 4, y1: y(teto), y2: y(teto), class: 'graf-teto' }),
      el('text', { x: mx + 4, y: y(teto) - 4, class: 'graf-eixo graf-teto-txt', 'text-anchor': 'start' }, 'teto ' + compacto(teto)));
  }
  return svg;
}

/** Linha simples (tendência das notas). pontos: [{ rotulo, valor|null }]. */
export function linha(pontos, { min = 1, max = 5, alerta = null, altura = 90 } = {}) {
  const L = 320, A = altura, mx = 24, my = 10;
  const x = (i) => mx + (i * (L - mx - 8)) / Math.max(1, pontos.length - 1);
  const y = (v) => A - 16 - ((v - min) / (max - min)) * (A - 16 - my);
  const svg = el('svg', { viewBox: `0 0 ${L} ${A}`, class: 'grafico grafico-linha', role: 'img', 'aria-label': 'Tendência' });
  [min, (min + max) / 2, max].forEach((v) => svg.append(el('text', { x: mx - 6, y: y(v) + 4, class: 'graf-eixo', 'text-anchor': 'end' }, String(v).replace('.', ','))));
  if (alerta) svg.append(el('line', { x1: mx, x2: L - 4, y1: y(alerta), y2: y(alerta), class: 'graf-teto' }));
  let d = '';
  pontos.forEach((p, i) => {
    if (p.valor === null || p.valor === undefined) return;
    d += (d ? ' L' : 'M') + x(i) + ' ' + y(p.valor);
  });
  if (d) svg.append(el('path', { d, class: 'graf-linha' }));
  pontos.forEach((p, i) => {
    if (p.valor === null || p.valor === undefined) return;
    svg.append(el('circle', { cx: x(i), cy: y(p.valor), r: 4, class: 'graf-ponto' + (alerta && p.valor < alerta ? ' graf-ponto-baixo' : '') },
      el('title', {}, p.rotulo + ': ' + String(p.valor).replace('.', ','))));
  });
  return svg;
}

/** Barra de consumo do teto (0 a 100%+) com a cor do semáforo. */
export function barraTeto(valor, teto, semaforo) {
  const pct = teto > 0 ? Math.round((valor * 100) / teto) : 0;
  const larg = Math.min(100, pct);
  const wrap = document.createElement('div');
  wrap.className = 'barra-teto';
  const b = document.createElement('div');
  b.className = 'barra-teto-valor teto-' + (semaforo || 'VERDE').toLowerCase();
  b.style.width = larg + '%';
  wrap.append(b);
  return wrap;
}
