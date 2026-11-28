/**
 * ui.js — componentes de interface reutilizáveis (sem framework).
 */
import { CONFIG } from './config.js';

/** Substitui o conteúdo de um elemento ignorando filhos nulos/falsos. */
export function trocar(el, ...filhos) {
  el.replaceChildren(...filhos.flat(Infinity).filter((f) => f !== null && f !== undefined && f !== false));
  return el;
}

/** Cria elemento: h('button', { class: 'btn', onclick }, 'Texto', filho...) */
export function h(tag, attrs = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // usar apenas com conteúdo fixo (ícones)
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}

const P = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICONES = {
  ferramenta: P('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>'),
  reciclar: P('<path d="M7 19H4.8a2 2 0 0 1-1.7-3l1.8-3"/><path d="M11 19h8.2a2 2 0 0 0 1.7-3l-1.2-2"/><path d="m14 16-3 3 3 3"/><path d="M8.3 6.6 10.2 3.4a2 2 0 0 1 3.4 0l1.6 2.7"/><path d="m4.9 13-1-3.9 3.9-1"/><path d="m16.6 7.3 3.9 1-1 3.9"/>'),
  maquina: P('<path d="M2 17h12v-5H8l-2-4H2z"/><path d="M14 12h4l4 5h-8"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/><path d="M10 8V4l6 4"/>'),
  conteiner: P('<rect x="2" y="6" width="20" height="13" rx="1"/><path d="M6 6v13M10 6v13M14 6v13M18 6v13"/>'),
  cacamba: P('<path d="M3 8h18l-2 10H5z"/><path d="M7 8 9 4h6l2 4"/><circle cx="8" cy="20" r="1.5"/><circle cx="16" cy="20" r="1.5"/>'),
  equipe: P('<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14a5 5 0 0 1 5 5"/>'),
  painel: P('<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="5" width="3" height="13"/>'),
  admin: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  sync: P('<path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8"/><path d="M21 3v5h-5"/><path d="M3 21v-5h5"/>'),
  obra: P('<path d="M3 21h18"/><path d="M5 21V8l7-5 7 5v13"/><path d="M9 21v-6h6v6"/>'),
  usuario: P('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  sair: P('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>'),
  voltar: P('<path d="m15 18-6-6 6-6"/>'),
  mais: P('<path d="M12 5v14M5 12h14"/>'),
  busca: P('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
  chave: P('<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>'),
  auditoria: P('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>'),
  modulos: P('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
  ok: P('<path d="M20 6 9 17l-5-5"/>'),
  alerta: P('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
  nuvem: P('<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9z"/>'),
  nuvemOff: P('<path d="m2 2 20 20"/><path d="M5.8 5.8A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.3-.2"/><path d="M21.5 15.5A4.5 4.5 0 0 0 17.5 10h-1.8A7 7 0 0 0 10 5.1"/>'),
  fechar: P('<path d="M18 6 6 18M6 6l12 12"/>'),
  editar: P('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  cadeado: P('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  camera: P('<path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>'),
  qr: P('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>'),
  liberar: P('<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>'),
  devolver: P('<path d="M12 21V9"/><path d="m7 14 5-5 5 5"/><path d="M5 3h14"/>'),
  lista: P('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  relatorio: P('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M9 18v-4M12 18v-7M15 18v-2"/>'),
  download: P('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>'),
  carrinho: P('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 8H6.2"/>'),
  caminhao: P('<path d="M1 4h13v12H1z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="5.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>'),
  relogio: P('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>')
};

export function icone(nome, cls = 'ico') {
  return h('span', { class: cls, html: ICONES[nome] || ICONES.modulos });
}

/* ---------- Datas ---------- */
const fmtDataHora = new Intl.DateTimeFormat('pt-BR', { timeZone: CONFIG.FUSO, dateStyle: 'short', timeStyle: 'short' });
const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: CONFIG.FUSO, timeStyle: 'short' });
export const dataHora = (iso) => (iso ? fmtDataHora.format(new Date(iso)) : '—');
export const hora = (iso) => (iso ? fmtHora.format(new Date(iso)) : '—');
export function relativo(iso) {
  if (!iso) return 'nunca';
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'agora há pouco';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  return dataHora(iso);
}

/* ---------- Avisos ---------- */
export function toast(msg, tipo = 'info', ms = 3500) {
  let area = document.getElementById('toasts');
  if (!area) { area = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(area); }
  const t = h('div', { class: `toast toast-${tipo}`, role: tipo === 'erro' ? 'alert' : 'status' },
    icone(tipo === 'erro' ? 'alerta' : 'ok'), h('span', {}, msg));
  area.append(t);
  setTimeout(() => { t.classList.add('saindo'); setTimeout(() => t.remove(), 300); }, ms);
}

/** Modal genérico. Retorna Promise resolvida com o valor passado a fechar(). */
export function modal(titulo, conteudo, acoes = []) {
  return new Promise((resolve) => {
    const fundo = h('div', { class: 'modal-fundo', role: 'presentation' });
    const fechar = (v) => { fundo.remove(); document.removeEventListener('keydown', esc); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape') fechar(null); };
    const caixa = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo },
      h('div', { class: 'modal-cab' }, h('h2', {}, titulo),
        h('button', { class: 'btn-icone', 'aria-label': 'Fechar', onclick: () => fechar(null) }, icone('fechar'))),
      h('div', { class: 'modal-corpo' }, typeof conteudo === 'function' ? conteudo(fechar) : conteudo),
      acoes.length ? h('div', { class: 'modal-acoes' }, acoes.map((a) =>
        h('button', { class: 'btn ' + (a.classe || 'btn-sec'), onclick: () => (a.fn ? a.fn(fechar) : fechar(a.valor)) }, a.texto))) : null);
    fundo.append(caixa);
    fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(null); });
    document.addEventListener('keydown', esc);
    document.body.append(fundo);
    const foco = caixa.querySelector('input,select,textarea,.btn-pri');
    if (foco) foco.focus();
  });
}

export const confirmar = (titulo, texto, ok = 'Confirmar', classe = 'btn-pri') =>
  modal(titulo, h('p', {}, texto), [{ texto: 'Cancelar', valor: false }, { texto: ok, valor: true, classe }]);

/* ---------- Formulários ---------- */
export function campo(rotulo, input, ajuda) {
  const id = input.id || 'c' + Math.random().toString(36).slice(2, 8);
  input.id = id;
  return h('div', { class: 'campo' }, h('label', { for: id }, rotulo), input, ajuda ? h('small', {}, ajuda) : null);
}

export function valoresForm(form) {
  const o = {};
  new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; });
  form.querySelectorAll('input[type=checkbox]').forEach((c) => { o[c.name] = c.checked; });
  return o;
}

export function vazio(texto, ico = 'busca') {
  return h('div', { class: 'vazio' }, icone(ico), h('p', {}, texto));
}

export function selo(texto, tipo = 'neutro') {
  return h('span', { class: 'selo selo-' + tipo }, texto);
}

/** Paginação simples em memória. */
export function paginar(lista, pagina, tamanho) {
  const total = lista.length;
  const paginas = Math.max(1, Math.ceil(total / tamanho));
  const p = Math.min(Math.max(1, pagina), paginas);
  return { itens: lista.slice((p - 1) * tamanho, p * tamanho), pagina: p, paginas, total };
}

export function barraPaginas(info, ir) {
  if (info.paginas <= 1) return null;
  return h('div', { class: 'paginas' },
    h('button', { class: 'btn btn-sec', disabled: info.pagina <= 1, onclick: () => ir(info.pagina - 1) }, 'Anterior'),
    h('span', {}, `Página ${info.pagina} de ${info.paginas}`),
    h('button', { class: 'btn btn-sec', disabled: info.pagina >= info.paginas, onclick: () => ir(info.pagina + 1) }, 'Próxima'));
}

/** Normaliza texto para busca (sem acento, minúsculo). */
export const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
