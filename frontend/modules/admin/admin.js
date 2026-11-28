/**
 * Administração: obras, usuários e acessos, módulos, parâmetros e auditoria.
 * Cadastros passam pela fila de sincronização (funcionam offline).
 * Gerar PIN, desbloquear e consultar auditoria exigem conexão.
 */
import { h, trocar, icone, toast, modal, campo, valoresForm, vazio, selo, dataHora, paginar, barraPaginas, normalizar, confirmar } from '../../core/ui.js';
import { auth } from '../../core/auth.js';
import { db } from '../../core/db.js';
import { sync } from '../../core/sync.js';
import { chamar, conexao } from '../../core/api.js';

const ABAS = [
  { id: 'obras', rotulo: 'Obras', icone: 'obra', perm: 'obras.ver', tela: abaObras },
  { id: 'usuarios', rotulo: 'Usuários e acessos', icone: 'usuario', perm: 'usuarios.ver', tela: abaUsuarios },
  { id: 'modulos', rotulo: 'Módulos', icone: 'modulos', perm: 'modulos.editar', tela: abaModulos },
  { id: 'parametros', rotulo: 'Parâmetros', icone: 'admin', perm: 'parametros.editar', tela: abaParametros },
  { id: 'auditoria', rotulo: 'Auditoria', icone: 'auditoria', perm: 'auditoria.ver', tela: abaAuditoria }
];

export async function telaAdmin(raiz, { params, navegar }) {
  if (!auth.tem('admin.acessar')) return navegar('/menu');
  const abas = ABAS.filter((a) => auth.tem(a.perm));
  const atual = abas.find((a) => a.id === params[0]) || abas[0];
  const area = h('div', { class: 'admin-area' });
  trocar(raiz, h('section', { class: 'conteudo' },
    h('h1', { class: 'titulo-tela' }, 'Administração'),
    h('nav', { class: 'abas', 'aria-label': 'Seções da administração' }, abas.map((a) =>
      h('a', { href: '#/admin/' + a.id, class: 'aba' + (a === atual ? ' aba-ativa' : ''), 'aria-current': a === atual ? 'page' : null },
        icone(a.icone), h('span', {}, a.rotulo)))),
    area));
  return atual.tela(area, { navegar });
}

const pendenteSelo = (r) => (r._pendente ? selo('Aguardando sincronização', 'alerta') : null);

function barraBusca(placeholder, aoBuscar, acao) {
  const input = h('input', { type: 'search', placeholder, 'aria-label': placeholder, oninput: (e) => aoBuscar(e.target.value) });
  return h('div', { class: 'barra' }, h('div', { class: 'busca' }, icone('busca'), input), acao);
}

