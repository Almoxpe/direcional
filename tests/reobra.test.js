/**
 * Testes do back-end da Reobra (Fase 3), executados localmente com gas-mock.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { criarAmbiente } = require('../dev/gas-mock');

const ADMIN = 'regionalpe27@gmail.com';
const DISP = 'disp-teste';
const AGORA = new Date('2026-11-27T21:00:00.000Z'); // sexta-feira, 18:00 em Recife
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function chamar(amb, acao, dados, token) { return amb.api({ acao, dados, token, dispositivo_id: DISP }); }
function ok(r) { assert.equal(r.ok, true, JSON.stringify(r.erro)); return r.dados; }
function op(tipo, payload, extra = {}) {
  return Object.assign({ id: crypto.randomUUID(), idempotency_key: crypto.randomUUID(), tipo, payload,
    criado_local_em: new Date(AGORA.getTime() - 60000).toISOString() }, extra);
}
function enviar(amb, token, operacao) { return ok(chamar(amb, 'sync.enviar', { operacoes: [operacao] }, token)).resultados[0]; }
function okOp(amb, token, operacao) {
  const r = enviar(amb, token, operacao);
  assert.equal(r.resultado, 'OK', JSON.stringify(r));
  return r;
}

function cenario() {
  const amb = criarAmbiente({ silencioso: true, relogio: () => new Date(AGORA) });
  amb.rodar('instalar');
  const pin = amb.logs.find((l) => l.includes('PIN PROVISÓRIO')).match(/(\d{6})/)[1];
  const s = ok(chamar(amb, 'auth.login', { email: ADMIN, pin }));
  ok(chamar(amb, 'auth.trocarPin', { pin_atual: pin, pin_novo: '481593' }, s.token));
  const token = s.token;
  const dados = ok(chamar(amb, 'dados.carregar', {}, token));
  const obra = (cod) => dados.entidades.OBRAS.find((o) => o.codigo === cod);
  const c = { amb, token, dados, obra, A: obra('747C'), B: obra('652C'), C: obra('530C') };
  let n = 0;
  c.usuario = (codigoPerfil, obraId) => {
    const perfil = dados.entidades.PERFIS.find((p) => p.codigo === codigoPerfil);
    const uid = crypto.randomUUID();
    const email = `u${++n}.${codigoPerfil.toLowerCase()}@direcional.com.br`;
    okOp(amb, token, op('usuario.salvar', { id: uid, email, nome: codigoPerfil + ' ' + n, perfil_id: perfil.id }));
    if (obraId) okOp(amb, token, op('vinculo.salvar', { id: crypto.randomUUID(), usuario_ref: uid, obra_ref: obraId }, { obra_id: obraId }));
    const p = ok(chamar(amb, 'admin.pin.gerar', { usuario_id: uid }, token)).pin;
    const ss = ok(chamar(amb, 'auth.login', { email, pin: p }));
    ok(chamar(amb, 'auth.trocarPin', { pin_atual: p, pin_novo: '273849' }, ss.token));
    return { id: uid, token: ss.token, email };
  };
  c.sobra = (tk, obraId, extra = {}) => {
    const id = crypto.randomUUID();
    const r = okOp(amb, tk, op('reobra.sobra.salvar', Object.assign({ id, codigo_insumo: 'CIM-001', descricao: 'Cimento CP II 50 kg',
      unidade: 'SC', quantidade: 40, valor_medio: '38,50', localizacao: 'Depósito 2' }, extra), { obra_id: obraId }));
    return r.registro;
  };
  c.pedido = (tk, obraId, grupos, extra = {}) => op('reobra.solicitar', Object.assign({ grupo_id: crypto.randomUUID(), observacao: 'Uso na laje do bloco 3',
    solicitacoes: grupos.map((g) => ({ id: crypto.randomUUID(), obra_origem_id: g.origem, itens: g.itens.map((i) => ({ id: crypto.randomUUID(), sobra_id: i[0], quantidade: i[1] })) })) }, extra),
  { obra_id: obraId });
  c.repo = () => { amb.contexto.Repo.reiniciar(); return amb.contexto.Repo; };
  c.sobraAtual = (id) => c.repo().porId('SOBRAS', id);
  c.sol = (id) => c.repo().porId('SOLICITACOES_REOBRA', id);
  c.itens = (solId) => c.repo().filtrar('ITENS_REOBRA', (i) => i.solicitacao_id === solId);
  c.equipe = () => {
    c.almoxA = c.usuario('ALMOXARIFE', c.A.id);
    c.engA = c.usuario('ENGENHEIRO', c.A.id);
    c.almoxB = c.usuario('ALMOXARIFE', c.B.id);
    c.engB = c.usuario('ENGENHEIRO', c.B.id);
    c.gestorB = c.usuario('GESTOR_OBRA', c.B.id);
    return c;
  };
  return c;
}

function saldoOk(s) {
  const soma = s.qtd_disponivel + s.qtd_reservada + s.qtd_transferida + s.qtd_baixada;
  assert.ok(Math.abs(soma - s.qtd_cadastrada) < 1e-6, 'saldo inconsistente: ' + JSON.stringify(s));
  ['qtd_disponivel', 'qtd_reservada', 'qtd_transferida', 'qtd_baixada'].forEach((k) => assert.ok(s[k] >= 0, k + ' negativo'));
}

test('instalação cria a planilha da Reobra, libera o módulo e dá as permissões aos perfis', () => {
  const c = cenario();
  const abas = c.amb.abas('REOBRA');
  ['SOBRAS', 'INSUMOS', 'SOLICITACOES_REOBRA', 'ITENS_REOBRA', 'MOV_REOBRA', 'FERIADOS', 'ARQUIVOS_REOBRA'].forEach((t) => assert.ok(abas[t], t));
  const mod = c.dados.entidades.MODULOS.find((m) => m.codigo === 'REOBRA');
  assert.equal(mod.disponivel, true);
  assert.equal(mod.versao_modulo, '3.0.0');
  const perfil = (cod) => c.dados.entidades.PERFIS.find((p) => p.codigo === cod).permissoes;
  assert.ok(perfil('ENGENHEIRO').includes('reobra.aprovar'));
  assert.ok(!perfil('ENGENHEIRO').includes('reobra.transferir'));
  assert.ok(perfil('ALMOXARIFE').includes('reobra.transferir'));
  assert.ok(!perfil('ALMOXARIFE').includes('reobra.aprovar'));
  assert.ok(perfil('GESTOR_OBRA').includes('reobra.gerir'));
  assert.ok(!perfil('GESTOR_REGIONAL').includes('reobra.cadastrar'));
  const link = c.dados.entidades.PARAMETROS.find((p) => p.chave === 'REOBRA_LINK_BUILD');
  assert.match(link.valor, /autodesk/);
  c.amb.rodar('instalar'); // reinstalar não quebra nem duplica
  assert.equal(c.amb.abas('REOBRA').SOBRAS.rows.length, 1);
});

test('cadastro de sobra valida unidade, código e cria o insumo; a mesma unidade vale para o código', () => {
  const c = cenario();
  const s = c.sobra(c.token, c.B.id, { localizacao: '' });
  assert.equal(s.qtd_disponivel, 40);
  assert.equal(s.valor_medio, 38.5);
  assert.equal(s.situacao, 'DISPONIVEL');
  assert.equal(s.localizacao, '');
  assert.equal(c.repo().filtrar('INSUMOS', (i) => i.codigo === 'CIM-001').length, 1);
  const r1 = enviar(c.amb, c.token, op('reobra.sobra.salvar', { id: crypto.randomUUID(), codigo_insumo: 'CIM-001', descricao: 'Cimento', unidade: 'KG', quantidade: 5 }, { obra_id: c.A.id }));
  assert.equal(r1.resultado, 'ERRO');
  assert.match(r1.erro.mensagem, /unidade SC/);
  const r2 = enviar(c.amb, c.token, op('reobra.sobra.salvar', { id: crypto.randomUUID(), codigo_insumo: 'X1', descricao: 'Areia', unidade: 'BALDE', quantidade: 5 }, { obra_id: c.A.id }));
  assert.match(r2.erro.mensagem, /Unidade "BALDE"/);
  const r3 = enviar(c.amb, c.token, op('reobra.sobra.salvar', { id: crypto.randomUUID(), codigo_insumo: 'X1', descricao: 'Areia', unidade: 'm³', quantidade: '0' }, { obra_id: c.A.id }));
  assert.match(r3.erro.mensagem, /maior que zero/);
  const decimal = c.sobra(c.token, c.A.id, { codigo_insumo: 'AREIA-M', descricao: 'Areia média', unidade: 'm³', quantidade: '2,5', valor_medio: '' });
  assert.equal(decimal.qtd_disponivel, 2.5);
  assert.equal(decimal.unidade, 'M³');
  assert.ok(!decimal.valor_medio); // sem valor médio (vazio ou 0 = sem valor)
  // foto ainda não enviada: erro temporário, a operação volta para a fila
  const r4 = enviar(c.amb, c.token, op('reobra.sobra.salvar', { id: crypto.randomUUID(), codigo_insumo: 'X2', descricao: 'Brita', unidade: 'M³', quantidade: 3,
    foto_ids: [crypto.randomUUID()] }, { obra_id: c.A.id }));
  assert.equal(r4.resultado, 'TEMPORARIO');
  const foto = crypto.randomUUID();
  ok(chamar(c.amb, 'reobra.arq.enviar', { id: foto, obra_id: c.A.id, mime: 'image/png', base64: PNG, capturado_em: AGORA.toISOString() }, c.token));
  const comFoto = c.sobra(c.token, c.A.id, { codigo_insumo: 'X2', descricao: 'Brita 1', unidade: 'M³', quantidade: 3, foto_ids: [foto] });
  assert.deepEqual(comFoto.foto_ids, [foto]);
  assert.equal(ok(chamar(c.amb, 'reobra.arq.obter', { id: foto }, c.token)).base64.length > 10, true);
});

test('fluxo completo: pedido, reserva, aprovação do engenheiro, ID da BUILD, recebimento com divergência e economia', () => {
  const c = cenario().equipe();
  const s = c.sobra(c.almoxB.token, c.B.id);
  const pedido = c.pedido(c.almoxA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 10]] }]);
  const solId = pedido.payload.solicitacoes[0].id;
  const r = okOp(c.amb, c.almoxA.token, pedido);
  assert.match(r.aviso, /Aguardando a aprovação/);
  let sol = c.sol(solId);
  assert.equal(sol.status, 'AGUARDANDO_APROVACAO');
  assert.equal(sol.numero, 'RO-2026-0001');
  assert.equal(sol.valor_total, 385);
  let sb = c.sobraAtual(s.id);
  assert.equal(sb.qtd_disponivel, 30);
  assert.equal(sb.qtd_reservada, 10);
  saldoOk(sb);
  // e-mail ao engenheiro da obra que pediu
  const e1 = c.amb.emails().find((e) => /aguardando sua aprovação/.test(e.subject));
  assert.ok(e1 && e1.to.includes(c.engA.email) && !e1.to.includes(c.almoxA.email));

  // almoxarife não aprova; engenheiro da obra de origem também não
  assert.equal(enviar(c.amb, c.almoxA.token, op('reobra.decidir', { id: solId, aprovar: true }, { obra_id: c.A.id })).erro.codigo, 'SEM_PERMISSAO');
  assert.equal(enviar(c.amb, c.engB.token, op('reobra.decidir', { id: solId, aprovar: true }, { obra_id: c.A.id })).erro.codigo, 'OBRA_NAO_AUTORIZADA');
  okOp(c.amb, c.engA.token, op('reobra.decidir', { id: solId, aprovar: true }, { obra_id: c.A.id }));
  sol = c.sol(solId);
  assert.equal(sol.status, 'APROVADA');
  // aprovada sexta 17:59 → 72 h úteis → quarta 02/12 17:59 (Recife) = 20:59Z
  assert.equal(sol.prazo_build, '2026-12-02T20:59:00.000Z');
  const e2 = c.amb.emails().find((e) => /transferir na BUILD/.test(e.subject));
  assert.ok(e2 && e2.to.includes(c.almoxB.email) && !e2.to.includes(c.engB.email));
  // aprovar de novo: conflito
  assert.equal(enviar(c.amb, c.engA.token, op('reobra.decidir', { id: solId, aprovar: true }, { obra_id: c.A.id })).resultado, 'CONFLITO');

  // BUILD: só a obra de origem, com permissão de transferir
  assert.equal(enviar(c.amb, c.almoxA.token, op('reobra.build.informar', { id: solId, build_id: '123' }, { obra_id: c.A.id })).erro.codigo, 'VALIDACAO');
  assert.equal(enviar(c.amb, c.engB.token, op('reobra.build.informar', { id: solId, build_id: '123' }, { obra_id: c.B.id })).erro.codigo, 'SEM_PERMISSAO');
  okOp(c.amb, c.almoxB.token, op('reobra.build.informar', { id: solId, build_id: ' frm-4471 ' }, { obra_id: c.B.id }));
  sol = c.sol(solId);
  assert.equal(sol.status, 'TRANSFERIDA');
  assert.equal(sol.build_id, 'FRM-4471');
  sb = c.sobraAtual(s.id);
  assert.equal(sb.qtd_reservada, 0);
  assert.equal(sb.qtd_transferida, 10);
  assert.equal(sb.qtd_disponivel, 30);
  saldoOk(sb);
  assert.ok(c.amb.emails().some((e) => /transferida na BUILD/.test(e.subject) && e.to.includes(c.almoxA.email)));
  // cancelar depois da BUILD não é permitido
  assert.equal(enviar(c.amb, c.engA.token, op('reobra.cancelar', { id: solId, motivo: 'x' }, { obra_id: c.A.id })).resultado, 'CONFLITO');

  // recebimento com quantidade menor exige observação
  const it = c.itens(solId)[0];
  const semObs = enviar(c.amb, c.almoxA.token, op('reobra.receber', { id: solId, itens: [{ id: it.id, qtd_recebida: 8 }] }, { obra_id: c.A.id }));
  assert.match(semObs.erro.mensagem, /descreva/);
  const maior = enviar(c.amb, c.almoxA.token, op('reobra.receber', { id: solId, itens: [{ id: it.id, qtd_recebida: 11 }], observacao: 'x' }, { obra_id: c.A.id }));
  assert.match(maior.erro.mensagem, /maior que o transferido/);
  okOp(c.amb, c.almoxA.token, op('reobra.receber', { id: solId, itens: [{ id: it.id, qtd_recebida: 8 }], observacao: '2 sacos rasgados no transporte' }, { obra_id: c.A.id }));
  sol = c.sol(solId);
  assert.equal(sol.status, 'RECEBIDA');
  assert.equal(sol.divergencia, true);
  assert.equal(sol.valor_recebido, 308);
  assert.equal(c.itens(solId)[0].divergencia, 'Faltou 2 SC');
  assert.ok(c.amb.emails().some((e) => /divergência/.test(e.subject) && e.to.includes(c.gestorB.email)));

  // histórico completo e indicadores
  const tipos = c.repo().filtrar('MOV_REOBRA', (m) => m.solicitacao_id === solId).map((m) => m.tipo);
  ['SOLICITACAO', 'RESERVA', 'APROVACAO', 'TRANSFERENCIA', 'RECEBIMENTO'].forEach((t) => assert.ok(tipos.includes(t), t));
  const ind = ok(chamar(c.amb, 'reobra.indicadores', {}, c.almoxA.token));
  assert.equal(ind.economia_recebida, 308);
  assert.equal(ind.solicitacoes_recebidas, 1);
  const indB = ok(chamar(c.amb, 'reobra.indicadores', {}, c.almoxB.token));
  assert.equal(indB.economia_cedida, 308);
  const dos = ok(chamar(c.amb, 'reobra.dossie', { tipo: 'SOLICITACAO', id: solId }, c.almoxB.token));
  assert.equal(dos.itens.length, 1);
  assert.ok(dos.movimentacoes.length >= 5);
});

test('duas obras não conseguem o mesmo saldo: o segundo pedido volta como conflito e nada é gravado', () => {
  const c = cenario().equipe();
  const almoxC = c.usuario('ALMOXARIFE', c.C.id);
  const s = c.sobra(c.almoxB.token, c.B.id, { quantidade: 10 });
  okOp(c.amb, c.almoxA.token, c.pedido(c.almoxA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 7]] }]));
  const r = enviar(c.amb, almoxC.token, c.pedido(almoxC.token, c.C.id, [{ origem: c.B.id, itens: [[s.id, 5]] }]));
  assert.equal(r.resultado, 'CONFLITO');
  assert.equal(r.entidade, 'SOBRAS');
  assert.equal(r.registro.qtd_disponivel, 3);
  assert.match(r.erro.mensagem, /disponível agora 3 SC/);
  assert.equal(c.repo().filtrar('SOLICITACOES_REOBRA', (x) => x.obra_id === c.C.id).length, 0);
  // reenvio da mesma operação (mesma chave) devolve o mesmo resultado, sem gravar
  const sb = c.sobraAtual(s.id);
  assert.equal(sb.qtd_disponivel, 3);
  saldoOk(sb);
  // pedir exatamente o que resta funciona e esgota a sobra
  okOp(c.amb, almoxC.token, c.pedido(almoxC.token, c.C.id, [{ origem: c.B.id, itens: [[s.id, 3]] }]));
  assert.equal(c.sobraAtual(s.id).situacao, 'RESERVADA');
});

test('um pedido com sobras de duas obras vira duas solicitações; erro em um item não grava nada', () => {
  const c = cenario().equipe();
  const almoxC = c.usuario('ALMOXARIFE', c.C.id);
  const sB = c.sobra(c.almoxB.token, c.B.id);
  const sC = c.sobra(almoxC.token, c.C.id, { codigo_insumo: 'ACO-10', descricao: 'Vergalhão 10 mm', unidade: 'BR', quantidade: 30, valor_medio: 52 });
  const sA = c.sobra(c.almoxA.token, c.A.id, { codigo_insumo: 'TIJ-9', descricao: 'Tijolo 9 furos', unidade: 'UN', quantidade: 500, valor_medio: 1.2 });
  // a obra não pode pedir a própria sobra
  const proprio = enviar(c.amb, c.almoxA.token, c.pedido(c.almoxA.token, c.A.id, [{ origem: c.A.id, itens: [[sA.id, 10]] }]));
  assert.match(proprio.erro.mensagem, /próprias sobras/);
  // item com sobra de outra obra que não a informada: nada é gravado
  const errado = enviar(c.amb, c.almoxA.token, c.pedido(c.almoxA.token, c.A.id, [{ origem: c.B.id, itens: [[sB.id, 5]] }, { origem: c.C.id, itens: [[sB.id, 1]] }]));
  assert.equal(errado.resultado, 'ERRO');
  assert.equal(c.sobraAtual(sB.id).qtd_disponivel, 40);
  const pedido = c.pedido(c.almoxA.token, c.A.id, [{ origem: c.B.id, itens: [[sB.id, 5]] }, { origem: c.C.id, itens: [[sC.id, 12]] }]);
  const r = okOp(c.amb, c.almoxA.token, pedido);
  assert.equal(r.entidades.SOLICITACOES_REOBRA.length, 2);
  const nums = r.entidades.SOLICITACOES_REOBRA.map((x) => x.numero).sort();
  assert.deepEqual(nums, ['RO-2026-0001', 'RO-2026-0002']);
  const grupo = r.entidades.SOLICITACOES_REOBRA.map((x) => x.grupo_id);
  assert.equal(grupo[0], grupo[1]);
  assert.equal(c.sobraAtual(sC.id).qtd_reservada, 12);
});

test('engenheiro que pede já aprova; reprovação e cancelamento devolvem a reserva', () => {
  const c = cenario().equipe();
  const s = c.sobra(c.almoxB.token, c.B.id, { quantidade: 20 });
  const pAuto = c.pedido(c.engA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 4]] }]);
  const rAuto = okOp(c.amb, c.engA.token, pAuto);
  assert.match(rAuto.aviso, /aprovado/);
  const solAuto = c.sol(pAuto.payload.solicitacoes[0].id);
  assert.equal(solAuto.status, 'APROVADA');
  assert.equal(solAuto.auto_aprovada, true);
  assert.ok(solAuto.prazo_build);

  // reprovação exige motivo e libera a reserva
  const p2 = c.pedido(c.almoxA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 6]] }]);
  okOp(c.amb, c.almoxA.token, p2);
  const id2 = p2.payload.solicitacoes[0].id;
  assert.equal(c.sobraAtual(s.id).qtd_disponivel, 10);
  assert.match(enviar(c.amb, c.engA.token, op('reobra.decidir', { id: id2, aprovar: false }, { obra_id: c.A.id })).erro.mensagem, /motivo/);
  okOp(c.amb, c.engA.token, op('reobra.decidir', { id: id2, aprovar: false, motivo: 'Material já comprado' }, { obra_id: c.A.id }));
  assert.equal(c.sol(id2).status, 'REPROVADA');
  assert.equal(c.sobraAtual(s.id).qtd_disponivel, 16);
  assert.ok(c.amb.emails().some((e) => /reprovada/.test(e.subject) && e.to.includes(c.almoxA.email)));

  // almoxarife da origem não cancela; quem pediu cancela a aprovada
  assert.equal(enviar(c.amb, c.almoxB.token, op('reobra.cancelar', { id: solAuto.id, motivo: 'x' }, { obra_id: c.B.id })).erro.codigo, 'SEM_PERMISSAO');
  okOp(c.amb, c.engA.token, op('reobra.cancelar', { id: solAuto.id, motivo: 'Obra parada' }, { obra_id: c.A.id }));
  assert.equal(c.sol(solAuto.id).status, 'CANCELADA');
  const sb = c.sobraAtual(s.id);
  assert.equal(sb.qtd_disponivel, 20);
  assert.equal(sb.qtd_reservada, 0);
  saldoOk(sb);
  assert.ok(c.amb.emails().some((e) => /cancelada/.test(e.subject) && e.to.includes(c.almoxB.email)));
});

test('prazo de 72 horas úteis pula fim de semana, feriados nacionais e feriados cadastrados', () => {
  const c = cenario();
  const ctx = c.amb.contexto;
  ctx.Repo.reiniciar();
  const prazo = (iso, obra = '') => ctx.calcularPrazoBuild_(new Date(iso), 72, obra);
  // sexta 10h (Recife) → quarta 10h
  assert.equal(prazo('2026-11-06T13:00:00Z'), '2026-11-11T13:00:00.000Z');
  // quinta 19/11 10h; sexta 20/11 é feriado (Consciência Negra) → quarta 25/11 10h
  assert.equal(prazo('2026-11-19T13:00:00Z'), '2026-11-25T13:00:00.000Z');
  // aprovada no sábado → conta a partir de segunda 0h → quinta 0h
  assert.equal(prazo('2026-11-28T15:00:00Z'), '2026-12-03T03:00:00.000Z');
  // Carnaval 2027 (8 e 9/2) é calculado a partir da Páscoa
  assert.equal(prazo('2027-02-05T13:00:00Z'), '2027-02-12T13:00:00.000Z');
  // feriado cadastrado só para a obra 652C
  okOp(c.amb, c.token, op('reobra.feriado.salvar', { id: crypto.randomUUID(), data: '2026-11-10', descricao: 'Feriado municipal', obra_id: c.B.id }));
  ctx.Repo.reiniciar();
  assert.equal(prazo('2026-11-06T13:00:00Z', c.B.id), '2026-11-12T13:00:00.000Z');
  assert.equal(prazo('2026-11-06T13:00:00Z', c.A.id), '2026-11-11T13:00:00.000Z');
});

test('ID da BUILD não pode se repetir; ajuste e retirada ficam no histórico e respeitam as reservas', () => {
  const c = cenario().equipe();
  const s = c.sobra(c.almoxB.token, c.B.id, { quantidade: 30 });
  const p1 = c.pedido(c.engA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 5]] }]);
  const p2 = c.pedido(c.engA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 5]] }]);
  okOp(c.amb, c.engA.token, p1);
  okOp(c.amb, c.engA.token, p2);
  const [id1, id2] = [p1.payload.solicitacoes[0].id, p2.payload.solicitacoes[0].id];
  okOp(c.amb, c.almoxB.token, op('reobra.build.informar', { id: id1, build_id: 'B-100' }, { obra_id: c.B.id }));
  const rep = enviar(c.amb, c.almoxB.token, op('reobra.build.informar', { id: id2, build_id: 'b-100' }, { obra_id: c.B.id }));
  assert.match(rep.erro.mensagem, /já foi usado na solicitação RO-2026-0001/);

  // ajuste com versão desatualizada: conflito (o saldo mudou)
  let sb = c.sobraAtual(s.id);
  const conflito = enviar(c.amb, c.almoxB.token, op('reobra.sobra.ajustar', { id: s.id, nova_disponivel: 25, motivo: 'contagem' }, { obra_id: c.B.id, versao_base: 1 }));
  assert.equal(conflito.resultado, 'CONFLITO');
  okOp(c.amb, c.almoxB.token, op('reobra.sobra.ajustar', { id: s.id, nova_disponivel: 18, motivo: 'Contagem física' }, { obra_id: c.B.id, versao_base: sb.versao }));
  sb = c.sobraAtual(s.id);
  assert.equal(sb.qtd_disponivel, 18);
  assert.equal(sb.qtd_cadastrada, 28);
  saldoOk(sb);

  // retirada com reserva em andamento: o que voltar da reserva não reaparece no catálogo
  okOp(c.amb, c.almoxB.token, op('reobra.sobra.retirar', { id: s.id, motivo: 'Usado na própria obra' }, { obra_id: c.B.id }));
  sb = c.sobraAtual(s.id);
  assert.equal(sb.situacao, 'RETIRADA');
  assert.equal(sb.qtd_disponivel, 0);
  assert.equal(sb.qtd_reservada, 5);
  okOp(c.amb, c.engA.token, op('reobra.cancelar', { id: id2, motivo: 'Não precisa mais' }, { obra_id: c.A.id }));
  sb = c.sobraAtual(s.id);
  assert.equal(sb.qtd_disponivel, 0);
  assert.equal(sb.qtd_baixada, 23);
  saldoOk(sb);
  const tipos = c.repo().filtrar('MOV_REOBRA', (m) => m.sobra_id === s.id).map((m) => m.tipo);
  ['CADASTRO', 'RESERVA', 'TRANSFERENCIA', 'AJUSTE', 'RETIRADA', 'LIBERACAO_RESERVA'].forEach((t) => assert.ok(tipos.includes(t), t));
  // pedido a sobra retirada: conflito
  const r = enviar(c.amb, c.almoxA.token, c.pedido(c.almoxA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 1]] }]));
  assert.equal(r.resultado, 'CONFLITO');
});

test('catálogo regional na carga, permissões por perfil e obra', () => {
  const c = cenario().equipe();
  const regional = c.usuario('GESTOR_REGIONAL', '');
  const s = c.sobra(c.almoxB.token, c.B.id);
  c.sobra(c.almoxB.token, c.B.id, { codigo_insumo: 'Z-1', descricao: 'Sem saldo', unidade: 'UN', quantidade: 1 });
  // almoxarife da 747C vê a sobra da 652C no catálogo, mesmo sem acesso à obra
  const carga = ok(chamar(c.amb, 'dados.carregar', {}, c.almoxA.token));
  assert.ok(carga.entidades.SOBRAS.some((x) => x.id === s.id));
  assert.ok(carga.entidades.REOBRA_OBRAS.some((o) => o.codigo === '652C'));
  assert.ok(!carga.entidades.OBRAS.some((o) => o.codigo === '652C'));
  // não pode cadastrar sobra em obra que não é sua
  assert.equal(enviar(c.amb, c.almoxA.token, op('reobra.sobra.salvar', { id: crypto.randomUUID(), codigo_insumo: 'Q', descricao: 'Q', unidade: 'UN', quantidade: 1 }, { obra_id: c.B.id })).erro.codigo, 'OBRA_NAO_AUTORIZADA');
  // gestor regional só consulta
  assert.equal(enviar(c.amb, regional.token, op('reobra.sobra.salvar', { id: crypto.randomUUID(), codigo_insumo: 'Q', descricao: 'Q', unidade: 'UN', quantidade: 1 }, { obra_id: c.B.id })).erro.codigo, 'SEM_PERMISSAO');
  assert.ok(ok(chamar(c.amb, 'dados.carregar', {}, regional.token)).entidades.SOBRAS.length >= 2);
  // solicitação aparece para as duas obras e não para uma terceira
  const almoxC = c.usuario('ALMOXARIFE', c.C.id);
  const p = c.pedido(c.almoxA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 2]] }]);
  okOp(c.amb, c.almoxA.token, p);
  const solId = p.payload.solicitacoes[0].id;
  const tem = (tk) => ok(chamar(c.amb, 'dados.carregar', {}, tk)).entidades.SOLICITACOES_REOBRA.some((x) => x.id === solId);
  assert.ok(tem(c.almoxB.token));
  assert.ok(tem(c.almoxA.token));
  assert.ok(!tem(almoxC.token));
  assert.equal(chamar(c.amb, 'reobra.formulario', { id: solId }, almoxC.token).erro.codigo, 'OBRA_NAO_AUTORIZADA');
  // carga incremental traz a sobra que mudou de saldo
  const desde = Object.fromEntries(Object.keys(carga.entidades).map((k) => [k, carga.servidor_agora]));
  c.amb.definirRelogio(() => new Date(AGORA.getTime() + 60000));
  okOp(c.amb, c.almoxB.token, op('reobra.sobra.ajustar', { id: s.id, nova_disponivel: 1, motivo: 'contagem' }, { obra_id: c.B.id }));
  const delta = ok(chamar(c.amb, 'dados.carregar', { desde }, c.almoxA.token));
  assert.deepEqual(delta.entidades.SOBRAS.map((x) => x.id), [s.id]);
  c.amb.definirRelogio(() => new Date(AGORA));
});

test('relatórios, formulário em PDF, importação tudo-ou-nada e alerta diário', () => {
  const c = cenario().equipe();
  const s = c.sobra(c.almoxB.token, c.B.id);
  const p = c.pedido(c.engA.token, c.A.id, [{ origem: c.B.id, itens: [[s.id, 10]] }]);
  okOp(c.amb, c.engA.token, p);
  const solId = p.payload.solicitacoes[0].id;
  const disp = ok(chamar(c.amb, 'reobra.relatorio', { tipo: 'DISPONIVEIS' }, c.almoxA.token));
  assert.equal(disp.linhas.length, 1);
  assert.equal(disp.linhas[0][0], '652C');
  assert.equal(disp.total.valor, 1155);
  const solR = ok(chamar(c.amb, 'reobra.relatorio', { tipo: 'SOLICITACOES', formato: 'pdf' }, c.almoxB.token));
  assert.equal(solR.linhas.length, 1);
  assert.ok(solR.pdf_base64);
  const prazo = ok(chamar(c.amb, 'reobra.relatorio', { tipo: 'PRAZO_BUILD' }, c.almoxB.token));
  assert.equal(prazo.linhas[0][5], 'No prazo');
  const form = ok(chamar(c.amb, 'reobra.formulario', { id: solId }, c.engA.token));
  assert.equal(form.nome, 'Solicitação RO-2026-0001.pdf');
  assert.ok(form.pdf_base64.length > 20);

  // importação: uma linha com erro → nada é importado
  const linhas = [
    { codigo_insumo: 'TUBO-25', descricao: 'Tubo PVC 25 mm', unidade: 'BR', quantidade: 12, valor_medio: '18,90' },
    { codigo_insumo: 'CIM-001', descricao: 'Cimento', unidade: 'KG', quantidade: 5 },
    { codigo_insumo: 'FIO-2', descricao: 'Fio 2,5 mm', unidade: 'RL', quantidade: 0 }
  ];
  const falha = ok(chamar(c.amb, 'reobra.importar', { tipo: 'SOBRAS', obra_id: c.A.id, linhas }, c.almoxA.token));
  assert.equal(falha.importados, 0);
  assert.deepEqual(falha.erros.map((e) => e.linha), [3, 4]);
  const certo = ok(chamar(c.amb, 'reobra.importar', { tipo: 'SOBRAS', obra_id: c.A.id, linhas: [linhas[0]] }, c.almoxA.token));
  assert.equal(certo.importados, 1);
  assert.equal(c.repo().filtrar('SOBRAS', (x) => x.codigo_insumo === 'TUBO-25')[0].valor_medio, 18.9);
  assert.equal(c.repo().filtrar('INSUMOS', (x) => x.codigo === 'TUBO-25').length, 1);
  // catálogo de insumos só com reobra.gerir
  assert.equal(chamar(c.amb, 'reobra.importar', { tipo: 'INSUMOS', linhas: [{ codigo: 'A1', descricao: 'A', unidade: 'UN' }] }, c.almoxA.token).erro.codigo, 'SEM_PERMISSAO');
  assert.equal(ok(chamar(c.amb, 'reobra.importar', { tipo: 'INSUMOS', linhas: [{ codigo: 'A1', descricao: 'A', unidade: 'UN' }] }, c.gestorB.token)).importados, 1);

  // alerta diário: transferência atrasada vai para a obra de origem
  c.amb.definirRelogio(() => new Date('2026-12-04T11:00:00Z')); // sexta 8h, prazo venceu na quarta
  const antes = c.amb.emails().length;
  c.amb.rodar('reobraRotinaAlertas');
  const novos = c.amb.emails().slice(antes);
  assert.equal(novos.length, 1);
  assert.match(novos[0].subject, /652C: 1 transferência\(s\) atrasada\(s\)/);
  assert.ok(novos[0].to.includes(c.almoxB.email) && novos[0].to.includes(c.gestorB.email));
  // sábado: não envia
  c.amb.definirRelogio(() => new Date('2026-12-05T11:00:00Z'));
  c.amb.rodar('reobraRotinaAlertas');
  assert.equal(c.amb.emails().length, antes + 1);
  assert.ok(c.amb.gatilhos !== undefined);
});

test('módulo desativado bloqueia as operações da Reobra', () => {
  const c = cenario();
  const mod = c.dados.entidades.MODULOS.find((m) => m.codigo === 'REOBRA');
  okOp(c.amb, c.token, op('modulo.salvar', { id: mod.id, ativo: false }, { versao_base: mod.versao }));
  const r = enviar(c.amb, c.token, op('reobra.sobra.salvar', { id: crypto.randomUUID(), codigo_insumo: 'Q', descricao: 'Q', unidade: 'UN', quantidade: 1 }, { obra_id: c.A.id }));
  assert.match(r.erro.mensagem, /desativado/);
  assert.equal(ok(chamar(c.amb, 'dados.carregar', {}, c.token)).entidades.SOBRAS, undefined);
});
