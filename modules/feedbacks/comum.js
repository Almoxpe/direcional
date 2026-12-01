/**
 * Feedbacks — utilitários das telas: dados locais, permissões por obra, semanas, notas (mesma regra do servidor,
 * em calculo.js), estrelas de 1 a 5, fotos e assinaturas.
 */
import { h, icone, selo, modal, toast, vazio, dataHora } from '../../core/ui.js';
import { db } from '../../core/db.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { LocCalculo } from '../locacoes/calculo.js';
import { FbCalculo } from './calculo.js';

export { LocCalculo, FbCalculo };
export { ficha, mensagemFila, pendente } from '../reobra/comum.js';

export const SITUACOES = {
  RASCUNHO: { nome: 'Rascunho', tipo: 'alerta' },
  CONCLUIDA: { nome: 'Concluída', tipo: 'info' },
  CONVERSADA: { nome: 'Conversada', tipo: 'ok' }
};
export const SIT_ACAO = {
  ABERTA: { nome: 'Aberta', tipo: 'info' },
  ANDAMENTO: { nome: 'Em andamento', tipo: 'alerta' },
  CONCLUIDA: { nome: 'Concluída', tipo: 'ok' },
  CANCELADA: { nome: 'Cancelada', tipo: 'neutro' }
};
export const NOMES_NOTA = { 1: 'Muito abaixo', 2: 'Abaixo', 3: 'Dentro do esperado', 4: 'Acima', 5: 'Muito acima' };
export const MAX_FOTOS = 3;

export const seloSituacao = (s) => selo(SITUACOES[s]?.nome || s, SITUACOES[s]?.tipo || 'neutro');
export const seloAcao = (a, hojeTxt) => (FbCalculo.acaoAtrasada(a, hojeTxt) ? selo('Atrasada', 'erro') : selo(SIT_ACAO[a.situacao]?.nome || a.situacao, SIT_ACAO[a.situacao]?.tipo || 'neutro'));