/* ================= OBRAS ================= */
async function abaObras(area) {
  let termo = '';
  let pagina = 1;
  const lista = h('div');
  const podeEditar = auth.tem('obras.editar');

  const desenhar = async () => {
    const todas = (await db.todos('OBRAS')).sort((a, b) => a.codigo.localeCompare(b.codigo));
    const t = normalizar(termo);
    const filtradas = todas.filter((o) => !t || normalizar([o.codigo, o.nome, o.cidade].join(' ')).includes(t));
    const pag = paginar(filtradas, pagina, 20);
    trocar(lista, 
      pag.total ? h('ul', { class: 'lista-cards' }, pag.itens.map((o) => h('li', { class: 'item' + (o.ativo ? '' : ' inativo') },
        h('div', { class: 'item-principal' }, h('strong', {}, o.codigo), h('span', {}, o.nome || '—'),
          h('small', {}, [o.cidade, o.uf].filter(Boolean).join('/') || 'Cidade não informada')),
        h('div', { class: 'item-selos' }, o.ativo ? selo('Ativa', 'ok') : selo('Inativa', 'neutro'), pendenteSelo(o)),
        podeEditar ? h('button', { class: 'btn btn-sec', onclick: () => formObra(o) }, icone('editar'), 'Editar') : null)))
        : vazio('Nenhuma obra encontrada.', 'obra'),
      barraPaginas(pag, (p) => { pagina = p; desenhar(); }));
  };

  const formObra = async (o) => {
    const novo = !o;
    const form = h('form', { class: 'form' },
      campo('Código da obra *', h('input', { name: 'codigo', required: true, maxlength: 20, value: o?.codigo || '', placeholder: 'Ex.: 747C', autocapitalize: 'characters' })),
      campo('Nome do empreendimento', h('input', { name: 'nome', maxlength: 120, value: o?.nome || '' })),
      h('div', { class: 'form-linha' },
        campo('Cidade', h('input', { name: 'cidade', maxlength: 80, value: o?.cidade || '' })),
        campo('UF', h('input', { name: 'uf', maxlength: 2, value: o?.uf || 'PE', class: 'input-curto' }))),
      campo('Regional', h('input', { name: 'regional', maxlength: 40, value: o?.regional || 'PE' })),
      campo('Observações', h('textarea', { name: 'observacoes', maxlength: 500, rows: 3 }, o?.observacoes || '')),
      novo ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ativo', checked: o.ativo }), 'Obra ativa'));
    await modal(novo ? 'Nova obra' : 'Editar obra ' + o.codigo, form, [
      { texto: 'Cancelar', valor: null },
      { texto: 'Salvar', classe: 'btn-pri', fn: async (fechar) => {
        if (!form.reportValidity()) return;
        const v = valoresForm(form);
        const codigo = v.codigo.toUpperCase();
        const dup = (await db.todos('OBRAS')).find((x) => x.codigo === codigo && x.id !== o?.id);
        if (dup) return toast('Já existe uma obra com este código.', 'erro');
        const id = o?.id || crypto.randomUUID();
        const payload = { id, codigo, nome: v.nome, cidade: v.cidade, uf: v.uf.toUpperCase(), regional: v.regional,
          observacoes: v.observacoes, ativo: novo ? true : v.ativo, obra_id: id, versao: o?.versao };
        await sync.enfileirar('obra.salvar', payload, { versao_base: o?.versao ?? null, descricao: (novo ? 'Nova obra ' : 'Alterar obra ') + codigo });
        toast(conexao.online ? 'Obra salva.' : 'Obra salva no aparelho. Será enviada quando houver internet.', 'ok');
        fechar(true);
        desenhar();
      } }
    ]);
  };

  trocar(area, 
    barraBusca('Buscar por código, nome ou cidade', (v) => { termo = v; pagina = 1; desenhar(); },
      podeEditar ? h('button', { class: 'btn btn-pri', onclick: () => formObra(null) }, icone('mais'), 'Nova obra') : null),
    lista);
  await desenhar();
  return sync.ouvir(desenhar);
}

/* ================= USUÁRIOS ================= */
async function abaUsuarios(area) {
  let termo = '';
  let pagina = 1;
  const lista = h('div');
  const podeEditar = auth.tem('usuarios.editar');

  const desenhar = async () => {
    const [usuarios, perfis, vinculos, obras] = await Promise.all([db.todos('USUARIOS'), db.todos('PERFIS'), db.todos('USUARIO_OBRA'), db.todos('OBRAS')]);
    const perfilDe = (id) => perfis.find((p) => p.id === id)?.nome || '—';
    const obrasDe = (u) => vinculos.filter((v) => v.usuario_ref === u.id && v.ativo)
      .map((v) => obras.find((o) => o.id === v.obra_ref)?.codigo).filter(Boolean).sort();
    const t = normalizar(termo);
    const filtrados = usuarios.filter((u) => !t || normalizar([u.nome, u.email, perfilDe(u.perfil_id)].join(' ')).includes(t))
      .sort((a, b) => a.nome.localeCompare(b.nome));
    const pag = paginar(filtrados, pagina, 20);
    trocar(lista, 
      pag.total ? h('ul', { class: 'lista-cards' }, pag.itens.map((u) => {
        const bloqueado = u.bloqueado_ate && new Date(u.bloqueado_ate) > new Date();
        const regional = perfis.find((p) => p.id === u.perfil_id)?.escopo === 'REGIONAL';
        return h('li', { class: 'item' + (u.ativo ? '' : ' inativo') },
          h('div', { class: 'item-principal' }, h('strong', {}, u.nome), h('span', {}, u.email),
            h('small', {}, perfilDe(u.perfil_id) + ' · ' + (regional ? 'Todas as obras' : (obrasDe(u).join(', ') || 'Sem obras')))),
          h('div', { class: 'item-selos' }, u.ativo ? null : selo('Inativo', 'neutro'), bloqueado ? selo('Bloqueado', 'erro') : null,
            u.pin_definido === false ? selo('Sem PIN', 'alerta') : (u.pin_trocar ? selo('PIN provisório', 'info') : null), pendenteSelo(u)),
          podeEditar ? h('button', { class: 'btn btn-sec', onclick: () => formUsuario(u) }, icone('editar'), 'Editar') : null);
      })) : vazio('Nenhum usuário encontrado.', 'usuario'),
      barraPaginas(pag, (p) => { pagina = p; desenhar(); }));
  };

  const formUsuario = async (u) => {
    const novo = !u;
    const [perfis, obras, vinculos] = await Promise.all([db.todos('PERFIS'), db.todos('OBRAS'), db.todos('USUARIO_OBRA')]);
    const meus = vinculos.filter((v) => u && v.usuario_ref === u.id);
    const ativasIds = meus.filter((v) => v.ativo).map((v) => v.obra_ref);
    const ehEu = u && u.id === auth.usuario.id;
    const form = h('form', { class: 'form' },
      campo('Nome completo *', h('input', { name: 'nome', required: true, maxlength: 120, value: u?.nome || '' })),
      campo('E-mail corporativo *', h('input', { name: 'email', type: 'email', required: true, value: u?.email || '', placeholder: 'nome@direcional.com.br' })),
      campo('Perfil *', h('select', { name: 'perfil_id', required: true, disabled: ehEu },
        h('option', { value: '' }, 'Selecione…'),
        perfis.filter((p) => p.ativo).map((p) => h('option', { value: p.id, selected: u?.perfil_id === p.id }, p.nome)))),
      h('fieldset', { class: 'obras-check' }, h('legend', {}, 'Obras autorizadas'),
        h('small', {}, 'Perfis regionais (Administrador, Gestor regional) acessam todas as obras automaticamente.'),
        h('div', { class: 'grade-check' }, obras.filter((o) => o.ativo).sort((a, b) => a.codigo.localeCompare(b.codigo)).map((o) =>
          h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'obra_' + o.id, checked: ativasIds.includes(o.id) }), o.codigo)))),
      novo || ehEu ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ativo', checked: u.ativo }), 'Usuário ativo'),
      novo ? h('p', { class: 'ajuda' }, 'Depois de salvar e sincronizar, use "Gerar PIN provisório" para liberar o primeiro acesso.') : null);

    const online = conexao.online && !u?._pendente;
    const acoesExtras = novo ? [] : [
      { texto: 'Gerar PIN provisório', classe: 'btn-sec', fn: async (fecharEdicao) => {
        if (!online) return toast('Gerar PIN exige internet e o usuário já sincronizado.', 'erro');
        if (!(await confirmar('Gerar PIN provisório', `Um novo PIN será criado para ${u.email}. O PIN anterior deixa de funcionar e as sessões abertas são encerradas.`, 'Gerar PIN'))) return;
        try {
          const r = await chamar('admin.pin.gerar', { usuario_id: u.id });
          await db.put('USUARIOS', r.usuario);
          fecharEdicao(null);
          modal('PIN provisório', h('div', { class: 'pin-gerado' },
            h('p', {}, `Entregue este PIN a ${u.nome} pessoalmente. Ele aparece só agora e terá que ser trocado no primeiro acesso.`),
            h('output', { class: 'pin-grande', 'data-teste': 'pin-gerado' }, r.pin)), [{ texto: 'Entendi', valor: true, classe: 'btn-pri' }]);
          desenhar();
        } catch (e) { toast(e.message, 'erro'); }
      } },
      { texto: 'Desbloquear', classe: 'btn-sec', fn: async () => {
        if (!online) return toast('Desbloquear exige internet.', 'erro');
        try { const r = await chamar('admin.desbloquear', { usuario_id: u.id }); await db.put('USUARIOS', r.usuario); toast('Usuário desbloqueado.', 'ok'); desenhar(); }
        catch (e) { toast(e.message, 'erro'); }
      } }
    ];

    await modal(novo ? 'Novo usuário' : 'Editar usuário', form, [
      ...acoesExtras,
      { texto: 'Cancelar', valor: null },
      { texto: 'Salvar', classe: 'btn-pri', fn: async (fechar) => {
        if (!form.reportValidity()) return;
        const v = valoresForm(form);
        const email = v.email.toLowerCase();
        const dup = (await db.todos('USUARIOS')).find((x) => x.email === email && x.id !== u?.id);
        if (dup) return toast('Já existe um usuário com este e-mail.', 'erro');
        const id = u?.id || crypto.randomUUID();
        await sync.enfileirar('usuario.salvar', { id, nome: v.nome, email, perfil_id: ehEu ? u.perfil_id : v.perfil_id,
          ativo: novo || ehEu ? true : v.ativo, pin_definido: u ? u.pin_definido : false, pin_trocar: u ? u.pin_trocar : true },
        { versao_base: u?.versao ?? null, descricao: (novo ? 'Novo usuário ' : 'Alterar usuário ') + email });
        // vínculos com obras: cria os novos e desativa os removidos
        for (const o of obras.filter((x) => x.ativo)) {
          const marcado = !!v['obra_' + o.id];
          const existente = meus.find((x) => x.obra_ref === o.id);
          if (marcado && !existente) {
            await sync.enfileirar('vinculo.salvar', { id: crypto.randomUUID(), usuario_ref: id, obra_ref: o.id, obra_id: o.id, ativo: true },
              { obra_id: o.id, descricao: `Acesso de ${email} à obra ${o.codigo}` });
          } else if (existente && existente.ativo !== marcado) {
            await sync.enfileirar('vinculo.salvar', { ...existente, _pendente: undefined, ativo: marcado },
              { obra_id: o.id, versao_base: existente.versao, descricao: `${marcado ? 'Reativar' : 'Remover'} acesso de ${email} à obra ${o.codigo}` });
          }
        }
        toast(conexao.online ? 'Usuário salvo.' : 'Usuário salvo no aparelho. Será enviado quando houver internet.', 'ok');
        fechar(true);
        desenhar();
      } }
    ]);
  };

  trocar(area, 
    barraBusca('Buscar por nome, e-mail ou perfil', (v) => { termo = v; pagina = 1; desenhar(); },
      podeEditar ? h('button', { class: 'btn btn-pri', onclick: () => formUsuario(null) }, icone('mais'), 'Novo usuário') : null),
    lista);
  await desenhar();
  return sync.ouvir(desenhar);
}

