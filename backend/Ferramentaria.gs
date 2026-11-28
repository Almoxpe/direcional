/**
 * Ferramentaria.gs — Módulo 01: regras de negócio da Ferramentaria.
 *
 * Todas as gravações chegam como OPERAÇÕES da fila de sincronização (funcionam offline).
 * Regra geral de cada operação: VALIDA TUDO primeiro e só depois grava; se qualquer item
 * de uma liberação ou devolução tiver erro, nada daquela operação é gravado.
 *
 * Situações do equipamento: DISPONIVEL | EM_USO | MANUTENCAO | EM_TRANSFERENCIA | BAIXADO | DEVOLVIDO_LOCADORA
 * Situações do lacre: DISPONIVEL (cadastrado, ainda não aplicado) | EM_USO (aplicado numa máquina) |
 *                     ROMPIDO | SUBSTITUIDO
 *
 * O registro dos handlers é feito em MODULO_FERRAMENTARIA (lido por Sync.gs, Main.gs e Admin.gs
 * no momento da requisição — assim a ordem dos arquivos no projeto não importa).
 */

var FERR_FUSO_HORAS = -3; // America/Recife (sem horário de verão)
var FERR_MAX_ITENS = 30;
var FERR_SITUACOES = ['DISPONIVEL', 'EM_USO', 'MANUTENCAO', 'EM_TRANSFERENCIA', 'BAIXADO', 'DEVOLVIDO_LOCADORA'];
var FERR_PRAZOS = ['HORA17', 'DIAS', 'SEM_PRAZO'];
var FERR_ENCARREGADO = /encarregad|mestre/i;

/* ============================== utilitários ============================== */

function ferrExigirModulo_() {
  var m = Repo.filtrar('MODULOS', function (x) { return x.codigo === 'FERRAMENTARIA'; })[0];
  if (!m || !m.disponivel || !m.ativo) throw erro_('SEM_PERMISSAO', 'O módulo Ferramentaria está desativado.');
}

/** Permissão considerando o perfil do usuário naquela obra (o vínculo pode sobrepor o perfil). */
function ferrTem_(ctx, obraId, codigo) {
  if (Perms.tem(ctx, '*')) return true;
  var perfil = obraId ? Perms.perfilNaObra(ctx, obraId) : ctx.perfil;
  return Perms.tem({ perfil: perfil }, codigo);
}

function ferrExigir_(ctx, obraId, codigo) {
  if (!ctx || !ctx.usuario) throw erro_('NAO_AUTENTICADO', CODIGOS_ERRO.NAO_AUTENTICADO);
  ferrExigirModulo_();
  if (obraId) Perms.exigirObra(ctx, obraId);
  if (!ferrTem_(ctx, obraId, codigo)) throw erro_('SEM_PERMISSAO', CODIGOS_ERRO.SEM_PERMISSAO + ' (' + codigo + ')');
}

/** Obra da operação (obrigatória para as operações da Ferramentaria). */
function ferrObra_(ctx, op) {
  var id = exigirTexto_(op.obra_id, 'obra', 64);
  var obra = Repo.porId('OBRAS', id);
  if (!obra || !obra.ativo) throw erro_('VALIDACAO', 'Obra inválida ou inativa.');
  Perms.exigirObra(ctx, id);
  return obra;
}

/** Data-hora do fato: a hora local do aparelho, se plausível (até 7 dias atrás e não no futuro). */
function ferrDataFato_(op) {
  var agora = new Date();
  var d = op && op.criado_local_em ? new Date(op.criado_local_em) : null;
  if (d && !isNaN(d.getTime()) && d.getTime() <= agora.getTime() + 5 * 60000 && d.getTime() >= agora.getTime() - 7 * 86400000) {
    return d.getTime() > agora.getTime() ? agora : d;
  }
  return agora;
}

function ferrLocal_(d) { return new Date(d.getTime() + FERR_FUSO_HORAS * 3600000); }
function ferrDeLocal_(a, m, d, h, mi) { return new Date(Date.UTC(a, m, d, h, mi, 0) - FERR_FUSO_HORAS * 3600000); }

/** "dd/MM/yyyy HH:mm" no horário de Recife. */
function ferrFmt_(iso) {
  if (!iso) return '';
  var d = ferrLocal_(new Date(iso));
  if (isNaN(d.getTime())) return '';
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return p(d.getUTCDate()) + '/' + p(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}

function ferrHoraLimite_() {
  var v = String(Param.get('PRAZO_DEVOLUCAO_PADRAO', '17:00'));
  var m = /^(\d{2}):(\d{2})$/.exec(v) || [0, '17', '00'];
  return { h: Number(m[1]), m: Number(m[2]) };
}

/**
 * Prazo de devolução.
 * HORA17: liberado antes das 17h vence às 17h do mesmo dia; às 17h ou depois, 17h do dia seguinte.
 * DIAS:   N dias depois, às 17h.   SEM_PRAZO: sem vencimento ('').
 */
function calcularPrazo_(liberadoEm, tipo, dias) {
  tipo = tipo || 'HORA17';
  if (tipo === 'SEM_PRAZO') return '';
  var lim = ferrHoraLimite_();
  var l = ferrLocal_(liberadoEm);
  var a = l.getUTCFullYear(), m = l.getUTCMonth(), d = l.getUTCDate();
  if (tipo === 'DIAS') return ferrDeLocal_(a, m, d + Math.max(1, Number(dias) || 1), lim.h, lim.m).toISOString();
  var hoje = ferrDeLocal_(a, m, d, lim.h, lim.m);
  return (liberadoEm.getTime() < hoje.getTime() ? hoje : ferrDeLocal_(a, m, d + 1, lim.h, lim.m)).toISOString();
}

/** Fim do dia de hoje (23:59:59 em Recife), em ISO. */
function ferrFimDoDia_() {
  var l = ferrLocal_(new Date());
  return new Date(ferrDeLocal_(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() + 1, 0, 0).getTime() - 1000).toISOString();
}

function ferrNum_(v, campo, min, max) {
  if (v === '' || v === null || v === undefined) return 0;
  var n = Number(v);
  if (isNaN(n) || n < min || n > max || Math.floor(n) !== n) throw erro_('VALIDACAO', campo + ': informe um número inteiro entre ' + min + ' e ' + max + '.');
  return n;
}

function ferrCoordenadas_(p, obrigatorio) {
  var lat = Number(p.latitude), lng = Number(p.longitude);
  var valido = p.latitude !== '' && p.latitude !== null && p.latitude !== undefined && !isNaN(lat) && !isNaN(lng) &&
    lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);
  if (!valido) {
    if (obrigatorio) throw erro_('VALIDACAO', 'Localização GPS obrigatória. Ative o GPS do aparelho e tente de novo.');
    return { latitude: '', longitude: '', precisao_m: '' };
  }
  return { latitude: lat, longitude: lng, precisao_m: Math.round(Number(p.precisao_m) || 0) };
}

/** Endereço a partir das coordenadas (serviço de mapas do Google), com cache de 6 horas. */
function ferrEndereco_(lat, lng) {
  if (lat === '' || lng === '' || lat === undefined) return '';
  try {
    var chave = 'geo_' + Number(lat).toFixed(4) + '_' + Number(lng).toFixed(4);
    var cache = typeof CacheService !== 'undefined' ? CacheService.getScriptCache() : null;
    var c = cache && cache.get(chave);
    if (c) return c;
    if (typeof Maps === 'undefined') return '';
    var r = Maps.newGeocoder().setLanguage('pt-BR').reverseGeocode(Number(lat), Number(lng));
    var end = r && r.results && r.results[0] ? String(r.results[0].formatted_address || '') : '';
    if (end && cache) cache.put(chave, end, 21600);
    return end.slice(0, 300);
  } catch (e) {
    console.warn('Endereço não obtido: ' + e);
    return '';
  }
}

/** Confere se a foto já chegou ao servidor (o aparelho envia as fotos antes das operações). */
function ferrArquivo_(id, obrigatorio, descricao, obraId) {
  id = texto_(id, 64);
  if (!id) {
    if (obrigatorio) throw erro_('VALIDACAO', 'Foto obrigatória: ' + descricao + '.');
    return '';
  }
  var a = Repo.porId('ARQUIVOS', id);
  // ainda não enviada: erro temporário — a operação fica na fila e é reenviada depois da foto
  if (!a) throw erro_('ARQUIVO_PENDENTE', 'A foto (' + descricao + ') ainda não foi enviada ao servidor.');
  if (obraId && a.obra_id && a.obra_id !== obraId) throw erro_('VALIDACAO', 'Foto de outra obra: ' + descricao + '.');
  return id;
}

function ferrNormalizarLacre_(v) {
  return texto_(v, 40).toUpperCase().replace(/\s+/g, '');
}

function ehEncarregado_(f) { return !!f && FERR_ENCARREGADO.test(String(f.funcao || '')); }

function ferrFuncionarioAtivo_(id, obraId, papel) {
  var f = Repo.porId('FUNCIONARIOS', texto_(id, 64));
  if (!f) throw erro_('VALIDACAO', 'Selecione o ' + papel + '.');
  if (!f.ativo) throw erro_('VALIDACAO', f.nome + ' está inativo e não pode receber equipamentos.');
  if (f.obra_id !== obraId) throw erro_('VALIDACAO', f.nome + ' não pertence a esta obra.');
  return f;
}

function ferrCategoria_(eq) {
  return eq.categoria_id ? Repo.porId('CATEGORIAS', eq.categoria_id) : null;
}

function ferrEhEletrica_(eq) {
  var c = ferrCategoria_(eq);
  return !!(eq.eletrica || (c && c.eletrica));
}

function ferrPrazoTipo_(eq) {
  var c = ferrCategoria_(eq);
  if (eq.prazo_tipo) return { tipo: eq.prazo_tipo, dias: eq.prazo_dias };
  if (c && c.prazo_tipo) return { tipo: c.prazo_tipo, dias: c.prazo_dias };
  return { tipo: 'HORA17', dias: 0 };
}

