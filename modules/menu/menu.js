/**
 * Seleção de obra e menu principal.
 */
import { h, trocar, icone, vazio, relativo, toast } from '../../core/ui.js';
import { auth } from '../../core/auth.js';
import { db } from '../../core/db.js';
import { sync } from '../../core/sync.js';

/** Ilustração e subtítulo de cada card do menu (icons/modulos/<codigo>.png). */
const VISUAL_MODULOS = {
  FERRAMENTARIA: 'Máquinas e equipamentos',
  REOBRA: '',
  LOC_MAQUINAS: 'Martelete · Esmerilhadeira · Furadeira',
  LOC_CONTEINERES: '',
  CACAMBAS: 'Coleta de resíduos',
  FEEDBACKS: 'Equipe do almoxarifado',
  PAINEL: 'Visão geral das obras',
  ADMIN: ''
};

/** Módulo → tela e permissão para abrir. Módulos novos acrescentam a sua linha aqui. */
const ROTAS_MODULOS = {
  ADMIN: { caminho: '/admin/obras', perm: 'admin.acessar' },
  FERRAMENTARIA: { caminho: '/ferr', perm: 'ferr.consultar' },
  REOBRA: { caminho: '/reobra', perm: 'reobra.consultar' },
  LOC_MAQUINAS: { caminho: '/locacoes', perm: 'loc.consultar' },
  LOC_CONTEINERES: { caminho: '/conteineres', perm: 'cont.consultar' },
  CACAMBAS: { caminho: '/cacambas', perm: 'cac.consultar' },
  FEEDBACKS: { caminho: '/feedbacks', perm: 'fb.consultar' },
  PAINEL: { caminho: '/painel', perm: 'painel.ver' }
};

/** O Painel abre sozinho uma vez ao abrir o app e depois de escolher a obra (parâmetro PAINEL_ABRIR_PERFIS). */
let painelJaAbriu = false;
auth.ouvir((s) => { if (!s) painelJaAbriu = false; }); // saiu: no próximo login abre de novo
export async function deveAbrirPainel() {
  if (painelJaAbriu || !auth.tem('painel.ver')) return false;
  const m = (await db.todos('MODULOS')).find((x) => x.codigo === 'PAINEL');
  if (!m || !m.ativo || !m.disponivel) return false;
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === 'PAINEL_ABRIR_PERFIS' && x.escopo === 'GLOBAL');
  const lista = String(p ? p.valor : 'ADMIN, GESTOR_REGIONAL, GESTOR_OBRA, ENGENHEIRO, SUPERVISOR, ALMOXARIFE').toUpperCase().split(/[,;\s]+/).filter(Boolean);
  return lista.includes(String(auth.sessao?.perfil?.codigo || '').toUpperCase());
}

export async function obrasDisponiveis() {
  const permitidas = auth.sessao?.obras || [];
  const todas = await db.todos('OBRAS');
  return todas.filter((o) => o.ativo && permitidas.includes(o.id)).sort((a, b) => a.codigo.localeCompare(b.codigo));
}

export async function obraAtiva() {
  const id = await db.meta('obra_ativa');
  if (id === 'REGIONAL' && auth.sessao?.regional) return { id: 'REGIONAL', codigo: 'Regional', nome: 'Todas as obras' };
  const o = id ? await db.get('OBRAS', id) : null;
  return o && o.ativo && (auth.sessao?.obras || []).includes(o.id) ? o : null;
}

export async function telaObras(raiz, { navegar }) {
  const obras = await obrasDisponiveis();
  const parar = sync.ouvir(async () => {
    if (sync.emAndamento || !raiz.isConnected) return;
    if ((await obrasDisponiveis()).length !== obras.length) navegar('/obras');
  });
  const escolher = async (id) => { await db.meta('obra_ativa', id); painelJaAbriu = false; navegar('/menu'); };
  const cards = obras.map((o) => h('button', { class: 'card-obra', onclick: () => escolher(o.id) },
    icone('obra', 'ico ico-grande'),
    h('strong', {}, o.codigo),
    h('span', {}, [o.nome, o.cidade && `${o.cidade}${o.uf ? '/' + o.uf : ''}`].filter(Boolean).join(' · ') || 'Obra ' + o.codigo)));
  if (auth.sessao?.regional) {
    cards.unshift(h('button', { class: 'card-obra card-regional', onclick: () => escolher('REGIONAL') },
      icone('painel', 'ico ico-grande'), h('strong', {}, 'Visão regional'), h('span', {}, `${obras.length} obras`)));
  }
  trocar(raiz, h('section', { class: 'conteudo' },
    h('h1', { class: 'titulo-tela' }, 'Selecione a obra'),
    cards.length ? h('div', { class: 'grade-obras' }, cards)
      : vazio(navigator.onLine ? 'Você ainda não tem acesso a nenhuma obra. Fale com a Administração.'
        : 'Sem dados offline. Conecte-se para carregar suas obras.', 'obra')));
  return parar;
}