/* ================= MÓDULOS ================= */
async function abaModulos(area) {
  const desenhar = async () => {
    const mods = (await db.todos('MODULOS')).sort((a, b) => a.ordem - b.ordem);
    trocar(area, h('p', { class: 'ajuda' }, 'Módulos desativados somem do menu de todos os usuários. Nenhum dado é apagado.'),
      h('ul', { class: 'lista-cards' }, mods.map((m) => h('li', { class: 'item' },
        icone(m.icone, 'ico ico-medio'),
        h('div', { class: 'item-principal' }, h('strong', {}, m.nome),
          h('small', {}, m.disponivel ? 'Disponível · versão ' + (m.versao_modulo || '—') : `Em desenvolvimento · Fase ${m.fase}`)),
        h('div', { class: 'item-selos' }, pendenteSelo(m)),
        m.codigo === 'ADMIN' ? selo('Sempre ativo', 'neutro') :
          h('label', { class: 'interruptor' }, h('input', { type: 'checkbox', checked: m.ativo, 'aria-label': 'Ativar ' + m.nome,
            onchange: async (e) => {
              await sync.enfileirar('modulo.salvar', { ...m, _pendente: undefined, ativo: e.target.checked },
                { versao_base: m.versao, descricao: (e.target.checked ? 'Ativar' : 'Desativar') + ' módulo ' + m.nome });
              desenhar();
            } }), h('span', {}))))));
  };
  await desenhar();
  return sync.ouvir(desenhar);
}

