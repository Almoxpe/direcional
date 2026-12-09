/**
 * Service Worker — guarda o aplicativo no aparelho para abrir sem internet.
 * Ao publicar uma nova versão, altere VERSAO para forçar a atualização do cache.
 * As chamadas à API (POST) nunca passam pelo cache.
 */
const VERSAO = 'direcional-v8.2.0';
const APP = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'core/app.js', 'core/api.js', 'core/auth.js', 'core/config.js', 'core/db.js', 'core/sync.js', 'core/ui.js', 'core/versao.js',
  'modules/auth/telas.js', 'modules/menu/menu.js', 'modules/sync/tela.js', 'modules/admin/admin.js',
  'modules/ferramentaria/inicio.js', 'modules/ferramentaria/comum.js', 'modules/ferramentaria/local.js', 'modules/ferramentaria/liberar.js',
  'modules/ferramentaria/devolver.js', 'modules/ferramentaria/consulta.js', 'modules/ferramentaria/gestao.js', 'modules/ferramentaria/cadastros.js',
  'modules/ferramentaria/relatorios.js',
  'modules/reobra/inicio.js', 'modules/reobra/comum.js', 'modules/reobra/local.js', 'modules/reobra/sobras.js', 'modules/reobra/catalogo.js',
  'modules/reobra/solicitacoes.js', 'modules/reobra/relatorios.js', 'modules/reobra/estoque.js',
  'modules/locacoes/inicio.js', 'modules/locacoes/comum.js', 'modules/locacoes/local.js', 'modules/locacoes/calculo.js',
  'modules/locacoes/maquinas.js', 'modules/locacoes/relatorios.js',
  'modules/conteineres/inicio.js', 'modules/conteineres/comum.js', 'modules/conteineres/local.js', 'modules/conteineres/calculo.js',
  'modules/conteineres/conteineres.js', 'modules/conteineres/contratos.js', 'modules/conteineres/relatorios.js',
  'modules/cacambas/inicio.js', 'modules/cacambas/comum.js', 'modules/cacambas/local.js', 'modules/cacambas/calculo.js',
  'modules/cacambas/cacambas.js', 'modules/cacambas/medicoes.js', 'modules/cacambas/relatorios.js',
  'modules/feedbacks/inicio.js', 'modules/feedbacks/comum.js', 'modules/feedbacks/local.js', 'modules/feedbacks/calculo.js',
  'modules/feedbacks/avaliar.js', 'modules/feedbacks/equipe.js', 'modules/feedbacks/acoes.js', 'modules/feedbacks/relatorios.js',
  'modules/painel/inicio.js', 'modules/painel/coleta.js', 'modules/painel/calculo.js', 'modules/painel/graficos.js', 'modules/painel/local.js', 'vendor/jsQR.js', 'vendor/xlsx.mini.min.js',
  'icons/simbolo-d.png', 'icons/direcional-nome.png', 'icons/d-192.png', 'icons/d-512.png',
  'icons/d-maskable-512.png', 'icons/d-apple-touch.png', 'icons/d-favicon-32.png',
  'icons/modulos/ferramentaria.png', 'icons/modulos/reobra.png', 'icons/modulos/loc_maquinas.png', 'icons/modulos/loc_conteineres.png',
  'icons/modulos/cacambas.png', 'icons/modulos/feedbacks.png', 'icons/modulos/painel.png', 'icons/modulos/admin.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(APP)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO && k !== 'fontes').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return; // API e envios: sempre rede
  const url = new URL(req.url);

  // Fontes do Google: cache em execução (funciona offline depois da 1ª visita)
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open('fontes').then(async (c) => {
      const hit = await c.match(req);
      const rede = fetch(req).then((r) => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || rede;
    }));
    return;
  }
  if (url.origin !== location.origin) return;

  // Navegação: devolve o app guardado (rotas são por #)
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('index.html')));
    return;
  }
  // Arquivos do app: cache primeiro, atualiza em segundo plano
  e.respondWith(caches.open(VERSAO).then(async (c) => {
    const hit = await c.match(req);
    const rede = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
    return hit || rede;
  }));
});