function ferrNomeSituacao_(s) {
  return ({ DISPONIVEL: 'disponível', EM_USO: 'em uso', MANUTENCAO: 'em manutenção', EM_TRANSFERENCIA: 'em transferência',
    BAIXADO: 'baixado', DEVOLVIDO_LOCADORA: 'devolvido à locadora' })[s] || s;
}

function ferrRotuloEq_(eq) {
  return (eq.codigo ? eq.codigo + ' – ' : '') + eq.descricao;
}

/** Histórico imutável. */
function ferrMov_(ctx, op, campos) {
  var reg = {
    id: uuid_(), data_hora: agoraIso_(), data_hora_local: (op && op.criado_local_em) || '', usuario_id: ctx.usuario.id,
    idempotency_key: (op && op.idempotency_key) || ''
  };
  for (var k in campos) reg[k] = campos[k];
  return Repo.inserir('MOVIMENTACOES', reg);
}

/** Atualiza um registro gravando quem alterou e a chave da operação. */
function ferrAtualizar_(ctx, op, tabela, id, mud, versaoBase) {
  mud.alterado_por = ctx.usuario.id;
  if (op) mud.idempotency_key = op.idempotency_key;
  return Repo.atualizar(tabela, id, mud, versaoBase).depois;
}

/** Insere um registro com os campos padrão de autoria. */
function ferrInserir_(ctx, op, tabela, obj) {
  obj.usuario_id = ctx.usuario.id;
  obj.alterado_por = ctx.usuario.id;
  obj.criado_local_em = (op && op.criado_local_em) || '';
  obj.idempotency_key = (op && op.idempotency_key) || '';
  return Repo.inserir(tabela, obj);
}

function ferrAcumular_(ent, tabela, reg) {
  if (!reg) return;
  ent[tabela] = ent[tabela] || [];
  ent[tabela] = ent[tabela].filter(function (r) { return r.id !== reg.id; });
  ent[tabela].push(reg);
}

function cpfValido_(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (var t = 9; t < 11; t++) {
    var s = 0;
    for (var i = 0; i < t; i++) s += Number(cpf[i]) * (t + 1 - i);
    var dv = ((s * 10) % 11) % 10;
    if (dv !== Number(cpf[t])) return false;
  }
  return true;
}

function ferrMascararCpf_(cpf) {
  return cpf && cpf.length === 11 ? '***.' + cpf.slice(3, 6) + '.***-' + cpf.slice(9) : '';
}

/* ============================== operações ============================== */