export const hoje = () => LocCalculo.hoje(new Date());
export const fmtDia = (d) => (d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—');
export const fmtSemana = (seg) => (seg ? fmtDia(seg).slice(0, 5) + ' a ' + fmtDia(FbCalculo.sexta(seg)) : '—');
export const notaTxt = (n) => (Number(n) > 0 ? (Math.round(Number(n) * 100) / 100).toLocaleString('pt-BR') : '—');
export const nomeUsuario = () => auth.usuario?.nome || auth.usuario?.email || '';
export const ehEu = (m) => !!m?.email && String(m.email).toLowerCase() === String(auth.usuario?.email || '').toLowerCase();

/** Selo colorido da nota (vermelho abaixo do limite, verde a partir de 4). */
export function seloNota(n, limite = 2.5) {
  if (!(Number(n) > 0)) return selo('Sem nota', 'neutro');
  return selo('Nota ' + notaTxt(n), Number(n) < limite ? 'erro' : Number(n) >= 4 ? 'ok' : 'info');
}

async function params() {
  const ps = (await db.todos('PARAMETROS')).filter((x) => x.escopo === 'GLOBAL');
  const v = (k, p) => { const x = ps.find((y) => y.chave === k); return x && x.valor !== '' && x.valor !== undefined ? x.valor : p; };
  return {
    prazo: Number(v('FB_PRAZO_DIAS_UTEIS', 3)), limite: Number(String(v('FB_NOTA_ALERTA', '2.5')).replace(',', '.')) || 2.5,
    versaoCiencia: String(v('FB_LGPD_VERSAO', '1')), textoCiencia: v('FB_LGPD_TEXTO', ''), cienciaAprovada: String(v('FB_LGPD_APROVADO', 'NAO')).toUpperCase() === 'SIM'
  };
}

/** Permissão do usuário naquela obra (o vínculo pode ter um perfil diferente do padrão). */
export function podeNa(d, perm, obraId) {
  if (auth.tem('*')) return true;
  if (!obraId || obraId === 'REGIONAL') return auth.tem(perm);
  const o = d.obrasL[obraId];
  if (o && Array.isArray(o.minhas_perms) && o.minhas_perms.length) return o.minhas_perms.includes(perm);
  return auth.tem(perm);
}
export const pode = (perm) => auth.tem(perm);

/* ---------------- dados locais ---------------- */
export async function dadosFb(obraId) {
  const nomes = ['FB_OBRAS', 'CRITERIOS_FB', 'EQUIPES_FB', 'MEMBROS_FB', 'AVALIACOES_FB', 'INDIVIDUAIS_FB', 'ACOES_FB', 'ARQUIVOS_FB', 'FB_FUNCIONARIOS'];
  const [obras, criterios, equipes, membros, avaliacoes, fichas, acoes, arquivos, funcionarios] = await Promise.all(nomes.map((t) => db.todos(t)));
  const d = { obraId, criterios, equipes, membros, avaliacoes, fichas, acoes, arquivos, funcionarios, ...(await params()) };
  d.regional = obraId === 'REGIONAL';
  d.obrasL = Object.fromEntries(obras.map((o) => [o.id, o]));
  const naObra = (x) => (d.regional ? !!d.obrasL[x.obra_id] : x.obra_id === obraId);
  d.codObra = (id) => d.obrasL[id]?.codigo || '—';
  d.pode = (perm, oid = obraId) => podeNa(d, perm, oid);
  d.hoje = hoje();
  d.equipe = equipes.find((e) => e.obra_id === obraId && e.ativo !== false) || null;
  d.criteriosAtivos = criterios.filter((c) => c.ativo !== false).sort((a, b) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || a.nome.localeCompare(b.nome, 'pt-BR'))
    .map((c) => ({ id: c.id, nome: c.nome, peso: Number(c.peso) > 0 ? Number(c.peso) : 1, descricao: c.descricao }));
  d.membrosObra = membros.filter((m) => m.ativo !== false && naObra(m)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  d.ativos = d.membrosObra.filter((m) => !m.saida);
  d.membro = (id) => membros.find((m) => m.id === id);
  d.avaliacoesObra = avaliacoes.filter((a) => a.ativo !== false && naObra(a)).sort((a, b) => (a.semana_inicio < b.semana_inicio ? 1 : -1));
  d.avaliacao = (id) => avaliacoes.find((a) => a.id === id);
  d.daSemana = (seg, oid = obraId) => avaliacoes.find((a) => a.ativo !== false && a.obra_id === oid && a.semana_inicio === seg) || null;
  d.fichasDe = (avId) => fichas.filter((f) => f.ativo !== false && f.avaliacao_id === avId);
  d.acoesObra = acoes.filter((a) => a.ativo !== false && naObra(a));
  d.acoesDe = (avId) => acoes.filter((a) => a.ativo !== false && a.avaliacao_id === avId);
  d.membrosSemana = (seg) => d.membrosObra.filter((m) => FbCalculo.naSemana(m, seg));
  d.cienciaOk = (m) => !!m.ciencia_em && String(m.ciencia_versao) === d.versaoCiencia;
  /** Motivo pelo qual o usuário não pode preencher a ficha ('' = pode). Mesma regra do servidor. */
  d.bloqueioFicha = (m, oid = obraId) => {
    if (ehEu(m)) return 'É você: a sua ficha é preenchida pelo Supervisor.';
    if (m.lider && !d.pode('fb.retificar', oid)) return 'Almoxarife responsável: a ficha é preenchida pelo Supervisor.';
    return '';
  };
  d.foraDoPrazo = (seg) => FbCalculo.foraDoPrazo(seg, d.hoje, d.prazo);
  d.prazoDe = (seg) => FbCalculo.prazo(seg, d.prazo);
  return d;
}

/** Semanas desde a entrada do primeiro componente, com prazo vencido e sem avaliação concluída. */
export function semanasPendentes(d, oid = d.obraId) {
  const ms = d.membrosObra.filter((m) => m.obra_id === oid);
  if (!ms.length) return [];
  const ini = FbCalculo.segunda(ms.reduce((x, m) => (!x || m.entrada < x ? m.entrada : x), ''));
  const desde = LocCalculo.txt(LocCalculo.dn(d.hoje) - 7 * 12);
  return FbCalculo.semanas(ini > desde ? ini : desde, FbCalculo.semanaAnterior(d.hoje))
    .filter((s) => d.foraDoPrazo(s) && ms.some((m) => FbCalculo.naSemana(m, s)))
    .filter((s) => { const a = d.daSemana(s, oid); return !a || a.situacao === 'RASCUNHO'; });
}

/** Indicadores da tela inicial, calculados no aparelho. */
export function indicadores(d) {
  const concl = d.avaliacoesObra.filter((a) => a.situacao !== 'RASCUNHO');
  const ultima = concl[0] || null;
  const ult4 = concl.slice(0, 4);
  const seg = FbCalculo.segunda(d.hoje), ant = FbCalculo.semanaAnterior(d.hoje);
  return {
    componentes: d.ativos.length,
    semCiencia: d.ativos.filter((m) => !d.cienciaOk(m)).length,
    ultima,
    media4: FbCalculo.media(ult4.map((a) => a.nota)),
    media4ind: FbCalculo.media(ult4.map((a) => a.media_individual)),
    estaSemana: d.regional ? null : d.daSemana(seg),
    semanaPassada: d.regional ? null : d.daSemana(ant),
    passadaNoPrazo: !d.foraDoPrazo(ant),
    pendentes: d.regional ? 0 : semanasPendentes(d).length,
    naoConversadas: d.avaliacoesObra.filter((a) => a.situacao === 'CONCLUIDA').length,
    atrasadas: d.acoesObra.filter((a) => FbCalculo.acaoAtrasada(a, d.hoje)).length,
    abertas: d.acoesObra.filter((a) => a.situacao === 'ABERTA' || a.situacao === 'ANDAMENTO').length
  };
}

/* ---------------- interface ---------------- */
export function cabecalhoFb(titulo, obra, extra = null, voltar = '#/feedbacks', voltarNome = 'Feedbacks') {
  return h('div', { class: 'ferr-cab' },
    h('a', { href: voltar, class: 'btn-link' }, icone('voltar'), voltarNome),
    h('h1', { class: 'titulo-tela' }, titulo, obra ? h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo) : null),
    extra);
}

/** Estrelas de 1 a 5 (botões grandes). valor/aoMudar; somenteLeitura mostra só a nota. */
export function estrelas(valor, aoMudar, { rotulo = '', teste = '', somenteLeitura = false } = {}) {
  let atual = Number(valor) || 0;
  const legenda = h('small', { class: 'estrelas-legenda' });
  const botoes = [1, 2, 3, 4, 5].map((n) => h('button', {
    type: 'button', class: 'estrela', role: 'radio', 'aria-label': `${n} – ${NOMES_NOTA[n]}`, 'data-teste': teste ? `${teste}-${n}` : null,
    disabled: somenteLeitura, onclick: () => { atual = n; pintar(); aoMudar?.(n); }
  }, '★'));
  const pintar = () => {
    botoes.forEach((b, i) => { b.classList.toggle('ligada', i < atual); b.setAttribute('aria-checked', String(i + 1 === atual)); });
    legenda.textContent = atual ? `${atual} – ${NOMES_NOTA[atual]}` : 'Sem nota';
  };
  pintar();
  return h('div', { class: 'estrelas-linha' + (somenteLeitura ? ' estrelas-ro' : '') },
    rotulo ? h('span', { class: 'estrelas-rotulo' }, rotulo) : null,
    h('div', { class: 'estrelas', role: 'radiogroup', 'aria-label': rotulo || 'Nota' }, botoes), legenda);
}

/** Notas de uma avaliação, critério a critério, só para leitura. */
export function tabelaNotas(notas, criterios) {
  if (!criterios?.length) return null;
  return h('div', { class: 'notas-lista' }, criterios.map((c) => estrelas(notas?.[c.id], null, { rotulo: c.nome, somenteLeitura: true })));
}

/** Barra horizontal da nota (1 a 5), usada na evolução. */
export function barraNota(n, limite) {
  const v = Number(n) || 0;
  return h('div', { class: 'barra-nota', title: notaTxt(v) },
    h('span', { class: 'barra-nota-cheia' + (v && v < limite ? ' baixa' : v >= 4 ? ' alta' : ''), style: `width:${Math.max(0, Math.min(100, (v / 5) * 100))}%` }),
    h('b', {}, notaTxt(v)));
}

/* ---------------- arquivos ---------------- */
export async function abrirArquivo(id) {
  const local = await db.get('arquivos', id);
  let r = local?.base64 ? { mime: local.mime, base64: String(local.base64).replace(/^data:[^,]*,/, ''), nome: local.nome || 'arquivo' } : null;
  if (!r) {
    if (!navigator.onLine) return toast('Arquivo indisponível sem internet.', 'erro');
    try { r = await chamar('fb.arq.obter', { id }); } catch (e) { return toast(e.message, 'erro'); }
  }
  modal('Arquivo', h('img', { src: `data:${r.mime};base64,${r.base64}`, alt: 'Arquivo', class: 'foto-grande' }));
}

/** Guarda uma imagem (foto ou assinatura em PNG) para envio. Devolve o registro guardado. */
export async function guardarImagem({ base64, mime, nome = '', obraId, tipo, avaliacaoId = '', membroId = '' }) {
  const { sync } = await import('../../core/sync.js');
  return sync.guardarArquivo({ id: crypto.randomUUID(), obra_id: obraId, tipo, mime, base64, nome, avaliacao_id: avaliacaoId, membro_id: membroId,
    acao: 'fb.arq.enviar', capturado_em: new Date().toISOString() });
}

/** Reduz a foto (maior lado 1280 px) e guarda para envio. */
export async function lerFoto(file, opcoes) {
  if (!file) return null;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast('Use uma foto (JPEG, PNG ou WebP).', 'erro'); return null; }
  const url = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = falha; r.readAsDataURL(file); });
  let base64 = url;
  try {
    const img = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = url; });
    const k = Math.min(1, 1280 / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    base64 = cv.toDataURL('image/jpeg', 0.82);
  } catch (e) { /* usa o original */ }
  if (base64.length > 5 * 1024 * 1024 * 1.37) { toast('Foto acima de 5 MB.', 'erro'); return null; }
  return guardarImagem({ ...opcoes, base64, mime: base64.startsWith('data:image/jpeg') ? 'image/jpeg' : file.type, nome: file.name, tipo: 'FOTO' });
}

