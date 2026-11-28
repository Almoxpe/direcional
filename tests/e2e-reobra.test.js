/**
 * Ponta a ponta da Reobra (Fase 3): navegador real (Chromium) + PWA + back-end .gs (gas-mock).
 * Duas obras e três usuários: almoxarife da origem (652C), almoxarife e engenheiro do destino (747C).
 * Rodar: node --test tests/e2e-reobra.test.js     Capturas: tests/capturas/reobra-*.png
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { chromium, devices } = require('playwright');

const PORTA = 8095;
const URL_APP = `http://localhost:${PORTA}/`;
const ADMIN = 'regionalpe27@gmail.com';
const CAPTURAS = path.join(__dirname, 'capturas');
fs.mkdirSync(CAPTURAS, { recursive: true });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'direcional-reobra-'));
process.env.PORTA = String(PORTA);
process.env.ESTADO = path.join(TMP, 'estado.json');
const { servidor, amb } = require('../dev/server.js');
const PIN_INICIAL = amb.logs.find((l) => l.includes('PIN PROVISÓRIO')).match(/(\d{6})/)[1];
const PIN = '481593';
const GPS = { latitude: -8.0476, longitude: -34.877 };
const FOTO = path.join(TMP, 'foto.png');

const api = (acao, dados, token) => amb.api({ acao, dados, token, dispositivo_id: 'e2e-setup' });
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.erro)); return r.dados; };
const linhas = (aba) => {
  amb.contexto.Repo.reiniciar();
  const t = amb.abas('REOBRA')[aba].rows;
  return t.slice(1).map((r) => Object.fromEntries(t[0].map((c, i) => [c, r[i]])));
};

let navegador;
const U = {};
test.before(async () => {
  navegador = await chromium.launch();
  const p = await navegador.newPage({ viewport: { width: 640, height: 480 } });
  await p.setContent('<body style="margin:0;background:linear-gradient(135deg,#7a5b2e,#c9a66b);height:100vh;display:grid;place-items:center;color:#fff;font:bold 48px Arial">SOBRA</body>');
  await p.screenshot({ path: FOTO });
  await p.close();
  // equipe criada pelo Administrador (mesmo caminho da tela de usuários)
  const s = ok(api('auth.login', { email: ADMIN, pin: PIN_INICIAL }));
  ok(api('auth.trocarPin', { pin_atual: PIN_INICIAL, pin_novo: PIN }, s.token));
  const dados = ok(api('dados.carregar', {}, s.token));
  const obra = (cod) => dados.entidades.OBRAS.find((o) => o.codigo === cod);
  U.A = obra('747C'); U.B = obra('652C');
  const novo = (nome, perfilCod, obraRef) => {
    const perfil = dados.entidades.PERFIS.find((x) => x.codigo === perfilCod);
    const id = crypto.randomUUID();
    const email = nome.toLowerCase().replace(/\s+/g, '.') + '@direcional.com.br';
    const op = (tipo, payload, extra = {}) => ({ id: crypto.randomUUID(), idempotency_key: crypto.randomUUID(), tipo, payload, criado_local_em: new Date().toISOString(), ...extra });
    const r = ok(api('sync.enviar', { operacoes: [op('usuario.salvar', { id, email, nome, perfil_id: perfil.id }),
      op('vinculo.salvar', { id: crypto.randomUUID(), usuario_ref: id, obra_ref: obraRef }, { obra_id: obraRef })] }, s.token));
    r.resultados.forEach((x) => assert.equal(x.resultado, 'OK', JSON.stringify(x)));
    const pin = ok(api('admin.pin.gerar', { usuario_id: id }, s.token)).pin;
    const ss = ok(api('auth.login', { email, pin }));
    ok(api('auth.trocarPin', { pin_atual: pin, pin_novo: PIN }, ss.token));
    return { id, email, nome };
  };
  U.almoxB = novo('Ana Origem', 'ALMOXARIFE', U.B.id);
  U.almoxA = novo('Bruno Destino', 'ALMOXARIFE', U.A.id);
  U.engA = novo('Clara Engenheira', 'ENGENHEIRO', U.A.id);
});
test.after(async () => { await navegador.close(); servidor.close(); });

/** Espera a fila do aparelho ter `n` operações a mais confirmadas (e nenhuma pendente). Falha se o servidor recusar. */
async function semPendentes(page, n = 1) {
  page._ops = (page._ops || 0) + n;
  const alvo = page._ops;
  const fim = Date.now() + 20000;
  while (Date.now() < fim) {
    const f = await page.evaluate(() => new Promise((res) => {
      const q = indexedDB.open('direcional');
      q.onsuccess = () => { const g = q.result.transaction('fila').objectStore('fila').getAll(); g.onsuccess = () => { res(g.result.map((o) => [o.tipo, o.status, o.erro])); q.result.close(); }; };
    }));
    const ruim = f.filter((o) => o[1] === 'ERRO' || o[1] === 'CONFLITO');
    if (ruim.length) assert.fail('operação recusada: ' + JSON.stringify(ruim));
    if (f.filter((o) => o[1] === 'CONFIRMADO').length >= alvo && !f.some((o) => o[1] === 'PENDENTE' || o[1] === 'ENVIANDO')) {
      await page.waitForFunction(() => !document.querySelector('[data-teste=cab-pendentes]'), null, { timeout: 5000 });
      return;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.fail('tempo esgotado esperando a sincronização');
}
async function esperar(fn, msg, ms = 20000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (fn()) return; await new Promise((r) => setTimeout(r, 200)); }
  assert.fail('tempo esgotado: ' + msg);
}
async function entrar(ctx, email, codObra) {
  const page = await ctx.newPage();
  page._erros = [];
  page.on('pageerror', (e) => page._erros.push(String(e)));
  await page.goto(URL_APP + '#/login');
  await page.fill('input[name=email]', email);
  await page.fill('input[name=pin]', PIN);
  await page.click('button[type=submit]');
  await page.waitForSelector(`.card-obra:has-text("${codObra}"), [data-teste=modulo-reobra]`);
  if (await page.$(`.card-obra:has-text("${codObra}")`)) await page.click(`.card-obra:has-text("${codObra}")`);
  await page.click('[data-teste=modulo-reobra]');
  await page.waitForSelector('[data-teste=acao-catalogo]');
  return page;
}
async function confirmarModal(page, texto) {
  await page.click(`.modal .modal-acoes button:has-text("${texto}")`);
  await page.waitForSelector('.modal', { state: 'detached' });
}
async function irPara(page, hash) {
  await page.goto(URL_APP + '#' + hash);
  await page.waitForLoadState('domcontentloaded');
}

test('Reobra de ponta a ponta entre duas obras', async (t) => {
  const ctxB = await navegador.newContext({ viewport: { width: 1280, height: 860 }, geolocation: GPS, permissions: ['geolocation'] });
  const ctxA = await navegador.newContext({ viewport: { width: 1280, height: 860 } });
  const ctxE = await navegador.newContext({ viewport: { width: 1280, height: 860 } });
  let pB, pA, pE;
  let sobraId;

  await t.test('origem cadastra sobra com foto (online)', async () => {
    pB = await entrar(ctxB, U.almoxB.email, '652C');
    await pB.click('[data-teste=acao-nova]');
    await pB.fill('[data-teste=sobra-codigo]', 'cim-001');
    await pB.fill('[data-teste=sobra-descricao]', 'Cimento CP II 50 kg');
    await pB.selectOption('[data-teste=sobra-unidade]', 'SC');
    await pB.fill('[data-teste=sobra-qtd]', '40');
    await pB.fill('[data-teste=sobra-valor]', '38,50');
    const [ch] = await Promise.all([pB.waitForEvent('filechooser'), pB.click('[data-teste=foto-sobra]')]);
    await ch.setFiles(FOTO);
    await pB.waitForSelector('.foto-mini-g img');
    await pB.screenshot({ path: path.join(CAPTURAS, 'reobra-01-cadastro-sobra.png'), fullPage: true });
    await pB.click('[data-teste=salvar-sobra]');
    await pB.waitForSelector('[data-teste=item-sobra]');
    await semPendentes(pB);
    const s = linhas('SOBRAS')[0];
    sobraId = s.id;
    assert.equal(s.codigo_insumo, 'CIM-001');
    assert.equal(s.qtd_disponivel, '40');
    assert.equal(s.valor_medio, '38.5');
    assert.equal(JSON.parse(s.foto_ids).length, 1);
    assert.equal(linhas('ARQUIVOS_REOBRA').length, 1);
    assert.equal(linhas('INSUMOS').find((i) => i.codigo === 'CIM-001').unidade, 'SC');
  });

  await t.test('origem cadastra outra sobra sem internet e sincroniza depois', async () => {
    await pB.evaluate(() => navigator.serviceWorker.ready);
    await ctxB.setOffline(true);
    await pB.reload();
    await pB.waitForSelector('[data-teste=nova-sobra]');
    await pB.click('[data-teste=nova-sobra]');
    await pB.fill('[data-teste=sobra-codigo]', 'ARG-010');
    await pB.fill('[data-teste=sobra-descricao]', 'Argamassa AC-II 20 kg');
    await pB.selectOption('[data-teste=sobra-unidade]', 'SC');
    await pB.fill('[data-teste=sobra-qtd]', '15,5');
    await pB.click('[data-teste=salvar-sobra]');
    await pB.waitForSelector('[data-teste=item-sobra]:has-text("Argamassa")');
    assert.ok((await pB.innerText('[data-teste=item-sobra]:has-text("Argamassa")')).includes('Aguardando sincronização'));
    assert.equal(linhas('SOBRAS').length, 1, 'ainda não chegou ao servidor');
    await ctxB.setOffline(false);
    await semPendentes(pB);
    await esperar(() => linhas('SOBRAS').length === 2, 'segunda sobra no servidor');
    assert.equal(linhas('SOBRAS').find((s) => s.codigo_insumo === 'ARG-010').qtd_disponivel, '15.5');
  });

  await t.test('destino pede pelo catálogo regional (saldo reservado)', async () => {
    pA = await entrar(ctxA, U.almoxA.email, '747C');
    await pA.click('[data-teste=acao-catalogo]');
    await pA.waitForSelector('[data-teste=item-catalogo]');
    assert.equal(await pA.locator('[data-teste=item-catalogo]').count(), 2);
    await pA.fill('[data-teste=catalogo-busca]', 'cimento');
    await pA.click('[data-teste=item-catalogo]:has-text("Cimento") [data-teste=catalogo-adicionar]');
    await pA.fill('[data-teste=pedido-qtd]', '10');
    await confirmarModal(pA, 'Adicionar');
    await pA.waitForSelector('[data-teste=ver-pedido] .contagem');
    await pA.screenshot({ path: path.join(CAPTURAS, 'reobra-02-catalogo.png'), fullPage: true });
    await pA.click('[data-teste=ver-pedido]');
    await pA.waitForSelector('[data-teste=grupo-origem]');
    await pA.fill('[data-teste=pedido-obs]', 'Para a laje do 5º pavimento');
    await pA.screenshot({ path: path.join(CAPTURAS, 'reobra-03-pedido.png'), fullPage: true });
    await pA.click('[data-teste=enviar-pedido]');
    await confirmarModal(pA, 'Enviar');
    await pA.waitForSelector('[data-teste=item-solicitacao-reobra]');
    await semPendentes(pA);
    const sol = linhas('SOLICITACOES_REOBRA')[0];
    assert.equal(sol.status, 'AGUARDANDO_APROVACAO');
    assert.match(sol.numero, /^RO-\d{4}-0001$/);
    assert.equal(sol.observacao, 'Para a laje do 5º pavimento');
    const s = linhas('SOBRAS').find((x) => x.id === sobraId);
    assert.equal(s.qtd_disponivel, '30');
    assert.equal(s.qtd_reservada, '10');
  });

  await t.test('engenheiro do destino aprova (prazo da BUILD em horas úteis)', async () => {
    pE = await entrar(ctxE, U.engA.email, '747C');
    await pE.waitForFunction(() => document.querySelector('[data-teste=ind-aprovar] strong')?.textContent === '1');
    await pE.click('[data-teste=ind-aprovar]');
    await pE.click('[data-teste=item-solicitacao-reobra]');
    await pE.click('[data-teste=aprovar]');
    await confirmarModal(pE, 'Aprovar');
    await semPendentes(pE);
    const sol = linhas('SOLICITACOES_REOBRA')[0];
    assert.equal(sol.status, 'APROVADA');
    assert.ok(sol.prazo_build > sol.aprovado_em);
    await pE.waitForSelector('.selo:has-text("Aprovada")');
  });

  await t.test('origem informa o ID da BUILD (saldo sai da origem)', async () => {
    await irPara(pB, '/reobra');
    await pB.waitForFunction(() => document.querySelector('[data-teste=ind-transferir] strong')?.textContent === '1', null, { timeout: 20000 });
    await pB.click('[data-teste=ind-transferir]');
    await pB.click('[data-teste=item-solicitacao-reobra]');
    await pB.click('[data-teste=informar-build]');
    assert.match(await pB.getAttribute('[data-teste=link-build]', 'href'), /autodesk/);
    await pB.fill('[data-teste=build-id]', 'bld-2026-778');
    await pB.screenshot({ path: path.join(CAPTURAS, 'reobra-04-build.png') });
    await confirmarModal(pB, 'Confirmar transferência');
    await semPendentes(pB);
    const sol = linhas('SOLICITACOES_REOBRA')[0];
    assert.equal(sol.status, 'TRANSFERIDA');
    assert.equal(sol.build_id, 'BLD-2026-778');
    const s = linhas('SOBRAS').find((x) => x.id === sobraId);
    assert.equal(s.qtd_reservada, '0');
    assert.equal(s.qtd_transferida, '10');
  });

  await t.test('destino recebe com divergência', async () => {
    await irPara(pA, '/reobra');
    await pA.waitForFunction(() => document.querySelector('[data-teste=ind-receber] strong')?.textContent === '1', null, { timeout: 20000 });
    await pA.click('[data-teste=ind-receber]');
    await pA.click('[data-teste=item-solicitacao-reobra]');
    await pA.click('[data-teste=receber-reobra]');
    await pA.fill('[data-teste=recebido-qtd]', '8');
    await pA.click('.modal .modal-acoes button:has-text("Confirmar recebimento")');
    await pA.waitForSelector('.toast-erro:has-text("observação")');
    await pA.fill('[data-teste=recebido-obs]', 'Dois sacos chegaram rasgados');
    await confirmarModal(pA, 'Confirmar recebimento');
    await semPendentes(pA);
    const sol = linhas('SOLICITACOES_REOBRA')[0];
    assert.equal(sol.status, 'RECEBIDA');
    assert.equal(sol.divergencia, 'TRUE');
    assert.equal(Number(sol.valor_recebido), 308);
    await pA.waitForSelector('.linha-tempo');
    const hist = await pA.innerText('.linha-tempo');
    for (const x of ['Solicitação', 'Aprovação', 'Transferência na BUILD', 'Recebimento']) assert.ok(hist.includes(x), x);
    await pA.screenshot({ path: path.join(CAPTURAS, 'reobra-05-solicitacao-recebida.png'), fullPage: true });
  });

  await t.test('relatório de economia e indicadores', async () => {
    await irPara(pA, '/reobra/relatorios');
    await pA.selectOption('[data-teste=rel-tipo]', 'ECONOMIA');
    await pA.click('[data-teste=rel-gerar]');
    await pA.waitForSelector('[data-teste=rel-tabela]');
    assert.ok((await pA.innerText('[data-teste=rel-tabela]')).includes('747C'));
    await pA.screenshot({ path: path.join(CAPTURAS, 'reobra-06-relatorio.png') });
    await irPara(pA, '/reobra');
    await pA.waitForSelector('[data-teste=ind-economia]');
    assert.match(await pA.innerText('[data-teste=ind-economia]'), /308,00/);
    assert.ok(!(await pA.innerText('body')).includes('undefined'));
  });

  await t.test('dossiê da sobra na origem', async () => {
    await irPara(pB, '/reobra/sobra/' + sobraId);
    await pB.waitForSelector('.linha-tempo');
    const txt = await pB.innerText('.conteudo');
    assert.ok(txt.includes('RO-'));
    assert.ok(txt.includes('Transferido'));
    assert.ok(txt.includes('Cadastro'));
  });

  await t.test('sem erros de JavaScript', async () => {
    assert.deepEqual([...pA._erros, ...pB._erros, ...pE._erros], []);
  });
  await Promise.all([ctxA.close(), ctxB.close(), ctxE.close()]);
});

test('telas da Reobra no celular', async () => {
  const ctx = await navegador.newContext({ ...devices['iPhone 13'] });
  const page = await entrar(ctx, U.almoxA.email, '747C');
  await page.screenshot({ path: path.join(CAPTURAS, 'reobra-07-inicio-celular.png'), fullPage: true });
  const larguras = [await page.evaluate(() => document.documentElement.scrollWidth)];
  await page.click('[data-teste=acao-catalogo]');
  await page.waitForSelector('[data-teste=item-catalogo]');
  await page.screenshot({ path: path.join(CAPTURAS, 'reobra-08-catalogo-celular.png'), fullPage: true });
  larguras.push(await page.evaluate(() => document.documentElement.scrollWidth));
  await page.click('[data-teste=item-catalogo] [data-teste=catalogo-adicionar]');
  await page.fill('[data-teste=pedido-qtd]', '1');
  await confirmarModal(page, 'Adicionar');
  await irPara(page, '/reobra/carrinho');
  await page.waitForSelector('[data-teste=grupo-origem]');
  await page.screenshot({ path: path.join(CAPTURAS, 'reobra-09-pedido-celular.png'), fullPage: true });
  larguras.push(await page.evaluate(() => document.documentElement.scrollWidth));
  await irPara(page, '/reobra/solicitacoes/historico');
  await page.waitForSelector('[data-teste=item-solicitacao-reobra]');
  await page.click('[data-teste=item-solicitacao-reobra]');
  await page.waitForSelector('[data-teste=itens-solicitacao]');
  await page.screenshot({ path: path.join(CAPTURAS, 'reobra-10-solicitacao-celular.png'), fullPage: true });
  larguras.push(await page.evaluate(() => document.documentElement.scrollWidth));
  larguras.forEach((l) => assert.ok(l <= 390 + 1, 'sem rolagem horizontal: ' + larguras.join(', ')));
  assert.deepEqual(page._erros, []);
  await ctx.close();
});