var Ferr = {
  /* ---------------------------- LIBERAÇÃO ---------------------------- */
  liberar: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var libId = exigirTexto_(p.id, 'id', 64);
    if (Repo.porId('LIBERACOES', libId)) throw erro_('VALIDACAO', 'Esta liberação já foi registrada.');

    var func = ferrFuncionarioAtivo_(p.funcionario_id, obra.id, 'funcionário');
    var enc = ferrFuncionarioAtivo_(p.encarregado_id, obra.id, 'encarregado ou mestre');
    if (!ehEncarregado_(enc)) throw erro_('VALIDACAO', enc.nome + ' não tem função de Encarregado ou Mestre.');

    var gps = ferrCoordenadas_(p, true);
    var fotoColab = ferrArquivo_(p.foto_colaborador_id, true, 'colaborador', obra.id);

    // LGPD: aceite e assinatura quando o funcionário ainda não aceitou a versão vigente
    var versaoLgpd = String(Param.get('FERR_LGPD_VERSAO', '1'));
    var precisaLgpd = func.lgpd_versao !== versaoLgpd;
    var assinatura = '';
    if (precisaLgpd) {
      if (p.lgpd_aceite !== true) throw erro_('VALIDACAO', 'O colaborador precisa aceitar o termo de uso de dados (LGPD).');
      assinatura = ferrArquivo_(p.lgpd_assinatura_id, true, 'assinatura do colaborador', obra.id);
    }

    var itens = Array.isArray(p.itens) ? p.itens : [];
    if (!itens.length) throw erro_('VALIDACAO', 'Inclua ao menos um equipamento.');
    if (itens.length > FERR_MAX_ITENS) throw erro_('VALIDACAO', 'Máximo de ' + FERR_MAX_ITENS + ' equipamentos por liberação.');

    var gerir = ferrTem_(ctx, obra.id, 'ferr.gerir');
    var dataFato = ferrDataFato_(op);
    var vistos = {}, lacresVistos = {}, empIds = {};
    var plano = itens.map(function (it, n) {
      var rot = 'Item ' + (n + 1);
      var eq = Repo.porId('EQUIPAMENTOS', texto_(it.equipamento_id, 64));
      if (!eq || !eq.ativo) throw erro_('VALIDACAO', rot + ': equipamento não encontrado ou inativo.');
      rot = ferrRotuloEq_(eq);
      if (vistos[eq.id]) throw erro_('VALIDACAO', rot + ' aparece duas vezes na liberação.');
      vistos[eq.id] = true;
      if (eq.obra_id !== obra.id) throw erro_('VALIDACAO', rot + ' não pertence a esta obra.');
      if (eq.situacao === 'EM_USO') {
        var aberto = Repo.filtrar('EMPRESTIMOS', function (e) { return e.aberto && e.equipamento_id === eq.id; })[0];
        var com = aberto ? Repo.porId('FUNCIONARIOS', aberto.funcionario_id) : null;
        throw erro_('CONFLITO', rot + ' já está liberado' + (com ? ' para ' + com.nome : '') + '.', { atual: eq, entidade: 'EQUIPAMENTOS' });
      }
      if (eq.situacao !== 'DISPONIVEL') throw erro_('VALIDACAO', rot + ' está ' + ferrNomeSituacao_(eq.situacao) + ' e não pode ser liberado.');
      if (!eq.localizacao_id || !Repo.porId('LOCALIZACOES', eq.localizacao_id)) {
        throw erro_('VALIDACAO', rot + ' está sem localização cadastrada. Informe a localização no cadastro do equipamento.');
      }

      var locado = !!eq.locado || it.locado === true;
      var patrimonio = eq.patrimonio || texto_(it.patrimonio, 40);
      var lacreNum = '', lacreNovo = null, lacreExistente = null;
      if (locado) {
        if (!patrimonio) throw erro_('VALIDACAO', rot + ': máquina locada precisa do número de patrimônio.');
        if (it.patrimonio && eq.patrimonio && texto_(it.patrimonio, 40).toUpperCase() !== eq.patrimonio.toUpperCase()) {
          throw erro_('VALIDACAO', rot + ': o patrimônio informado não confere com o cadastro.');
        }
        lacreNum = eq.lacre_numero || '';
      } else {
        var inf = ferrNormalizarLacre_(it.lacre_numero);
        if (eq.lacre_numero) {
          if (!inf) throw erro_('VALIDACAO', rot + ': informe ou leia o lacre.');
          if (inf !== ferrNormalizarLacre_(eq.lacre_numero)) throw erro_('VALIDACAO', rot + ': o lacre ' + inf + ' não confere com o lacre da máquina (' + eq.lacre_numero + ').');
          lacreNum = eq.lacre_numero;
        } else {
          // primeira liberação de máquina própria sem lacre: cadastra o lacre aqui
          if (!inf) throw erro_('VALIDACAO', rot + ': máquina sem lacre. Informe o número do lacre que está sendo colocado.');
          var historico = Repo.filtrar('LACRES', function (l) { return l.equipamento_id === eq.id; });
          if (historico.length) throw erro_('VALIDACAO', rot + ': o lacre anterior foi encerrado. Somente o Administrador cadastra o novo lacre (Equipamentos → Editar).');
          if (lacresVistos[inf]) throw erro_('VALIDACAO', 'O lacre ' + inf + ' foi informado em duas máquinas.');
          var existe = Repo.filtrar('LACRES', function (l) { return ferrNormalizarLacre_(l.numero) === inf; })[0];
          if (existe && (existe.situacao !== 'DISPONIVEL' || existe.equipamento_id)) throw erro_('VALIDACAO', 'O lacre ' + inf + ' já está em uso ou foi encerrado.');
          if (Repo.filtrar('EQUIPAMENTOS', function (e) { return ferrNormalizarLacre_(e.lacre_numero) === inf; }).length) {
            throw erro_('VALIDACAO', 'O lacre ' + inf + ' já pertence a outra máquina.');
          }
          lacresVistos[inf] = true;
          lacreNum = inf;
          if (existe) lacreExistente = existe; else lacreNovo = inf;
        }
      }

      var eletrica = ferrEhEletrica_(eq);
      var ext = ferrNum_(it.extensoes_qtd, rot + ' — extensões', 0, 10);
      if (!eletrica && ext) throw erro_('VALIDACAO', rot + ' não é elétrica: não registre extensões.');

      var fotoEq = ferrArquivo_(it.foto_equipamento_id, true, 'equipamento ' + rot, obra.id);
      var fotoLacre = lacreNum ? ferrArquivo_(it.foto_lacre_id, !locado, 'lacre de ' + rot, obra.id) : '';

      var maleta = Array.isArray(eq.itens_maleta) ? eq.itens_maleta : [];
      var itensSaida = maleta.slice();
      if (maleta.length && Array.isArray(it.itens_maleta)) {
        itensSaida = it.itens_maleta.map(function (x) { return texto_(x, 80); }).filter(function (x) { return maleta.indexOf(x) >= 0; });
      }

      var pt = ferrPrazoTipo_(eq);
      var prazo = calcularPrazo_(dataFato, pt.tipo, pt.dias);
      if (it.prazo) {
        if (!gerir) throw erro_('SEM_PERMISSAO', 'Somente o Gestor de obra ou o Administrador define prazo diferente do padrão.');
        var dp = new Date(it.prazo);
        if (isNaN(dp.getTime()) || dp.getTime() <= dataFato.getTime()) throw erro_('VALIDACAO', rot + ': prazo inválido.');
        prazo = dp.toISOString();
      }
      var empId = texto_(it.emprestimo_id, 64) || uuid_();
      if (empIds[empId] || Repo.porId('EMPRESTIMOS', empId)) throw erro_('VALIDACAO', 'Identificador de item repetido.');
      empIds[empId] = true;
      return { eq: eq, locado: locado, patrimonio: patrimonio, lacreNum: lacreNum, lacreNovo: lacreNovo, lacreExistente: lacreExistente,
        ext: ext, fotoEq: fotoEq, fotoLacre: fotoLacre, itensSaida: itensSaida, prazo: prazo, empId: empId,
        obs: texto_(it.observacoes, 300) };
    });

    // ---------- tudo validado: grava ----------
    var ent = {};
    var endereco = ferrEndereco_(gps.latitude, gps.longitude);
    var lib = ferrInserir_(ctx, op, 'LIBERACOES', {
      id: libId, obra_id: obra.id, funcionario_id: func.id, encarregado_id: enc.id, qtd_itens: plano.length,
      latitude: gps.latitude, longitude: gps.longitude, precisao_m: gps.precisao_m, endereco: endereco,
      foto_colaborador_id: fotoColab, lgpd_versao: versaoLgpd, observacoes: texto_(p.observacoes, 500)
    });
    if (precisaLgpd) {
      ferrAcumular_(ent, 'FUNCIONARIOS', ferrAtualizar_(ctx, op, 'FUNCIONARIOS', func.id,
        { lgpd_aceite_em: dataFato.toISOString(), lgpd_versao: versaoLgpd, lgpd_assinatura_id: assinatura }));
    }
    plano.forEach(function (x) {
      if (x.lacreNovo) {
        ferrAcumular_(ent, 'LACRES', ferrInserir_(ctx, op, 'LACRES', { obra_id: obra.id, numero: x.lacreNovo, equipamento_id: x.eq.id,
          situacao: 'EM_USO', aplicado_em: dataFato.toISOString(), aplicado_por: ctx.usuario.id, motivo: 'Cadastrado na primeira liberação' }));
      } else if (x.lacreExistente) {
        ferrAcumular_(ent, 'LACRES', ferrAtualizar_(ctx, op, 'LACRES', x.lacreExistente.id, { equipamento_id: x.eq.id, situacao: 'EM_USO',
          aplicado_em: dataFato.toISOString(), aplicado_por: ctx.usuario.id, obra_id: obra.id }));
      }
      if (x.lacreNovo || x.lacreExistente) {
        ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'LACRE_VINCULADO', equipamento_id: x.eq.id, lacre_numero: x.lacreNum,
          referencia_tipo: 'LIBERACOES', referencia_id: lib.id, detalhes: { motivo: 'Primeira liberação' } });
      }
      var emp = ferrInserir_(ctx, op, 'EMPRESTIMOS', {
        id: x.empId, obra_id: obra.id, liberacao_id: lib.id, equipamento_id: x.eq.id, funcionario_id: func.id, encarregado_id: enc.id,
        lacre_numero: x.lacreNum, patrimonio: x.patrimonio, descricao: ferrRotuloEq_(x.eq), extensoes_qtd: x.ext,
        liberado_em: dataFato.toISOString(), prazo: x.prazo, aberto: true, foto_equipamento_id: x.fotoEq,
        itens_maleta: x.itensSaida.length ? x.itensSaida : null, observacoes: x.obs, estornado: false
      });
      ferrAcumular_(ent, 'EMPRESTIMOS', emp);
      ferrAcumular_(ent, 'EQUIPAMENTOS', ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', x.eq.id, {
        situacao: 'EM_USO', lacre_numero: x.lacreNum, locado: x.locado, patrimonio: x.patrimonio
      }));
      ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'LIBERACAO', equipamento_id: x.eq.id, funcionario_id: func.id, encarregado_id: enc.id,
        lacre_numero: x.lacreNum, referencia_tipo: 'EMPRESTIMOS', referencia_id: emp.id, situacao_anterior: 'DISPONIVEL',
        situacao_nova: 'EM_USO', latitude: gps.latitude, longitude: gps.longitude, endereco: endereco,
        detalhes: { liberacao_id: lib.id, prazo: x.prazo, extensoes: x.ext, patrimonio: x.patrimonio, foto_equipamento_id: x.fotoEq,
          foto_lacre_id: x.fotoLacre, itens_maleta: x.itensSaida } });
    });
    Audit.registrar(ctx, { acao: 'FERR_LIBERACAO', entidade: 'LIBERACOES', entidade_id: lib.id, obra_id: obra.id, depois: lib,
      idempotency_key: op.idempotency_key, data_hora_local: op.criado_local_em,
      detalhe: func.nome + ': ' + plano.map(function (x) { return ferrRotuloEq_(x.eq); }).join(', ') });
    return { entidade: 'LIBERACOES', registro: lib, entidades: ent };
  },

  /* ---------------------------- DEVOLUÇÃO ---------------------------- */
  devolver: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var devId = exigirTexto_(p.id, 'id', 64);
    if (Repo.porId('DEVOLUCOES', devId)) throw erro_('VALIDACAO', 'Esta devolução já foi registrada.');
    var func = Repo.porId('FUNCIONARIOS', texto_(p.funcionario_id, 64));
    if (!func) throw erro_('VALIDACAO', 'Selecione o funcionário.');
    var gps = ferrCoordenadas_(p, false);
    var itens = Array.isArray(p.itens) ? p.itens : [];
    if (!itens.length) throw erro_('VALIDACAO', 'Selecione ao menos um equipamento para devolver.');
    if (itens.length > FERR_MAX_ITENS) throw erro_('VALIDACAO', 'Máximo de ' + FERR_MAX_ITENS + ' equipamentos por devolução.');
    var dataFato = ferrDataFato_(op);
    var vistos = {};

    var plano = itens.map(function (it, n) {
      var emp = Repo.porId('EMPRESTIMOS', texto_(it.emprestimo_id, 64));
      if (!emp) throw erro_('VALIDACAO', 'Item ' + (n + 1) + ': empréstimo não encontrado.');
      var rot = emp.descricao;
      if (vistos[emp.id]) throw erro_('VALIDACAO', rot + ' aparece duas vezes.');
      vistos[emp.id] = true;
      if (emp.obra_id !== obra.id) throw erro_('VALIDACAO', rot + ' é de outra obra.');
      if (emp.funcionario_id !== func.id) throw erro_('VALIDACAO', rot + ' não está com ' + func.nome + '.');
      if (!emp.aberto) throw erro_('CONFLITO', rot + ' já foi devolvido ou estornado.', { atual: emp, entidade: 'EMPRESTIMOS' });
      var eq = Repo.porId('EQUIPAMENTOS', emp.equipamento_id);
      var cons = texto_(it.conservacao, 10).toUpperCase();
      if (cons !== 'BOA' && cons !== 'DEFEITO') throw erro_('VALIDACAO', rot + ': informe a conservação (Boa ou Defeito).');
      var defeito = texto_(it.defeito, 300);
      if (cons === 'DEFEITO' && !defeito) throw erro_('VALIDACAO', rot + ': descreva o defeito.');
      var extDev = ferrNum_(it.extensoes_devolvidas === undefined ? emp.extensoes_qtd : it.extensoes_devolvidas, rot + ' — extensões devolvidas', 0, emp.extensoes_qtd || 0);
      var rompido = it.lacre_rompido === true;
      var fotoLacre = ferrArquivo_(it.foto_lacre_id, !!emp.lacre_numero && !emp.patrimonio, 'lacre de ' + rot, obra.id);
      if (emp.lacre_numero && !rompido && it.lacre_numero) {
        if (ferrNormalizarLacre_(it.lacre_numero) !== ferrNormalizarLacre_(emp.lacre_numero)) {
          throw erro_('VALIDACAO', rot + ': o lacre lido não confere (' + emp.lacre_numero + '). Se o lacre foi rompido, marque "Lacre rompido".');
        }
      }
      var saida = Array.isArray(emp.itens_maleta) ? emp.itens_maleta : [];
      var faltando = Array.isArray(it.itens_faltando) ? it.itens_faltando.map(function (x) { return texto_(x, 80); })
        .filter(function (x) { return saida.indexOf(x) >= 0; }) : [];
      return { emp: emp, eq: eq, cons: cons, defeito: defeito, extDev: extDev, rompido: rompido, fotoLacre: fotoLacre,
        faltando: faltando, obs: texto_(it.observacoes, 300) };
    });

    var ent = {};
    var endereco = ferrEndereco_(gps.latitude, gps.longitude);
    var dev = ferrInserir_(ctx, op, 'DEVOLUCOES', { id: devId, obra_id: obra.id, funcionario_id: func.id, qtd_itens: plano.length,
      latitude: gps.latitude, longitude: gps.longitude, precisao_m: gps.precisao_m, endereco: endereco, observacoes: texto_(p.observacoes, 500) });

    plano.forEach(function (x) {
      var emp = ferrAtualizar_(ctx, op, 'EMPRESTIMOS', x.emp.id, { aberto: false, devolucao_id: dev.id, devolvido_em: dataFato.toISOString(),
        conservacao: x.cons, extensoes_devolvidas: x.extDev, itens_faltando: x.faltando.length ? x.faltando : null,
        foto_lacre_devolucao_id: x.fotoLacre, observacoes: [x.emp.observacoes, x.obs].filter(function (s) { return s; }).join(' | ') });
      ferrAcumular_(ent, 'EMPRESTIMOS', emp);
      var faltaExt = (x.emp.extensoes_qtd || 0) - x.extDev;
      if (faltaExt > 0) {
        ferrAcumular_(ent, 'PENDENCIAS', ferrInserir_(ctx, op, 'PENDENCIAS', { obra_id: obra.id, funcionario_id: func.id, emprestimo_id: emp.id,
          equipamento_id: x.eq.id, tipo: 'EXTENSAO', quantidade: faltaExt, descricao: faltaExt + ' extensão(ões) não devolvida(s) com ' + emp.descricao,
          resolvida: false }));
      }
      x.faltando.forEach(function (item) {
        ferrAcumular_(ent, 'PENDENCIAS', ferrInserir_(ctx, op, 'PENDENCIAS', { obra_id: obra.id, funcionario_id: func.id, emprestimo_id: emp.id,
          equipamento_id: x.eq.id, tipo: 'ITEM_MALETA', quantidade: 1, descricao: item + ' (maleta ' + emp.descricao + ')', resolvida: false }));
      });
      var mudEq = {};
      if (x.rompido && x.eq.lacre_numero) {
        var lac = Repo.filtrar('LACRES', function (l) { return l.numero === x.eq.lacre_numero; })[0];
        if (lac) ferrAcumular_(ent, 'LACRES', ferrAtualizar_(ctx, op, 'LACRES', lac.id, { situacao: 'ROMPIDO', encerrado_em: dataFato.toISOString(), motivo: 'Rompido — constatado na devolução' }));
        ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'LACRE_ROMPIDO', equipamento_id: x.eq.id, funcionario_id: func.id, lacre_numero: x.eq.lacre_numero,
          referencia_tipo: 'DEVOLUCOES', referencia_id: dev.id });
        mudEq.lacre_numero = '';
      }
      var paraManutencao = x.cons === 'DEFEITO' || x.rompido;
      mudEq.situacao = paraManutencao ? 'MANUTENCAO' : 'DISPONIVEL';
      ferrAcumular_(ent, 'EQUIPAMENTOS', ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', x.eq.id, mudEq));
      ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'DEVOLUCAO', equipamento_id: x.eq.id, funcionario_id: func.id, encarregado_id: x.emp.encarregado_id,
        lacre_numero: x.emp.lacre_numero, referencia_tipo: 'EMPRESTIMOS', referencia_id: emp.id, situacao_anterior: 'EM_USO',
        situacao_nova: mudEq.situacao, latitude: gps.latitude, longitude: gps.longitude, endereco: endereco,
        detalhes: { devolucao_id: dev.id, conservacao: x.cons, defeito: x.defeito, extensoes_saida: x.emp.extensoes_qtd || 0,
          extensoes_devolvidas: x.extDev, itens_faltando: x.faltando, lacre_rompido: x.rompido, foto_lacre_id: x.fotoLacre,
          atrasado: !!(x.emp.prazo && dataFato.toISOString() > x.emp.prazo) } });
      if (paraManutencao) {
        var man = ferrInserir_(ctx, op, 'MANUTENCOES', { obra_id: obra.id, equipamento_id: x.eq.id, origem: 'DEVOLUCAO_DEFEITO', emprestimo_id: emp.id,
          motivo: x.cons === 'DEFEITO' ? x.defeito : 'Lacre rompido na devolução', enviado_em: dataFato.toISOString(), aberta: true,
          lacre_rompido: x.rompido });
        ferrAcumular_(ent, 'MANUTENCOES', man);
        ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'ENVIO_MANUTENCAO', equipamento_id: x.eq.id, lacre_numero: x.emp.lacre_numero,
          referencia_tipo: 'MANUTENCOES', referencia_id: man.id, situacao_anterior: 'EM_USO', situacao_nova: 'MANUTENCAO',
          detalhes: { motivo: man.motivo, automatico: true } });
      }
    });
    Audit.registrar(ctx, { acao: 'FERR_DEVOLUCAO', entidade: 'DEVOLUCOES', entidade_id: dev.id, obra_id: obra.id, depois: dev,
      idempotency_key: op.idempotency_key, data_hora_local: op.criado_local_em,
      detalhe: func.nome + ': ' + plano.map(function (x) { return x.emp.descricao + ' (' + x.cons + ')'; }).join(', ') });
    return { entidade: 'DEVOLUCOES', registro: dev, entidades: ent };
  },

  /* ---------------------------- MANUTENÇÃO ---------------------------- */
  manutencaoEnviar: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var id = exigirTexto_(p.id, 'id', 64);
    if (Repo.porId('MANUTENCOES', id)) throw erro_('VALIDACAO', 'Manutenção já registrada.');
    var eq = Repo.porId('EQUIPAMENTOS', texto_(p.equipamento_id, 64));
    if (!eq || eq.obra_id !== obra.id) throw erro_('VALIDACAO', 'Equipamento não encontrado nesta obra.');
    if (eq.situacao !== 'DISPONIVEL') throw erro_('CONFLITO', ferrRotuloEq_(eq) + ' está ' + ferrNomeSituacao_(eq.situacao) + '.', { atual: eq, entidade: 'EQUIPAMENTOS' });
    var motivo = exigirTexto_(p.motivo, 'motivo', 500);
    var forn = texto_(p.fornecedor_id, 64);
    if (forn && !Repo.porId('FORNECEDORES', forn)) throw erro_('VALIDACAO', 'Fornecedor inválido.');
    var previsao = texto_(p.previsao, 40);
    if (previsao && isNaN(new Date(previsao).getTime())) throw erro_('VALIDACAO', 'Previsão de retorno inválida.');
    var ent = {};
    var man = ferrInserir_(ctx, op, 'MANUTENCOES', { id: id, obra_id: obra.id, equipamento_id: eq.id, origem: 'ENVIO_MANUAL', motivo: motivo,
      fornecedor_id: forn, enviado_em: ferrDataFato_(op).toISOString(), previsao: previsao, aberta: true, lacre_rompido: false });
    ferrAcumular_(ent, 'MANUTENCOES', man);
    ferrAcumular_(ent, 'EQUIPAMENTOS', ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', eq.id, { situacao: 'MANUTENCAO' }));
    ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'ENVIO_MANUTENCAO', equipamento_id: eq.id, lacre_numero: eq.lacre_numero, referencia_tipo: 'MANUTENCOES',
      referencia_id: man.id, situacao_anterior: 'DISPONIVEL', situacao_nova: 'MANUTENCAO', destino: forn, detalhes: { motivo: motivo, previsao: previsao } });
    return { entidade: 'MANUTENCOES', registro: man, entidades: ent };
  },

  manutencaoAtualizar: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var man = Repo.porId('MANUTENCOES', texto_(p.id, 64));
    if (!man || man.obra_id !== obra.id) throw erro_('NAO_ENCONTRADO', 'Manutenção não encontrada.');
    if (!man.aberta) throw erro_('VALIDACAO', 'Manutenção já concluída.');
    var forn = texto_(p.fornecedor_id, 64);
    if (forn && !Repo.porId('FORNECEDORES', forn)) throw erro_('VALIDACAO', 'Fornecedor inválido.');
    var previsao = texto_(p.previsao, 40);
    if (previsao && isNaN(new Date(previsao).getTime())) throw erro_('VALIDACAO', 'Previsão de retorno inválida.');
    var novo = ferrAtualizar_(ctx, op, 'MANUTENCOES', man.id, { fornecedor_id: forn, previsao: previsao, laudo: texto_(p.laudo, 1000) }, op.versao_base);
    return { entidade: 'MANUTENCOES', registro: novo };
  },

  manutencaoConcluir: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var man = Repo.porId('MANUTENCOES', texto_(p.id, 64));
    if (!man || man.obra_id !== obra.id) throw erro_('NAO_ENCONTRADO', 'Manutenção não encontrada.');
    if (!man.aberta) throw erro_('CONFLITO', 'Esta manutenção já foi concluída.', { atual: man, entidade: 'MANUTENCOES' });
    var resultado = texto_(p.resultado, 20).toUpperCase();
    if (resultado !== 'REPARADO' && resultado !== 'BAIXADO') throw erro_('VALIDACAO', 'Informe o resultado: reparado ou baixado.');
    if (resultado === 'BAIXADO' && !ferrTem_(ctx, obra.id, 'ferr.gerir')) throw erro_('SEM_PERMISSAO', 'Somente o Gestor de obra ou o Administrador dá baixa em equipamento.');
    var laudo = texto_(p.laudo, 1000);
    if (resultado === 'BAIXADO' && !laudo) throw erro_('VALIDACAO', 'Informe o laudo ou o motivo da baixa.');
    var custo = p.custo === '' || p.custo === undefined || p.custo === null ? '' : Number(p.custo);
    if (custo !== '' && (isNaN(custo) || custo < 0)) throw erro_('VALIDACAO', 'Custo inválido.');
    var eq = Repo.porId('EQUIPAMENTOS', man.equipamento_id);
    var ent = {};
    var novo = ferrAtualizar_(ctx, op, 'MANUTENCOES', man.id, { aberta: false, concluida_em: ferrDataFato_(op).toISOString(), resultado: resultado,
      laudo: laudo || man.laudo, custo: custo });
    ferrAcumular_(ent, 'MANUTENCOES', novo);
    var sit = resultado === 'REPARADO' ? 'DISPONIVEL' : 'BAIXADO';
    ferrAcumular_(ent, 'EQUIPAMENTOS', ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', eq.id, { situacao: sit }));
    ferrMov_(ctx, op, { obra_id: obra.id, tipo: resultado === 'REPARADO' ? 'RETORNO_MANUTENCAO' : 'AJUSTE', equipamento_id: eq.id,
      lacre_numero: eq.lacre_numero, referencia_tipo: 'MANUTENCOES', referencia_id: man.id, situacao_anterior: 'MANUTENCAO', situacao_nova: sit,
      detalhes: { resultado: resultado, laudo: laudo, custo: custo } });
    return { entidade: 'MANUTENCOES', registro: novo, entidades: ent,
      aviso: sit === 'DISPONIVEL' && !eq.lacre_numero && !eq.locado ? 'Máquina sem lacre: o Administrador precisa cadastrar o novo lacre antes da próxima liberação.' : '' };
  },

  /* ---------------------------- TRANSFERÊNCIA ---------------------------- */
  transferir: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var eq = Repo.porId('EQUIPAMENTOS', texto_(p.equipamento_id, 64));
    if (!eq || eq.obra_id !== obra.id || !eq.ativo) throw erro_('VALIDACAO', 'Equipamento não encontrado nesta obra.');
    var motivo = texto_(p.motivo, 500);
    var destinoObra = texto_(p.obra_destino_id, 64);
    var ent = {};
    if (!destinoObra || destinoObra === obra.id) {
      // dentro da mesma obra: muda a localização
      var loc = Repo.porId('LOCALIZACOES', texto_(p.localizacao_id, 64));
      if (!loc || loc.obra_id !== obra.id || !loc.ativo) throw erro_('VALIDACAO', 'Selecione a nova localização.');
      if (['BAIXADO', 'DEVOLVIDO_LOCADORA', 'EM_TRANSFERENCIA'].indexOf(eq.situacao) >= 0) throw erro_('VALIDACAO', ferrRotuloEq_(eq) + ' está ' + ferrNomeSituacao_(eq.situacao) + '.');
      if (loc.id === eq.localizacao_id) throw erro_('VALIDACAO', 'O equipamento já está nesta localização.');
      var antes = Repo.porId('LOCALIZACOES', eq.localizacao_id);
      var novo = ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', eq.id, { localizacao_id: loc.id });
      ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'TRANSFERENCIA', equipamento_id: eq.id, lacre_numero: eq.lacre_numero, situacao_anterior: eq.situacao,
        situacao_nova: eq.situacao, origem: antes ? antes.nome : '', destino: loc.nome, detalhes: { motivo: motivo } });
      return { entidade: 'EQUIPAMENTOS', registro: novo };
    }
    var dest = Repo.porId('OBRAS', destinoObra);
    if (!dest || !dest.ativo) throw erro_('VALIDACAO', 'Obra de destino inválida.');
    if (eq.situacao !== 'DISPONIVEL') throw erro_('VALIDACAO', 'Só equipamento disponível pode ser transferido para outra obra (situação: ' + ferrNomeSituacao_(eq.situacao) + ').');
    if (!motivo) throw erro_('VALIDACAO', 'Informe o motivo da transferência.');
    if (!ferrTem_(ctx, obra.id, 'ferr.gerir')) {
      var sol = Ferr.criarSolicitacao_(ctx, op, obra.id, 'TRANSFERENCIA_OBRA', { equipamento_id: eq.id, obra_destino_id: dest.id, descricao: ferrRotuloEq_(eq) + ' → ' + dest.codigo }, motivo);
      return { entidade: 'SOLICITACOES', registro: sol, aviso: 'Transferência enviada para aprovação do gestor.' };
    }
    Ferr.executarEnvio_(ctx, op, eq, dest, motivo, ent);
    return { entidade: 'EQUIPAMENTOS', registro: ent.EQUIPAMENTOS[0], entidades: ent };
  },

  executarEnvio_: function (ctx, op, eq, dest, motivo, ent) {
    if (eq.situacao !== 'DISPONIVEL') throw erro_('VALIDACAO', ferrRotuloEq_(eq) + ' não está disponível (' + ferrNomeSituacao_(eq.situacao) + ').');
    ferrAcumular_(ent, 'EQUIPAMENTOS', ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', eq.id, { situacao: 'EM_TRANSFERENCIA', obra_destino_id: dest.id }));
    var origem = Repo.porId('OBRAS', eq.obra_id);
    ferrMov_(ctx, op, { obra_id: eq.obra_id, tipo: 'TRANSFERENCIA_ENVIO', equipamento_id: eq.id, lacre_numero: eq.lacre_numero,
      situacao_anterior: 'DISPONIVEL', situacao_nova: 'EM_TRANSFERENCIA', origem: origem ? origem.codigo : '', destino: dest.codigo,
      detalhes: { motivo: motivo, obra_destino_id: dest.id } });
  },

  receber: function (ctx, op) {
    var obra = ferrObra_(ctx, op); // obra de DESTINO
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var eq = Repo.porId('EQUIPAMENTOS', texto_(p.equipamento_id, 64));
    if (!eq) throw erro_('VALIDACAO', 'Equipamento não encontrado.');
    if (eq.situacao !== 'EM_TRANSFERENCIA' || eq.obra_destino_id !== obra.id) throw erro_('CONFLITO', 'Este equipamento não está em transferência para esta obra.', { atual: eq, entidade: 'EQUIPAMENTOS' });
    var loc = Repo.porId('LOCALIZACOES', texto_(p.localizacao_id, 64)) ||
      Repo.filtrar('LOCALIZACOES', function (l) { return l.obra_id === obra.id && l.ativo && l.padrao; })[0];
    if (!loc || loc.obra_id !== obra.id) throw erro_('VALIDACAO', 'Selecione a localização na obra de destino.');
    var origem = Repo.porId('OBRAS', eq.obra_id);
    var ent = {};
    ferrAcumular_(ent, 'EQUIPAMENTOS', ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', eq.id, { obra_id: obra.id, situacao: 'DISPONIVEL', obra_destino_id: '', localizacao_id: loc.id }));
    if (eq.lacre_numero) {
      var lac = Repo.filtrar('LACRES', function (l) { return l.numero === eq.lacre_numero; })[0];
      if (lac) ferrAcumular_(ent, 'LACRES', ferrAtualizar_(ctx, op, 'LACRES', lac.id, { obra_id: obra.id }));
    }
    ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'TRANSFERENCIA_RECEBIMENTO', equipamento_id: eq.id, lacre_numero: eq.lacre_numero,
      situacao_anterior: 'EM_TRANSFERENCIA', situacao_nova: 'DISPONIVEL', origem: origem ? origem.codigo : '', destino: obra.codigo,
      detalhes: { obra_origem_id: origem ? origem.id : '', localizacao: loc.nome } });
    return { entidade: 'EQUIPAMENTOS', registro: ent.EQUIPAMENTOS[0], entidades: ent };
  },

  /* ---------------------------- ESTORNO ---------------------------- */
  estornar: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var emp = Repo.porId('EMPRESTIMOS', texto_(p.emprestimo_id, 64));
    if (!emp || emp.obra_id !== obra.id) throw erro_('VALIDACAO', 'Item de liberação não encontrado.');
    if (!emp.aberto) throw erro_('CONFLITO', 'Este item já foi devolvido ou estornado.', { atual: emp, entidade: 'EMPRESTIMOS' });
    var motivo = exigirTexto_(p.motivo, 'motivo do estorno', 500);
    if (!ferrTem_(ctx, obra.id, 'ferr.gerir')) {
      var sol = Ferr.criarSolicitacao_(ctx, op, obra.id, 'ESTORNO', { emprestimo_id: emp.id, descricao: emp.descricao }, motivo);
      return { entidade: 'SOLICITACOES', registro: sol, aviso: 'Estorno enviado para aprovação do gestor.' };
    }
    var ent = {};
    Ferr.executarEstorno_(ctx, op, emp, motivo, ent);
    return { entidade: 'EMPRESTIMOS', registro: ent.EMPRESTIMOS[0], entidades: ent };
  },

  executarEstorno_: function (ctx, op, emp, motivo, ent) {
    if (!emp.aberto) throw erro_('VALIDACAO', 'Este item já foi devolvido ou estornado.');
    ferrAcumular_(ent, 'EMPRESTIMOS', ferrAtualizar_(ctx, op, 'EMPRESTIMOS', emp.id, { aberto: false, estornado: true,
      observacoes: [emp.observacoes, 'Estornado: ' + motivo].filter(function (s) { return s; }).join(' | ') }));
    ferrAcumular_(ent, 'EQUIPAMENTOS', ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', emp.equipamento_id, { situacao: 'DISPONIVEL' }));
    var original = Repo.filtrar('MOVIMENTACOES', function (m) { return m.tipo === 'LIBERACAO' && m.referencia_id === emp.id; })[0];
    ferrMov_(ctx, op, { obra_id: emp.obra_id, tipo: 'ESTORNO', equipamento_id: emp.equipamento_id, funcionario_id: emp.funcionario_id,
      lacre_numero: emp.lacre_numero, referencia_tipo: 'EMPRESTIMOS', referencia_id: emp.id, situacao_anterior: 'EM_USO',
      situacao_nova: 'DISPONIVEL', estorno_de: original ? original.id : '', detalhes: { motivo: motivo } });
    Audit.registrar(ctx, { acao: 'FERR_ESTORNO', entidade: 'EMPRESTIMOS', entidade_id: emp.id, obra_id: emp.obra_id, antes: emp,
      idempotency_key: op && op.idempotency_key, detalhe: motivo });
  },

  /* ---------------------------- SOLICITAÇÕES ---------------------------- */
  criarSolicitacao_: function (ctx, op, obraId, tipo, dados, motivo) {
    var pend = Repo.filtrar('SOLICITACOES', function (s) {
      return s.status === 'PENDENTE' && s.tipo === tipo && s.dados && JSON.stringify(s.dados) === JSON.stringify(dados);
    });
    if (pend.length) throw erro_('VALIDACAO', 'Já existe uma solicitação pendente igual a esta.');
    var sol = ferrInserir_(ctx, op, 'SOLICITACOES', { id: texto_(op.payload && op.payload.solicitacao_id, 64) || uuid_(), obra_id: obraId,
      tipo: tipo, dados: dados, motivo: motivo, status: 'PENDENTE' });
    Audit.registrar(ctx, { acao: 'FERR_SOLICITACAO', entidade: 'SOLICITACOES', entidade_id: sol.id, obra_id: obraId, depois: sol,
      idempotency_key: op.idempotency_key });
    return sol;
  },

  decidirSolicitacao: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.gerir');
    var p = op.payload || {};
    var sol = Repo.porId('SOLICITACOES', texto_(p.id, 64));
    if (!sol || sol.obra_id !== obra.id) throw erro_('NAO_ENCONTRADO', 'Solicitação não encontrada.');
    if (sol.status !== 'PENDENTE') throw erro_('CONFLITO', 'Esta solicitação já foi decidida.', { atual: sol, entidade: 'SOLICITACOES' });
    var aprovar = p.aprovar === true;
    var just = texto_(p.justificativa, 500);
    if (!aprovar && !just) throw erro_('VALIDACAO', 'Informe a justificativa da reprovação.');
    var ent = {};
    if (aprovar) {
      if (sol.tipo === 'TRANSFERENCIA_OBRA') {
        var eq = Repo.porId('EQUIPAMENTOS', sol.dados.equipamento_id);
        var dest = Repo.porId('OBRAS', sol.dados.obra_destino_id);
        if (!eq || !dest || eq.obra_id !== obra.id) throw erro_('VALIDACAO', 'Equipamento ou obra da solicitação não encontrados.');
        Ferr.executarEnvio_(ctx, op, eq, dest, sol.motivo, ent);
      } else if (sol.tipo === 'ESTORNO') {
        var emp = Repo.porId('EMPRESTIMOS', sol.dados.emprestimo_id);
        if (!emp) throw erro_('VALIDACAO', 'Item da solicitação não encontrado.');
        Ferr.executarEstorno_(ctx, op, emp, sol.motivo, ent);
      }
    }
    var novo = ferrAtualizar_(ctx, op, 'SOLICITACOES', sol.id, { status: aprovar ? 'APROVADA' : 'REPROVADA', decidido_por: ctx.usuario.id,
      decidido_em: agoraIso_(), justificativa: just });
    ferrAcumular_(ent, 'SOLICITACOES', novo);
    Audit.registrar(ctx, { acao: aprovar ? 'FERR_SOLICITACAO_APROVADA' : 'FERR_SOLICITACAO_REPROVADA', entidade: 'SOLICITACOES',
      entidade_id: sol.id, obra_id: obra.id, antes: sol, depois: novo, idempotency_key: op.idempotency_key });
    return { entidade: 'SOLICITACOES', registro: novo, entidades: ent };
  },

  /* ---------------------------- PRAZO ---------------------------- */
  alterarPrazo: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var emp = Repo.porId('EMPRESTIMOS', texto_(p.emprestimo_id, 64));
    if (!emp || emp.obra_id !== obra.id) throw erro_('VALIDACAO', 'Item não encontrado.');
    if (!emp.aberto) throw erro_('CONFLITO', 'Este item já foi devolvido.', { atual: emp, entidade: 'EMPRESTIMOS' });
    var semPrazo = p.sem_prazo === true;
    var gerir = ferrTem_(ctx, obra.id, 'ferr.gerir');
    var novoPrazo = '';
    if (semPrazo) {
      if (!gerir) throw erro_('SEM_PERMISSAO', 'Somente o Gestor de obra ou o Administrador tira o prazo de um empréstimo.');
    } else {
      var d = new Date(p.prazo);
      if (isNaN(d.getTime()) || d.getTime() <= Date.now()) throw erro_('VALIDACAO', 'Informe um prazo futuro.');
      novoPrazo = d.toISOString();
      if (!gerir && novoPrazo > ferrFimDoDia_()) throw erro_('SEM_PERMISSAO', 'O almoxarife pode estender o prazo até o fim do dia de hoje. Prazos maiores precisam do gestor.');
    }
    var motivo = exigirTexto_(p.motivo, 'motivo', 300);
    var novo = ferrAtualizar_(ctx, op, 'EMPRESTIMOS', emp.id, { prazo: novoPrazo });
    ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'PRAZO_ALTERADO', equipamento_id: emp.equipamento_id, funcionario_id: emp.funcionario_id,
      lacre_numero: emp.lacre_numero, referencia_tipo: 'EMPRESTIMOS', referencia_id: emp.id,
      detalhes: { prazo_anterior: emp.prazo, prazo_novo: novoPrazo, motivo: motivo } });
    return { entidade: 'EMPRESTIMOS', registro: novo };
  },

  /* ---------------------------- AJUSTE DE SITUAÇÃO ---------------------------- */
  ajustar: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.gerir');
    var p = op.payload || {};
    var eq = Repo.porId('EQUIPAMENTOS', texto_(p.equipamento_id, 64));
    if (!eq || eq.obra_id !== obra.id) throw erro_('VALIDACAO', 'Equipamento não encontrado nesta obra.');
    var nova = texto_(p.situacao_nova, 30).toUpperCase();
    if (['DISPONIVEL', 'BAIXADO', 'DEVOLVIDO_LOCADORA'].indexOf(nova) < 0) throw erro_('VALIDACAO', 'Situação inválida para ajuste.');
    var motivo = exigirTexto_(p.motivo, 'motivo', 500);
    if (eq.situacao === nova) throw erro_('VALIDACAO', 'O equipamento já está ' + ferrNomeSituacao_(nova) + '.');
    if (eq.situacao === 'EM_USO') throw erro_('VALIDACAO', 'Equipamento em uso: registre a devolução (ou o estorno) antes.');
    if (eq.situacao === 'MANUTENCAO') throw erro_('VALIDACAO', 'Equipamento em manutenção: conclua a manutenção antes.');
    if (nova === 'DEVOLVIDO_LOCADORA' && !eq.locado) throw erro_('VALIDACAO', 'Só máquina locada pode ser devolvida à locadora.');
    var mud = { situacao: nova };
    if (eq.situacao === 'EM_TRANSFERENCIA') mud.obra_destino_id = '';
    var novo = ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', eq.id, mud, op.versao_base);
    ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'AJUSTE', equipamento_id: eq.id, lacre_numero: eq.lacre_numero, situacao_anterior: eq.situacao,
      situacao_nova: nova, detalhes: { motivo: motivo } });
    Audit.registrar(ctx, { acao: 'FERR_AJUSTE', entidade: 'EQUIPAMENTOS', entidade_id: eq.id, obra_id: obra.id, antes: eq, depois: novo,
      idempotency_key: op.idempotency_key, detalhe: motivo });
    return { entidade: 'EQUIPAMENTOS', registro: novo };
  },

  /* ---------------------------- PENDÊNCIAS ---------------------------- */
  resolverPendencia: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.operar');
    var p = op.payload || {};
    var pen = Repo.porId('PENDENCIAS', texto_(p.id, 64));
    if (!pen || pen.obra_id !== obra.id) throw erro_('NAO_ENCONTRADO', 'Pendência não encontrada.');
    if (pen.resolvida) throw erro_('CONFLITO', 'Esta pendência já foi resolvida.', { atual: pen, entidade: 'PENDENCIAS' });
    var resolucao = exigirTexto_(p.resolucao, 'como foi resolvida', 300);
    var novo = ferrAtualizar_(ctx, op, 'PENDENCIAS', pen.id, { resolvida: true, resolucao: resolucao, resolvida_em: ferrDataFato_(op).toISOString(),
      resolvida_por: ctx.usuario.id });
    ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'PENDENCIA_RESOLVIDA', equipamento_id: pen.equipamento_id, funcionario_id: pen.funcionario_id,
      referencia_tipo: 'PENDENCIAS', referencia_id: pen.id, detalhes: { pendencia: pen.descricao, resolucao: resolucao } });
    return { entidade: 'PENDENCIAS', registro: novo };
  },

  /* ---------------------------- LACRE (somente Administrador) ---------------------------- */
  trocarLacre: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.lacre.trocar');
    var p = op.payload || {};
    var eq = Repo.porId('EQUIPAMENTOS', texto_(p.equipamento_id, 64));
    if (!eq || eq.obra_id !== obra.id) throw erro_('VALIDACAO', 'Equipamento não encontrado nesta obra.');
    if (eq.situacao === 'EM_USO') throw erro_('VALIDACAO', 'Equipamento em uso: registre a devolução antes de trocar o lacre.');
    var novoNum = ferrNormalizarLacre_(p.lacre_novo);
    if (!novoNum) throw erro_('VALIDACAO', 'Informe o número do novo lacre.');
    var motivo = exigirTexto_(p.motivo, 'motivo', 300);
    var sitAntigo = texto_(p.situacao_antigo, 20).toUpperCase() || 'SUBSTITUIDO';
    if (sitAntigo !== 'SUBSTITUIDO' && sitAntigo !== 'ROMPIDO') throw erro_('VALIDACAO', 'Situação do lacre antigo inválida.');
    var existe = Repo.filtrar('LACRES', function (l) { return ferrNormalizarLacre_(l.numero) === novoNum; })[0];
    if (existe && (existe.situacao !== 'DISPONIVEL' || existe.equipamento_id)) throw erro_('VALIDACAO', 'O lacre ' + novoNum + ' já está em uso ou foi encerrado.');
    if (Repo.filtrar('EQUIPAMENTOS', function (e) { return e.id !== eq.id && ferrNormalizarLacre_(e.lacre_numero) === novoNum; }).length) {
      throw erro_('VALIDACAO', 'O lacre ' + novoNum + ' já pertence a outra máquina.');
    }
    var foto = ferrArquivo_(p.foto_lacre_id, false, 'novo lacre', obra.id);
    var ent = {};
    var agora = ferrDataFato_(op).toISOString();
    if (eq.lacre_numero) {
      var antigo = Repo.filtrar('LACRES', function (l) { return l.numero === eq.lacre_numero; })[0];
      if (antigo && (antigo.situacao === 'EM_USO' || antigo.situacao === 'DISPONIVEL')) {
        ferrAcumular_(ent, 'LACRES', ferrAtualizar_(ctx, op, 'LACRES', antigo.id, { situacao: sitAntigo, encerrado_em: agora, motivo: motivo }));
      }
    }
    if (existe) {
      ferrAcumular_(ent, 'LACRES', ferrAtualizar_(ctx, op, 'LACRES', existe.id, { equipamento_id: eq.id, situacao: 'EM_USO', aplicado_em: agora,
        aplicado_por: ctx.usuario.id, obra_id: obra.id }));
    } else {
      ferrAcumular_(ent, 'LACRES', ferrInserir_(ctx, op, 'LACRES', { obra_id: obra.id, numero: novoNum, equipamento_id: eq.id, situacao: 'EM_USO',
        aplicado_em: agora, aplicado_por: ctx.usuario.id, motivo: motivo }));
    }
    var novo = ferrAtualizar_(ctx, op, 'EQUIPAMENTOS', eq.id, { lacre_numero: novoNum });
    ferrAcumular_(ent, 'EQUIPAMENTOS', novo);
    ferrMov_(ctx, op, { obra_id: obra.id, tipo: eq.lacre_numero ? 'LACRE_SUBSTITUIDO' : 'LACRE_VINCULADO', equipamento_id: eq.id,
      lacre_numero: novoNum, detalhes: { lacre_anterior: eq.lacre_numero, situacao_anterior_lacre: sitAntigo, motivo: motivo, foto_lacre_id: foto } });
    Audit.registrar(ctx, { acao: 'FERR_LACRE_TROCA', entidade: 'EQUIPAMENTOS', entidade_id: eq.id, obra_id: obra.id, antes: eq, depois: novo,
      idempotency_key: op.idempotency_key, detalhe: (eq.lacre_numero || '(sem lacre)') + ' → ' + novoNum + ': ' + motivo });
    return { entidade: 'EQUIPAMENTOS', registro: novo, entidades: ent };
  },

  /** Cadastra lacres avulsos (estoque de lacres ainda não aplicados). */
  cadastrarLacres: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.cadastrar');
    var nums = (Array.isArray(op.payload && op.payload.numeros) ? op.payload.numeros : []).map(ferrNormalizarLacre_).filter(function (n) { return n; });
    if (!nums.length) throw erro_('VALIDACAO', 'Informe ao menos um número de lacre.');
    if (nums.length > 500) throw erro_('VALIDACAO', 'Máximo de 500 lacres por vez.');
    var vistos = {};
    nums.forEach(function (n) {
      if (vistos[n]) throw erro_('VALIDACAO', 'Lacre repetido na lista: ' + n + '.');
      vistos[n] = true;
      if (Repo.filtrar('LACRES', function (l) { return ferrNormalizarLacre_(l.numero) === n; }).length) throw erro_('VALIDACAO', 'O lacre ' + n + ' já está cadastrado.');
    });
    var regs = Repo.inserirVarios('LACRES', nums.map(function (n) {
      return { obra_id: obra.id, numero: n, situacao: 'DISPONIVEL', usuario_id: ctx.usuario.id, alterado_por: ctx.usuario.id,
        idempotency_key: op.idempotency_key, criado_local_em: op.criado_local_em || '' };
    }));
    return { entidade: 'LACRES', registro: null, entidades: { LACRES: regs } };
  },

  /* ============================== CADASTROS ============================== */
  salvarFuncionario: function (ctx, op) {
    var p = op.payload || {};
    var existente = Repo.porId('FUNCIONARIOS', p.id);
    var obraId = texto_(p.obra_id, 64) || texto_(op.obra_id, 64);
    if (!obraId) throw erro_('VALIDACAO', 'Informe a obra do funcionário.');
    var obra = Repo.porId('OBRAS', obraId);
    if (!obra) throw erro_('VALIDACAO', 'Obra inválida.');
    ferrExigir_(ctx, obraId, 'ferr.cadastrar');
    if (existente && existente.obra_id !== obraId) ferrExigir_(ctx, existente.obra_id, 'ferr.cadastrar');
    var campos = Ferr.camposFuncionario_(p);
    campos.obra_id = obraId;
    if (existente) {
      var abertos = Repo.filtrar('EMPRESTIMOS', function (e) { return e.aberto && e.funcionario_id === existente.id; }).length;
      if (abertos && (!campos.ativo || existente.obra_id !== obraId)) {
        throw erro_('VALIDACAO', existente.nome + ' está com ' + abertos + ' equipamento(s). Registre a devolução antes de desativar ou mudar de obra.');
      }
      if (campos.cpf === '' && existente.cpf) campos.cpf = existente.cpf; // CPF mascarado na tela não apaga o original
    }
    var res = salvarRegistro_(ctx, op, 'FUNCIONARIOS', campos);
    auditarAlteracao_(ctx, op, 'FUNCIONARIOS', res, 'FUNCIONARIO_CRIADO', 'FUNCIONARIO_ALTERADO');
    return { entidade: 'FUNCIONARIOS', registro: res.depois };
  },

  /** Valida os campos de um funcionário (usado também pela importação). */
  camposFuncionario_: function (p) {
    var terceirizado = bool_(p.terceirizado, false);
    var cpf = texto_(p.cpf, 20).replace(/\D/g, '');
    var cpfMascarado = /\*/.test(String(p.cpf || ''));
    if (cpfMascarado) cpf = '';
    else if (!cpf) throw erro_('VALIDACAO', 'CPF obrigatório.');
    else if (!cpfValido_(cpf)) throw erro_('VALIDACAO', 'CPF inválido: ' + p.cpf + '.');
    var matricula = texto_(p.matricula, 30);
    if (!matricula && !terceirizado) throw erro_('VALIDACAO', 'Matrícula obrigatória para funcionário próprio.');
    var empresa = texto_(p.empresa, 120);
    if (terceirizado && !empresa) throw erro_('VALIDACAO', 'Informe a empresa terceirizada.');
    var email = texto_(p.email, 200);
    if (email) email = emailNormalizado_(email);
    return {
      matricula: matricula, nome: exigirTexto_(p.nome, 'nome', 120), cpf: cpf, funcao: exigirTexto_(p.funcao, 'função', 80),
      terceirizado: terceirizado, empresa: terceirizado ? empresa : '', equipe: texto_(p.equipe, 80), telefone: texto_(p.telefone, 30),
      email: email, observacoes: texto_(p.observacoes, 500), ativo: bool_(p.ativo, true)
    };
  },

  salvarEquipamento: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.cadastrar');
    var p = op.payload || {};
    var existente = Repo.porId('EQUIPAMENTOS', p.id);
    if (existente && existente.obra_id !== obra.id) throw erro_('VALIDACAO', 'Este equipamento pertence a outra obra. Use a transferência.');
    var campos = Ferr.camposEquipamento_(p, obra.id);
    var lacre = ferrNormalizarLacre_(p.lacre_numero);
    if (existente) {
      if (lacre && lacre !== ferrNormalizarLacre_(existente.lacre_numero)) throw erro_('VALIDACAO', 'Para trocar o lacre use "Trocar lacre" (somente Administrador).');
      if (!campos.ativo && existente.situacao === 'EM_USO') throw erro_('VALIDACAO', 'Equipamento em uso não pode ser desativado.');
      if (campos.locado !== existente.locado && existente.situacao === 'EM_USO') throw erro_('VALIDACAO', 'Não altere "locado" com o equipamento em uso.');
    } else {
      campos.situacao = 'DISPONIVEL';
      if (lacre && !campos.locado) {
        if (Repo.filtrar('LACRES', function (l) { return ferrNormalizarLacre_(l.numero) === lacre && (l.situacao !== 'DISPONIVEL' || l.equipamento_id); }).length) {
          throw erro_('VALIDACAO', 'O lacre ' + lacre + ' já está em uso ou foi encerrado.');
        }
        campos.lacre_numero = lacre;
      }
    }
    campos.obra_id = obra.id;
    var res = salvarRegistro_(ctx, op, 'EQUIPAMENTOS', campos);
    var ent = {};
    if (!existente && campos.lacre_numero) {
      var est = Repo.filtrar('LACRES', function (l) { return ferrNormalizarLacre_(l.numero) === lacre; })[0];
      if (est) ferrAcumular_(ent, 'LACRES', ferrAtualizar_(ctx, op, 'LACRES', est.id, { equipamento_id: res.depois.id, situacao: 'EM_USO', aplicado_em: agoraIso_(), aplicado_por: ctx.usuario.id }));
      else ferrAcumular_(ent, 'LACRES', ferrInserir_(ctx, op, 'LACRES', { obra_id: obra.id, numero: lacre, equipamento_id: res.depois.id, situacao: 'EM_USO',
        aplicado_em: agoraIso_(), aplicado_por: ctx.usuario.id, motivo: 'Cadastro do equipamento' }));
    }
    if (!existente) {
      ferrMov_(ctx, op, { obra_id: obra.id, tipo: 'CADASTRO', equipamento_id: res.depois.id, lacre_numero: res.depois.lacre_numero,
        situacao_nova: 'DISPONIVEL', detalhes: { codigo: res.depois.codigo, descricao: res.depois.descricao } });
    }
    auditarAlteracao_(ctx, op, 'EQUIPAMENTOS', res, 'EQUIPAMENTO_CRIADO', 'EQUIPAMENTO_ALTERADO');
    return { entidade: 'EQUIPAMENTOS', registro: res.depois, entidades: ent };
  },

  camposEquipamento_: function (p, obraId) {
    var cat = Repo.porId('CATEGORIAS', texto_(p.categoria_id, 64));
    if (!cat || !cat.ativo) throw erro_('VALIDACAO', 'Selecione a categoria.');
    var loc = Repo.porId('LOCALIZACOES', texto_(p.localizacao_id, 64));
    if (!loc || loc.obra_id !== obraId || !loc.ativo) throw erro_('VALIDACAO', 'Selecione a localização (obrigatória).');
    var locado = bool_(p.locado, false);
    var patrimonio = texto_(p.patrimonio, 40).toUpperCase();
    if (locado && !patrimonio) throw erro_('VALIDACAO', 'Máquina locada precisa do número de patrimônio.');
    var locadora = texto_(p.locadora_id, 64);
    if (locadora && !Repo.porId('FORNECEDORES', locadora)) throw erro_('VALIDACAO', 'Locadora inválida.');
    var prazoTipo = texto_(p.prazo_tipo, 20).toUpperCase();
    if (prazoTipo && FERR_PRAZOS.indexOf(prazoTipo) < 0) throw erro_('VALIDACAO', 'Tipo de prazo inválido.');
    var prazoDias = prazoTipo === 'DIAS' ? ferrNum_(p.prazo_dias, 'Dias de prazo', 1, 365) : 0;
    if (prazoTipo === 'DIAS' && !prazoDias) throw erro_('VALIDACAO', 'Informe a quantidade de dias do prazo.');
    var valor = p.valor === '' || p.valor === undefined || p.valor === null ? '' : Number(String(p.valor).replace(',', '.'));
    if (valor !== '' && (isNaN(valor) || valor < 0)) throw erro_('VALIDACAO', 'Valor inválido.');
    var itens = Array.isArray(p.itens_maleta) ? p.itens_maleta.map(function (x) { return texto_(x, 80); }).filter(function (x) { return x; }) : [];
    if (itens.length > 60) throw erro_('VALIDACAO', 'Máximo de 60 itens na maleta.');
    var foto = texto_(p.foto_arquivo_id, 64);
    return {
      codigo: exigirTexto_(p.codigo, 'código', 30).toUpperCase(), descricao: exigirTexto_(p.descricao, 'descrição', 150), categoria_id: cat.id,
      marca: texto_(p.marca, 60), modelo: texto_(p.modelo, 60), numero_serie: texto_(p.numero_serie, 60), patrimonio: patrimonio, locado: locado,
      locadora_id: locado ? locadora : '', valor: valor, localizacao_id: loc.id, eletrica: bool_(p.eletrica, !!cat.eletrica),
      prazo_tipo: prazoTipo, prazo_dias: prazoDias, itens_maleta: itens.length ? itens : null, foto_arquivo_id: foto,
      observacoes: texto_(p.observacoes, 500), ativo: bool_(p.ativo, true)
    };
  },

  salvarCategoria: function (ctx, op) {
    ferrExigir_(ctx, '', 'ferr.cadastrar');
    var p = op.payload || {};
    var tipo = texto_(p.prazo_tipo, 20).toUpperCase() || 'HORA17';
    if (FERR_PRAZOS.indexOf(tipo) < 0) throw erro_('VALIDACAO', 'Tipo de prazo inválido.');
    var dias = tipo === 'DIAS' ? ferrNum_(p.prazo_dias, 'Dias de prazo', 1, 365) : 0;
    if (tipo === 'DIAS' && !dias) throw erro_('VALIDACAO', 'Informe a quantidade de dias do prazo.');
    var res = salvarRegistro_(ctx, op, 'CATEGORIAS', { obra_id: '', nome: exigirTexto_(p.nome, 'nome', 80), eletrica: bool_(p.eletrica, false),
      maleta: bool_(p.maleta, false), prazo_tipo: tipo, prazo_dias: dias, descricao: texto_(p.descricao, 300), ativo: bool_(p.ativo, true) });
    auditarAlteracao_(ctx, op, 'CATEGORIAS', res, 'CATEGORIA_CRIADA', 'CATEGORIA_ALTERADA');
    return { entidade: 'CATEGORIAS', registro: res.depois };
  },

  salvarLocalizacao: function (ctx, op) {
    var obra = ferrObra_(ctx, op);
    ferrExigir_(ctx, obra.id, 'ferr.cadastrar');
    var p = op.payload || {};
    var ativo = bool_(p.ativo, true);
    var existente = Repo.porId('LOCALIZACOES', p.id);
    if (existente && existente.obra_id !== obra.id) throw erro_('VALIDACAO', 'Localização de outra obra.');
    if (existente && !ativo) {
      var n = Repo.filtrar('EQUIPAMENTOS', function (e) { return e.ativo && e.localizacao_id === existente.id; }).length;
      if (n) throw erro_('VALIDACAO', 'Há ' + n + ' equipamento(s) nesta localização. Transfira-os antes de desativar.');
    }
    var res = salvarRegistro_(ctx, op, 'LOCALIZACOES', { obra_id: obra.id, nome: exigirTexto_(p.nome, 'nome', 80), tipo: texto_(p.tipo, 40),
      responsavel: texto_(p.responsavel, 120), padrao: bool_(p.padrao, false), ativo: ativo });
    var ent = {};
    if (res.depois.padrao) {
      Repo.filtrar('LOCALIZACOES', function (l) { return l.obra_id === obra.id && l.padrao && l.id !== res.depois.id; }).forEach(function (l) {
        ferrAcumular_(ent, 'LOCALIZACOES', ferrAtualizar_(ctx, op, 'LOCALIZACOES', l.id, { padrao: false }));
      });
    }
    auditarAlteracao_(ctx, op, 'LOCALIZACOES', res, 'LOCALIZACAO_CRIADA', 'LOCALIZACAO_ALTERADA');
    return { entidade: 'LOCALIZACOES', registro: res.depois, entidades: ent };
  },

  salvarFornecedor: function (ctx, op) {
    ferrExigir_(ctx, '', 'ferr.cadastrar');
    var p = op.payload || {};
    var cnpj = texto_(p.cnpj, 20).replace(/\D/g, '');
    if (cnpj && cnpj.length !== 14) throw erro_('VALIDACAO', 'CNPJ deve ter 14 dígitos.');
    var email = texto_(p.email, 200);
    if (email) email = emailNormalizado_(email);
    var res = salvarRegistro_(ctx, op, 'FORNECEDORES', { obra_id: '', nome: exigirTexto_(p.nome, 'nome', 120), cnpj: cnpj, tipo: texto_(p.tipo, 40),
      contato: texto_(p.contato, 120), telefone: texto_(p.telefone, 30), email: email, ativo: bool_(p.ativo, true) });
    auditarAlteracao_(ctx, op, 'FORNECEDORES', res, 'FORNECEDOR_CRIADO', 'FORNECEDOR_ALTERADO');
    return { entidade: 'FORNECEDORES', registro: res.depois };
  },

  /* ============================== CARGA PARA O APARELHO ============================== */
  carga: function (ctx, desde, res) {
    try { ferrExigirModulo_(); } catch (e) { return; }
    var obras = Perms.obrasDoUsuario(ctx).filter(function (o) { return ferrTem_(ctx, o, 'ferr.consultar'); });
    if (!obras.length) return;
    var noEscopo = function (r) { return obras.indexOf(r.obra_id) >= 0; };
    var novo = function (tab) { var d = desde[tab] || ''; return function (r) { return !d || r.alterado_em > d; }; };
    var limite30 = new Date(Date.now() - 30 * 86400000).toISOString();
    var ent = res.entidades;
    ent.CATEGORIAS = Repo.filtrar('CATEGORIAS', novo('CATEGORIAS'));
    ent.FORNECEDORES = Repo.filtrar('FORNECEDORES', novo('FORNECEDORES'));
    ent.LOCALIZACOES = Repo.filtrar('LOCALIZACOES', function (r) { return novo('LOCALIZACOES')(r) && noEscopo(r); });
    var dEq = desde.EQUIPAMENTOS || '';
    var saidas = {}; // equipamentos que saíram das minhas obras (o aparelho precisa saber para tirá-los da lista)
    if (dEq) {
      Repo.filtrar('MOVIMENTACOES', function (m) {
        return m.tipo === 'TRANSFERENCIA_RECEBIMENTO' && m.data_hora > dEq && m.detalhes && obras.indexOf(m.detalhes.obra_origem_id) >= 0;
      }).forEach(function (m) { saidas[m.equipamento_id] = true; });
    }
    ent.EQUIPAMENTOS = Repo.filtrar('EQUIPAMENTOS', function (r) {
      return novo('EQUIPAMENTOS')(r) && (noEscopo(r) || saidas[r.id] || obras.indexOf(r.obra_destino_id) >= 0);
    });
    ent.LACRES = Repo.filtrar('LACRES', function (r) { return novo('LACRES')(r) && noEscopo(r); });
    var recente = function (tab, aberto) {
      var d = desde[tab] || '';
      return function (r) { return noEscopo(r) && (d ? r.alterado_em > d : (aberto(r) || r.alterado_em > limite30)); };
    };
    ent.EMPRESTIMOS = Repo.filtrar('EMPRESTIMOS', recente('EMPRESTIMOS', function (r) { return r.aberto; }));
    ent.PENDENCIAS = Repo.filtrar('PENDENCIAS', recente('PENDENCIAS', function (r) { return !r.resolvida; }));
    ent.MANUTENCOES = Repo.filtrar('MANUTENCOES', recente('MANUTENCOES', function (r) { return r.aberta; }));
    ent.SOLICITACOES = Repo.filtrar('SOLICITACOES', recente('SOLICITACOES', function (r) { return r.status === 'PENDENTE'; }));
    var verCpf = function (obraId) { return ferrTem_(ctx, obraId, 'ferr.cadastrar'); };
    ent.FUNCIONARIOS = Repo.filtrar('FUNCIONARIOS', function (r) { return novo('FUNCIONARIOS')(r) && noEscopo(r); }).map(function (f) {
      if (!verCpf(f.obra_id)) f.cpf = ferrMascararCpf_(f.cpf);
      return f;
    });
  }
};