export async function telaMenu(raiz, { navegar }) {
  const obra = await obraAtiva();
  if (!obra) {
    const obras = await obrasDisponiveis();
    if (obras.length === 1 && !auth.sessao?.regional) { await db.meta('obra_ativa', obras[0].id); return navegar('/menu'); }
    return navegar('/obras');
  }
  if (await deveAbrirPainel()) { painelJaAbriu = true; return navegar('/painel'); }
  painelJaAbriu = true;
  const modulos = (await db.todos('MODULOS')).filter((m) => m.ativo).sort((a, b) => a.ordem - b.ordem);
  const c = await sync.contadores();
  const ultima = await db.meta('ultima_sync');

  const indicadores = h('div', { class: 'indicadores' },
    h('button', { class: 'indicador', onclick: () => navegar('/obras') },
      h('span', { class: 'ind-rotulo' }, 'Obra ativa'), h('strong', {}, obra.codigo),
      h('span', { class: 'ind-sub' }, obra.nome || (obra.id === 'REGIONAL' ? 'Todas as obras' : 'Trocar obra'))),
    h('button', { class: 'indicador' + (c.aguardando ? ' ind-alerta' : ''), onclick: () => navegar('/sync') },
      h('span', { class: 'ind-rotulo' }, 'Aguardando sincronização'), h('strong', {}, String(c.aguardando)),
      h('span', { class: 'ind-sub' }, 'Última: ' + relativo(ultima))),
    (c.CONFLITO + c.ERRO) ? h('button', { class: 'indicador ind-erro', onclick: () => navegar('/sync') },
      h('span', { class: 'ind-rotulo' }, 'Precisam de atenção'), h('strong', {}, String(c.CONFLITO + c.ERRO)),
      h('span', { class: 'ind-sub' }, `${c.CONFLITO} conflito(s) · ${c.ERRO} erro(s)`)) : null);

  const cards = modulos.filter((m) => m.codigo !== 'ADMIN' || auth.tem('admin.acessar')).map((m) => {
    const rota = ROTAS_MODULOS[m.codigo];
    const disponivel = m.disponivel && (!rota || !rota.perm || auth.tem(rota.perm));
    return h('button', {
      class: 'card-modulo card-menu' + (disponivel ? '' : ' card-breve'),
      disabled: !disponivel,
      'aria-label': m.nome + (disponivel ? '' : ' (em breve)'),
      'data-teste': 'modulo-' + m.codigo.toLowerCase(),
      onclick: () => {
        if (rota) return navegar(rota.caminho);
        // módulo liberado no servidor, mas este aparelho ainda tem a versão anterior do app
        toast('Este módulo chegou numa versão nova do aplicativo. Feche e abra o app (ou recarregue a página) para atualizar.', 'info', 8000);
      }
    },
    m.codigo in VISUAL_MODULOS
      ? h('img', { class: 'ilustracao-modulo', src: `icons/modulos/${m.codigo.toLowerCase()}.png`, alt: '', loading: 'lazy', width: 256, height: 256 })
      : icone(m.icone, 'ico ico-modulo'),
    h('strong', {}, m.nome),
    VISUAL_MODULOS[m.codigo] ? h('span', { class: 'sub-modulo' }, VISUAL_MODULOS[m.codigo]) : null,
    disponivel ? null : h('span', { class: 'selo-breve' }, `Em breve · Fase ${m.fase}`));
  });

  // avisos no aplicativo (8.2.5: no lugar dos e-mails de alerta), carregados depois de desenhar o menu
  const avisos = h('div', { class: 'avisos-menu', 'data-teste': 'avisos-menu' });
  trocar(raiz, h('section', { class: 'conteudo' },
    h('h1', { class: 'titulo-tela' }, `Olá, ${(auth.usuario?.nome || '').split(' ')[0] || 'bem-vindo'}`),
    indicadores,
    avisos,
    h('h2', { class: 'subtitulo titulo-modulos' }, 'Módulos'),
    modulos.length ? h('div', { class: 'grade-modulos grade-menu' }, cards) : vazio('Carregando módulos… conecte-se à internet na primeira vez.', 'modulos')));

  carregarAvisos(avisos, obra, navegar);

  // redesenha quando uma sincronização termina e mudou algo visível (ex.: primeira carga de dados)
  const assinatura = (mods, cont, ult) => JSON.stringify([mods.map((m) => [m.id, m.ativo, m.disponivel]), cont.aguardando, cont.CONFLITO + cont.ERRO, ult]);
  const atual = assinatura(modulos, c, ultima);
  return sync.ouvir(async () => {
    if (sync.emAndamento || !raiz.isConnected) return;
    const mods = (await db.todos('MODULOS')).filter((m) => m.ativo).sort((a, b) => a.ordem - b.ordem);
    if (assinatura(mods, await sync.contadores(), await db.meta('ultima_sync')) !== atual) navegar('/menu');
  });
}

