/**
 * Teste de ponta a ponta: navegador real (Chromium) + front-end PWA + back-end .gs (gas-mock).
 * Rodar: node --test tests/e2e.test.js
 * Capturas de tela vão para tests/capturas/.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { chromium, devices } = require('playwright');

const PORTA = 8093;
const URL_APP = `http://localhost:${PORTA}/`;
const ADMIN = 'regionalpe27@gmail.com';
const CAPTURAS = path.join(__dirname, 'capturas');
fs.mkdirSync(CAPTURAS, { recursive: true });

process.env.PORTA = String(PORTA);
process.env.ESTADO = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'direcional-')), 'estado.json');
const { servidor, amb } = require('../dev/server.js');
const PIN_INICIAL = amb.logs.find((l) => l.includes('PIN PROVISÓRIO')).match(/(\d{6})/)[1];
const PIN_ADMIN = '481593';

const linhas = (aba) => {
  const t = amb.abas()[aba].rows;
  return t.slice(1).map((r) => Object.fromEntries(t[0].map((c, i) => [c, r[i]])));
};

let navegador;
test.before(async () => { navegador = await chromium.launch(); });
test.after(async () => { await navegador.close(); servidor.close(); });

async function entrar(page, email, pin) {
  await page.goto(URL_APP + '#/login');
  await page.fill('input[name=email]', email);
  await page.fill('input[name=pin]', pin);
  await page.click('button[type=submit]');
}

async function esperarSemPendentes(page) {
  await page.waitForFunction(() => !document.querySelector('[data-teste=cab-pendentes]'), null, { timeout: 15000 });
}

test('fluxo completo da Fase 1', async (t) => {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errosConsole = [];
  page.on('pageerror', (e) => errosConsole.push(String(e)));

  await t.test('primeiro acesso: PIN provisório obriga troca', async () => {
    await page.goto(URL_APP);
    await page.waitForSelector('.tela-login');
    await page.screenshot({ path: path.join(CAPTURAS, '01-login-desktop.png') });
    await entrar(page, ADMIN, PIN_INICIAL);
    await page.waitForSelector('text=Crie seu PIN pessoal');
    await page.fill('input[name=pin_atual]', PIN_INICIAL);
    await page.fill('input[name=pin_novo]', PIN_ADMIN);
    await page.fill('input[name=pin_conf]', PIN_ADMIN);
    await page.click('button[type=submit]');
    await page.waitForSelector('text=Selecione a obra');
  });

  await t.test('seleção de obra e menu principal', async () => {
    const cards = await page.locator('.card-obra').allInnerTexts();
    assert.ok(cards[0].includes('Visão regional'));
    for (const c of ['747C', '652C', '530C', '530CB', '669C', '792C', '656C']) assert.ok(cards.some((x) => x.includes(c)), c);
    await page.screenshot({ path: path.join(CAPTURAS, '02-obras-desktop.png') });
    await page.click('.card-obra:has-text("747C")');
    await page.waitForSelector('.grade-modulos');
    const modulos = await page.locator('.card-modulo').count();
    assert.equal(modulos, 8);
    assert.equal(await page.locator('.card-breve').count(), 5, '5 módulos em breve (Ferramentaria liberada na Fase 2, Reobra na Fase 3)');
    assert.equal(await page.textContent('[data-teste=status-conexao]'), 'ONLINE');
    assert.ok(!(await page.innerText('body')).includes('null'), 'nenhum "null" visível');
    await page.screenshot({ path: path.join(CAPTURAS, '03-menu-desktop.png') });
  });

  await t.test('offline: cadastrar obra, recarregar o app sem internet e sincronizar ao voltar', async () => {
    await page.click('.card-modulo:has-text("Administração")');
    await page.waitForSelector('.lista-cards .item');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await ctx.setOffline(true);
    await page.waitForSelector('.cab-status.off');
    await page.click('button:has-text("Nova obra")');
    await page.fill('input[name=codigo]', '910x');
    await page.fill('input[name=nome]', 'Obra criada offline');
    await page.fill('input[name=cidade]', 'Recife');
    await page.click('.modal button:has-text("Salvar")');
    await page.waitForSelector('[data-teste=cab-pendentes]');
    assert.equal(await page.textContent('[data-teste=cab-pendentes]'), '1');
    assert.equal(linhas('OBRAS').filter((o) => o.codigo === '910X').length, 0, 'nada chegou ao servidor ainda');

    // recarrega sem internet: o Service Worker serve o app e a sessão continua
    await page.reload();
    await page.waitForSelector('text=910X');
    await page.waitForSelector('text=Aguardando sincronização');
    await page.screenshot({ path: path.join(CAPTURAS, '04-offline-pendente.png') });
    await page.goto(URL_APP + '#/sync');
    await page.waitForSelector('[data-teste=pendentes]');
    assert.equal(await page.textContent('[data-teste=pendentes]'), '1');
    await page.screenshot({ path: path.join(CAPTURAS, '05-sync-offline.png') });

    await ctx.setOffline(false);
    await esperarSemPendentes(page);
    await page.waitForFunction(() => document.querySelector('[data-teste=pendentes]')?.textContent === '0');
    assert.equal(linhas('OBRAS').filter((o) => o.codigo === '910X').length, 1);
    await page.screenshot({ path: path.join(CAPTURAS, '06-sync-confirmado.png') });
  });

  await t.test('queda de conexão depois do servidor gravar: reenvio não duplica', async () => {
    let derrubar = true;
    await page.route('**/api', async (route) => {
      const corpo = route.request().postData() || '';
      if (derrubar && corpo.includes('"sync.enviar"')) {
        derrubar = false;
        await route.fetch(); // o servidor recebe e grava...
        return route.abort('connectionreset'); // ...mas a resposta se perde
      }
      return route.continue();
    });
    await page.goto(URL_APP + '#/admin/obras');
    await page.click('button:has-text("Nova obra")');
    await page.fill('input[name=codigo]', '911X');
    await page.click('.modal button:has-text("Salvar")');
    // a primeira tentativa falha; força nova tentativa
    await page.waitForTimeout(500);
    await page.goto(URL_APP + '#/sync');
    await page.click('button:has-text("Sincronizar agora")');
    await page.waitForFunction(() => document.querySelector('[data-teste=pendentes]')?.textContent === '0', null, { timeout: 15000 });
    await page.unroute('**/api');
    assert.equal(linhas('OBRAS').filter((o) => o.codigo === '911X').length, 1, 'uma única obra 911X no servidor');
    const log = linhas('SYNC_LOG').filter((l) => l.tipo === 'obra.salvar' && l.resposta.includes('911X'));
    assert.equal(log.length, 1);
  });

  await t.test('conflito: alteração offline sobre registro mudado no servidor não é confirmada em silêncio', async () => {
    await page.goto(URL_APP + '#/admin/obras');
    await page.waitForSelector('text=652C');
    await ctx.setOffline(true);
    await page.waitForSelector('.cab-status.off');
    await page.click('.item:has-text("652C") button:has-text("Editar")');
    await page.fill('input[name=nome]', 'Nome digitado offline');
    await page.click('.modal button:has-text("Salvar")');
    // enquanto isso, outra pessoa altera a mesma obra no servidor
    const s = amb.api({ acao: 'auth.login', dados: { email: ADMIN, pin: PIN_ADMIN }, dispositivo_id: 'outro' }).dados;
    const obra = linhas('OBRAS').find((o) => o.codigo === '652C');
    const r = amb.api({ acao: 'sync.enviar', token: s.token, dispositivo_id: 'outro', dados: { operacoes: [{ id: crypto.randomUUID(),
      idempotency_key: crypto.randomUUID(), tipo: 'obra.salvar', versao_base: Number(obra.versao),
      payload: { id: obra.id, codigo: '652C', nome: 'Nome do outro aparelho' } }] } });
    assert.equal(r.dados.resultados[0].resultado, 'OK');

    await ctx.setOffline(false);
    await page.goto(URL_APP + '#/sync');
    await page.waitForSelector('.op-conflito', { timeout: 15000 });
    assert.ok(!(await page.innerText('body')).includes('null'), 'nenhum "null" visível');
    await page.screenshot({ path: path.join(CAPTURAS, '07-conflito.png') });
    assert.equal(linhas('OBRAS').find((o) => o.codigo === '652C').nome, 'Nome do outro aparelho', 'servidor preservado');
    await page.click('button:has-text("Ver diferenças")');
    await page.waitForSelector('tr.dif');
    await page.click('.modal-acoes button:has-text("Fechar")');
    await page.click('button:has-text("Manter versão do servidor")');
    await page.locator('.modal-acoes button', { hasText: /^Descartar$/ }).click();
    await page.waitForSelector('text=Conflito resolvido (descartada)');
    await esperarSemPendentes(page);
    assert.ok(linhas('AUDITORIA').some((a) => a.acao === 'SYNC_DESCARTE'));
    assert.ok(linhas('AUDITORIA').some((a) => a.acao === 'SYNC_CONFLITO'));
  });

  let pinAlmox;
  await t.test('cadastrar usuário com acesso a uma obra e gerar PIN provisório', async () => {
    await page.goto(URL_APP + '#/admin/usuarios');
    await page.click('button:has-text("Novo usuário")');
    await page.fill('input[name=nome]', 'Almoxarife Teste');
    await page.fill('input[name=email]', 'almox.teste@direcional.com.br');
    await page.selectOption('select[name=perfil_id]', { label: await page.locator('select[name=perfil_id] option', { hasText: 'Almoxarife' }).innerText() });
    await page.check('.obras-check label:has-text("747C") input');
    await page.screenshot({ path: path.join(CAPTURAS, '08-novo-usuario.png') });
    await page.click('.modal button:has-text("Salvar")');
    await esperarSemPendentes(page);
    await page.waitForSelector('.item:has-text("Almoxarife Teste")');
    await page.click('.item:has-text("Almoxarife Teste") button:has-text("Editar")');
    await page.click('.modal button:has-text("Gerar PIN provisório")');
    await page.locator('.modal-acoes button', { hasText: /^Gerar PIN$/ }).click();
    await page.waitForSelector('[data-teste=pin-gerado]');
    pinAlmox = (await page.textContent('[data-teste=pin-gerado]')).trim();
    assert.match(pinAlmox, /^\d{6}$/);
    await page.click('button:has-text("Entendi")');
  });

  await t.test('auditoria consultável na Administração', async () => {
    await page.goto(URL_APP + '#/admin/auditoria');
    await page.waitForSelector('.tabela tbody tr');
    const texto = await page.textContent('.tabela');
    assert.ok(texto.includes('LOGIN_OK'));
    assert.ok(texto.includes('USUARIO_CRIADO'));
    await page.screenshot({ path: path.join(CAPTURAS, '09-auditoria.png') });
  });

  await t.test('usuário de obra vê só a obra autorizada e não vê Administração', async () => {
    await page.evaluate(() => { window.confirm = () => true; });
    await page.click('.menu-usuario summary');
    await page.click('.menu-usuario-lista button:has-text("Sair")');
    await page.waitForSelector('.tela-login');
    await entrar(page, 'almox.teste@direcional.com.br', pinAlmox);
    await page.waitForSelector('text=Crie seu PIN pessoal');
    await page.fill('input[name=pin_atual]', pinAlmox);
    await page.fill('input[name=pin_novo]', '864213');
    await page.fill('input[name=pin_conf]', '864213');
    await page.click('button[type=submit]');
    await page.waitForSelector('.grade-modulos'); // só uma obra: vai direto ao menu
    assert.ok((await page.textContent('.cab-obra')).includes('747C'));
    assert.equal(await page.locator('.card-modulo:has-text("Administração")').count(), 0);
    await page.goto(URL_APP + '#/admin/obras');
    await page.waitForSelector('.grade-modulos'); // redirecionado ao menu
    const obrasLocais = await page.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('direcional'); r.onsuccess = () => { const q = r.result.transaction('OBRAS').objectStore('OBRAS').getAll(); q.onsuccess = () => res(q.result.map((o) => o.codigo)); };
    }));
    assert.deepEqual(obrasLocais, ['747C'], 'aparelho só guarda a obra autorizada');
  });

  await t.test('bloqueio após 5 PINs errados', async () => {
    await page.click('.menu-usuario summary');
    await page.click('.menu-usuario-lista button:has-text("Sair")');
    await page.waitForSelector('.tela-login');
    for (let i = 0; i < 5; i++) {
      await page.fill('input[name=pin]', '000001');
      await page.click('button[type=submit]');
      await page.waitForFunction((n) => document.querySelector('.msg-erro:not([hidden])'), i);
      await page.waitForFunction(() => !document.querySelector('button[type=submit]').textContent.includes('Entrando'));
    }
    await page.waitForSelector('button:has-text("Bloqueado")');
    assert.match(await page.textContent('.msg-erro'), /bloqueado/i);
    await page.screenshot({ path: path.join(CAPTURAS, '10-bloqueio.png') });
  });

  assert.deepEqual(errosConsole, [], 'sem erros de JavaScript na página');
  await ctx.close();
});

