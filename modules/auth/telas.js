/**
 * Telas de login e troca de PIN.
 */
import { h, trocar, icone, toast, campo } from '../../core/ui.js';
import { auth } from '../../core/auth.js';
import { VERSAO_APP } from '../../core/versao.js';
import { db } from '../../core/db.js';
import { CONFIG } from '../../core/config.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';

/**
 * Depois do login: com cópia local deste usuário, entra na hora e atualiza em segundo plano;
 * no primeiro acesso (ou outro usuário no aparelho), espera os dados.
 */
async function carregarDados() {
  const temCopia = !!(await db.meta('desde'));
  const p = sync.sincronizarAgora().catch(() => { /* offline: segue com a cópia local */ });
  if (!temCopia) await p;
}

/** Acorda o servidor (Apps Script) enquanto a pessoa digita: o login responde mais rápido. */
let aquecido = false;
function aquecerServidor() {
  if (aquecido || !navigator.onLine) return;
  aquecido = true;
  chamar('sistema.ping', {}, { token: null }).catch(() => { aquecido = false; });
}

function logo() {
  return h('div', { class: 'login-logo' },
    h('img', { class: 'login-nome', src: 'icons/direcional-nome.png', alt: 'DIRECIONAL', width: 466, height: 60 }),
    h('span', {}, 'Gestão Integrada de Obras'));
}

/** Pausa que respeita quem pediu menos movimento na tela. */
const reduzido = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const esperar = (ms) => new Promise((r) => setTimeout(r, reduzido() ? 0 : ms));

/**
 * Abertura animada ao entrar: o nome DIRECIONAL aparece e, embaixo, a sigla G.I.O
 * se expande em "Gestão Integrada de Obras". Roda junto com o login (não o atrasa).
 */
function abertura() {
  const parte = (txt) => h('span', { class: 'gio-x' }, txt);
  const ponto = () => h('span', { class: 'gio-pt' }, '.');
  const gio = h('p', { class: 'gio', 'aria-label': 'Gestão Integrada de Obras' },
    'G', parte('estão'), ponto(), parte(' '), 'I', parte('ntegrada'), ponto(), parte(' de '), 'O', parte('bras'));
  const status = h('p', { class: 'abertura-status', role: 'status' });
  const el = h('div', { class: 'abertura', 'data-teste': 'abertura' },
    h('img', { class: 'abertura-nome', src: 'icons/direcional-nome.png', alt: 'DIRECIONAL', width: 652, height: 84 }),
    gio, status);
  document.body.append(el);
  const inicio = Date.now();
  requestAnimationFrame(() => el.classList.add('ativa'));
  setTimeout(() => el.classList.add('com-sigla'), reduzido() ? 0 : 450);
  setTimeout(() => gio.classList.add('expandida'), reduzido() ? 0 : 950);
  return {
    status: (t) => { status.textContent = t; },
    /** Garante que a sigla terminou de se expandir e fica um instante na tela (~1,9 s desde o toque em Entrar). */
    concluir: async () => { await esperar(Math.max(0, 1900 - (Date.now() - inicio))); },
    fechar: async () => { el.classList.add('saindo'); await esperar(250); el.remove(); }
  };
}

function inputPin(nome, rotulo, autocomplete = 'current-password') {
  return campo(rotulo, h('input', { name: nome, type: 'password', inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: 6,
    minlength: 6, required: true, autocomplete, class: 'input-pin', placeholder: '••••••' }));
}

