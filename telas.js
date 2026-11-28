/**
 * Telas de login e troca de PIN.
 */
import { h, trocar, icone, toast, campo } from '../../core/ui.js';
import { auth } from '../../core/auth.js';
import { VERSAO_APP } from '../../core/versao.js';
import { db } from '../../core/db.js';
import { CONFIG } from '../../core/config.js';
import { sync } from '../../core/sync.js';

async function carregarDados() {
  try { await sync.sincronizar(); } catch (e) { /* offline: segue com a cópia local */ }
}

function logo() {
  return h('div', { class: 'login-logo' },
    h('img', { src: 'icons/simbolo-d.svg', alt: '', width: 72, height: 72 }),
    h('div', {}, h('strong', {}, 'DIRECIONAL'), h('span', {}, 'Gestão Integrada de Obras')));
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
    try {
      const s = await auth.entrar(dados.email, dados.pin);
      await db.meta('ultimo_email', dados.email);
      if (!s.pin_trocar) { botao.textContent = 'Carregando dados…'; await carregarDados(); }
      navegar(s.pin_trocar ? '/pin' : '/inicio');
    } catch (err) {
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
