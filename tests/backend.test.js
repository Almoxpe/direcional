/**
 * Testes do back-end (Apps Script) executados localmente com gas-mock.
 * Rodar: node --test tests/
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { criarAmbiente } = require('../dev/gas-mock');

const ADMIN = 'regionalpe27@gmail.com';
const DISP = 'disp-teste';

function instalar() {
  const amb = criarAmbiente({ silencioso: true });
  amb.rodar('instalar');
  const linha = amb.logs.find((l) => l.includes('PIN PROVISÓRIO'));
  const pin = linha.match(/(\d{6})/)[1];
  return { amb, pin };
}

function chamar(amb, acao, dados, token) {
  return amb.api({ acao, dados, token, dispositivo_id: DISP });
}

function ok(r) {
  assert.equal(r.ok, true, JSON.stringify(r.erro));
  return r.dados;
}

function op(tipo, payload, extra = {}) {
  return Object.assign({ id: crypto.randomUUID(), idempotency_key: crypto.randomUUID(), tipo, payload,
    criado_local_em: new Date().toISOString() }, extra);
}

/** Instala, faz login do admin e troca o PIN provisório. */
function adminPronto() {
  const { amb, pin } = instalar();
  const s = ok(chamar(amb, 'auth.login', { email: ADMIN, pin }));
  ok(chamar(amb, 'auth.trocarPin', { pin_atual: pin, pin_novo: '481593' }, s.token));
  return { amb, token: s.token };
}

/** Cria usuário com perfil e (opcional) vínculo a uma obra, gera PIN e define PIN definitivo. */
function criarUsuario(amb, token, email, codigoPerfil, obraId) {
  const dados = ok(chamar(amb, 'dados.carregar', {}, token));
  const perfil = dados.entidades.PERFIS.find((p) => p.codigo === codigoPerfil);
  const uid = crypto.randomUUID();
  const r = ok(chamar(amb, 'sync.enviar', { operacoes: [op('usuario.salvar', { id: uid, email, nome: 'Teste ' + codigoPerfil, perfil_id: perfil.id })] }, token));
  assert.equal(r.resultados[0].resultado, 'OK', JSON.stringify(r.resultados[0]));
  if (obraId) {
    const v = ok(chamar(amb, 'sync.enviar', { operacoes: [op('vinculo.salvar', { id: crypto.randomUUID(), usuario_ref: uid, obra_ref: obraId }, { obra_id: obraId })] }, token));
    assert.equal(v.resultados[0].resultado, 'OK', JSON.stringify(v.resultados[0]));
  }
  const pin = ok(chamar(amb, 'admin.pin.gerar', { usuario_id: uid }, token)).pin;
  const s = ok(chamar(amb, 'auth.login', { email, pin }));
  ok(chamar(amb, 'auth.trocarPin', { pin_atual: pin, pin_novo: '273849' }, s.token));
  return { id: uid, token: s.token };
}

test('instalação cria abas, perfis, módulos, parâmetros, 7 obras e admin', () => {
  const { amb } = instalar();
  const abas = amb.abas();
  for (const t of ['OBRAS', 'USUARIOS', 'PERFIS', 'USUARIO_OBRA', 'MODULOS', 'PARAMETROS', 'SESSOES', 'AUDITORIA', 'SYNC_LOG']) {
    assert.ok(abas[t], 'aba ' + t);
  }
  assert.equal(abas.Sheet1, undefined, 'aba padrão removida');
  const codigos = abas.OBRAS.rows.slice(1).map((r) => r[abas.OBRAS.rows[0].indexOf('codigo')]);
  assert.deepEqual(codigos, ['747C', '652C', '530C', '530CB', '669C', '792C', '656C']);
  assert.equal(abas.PERFIS.rows.length - 1, 6);
  assert.equal(abas.MODULOS.rows.length - 1, 8);
  // reinstalar não duplica
  amb.rodar('instalar');
  assert.equal(amb.abas().OBRAS.rows.length - 1, 7);
  assert.equal(amb.abas().USUARIOS.rows.length - 1, 1);
});

