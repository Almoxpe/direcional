/**
 * Admin.gs — cadastros gerais (obras, usuários, vínculos, módulos, parâmetros)
 * e carga de dados para o aparelho.
 *
 * Alterações de cadastro chegam como OPERAÇÕES da fila de sincronização
 * (ver Sync.gs), para funcionarem também offline. Cada handler recebe
 * (ctx, op) e devolve { entidade, registro }.
 */

function auditarAlteracao_(ctx, op, entidade, res, acaoCriar, acaoAlterar) {
  Audit.registrar(ctx, {
    acao: res.antes ? acaoAlterar : acaoCriar,
    entidade: entidade, entidade_id: res.depois.id, obra_id: res.depois.obra_id || op.obra_id || '',
    antes: res.antes, depois: res.depois, idempotency_key: op.idempotency_key, data_hora_local: op.criado_local_em
  });
}

/** Cria (se o id não existe) ou atualiza (com controle de versão) um registro. */
function salvarRegistro_(ctx, op, tabela, campos) {
  var existente = Repo.porId(tabela, op.payload.id);
  if (!existente) {
    var novo = copiar_(campos);
    novo.id = exigirTexto_(op.payload.id, 'id', 64);
    novo.usuario_id = ctx.usuario.id;
    novo.alterado_por = ctx.usuario.id;
    novo.criado_local_em = op.criado_local_em || '';
    novo.idempotency_key = op.idempotency_key;
    var reg = Repo.inserir(tabela, novo);
    return { antes: null, depois: reg };
  }
  if (op.versao_base === undefined || op.versao_base === null) {
    throw erro_('VALIDACAO', 'Alteração sem versão de referência.');
  }
  var mud = copiar_(campos);
  mud.alterado_por = ctx.usuario.id;
  mud.idempotency_key = op.idempotency_key;
  return Repo.atualizar(tabela, existente.id, mud, op.versao_base);
}

function bool_(v, padrao) {
  if (v === undefined || v === null || v === '') return padrao;
  return v === true || v === 'true' || v === 'TRUE';
}