export async function telaLogin(raiz, { navegar }) {
  const ultimoEmail = (await db.meta('ultimo_email')) || '';
  const msg = h('div', { class: 'msg-erro', role: 'alert', hidden: true });
  const botao = h('button', { class: 'btn btn-pri btn-grande', type: 'submit' }, 'Entrar');
  let timer = null;

  const mostrarErro = (t) => { msg.textContent = t; msg.hidden = false; };

  const contagem = (ate) => {
    clearInterval(timer);
    botao.disabled = true;
    const tick = () => {
      const s = Math.ceil((new Date(ate) - Date.now()) / 1000);
      if (s <= 0) { clearInterval(timer); botao.disabled = false; botao.textContent = 'Entrar'; msg.hidden = true; return; }
      botao.textContent = `Bloqueado (${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})`;
    };
    tick();
    timer = setInterval(tick, 1000);
  };

  const form = h('form', { class: 'login-form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const dados = Object.fromEntries(new FormData(form));
    msg.hidden = true;
    if (!navigator.onLine) return mostrarErro('Sem internet. O primeiro acesso precisa de conexão; depois o app funciona offline por até 12 horas.');
    if (!/^\d{6}$/.test(dados.pin)) return mostrarErro('O PIN tem 6 números.');
    botao.disabled = true; botao.textContent = 'Entrando…';
    const anim = abertura();
    try {
      const s = await auth.entrar(dados.email, dados.pin);
      await db.meta('ultimo_email', dados.email);
      if (!s.pin_trocar) {
        const dadosProntos = carregarDados();
        const lento = setTimeout(() => anim.status('Preparando seus dados…'), 1800);
        await Promise.all([dadosProntos, anim.concluir()]);
        clearTimeout(lento);
      } else await anim.concluir();
      navegar(s.pin_trocar ? '/pin' : '/inicio');
      anim.fechar();
    } catch (err) {
      await anim.fechar();
      botao.disabled = false; botao.textContent = 'Entrar';
      form.pin.value = '';
      mostrarErro(err.message);
      if (err.codigo === 'BLOQUEADO' && err.extra?.bloqueado_ate) contagem(err.extra.bloqueado_ate);
      form.pin.focus();
    }
  } },
  campo('E-mail corporativo', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'username',
    value: ultimoEmail, placeholder: 'nome@direcional.com.br', autocapitalize: 'off' })),
  inputPin('pin', 'PIN (6 números)'),
  msg, botao);

  trocar(raiz, h('main', { class: 'tela-login' },
    h('div', { class: 'login-cartao' }, logo(), form,
      h('p', { class: 'login-rodape' }, 'Esqueceu o PIN? Peça um PIN provisório à Administração.'),
      h('p', { class: 'login-versao' }, 'Versão ' + VERSAO_APP))));
  (ultimoEmail ? form.pin : form.email).focus();
  aquecerServidor();
}

export async function telaTrocarPin(raiz, { navegar }) {
  const obrigatorio = auth.sessao?.pin_trocar;
  const msg = h('div', { class: 'msg-erro', role: 'alert', hidden: true });
  const form = h('form', { class: 'login-form', onsubmit: async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    msg.hidden = true;
    if (d.pin_novo !== d.pin_conf) { msg.textContent = 'A confirmação não confere com o novo PIN.'; msg.hidden = false; return; }
    try {
      await auth.trocarPin(d.pin_atual, d.pin_novo);
      toast('PIN alterado com sucesso.', 'ok');
      await carregarDados();
      navegar('/inicio');
    } catch (err) {
      msg.textContent = err.message; msg.hidden = false;
    }
  } },
  inputPin('pin_atual', obrigatorio ? 'PIN provisório recebido' : 'PIN atual'),
  inputPin('pin_novo', 'Novo PIN', 'new-password'),
  inputPin('pin_conf', 'Confirme o novo PIN', 'new-password'),
  h('small', { class: 'ajuda' }, 'Use 6 números. Não use sequências (123456) nem números repetidos (111111).'),
  msg,
  h('button', { class: 'btn btn-pri btn-grande', type: 'submit' }, 'Salvar novo PIN'),
  obrigatorio
    ? h('button', { class: 'btn btn-link', type: 'button', onclick: async () => { await auth.sair(); navegar('/login'); } }, 'Sair')
    : h('button', { class: 'btn btn-link', type: 'button', onclick: () => history.back() }, 'Cancelar'));

  trocar(raiz, h('main', { class: 'tela-login' },
    h('div', { class: 'login-cartao' }, logo(),
      h('h1', { class: 'login-titulo' }, icone('cadeado'), obrigatorio ? 'Crie seu PIN pessoal' : 'Trocar PIN'),
      obrigatorio ? h('p', { class: 'ajuda' }, 'Por segurança, troque o PIN provisório antes de continuar.') : null,
      form)));
  form.pin_atual.focus();
}