test('PIN nunca fica em texto aberto na planilha', () => {
  const { amb, pin } = instalar();
  const conteudo = JSON.stringify(amb.abas());
  assert.ok(!conteudo.includes('"' + pin + '"'), 'PIN em texto aberto encontrado');
  const u = amb.abas().USUARIOS;
  const hash = u.rows[1][u.rows[0].indexOf('pin_hash')];
  assert.match(hash, /^[0-9a-f]{64}$/);
});

test('login: PIN provisório obriga troca antes de qualquer outra ação', () => {
  const { amb, pin } = instalar();
  const s = ok(chamar(amb, 'auth.login', { email: ADMIN.toUpperCase(), pin }));
  assert.equal(s.pin_trocar, true);
  const bloqueado = chamar(amb, 'dados.carregar', {}, s.token);
  assert.equal(bloqueado.ok, false);
  assert.equal(bloqueado.erro.extra.pin_trocar, true);
  // PIN fraco recusado
  assert.equal(chamar(amb, 'auth.trocarPin', { pin_atual: pin, pin_novo: '111111' }, s.token).erro.codigo, 'VALIDACAO');
  assert.equal(chamar(amb, 'auth.trocarPin', { pin_atual: pin, pin_novo: '123456' }, s.token).erro.codigo, 'VALIDACAO');
  assert.equal(chamar(amb, 'auth.trocarPin', { pin_atual: pin, pin_novo: '12a456' }, s.token).erro.codigo, 'VALIDACAO');
  const t = ok(chamar(amb, 'auth.trocarPin', { pin_atual: pin, pin_novo: '481593' }, s.token));
  assert.equal(t.pin_trocar, false);
  ok(chamar(amb, 'dados.carregar', {}, s.token));
  // PIN antigo não funciona mais
  assert.equal(chamar(amb, 'auth.login', { email: ADMIN, pin }).erro.codigo, 'CREDENCIAIS');
  ok(chamar(amb, 'auth.login', { email: ADMIN, pin: '481593' }));
});

test('domínio: só @direcional.com.br e exceções cadastradas', () => {
  const { amb, token } = adminPronto();
  const r = chamar(amb, 'auth.login', { email: 'alguem@gmail.com', pin: '481593' });
  assert.equal(r.erro.codigo, 'CREDENCIAIS');
  assert.match(r.erro.mensagem, /corporativo/);
  const dados = ok(chamar(amb, 'dados.carregar', {}, token));
  const perfil = dados.entidades.PERFIS.find((p) => p.codigo === 'ALMOXARIFE');
  const x = ok(chamar(amb, 'sync.enviar', { operacoes: [op('usuario.salvar', { id: crypto.randomUUID(), email: 'fulano@gmail.com', nome: 'F', perfil_id: perfil.id })] }, token));
  assert.equal(x.resultados[0].resultado, 'ERRO');
  assert.match(x.resultados[0].erro.mensagem, /domínio/);
});

test('bloqueio após 5 tentativas por 10 minutos, com auditoria', () => {
  const { amb } = adminPronto();
  let agora = Date.now();
  amb.definirRelogio(() => new Date(agora));
  for (let i = 1; i <= 4; i++) {
    const r = chamar(amb, 'auth.login', { email: ADMIN, pin: '000001' });
    assert.equal(r.erro.codigo, 'CREDENCIAIS');
    assert.equal(r.erro.extra.restantes, 5 - i);
  }
  const quinta = chamar(amb, 'auth.login', { email: ADMIN, pin: '000001' });
  assert.equal(quinta.erro.codigo, 'BLOQUEADO');
  // mesmo com PIN certo, continua bloqueado
  assert.equal(chamar(amb, 'auth.login', { email: ADMIN, pin: '481593' }).erro.codigo, 'BLOQUEADO');
  agora += 9 * 60000;
  assert.equal(chamar(amb, 'auth.login', { email: ADMIN, pin: '481593' }).erro.codigo, 'BLOQUEADO');
  agora += 61000;
  ok(chamar(amb, 'auth.login', { email: ADMIN, pin: '481593' }));
  const acoes = amb.abas().AUDITORIA.rows.slice(1).map((r) => r[amb.abas().AUDITORIA.rows[0].indexOf('acao')]);
  assert.ok(acoes.includes('BLOQUEIO'));
  assert.ok(acoes.filter((a) => a === 'LOGIN_FALHA').length >= 7);
});