var Admin = {
  /* ---------- OBRAS ---------- */
  salvarObra: function (ctx, op) {
    Perms.exigir(ctx, 'obras.editar');
    var p = op.payload;
    var codigo = exigirTexto_(p.codigo, 'código', 20).toUpperCase();
    if (!/^[A-Z0-9\-]{2,20}$/.test(codigo)) throw erro_('VALIDACAO', 'Código da obra: use letras e números (ex. 747C).');
    var campos = {
      codigo: codigo, nome: texto_(p.nome, 120), cidade: texto_(p.cidade, 80), uf: texto_(p.uf, 2).toUpperCase(),
      regional: texto_(p.regional, 40) || 'PE', observacoes: texto_(p.observacoes, 500), ativo: bool_(p.ativo, true)
    };
    campos.obra_id = op.payload.id; // obra_id da própria obra = seu id (separação lógica por obra)
    var res = salvarRegistro_(ctx, op, 'OBRAS', campos);
    if (!res.antes && typeof ferrGarantirLocalizacaoPadrao_ === 'function') ferrGarantirLocalizacaoPadrao_(res.depois.id);
    auditarAlteracao_(ctx, op, 'OBRAS', res, 'OBRA_CRIADA', 'OBRA_ALTERADA');
    return { entidade: 'OBRAS', registro: res.depois };
  },

  /* ---------- USUÁRIOS ---------- */
  salvarUsuario: function (ctx, op) {
    Perms.exigir(ctx, 'usuarios.editar');
    var p = op.payload;
    var email = emailNormalizado_(p.email);
    if (!Auth.emailPermitido_(email)) throw erro_('VALIDACAO', 'E-mail fora do domínio corporativo permitido.');
    var perfil = Repo.porId('PERFIS', p.perfil_id);
    if (!perfil || !perfil.ativo) throw erro_('VALIDACAO', 'Perfil inválido.');
    var campos = { email: email, nome: exigirTexto_(p.nome, 'nome', 120), perfil_id: perfil.id, ativo: bool_(p.ativo, true) };
    var existente = Repo.porId('USUARIOS', p.id);
    if (existente && existente.id === ctx.usuario.id && (!campos.ativo || campos.perfil_id !== existente.perfil_id)) {
      throw erro_('VALIDACAO', 'Você não pode desativar nem trocar o próprio perfil.');
    }
    if (!existente) { campos.tentativas = 0; campos.pin_trocar = true; }
    var res = salvarRegistro_(ctx, op, 'USUARIOS', campos);
    if (res.antes && res.antes.ativo && !res.depois.ativo) Auth.revogarSessoes_(res.depois.id);
    if (res.antes && res.antes.perfil_id !== res.depois.perfil_id) Auth.revogarSessoes_(res.depois.id);
    auditarAlteracao_(ctx, op, 'USUARIOS', res, 'USUARIO_CRIADO', 'USUARIO_ALTERADO');
    return { entidade: 'USUARIOS', registro: Auth.usuarioPublico_(res.depois) };
  },

  /* ---------- VÍNCULO USUÁRIO × OBRA ---------- */
  salvarVinculo: function (ctx, op) {
    Perms.exigir(ctx, 'usuarios.editar');
    var p = op.payload;
    var u = Repo.porId('USUARIOS', p.usuario_ref);
    var o = Repo.porId('OBRAS', p.obra_ref);
    if (!u) throw erro_('VALIDACAO', 'Usuário inexistente.');
    if (!o) throw erro_('VALIDACAO', 'Obra inexistente.');
    Perms.exigirObra(ctx, o.id);
    if (p.perfil_id && !Repo.porId('PERFIS', p.perfil_id)) throw erro_('VALIDACAO', 'Perfil inválido.');
    var ativo = bool_(p.ativo, true);
    var dup = Repo.filtrar('USUARIO_OBRA', function (v) {
      return v.ativo && v.id !== p.id && v.usuario_ref === u.id && v.obra_ref === o.id;
    });
    if (ativo && dup.length) throw erro_('VALIDACAO', 'Este usuário já está vinculado a esta obra.');
    var campos = { usuario_ref: u.id, obra_ref: o.id, obra_id: o.id, perfil_id: texto_(p.perfil_id, 64), ativo: ativo };
    if (!Repo.porId('USUARIO_OBRA', p.id)) { campos.concedido_por = ctx.usuario.id; campos.concedido_em = agoraIso_(); }
    var res = salvarRegistro_(ctx, op, 'USUARIO_OBRA', campos);
    auditarAlteracao_(ctx, op, 'USUARIO_OBRA', res, 'ACESSO_CONCEDIDO', 'ACESSO_ALTERADO');
    return { entidade: 'USUARIO_OBRA', registro: res.depois };
  },

  /* ---------- MÓDULOS ---------- */
  salvarModulo: function (ctx, op) {
    Perms.exigir(ctx, 'modulos.editar');
    var atual = Repo.porId('MODULOS', op.payload.id);
    if (!atual) throw erro_('NAO_ENCONTRADO', 'Módulo não encontrado.');
    var res = salvarRegistro_(ctx, op, 'MODULOS', { ativo: bool_(op.payload.ativo, atual.ativo) });
    auditarAlteracao_(ctx, op, 'MODULOS', res, 'MODULO_ALTERADO', 'MODULO_ALTERADO');
    return { entidade: 'MODULOS', registro: res.depois };
  },

  /* ---------- PARÂMETROS ---------- */
  salvarParametro: function (ctx, op) {
    Perms.exigir(ctx, 'parametros.editar');
    var atual = Repo.porId('PARAMETROS', op.payload.id);
    if (!atual) throw erro_('NAO_ENCONTRADO', 'Parâmetro não encontrado.');
    var valor = texto_(op.payload.valor, 500);
    var validar = VALIDACAO_PARAMETROS[atual.chave];
    if (validar) validar(valor);
    var res = salvarRegistro_(ctx, op, 'PARAMETROS', { valor: valor });
    auditarAlteracao_(ctx, op, 'PARAMETROS', res, 'PARAMETRO_ALTERADO', 'PARAMETRO_ALTERADO');
    return { entidade: 'PARAMETROS', registro: res.depois };
  },

  /** Registro, na auditoria, do descarte de uma operação em conflito feito no aparelho. */
  registrarDescarte: function (ctx, op) {
    var p = op.payload || {};
    Audit.registrar(ctx, {
      acao: 'SYNC_DESCARTE', entidade: texto_(p.entidade, 40), entidade_id: texto_(p.entidade_id, 64),
      obra_id: op.obra_id, depois: p.operacao_descartada || null, idempotency_key: op.idempotency_key,
      data_hora_local: op.criado_local_em, detalhe: 'Operação em conflito descartada pelo usuário'
    });
    return { entidade: null, registro: null };
  },

  /* ---------- CARGA DE DADOS PARA O APARELHO ---------- */
  carregar: function (ctx, dados) {
    Perms.exigir(ctx, 'app.acessar');
    var desde = (dados && dados.desde) || {};
    var obras = Perms.obrasDoUsuario(ctx);
    var regional = Perms.ehRegional(ctx);
    var novo = function (tab) { var d = desde[tab] || ''; return function (r) { return !d || r.alterado_em > d; }; };
    var res = { servidor_agora: agoraIso_(), entidades: {}, obras_permitidas: obras };

    res.entidades.OBRAS = Repo.filtrar('OBRAS', function (o) {
      return novo('OBRAS')(o) && (Perms.tem(ctx, 'obras.editar') || (o.ativo && obras.indexOf(o.id) >= 0));
    });
    res.entidades.MODULOS = Repo.filtrar('MODULOS', novo('MODULOS'));
    res.entidades.PERFIS = Repo.filtrar('PERFIS', novo('PERFIS'));
    res.entidades.PARAMETROS = Repo.filtrar('PARAMETROS', function (p) {
      return novo('PARAMETROS')(p) && (p.publico || Perms.tem(ctx, 'parametros.editar'));
    });
    if (Perms.tem(ctx, 'usuarios.ver')) {
      var vinc = Repo.filtrar('USUARIO_OBRA', function (v) { return regional || obras.indexOf(v.obra_ref) >= 0; });
      var visiveis = vinc.map(function (v) { return v.usuario_ref; });
      res.entidades.USUARIO_OBRA = vinc.filter(novo('USUARIO_OBRA'));
      res.entidades.USUARIOS = Repo.filtrar('USUARIOS', function (u) {
        return novo('USUARIOS')(u) && (regional || visiveis.indexOf(u.id) >= 0 || u.id === ctx.usuario.id);
      }).map(Auth.usuarioPublico_);
    }
    var mods = typeof modulosBackend_ === 'function' ? modulosBackend_() : [];
    mods.forEach(function (m) { if (m.carga) m.carga(ctx, desde, res); });
    return res;
  },

  removerDemo: function (ctx) {
    Perms.exigir(ctx, 'demo.remover');
    var total = {};
    ['USUARIO_OBRA', 'USUARIOS', 'OBRAS'].forEach(function (t) { total[t] = Repo.removerDemo(t); });
    Audit.registrar(ctx, { acao: 'DEMO_REMOVIDO', detalhe: JSON.stringify(total) });
    return total;
  }
};

