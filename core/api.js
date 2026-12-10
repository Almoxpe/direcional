/**
 * api.js — cliente da API (Apps Script).
 * Usa Content-Type text/plain para evitar preflight CORS no Apps Script.
 */
import { CONFIG } from './config.js';
import { db } from './db.js';

export class ErroApi extends Error {
  constructor(codigo, mensagem, extra, rede = false) {
    super(mensagem);
    this.codigo = codigo;
    this.extra = extra || null;
    this.rede = rede;
  }
}

const ouvintes = new Set();
export const conexao = {
  online: navigator.onLine,
  definir(v) {
    if (this.online === v) return;
    this.online = v;
    ouvintes.forEach((f) => f(v));
  },
  ouvir(f) { ouvintes.add(f); return () => ouvintes.delete(f); }
};
window.addEventListener('online', () => conexao.definir(true));
window.addEventListener('offline', () => conexao.definir(false));

export async function dispositivoId() {
  let id = await db.meta('dispositivo_id');
  if (!id) { id = crypto.randomUUID(); await db.meta('dispositivo_id', id); }
  return id;
}

// cargas e envios podem demorar mais (planilhas grandes, fila de gravações): não abortar aos 30 s (8.2.6)
const TIMEOUT_LONGO = { 'dados.carregar': 120000, 'sync.enviar': 120000 };

export async function chamar(acao, dados = {}, { token, timeout } = {}) {
  if (!navigator.onLine) throw new ErroApi('SEM_CONEXAO', 'Sem conexão com a internet.', null, true);
  const sessao = token === undefined ? await db.meta('sessao') : null;
  const corpo = { acao, dados, token: token ?? sessao?.token ?? null, dispositivo_id: await dispositivoId() };
  const ctrl = new AbortController();
  const limite = timeout || Math.max(CONFIG.TIMEOUT_MS, TIMEOUT_LONGO[acao] || 0);
  const timer = setTimeout(() => ctrl.abort(), limite);
  let resp;
  try {
    resp = await fetch(CONFIG.API_URL, {
      method: 'POST', body: JSON.stringify(corpo), signal: ctrl.signal, redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }
    });
  } catch (e) {
    conexao.definir(false);
    throw new ErroApi('SEM_CONEXAO', 'Não foi possível falar com o servidor.', null, true);
  } finally {
    clearTimeout(timer);
  }
  let json;
  try { json = await resp.json(); } catch (e) {
    throw new ErroApi('SEM_CONEXAO', 'Resposta inválida do servidor.', null, true);
  }
  conexao.definir(true);
  if (!json.ok) {
    const e = new ErroApi(json.erro.codigo, json.erro.mensagem, json.erro.extra);
    if (e.codigo === 'NAO_AUTENTICADO') window.dispatchEvent(new CustomEvent('sessao-expirada'));
    if (e.extra?.pin_trocar) window.dispatchEvent(new CustomEvent('pin-trocar'));
    throw e;
  }
  return json.dados;
}