test('sessão expira em 12 h e renova quando faltam menos de 2 h', () => {
  const { amb, token } = adminPronto();
  let agora = Date.now();
  amb.definirRelogio(() => new Date(agora));
  agora += 9 * 3600000;
  const r1 = ok(chamar(amb, 'auth.renovar', {}, token));
  const exp1 = new Date(r1.expira_em).getTime();
  assert.ok(exp1 - agora < 3.1 * 3600000, 'não renova com mais de 2 h restantes');
  agora += 2 * 3600000; // falta 1 h
  const r2 = ok(chamar(amb, 'auth.renovar', {}, token));
  assert.ok(new Date(r2.expira_em).getTime() - agora > 11.9 * 3600000, 'renovou para +12 h');
  agora += 12.1 * 3600000;
  assert.equal(chamar(amb, 'dados.carregar', {}, token).erro.codigo, 'NAO_AUTENTICADO');
});

test('logout revoga o token', () => {
  const { amb, token } = adminPronto();
  ok(chamar(amb, 'auth.logout', {}, token));
  assert.equal(chamar(amb, 'dados.carregar', {}, token).erro.codigo, 'NAO_AUTENTICADO');
});

test('sincronização: reenviar a mesma operação 3 vezes grava uma única vez', () => {
  const { amb, token } = adminPronto();
  const id = crypto.randomUUID();
  const o = op('obra.salvar', { id, codigo: '900X', nome: 'Obra teste', cidade: 'Recife', uf: 'pe' });
  const r1 = ok(chamar(amb, 'sync.enviar', { operacoes: [o] }, token)).resultados[0];
  const r2 = ok(chamar(amb, 'sync.enviar', { operacoes: [o] }, token)).resultados[0];
  const r3 = ok(chamar(amb, 'sync.enviar', { operacoes: [o, o] }, token)).resultados;
  assert.equal(r1.resultado, 'OK');
  assert.equal(r2.resultado, 'DUPLICADO');
  assert.equal(r3[0].resultado, 'DUPLICADO');
  assert.equal(r3[1].resultado, 'DUPLICADO');
  assert.equal(r1.registro.uf, 'PE');
  const obras = amb.abas().OBRAS.rows.filter((r) => r.includes('900X'));
  assert.equal(obras.length, 1);
  const log = amb.abas().SYNC_LOG.rows.filter((r) => r[0] === o.idempotency_key);
  assert.equal(log.length, 1);
});

test('sincronização: alteração com versão antiga vira CONFLITO e não é aplicada', () => {
  const { amb, token } = adminPronto();
  const id = crypto.randomUUID();
  ok(chamar(amb, 'sync.enviar', { operacoes: [op('obra.salvar', { id, codigo: '901X', nome: 'Original' })] }, token));
  // aparelho A altera (versão 1 → 2)
  const a = ok(chamar(amb, 'sync.enviar', { operacoes: [op('obra.salvar', { id, codigo: '901X', nome: 'Alterado por A' }, { versao_base: 1 })] }, token)).resultados[0];
  assert.equal(a.resultado, 'OK');
  assert.equal(a.registro.versao, 2);
  // aparelho B, offline, também partiu da versão 1
  const b = ok(chamar(amb, 'sync.enviar', { operacoes: [op('obra.salvar', { id, codigo: '901X', nome: 'Alterado por B' }, { versao_base: 1 })] }, token)).resultados[0];
  assert.equal(b.resultado, 'CONFLITO');
  assert.equal(b.registro.nome, 'Alterado por A');
  const dados = ok(chamar(amb, 'dados.carregar', {}, token));
  assert.equal(dados.entidades.OBRAS.find((o) => o.id === id).nome, 'Alterado por A');
  const acoes = amb.abas().AUDITORIA.rows.map((r) => r[amb.abas().AUDITORIA.rows[0].indexOf('acao')]);
  assert.ok(acoes.includes('SYNC_CONFLITO'));
});

