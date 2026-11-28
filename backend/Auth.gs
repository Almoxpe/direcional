/**
 * Auth.gs — login por e-mail corporativo + PIN, bloqueio, sessões.
 *
 * PIN: nunca armazenado em texto. Hash = SHA-256 iterado com salt por usuário
 * e "pepper" secreto guardado nas Propriedades do Script (fora da planilha).
 * Sessão: token aleatório entregue ao aparelho; na planilha fica só o hash dele.
 */

var PIN_ITERACOES = 1000;

var Param = {
  /** Lê um parâmetro global (aba PARAMETROS, escopo GLOBAL). */
  get: function (chave, padrao) {
    var p = Repo.filtrar('PARAMETROS', function (x) { return x.ativo && x.chave === chave && x.escopo === 'GLOBAL'; })[0];
    return p && p.valor !== '' ? p.valor : padrao;
  },
  num: function (chave, padrao) {
    var v = Number(Param.get(chave, padrao));
    return isNaN(v) ? padrao : v;
  },
  lista: function (chave) {
    return String(Param.get(chave, '')).split(/[,;\s]+/).map(function (s) { return s.trim().toLowerCase(); })
      .filter(function (s) { return s; });
  }
};

var Auth = {
  pepper_: function () {
    var p = PropertiesService.getScriptProperties().getProperty('PEPPER');
    if (!p) throw erro_('INTERNO', 'PEPPER não configurado. Execute instalar().');
    return p;
  },

  hashPin_: function (pin, salt) {
    var pepper = Auth.pepper_();
    var h = sha256Hex_(salt + ':' + pin + ':' + pepper);
    for (var i = 0; i < PIN_ITERACOES; i++) h = sha256Hex_(h + salt);
    return h;
  },

  /** Compara em tempo constante. */
  iguais_: function (a, b) {
    if (a.length !== b.length) return false;
    var r = 0;
    for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return r === 0;
  },

  validarFormatoPin_: function (pin) {
    var s = String(pin || '');
    if (!/^\d{6}$/.test(s)) throw erro_('VALIDACAO', 'O PIN deve ter exatamente 6 números.');
    if (/^(\d)\1{5}$/.test(s)) throw erro_('VALIDACAO', 'O PIN não pode ter todos os números iguais.');
    if ('0123456789'.indexOf(s) >= 0 || '9876543210'.indexOf(s) >= 0) throw erro_('VALIDACAO', 'O PIN não pode ser uma sequência.');
    return s;
  },

  emailPermitido_: function (email) {
    var dominios = Param.lista('DOMINIOS_EMAIL');
    var excecoes = Param.lista('EMAILS_EXCECAO');
    if (excecoes.indexOf(email) >= 0) return true;
    if (!dominios.length) return true;
    var dom = email.split('@')[1];
    return dominios.indexOf(dom) >= 0;
  },

  /** Define o PIN (hash + salt novo) de um usuário — uso interno. */
  definirPin_: function (usuarioId, pin, trocar, ctx, versaoBase) {
    var salt = segredoAleatorio_();
    return Repo.atualizar('USUARIOS', usuarioId, {
      pin_hash: Auth.hashPin_(pin, salt), pin_salt: salt, pin_trocar: !!trocar,
      tentativas: 0, bloqueado_ate: '', alterado_por: ctx && ctx.usuario ? ctx.usuario.id : ''
    }, versaoBase);
  },

  usuarioPublico_: function (u) {
    if (!u) return null;
    var c = copiar_(u);
    (SCHEMA.USUARIOS.privadas || []).forEach(function (k) { delete c[k]; });
    c.pin_definido = !!u.pin_hash;
    return c;
  },

  login: function (dados) {
    var email = emailNormalizado_(dados.email);
    var pin = String(dados.pin || '');
    var agora = new Date();
    var falha = function (detalhe, usuario) {
      Audit.registrar(null, { acao: 'LOGIN_FALHA', entidade: 'USUARIOS', entidade_id: usuario ? usuario.id : '',
        usuario_id: usuario ? usuario.id : '', usuario_email: email, detalhe: detalhe, dispositivo_id: dados.dispositivo_id });
    };

    if (!Auth.emailPermitido_(email)) {
      falha('Domínio não permitido');
      throw erro_('CREDENCIAIS', 'Use seu e-mail corporativo.');
    }
    var u = Repo.filtrar('USUARIOS', function (x) { return x.email === email; })[0];
    if (!u || !u.ativo || !u.pin_hash) {
      falha(!u ? 'E-mail não cadastrado' : (!u.ativo ? 'Usuário inativo' : 'PIN não gerado'), u);
      throw erro_('CREDENCIAIS', CODIGOS_ERRO.CREDENCIAIS);
    }
    if (u.bloqueado_ate && new Date(u.bloqueado_ate) > agora) {
      falha('Tentativa durante bloqueio', u);
      throw erro_('BLOQUEADO', 'Acesso bloqueado por excesso de tentativas. Tente novamente após ' +
        Utilities.formatDate(new Date(u.bloqueado_ate), 'America/Recife', 'HH:mm') + '.', { bloqueado_ate: u.bloqueado_ate });
    }

    var max = Param.num('LOGIN_MAX_TENTATIVAS', 5);
    if (!Auth.iguais_(Auth.hashPin_(pin, u.pin_salt), u.pin_hash)) {
      var tent = Number(u.tentativas || 0) + 1;
      if (tent >= max) {
        var ate = new Date(agora.getTime() + Param.num('LOGIN_BLOQUEIO_MINUTOS', 10) * 60000).toISOString();
        Repo.atualizar('USUARIOS', u.id, { tentativas: 0, bloqueado_ate: ate });
        falha('PIN incorreto (' + tent + 'ª tentativa) — bloqueado', u);
        Audit.registrar(null, { acao: 'BLOQUEIO', entidade: 'USUARIOS', entidade_id: u.id, usuario_id: u.id,
          usuario_email: email, detalhe: 'Bloqueado até ' + ate, dispositivo_id: dados.dispositivo_id });
        throw erro_('BLOQUEADO', 'Acesso bloqueado por ' + Param.num('LOGIN_BLOQUEIO_MINUTOS', 10) +
          ' minutos após ' + max + ' tentativas incorretas.', { bloqueado_ate: ate });
      }
      Repo.atualizar('USUARIOS', u.id, { tentativas: tent });
      falha('PIN incorreto (' + tent + 'ª tentativa)', u);
      throw erro_('CREDENCIAIS', CODIGOS_ERRO.CREDENCIAIS + ' Restam ' + (max - tent) + ' tentativa(s).', { restantes: max - tent });
    }

    var at = Repo.atualizar('USUARIOS', u.id, { tentativas: 0, bloqueado_ate: '', ultimo_login: agora.toISOString() });
    var token = segredoAleatorio_();
    var horas = Param.num('SESSAO_HORAS', 12);
    var sessao = Repo.inserir('SESSOES', {
      token_hash: sha256Hex_(token), usuario_id: u.id, dispositivo_id: texto_(dados.dispositivo_id, 100),
      expira_em: new Date(agora.getTime() + horas * 3600000).toISOString(), renovada_em: '', revogada: false,
      agente: texto_(dados.agente, 300).slice(0, 300)
    });
    var ctx = Auth.contexto_(at.depois, sessao, dados.dispositivo_id);
    Audit.registrar(ctx, { acao: 'LOGIN_OK', entidade: 'SESSOES', entidade_id: sessao.id });
    return Auth.respostaSessao_(ctx, token);
  },

  contexto_: function (usuario, sessao, dispositivoId) {
    var perfil = Repo.porId('PERFIS', usuario.perfil_id);
    if (!perfil || !perfil.ativo) throw erro_('SEM_PERMISSAO', 'Perfil do usuário inválido ou inativo.');
    return { usuario: usuario, perfil: perfil, sessao: sessao, dispositivoId: dispositivoId || sessao.dispositivo_id };
  },

  respostaSessao_: function (ctx, token) {
    var r = {
      expira_em: ctx.sessao.expira_em,
      usuario: Auth.usuarioPublico_(ctx.usuario),
      perfil: ctx.perfil,
      obras: Perms.obrasDoUsuario(ctx),
      regional: Perms.ehRegional(ctx),
      pin_trocar: !!ctx.usuario.pin_trocar,
      servidor_agora: agoraIso_()
    };
    if (token) r.token = token;
    return r;
  },

  /** Valida o token e monta o contexto da requisição. */
  autenticar: function (token, dispositivoId) {
    if (!token) throw erro_('NAO_AUTENTICADO', CODIGOS_ERRO.NAO_AUTENTICADO);
    var h = sha256Hex_(String(token));
    var s = Repo.filtrar('SESSOES', function (x) { return x.token_hash === h; })[0];
    if (!s || s.revogada || new Date(s.expira_em) <= new Date()) throw erro_('NAO_AUTENTICADO', CODIGOS_ERRO.NAO_AUTENTICADO);
    var u = Repo.porId('USUARIOS', s.usuario_id);
    if (!u || !u.ativo) throw erro_('NAO_AUTENTICADO', 'Usuário desativado.');
    return Auth.contexto_(u, s, dispositivoId);
  },

  /** Renova a sessão quando faltar menos que RENOVAR_HORAS para expirar. */
  renovar: function (ctx) {
    var faltaH = (new Date(ctx.sessao.expira_em) - new Date()) / 3600000;
    if (faltaH < Param.num('SESSAO_RENOVAR_HORAS', 2)) {
      var novo = new Date(Date.now() + Param.num('SESSAO_HORAS', 12) * 3600000).toISOString();
      var r = Repo.atualizar('SESSOES', ctx.sessao.id, { expira_em: novo, renovada_em: agoraIso_() });
      ctx.sessao = r.depois;
      Audit.registrar(ctx, { acao: 'SESSAO_RENOVADA', entidade: 'SESSOES', entidade_id: ctx.sessao.id });
    }
    return Auth.respostaSessao_(ctx);
  },

  logout: function (ctx) {
    Repo.atualizar('SESSOES', ctx.sessao.id, { revogada: true });
    Audit.registrar(ctx, { acao: 'LOGOUT', entidade: 'SESSOES', entidade_id: ctx.sessao.id });
    return { ok: true };
  },

  trocarPin: function (ctx, dados) {
    var u = Repo.porId('USUARIOS', ctx.usuario.id);
    if (!Auth.iguais_(Auth.hashPin_(String(dados.pin_atual || ''), u.pin_salt), u.pin_hash)) {
      throw erro_('CREDENCIAIS', 'PIN atual incorreto.');
    }
    var novo = Auth.validarFormatoPin_(dados.pin_novo);
    if (novo === String(dados.pin_atual)) throw erro_('VALIDACAO', 'O novo PIN deve ser diferente do atual.');
    var r = Auth.definirPin_(u.id, novo, false, ctx);
    ctx.usuario = r.depois;
    Audit.registrar(ctx, { acao: 'PIN_ALTERADO', entidade: 'USUARIOS', entidade_id: u.id });
    return Auth.respostaSessao_(ctx);
  },

  revogarSessoes_: function (usuarioId) {
    Repo.filtrar('SESSOES', function (s) { return s.usuario_id === usuarioId && !s.revogada; }).forEach(function (s) {
      Repo.atualizar('SESSOES', s.id, { revogada: true });
    });
  },

  /** Administração: gera PIN provisório (mostrado uma única vez). */
  gerarPinProvisorio: function (ctx, dados) {
    Perms.exigir(ctx, 'usuarios.pin');
    var u = Repo.porId('USUARIOS', dados.usuario_id);
    if (!u) throw erro_('NAO_ENCONTRADO', 'Usuário não encontrado.');
    var pin;
    do { pin = pinAleatorio_(); } while (!Auth.pinValido_(pin));
    Auth.definirPin_(u.id, pin, true, ctx);
    Auth.revogarSessoes_(u.id);
    Audit.registrar(ctx, { acao: 'PIN_PROVISORIO', entidade: 'USUARIOS', entidade_id: u.id, detalhe: 'Para ' + u.email });
    return { pin: pin, usuario: Auth.usuarioPublico_(Repo.porId('USUARIOS', u.id)) };
  },

  pinValido_: function (pin) {
    try { Auth.validarFormatoPin_(pin); return true; } catch (e) { return false; }
  },

  desbloquear: function (ctx, dados) {
    Perms.exigir(ctx, 'usuarios.pin');
    var u = Repo.porId('USUARIOS', dados.usuario_id);
    if (!u) throw erro_('NAO_ENCONTRADO', 'Usuário não encontrado.');
    var r = Repo.atualizar('USUARIOS', u.id, { tentativas: 0, bloqueado_ate: '', alterado_por: ctx.usuario.id });
    Audit.registrar(ctx, { acao: 'DESBLOQUEIO', entidade: 'USUARIOS', entidade_id: u.id, detalhe: u.email });
    return { usuario: Auth.usuarioPublico_(r.depois) };
  }
};