/** Miniaturas de arquivos com botão para abrir. */
export function listaFotos(ids) {
  if (!ids || !ids.length) return null;
  return h('div', { class: 'docs-lista' }, ids.map((x, i) => h('div', { class: 'doc-item' }, icone('camera'),
    h('button', { type: 'button', class: 'btn-link', 'data-teste': 'abrir-arquivo', onclick: () => abrirArquivo(x) }, 'Foto ' + (i + 1)))));
}

const NOMES_MOV = { MEMBRO: 'Equipe', CIENCIA: 'Ciência do componente', AVALIACAO: 'Avaliação', INDIVIDUAL: 'Ficha individual', CONCLUSAO: 'Conclusão',
  CONVERSA: 'Feedback conversado', RETIFICACAO: 'Retificação', ACAO: 'Plano de ação', CRITERIO: 'Critério' };

export function linhaTempo(movs) {
  if (!movs || !movs.length) return vazio('Sem histórico registrado.', 'auditoria');
  return h('ol', { class: 'linha-tempo' }, movs.map((m) => h('li', { class: 'lt-item' },
    h('div', { class: 'lt-cab' }, h('strong', {}, m.tipo_nome || NOMES_MOV[m.tipo] || m.tipo), h('small', {}, dataHora(m.data_hora))),
    m.motivo ? h('p', {}, m.motivo) : null,
    h('small', { class: 'ajuda' }, 'Registrado por ' + (m.usuario || '—')))));
}
