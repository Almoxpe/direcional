/**
 * Testes do back-end da Ferramentaria (Fase 2), executados localmente com gas-mock.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { criarAmbiente } = require('../dev/gas-mock');

const ADMIN = 'regionalpe27@gmail.com';
const DISP = 'disp-teste';
const AGORA = new Date('2026-11-27T21:00:00.000Z'); // 18:00 em Recife (sexta-feira)
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function chamar(amb, acao, dados, token) { return amb.api({ acao, dados, token, dispositivo_id: DISP }); }
function ok(r) { assert.equal(r.ok, true, JSON.stringify(r.erro)); return r.dados; }
function op(tipo, payload, extra = {}) {
  return Object.assign({ id: crypto.randomUUID(), idempotency_key: crypto.randomUUID(), tipo, payload,
    criado_local_em: new Date(AGORA.getTime() - 60000).toISOString() }, extra);
}
function enviar(amb, token, operacao) {
  return ok(chamar(amb, 'sync.enviar', { operacoes: [operacao] }, token)).resultados[0];
}
function okOp(amb, token, operacao) {
  const r = enviar(amb, token, operacao);
  assert.equal(r.resultado, 'OK', JSON.stringify(r));
  return r;
}
function cpf(base) {
  const d = String(base).padStart(9, '0').split('').map(Number);
  for (let t = 9; t < 11; t++) {
    let s = 0;
    for (let i = 0; i < t; i++) s += d[i] * (t + 1 - i);
    d.push(((s * 10) % 11) % 10);
  }
  return d.join('');
}

function cenario() {
  const amb = criarAmbiente({ silencioso: true, relogio: () => new Date(AGORA) });
  amb.rodar('instalar');
  const pin = amb.logs.find((l) => l.includes('PIN PROVISÓRIO')).match(/(\d{6})/)[1];
  const s = ok(chamar(amb, 'auth.login', { email: ADMIN, pin }));
  ok(chamar(amb, 'auth.trocarPin', { pin_atual: pin, pin_novo: '481593' }, s.token));
  const token = s.token;
  const dados = ok(chamar(amb, 'dados.carregar', {}, token));
  const obra = dados.entidades.OBRAS.find((o) => o.codigo === '747C');
  const obra2 = dados.entidades.OBRAS.find((o) => o.codigo === '652C');
  const loc = dados.entidades.LOCALIZACOES.find((l) => l.obra_id === obra.id);
  const cat = (nome) => dados.entidades.CATEGORIAS.find((c) => c.nome === nome);
  const c = { amb, token, obra, obra2, loc, cat, dados };

  c.usuario = (email, codigoPerfil, obraId) => {
    const perfil = dados.entidades.PERFIS.find((p) => p.codigo === codigoPerfil);
    const uid = crypto.randomUUID();
    okOp(amb, token, op('usuario.salvar', { id: uid, email, nome: 'Usuário ' + codigoPerfil, perfil_id: perfil.id }));
    okOp(amb, token, op('vinculo.salvar', { id: crypto.randomUUID(), usuario_ref: uid, obra_ref: obraId }, { obra_id: obraId }));
    const p = ok(chamar(amb, 'admin.pin.gerar', { usuario_id: uid }, token)).pin;
    const ss = ok(chamar(amb, 'auth.login', { email, pin: p }));
    ok(chamar(amb, 'auth.trocarPin', { pin_atual: p, pin_novo: '273849' }, ss.token));
    return { id: uid, token: ss.token };
  };
  let nFunc = 100;
  c.funcionario = (nome, funcao, extra = {}, obraId = obra.id, tk = token) => {
    const id = crypto.randomUUID();
    nFunc++;
    okOp(amb, tk, op('ferr.funcionario.salvar', Object.assign({ id, nome, funcao, cpf: cpf(123450000 + nFunc), matricula: 'M' + nFunc }, extra), { obra_id: obraId }));
    return id;
  };
  let nEq = 0;
  c.equipamento = (extra = {}, obraId = obra.id, locId = loc.id) => {
    const id = crypto.randomUUID();
    nEq++;
    okOp(amb, token, op('ferr.equipamento.salvar', Object.assign({ id, codigo: 'EQ' + nEq, descricao: 'Equipamento ' + nEq,
      categoria_id: cat('Ferramenta manual').id, localizacao_id: locId }, extra), { obra_id: obraId }));
    return id;
  };
  c.foto = (tipo, obraId = obra.id, tk = token) => {
    const id = crypto.randomUUID();
    ok(chamar(amb, 'arq.enviar', { id, obra_id: obraId, tipo, mime: 'image/png', base64: PNG, latitude: -8.05, longitude: -34.9,
      capturado_em: AGORA.toISOString() }, tk));
    return id;
  };
  c.liberacao = (funcId, encId, itens, extra = {}, tk = token) => op('ferr.liberar', Object.assign({
    id: crypto.randomUUID(), funcionario_id: funcId, encarregado_id: encId, latitude: -8.0476, longitude: -34.877, precisao_m: 12,
    foto_colaborador_id: c.foto('FOTO_COLABORADOR', obra.id, tk), lgpd_aceite: true, lgpd_assinatura_id: c.foto('ASSINATURA', obra.id, tk), itens
  }, extra), { obra_id: obra.id });
  c.item = (eqId, extra = {}, tk = token) => Object.assign({ equipamento_id: eqId, foto_equipamento_id: c.foto('FOTO_EQUIPAMENTO', obra.id, tk),
    foto_lacre_id: c.foto('FOTO_LACRE', obra.id, tk) }, extra);
  c.tabela = (nome) => {
    const abas = amb.abas(['FUNCIONARIOS'].includes(nome) ? 'CORE' : 'FERRAMENTARIA');
    const rows = abas[nome].rows;
    return rows.slice(1).map((r) => Object.fromEntries(rows[0].map((k, i) => [k, r[i]])));
  };
  return c;
}

test('instalação cria a planilha da Ferramentaria, categorias, Almoxarifado por obra e libera o módulo', () => {
  const c = cenario();
  assert.ok(c.amb.abas('FERRAMENTARIA').MOVIMENTACOES);
  assert.ok(c.amb.abas().FUNCIONARIOS);
  assert.equal(c.dados.entidades.LOCALIZACOES.length, 7);
  assert.ok(c.dados.entidades.LOCALIZACOES.every((l) => l.nome === 'Almoxarifado' && l.padrao));
  assert.equal(c.dados.entidades.CATEGORIAS.length, 5);
  const mod = c.dados.entidades.MODULOS.find((m) => m.codigo === 'FERRAMENTARIA');
  assert.equal(mod.disponivel, true);
  const almox = c.dados.entidades.PERFIS.find((p) => p.codigo === 'ALMOXARIFE');
  assert.ok(almox.permissoes.includes('ferr.operar'));
  // reinstalar não duplica nada
  c.amb.rodar('instalar');
  assert.equal(c.amb.abas('FERRAMENTARIA').LOCALIZACOES.rows.length - 1, 7);
  assert.equal(c.amb.abas('FERRAMENTARIA').CATEGORIAS.rows.length - 1, 5);
});

test('permissão retirada pelo Administrador não volta ao reinstalar', () => {
  const c = cenario();
  const almox = c.dados.entidades.PERFIS.find((p) => p.codigo === 'ALMOXARIFE');
  c.amb.contexto.Repo.reiniciar();
  c.amb.contexto.Repo.atualizar('PERFIS', almox.id, { permissoes: almox.permissoes.filter((x) => x !== 'ferr.cadastrar') });
  c.amb.rodar('instalar');
  c.amb.contexto.Repo.reiniciar();
  assert.ok(!c.amb.contexto.Repo.porId('PERFIS', almox.id).permissoes.includes('ferr.cadastrar'));
});

test('cadastro de funcionário valida CPF, matrícula e empresa terceirizada', () => {
  const c = cenario();
  const r1 = enviar(c.amb, c.token, op('ferr.funcionario.salvar', { id: crypto.randomUUID(), nome: 'A', funcao: 'Pedreiro', cpf: '111.111.111-11', matricula: '1' }, { obra_id: c.obra.id }));
  assert.equal(r1.resultado, 'ERRO'); assert.match(r1.erro.mensagem, /CPF inválido/);
  const r2 = enviar(c.amb, c.token, op('ferr.funcionario.salvar', { id: crypto.randomUUID(), nome: 'B', funcao: 'Pedreiro', cpf: cpf(222333444) }, { obra_id: c.obra.id }));
  assert.match(r2.erro.mensagem, /Matrícula obrigatória/);
  const r3 = enviar(c.amb, c.token, op('ferr.funcionario.salvar', { id: crypto.randomUUID(), nome: 'C', funcao: 'Servente', cpf: cpf(222333445), terceirizado: true }, { obra_id: c.obra.id }));
  assert.match(r3.erro.mensagem, /empresa terceirizada/);
  c.funcionario('D', 'Servente', { terceirizado: true, empresa: 'Empreiteira X', matricula: '', cpf: cpf(222333446) });
  const r4 = enviar(c.amb, c.token, op('ferr.funcionario.salvar', { id: crypto.randomUUID(), nome: 'E', funcao: 'Servente', cpf: cpf(222333446), matricula: 'Z9' }, { obra_id: c.obra.id }));
  assert.match(r4.erro.mensagem, /mesmo cpf/);
});

test('liberação completa: lacre conferido, lacre novo na primeira liberação, prazo 17h, fotos, GPS e histórico', () => {
  const c = cenario();
  const func = c.funcionario('José da Silva', 'Pedreiro');
  const enc = c.funcionario('Carlos Souza', 'Encarregado de obra');
  const eq1 = c.equipamento({ lacre_numero: 'L-0001', categoria_id: c.cat('Ferramenta elétrica').id });
  const eq2 = c.equipamento(); // própria sem lacre
  const lib = c.liberacao(func, enc, [
    c.item(eq1, { lacre_numero: 'l-0001', extensoes_qtd: 2 }),
    c.item(eq2, { lacre_numero: 'L-0099' })
  ], {}, c.token);
  lib.criado_local_em = '2026-11-27T19:30:00.000Z'; // 16:30 em Recife
  const r = okOp(c.amb, c.token, lib);
  assert.equal(r.entidades.EMPRESTIMOS.length, 2);
  assert.ok(r.entidades.EMPRESTIMOS.every((e) => e.prazo === '2026-11-27T20:00:00.000Z'));
  assert.ok(r.entidades.EQUIPAMENTOS.every((e) => e.situacao === 'EM_USO'));
  assert.equal(r.entidades.EQUIPAMENTOS.find((e) => e.id === eq2).lacre_numero, 'L-0099');
  assert.equal(r.entidades.LACRES[0].situacao, 'EM_USO');
  assert.equal(r.entidades.FUNCIONARIOS[0].lgpd_versao, '1');
  assert.match(r.registro.endereco, /Endereço simulado/);
  const movs = c.tabela('MOVIMENTACOES').filter((m) => m.tipo === 'LIBERACAO');
  assert.equal(movs.length, 2);
  assert.equal(movs[0].encarregado_id, enc);
  // a mesma operação reenviada não duplica
  const dup = enviar(c.amb, c.token, lib);
  assert.equal(dup.resultado, 'DUPLICADO');
  assert.equal(c.tabela('EMPRESTIMOS').length, 2);
});

test('liberação depois das 17h vence às 17h do dia seguinte; categoria sem prazo não vence', () => {
  const c = cenario();
  const func = c.funcionario('Ana', 'Eletricista');
  const enc = c.funcionario('Mestre João', 'Mestre de obras');
  const eq1 = c.equipamento({ lacre_numero: 'A1' });
  const eq2 = c.equipamento({ lacre_numero: 'A2', categoria_id: c.cat('Uso prolongado').id });
  const lib = c.liberacao(func, enc, [c.item(eq1, { lacre_numero: 'A1' }), c.item(eq2, { lacre_numero: 'A2' })]);
  lib.criado_local_em = '2026-11-27T20:30:00.000Z'; // 17:30 em Recife
  const r = okOp(c.amb, c.token, lib);
  assert.equal(r.entidades.EMPRESTIMOS.find((e) => e.equipamento_id === eq1).prazo, '2026-11-28T20:00:00.000Z');
  assert.equal(r.entidades.EMPRESTIMOS.find((e) => e.equipamento_id === eq2).prazo, '');
});

test('se um item da liberação tem erro, nada é gravado', () => {
  const c = cenario();
  const func = c.funcionario('Pedro', 'Servente');
  const enc = c.funcionario('Enc', 'Encarregado');
  const eq1 = c.equipamento({ lacre_numero: 'B1' });
  const eq2 = c.equipamento({ lacre_numero: 'B2' });
  const antes = c.tabela('MOVIMENTACOES').length;
  const r = enviar(c.amb, c.token, c.liberacao(func, enc, [c.item(eq1, { lacre_numero: 'B1' }), c.item(eq2, { lacre_numero: 'B3' })]));
  assert.equal(r.resultado, 'ERRO');
  assert.match(r.erro.mensagem, /não confere/);
  assert.equal(c.tabela('EMPRESTIMOS').length, 0);
  assert.equal(c.tabela('LIBERACOES').length, 0);
  assert.equal(c.tabela('MOVIMENTACOES').length, antes);
  assert.equal(c.tabela('EQUIPAMENTOS').find((e) => e.id === eq1).situacao, 'DISPONIVEL');
});

test('regras de liberação: encarregado, GPS, LGPD, funcionário inativo, equipamento em uso e foto pendente', () => {
  const c = cenario();
  const func = c.funcionario('Maria', 'Servente');
  const enc = c.funcionario('Enc', 'Encarregado');
  const naoEnc = c.funcionario('Outro', 'Pedreiro');
  const eq = c.equipamento({ lacre_numero: 'C1' });
  let r = enviar(c.amb, c.token, c.liberacao(func, naoEnc, [c.item(eq, { lacre_numero: 'C1' })]));
  assert.match(r.erro.mensagem, /Encarregado ou Mestre/);
  r = enviar(c.amb, c.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'C1' })], { latitude: '', longitude: '' }));
  assert.match(r.erro.mensagem, /GPS obrigatória/);
  r = enviar(c.amb, c.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'C1' })], { lgpd_aceite: false }));
  assert.match(r.erro.mensagem, /LGPD/);
  r = enviar(c.amb, c.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'C1', foto_equipamento_id: crypto.randomUUID() })]));
  assert.equal(r.resultado, 'TEMPORARIO');
  assert.match(r.erro.mensagem, /ainda não foi enviada/);
  okOp(c.amb, c.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'C1' })]));
  // segunda liberação: LGPD já aceito, não precisa de nova assinatura
  const eqB = c.equipamento({ lacre_numero: 'C2' });
  okOp(c.amb, c.token, c.liberacao(func, enc, [c.item(eqB, { lacre_numero: 'C2' })], { lgpd_aceite: false, lgpd_assinatura_id: '' }));
  // equipamento já em uso → conflito
  const outro = c.funcionario('Outro2', 'Servente');
  r = enviar(c.amb, c.token, c.liberacao(outro, enc, [c.item(eq, { lacre_numero: 'C1' })]));
  assert.equal(r.resultado, 'CONFLITO');
  assert.match(r.erro.mensagem, /já está liberado para Maria/);
  // funcionário com equipamento não pode ser desativado
  r = enviar(c.amb, c.token, op('ferr.funcionario.salvar', { id: func, nome: 'Maria', funcao: 'Servente', cpf: c.tabela('FUNCIONARIOS').find((f) => f.id === func).cpf,
    matricula: c.tabela('FUNCIONARIOS').find((f) => f.id === func).matricula, ativo: false }, { obra_id: c.obra.id, versao_base: 2 }));
  assert.match(r.erro.mensagem, /Registre a devolução/);
});

test('devolução: boa volta a disponível; defeito vai para manutenção; extensão e item de maleta viram pendência', () => {
  const c = cenario();
  const func = c.funcionario('Luiz', 'Eletricista');
  const enc = c.funcionario('Enc', 'Encarregada');
  const eqA = c.equipamento({ lacre_numero: 'D1', categoria_id: c.cat('Ferramenta elétrica').id });
  const eqB = c.equipamento({ lacre_numero: 'D2', categoria_id: c.cat('Maleta / kit').id, itens_maleta: ['Chave 10', 'Chave 12', 'Alicate'] });
  const r = okOp(c.amb, c.token, c.liberacao(func, enc, [c.item(eqA, { lacre_numero: 'D1', extensoes_qtd: 2 }), c.item(eqB, { lacre_numero: 'D2' })]));
  const empA = r.entidades.EMPRESTIMOS.find((e) => e.equipamento_id === eqA);
  const empB = r.entidades.EMPRESTIMOS.find((e) => e.equipamento_id === eqB);
  assert.deepEqual(empB.itens_maleta, ['Chave 10', 'Chave 12', 'Alicate']);
  const dev = op('ferr.devolver', { id: crypto.randomUUID(), funcionario_id: func, itens: [
    { emprestimo_id: empA.id, conservacao: 'BOA', extensoes_devolvidas: 1, foto_lacre_id: c.foto('FOTO_LACRE'), lacre_numero: 'D1' },
    { emprestimo_id: empB.id, conservacao: 'DEFEITO', defeito: 'Alicate quebrado', itens_faltando: ['Chave 12'], foto_lacre_id: c.foto('FOTO_LACRE') }
  ] }, { obra_id: c.obra.id });
  const d = okOp(c.amb, c.token, dev);
  assert.equal(d.entidades.EQUIPAMENTOS.find((e) => e.id === eqA).situacao, 'DISPONIVEL');
  assert.equal(d.entidades.EQUIPAMENTOS.find((e) => e.id === eqB).situacao, 'MANUTENCAO');
  assert.equal(d.entidades.MANUTENCOES[0].origem, 'DEVOLUCAO_DEFEITO');
  assert.equal(d.entidades.PENDENCIAS.length, 2);
  assert.deepEqual(d.entidades.PENDENCIAS.map((p) => p.tipo).sort(), ['EXTENSAO', 'ITEM_MALETA']);
  // devolver de novo → conflito
  const de2 = enviar(c.amb, c.token, op('ferr.devolver', { id: crypto.randomUUID(), funcionario_id: func, itens: [
    { emprestimo_id: empA.id, conservacao: 'BOA', foto_lacre_id: c.foto('FOTO_LACRE') }] }, { obra_id: c.obra.id }));
  assert.equal(de2.resultado, 'CONFLITO');
  // manutenção concluída como reparado volta a disponível
  const m = okOp(c.amb, c.token, op('ferr.manutencao.concluir', { id: d.entidades.MANUTENCOES[0].id, resultado: 'REPARADO', laudo: 'Trocado alicate' }, { obra_id: c.obra.id }));
  assert.equal(m.entidades.EQUIPAMENTOS[0].situacao, 'DISPONIVEL');
  // pendência resolvida
  const pen = d.entidades.PENDENCIAS[0];
  okOp(c.amb, c.token, op('ferr.pendencia.resolver', { id: pen.id, resolucao: 'Devolveu no dia seguinte' }, { obra_id: c.obra.id }));
});

test('lacre rompido na devolução: lacre fica ROMPIDO, máquina vai para manutenção e só o Administrador põe lacre novo', () => {
  const c = cenario();
  const almox = c.usuario('almox@direcional.com.br', 'ALMOXARIFE', c.obra.id);
  const func = c.funcionario('Rui', 'Servente');
  const enc = c.funcionario('Enc', 'Encarregado');
  const eq = c.equipamento({ lacre_numero: 'E1' });
  const r = okOp(c.amb, almox.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'E1' }, almox.token)], {}, almox.token));
  okOp(c.amb, almox.token, op('ferr.devolver', { id: crypto.randomUUID(), funcionario_id: func, itens: [
    { emprestimo_id: r.entidades.EMPRESTIMOS[0].id, conservacao: 'BOA', lacre_rompido: true, foto_lacre_id: c.foto('FOTO_LACRE', c.obra.id, almox.token) }] }, { obra_id: c.obra.id }));
  assert.equal(c.tabela('LACRES').find((l) => l.numero === 'E1').situacao, 'ROMPIDO');
  const man = c.tabela('MANUTENCOES')[0];
  okOp(c.amb, almox.token, op('ferr.manutencao.concluir', { id: man.id, resultado: 'REPARADO' }, { obra_id: c.obra.id }));
  // almoxarife não consegue liberar sem lacre nem trocar lacre
  const sem = enviar(c.amb, almox.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'E2' }, almox.token)], {}, almox.token));
  assert.match(sem.erro.mensagem, /Somente o Administrador/);
  const troca = enviar(c.amb, almox.token, op('ferr.lacre.trocar', { equipamento_id: eq, lacre_novo: 'E2', motivo: 'Rompido' }, { obra_id: c.obra.id }));
  assert.equal(troca.erro.codigo, 'SEM_PERMISSAO');
  okOp(c.amb, c.token, op('ferr.lacre.trocar', { equipamento_id: eq, lacre_novo: 'E2', motivo: 'Rompido' }, { obra_id: c.obra.id }));
  okOp(c.amb, almox.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'E2' }, almox.token)], {}, almox.token));
  // edição do equipamento não troca lacre
  const ed = enviar(c.amb, c.token, op('ferr.equipamento.salvar', { id: eq, codigo: 'EQ1', descricao: 'x', categoria_id: c.cat('Ferramenta manual').id,
    localizacao_id: c.loc.id, lacre_numero: 'E3' }, { obra_id: c.obra.id, versao_base: 99 }));
  assert.match(ed.erro.mensagem, /Trocar lacre/);
});

test('almoxarife: estorno e transferência entre obras viram solicitação; gestor aprova; destino recebe', () => {
  const c = cenario();
  const almox = c.usuario('almox2@direcional.com.br', 'ALMOXARIFE', c.obra.id);
  const gestor = c.usuario('gestor@direcional.com.br', 'GESTOR_OBRA', c.obra.id);
  const almoxDest = c.usuario('almox3@direcional.com.br', 'ALMOXARIFE', c.obra2.id);
  const func = c.funcionario('Tiago', 'Servente');
  const enc = c.funcionario('Enc', 'Encarregado');
  const eq = c.equipamento({ lacre_numero: 'F1' });
  const eq2 = c.equipamento({ lacre_numero: 'F2' });
  const r = okOp(c.amb, almox.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'F1' }, almox.token)], {}, almox.token));
  const est = okOp(c.amb, almox.token, op('ferr.estornar', { emprestimo_id: r.entidades.EMPRESTIMOS[0].id, motivo: 'Liberado por engano' }, { obra_id: c.obra.id }));
  assert.equal(est.entidade, 'SOLICITACOES');
  assert.match(est.aviso, /aprovação/);
  const tr = okOp(c.amb, almox.token, op('ferr.transferir', { equipamento_id: eq2, obra_destino_id: c.obra2.id, motivo: 'Necessidade na 652C' }, { obra_id: c.obra.id }));
  assert.equal(tr.entidade, 'SOLICITACOES');
  // almoxarife não aprova nem ajusta
  assert.equal(enviar(c.amb, almox.token, op('ferr.solicitacao.decidir', { id: est.registro.id, aprovar: true }, { obra_id: c.obra.id })).erro.codigo, 'SEM_PERMISSAO');
  assert.equal(enviar(c.amb, almox.token, op('ferr.ajuste', { equipamento_id: eq2, situacao_nova: 'BAIXADO', motivo: 'x' }, { obra_id: c.obra.id })).erro.codigo, 'SEM_PERMISSAO');
  // gestor aprova os dois
  const a1 = okOp(c.amb, gestor.token, op('ferr.solicitacao.decidir', { id: est.registro.id, aprovar: true }, { obra_id: c.obra.id }));
  assert.equal(a1.entidades.EQUIPAMENTOS[0].situacao, 'DISPONIVEL');
  assert.equal(a1.entidades.EMPRESTIMOS[0].estornado, true);
  const a2 = okOp(c.amb, gestor.token, op('ferr.solicitacao.decidir', { id: tr.registro.id, aprovar: true }, { obra_id: c.obra.id }));
  assert.equal(a2.entidades.EQUIPAMENTOS[0].situacao, 'EM_TRANSFERENCIA');
  // a obra de destino vê o equipamento a receber e recebe
  const carga = ok(chamar(c.amb, 'dados.carregar', {}, almoxDest.token));
  assert.ok(carga.entidades.EQUIPAMENTOS.find((e) => e.id === eq2));
  const rec = okOp(c.amb, almoxDest.token, op('ferr.receber', { equipamento_id: eq2 }, { obra_id: c.obra2.id }));
  assert.equal(rec.entidades.EQUIPAMENTOS[0].obra_id, c.obra2.id);
  assert.equal(rec.entidades.EQUIPAMENTOS[0].situacao, 'DISPONIVEL');
  // histórico acompanha o equipamento
  const dos = ok(chamar(c.amb, 'ferr.dossie', { tipo: 'EQUIPAMENTO', id: eq2 }, almoxDest.token));
  assert.deepEqual(dos.movimentacoes.map((m) => m.tipo).sort(), ['CADASTRO', 'TRANSFERENCIA_ENVIO', 'TRANSFERENCIA_RECEBIMENTO']);
  // almoxarife da origem deixa de ver o equipamento como seu, mas recebe a atualização
  const cargaOrigem = ok(chamar(c.amb, 'dados.carregar', { desde: { EQUIPAMENTOS: '2026-01-01T00:00:00.000Z' } }, almox.token));
  assert.equal(cargaOrigem.entidades.EQUIPAMENTOS.find((e) => e.id === eq2).obra_id, c.obra2.id);
});

test('prazo: almoxarife estende só até o fim do dia; gestor define qualquer prazo', () => {
  const c = cenario();
  const almox = c.usuario('almox4@direcional.com.br', 'ALMOXARIFE', c.obra.id);
  const func = c.funcionario('Bia', 'Servente');
  const enc = c.funcionario('Enc', 'Encarregado');
  const eq = c.equipamento({ lacre_numero: 'G1' });
  const r = okOp(c.amb, almox.token, c.liberacao(func, enc, [c.item(eq, { lacre_numero: 'G1' }, almox.token)], {}, almox.token));
  const emp = r.entidades.EMPRESTIMOS[0].id;
  okOp(c.amb, almox.token, op('ferr.prazo.alterar', { emprestimo_id: emp, prazo: '2026-11-28T02:00:00.000Z', motivo: 'Hora extra' }, { obra_id: c.obra.id }));
  const nao = enviar(c.amb, almox.token, op('ferr.prazo.alterar', { emprestimo_id: emp, prazo: '2026-11-30T20:00:00.000Z', motivo: 'x' }, { obra_id: c.obra.id }));
  assert.equal(nao.erro.codigo, 'SEM_PERMISSAO');
  okOp(c.amb, c.token, op('ferr.prazo.alterar', { emprestimo_id: emp, prazo: '2026-11-30T20:00:00.000Z', motivo: 'Serviço longo' }, { obra_id: c.obra.id }));
});

test('importação: com erro nada é gravado; sem erro grava tudo, inclusive lacres', () => {
  const c = cenario();
  let r = ok(chamar(c.amb, 'ferr.importar', { obra_id: c.obra.id, tipo: 'FUNCIONARIOS', linhas: [
    { nome: 'Um', cpf: cpf(900000001), matricula: '9001', funcao: 'Pedreiro' },
    { nome: 'Dois', cpf: '123', matricula: '9002', funcao: 'Servente' }] }, c.token));
  assert.equal(r.importados, 0);
  assert.equal(r.erros[0].linha, 3);
  r = ok(chamar(c.amb, 'ferr.importar', { obra_id: c.obra.id, tipo: 'FUNCIONARIOS', linhas: [
    { nome: 'Um', cpf: cpf(900000001), matricula: '9001', funcao: 'Pedreiro' },
    { nome: 'Dois', cpf: cpf(900000002), funcao: 'Servente', terceirizado: 'Sim', empresa: 'Terc Ltda' }] }, c.token));
  assert.equal(r.importados, 2);
  r = ok(chamar(c.amb, 'ferr.importar', { obra_id: c.obra.id, tipo: 'EQUIPAMENTOS', linhas: [
    { codigo: 'FUR-01', descricao: 'Furadeira', categoria: 'Ferramenta elétrica', lacre: 'IMP-1' },
    { codigo: 'BET-01', descricao: 'Betoneira', categoria: 'Ferramenta manual', locado: 'sim', patrimonio: 'LOC123' },
    { codigo: 'FUR-01', descricao: 'Repetida', categoria: 'Ferramenta elétrica' }] }, c.token));
  assert.equal(r.importados, 0);
  assert.match(r.erros[0].mensagem, /Código já cadastrado/);
  r = ok(chamar(c.amb, 'ferr.importar', { obra_id: c.obra.id, tipo: 'EQUIPAMENTOS', linhas: [
    { codigo: 'FUR-01', descricao: 'Furadeira', categoria: 'Ferramenta elétrica', lacre: 'IMP-1' },
    { codigo: 'BET-01', descricao: 'Betoneira', categoria: 'Ferramenta manual', locado: 'sim', patrimonio: 'LOC123' }] }, c.token));
  assert.equal(r.importados, 2);
  assert.equal(c.tabela('LACRES').find((l) => l.numero === 'IMP-1').situacao, 'EM_USO');
  assert.equal(c.tabela('EQUIPAMENTOS').find((e) => e.codigo === 'FUR-01').eletrica, 'TRUE');
});

test('máquina locada é liberada pelo patrimônio, sem lacre', () => {
  const c = cenario();
  const func = c.funcionario('Ivo', 'Operador');
  const enc = c.funcionario('Enc', 'Encarregado');
  const eq = c.equipamento({ locado: true, patrimonio: 'PAT-77' });
  const r = okOp(c.amb, c.token, c.liberacao(func, enc, [c.item(eq, { patrimonio: 'pat-77', foto_lacre_id: '' })]));
  assert.equal(r.entidades.EMPRESTIMOS[0].patrimonio, 'PAT-77');
  assert.equal(r.entidades.EMPRESTIMOS[0].lacre_numero, '');
});

test('termos semanais: um PDF por colaborador num .zip, enviado ao almoxarife e ao gestor da obra', () => {
  const c = cenario();
  c.usuario('almox5@direcional.com.br', 'ALMOXARIFE', c.obra.id);
  c.usuario('gestor5@direcional.com.br', 'GESTOR_OBRA', c.obra.id);
  const f1 = c.funcionario('José Lima', 'Pedreiro');
  const f2 = c.funcionario('Ana Paula', 'Servente');
  const enc = c.funcionario('Enc', 'Encarregado');
  const eq1 = c.equipamento({ lacre_numero: 'H1' });
  const eq2 = c.equipamento({ lacre_numero: 'H2' });
  const l1 = c.liberacao(f1, enc, [c.item(eq1, { lacre_numero: 'H1' })]); l1.criado_local_em = '2026-11-25T12:00:00.000Z';
  const l2 = c.liberacao(f2, enc, [c.item(eq2, { lacre_numero: 'H2' })]); l2.criado_local_em = '2026-11-26T12:00:00.000Z';
  okOp(c.amb, c.token, l1); okOp(c.amb, c.token, l2);
  // sexta-feira seguinte, 7h
  c.amb.definirRelogio(() => new Date('2026-11-28T10:00:00.000Z')); // período: sexta 20/11 a quinta 26/11
  c.amb.rodar('ferrRotinaTermos');
  const termos = c.tabela('TERMOS');
  assert.equal(termos.length, 2);
  assert.ok(termos.every((t) => t.zip_arquivo_id && t.status === 'ENVIADO'));
  const emails = c.amb.emails();
  assert.equal(emails.length, 1);
  assert.match(emails[0].to, /almox5@direcional.com.br/);
  assert.match(emails[0].to, /gestor5@direcional.com.br/);
  assert.match(emails[0].anexos[0], /^Termos 747C 20-11-2026 a 26-11-2026\.zip$/);
  const zip = Object.values(c.amb.estado().arquivos).find((a) => a.nome.endsWith('.zip'));
  const conteudo = Buffer.from(zip.b64, 'base64').toString();
  assert.match(conteudo, /José Lima\.pdf/);
  assert.match(conteudo, /Ana Paula\.pdf/);
  // rodar de novo não reenvia
  c.amb.rodar('ferrRotinaTermos');
  assert.equal(c.amb.emails().length, 1);
});

test('alertas das 17h30 e relatórios', () => {
  const c = cenario();
  c.usuario('almox6@direcional.com.br', 'ALMOXARIFE', c.obra.id);
  const f = c.funcionario('Atrasado', 'Servente');
  const enc = c.funcionario('Enc', 'Encarregado');
  const eq = c.equipamento({ lacre_numero: 'J1' });
  const l = c.liberacao(f, enc, [c.item(eq, { lacre_numero: 'J1' })]); l.criado_local_em = '2026-11-27T12:00:00.000Z';
  okOp(c.amb, c.token, l);
  c.amb.rodar('ferrRotinaAlertas');
  assert.equal(c.amb.emails().length, 1);
  assert.match(c.amb.emails()[0].subject, /1 atraso/);
  const rel = ok(chamar(c.amb, 'ferr.relatorio', { tipo: 'ATRASADOS', obra_id: c.obra.id }, c.token));
  assert.equal(rel.linhas.length, 1);
  assert.equal(rel.linhas[0][1], 'Atrasado');
  const pdf = ok(chamar(c.amb, 'ferr.relatorio', { tipo: 'INVENTARIO', obra_id: c.obra.id, formato: 'pdf' }, c.token));
  assert.match(Buffer.from(pdf.pdf_base64, 'base64').toString(), /^%PDF/);
  const mov = ok(chamar(c.amb, 'ferr.relatorio', { tipo: 'MOVIMENTACOES', de: '2026-11-01', ate: '2026-11-30' }, c.token));
  assert.ok(mov.linhas.some((x) => x[2] === 'Liberação'));
  const ind = ok(chamar(c.amb, 'ferr.termo.individual', { funcionario_id: f }, c.token));
  assert.match(Buffer.from(ind.base64, 'base64').toString(), /Termo de responsabilidade/);
});

test('engenheiro consulta mas não opera; CPF aparece mascarado para quem não cadastra', () => {
  const c = cenario();
  const eng = c.usuario('eng@direcional.com.br', 'ENGENHEIRO', c.obra.id);
  const f = c.funcionario('Fulano', 'Servente');
  const carga = ok(chamar(c.amb, 'dados.carregar', {}, eng.token));
  assert.match(carga.entidades.FUNCIONARIOS.find((x) => x.id === f).cpf, /^\*\*\*\./);
  const r = enviar(c.amb, eng.token, op('ferr.manutencao.enviar', { id: crypto.randomUUID(), equipamento_id: c.equipamento(), motivo: 'x' }, { obra_id: c.obra.id }));
  assert.equal(r.erro.codigo, 'SEM_PERMISSAO');
  const foto = chamar(c.amb, 'arq.enviar', { id: crypto.randomUUID(), obra_id: c.obra.id, tipo: 'FOTO_LACRE', mime: 'image/png', base64: PNG }, eng.token);
  assert.equal(foto.ok, false);
  // e não enxerga outra obra
  const outra = chamar(c.amb, 'ferr.relatorio', { tipo: 'INVENTARIO', obra_id: c.obra2.id }, eng.token);
  assert.equal(outra.erro.codigo, 'OBRA_NAO_AUTORIZADA');
});

test('módulo desativado bloqueia as operações', () => {
  const c = cenario();
  const mod = c.dados.entidades.MODULOS.find((m) => m.codigo === 'FERRAMENTARIA');
  okOp(c.amb, c.token, op('modulo.salvar', { id: mod.id, ativo: false }, { versao_base: mod.versao }));
  const r = enviar(c.amb, c.token, op('ferr.funcionario.salvar', { id: crypto.randomUUID(), nome: 'x', funcao: 'y', cpf: cpf(5), matricula: '1' }, { obra_id: c.obra.id }));
  assert.match(r.erro.mensagem, /desativado/);
});