test('código de obra duplicado é recusado', () => {
  const { amb, token } = adminPronto();
  const r = ok(chamar(amb, 'sync.enviar', { operacoes: [op('obra.salvar', { id: crypto.randomUUID(), codigo: '747c' })] }, token)).resultados[0];
  assert.equal(r.resultado, 'ERRO');
  assert.equal(r.erro.codigo, 'VALIDACAO');
});

test('permissões validadas no servidor, mesmo chamando a API direto', () => {
  const { amb, token } = adminPronto();
  const dados = ok(chamar(amb, 'dados.carregar', {}, token));
  const obra747 = dados.entidades.OBRAS.find((o) => o.codigo === '747C');
  const obra652 = dados.entidades.OBRAS.find((o) => o.codigo === '652C');
  const almox = criarUsuario(amb, token, 'almox@direcional.com.br', 'ALMOXARIFE', obra747.id);

  // vê só a obra autorizada
  const d2 = ok(chamar(amb, 'dados.carregar', {}, almox.token));
  assert.deepEqual(d2.entidades.OBRAS.map((o) => o.codigo), ['747C']);
  assert.equal(d2.entidades.USUARIOS, undefined, 'almoxarife não recebe a lista de usuários');
  // não pode cadastrar obra
  const r = ok(chamar(amb, 'sync.enviar', { operacoes: [op('obra.salvar', { id: crypto.randomUUID(), codigo: '999Z' })] }, almox.token)).resultados[0];
  assert.equal(r.erro.codigo, 'SEM_PERMISSAO');
  // não pode operar em obra não autorizada
  const r2 = ok(chamar(amb, 'sync.enviar', { operacoes: [op('obra.salvar', { id: obra652.id, codigo: '652C' }, { obra_id: obra652.id, versao_base: 1 })] }, almox.token)).resultados[0];
  assert.equal(r2.erro.codigo, 'OBRA_NAO_AUTORIZADA');
  // ações administrativas diretas
  assert.equal(chamar(amb, 'admin.auditoria', {}, almox.token).erro.codigo, 'SEM_PERMISSAO');
  assert.equal(chamar(amb, 'admin.pin.gerar', { usuario_id: almox.id }, almox.token).erro.codigo, 'SEM_PERMISSAO');
  // gestor regional vê tudo, mas não altera
  const gr = criarUsuario(amb, token, 'gestor@direcional.com.br', 'GESTOR_REGIONAL');
  const d3 = ok(chamar(amb, 'dados.carregar', {}, gr.token));
  assert.equal(d3.entidades.OBRAS.length, 7);
  ok(chamar(amb, 'admin.auditoria', {}, gr.token));
  const r3 = ok(chamar(amb, 'sync.enviar', { operacoes: [op('obra.salvar', { id: obra652.id, codigo: '652C', nome: 'x' }, { versao_base: 1 })] }, gr.token)).resultados[0];
  assert.equal(r3.erro.codigo, 'SEM_PERMISSAO');
});

test('desativar usuário derruba as sessões dele na hora', () => {
  const { amb, token } = adminPronto();
  const d = ok(chamar(amb, 'dados.carregar', {}, token));
  const obra = d.entidades.OBRAS[0];
  const u = criarUsuario(amb, token, 'func@direcional.com.br', 'FUNCIONARIO', obra.id);
  ok(chamar(amb, 'dados.carregar', {}, u.token));
  const atual = ok(chamar(amb, 'dados.carregar', {}, token)).entidades.USUARIOS.find((x) => x.id === u.id);
  const r = ok(chamar(amb, 'sync.enviar', { operacoes: [op('usuario.salvar', { id: u.id, email: atual.email, nome: atual.nome, perfil_id: atual.perfil_id, ativo: false }, { versao_base: atual.versao })] }, token)).resultados[0];
  assert.equal(r.resultado, 'OK', JSON.stringify(r));
  assert.equal(chamar(amb, 'dados.carregar', {}, u.token).erro.codigo, 'NAO_AUTENTICADO');
  assert.equal(chamar(amb, 'auth.login', { email: 'func@direcional.com.br', pin: '273849' }).erro.codigo, 'CREDENCIAIS');
});