/* ================= PARÂMETROS ================= */
async function abaParametros(area) {
  const desenhar = async () => {
    const ps = (await db.todos('PARAMETROS')).filter((p) => p.escopo === 'GLOBAL').sort((a, b) => a.chave.localeCompare(b.chave));
    trocar(area, h('ul', { class: 'lista-cards' }, ps.map((p) => {
      const input = h('input', { value: p.valor, 'aria-label': p.descricao, class: 'input-param' });
      return h('li', { class: 'item' },
        h('div', { class: 'item-principal' }, h('strong', {}, p.descricao), h('small', {}, p.chave)),
        input, pendenteSelo(p),
        h('button', { class: 'btn btn-sec', onclick: async () => {
          if (input.value.trim() === p.valor) return;
          await sync.enfileirar('parametro.salvar', { ...p, _pendente: undefined, valor: input.value.trim() },
            { versao_base: p.versao, descricao: 'Parâmetro ' + p.chave });
          toast('Parâmetro salvo.', 'ok');
        } }, 'Salvar'));
    })));
  };
  await desenhar();
  return sync.ouvir(desenhar);
}

/* ================= AUDITORIA ================= */
const ACOES_AUDITORIA = ['LOGIN_OK', 'LOGIN_FALHA', 'BLOQUEIO', 'DESBLOQUEIO', 'LOGOUT', 'SESSAO_RENOVADA', 'PIN_ALTERADO', 'PIN_PROVISORIO',
  'OBRA_CRIADA', 'OBRA_ALTERADA', 'USUARIO_CRIADO', 'USUARIO_ALTERADO', 'ACESSO_CONCEDIDO', 'ACESSO_ALTERADO', 'MODULO_ALTERADO',
  'PARAMETRO_ALTERADO', 'SYNC_CONFLITO', 'SYNC_DESCARTE', 'BACKUP', 'DEMO_REMOVIDO'];

