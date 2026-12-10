/**
 * app.js — inicialização, rotas e cabeçalho padrão.
 *
 * Rotas (hash): #/login  #/pin  #/obras  #/menu  #/sync  #/admin/<aba>  #/ferr/<tela>  #/reobra/<tela>  #/locacoes/<tela>  #/conteineres/<tela>  #/cacambas/<tela>  #/feedbacks/<tela>  #/painel[/tv|/tetos]
 * Para acrescentar um módulo: importe a tela e registre em ROTAS.
 */
import { h, trocar, icone, toast } from './ui.js';
import { auth } from './auth.js';
import { sync } from './sync.js';
import { conexao } from './api.js';
import { db } from './db.js';
import { telaLogin, telaTrocarPin } from '../modules/auth/telas.js';
import { telaObras, telaMenu, obraAtiva } from '../modules/menu/menu.js';
import { telaSync } from '../modules/sync/tela.js';
import { telaAdmin } from '../modules/admin/admin.js';
import { telaFerramentaria } from '../modules/ferramentaria/inicio.js';
import { telaReobra } from '../modules/reobra/inicio.js';
import { telaLocacoes } from '../modules/locacoes/inicio.js';
import { telaConteineres } from '../modules/conteineres/inicio.js';
import { telaCacambas } from '../modules/cacambas/inicio.js';
import { telaFeedbacks } from '../modules/feedbacks/inicio.js';
import { telaPainel } from '../modules/painel/inicio.js';

const ROTAS = {
  login: { tela: telaLogin, publica: true, semCabecalho: true },
  pin: { tela: telaTrocarPin, permitePinProvisorio: true, semCabecalho: true },
  obras: { tela: telaObras, titulo: 'Obras' },
  menu: { tela: telaMenu, titulo: 'Início' },
  sync: { tela: telaSync, titulo: 'Sincronização' },
  admin: { tela: telaAdmin, titulo: 'Administração' },
  ferr: { tela: telaFerramentaria, titulo: 'Ferramentaria' },
  reobra: { tela: telaReobra, titulo: 'Reobra' },
  locacoes: { tela: telaLocacoes, titulo: 'Locações' },
  conteineres: { tela: telaConteineres, titulo: 'Contêineres' },
  cacambas: { tela: telaCacambas, titulo: 'Caçambas' },
  feedbacks: { tela: telaFeedbacks, titulo: 'Feedbacks' },
  painel: { tela: telaPainel, titulo: 'Painel' }
};

const raiz = document.getElementById('app');
let desmontar = null;
let cabecalho = null;

export function navegar(caminho) {
  const destino = '#' + (caminho === '/inicio' ? '/menu' : caminho);
  if (location.hash === destino) renderizar(); else location.hash = destino;
}