/** Regras de validação dos parâmetros conhecidos. */
var VALIDACAO_PARAMETROS = {
  SESSAO_HORAS: function (v) { var n = Number(v); if (!(n >= 1 && n <= 24)) throw erro_('VALIDACAO', 'Sessão: entre 1 e 24 horas.'); },
  SESSAO_RENOVAR_HORAS: function (v) { var n = Number(v); if (!(n >= 0.5 && n <= 12)) throw erro_('VALIDACAO', 'Renovação: entre 0,5 e 12 horas.'); },
  LOGIN_MAX_TENTATIVAS: function (v) { var n = Number(v); if (!(n >= 3 && n <= 10)) throw erro_('VALIDACAO', 'Tentativas: entre 3 e 10.'); },
  LOGIN_BLOQUEIO_MINUTOS: function (v) { var n = Number(v); if (!(n >= 1 && n <= 1440)) throw erro_('VALIDACAO', 'Bloqueio: entre 1 e 1440 minutos.'); },
  DOMINIOS_EMAIL: function (v) { if (!/^[a-z0-9.\-]+(\s*,\s*[a-z0-9.\-]+)*$/i.test(v)) throw erro_('VALIDACAO', 'Informe domínios separados por vírgula.'); },
  EMAILS_EXCECAO: function (v) {
    if (!v) return;
    v.split(/[,;\s]+/).filter(function (x) { return x; }).forEach(function (x) { emailNormalizado_(x); });
  },
  FERR_EMAILS_COPIA: function (v) {
    if (!v) return;
    v.split(/[,;\s]+/).filter(function (x) { return x; }).forEach(function (x) { emailNormalizado_(x); });
  },
  FERR_LGPD_VERSAO: function (v) { if (!/^[0-9A-Za-z.\-]{1,10}$/.test(v)) throw erro_('VALIDACAO', 'Versão: até 10 letras/números.'); },
  FERR_FOTO_MAX_PX: function (v) { var n = Number(v); if (!(n >= 640 && n <= 2560)) throw erro_('VALIDACAO', 'Entre 640 e 2560 pixels.'); },
  APP_URL: function (v) { if (v && !/^https:\/\/[^\s]+$/.test(v)) throw erro_('VALIDACAO', 'Informe um endereço começando com https://'); },
  REOBRA_PRAZO_BUILD_HORAS: function (v) { var n = Number(v); if (!(n >= 8 && n <= 240 && Math.floor(n) === n)) throw erro_('VALIDACAO', 'Prazo: entre 8 e 240 horas úteis.'); },
  REOBRA_FERIADOS_NACIONAIS: function (v) { if (['SIM', 'NAO'].indexOf(String(v).toUpperCase()) < 0) throw erro_('VALIDACAO', 'Use SIM ou NAO.'); },
  REOBRA_UNIDADES: function (v) {
    var l = String(v).split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
    if (!l.length || l.some(function (x) { return x.length > 10; })) throw erro_('VALIDACAO', 'Informe as unidades separadas por vírgula (até 10 caracteres cada).');
  },
  REOBRA_LINK_BUILD: function (v) { if (v && !/^https:\/\/[^\s]+$/.test(v)) throw erro_('VALIDACAO', 'Informe um endereço começando com https://'); },
  REOBRA_EMAILS_COPIA: function (v) {
    if (!v) return;
    v.split(/[,;\s]+/).filter(function (x) { return x; }).forEach(function (x) { emailNormalizado_(x); });
  },
  PRAZO_DEVOLUCAO_PADRAO: function (v) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw erro_('VALIDACAO', 'Use o formato HH:MM.'); }
};
