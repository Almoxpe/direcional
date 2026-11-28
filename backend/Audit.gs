/**
 * Audit.gs — registro imutável de logins, alterações e operações.
 * A aba AUDITORIA só recebe inclusões. Não existe função de alteração ou exclusão.
 */

var Audit = {
  /**
   * @param {Object} ctx  contexto da requisição (pode ser null em login sem sessão)
   * @param {Object} ev   {acao, entidade, entidade_id, obra_id, antes, depois, detalhe, idempotency_key, data_hora_local, usuario_id, usuario_email}
   */
  registrar: function (ctx, ev) {
    var usuario = ctx && ctx.usuario;
    return Repo.inserir('AUDITORIA', {
      id: uuid_(),
      data_hora: agoraIso_(),
      data_hora_local: ev.data_hora_local || '',
      usuario_id: ev.usuario_id || (usuario ? usuario.id : ''),
      usuario_email: ev.usuario_email || (usuario ? usuario.email : ''),
      obra_id: ev.obra_id || '',
      acao: ev.acao,
      entidade: ev.entidade || '',
      entidade_id: ev.entidade_id || '',
      antes: Audit.semPrivados_(ev.entidade, ev.antes),
      depois: Audit.semPrivados_(ev.entidade, ev.depois),
      dispositivo_id: ev.dispositivo_id || (ctx ? ctx.dispositivoId : '') || '',
      idempotency_key: ev.idempotency_key || '',
      detalhe: ev.detalhe || ''
    });
  },

  /** Remove campos sensíveis (hash de PIN, token) antes de gravar na auditoria. */
  semPrivados_: function (entidade, obj) {
    if (!obj) return null;
    var def = SCHEMA[entidade];
    var c = copiar_(obj);
    if (def && def.privadas) def.privadas.forEach(function (k) { if (k in c) c[k] = '***'; });
    return c;
  },

  /** Consulta paginada (mais recentes primeiro). */
  listar: function (ctx, filtros) {
    Perms.exigir(ctx, 'auditoria.ver');
    filtros = filtros || {};
    var pagina = Math.max(1, Number(filtros.pagina) || 1);
    var tamanho = Math.min(100, Math.max(10, Number(filtros.tamanho) || 50));
    var obrasPermitidas = Perms.obrasDoUsuario(ctx);
    var regional = Perms.ehRegional(ctx);
    var de = filtros.de ? String(filtros.de) : '';
    var ate = filtros.ate ? String(filtros.ate) : '';
    var fn = function (l) {
      if (!regional && l.obra_id && obrasPermitidas.indexOf(l.obra_id) < 0) return false;
      if (filtros.obra_id && l.obra_id !== filtros.obra_id) return false;
      if (filtros.usuario && l.usuario_email.indexOf(String(filtros.usuario).toLowerCase()) < 0) return false;
      if (filtros.acao && l.acao !== filtros.acao) return false;
      if (de && l.data_hora < de) return false;
      if (ate && l.data_hora > ate + 'T23:59:59.999Z') return false;
      return true;
    };
    return Repo.paginarDesc('AUDITORIA', fn, pagina, tamanho);
  }
};
