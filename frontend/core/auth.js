/**
 * auth.js — sessão do usuário no aparelho.
 * O token fica no IndexedDB (meta.sessao) e vale 12 h. Offline, a sessão local
 * continua válida até expirar; o servidor revalida tudo na sincronização.
 */
import { chamar, conexao } from './api.js';
import { db } from './db.js';

let atual = null;
const ouvintes = new Set();

function emitir() { ouvintes.forEach((f) => f(atual)); }

export const auth = {
  ouvir(f) { ouvintes.add(f); return () => ouvintes.delete(f); },

  async carregar() {
    const s = await db.meta('sessao');
    atual = s && new Date(s.expira_em) > new Date() ? s : null;
    if (s && !atual) await db.meta('sessao', null);
    return atual;
  },

  get sessao() { return atual; },
  get usuario() { return atual?.usuario || null; },

  tem(perm) {
    const p = atual?.perfil?.permissoes || [];
    return p.includes('*') || p.includes(perm);
  },

  async entrar(email, pin) {
    const r = await chamar('auth.login', { email, pin, agente: navigator.userAgent }, { token: null });
    const anterior = await db.meta('ultimo_usuario');
    if (anterior && anterior !== r.usuario.id) {
      // outro usuário neste aparelho: a cópia local é refeita do zero
      await db.limparCache();
      await db.meta('obra_ativa', null);
    }
    await db.meta('ultimo_usuario', r.usuario.id);
    atual = r;
    await db.meta('sessao', r);
    emitir();
    return r;
  },

  async atualizar(r) {
    atual = { ...atual, ...r, token: atual.token };
    await db.meta('sessao', atual);
    emitir();
    return atual;
  },

  async trocarPin(pinAtual, pinNovo) {
    const r = await chamar('auth.trocarPin', { pin_atual: pinAtual, pin_novo: pinNovo });
    return auth.atualizar(r);
  },

  /** Renova a sessão quando faltar menos de 2 h (só online). */
  async renovarSeNecessario() {
    if (!atual || !conexao.online) return;
    const faltaH = (new Date(atual.expira_em) - new Date()) / 3600000;
    const limite = Number(atual.parametros?.SESSAO_RENOVAR_HORAS || 2);
    if (faltaH < limite) {
      try { await auth.atualizar(await chamar('auth.renovar')); } catch (e) { /* tratado pelo evento sessao-expirada */ }
    }
  },

  async sair() {
    try { if (conexao.online) await chamar('auth.logout'); } catch (e) { /* segue saindo */ }
    atual = null;
    await db.meta('sessao', null);
    emitir();
  },

  async expirar() {
    atual = null;
    await db.meta('sessao', null);
    emitir();
  }
};