/** Avisos do aplicativo: o que está atrasado ou esperando ação nesta obra (mesma regra do "Atenção agora" do Painel). */
// 8.2.7: cada aviso pode ser dispensado (neste aparelho, para este usuário). Volta se a situação mudar
// (por exemplo, de 1 para 2 pedidos) ou se a pendência for resolvida e surgir de novo.
const chaveAviso = (x) => [x.modulo, x.obra_id, x.texto].join('|');
const chaveDispensados = () => 'avisos_dispensados:' + (auth.usuario?.id || '');

async function carregarAvisos(caixa, obra, navegar, mostrarTodos = false) {
  try {
    const { coletar, atencao, MODULOS_PAINEL } = await import('../painel/coleta.js');
    const C = await coletar(obra.id, true);
    const todos = atencao(C);
    // guarda só as dispensas de avisos que ainda existem (o resto deixa de valer)
    const salvos = (await db.meta(chaveDispensados())) || {};
    const dispensados = {};
    todos.forEach((x) => { if (salvos[chaveAviso(x)]) dispensados[chaveAviso(x)] = salvos[chaveAviso(x)]; });
    if (Object.keys(dispensados).length !== Object.keys(salvos).length) await db.meta(chaveDispensados(), dispensados);
    const ocultos = todos.filter((x) => dispensados[chaveAviso(x)]).length;
    const A = mostrarTodos ? todos : todos.filter((x) => !dispensados[chaveAviso(x)]);
    if (!caixa.isConnected) return;
    if (!todos.length) return trocar(caixa);
    const recarregar = (todosAgora) => carregarAvisos(caixa, obra, navegar, todosAgora);
    const dispensar = async (x, voltar) => {
      const d = (await db.meta(chaveDispensados())) || {};
      if (voltar) delete d[chaveAviso(x)]; else d[chaveAviso(x)] = new Date().toISOString();
      await db.meta(chaveDispensados(), d);
      if (!voltar) toast('Aviso dispensado. Ele volta se a situação mudar.', 'info');
      recarregar(mostrarTodos);
    };
    const codigo = (id) => C.todas.find((o) => o.id === id)?.codigo || '';
    const varias = obra.id === 'REGIONAL';
    const rodape = [];
    if (A.length > 8) rodape.push(h('p', { class: 'ajuda' }, `E mais ${A.length - 8} aviso(s). Abra cada módulo para ver tudo.`));
    if (ocultos && !mostrarTodos) {
      rodape.push(h('button', { class: 'link-avisos', 'data-teste': 'avisos-ver-dispensados', onclick: () => recarregar(true) },
        `Ver ${ocultos === 1 ? '1 aviso dispensado' : ocultos + ' avisos dispensados'}`));
    } else if (mostrarTodos && ocultos) {
      rodape.push(h('button', { class: 'link-avisos', onclick: () => recarregar(false) }, 'Ocultar os dispensados'));
    }
    trocar(caixa, A.length ? h('h2', { class: 'subtitulo' }, icone('alerta'), ` Avisos (${A.length})`) : null,
      A.length ? h('ul', { class: 'lista-atencao' }, A.slice(0, 8).map((x) => {
        const jaDispensado = !!dispensados[chaveAviso(x)];
        return h('li', { class: 'aviso-linha' + (jaDispensado ? ' aviso-dispensado' : '') },
          h('button', { class: 'item-atencao atencao-' + x.nivel, 'data-teste': 'aviso-menu', onclick: async () => {
            if (x.obra_id && x.obra_id !== obra.id) {
              await db.meta('obra_ativa', x.obra_id);
              toast('Obra ativa trocada para ' + codigo(x.obra_id) + '.', 'info');
            }
            navegar(x.destino);
          } },
          h('span', { class: 'atencao-marca' }, x.nivel === 'erro' ? 'Atrasado' : 'Atenção'),
          varias ? h('strong', { class: 'atencao-obra' }, codigo(x.obra_id)) : null,
          h('span', { class: 'atencao-texto' }, x.texto),
          h('span', { class: 'atencao-modulo' }, MODULOS_PAINEL[x.modulo]?.nome || x.modulo)),
          jaDispensado
            ? h('button', { class: 'btn-icone aviso-dispensar', 'data-teste': 'aviso-restaurar', title: 'Mostrar de novo', 'aria-label': 'Mostrar de novo',
              onclick: () => dispensar(x, true) }, icone('sync'))
            : h('button', { class: 'btn-icone aviso-dispensar', 'data-teste': 'aviso-dispensar', title: 'Dispensar aviso', 'aria-label': 'Dispensar aviso',
              onclick: () => dispensar(x, false) }, icone('fechar')));
      })) : null,
      ...rodape);
  } catch (e) {
    console.warn('Avisos do menu:', e);
  }
}
