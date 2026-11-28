/**
 * Ponta a ponta da Ferramentaria (Fase 2): navegador real (Chromium) + PWA + back-end .gs (gas-mock).
 * Rodar: node --test tests/e2e-ferramentaria.test.js     Capturas: tests/capturas/ferr-*.png
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium, devices } = require('playwright');

const PORTA = 8094;
const URL_APP = `http://localhost:${PORTA}/`;
const ADMIN = 'regionalpe27@gmail.com';
const CAPTURAS = path.join(__dirname, 'capturas');
fs.mkdirSync(CAPTURAS, { recursive: true });
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'direcional-ferr-'));
process.env.PORTA = String(PORTA);
process.env.ESTADO = path.join(TMP, 'estado.json');
const { servidor, amb } = require('../dev/server.js');
const PIN_INICIAL = amb.logs.find((l) => l.includes('PIN PROVISÓRIO')).match(/(\d{6})/)[1];
const PIN = '481593';
const GPS = { latitude: -8.0476, longitude: -34.877 };
const FOTO = path.join(TMP, 'foto.png');

function cpf(base) {
  const d = String(base).padStart(9, '0').split('').map(Number);
  for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i); d.push(((s * 10) % 11) % 10); }
  return d.join('');
}
const linhas = (aba, chave = 'FERRAMENTARIA') => {
  const t = amb.abas(chave)[aba].rows;
  return t.slice(1).map((r) => Object.fromEntries(t[0].map((c, i) => [c, r[i]])));
};

let navegador;
test.before(async () => {
  navegador = await chromium.launch();
  const p = await navegador.newPage({ viewport: { width: 640, height: 480 } });
  await p.setContent('<body style="margin:0;background:linear-gradient(135deg,#003DA5,#BA0C2F);height:100vh;display:grid;place-items:center;color:#fff;font:bold 48px Arial">FOTO</body>');
  await p.screenshot({ path: FOTO });
  await p.close();
});
test.after(async () => { await navegador.close(); servidor.close(); });

async function semPendentes(page) {
  await page.waitForFunction(() => !document.querySelector('[data-teste=cab-pendentes]'), null, { timeout: 20000 });
}
async function esperar(fn, msg, ms = 20000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (fn()) return; await new Promise((r) => setTimeout(r, 200)); }
  assert.fail('tempo esgotado: ' + msg);
}
async function foto(page, seletor) {
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click(seletor)]);
  await ch.setFiles(FOTO);
  await page.waitForSelector(seletor + '.btn-foto-ok');
}
async function salvarModal(page) {
  await page.click('.modal .modal-acoes button:has-text("Salvar")');
  await page.waitForSelector('.modal', { state: 'detached' });
}

test('Ferramentaria de ponta a ponta', async (t) => {
  const ctx = await navegador.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, geolocation: GPS, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e)));

  await t.test('entrar e abrir o módulo', async () => {
    await page.goto(URL_APP + '#/login');
    await page.fill('input[name=email]', ADMIN);
    await page.fill('input[name=pin]', PIN_INICIAL);
    await page.click('button[type=submit]');
    await page.waitForSelector('input[name=pin_atual]');
    await page.fill('input[name=pin_atual]', PIN_INICIAL);
    await page.fill('input[name=pin_novo]', PIN);
    await page.fill('input[name=pin_conf]', PIN);
    await page.click('button[type=submit]');
    await page.click('.card-obra:has-text("747C")');
    await page.click('[data-teste=modulo-ferramentaria]');
    await page.waitForSelector('[data-teste=acao-liberar]');
    assert.equal(await page.textContent('[data-teste=ind-em-uso] strong'), '0');
  });

  await t.test('cadastrar funcionários e equipamento', async () => {
    await page.click('[data-teste=acao-cadastros]');
    const novoFunc = async (nome, funcao, n) => {
      await page.click('[data-teste=novo-cadastro]');
      await page.fill('[data-teste=func-nome]', nome);
      await page.fill('[data-teste=func-cpf]', cpf(n));
      await page.fill('[data-teste=func-matricula]', 'M' + n);
      await page.fill('[data-teste=func-funcao]', funcao);
      await salvarModal(page);
    };
    await novoFunc('José da Silva', 'Pedreiro', 300100200);
    await novoFunc('Carlos Souza', 'Encarregado', 300100201);
    await semPendentes(page);
    await page.click('[data-teste=cad-equipamentos]');
    await page.click('[data-teste=novo-cadastro]');
    await page.fill('[data-teste=eq-codigo]', 'FUR-01');
    await page.selectOption('[data-teste=eq-categoria]', { label: 'Ferramenta elétrica' });
    await page.fill('[data-teste=eq-descricao]', 'Furadeira de impacto');
    await page.fill('[data-teste=eq-lacre]', 'L-100');
    await page.screenshot({ path: path.join(CAPTURAS, 'ferr-01-cadastro-equipamento.png') });
    await salvarModal(page);
    await semPendentes(page);
    assert.equal(linhas('FUNCIONARIOS', 'CORE').length, 2);
    const eq = linhas('EQUIPAMENTOS')[0];
    assert.equal(eq.lacre_numero, 'L-100');
    assert.equal(eq.eletrica, 'TRUE');
  });

  await t.test('liberar com foto, GPS, LGPD, assinatura, lacre e extensão', async () => {
    await page.goto(URL_APP + '#/ferr/liberar');
    await page.click('[data-teste=escolher-funcionario]');
    await page.fill('[data-teste=funcionario-busca]', 'josé');
    await page.click('.escolha:has-text("José da Silva")');
    await foto(page, '[data-teste=foto-colaborador]');
    await page.check('[data-teste=lgpd-aceite]');
    const box = await page.locator('[data-teste=assinatura]').boundingBox();
    await page.mouse.move(box.x + 30, box.y + 60); await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 30 + i * 25, box.y + 60 + (i % 2 ? 30 : -10));
    await page.mouse.up();
    await page.click('[data-teste=escolher-encarregado]');
    await page.click('.escolha:has-text("Carlos Souza")');
    await page.click('[data-teste=escolher-equipamento]');
    await page.click('.escolha:has-text("FUR-01")');
    await page.fill('[data-teste=item-lacre]', 'l-100');
    await page.click('[data-teste=item-liberacao] button[aria-label=Mais]');
    await foto(page, '[data-teste=foto-equipamento]');
    await foto(page, '[data-teste=foto-lacre]');
    await page.waitForSelector('[data-teste=confirmar-liberacao]:not([disabled])');
    await page.screenshot({ path: path.join(CAPTURAS, 'ferr-02-liberacao.png'), fullPage: true });
    await page.click('[data-teste=confirmar-liberacao]');
    await page.waitForSelector('[data-teste=acao-liberar]');
    await semPendentes(page);
    await page.waitForFunction(() => document.querySelector('[data-teste=ind-em-uso] strong')?.textContent === '1');
    const emp = linhas('EMPRESTIMOS')[0];
    assert.equal(emp.aberto, 'TRUE');
    assert.equal(emp.extensoes_qtd, '1');
    assert.equal(linhas('ARQUIVOS').length, 4, 'colaborador, assinatura, equipamento e lacre');
    assert.match(linhas('LIBERACOES')[0].endereco, /Endereço simulado/);
    assert.equal(linhas('FUNCIONARIOS', 'CORE').find((f) => f.nome === 'José da Silva').lgpd_versao, '1');
  });

  await t.test('devolver offline com defeito e extensão faltando; sincroniza ao voltar', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await ctx.setOffline(true);
    await page.goto(URL_APP + '#/ferr/devolver').catch(() => {});
    await page.reload();
    await page.waitForSelector('[data-teste=func-devolucao]');
    await page.click('[data-teste=func-devolucao]');
    await page.click('[data-teste=conservacao-defeito]');
    await page.fill('[data-teste=defeito]', 'Mandril travado');
    await page.click('[data-teste=item-devolucao] button:has-text("−")');
    await foto(page, '[data-teste=foto-lacre-devolucao]');
    await page.screenshot({ path: path.join(CAPTURAS, 'ferr-03-devolucao-offline.png'), fullPage: true });
    await page.click('[data-teste=confirmar-devolucao]');
    await page.waitForSelector('[data-teste=acao-liberar]');
    assert.equal(await page.textContent('[data-teste=ind-em-uso] strong'), '0', 'aplicado no aparelho sem internet');
    assert.equal(await page.textContent('[data-teste=ind-manutencao] strong'), '1');
    assert.equal(linhas('DEVOLUCOES').length, 0, 'ainda não chegou ao servidor');
    await ctx.setOffline(false);
    await semPendentes(page);
    assert.equal(linhas('DEVOLUCOES').length, 1);
    assert.equal(linhas('EQUIPAMENTOS')[0].situacao, 'MANUTENCAO');
    assert.equal(linhas('PENDENCIAS')[0].tipo, 'EXTENSAO');
    await page.waitForFunction(() => document.querySelector('[data-teste=ind-pendencias] strong')?.textContent === '1');
  });

  await t.test('manutenção concluída, dossiê com histórico e relatório', async () => {
    await page.click('[data-teste=ind-manutencao]');
    await page.click('[data-teste=concluir-manutencao]');
    await page.click('.modal .modal-acoes button:has-text("Concluir")');
    await esperar(() => linhas('EQUIPAMENTOS')[0].situacao === 'DISPONIVEL', 'equipamento volta a disponível');
    await page.goto(URL_APP + '#/ferr/consulta');
    await page.click('[data-teste=item-equipamento]');
    await page.waitForSelector('.linha-tempo');
    const hist = await page.innerText('.linha-tempo');
    for (const x of ['Liberação', 'Devolução', 'Envio p/ manutenção', 'Retorno da manutenção', 'Cadastro']) assert.ok(hist.includes(x), x);
    await page.screenshot({ path: path.join(CAPTURAS, 'ferr-04-dossie.png'), fullPage: true });
    await page.goto(URL_APP + '#/ferr/relatorios');
    await page.selectOption('[data-teste=rel-tipo]', 'MOVIMENTACOES');
    await page.click('[data-teste=rel-gerar]');
    await page.waitForSelector('[data-teste=rel-tabela]');
    assert.ok((await page.innerText('[data-teste=rel-tabela]')).includes('José da Silva'));
    await page.screenshot({ path: path.join(CAPTURAS, 'ferr-05-relatorio.png') });
    assert.ok(!(await page.innerText('body')).includes('null'));
  });

  await t.test('sem erros de JavaScript', async () => { assert.deepEqual(erros, []); });
  await ctx.close();
});

test('telas da Ferramentaria no celular', async () => {
  const ctx = await navegador.newContext({ ...devices['iPhone 13'], geolocation: GPS, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  await page.goto(URL_APP + '#/login');
  await page.fill('input[name=email]', ADMIN);
  await page.fill('input[name=pin]', PIN);
  await page.click('button[type=submit]');
  await page.click('.card-obra:has-text("747C")');
  await page.click('[data-teste=modulo-ferramentaria]');
  await page.waitForSelector('[data-teste=acao-liberar]');
  await page.screenshot({ path: path.join(CAPTURAS, 'ferr-06-inicio-celular.png'), fullPage: true });
  await page.click('[data-teste=acao-liberar]');
  await page.waitForSelector('[data-teste=escolher-funcionario]');
  await page.screenshot({ path: path.join(CAPTURAS, 'ferr-07-liberar-celular.png'), fullPage: true });
  const largura = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(largura <= 390 + 1, 'sem rolagem horizontal: ' + largura);
  await ctx.close();
});
