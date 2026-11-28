/**
 * FerrServicos.gs — Ferramentaria: fotos no Drive, dossiês, relatórios, importação,
 * termos semanais (PDF por colaborador em .zip) e alertas automáticos.
 *
 * Estas ações são chamadas diretamente (online). As gravações de negócio ficam em
 * Ferramentaria.gs e passam pela fila de sincronização.
 */

var FERR_ARQ_MAX_BYTES = 5 * 1024 * 1024;
var FERR_ARQ_TIPOS = ['FOTO_COLABORADOR', 'FOTO_EQUIPAMENTO', 'FOTO_LACRE', 'ASSINATURA', 'DOCUMENTO'];
var FERR_ARQ_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
var FERR_TEMPO_MAX_MS = 4.5 * 60 * 1000; // margem para o limite de 6 minutos do Apps Script

/* ============================== ARQUIVOS (fotos e assinaturas) ============================== */

function ferrPastaObra_(obraId, sub) {
  var props = PropertiesService.getScriptProperties();
  var chave = 'PASTA_FERR_' + obraId + '_' + sub;
  var id = props.getProperty(chave);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* recria */ } }
  var raiz = DriveApp.getFolderById(props.getProperty('PASTA_ARQUIVOS'));
  var obra = Repo.porId('OBRAS', obraId);
  var nomeObra = obra ? obra.codigo : 'SEM_OBRA';
  var pObra = ferrSubpasta_(raiz, nomeObra);
  var pFerr = ferrSubpasta_(pObra, 'Ferramentaria');
  var alvo = pFerr;
  String(sub).split('/').forEach(function (parte) { if (parte) alvo = ferrSubpasta_(alvo, parte); });
  props.setProperty(chave, alvo.getId());
  return alvo;
}

function ferrSubpasta_(pai, nome) {
  var it = pai.getFoldersByName(nome);
  return it.hasNext() ? it.next() : pai.createFolder(nome);
}

function ferrMesAtual_() {
  var l = ferrLocal_(new Date());
  return l.getUTCFullYear() + '-' + ('0' + (l.getUTCMonth() + 1)).slice(-2);
}

/** Salva um blob no Drive e registra em ARQUIVOS. */
function ferrSalvarBlob_(ctx, obraId, sub, blob, campos) {
  var file = ferrPastaObra_(obraId, sub).createFile(blob);
  var reg = { id: campos.id || uuid_(), obra_id: obraId, drive_id: file.getId(), nome: blob.getName(), mime: blob.getContentType(),
    tamanho: blob.getBytes().length, usuario_id: ctx.usuario.id, alterado_por: ctx.usuario.id };
  for (var k in campos) if (k !== 'id') reg[k] = campos[k];
  return Repo.inserir('ARQUIVOS', reg);
}

var FerrArq = {
  /** Recebe uma foto/assinatura em base64. Idempotente pelo id gerado no aparelho. */
  enviar: function (ctx, d) {
    var id = exigirTexto_(d.id, 'id', 64);
    var existente = Repo.porId('ARQUIVOS', id);
    if (existente) return { arquivo: existente, duplicado: true };
    var obraId = exigirTexto_(d.obra_id, 'obra', 64);
    ferrExigirModulo_();
    Perms.exigirObra(ctx, obraId);
    if (!ferrTem_(ctx, obraId, 'ferr.operar') && !ferrTem_(ctx, obraId, 'ferr.cadastrar')) throw erro_('SEM_PERMISSAO', CODIGOS_ERRO.SEM_PERMISSAO);
    var tipo = texto_(d.tipo, 30).toUpperCase();
    if (FERR_ARQ_TIPOS.indexOf(tipo) < 0) throw erro_('VALIDACAO', 'Tipo de arquivo inválido.');
    var mime = texto_(d.mime, 40).toLowerCase();
    if (FERR_ARQ_MIMES.indexOf(mime) < 0) throw erro_('VALIDACAO', 'Formato de imagem não aceito (use JPEG, PNG ou WebP).');
    var b64 = String(d.base64 || '').replace(/^data:[^,]*,/, '');
    if (!b64) throw erro_('VALIDACAO', 'Arquivo vazio.');
    if (b64.length > FERR_ARQ_MAX_BYTES * 1.37) throw erro_('VALIDACAO', 'Arquivo acima de 5 MB.');
    var bytes = Utilities.base64Decode(b64);
    if (bytes.length > FERR_ARQ_MAX_BYTES) throw erro_('VALIDACAO', 'Arquivo acima de 5 MB.');
    var ext = mime === 'image/png' ? 'png' : (mime === 'image/webp' ? 'webp' : 'jpg');
    var capt = texto_(d.capturado_em, 40);
    var nome = tipo.toLowerCase() + '_' + (capt || agoraIso_()).replace(/[^0-9]/g, '').slice(0, 14) + '_' + id.slice(0, 8) + '.' + ext;
    var gps = ferrCoordenadas_(d, false);
    var func = texto_(d.funcionario_id, 64), eq = texto_(d.equipamento_id, 64);
    var reg = ferrSalvarBlob_(ctx, obraId, ferrMesAtual_(), Utilities.newBlob(bytes, mime, nome), {
      id: id, tipo: tipo, funcionario_id: func, equipamento_id: eq, latitude: gps.latitude, longitude: gps.longitude,
      capturado_em: capt, criado_local_em: capt
    });
    return { arquivo: reg, duplicado: false };
  },

  /** Devolve a imagem em base64 para exibição no app (dossiê, conferência). */
  obter: function (ctx, d) {
    var a = Repo.porId('ARQUIVOS', texto_(d.id, 64));
    if (!a) throw erro_('NAO_ENCONTRADO', 'Arquivo não encontrado.');
    ferrExigir_(ctx, a.obra_id, 'ferr.consultar');
    var blob = DriveApp.getFileById(a.drive_id).getBlob();
    return { id: a.id, mime: a.mime, nome: a.nome, base64: Utilities.base64Encode(blob.getBytes()) };
  }
};

/* ============================== nomes e auxiliares ============================== */

function ferrMapa_(tabela) {
  var m = {};
  Repo.todos(tabela).forEach(function (r) { m[r.id] = r; });
  return m;
}

function ferrNomeUsuario_(mapaUsuarios, id) {
  if (id === 'SISTEMA') return 'Sistema';
  var u = mapaUsuarios[id];
  return u ? (u.nome || u.email) : '';
}

var FERR_TIPOS_MOV = {
  LIBERACAO: 'Liberação', DEVOLUCAO: 'Devolução', ENVIO_MANUTENCAO: 'Envio p/ manutenção', RETORNO_MANUTENCAO: 'Retorno da manutenção',
  TRANSFERENCIA: 'Mudança de localização', TRANSFERENCIA_ENVIO: 'Transferência (envio)', TRANSFERENCIA_RECEBIMENTO: 'Transferência (recebimento)',
  LACRE_VINCULADO: 'Lacre vinculado', LACRE_SUBSTITUIDO: 'Lacre substituído', LACRE_ROMPIDO: 'Lacre rompido', ESTORNO: 'Estorno',
  AJUSTE: 'Ajuste de situação', PRAZO_ALTERADO: 'Prazo alterado', PENDENCIA_RESOLVIDA: 'Pendência resolvida', CADASTRO: 'Cadastro'
};