async function abaAuditoria(area) {
  const obras = (await db.todos('OBRAS')).sort((a, b) => a.codigo.localeCompare(b.codigo));
  const codigoObra = (id) => obras.find((o) => o.id === id)?.codigo || '';
  const resultado = h('div');
  const form = h('form', { class: 'filtros', onsubmit: (e) => { e.preventDefault(); buscar(1); } },
    campo('De', h('input', { type: 'date', name: 'de' })),
    campo('Até', h('input', { type: 'date', name: 'ate' })),
    campo('Obra', h('select', { name: 'obra_id' }, h('option', { value: '' }, 'Todas'), obras.map((o) => h('option', { value: o.id }, o.codigo)))),
    campo('Usuário (e-mail)', h('input', { name: 'usuario', type: 'search' })),
    campo('Ação', h('select', { name: 'acao' }, h('option', { value: '' }, 'Todas'), ACOES_AUDITORIA.map((a) => h('option', { value: a }, a)))),
    h('div', { class: 'filtros-botoes' },
      h('button', { class: 'btn btn-pri', type: 'submit' }, icone('busca'), 'Consultar'),
      h('button', { class: 'btn btn-sec', type: 'button', onclick: () => exportar() }, 'Exportar CSV')));

  const filtros = () => Object.fromEntries(new FormData(form));

  async function buscar(pagina) {
    if (!conexao.online) { trocar(resultado, vazio('A auditoria é consultada direto no servidor. Conecte-se à internet.', 'nuvemOff')); return; }
    trocar(resultado, h('p', { class: 'carregando' }, 'Consultando…'));
    try {
      const r = await chamar('admin.auditoria', { ...filtros(), pagina, tamanho: 50 });
      const info = { pagina: r.pagina, paginas: Math.max(1, Math.ceil(r.total / r.tamanho)), total: r.total };
      trocar(resultado, h('p', { class: 'ajuda' }, `${r.total} registro(s)`),
        r.itens.length ? h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela' },
          h('thead', {}, h('tr', {}, ['Data e hora', 'Usuário', 'Obra', 'Ação', 'Registro', 'Detalhe'].map((c) => h('th', {}, c)))),
          h('tbody', {}, r.itens.map((i) => h('tr', {},
            h('td', {}, dataHora(i.data_hora)), h('td', {}, i.usuario_email || '—'), h('td', {}, codigoObra(i.obra_id)),
            h('td', {}, selo(i.acao, /FALHA|BLOQUEIO|CONFLITO/.test(i.acao) ? 'erro' : 'neutro')),
            h('td', {}, i.entidade ? `${i.entidade} ${String(i.entidade_id).slice(0, 8)}` : ''),
            h('td', {}, i.detalhe || resumoMudanca(i))))))) : vazio('Nenhum registro para estes filtros.'),
        barraPaginas(info, buscar));
    } catch (e) { trocar(resultado, h('p', { class: 'msg-erro' }, e.message)); }
  }

  async function exportar() {
    if (!conexao.online) return toast('Exportar exige internet.', 'erro');
    const linhas = [];
    for (let p = 1; p <= 50; p++) {
      const r = await chamar('admin.auditoria', { ...filtros(), pagina: p, tamanho: 100 });
      linhas.push(...r.itens);
      if (p * 100 >= r.total) break;
    }
    const cab = ['data_hora', 'data_hora_local', 'usuario_email', 'obra', 'acao', 'entidade', 'entidade_id', 'detalhe', 'antes', 'depois', 'dispositivo_id', 'idempotency_key'];
    const esc = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = [cab.join(';')].concat(linhas.map((i) => [i.data_hora, i.data_hora_local, i.usuario_email, codigoObra(i.obra_id), i.acao,
      i.entidade, i.entidade_id, i.detalhe, i.antes ? JSON.stringify(i.antes) : '', i.depois ? JSON.stringify(i.depois) : '',
      i.dispositivo_id, i.idempotency_key].map(esc).join(';'))).join('\r\n');
    const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })),
      download: `auditoria_${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    toast(`${linhas.length} registro(s) exportado(s).`, 'ok');
  }

  trocar(area, form, resultado);
  buscar(1);
}

function resumoMudanca(i) {
  if (!i.antes || !i.depois) return '';
  const ignorar = ['versao', 'alterado_em', 'sincronizado_em', 'idempotency_key', 'alterado_por'];
  return Object.keys(i.depois).filter((k) => !ignorar.includes(k) && JSON.stringify(i.antes[k]) !== JSON.stringify(i.depois[k]))
    .map((k) => `${k}: ${i.antes[k] ?? '—'} → ${i.depois[k] ?? '—'}`).join('; ');
}