test('layout no celular (iPhone) e tablet', async () => {
  for (const [nome, disp] of [['iphone', devices['iPhone 13']], ['tablet', devices['iPad (gen 7)']]]) {
    const ctx = await navegador.newContext({ ...disp });
    const page = await ctx.newPage();
    await page.goto(URL_APP + '#/login');
    await page.waitForSelector('.tela-login');
    await page.screenshot({ path: path.join(CAPTURAS, `11-login-${nome}.png`) });
    await entrar(page, ADMIN, PIN_ADMIN);
    await page.waitForSelector('.card-obra');
    await page.click('.card-obra:has-text("530CB")');
    await page.waitForSelector('.grade-modulos');
    const larguraExtra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(larguraExtra <= 0, `sem rolagem horizontal (${nome})`);
    await page.screenshot({ path: path.join(CAPTURAS, `12-menu-${nome}.png`), fullPage: true });
    await page.goto(URL_APP + '#/admin/usuarios');
    await page.waitForSelector('.lista-cards .item');
    await page.screenshot({ path: path.join(CAPTURAS, `13-usuarios-${nome}.png`) });
    await ctx.close();
  }
});

test('primeira carga que falha é refeita sozinha e o menu se atualiza', async () => {
  const ctx = await navegador.newContext({ viewport: { width: 1024, height: 700 } });
  const page = await ctx.newPage();
  let falhas = 0;
  await page.route('**/api', (route) => {
    if (falhas < 1 && (route.request().postData() || '').includes('"dados.carregar"')) { falhas++; return route.abort('connectionreset'); }
    return route.continue();
  });
  await entrar(page, ADMIN, PIN_ADMIN);
  await page.waitForSelector('.titulo-tela');
  // sem dados ainda: vai para a seleção de obra vazia ou menu vazio; em até 15 s os dados chegam e a tela se refaz
  await page.waitForSelector('.card-obra:has-text("747C")', { timeout: 15000 });
  await page.click('.card-obra:has-text("747C")');
  await page.waitForSelector('.card-modulo', { timeout: 5000 });
  assert.equal(falhas, 1);
  await ctx.close();
});