function ferrObrasComPermissao_(ctx, obraId, codigo) {
  ferrExigirModulo_();
  if (obraId) { ferrExigir_(ctx, obraId, codigo); return [obraId]; }
  var obras = Perms.obrasDoUsuario(ctx).filter(function (o) { return ferrTem_(ctx, o, codigo); });
  if (!obras.length) throw erro_('SEM_PERMISSAO', CODIGOS_ERRO.SEM_PERMISSAO + ' (' + codigo + ')');
  return obras;
}

function ferrEsc_(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

function ferrHtmlParaPdf_(html, nome) {
  return Utilities.newBlob(html, 'text/html', nome + '.html').getAs('application/pdf').setName(nome + '.pdf');
}

var FERR_CSS_PDF = 'body{font-family:Arial,sans-serif;font-size:10px;color:#1a1a1a;margin:18px}' +
  'h1{font-size:15px;color:#003DA5;margin:0 0 2px}h2{font-size:12px;color:#003DA5;margin:14px 0 4px}' +
  '.sub{color:#555;margin-bottom:10px}table{border-collapse:collapse;width:100%}th{background:#003DA5;color:#fff;text-align:left}' +
  'th,td{border:1px solid #c9d3e3;padding:3px 4px;vertical-align:top}tr:nth-child(even) td{background:#f3f6fb}' +
  '.faixa{height:4px;background:#BA0C2F;margin:6px 0 10px}.ass{margin-top:24px}.ass img{max-height:70px}.pe{margin-top:16px;color:#666;font-size:9px}';

/* ============================== DOSSIÊ ============================== */

var FerrConsulta = {
  dossie: function (ctx, d) {
    var tipo = texto_(d.tipo, 20).toUpperCase();
    var id = exigirTexto_(d.id, 'id', 64);
    var usuarios = ferrMapa_('USUARIOS');
    var movs, reg, extra = {};
    if (tipo === 'EQUIPAMENTO') {
      reg = Repo.porId('EQUIPAMENTOS', id);
      if (!reg) throw erro_('NAO_ENCONTRADO', 'Equipamento não encontrado.');
      // o histórico acompanha o equipamento entre obras: basta ter acesso à obra atual
      ferrExigir_(ctx, reg.obra_id, 'ferr.consultar');
      movs = Repo.filtrar('MOVIMENTACOES', function (m) { return m.equipamento_id === id; });
      extra.emprestimos = Repo.filtrar('EMPRESTIMOS', function (e) { return e.equipamento_id === id; });
      extra.manutencoes = Repo.filtrar('MANUTENCOES', function (m) { return m.equipamento_id === id; });
      extra.lacres = Repo.filtrar('LACRES', function (l) { return l.equipamento_id === id; });
      extra.pendencias = Repo.filtrar('PENDENCIAS', function (p) { return p.equipamento_id === id; });
      extra.arquivos = Repo.filtrar('ARQUIVOS', function (a) { return a.equipamento_id === id; }).map(function (a) { return { id: a.id, tipo: a.tipo, capturado_em: a.capturado_em || a.criado_em }; });
    } else if (tipo === 'FUNCIONARIO') {
      reg = Repo.porId('FUNCIONARIOS', id);
      if (!reg) throw erro_('NAO_ENCONTRADO', 'Funcionário não encontrado.');
      ferrExigir_(ctx, reg.obra_id, 'ferr.consultar');
      if (!ferrTem_(ctx, reg.obra_id, 'ferr.cadastrar')) reg.cpf = ferrMascararCpf_(reg.cpf);
      movs = Repo.filtrar('MOVIMENTACOES', function (m) { return m.funcionario_id === id; });
      extra.emprestimos = Repo.filtrar('EMPRESTIMOS', function (e) { return e.funcionario_id === id; });
      extra.pendencias = Repo.filtrar('PENDENCIAS', function (p) { return p.funcionario_id === id; });
      extra.liberacoes = Repo.filtrar('LIBERACOES', function (l) { return l.funcionario_id === id; }).map(function (l) {
        return { id: l.id, criado_em: l.criado_em, criado_local_em: l.criado_local_em, endereco: l.endereco, latitude: l.latitude,
          longitude: l.longitude, foto_colaborador_id: l.foto_colaborador_id, encarregado_id: l.encarregado_id };
      });
      extra.arquivos = Repo.filtrar('ARQUIVOS', function (a) { return a.funcionario_id === id; }).map(function (a) { return { id: a.id, tipo: a.tipo, capturado_em: a.capturado_em || a.criado_em }; });
      extra.termos = Repo.filtrar('TERMOS', function (t) { return t.funcionario_id === id; });
    } else {
      throw erro_('VALIDACAO', 'Tipo de dossiê inválido.');
    }
    movs.sort(function (a, b) { return a.data_hora < b.data_hora ? 1 : -1; });
    var func = ferrMapa_('FUNCIONARIOS');
    var eqs = ferrMapa_('EQUIPAMENTOS');
    var obras = ferrMapa_('OBRAS');
    movs = movs.slice(0, 1000).map(function (m) {
      m.tipo_nome = FERR_TIPOS_MOV[m.tipo] || m.tipo;
      m.usuario_nome = ferrNomeUsuario_(usuarios, m.usuario_id);
      m.funcionario_nome = m.funcionario_id && func[m.funcionario_id] ? func[m.funcionario_id].nome : '';
      m.encarregado_nome = m.encarregado_id && func[m.encarregado_id] ? func[m.encarregado_id].nome : '';
      m.equipamento_nome = m.equipamento_id && eqs[m.equipamento_id] ? ferrRotuloEq_(eqs[m.equipamento_id]) : '';
      m.obra_codigo = obras[m.obra_id] ? obras[m.obra_id].codigo : '';
      return m;
    });
    return { tipo: tipo, registro: reg, movimentacoes: movs, extra: extra };
  },

  /* ============================== RELATÓRIOS ============================== */
  relatorio: function (ctx, d) {
    var tipo = texto_(d.tipo, 40).toUpperCase();
    var obras = ferrObrasComPermissao_(ctx, texto_(d.obra_id, 64), 'ferr.relatorios');
    var noEscopo = function (r) { return obras.indexOf(r.obra_id) >= 0; };
    var de = texto_(d.de, 10), ate = texto_(d.ate, 10);
    var deIso = de ? ferrDeLocal_(Number(de.slice(0, 4)), Number(de.slice(5, 7)) - 1, Number(de.slice(8, 10)), 0, 0).toISOString() : '';
    var ateIso = ate ? new Date(ferrDeLocal_(Number(ate.slice(0, 4)), Number(ate.slice(5, 7)) - 1, Number(ate.slice(8, 10)) + 1, 0, 0).getTime() - 1).toISOString() : '';
    var noPeriodo = function (iso) { return (!deIso || iso >= deIso) && (!ateIso || iso <= ateIso); };
    var func = ferrMapa_('FUNCIONARIOS'), eqs = ferrMapa_('EQUIPAMENTOS'), cats = ferrMapa_('CATEGORIAS'), locs = ferrMapa_('LOCALIZACOES');
    var forns = ferrMapa_('FORNECEDORES'), obrasM = ferrMapa_('OBRAS'), usuarios = ferrMapa_('USUARIOS');
    var nf = function (id) { return func[id] ? func[id].nome : ''; };
    var mat = function (id) { return func[id] ? (func[id].matricula || (func[id].terceirizado ? func[id].empresa : '')) : ''; };
    var ob = function (id) { return obrasM[id] ? obrasM[id].codigo : ''; };
    var agora = agoraIso_();
    var r = { tipo: tipo, gerado_em: agora, obras: obras.map(ob), colunas: [], linhas: [] };

    if (tipo === 'EM_USO' || tipo === 'ATRASADOS') {
      r.titulo = tipo === 'EM_USO' ? 'Equipamentos em uso' : 'Devoluções em atraso';
      r.colunas = ['Obra', 'Funcionário', 'Matrícula/Empresa', 'Equipamento', 'Lacre', 'Patrimônio', 'Extensões', 'Liberado em', 'Prazo', 'Atraso', 'Encarregado'];
      Repo.filtrar('EMPRESTIMOS', function (e) { return e.aberto && noEscopo(e) && (tipo === 'EM_USO' || (e.prazo && e.prazo < agora)); })
        .sort(function (a, b) { return a.prazo < b.prazo ? -1 : 1; })
        .forEach(function (e) {
          var atraso = e.prazo && e.prazo < agora ? Math.floor((Date.now() - new Date(e.prazo).getTime()) / 3600000) : 0;
          r.linhas.push([ob(e.obra_id), nf(e.funcionario_id), mat(e.funcionario_id), e.descricao, e.lacre_numero, e.patrimonio, e.extensoes_qtd || 0,
            ferrFmt_(e.liberado_em), e.prazo ? ferrFmt_(e.prazo) : 'Sem prazo', atraso ? (atraso >= 24 ? Math.floor(atraso / 24) + ' dia(s)' : atraso + ' h') : '',
            nf(e.encarregado_id)]);
        });
    } else if (tipo === 'MOVIMENTACOES') {
      r.titulo = 'Movimentações';
      r.colunas = ['Data/hora', 'Obra', 'Tipo', 'Equipamento', 'Lacre', 'Funcionário', 'Encarregado', 'Situação', 'Detalhe', 'Registrado por'];
      var fEq = texto_(d.equipamento_id, 64), fFu = texto_(d.funcionario_id, 64);
      Repo.filtrar('MOVIMENTACOES', function (m) {
        return noEscopo(m) && noPeriodo(m.data_hora_local || m.data_hora) && (!fEq || m.equipamento_id === fEq) && (!fFu || m.funcionario_id === fFu);
      }).sort(function (a, b) { return a.data_hora < b.data_hora ? -1 : 1; }).slice(0, 5000).forEach(function (m) {
        var det = m.detalhes || {};
        var txt = [det.motivo, det.conservacao, det.defeito, det.extensoes ? det.extensoes + ' ext.' : '', det.prazo ? 'prazo ' + ferrFmt_(det.prazo) : '',
          det.resolucao, m.origem && m.destino ? m.origem + ' → ' + m.destino : ''].filter(function (x) { return x; }).join(' · ');
        r.linhas.push([ferrFmt_(m.data_hora_local || m.data_hora), ob(m.obra_id), FERR_TIPOS_MOV[m.tipo] || m.tipo,
          eqs[m.equipamento_id] ? ferrRotuloEq_(eqs[m.equipamento_id]) : '', m.lacre_numero, nf(m.funcionario_id), nf(m.encarregado_id),
          m.situacao_nova ? ferrNomeSituacao_(m.situacao_nova) : '', txt, ferrNomeUsuario_(usuarios, m.usuario_id)]);
      });
    } else if (tipo === 'PENDENCIAS') {
      r.titulo = 'Pendências de funcionários';
      r.colunas = ['Obra', 'Funcionário', 'Matrícula/Empresa', 'Tipo', 'Qtd.', 'Descrição', 'Aberta em', 'Situação', 'Resolução'];
      Repo.filtrar('PENDENCIAS', function (p) { return noEscopo(p) && (!p.resolvida || noPeriodo(p.criado_em)) && (d.incluir_resolvidas || !p.resolvida); })
        .forEach(function (p) {
          r.linhas.push([ob(p.obra_id), nf(p.funcionario_id), mat(p.funcionario_id), p.tipo === 'EXTENSAO' ? 'Extensão' : 'Item de maleta', p.quantidade,
            p.descricao, ferrFmt_(p.criado_em), p.resolvida ? 'Resolvida' : 'Aberta', p.resolucao]);
        });
    } else if (tipo === 'MANUTENCAO') {
      r.titulo = 'Manutenções';
      r.colunas = ['Obra', 'Equipamento', 'Origem', 'Motivo', 'Fornecedor', 'Enviado em', 'Previsão', 'Situação', 'Concluída em', 'Custo (R$)'];
      Repo.filtrar('MANUTENCOES', function (m) { return noEscopo(m) && (m.aberta || noPeriodo(m.concluida_em || m.enviado_em)); }).forEach(function (m) {
        var vencida = m.aberta && m.previsao && m.previsao < agora;
        r.linhas.push([ob(m.obra_id), eqs[m.equipamento_id] ? ferrRotuloEq_(eqs[m.equipamento_id]) : '', m.origem === 'DEVOLUCAO_DEFEITO' ? 'Devolução c/ defeito' : 'Envio manual',
          m.motivo, forns[m.fornecedor_id] ? forns[m.fornecedor_id].nome : '', ferrFmt_(m.enviado_em), m.previsao ? ferrFmt_(m.previsao) : '',
          m.aberta ? (vencida ? 'Aberta (vencida)' : 'Aberta') : (m.resultado === 'BAIXADO' ? 'Baixado' : 'Reparado'), ferrFmt_(m.concluida_em),
          m.custo === '' || m.custo === 0 ? '' : m.custo]);
      });
    } else if (tipo === 'INVENTARIO') {
      r.titulo = 'Inventário de equipamentos';
      r.colunas = ['Obra', 'Código', 'Descrição', 'Categoria', 'Situação', 'Localização', 'Lacre', 'Patrimônio', 'Locado', 'Locadora', 'Marca/Modelo', 'Nº série', 'Valor (R$)'];
      Repo.filtrar('EQUIPAMENTOS', function (e) { return noEscopo(e) && (e.ativo || d.incluir_inativos); })
        .sort(function (a, b) { return a.codigo < b.codigo ? -1 : 1; }).forEach(function (e) {
          r.linhas.push([ob(e.obra_id), e.codigo, e.descricao, cats[e.categoria_id] ? cats[e.categoria_id].nome : '', ferrNomeSituacao_(e.situacao),
            locs[e.localizacao_id] ? locs[e.localizacao_id].nome : '', e.lacre_numero, e.patrimonio, e.locado ? 'Sim' : 'Não',
            forns[e.locadora_id] ? forns[e.locadora_id].nome : '', [e.marca, e.modelo].filter(function (x) { return x; }).join(' '), e.numero_serie,
            e.valor === '' || e.valor === 0 ? '' : e.valor]);
        });
    } else if (tipo === 'LACRES') {
      r.titulo = 'Lacres';
      r.colunas = ['Obra', 'Número', 'Situação', 'Equipamento', 'Aplicado em', 'Encerrado em', 'Motivo'];
      var sitL = { DISPONIVEL: 'Disponível', EM_USO: 'Em uso', ROMPIDO: 'Rompido', SUBSTITUIDO: 'Substituído' };
      Repo.filtrar('LACRES', noEscopo).sort(function (a, b) { return a.numero < b.numero ? -1 : 1; }).forEach(function (l) {
        r.linhas.push([ob(l.obra_id), l.numero, sitL[l.situacao] || l.situacao, eqs[l.equipamento_id] ? ferrRotuloEq_(eqs[l.equipamento_id]) : '',
          ferrFmt_(l.aplicado_em), ferrFmt_(l.encerrado_em), l.motivo]);
      });
    } else if (tipo === 'FUNCIONARIOS') {
      r.titulo = 'Funcionários e equipamentos';
      r.colunas = ['Obra', 'Nome', 'Matrícula', 'Função', 'Equipe', 'Terceirizado', 'Empresa', 'Equipamentos em uso', 'Atrasados', 'Pendências', 'Situação'];
      var abertos = Repo.filtrar('EMPRESTIMOS', function (e) { return e.aberto; });
      var pend = Repo.filtrar('PENDENCIAS', function (p) { return !p.resolvida; });
      Repo.filtrar('FUNCIONARIOS', noEscopo).sort(function (a, b) { return a.nome < b.nome ? -1 : 1; }).forEach(function (f) {
        var meus = abertos.filter(function (e) { return e.funcionario_id === f.id; });
        r.linhas.push([ob(f.obra_id), f.nome, f.matricula, f.funcao, f.equipe, f.terceirizado ? 'Sim' : 'Não', f.empresa, meus.length,
          meus.filter(function (e) { return e.prazo && e.prazo < agora; }).length, pend.filter(function (p) { return p.funcionario_id === f.id; }).length,
          f.ativo ? 'Ativo' : 'Inativo']);
      });
    } else {
      throw erro_('VALIDACAO', 'Relatório desconhecido.');
    }
    if (d.formato === 'pdf') {
      var html = '<html><head><meta charset="utf-8"><style>' + FERR_CSS_PDF + '</style></head><body>' +
        '<h1>DIRECIONAL – Ferramentaria · ' + ferrEsc_(r.titulo) + '</h1><div class="faixa"></div>' +
        '<div class="sub">Obra(s): ' + ferrEsc_(r.obras.join(', ')) + (de || ate ? ' · Período: ' + ferrEsc_(ferrFmt_(deIso).slice(0, 10)) + ' a ' + ferrEsc_(ferrFmt_(ateIso).slice(0, 10)) : '') +
        ' · Gerado em ' + ferrEsc_(ferrFmt_(agora)) + ' por ' + ferrEsc_(ctx.usuario.nome || ctx.usuario.email) + ' · ' + r.linhas.length + ' registro(s)</div>' +
        '<table><tr>' + r.colunas.map(function (c) { return '<th>' + ferrEsc_(c) + '</th>'; }).join('') + '</tr>' +
        r.linhas.map(function (l) { return '<tr>' + l.map(function (c) { return '<td>' + ferrEsc_(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
        '</table></body></html>';
      var pdf = ferrHtmlParaPdf_(html, r.titulo);
      r.pdf_base64 = Utilities.base64Encode(pdf.getBytes());
      r.pdf_nome = r.titulo + '.pdf';
    }
    return r;
  }
};

/* ============================== IMPORTAÇÃO ============================== */

function ferrSimNao_(v) {
  var s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  return s === 'sim' || s === 's' || s === 'true' || s === '1' || s === 'x' || s === 'yes';
}

var FerrImport = {
  importar: function (ctx, d) {
    var obraId = exigirTexto_(d.obra_id, 'obra', 64);
    ferrExigir_(ctx, obraId, 'ferr.cadastrar');
    var tipo = texto_(d.tipo, 20).toUpperCase();
    var linhas = Array.isArray(d.linhas) ? d.linhas : [];
    if (!linhas.length) throw erro_('VALIDACAO', 'A planilha não tem linhas para importar.');
    if (linhas.length > 2000) throw erro_('VALIDACAO', 'Máximo de 2.000 linhas por importação.');
    var erros = [], regs = [], lacres = [];
    var agora = agoraIso_();
    var autoria = function (o) {
      o.obra_id = obraId; o.usuario_id = ctx.usuario.id; o.alterado_por = ctx.usuario.id; o.idempotency_key = 'import:' + agora;
      return o;
    };
    var normal = function (s) { return String(s || '').trim().toLowerCase(); };

    if (tipo === 'FUNCIONARIOS') {
      var existentes = Repo.todos('FUNCIONARIOS');
      var mats = {}, cpfs = {};
      existentes.forEach(function (f) { if (f.matricula) mats[normal(f.matricula)] = 1; if (f.cpf) cpfs[f.cpf] = 1; });
      linhas.forEach(function (l, i) {
        try {
          var c = Ferr.camposFuncionario_({ matricula: l.matricula, nome: l.nome, cpf: l.cpf, funcao: l.funcao, terceirizado: ferrSimNao_(l.terceirizado),
            empresa: l.empresa, equipe: l.equipe, telefone: l.telefone, email: l.email, observacoes: l.observacoes });
          if (c.matricula && mats[normal(c.matricula)]) throw erro_('VALIDACAO', 'Matrícula já cadastrada: ' + c.matricula + '.');
          if (cpfs[c.cpf]) throw erro_('VALIDACAO', 'CPF já cadastrado: ' + l.cpf + '.');
          if (c.matricula) mats[normal(c.matricula)] = 1;
          cpfs[c.cpf] = 1;
          regs.push(autoria(c));
        } catch (e) { erros.push({ linha: i + 2, mensagem: e.message }); }
      });
    } else if (tipo === 'EQUIPAMENTOS') {
      var cats = {}, locs = {}, forns = {}, padrao = null;
      Repo.filtrar('CATEGORIAS', function (c) { return c.ativo; }).forEach(function (c) { cats[normal(c.nome)] = c; });
      Repo.filtrar('LOCALIZACOES', function (l) { return l.ativo && l.obra_id === obraId; }).forEach(function (l) { locs[normal(l.nome)] = l; if (l.padrao) padrao = l; });
      Repo.filtrar('FORNECEDORES', function (f) { return f.ativo; }).forEach(function (f) { forns[normal(f.nome)] = f; });
      var cods = {}, pats = {}, lacs = {};
      Repo.todos('EQUIPAMENTOS').forEach(function (e) { cods[normal(e.codigo)] = 1; if (e.patrimonio) pats[normal(e.patrimonio)] = 1; if (e.lacre_numero) lacs[ferrNormalizarLacre_(e.lacre_numero)] = 1; });
      Repo.todos('LACRES').forEach(function (l) { if (l.situacao !== 'DISPONIVEL' || l.equipamento_id) lacs[ferrNormalizarLacre_(l.numero)] = 1; });
      var estoque = {};
      Repo.filtrar('LACRES', function (l) { return l.situacao === 'DISPONIVEL' && !l.equipamento_id; }).forEach(function (l) { estoque[ferrNormalizarLacre_(l.numero)] = l; });
      linhas.forEach(function (l, i) {
        try {
          var cat = cats[normal(l.categoria)];
          if (!cat) throw erro_('VALIDACAO', 'Categoria não cadastrada: "' + (l.categoria || '') + '".');
          var loc = l.localizacao ? locs[normal(l.localizacao)] : padrao;
          if (!loc) throw erro_('VALIDACAO', 'Localização não cadastrada nesta obra: "' + (l.localizacao || '') + '".');
          var locado = ferrSimNao_(l.locado);
          var forn = l.locadora ? forns[normal(l.locadora)] : null;
          if (l.locadora && !forn) throw erro_('VALIDACAO', 'Locadora não cadastrada: "' + l.locadora + '".');
          var c = Ferr.camposEquipamento_({ codigo: l.codigo, descricao: l.descricao, categoria_id: cat.id, marca: l.marca, modelo: l.modelo,
            numero_serie: l.numero_serie, patrimonio: l.patrimonio, locado: locado, locadora_id: forn ? forn.id : '', valor: l.valor,
            localizacao_id: loc.id, eletrica: l.eletrica === undefined || l.eletrica === '' ? !!cat.eletrica : ferrSimNao_(l.eletrica),
            prazo_tipo: l.prazo_tipo, prazo_dias: l.prazo_dias, observacoes: l.observacoes,
            itens_maleta: l.itens_maleta ? String(l.itens_maleta).split(/[;\n]+/) : [] }, obraId);
          if (cods[normal(c.codigo)]) throw erro_('VALIDACAO', 'Código já cadastrado: ' + c.codigo + '.');
          if (c.patrimonio && pats[normal(c.patrimonio)]) throw erro_('VALIDACAO', 'Patrimônio já cadastrado: ' + c.patrimonio + '.');
          var lac = ferrNormalizarLacre_(l.lacre);
          if (lac && locado) lac = '';
          if (lac && lacs[lac]) throw erro_('VALIDACAO', 'Lacre já em uso: ' + lac + '.');
          cods[normal(c.codigo)] = 1;
          if (c.patrimonio) pats[normal(c.patrimonio)] = 1;
          c.id = uuid_();
          c.situacao = 'DISPONIVEL';
          if (lac) { lacs[lac] = 1; c.lacre_numero = lac; lacres.push({ numero: lac, equipamento_id: c.id, existente: estoque[lac] || null }); }
          regs.push(autoria(c));
        } catch (e) { erros.push({ linha: i + 2, mensagem: e.message }); }
      });
    } else {
      throw erro_('VALIDACAO', 'Tipo de importação inválido.');
    }

    if (erros.length || d.simular) return { importados: 0, validos: regs.length, erros: erros, simulacao: !!d.simular };
    var tabela = tipo === 'FUNCIONARIOS' ? 'FUNCIONARIOS' : 'EQUIPAMENTOS';
    var gravados = Repo.inserirVarios(tabela, regs);
    if (lacres.length) {
      var novos = lacres.filter(function (x) { return !x.existente; }).map(function (x) {
        return autoria({ numero: x.numero, equipamento_id: x.equipamento_id, situacao: 'EM_USO', aplicado_em: agora, aplicado_por: ctx.usuario.id, motivo: 'Importação' });
      });
      Repo.inserirVarios('LACRES', novos);
      lacres.filter(function (x) { return x.existente; }).forEach(function (x) {
        Repo.atualizar('LACRES', x.existente.id, { equipamento_id: x.equipamento_id, situacao: 'EM_USO', aplicado_em: agora, aplicado_por: ctx.usuario.id });
      });
    }
    if (tabela === 'EQUIPAMENTOS') {
      Repo.inserirVarios('MOVIMENTACOES', gravados.map(function (e) {
        return { data_hora: agora, obra_id: obraId, usuario_id: ctx.usuario.id, tipo: 'CADASTRO', equipamento_id: e.id, lacre_numero: e.lacre_numero,
          situacao_nova: 'DISPONIVEL', detalhes: { origem: 'Importação' }, idempotency_key: 'import:' + agora };
      }));
    }
    Audit.registrar(ctx, { acao: 'FERR_IMPORTACAO', entidade: tabela, obra_id: obraId, detalhe: gravados.length + ' registro(s) importado(s)' });
    return { importados: gravados.length, validos: gravados.length, erros: [] };
  }
};

/* ============================== TERMOS SEMANAIS ============================== */

/** Período padrão: da sexta-feira anterior 00:00 até a quinta-feira 23:59:59 (horário de Recife). */
function ferrPeriodoSemanal_(referencia) {
  var l = ferrLocal_(referencia || new Date());
  var dow = l.getUTCDay(); // 5 = sexta
  var diasAteQuinta = (dow - 4 + 7) % 7 || 7; // última quinta-feira já encerrada
  var fim = ferrDeLocal_(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() - diasAteQuinta + 1, 0, 0);
  var ini = new Date(fim.getTime() - 7 * 86400000);
  return { inicio: ini.toISOString(), fim: new Date(fim.getTime() - 1000).toISOString() };
}

function ferrDestinatariosObra_(obraId) {
  var perfis = ferrMapa_('PERFIS');
  var usuarios = ferrMapa_('USUARIOS');
  var emails = {};
  Repo.filtrar('USUARIO_OBRA', function (v) { return v.ativo && v.obra_ref === obraId; }).forEach(function (v) {
    var u = usuarios[v.usuario_ref];
    if (!u || !u.ativo) return;
    var perfil = perfis[v.perfil_id || u.perfil_id];
    if (perfil && (perfil.codigo === 'ALMOXARIFE' || perfil.codigo === 'GESTOR_OBRA')) emails[u.email] = 1;
  });
  Param.lista('FERR_EMAILS_COPIA').forEach(function (e) { emails[e] = 1; });
  return Object.keys(emails);
}

function ferrHtmlTermo_(obra, func, ini, fim, movs, pendencias, assinaturaB64, mapas) {
  var linhas = movs.map(function (m) {
    var det = m.detalhes || {};
    var eq = mapas.eqs[m.equipamento_id];
    var info = [];
    if (m.tipo === 'LIBERACAO') {
      if (det.extensoes) info.push(det.extensoes + ' extensão(ões)');
      info.push(det.prazo ? 'prazo ' + ferrFmt_(det.prazo) : 'sem prazo');
      if (det.itens_maleta && det.itens_maleta.length) info.push('itens: ' + det.itens_maleta.join(', '));
    } else if (m.tipo === 'DEVOLUCAO') {
      info.push('conservação ' + (det.conservacao === 'DEFEITO' ? 'com defeito' + (det.defeito ? ' (' + det.defeito + ')' : '') : 'boa'));
      if (det.extensoes_saida) info.push(det.extensoes_devolvidas + '/' + det.extensoes_saida + ' extensões');
      if (det.itens_faltando && det.itens_faltando.length) info.push('faltando: ' + det.itens_faltando.join(', '));
      if (det.lacre_rompido) info.push('lacre rompido');
      if (det.atrasado) info.push('devolvido com atraso');
    } else if (det.motivo) info.push(det.motivo);
    return '<tr><td>' + ferrEsc_(ferrFmt_(m.data_hora_local || m.data_hora)) + '</td><td>' + ferrEsc_(FERR_TIPOS_MOV[m.tipo] || m.tipo) + '</td><td>' +
      ferrEsc_(eq ? ferrRotuloEq_(eq) : '') + '</td><td>' + ferrEsc_(m.lacre_numero || (eq && eq.patrimonio ? 'Pat. ' + eq.patrimonio : '')) + '</td><td>' +
      ferrEsc_(m.encarregado_id && mapas.func[m.encarregado_id] ? mapas.func[m.encarregado_id].nome : '') + '</td><td>' + ferrEsc_(info.join(' · ')) + '</td><td>' +
      ferrEsc_(m.endereco || '') + '</td></tr>';
  }).join('');
  var pend = pendencias.length ? '<h2>Pendências em aberto</h2><table><tr><th>Desde</th><th>Descrição</th></tr>' + pendencias.map(function (p) {
    return '<tr><td>' + ferrEsc_(ferrFmt_(p.criado_em)) + '</td><td>' + ferrEsc_(p.descricao) + '</td></tr>';
  }).join('') + '</table>' : '';
  var ident = func.terceirizado ? 'Empresa: ' + func.empresa + (func.matricula ? ' · Matrícula: ' + func.matricula : '') : 'Matrícula: ' + func.matricula;
  return '<html><head><meta charset="utf-8"><style>' + FERR_CSS_PDF + '</style></head><body>' +
    '<h1>DIRECIONAL – Termo de responsabilidade de ferramentas e equipamentos</h1><div class="faixa"></div>' +
    '<div class="sub">Obra ' + ferrEsc_(obra.codigo) + (obra.nome ? ' – ' + ferrEsc_(obra.nome) : '') + ' · Período ' + ferrEsc_(ferrFmt_(ini).slice(0, 10)) +
    ' a ' + ferrEsc_(ferrFmt_(fim).slice(0, 10)) + '</div>' +
    '<p><b>Colaborador:</b> ' + ferrEsc_(func.nome) + ' · CPF ' + ferrEsc_(ferrMascararCpf_(func.cpf)) + ' · ' + ferrEsc_(ident) +
    ' · Função: ' + ferrEsc_(func.funcao) + (func.equipe ? ' · Equipe: ' + ferrEsc_(func.equipe) : '') + '</p>' +
    '<h2>Movimentações do período</h2><table><tr><th>Data/hora</th><th>Operação</th><th>Equipamento</th><th>Lacre/Patrimônio</th><th>Encarregado</th><th>Detalhes</th><th>Local</th></tr>' +
    linhas + '</table>' + pend +
    '<p style="margin-top:14px">Declaro que recebi os equipamentos acima em perfeito estado de funcionamento, comprometendo-me a utilizá-los ' +
    'exclusivamente nas atividades da obra, zelar por sua guarda e conservação e devolvê-los no prazo informado. Estou ciente de que ' +
    'perdas, extravios ou danos decorrentes de mau uso serão apurados conforme as normas internas da empresa.</p>' +
    '<div class="ass">' + (assinaturaB64 ? '<img src="data:image/png;base64,' + assinaturaB64 + '"><br>' : '') +
    '______________________________________<br>' + ferrEsc_(func.nome) +
    (func.lgpd_aceite_em ? '<br><span class="pe">Assinatura eletrônica e aceite do termo de dados (LGPD, versão ' + ferrEsc_(func.lgpd_versao) + ') em ' +
      ferrEsc_(ferrFmt_(func.lgpd_aceite_em)) + '</span>' : '') + '</div>' +
    '<div class="pe">Documento gerado automaticamente pelo sistema DIRECIONAL – Gestão Integrada de Obras em ' + ferrEsc_(ferrFmt_(agoraIso_())) +
    '. Fotos, coordenadas e horários de cada operação ficam registrados no histórico do sistema.</div></body></html>';
}

function ferrNomeArquivo_(nome) {
  return String(nome).replace(/[\\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'colaborador';
}

var FerrTermos = {
  /**
   * Gera (e opcionalmente envia) os termos de uma obra num período. Retomável: os PDFs já
   * gerados ficam registrados em TERMOS e não são refeitos.
   * Retorna { pendente: true } quando o tempo de execução acaba antes do fim.
   */
  gerarObra_: function (ctx, obraId, periodo, enviar, inicioExec) {
    var obra = Repo.porId('OBRAS', obraId);
    var movs = Repo.filtrar('MOVIMENTACOES', function (m) {
      var t = m.data_hora_local || m.data_hora;
      return m.obra_id === obraId && m.funcionario_id && t >= periodo.inicio && t <= periodo.fim;
    }).sort(function (a, b) { return (a.data_hora_local || a.data_hora) < (b.data_hora_local || b.data_hora) ? -1 : 1; });
    var porFunc = {};
    movs.forEach(function (m) { (porFunc[m.funcionario_id] = porFunc[m.funcionario_id] || []).push(m); });
    var ids = Object.keys(porFunc);
    var mapas = { eqs: ferrMapa_('EQUIPAMENTOS'), func: ferrMapa_('FUNCIONARIOS') };
    var sub = 'Termos/' + periodo.inicio.slice(0, 10);
    var nomesUsados = {};
    for (var i = 0; i < ids.length; i++) {
      var func = mapas.func[ids[i]];
      if (!func) continue;
      var ja = Repo.filtrar('TERMOS', function (t) { return t.funcionario_id === func.id && t.periodo_inicio === periodo.inicio && t.obra_id === obraId; })[0];
      var nome = ferrNomeArquivo_(func.nome);
      if (nomesUsados[nome]) nome = nome + ' (' + (func.matricula || func.id.slice(0, 6)) + ')';
      nomesUsados[nome] = 1;
      if (ja && ja.arquivo_id) continue;
      if (Date.now() - inicioExec > FERR_TEMPO_MAX_MS) return { pendente: true };
      var assinatura = '';
      if (func.lgpd_assinatura_id) {
        var a = Repo.porId('ARQUIVOS', func.lgpd_assinatura_id);
        try { if (a) assinatura = Utilities.base64Encode(DriveApp.getFileById(a.drive_id).getBlob().getBytes()); } catch (e) { assinatura = ''; }
      }
      var pend = Repo.filtrar('PENDENCIAS', function (p) { return p.funcionario_id === func.id && !p.resolvida; });
      var pdf = ferrHtmlParaPdf_(ferrHtmlTermo_(obra, func, periodo.inicio, periodo.fim, porFunc[ids[i]], pend, assinatura, mapas), nome);
      var arq = ferrSalvarBlob_(ctx, obraId, sub, pdf, { tipo: 'TERMO_PDF', funcionario_id: func.id });
      Repo.inserir('TERMOS', { obra_id: obraId, periodo_inicio: periodo.inicio, periodo_fim: periodo.fim, funcionario_id: func.id,
        arquivo_id: arq.id, qtd_movimentacoes: porFunc[ids[i]].length, status: 'GERADO', usuario_id: ctx.usuario.id, alterado_por: ctx.usuario.id });
    }
    var termos = Repo.filtrar('TERMOS', function (t) { return t.obra_id === obraId && t.periodo_inicio === periodo.inicio && t.arquivo_id; });
    if (!termos.length) return { pendente: false, termos: 0 };
    var zipExistente = termos.filter(function (t) { return t.zip_arquivo_id; })[0];
    var zipId = zipExistente && termos.every(function (t) { return t.zip_arquivo_id === zipExistente.zip_arquivo_id; }) ? zipExistente.zip_arquivo_id : '';
    var zipBlob;
    var nomeZip = 'Termos ' + obra.codigo + ' ' + ferrFmt_(periodo.inicio).slice(0, 10).replace(/\//g, '-') + ' a ' + ferrFmt_(periodo.fim).slice(0, 10).replace(/\//g, '-') + '.zip';
    if (!zipId) {
      var blobs = termos.map(function (t) {
        var a = Repo.porId('ARQUIVOS', t.arquivo_id);
        var f = mapas.func[t.funcionario_id];
        return DriveApp.getFileById(a.drive_id).getBlob().setName(ferrNomeArquivo_(f ? f.nome : a.nome) + '.pdf');
      });
      // nomes duplicados dentro do zip
      var vistos = {};
      blobs.forEach(function (b, k) {
        var n = b.getName();
        if (vistos[n]) { var f = mapas.func[termos[k].funcionario_id]; b.setName(n.replace(/\.pdf$/, '') + ' (' + ((f && f.matricula) || k) + ').pdf'); }
        vistos[b.getName()] = 1;
      });
      zipBlob = Utilities.zip(blobs, nomeZip);
      var arqZip = ferrSalvarBlob_(ctx, obraId, sub, zipBlob, { tipo: 'TERMOS_ZIP' });
      zipId = arqZip.id;
      termos.forEach(function (t) { Repo.atualizar('TERMOS', t.id, { zip_arquivo_id: zipId }); });
    }
    var res = { pendente: false, termos: termos.length, zip_arquivo_id: zipId, nome_zip: nomeZip };
    if (enviar) {
      var naoEnviados = termos.filter(function (t) { return !t.enviado_em; });
      if (naoEnviados.length) {
        var dest = ferrDestinatariosObra_(obraId);
        if (!dest.length) {
          res.aviso = 'Nenhum almoxarife ou gestor com e-mail vinculado à obra ' + obra.codigo + '.';
        } else if (typeof MailApp !== 'undefined' && MailApp.getRemainingDailyQuota() < dest.length) {
          res.aviso = 'Limite diário de e-mails do Google atingido. Os termos ficam disponíveis no app e serão enviados na próxima execução.';
          res.pendente_envio = true;
        } else {
          if (!zipBlob) zipBlob = DriveApp.getFileById(Repo.porId('ARQUIVOS', zipId).drive_id).getBlob().setName(nomeZip);
          var grande = zipBlob.getBytes().length > 20 * 1024 * 1024;
          MailApp.sendEmail({
            to: dest.join(','), subject: 'DIRECIONAL – Termos da Ferramentaria – Obra ' + obra.codigo + ' – ' + ferrFmt_(periodo.inicio).slice(0, 10) + ' a ' + ferrFmt_(periodo.fim).slice(0, 10),
            htmlBody: '<p>Segue o arquivo com os termos de responsabilidade da semana (um PDF por colaborador, ' + termos.length + ' no total).</p>' +
              (grande ? '<p>O arquivo passou de 20 MB e não foi anexado. Baixe pelo aplicativo em Ferramentaria → Termos.</p>' : '') +
              '<p style="color:#666">Mensagem automática do sistema DIRECIONAL – Gestão Integrada de Obras.</p>',
            attachments: grande ? [] : [zipBlob], name: 'DIRECIONAL Ferramentaria'
          });
          var agora = agoraIso_();
          termos.forEach(function (t) { Repo.atualizar('TERMOS', t.id, { enviado_em: agora, destinatarios: dest.join(', '), status: 'ENVIADO' }); });
          res.enviado_para = dest;
        }
      }
    }
    return res;
  },

  /** Ação manual: gerar termos de uma obra (período informado ou a última semana fechada). */
  gerar: function (ctx, d) {
    var obraId = exigirTexto_(d.obra_id, 'obra', 64);
    ferrExigir_(ctx, obraId, 'ferr.relatorios');
    var periodo = ferrPeriodoSemanal_(d.referencia ? new Date(d.referencia) : new Date());
    if (d.periodo_inicio) {
      var di = String(d.periodo_inicio);
      var ini = ferrDeLocal_(Number(di.slice(0, 4)), Number(di.slice(5, 7)) - 1, Number(di.slice(8, 10)), 0, 0);
      if (isNaN(ini.getTime())) throw erro_('VALIDACAO', 'Data inicial inválida.');
      periodo = { inicio: ini.toISOString(), fim: new Date(ini.getTime() + 7 * 86400000 - 1000).toISOString() };
    }
    var r = FerrTermos.gerarObra_(ctx, obraId, periodo, d.enviar === true && ferrTem_(ctx, obraId, 'ferr.gerir'), Date.now());
    r.periodo = periodo;
    return r;
  },

  listar: function (ctx, d) {
    var obras = ferrObrasComPermissao_(ctx, texto_(d.obra_id, 64), 'ferr.relatorios');
    var func = ferrMapa_('FUNCIONARIOS');
    var grupos = {};
    Repo.filtrar('TERMOS', function (t) { return obras.indexOf(t.obra_id) >= 0; }).forEach(function (t) {
      var k = t.obra_id + '|' + t.periodo_inicio;
      var g = grupos[k] = grupos[k] || { obra_id: t.obra_id, periodo_inicio: t.periodo_inicio, periodo_fim: t.periodo_fim, zip_arquivo_id: t.zip_arquivo_id,
        enviado_em: t.enviado_em, destinatarios: t.destinatarios, termos: [] };
      g.termos.push({ id: t.id, funcionario_id: t.funcionario_id, funcionario_nome: func[t.funcionario_id] ? func[t.funcionario_id].nome : '',
        arquivo_id: t.arquivo_id, qtd_movimentacoes: t.qtd_movimentacoes });
    });
    return Object.keys(grupos).map(function (k) { return grupos[k]; }).sort(function (a, b) { return a.periodo_inicio < b.periodo_inicio ? 1 : -1; }).slice(0, 60);
  },

  /** Baixa um PDF ou zip de termo já gerado. */
  baixar: function (ctx, d) {
    var a = Repo.porId('ARQUIVOS', texto_(d.id, 64));
    if (!a || (a.tipo !== 'TERMO_PDF' && a.tipo !== 'TERMOS_ZIP')) throw erro_('NAO_ENCONTRADO', 'Arquivo não encontrado.');
    ferrExigir_(ctx, a.obra_id, 'ferr.relatorios');
    var blob = DriveApp.getFileById(a.drive_id).getBlob();
    return { nome: a.nome, mime: a.mime, base64: Utilities.base64Encode(blob.getBytes()) };
  },

  /** Termo avulso de um colaborador (ex.: imprimir logo após a liberação). */
  individual: function (ctx, d) {
    var func = Repo.porId('FUNCIONARIOS', texto_(d.funcionario_id, 64));
    if (!func) throw erro_('NAO_ENCONTRADO', 'Funcionário não encontrado.');
    ferrExigir_(ctx, func.obra_id, 'ferr.relatorios');
    var obra = Repo.porId('OBRAS', func.obra_id);
    var periodo = ferrPeriodoSemanal_(new Date(Date.now() + 7 * 86400000)); // semana corrente
    if (d.de) periodo.inicio = ferrDeLocal_(Number(d.de.slice(0, 4)), Number(d.de.slice(5, 7)) - 1, Number(d.de.slice(8, 10)), 0, 0).toISOString();
    if (d.ate) periodo.fim = new Date(ferrDeLocal_(Number(d.ate.slice(0, 4)), Number(d.ate.slice(5, 7)) - 1, Number(d.ate.slice(8, 10)) + 1, 0, 0).getTime() - 1000).toISOString();
    var movs = Repo.filtrar('MOVIMENTACOES', function (m) {
      var t = m.data_hora_local || m.data_hora;
      return m.funcionario_id === func.id && t >= periodo.inicio && t <= periodo.fim;
    }).sort(function (a, b) { return (a.data_hora_local || a.data_hora) < (b.data_hora_local || b.data_hora) ? -1 : 1; });
    var assinatura = '';
    if (func.lgpd_assinatura_id) {
      var a = Repo.porId('ARQUIVOS', func.lgpd_assinatura_id);
      try { if (a) assinatura = Utilities.base64Encode(DriveApp.getFileById(a.drive_id).getBlob().getBytes()); } catch (e) { assinatura = ''; }
    }
    var pend = Repo.filtrar('PENDENCIAS', function (p) { return p.funcionario_id === func.id && !p.resolvida; });
    var nome = ferrNomeArquivo_(func.nome);
    var pdf = ferrHtmlParaPdf_(ferrHtmlTermo_(obra, func, periodo.inicio, periodo.fim, movs, pend, assinatura,
      { eqs: ferrMapa_('EQUIPAMENTOS'), func: ferrMapa_('FUNCIONARIOS') }), nome);
    return { nome: nome + '.pdf', mime: 'application/pdf', base64: Utilities.base64Encode(pdf.getBytes()), movimentacoes: movs.length };
  }
};

/* ============================== ROTINAS AUTOMÁTICAS ============================== */

function ferrModuloAtivo_() {
  try { ferrExigirModulo_(); return true; } catch (e) { return false; }
}

/** Sexta-feira, 7h: gera e envia os termos da semana de todas as obras (retoma sozinho se o tempo acabar). */
function ferrRotinaTermos() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'ferrRotinaTermosContinuar') ScriptApp.deleteTrigger(t); });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) { ferrAgendarContinuacao_(); return; }
  try {
    Repo.reiniciar();
    if (!ferrModuloAtivo_()) return;
    var props = PropertiesService.getScriptProperties();
    var estado = JSON.parse(props.getProperty('FERR_TERMOS_ESTADO') || 'null');
    var periodo = ferrPeriodoSemanal_(new Date());
    if (!estado || estado.inicio !== periodo.inicio) estado = { inicio: periodo.inicio, concluidas: [] };
    var ctx = contextoSistema_();
    var inicioExec = Date.now();
    var obras = Repo.filtrar('OBRAS', function (o) { return o.ativo; });
    for (var i = 0; i < obras.length; i++) {
      if (estado.concluidas.indexOf(obras[i].id) >= 0) continue;
      var r = FerrTermos.gerarObra_(ctx, obras[i].id, periodo, true, inicioExec);
      if (r.pendente) {
        props.setProperty('FERR_TERMOS_ESTADO', JSON.stringify(estado));
        SpreadsheetApp.flush();
        ferrAgendarContinuacao_();
        return;
      }
      if (!r.pendente_envio) estado.concluidas.push(obras[i].id);
      if (r.termos) Audit.registrar(ctx, { acao: 'FERR_TERMOS', obra_id: obras[i].id, detalhe: r.termos + ' termo(s)' + (r.enviado_para ? ' enviados para ' + r.enviado_para.join(', ') : '') + (r.aviso ? ' — ' + r.aviso : '') });
    }
    props.setProperty('FERR_TERMOS_ESTADO', JSON.stringify(estado));
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function ferrRotinaTermosContinuar() { ferrRotinaTermos(); }

function ferrAgendarContinuacao_() {
  ScriptApp.newTrigger('ferrRotinaTermosContinuar').timeBased().after(60 * 1000).create();
}

/** Todo dia às 17h30: avisa almoxarifes e gestores sobre devoluções em atraso e manutenções vencidas. */
function ferrRotinaAlertas() {
  Repo.reiniciar();
  if (!ferrModuloAtivo_()) return;
  var agora = agoraIso_();
  var func = ferrMapa_('FUNCIONARIOS');
  var eqs = ferrMapa_('EQUIPAMENTOS');
  var ctx = contextoSistema_();
  Repo.filtrar('OBRAS', function (o) { return o.ativo; }).forEach(function (obra) {
    var atrasados = Repo.filtrar('EMPRESTIMOS', function (e) { return e.aberto && e.obra_id === obra.id && e.prazo && e.prazo < agora; });
    var vencidas = Repo.filtrar('MANUTENCOES', function (m) { return m.aberta && m.obra_id === obra.id && m.previsao && m.previsao < agora; });
    if (!atrasados.length && !vencidas.length) return;
    var dest = ferrDestinatariosObra_(obra.id);
    if (!dest.length || typeof MailApp === 'undefined' || MailApp.getRemainingDailyQuota() < dest.length) return;
    var tab = function (cab, linhas) {
      return '<table style="border-collapse:collapse;font-family:Arial;font-size:13px"><tr>' + cab.map(function (c) {
        return '<th style="background:#003DA5;color:#fff;padding:4px 6px;text-align:left">' + ferrEsc_(c) + '</th>'; }).join('') + '</tr>' +
        linhas.map(function (l) { return '<tr>' + l.map(function (c) { return '<td style="border:1px solid #ccd;padding:4px 6px">' + ferrEsc_(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
    };
    var html = '<p>Obra <b>' + ferrEsc_(obra.codigo) + '</b> — situação às ' + ferrEsc_(ferrFmt_(agora).slice(11)) + '.</p>';
    if (atrasados.length) {
      html += '<h3 style="color:#BA0C2F">Devoluções em atraso (' + atrasados.length + ')</h3>' + tab(['Funcionário', 'Equipamento', 'Lacre/Patrimônio', 'Prazo'],
        atrasados.map(function (e) { return [func[e.funcionario_id] ? func[e.funcionario_id].nome : '', e.descricao, e.lacre_numero || e.patrimonio, ferrFmt_(e.prazo)]; }));
    }
    if (vencidas.length) {
      html += '<h3 style="color:#003DA5">Manutenções com retorno vencido (' + vencidas.length + ')</h3>' + tab(['Equipamento', 'Motivo', 'Previsão'],
        vencidas.map(function (m) { return [eqs[m.equipamento_id] ? ferrRotuloEq_(eqs[m.equipamento_id]) : '', m.motivo, ferrFmt_(m.previsao)]; }));
    }
    html += '<p style="color:#666">Mensagem automática do sistema DIRECIONAL – Gestão Integrada de Obras.</p>';
    MailApp.sendEmail({ to: dest.join(','), subject: 'DIRECIONAL – Ferramentaria – Obra ' + obra.codigo + ': ' + atrasados.length + ' atraso(s)', htmlBody: html,
      name: 'DIRECIONAL Ferramentaria' });
    Audit.registrar(ctx, { acao: 'FERR_ALERTA', obra_id: obra.id, detalhe: atrasados.length + ' atraso(s), ' + vencidas.length + ' manutenção(ões) vencida(s) → ' + dest.join(', ') });
  });
  SpreadsheetApp.flush();
}

/* ============================== ações da API ============================== */
var FERR_ACOES = {
  'arq.enviar': { auth: true, escrita: true, fn: function (ctx, d) { return FerrArq.enviar(ctx, d); } },
  'arq.obter': { auth: true, escrita: false, fn: function (ctx, d) { return FerrArq.obter(ctx, d); } },
  'ferr.dossie': { auth: true, escrita: false, fn: function (ctx, d) { return FerrConsulta.dossie(ctx, d); } },
  'ferr.relatorio': { auth: true, escrita: false, fn: function (ctx, d) { return FerrConsulta.relatorio(ctx, d); } },
  'ferr.importar': { auth: true, escrita: true, fn: function (ctx, d) { return FerrImport.importar(ctx, d); } },
  'ferr.termos.listar': { auth: true, escrita: false, fn: function (ctx, d) { return FerrTermos.listar(ctx, d); } },
  'ferr.termos.gerar': { auth: true, escrita: true, fn: function (ctx, d) { return FerrTermos.gerar(ctx, d); } },
  'ferr.termos.baixar': { auth: true, escrita: false, fn: function (ctx, d) { return FerrTermos.baixar(ctx, d); } },
  'ferr.termo.individual': { auth: true, escrita: false, fn: function (ctx, d) { return FerrTermos.individual(ctx, d); } }
};