test('admin não pode desativar a si mesmo', () => {
  const { amb, token } = adminPronto();
  const eu = ok(chamar(amb, 'dados.carregar', {}, token)).entidades.USUARIOS.find((u) => u.email === ADMIN);
  const r = ok(chamar(amb, 'sync.enviar', { operacoes: [op('usuario.salvar', { id: eu.id, email: eu.email, nome: eu.nome, perfil_id: eu.perfil_id, ativo: false }, { versao_base: eu.versao })] }, token)).resultados[0];
  assert.equal(r.resultado, 'ERRO');
});

test('carga incremental devolve só o que mudou', () => {
  const { amb, token } = adminPronto();
  const d1 = ok(chamar(amb, 'dados.carregar', {}, token));
  assert.equal(d1.entidades.OBRAS.length, 7);
  const desde = {}; Object.keys(d1.entidades).forEach((k) => { desde[k] = d1.servidor_agora; });
  const d2 = ok(chamar(amb, 'dados.carregar', { desde }, token));
  assert.equal(d2.entidades.OBRAS.length, 0);
  ok(chamar(amb, 'sync.enviar', { operacoes: [op('obra.salvar', { id: crypto.randomUUID(), codigo: '902X' })] }, token));
  const d3 = ok(chamar(amb, 'dados.carregar', { desde }, token));
  assert.deepEqual(d3.entidades.OBRAS.map((o) => o.codigo), ['902X']);
  assert.ok(!JSON.stringify(d1).includes('pin_hash'), 'hash não sai do servidor');
});

test('parâmetros validados', () => {
  const { amb, token } = adminPronto();
  const p = ok(chamar(amb, 'dados.carregar', {}, token)).entidades.PARAMETROS.find((x) => x.chave === 'SESSAO_HORAS');
  const r = ok(chamar(amb, 'sync.enviar', { operacoes: [op('parametro.salvar', { id: p.id, valor: '48' }, { versao_base: p.versao })] }, token)).resultados[0];
  assert.equal(r.erro.codigo, 'VALIDACAO');
  const r2 = ok(chamar(amb, 'sync.enviar', { operacoes: [op('parametro.salvar', { id: p.id, valor: '10' }, { versao_base: p.versao })] }, token)).resultados[0];
  assert.equal(r2.resultado, 'OK');
});

test('auditoria: consulta paginada e sem caminho de exclusão', () => {
  const { amb, token } = adminPronto();
  const a = ok(chamar(amb, 'admin.auditoria', { pagina: 1, tamanho: 10 }, token));
  assert.ok(a.total > 5);
  assert.equal(a.itens.length, 10);
  assert.ok(a.itens[0].data_hora >= a.itens[9].data_hora, 'mais recentes primeiro');
  const f = ok(chamar(amb, 'admin.auditoria', { acao: 'LOGIN_OK' }, token));
  assert.ok(f.itens.every((i) => i.acao === 'LOGIN_OK'));
  assert.throws(() => amb.contexto.Repo.atualizar('AUDITORIA', 'x', {}), /imutável/);
  const acoes = Object.keys(amb.contexto.ACOES);
  assert.ok(!acoes.some((x) => /excluir|apagar|delete/i.test(x)));
  // nenhum hash de PIN vaza para a auditoria
  assert.ok(!JSON.stringify(amb.abas().AUDITORIA).match(/"pin_hash":"[0-9a-f]{64}"/));
});

test('ação desconhecida e corpo inválido', () => {
  const { amb } = instalar();
  assert.equal(chamar(amb, 'xyz', {}).erro.codigo, 'VALIDACAO');
  const saida = amb.contexto.doPost({ postData: { contents: '{quebrado' } });
  assert.equal(JSON.parse(saida.getContent()).erro.codigo, 'VALIDACAO');
});