async function renderizar() {
  const partes = (location.hash.replace(/^#\/?/, '') || 'menu').split('/');
  const nome = partes[0];
  const rota = ROTAS[nome] || ROTAS.menu;
  if (typeof desmontar === 'function') { desmontar(); desmontar = null; }
  document.querySelectorAll('.modal-fundo').forEach((m) => m.remove()); // janelas abertas não atravessam telas

  if (!rota.publica && !auth.sessao) return navegar('/login');
  if (auth.sessao?.pin_trocar && !rota.permitePinProvisorio && !rota.publica) return navegar('/pin');
  if (nome === 'login' && auth.sessao && !auth.sessao.pin_trocar) return navegar('/menu');

  const principal = h('main', { id: 'principal', tabindex: '-1' });
  if (rota.semCabecalho) {
    cabecalho = null;
    trocar(raiz, principal);
  } else {
    cabecalho = h('header', { class: 'cabecalho' });
    trocar(raiz, cabecalho, principal);
    await desenharCabecalho(nome);
  }
  try {
    desmontar = await rota.tela(principal, { params: partes.slice(1), navegar });
  } catch (e) {
    console.error(e);
    trocar(principal, h('section', { class: 'conteudo' }, h('p', { class: 'msg-erro' }, 'Erro ao abrir a tela: ' + e.message)));
  }
  document.title = (rota.titulo ? rota.titulo + ' · ' : '') + 'DIRECIONAL';
}

async function desenharCabecalho(nomeRota = null) {
  if (!cabecalho) return;
  const obra = await obraAtiva();
  const c = await sync.contadores();
  const rotaAtual = nomeRota || (location.hash.replace(/^#\/?/, '').split('/')[0] || 'menu');
  const menuUsuario = h('details', { class: 'menu-usuario' },
    h('summary', { 'aria-label': 'Menu do usuário' }, icone('usuario'), h('span', { class: 'so-desktop' }, (auth.usuario?.nome || '').split(' ')[0])),
    h('div', { class: 'menu-usuario-lista' },
      h('p', {}, h('strong', {}, auth.usuario?.nome), h('br'), h('small', {}, auth.usuario?.email), h('br'), h('small', {}, auth.sessao?.perfil?.nome)),
      h('a', { href: '#/pin' }, icone('chave'), 'Trocar PIN'),
      h('a', { href: '#/sync' }, icone('sync'), 'Sincronização'),
      h('button', { onclick: sair }, icone('sair'), 'Sair')));
  trocar(cabecalho, 
    rotaAtual !== 'menu' ? h('a', { href: '#/menu', class: 'btn-icone cab-voltar', 'aria-label': 'Voltar ao início' }, icone('voltar')) : null,
    h('a', { href: '#/menu', class: 'cab-marca', 'aria-label': 'Início' },
      h('img', { class: 'cab-simbolo', src: 'icons/simbolo-d.png', alt: '', width: 34, height: 34 }),
      h('img', { class: 'cab-nome', src: 'icons/direcional-nome.png', alt: 'DIRECIONAL', width: 171, height: 22 })),
    obra ? h('a', { href: '#/obras', class: 'cab-obra', title: 'Trocar obra' }, icone('obra'), h('span', {}, obra.codigo)) : h('span', { class: 'cab-espaco' }),
    h('a', { href: '#/sync', class: 'cab-status ' + (conexao.online ? 'on' : 'off'), 'data-teste': 'status-conexao',
      title: conexao.online ? 'Online' : 'Offline — registros ficam no aparelho' },
    icone(conexao.online ? 'nuvem' : 'nuvemOff'), h('span', {}, conexao.online ? 'ONLINE' : 'OFFLINE'),
    c.aguardando ? h('b', { class: 'cab-pendentes', 'data-teste': 'cab-pendentes', 'aria-label': c.aguardando + ' pendentes' }, String(c.aguardando)) : null,
    sync.emAndamento ? h('span', { class: 'girando' }, icone('sync')) : null),
    menuUsuario);
}

async function sair() {
  const c = await sync.contadores();
  if (c.aguardando && !confirm(`Há ${c.aguardando} operação(ões) ainda não sincronizada(s). Elas ficam guardadas e serão enviadas quando você entrar de novo neste aparelho. Sair mesmo assim?`)) return;
  await auth.sair();
  navegar('/login');
}

async function iniciar() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const novo = reg.installing;
        novo?.addEventListener('statechange', () => {
          if (novo.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Nova versão disponível. Ela será usada na próxima abertura do app.', 'info', 6000);
          }
        });
      });
    }).catch((e) => console.warn('Service Worker não registrado', e));
  }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

  await auth.carregar();
  await sync.recuperar();
  sync.iniciarAutomatico();

  window.addEventListener('hashchange', renderizar);
  window.addEventListener('sessao-expirada', async () => {
    if (!auth.sessao) return;
    await auth.expirar();
    toast('Sua sessão expirou. Entre novamente.', 'erro');
    navegar('/login');
  });
  window.addEventListener('pin-trocar', () => navegar('/pin'));
  window.addEventListener('sync-aviso', (e) => toast(e.detail, 'info', 6000));
  const atualizar = () => desenharCabecalho();
  sync.ouvirStatus(atualizar);
  conexao.ouvir(async (on) => {
    atualizar();
    toast(on ? 'Conexão restabelecida. Sincronizando…' : 'Você está offline. Os registros ficam guardados no aparelho.', on ? 'ok' : 'info');
  });
  // ao entrar/trocar de sessão: baixa os dados e redesenha
  // (só quando a sessão muda de fato: as atualizações da própria sessão durante a sincronização não disparam outra)
  let sessaoAtual = auth.sessao && !auth.sessao.pin_trocar ? auth.sessao.token : null;
  auth.ouvir(async (s) => {
    const chave = s && !s.pin_trocar ? s.token : null;
    if (chave === sessaoAtual) return;
    sessaoAtual = chave;
    if (chave && navigator.onLine) {
      try { await sync.sincronizarAgora(); } catch (e) { /* offline ou erro já sinalizado */ }
    }
  });

  if (auth.sessao && !auth.sessao.pin_trocar && navigator.onLine) {
    if (await db.meta('desde')) {
      // já existe cópia local: abre na hora e atualiza em segundo plano
      sync.sincronizar().catch(() => {});
    } else {
      // primeira carga: espera os dados
      try { await sync.sincronizar(); } catch (e) { /* segue com o que houver */ }
    }
  }
  renderizar();
}

iniciar();