/* ============================== registro no núcleo ============================== */
var MODULO_FERRAMENTARIA = {
  operacoes: {
    'ferr.liberar': Ferr.liberar,
    'ferr.devolver': Ferr.devolver,
    'ferr.manutencao.enviar': Ferr.manutencaoEnviar,
    'ferr.manutencao.atualizar': Ferr.manutencaoAtualizar,
    'ferr.manutencao.concluir': Ferr.manutencaoConcluir,
    'ferr.transferir': Ferr.transferir,
    'ferr.receber': Ferr.receber,
    'ferr.estornar': Ferr.estornar,
    'ferr.solicitacao.decidir': Ferr.decidirSolicitacao,
    'ferr.prazo.alterar': Ferr.alterarPrazo,
    'ferr.ajuste': Ferr.ajustar,
    'ferr.pendencia.resolver': Ferr.resolverPendencia,
    'ferr.lacre.trocar': Ferr.trocarLacre,
    'ferr.lacres.cadastrar': Ferr.cadastrarLacres,
    'ferr.funcionario.salvar': Ferr.salvarFuncionario,
    'ferr.equipamento.salvar': Ferr.salvarEquipamento,
    'ferr.categoria.salvar': Ferr.salvarCategoria,
    'ferr.localizacao.salvar': Ferr.salvarLocalizacao,
    'ferr.fornecedor.salvar': Ferr.salvarFornecedor
  },
  acoes: {}, // FERR_ACOES, definido em FerrServicos.gs (ligado em modulosBackend_)
  carga: Ferr.carga
};

/** Módulos de back-end instalados (lidos em tempo de execução). */
function modulosBackend_() {
  var m = [];
  if (typeof MODULO_FERRAMENTARIA !== 'undefined') {
    MODULO_FERRAMENTARIA.acoes = typeof FERR_ACOES !== 'undefined' ? FERR_ACOES : {};
    m.push(MODULO_FERRAMENTARIA);
  }
  if (typeof MODULO_REOBRA !== 'undefined') {
    MODULO_REOBRA.acoes = typeof REOBRA_ACOES !== 'undefined' ? REOBRA_ACOES : {};
    m.push(MODULO_REOBRA);
  }
  return m;
}
