/**
 * Feedbacks — avaliação da semana (parte da equipe, fichas individuais, plano de ação, fotos), conclusão,
 * feedback conversado (com assinatura opcional), retificação pelo Supervisor, histórico e lista de semanas.
 * Funciona sem internet: tudo vai para a fila e a nota aparece na hora (mesma regra do servidor).
 */
import { h, trocar, icone, toast, modal, campo, vazio, confirmar, dataHora, selo } from '../../core/ui.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { sync } from '../../core/sync.js';
import { padAssinatura } from '../ferramentaria/comum.js';
import {
  dadosFb, cabecalhoFb, FbCalculo, LocCalculo, estrelas, tabelaNotas, seloNota, seloSituacao, seloAcao, notaTxt, fmtDia, fmtSemana, nomeUsuario, ehEu,
  lerFoto, listaFotos, guardarImagem, abrirArquivo, linhaTempo, ficha, mensagemFila, pendente, MAX_FOTOS
} from './comum.js';
import { formAcao, formAcaoCampos } from './acoes.js';

const meuId = () => auth.usuario?.id || '';
const area = (valor, teste, ph) => h('textarea', { rows: 2, maxlength: 1500, 'data-teste': teste, placeholder: ph || '' }, valor || '');
const temAlgo = (x) => Object.keys(x.notas || {}).length || x.pontos_positivos || x.pontos_melhoria || x.observacoes;
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const diaSemana = (d) => DIAS[(LocCalculo.dn(d) + 4) % 7];

function textosLeitura(x) {
  return ficha([['Pontos positivos', x.pontos_positivos], ['Pontos de melhoria', x.pontos_melhoria], ['Observações', x.observacoes]]);
}

function infoRetificacao(x) {
  if (!(Number(x.retificacoes) > 0)) return null;
  return h('p', { class: 'ajuda' }, icone('editar'), ` Retificada ${x.retificacoes}× · última por ${x.retificada_por_nome || '—'} em ${dataHora(x.retificada_em)}: ${x.retificacao_motivo || ''}`);
}

/** Bloco de critérios com estrelas e nota calculada na hora. */
function blocoNotas(criterios, alvo, prefixo, aoMudar) {
  const nota = h('strong', { 'data-teste': prefixo + '-nota' });
  const pintar = () => { nota.textContent = notaTxt(FbCalculo.nota(alvo.notas, criterios)); };
  const linhas = criterios.map((c, i) => estrelas(alvo.notas[c.id], (n) => { alvo.notas[c.id] = n; pintar(); aoMudar?.(); },
    { rotulo: c.nome + (Number(c.peso) !== 1 ? ` (peso ${String(c.peso).replace('.', ',')})` : ''), teste: `${prefixo}-c${i}` }));
  pintar();
  return h('div', { class: 'notas-lista' }, linhas, h('p', { class: 'nota-calculada' }, 'Nota: ', nota));
}

function blocoTextos(alvo, prefixo, aoMudar) {
  const liga = (k, el) => { el.addEventListener('input', () => { alvo[k] = el.value; aoMudar?.(); }); return el; };
  return h('div', { class: 'form' },
    campo('Pontos positivos', liga('pontos_positivos', area(alvo.pontos_positivos, prefixo + '-positivos', 'O que foi bem nesta semana'))),
    campo('Pontos de melhoria', liga('pontos_melhoria', area(alvo.pontos_melhoria, prefixo + '-melhoria', 'O que precisa melhorar'))),
    campo('Observações', liga('observacoes', area(alvo.observacoes, prefixo + '-obs'))));
}

/* ============================== avaliação da semana ============================== */
export async function telaSemana(raiz, { obra, params, porId, navegar }) {
  let sujo = false;
  let estado = null;
  const montar = async () => {
    const d = await dadosFb(obra.id);
    let av, seg;
    if (porId) {
      av = d.avaliacao(params[0]);
      if (!av || av.ativo === false) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoFb('Avaliação', obra), vazio('Avaliação não encontrada neste aparelho.', 'auditoria')));
      seg = av.semana_inicio;
    } else {
      seg = params[0];
      if (!FbCalculo.ehSegunda(seg) || seg > d.hoje) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoFb('Avaliação', obra), vazio('Semana inválida.', 'auditoria')));
      av = d.daSemana(seg);
    }
    const oid = av ? av.obra_id : obra.id;
    const obraAv = d.regional ? { codigo: d.codObra(oid) } : obra;
    const podeAvaliar = !d.regional && d.pode('fb.avaliar', oid);
    const individual = d.pode('fb.individual', oid);
    const criterios = av && Array.isArray(av.criterios) && av.criterios.length ? av.criterios : d.criteriosAtivos;
    const eqEditavel = podeAvaliar && (!av || av.situacao === 'RASCUNHO');
    const fichas = av ? d.fichasDe(av.id) : [];
    const membros = d.membrosSemana(seg).filter((m) => m.obra_id === oid);
    const fora = d.foraDoPrazo(seg);
    if (!estado || estado.seg !== seg) {
      estado = { seg, id: av ? av.id : crypto.randomUUID(), motivo: '', acoes: [],
        equipe: { notas: { ...(av?.notas || {}) }, pontos_positivos: av?.pontos_positivos || '', pontos_melhoria: av?.pontos_melhoria || '', observacoes: av?.observacoes || '',
          fotos: (av?.foto_ids || []).slice() },
        fichas: {} };
      membros.forEach((m) => {
        const f = fichas.find((x) => x.membro_id === m.id);
        estado.fichas[m.id] = { id: f ? f.id : crypto.randomUUID(), notas: { ...(f?.notas || {}) }, pontos_positivos: f?.pontos_positivos || '',
          pontos_melhoria: f?.pontos_melhoria || '', observacoes: f?.observacoes || '' };
      });
    }
    const marcar = () => { sujo = true; };

    /* ---------- cabeçalho e prazo ---------- */
    const cab = [];
    if (av) {
      cab.push(h('div', { class: 'item-selos' }, seloSituacao(av.situacao), av.situacao !== 'RASCUNHO' ? seloNota(av.nota, d.limite) : null,
        individual && Number(av.media_individual) > 0 ? selo('Média individual ' + notaTxt(av.media_individual), 'info') : null, pendente(av)));
      cab.push(h('p', { class: 'ajuda' }, `Avaliador: ${av.avaliador_nome || '—'}` + (av.concluida_em ? ` · concluída em ${dataHora(av.concluida_em)}` : '')));
      if (av.fora_prazo_motivo) cab.push(h('p', { class: 'ajuda' }, icone('relogio'), ' Lançada fora do prazo: ' + av.fora_prazo_motivo));
    }
    let motivoEl = null;
    if (podeAvaliar && (!av || av.situacao === 'RASCUNHO')) {
      if (!fora) cab.push(h('p', { class: 'ajuda' }, icone('relogio'), ` Prazo para avaliar: até ${diaSemana(d.prazoDe(seg))}, ${fmtDia(d.prazoDe(seg))}.`));
      else if (!av?.fora_prazo_motivo) {
        motivoEl = h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'motivo-fora', placeholder: 'Por que a avaliação está sendo lançada depois do prazo?' }, estado.motivo);
        motivoEl.addEventListener('input', () => { estado.motivo = motivoEl.value; marcar(); });
        cab.push(h('div', { class: 'bloco-alerta' }, icone('alerta'), h('div', {}, h('p', {}, `O prazo para avaliar esta semana terminou em ${fmtDia(d.prazoDe(seg))}. Informe o motivo:`), motivoEl)));
      }
    }

    /* ---------- parte da equipe ---------- */
    const secEquipe = h('section', { class: 'bloco', 'data-teste': 'parte-equipe' }, h('h2', {}, 'Avaliação da equipe'));
    if (!criterios.length) secEquipe.append(vazio('Não há critérios ativos. Peça ao Administrador para cadastrar.', 'alerta'));
    else if (eqEditavel) {
      const fotosEl = h('div');
      const desenharFotos = () => {
        trocar(fotosEl,
          estado.equipe.fotos.length ? h('div', { class: 'docs-lista' }, estado.equipe.fotos.map((x, i) => h('div', { class: 'doc-item' }, icone('camera'),
            h('button', { type: 'button', class: 'btn-link', onclick: () => abrirArquivo(x) }, 'Foto ' + (i + 1)),
            h('button', { type: 'button', class: 'btn-icone', 'aria-label': 'Remover foto', onclick: () => { estado.equipe.fotos.splice(i, 1); marcar(); desenharFotos(); } }, icone('fechar'))))) : null,
          estado.equipe.fotos.length < MAX_FOTOS ? h('label', { class: 'btn btn-sec' }, icone('camera'), `Adicionar foto (${estado.equipe.fotos.length}/${MAX_FOTOS})`,
            h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'data-teste': 'eq-foto', onchange: async (e) => {
              const reg = await lerFoto(e.target.files[0], { obraId: oid, avaliacaoId: estado.id });
              e.target.value = '';
              if (reg) { estado.equipe.fotos.push(reg.id); marcar(); desenharFotos(); }
            } })) : null);
      };
      desenharFotos();
      secEquipe.append(blocoNotas(criterios, estado.equipe, 'eq', marcar), blocoTextos(estado.equipe, 'eq', marcar), campo('Fotos (opcional)', fotosEl));
    } else if (av) {
      secEquipe.append(...[tabelaNotas(av.notas, criterios), textosLeitura(av), listaFotos(av.foto_ids), infoRetificacao(av)].filter(Boolean));
      if (av.situacao !== 'RASCUNHO' && !d.regional && d.pode('fb.retificar', oid) && av.avaliador_id !== meuId()) {
        secEquipe.append(h('button', { class: 'btn btn-sec', 'data-teste': 'retificar-equipe', onclick: () => retificar(av, null, criterios, oid, montar) }, icone('editar'), 'Retificar'));
      }
    } else secEquipe.append(vazio(podeAvaliar ? 'Ainda não avaliada.' : 'Ainda não avaliada pelo almoxarife.', 'auditoria'));

    /* ---------- fichas individuais ---------- */
    const editaveis = [];
    const semCiencia = [];
    let secFichas = null;
    if (individual) {
      secFichas = h('section', { class: 'bloco', 'data-teste': 'fichas' }, h('h2', {}, 'Fichas individuais'),
        h('p', { class: 'ajuda' }, 'Visíveis só para almoxarife, Supervisor, gestores e Administrador. O almoxarife responsável é avaliado pelo Supervisor; ninguém avalia a si mesmo.'));
      if (!membros.length) secFichas.append(vazio('Nenhum componente na equipe nesta semana.', 'equipe'));
      membros.forEach((m, k) => {
        const f = fichas.find((x) => x.membro_id === m.id);
        const titulo = h('div', { class: 'item-principal' }, h('strong', {}, m.nome), h('small', {}, [m.funcao, m.lider ? 'Almoxarife responsável' : ''].filter(Boolean).join(' · ')));
        const card = (selos, corpo, aberto = false) => h('details', { class: 'item ficha-ind', open: aberto, 'data-teste': 'ficha-' + k },
          h('summary', {}, titulo, h('div', { class: 'item-selos' }, selos)), corpo);
        if (f && f.situacao === 'CONCLUIDA') {
          const ret = !d.regional && d.pode('fb.retificar', oid) && !ehEu(m) && f.avaliador_id !== meuId()
            ? h('button', { class: 'btn btn-sec', 'data-teste': 'retificar-ficha-' + k, onclick: () => retificar(av, f, criterios, oid, montar) }, icone('editar'), 'Retificar') : null;
          secFichas.append(card([seloNota(f.nota, d.limite), pendente(f)], h('div', {}, tabelaNotas(f.notas, criterios), textosLeitura(f),
            h('p', { class: 'ajuda' }, 'Avaliador: ' + (f.avaliador_nome || '—')), infoRetificacao(f), ret)));
          return;
        }
        if (ehEu(m)) { secFichas.append(card([selo('Com o Supervisor', 'neutro')], h('p', { class: 'ajuda' }, 'A sua ficha é preenchida pelo Supervisor e aparece aqui depois de concluída.'))); return; }
        const bloq = d.bloqueioFicha(m, oid);
        if (!podeAvaliar || bloq) {
          secFichas.append(card([selo(bloq ? 'Aguardando Supervisor' : 'Pendente', 'alerta')], h('p', { class: 'ajuda' }, bloq || 'Ficha ainda não concluída.')));
          return;
        }
        if (!d.cienciaOk(m)) {
          semCiencia.push(m);
          secFichas.append(card([selo('Sem ciência', 'erro')], h('p', { class: 'ajuda' }, 'Antes da primeira ficha, registre a ciência do componente sobre a avaliação. ',
            d.pode('fb.equipes', oid) ? h('a', { href: '#/feedbacks/equipe', 'data-teste': 'ir-ciencia' }, 'Registrar ciência na Equipe') : '')));
          return;
        }
        editaveis.push(m);
        const alvo = estado.fichas[m.id];
        secFichas.append(card([f ? selo('Rascunho', 'alerta') : selo('A preencher', 'info'), pendente(f)],
          h('div', {}, blocoNotas(criterios, alvo, 'f' + k, marcar), blocoTextos(alvo, 'f' + k, marcar)), !f || !temAlgo(f)));
      });
    }

    /* ---------- plano de ação ---------- */
    let secAcoes = null;
    const podeAcoes = !d.regional && d.pode('fb.acoes', oid);
    const existentes = av ? d.acoesDe(av.id).filter((a) => individual || !a.membro_id) : [];
    if (podeAcoes || existentes.length) {
      const novas = h('div');
      const desenharNovas = () => trocar(novas, estado.acoes.map((ac, i) => h('div', { class: 'acao-nova', 'data-teste': 'acao-nova-' + i },
        formAcaoCampos(ac, membros, individual, marcar),
        h('button', { type: 'button', class: 'btn-link', onclick: () => { estado.acoes.splice(i, 1); desenharNovas(); } }, 'Remover'))));
      desenharNovas();
      secAcoes = h('section', { class: 'bloco', 'data-teste': 'plano-acao' }, h('h2', {}, 'Plano de ação'),
        existentes.length ? h('ul', { class: 'lista-cards' }, existentes.map((a) => h('li', { class: 'item' },
          h('div', { class: 'item-principal' }, h('strong', {}, a.descricao), h('small', {}, `${a.membro_id ? (d.membro(a.membro_id)?.nome || '—') : 'Equipe'} · ${a.responsavel} · prazo ${fmtDia(a.prazo)}`)),
          h('div', { class: 'item-selos' }, seloAcao(a, d.hoje), pendente(a))))) : null,
        novas,
        podeAcoes ? h('button', { type: 'button', class: 'btn btn-sec', 'data-teste': 'add-acao', onclick: () => {
          if (podeAvaliar && (eqEditavel || editaveis.length)) { estado.acoes.push({ id: crypto.randomUUID(), membro_id: '', descricao: '', responsavel: '', prazo: '' }); marcar(); desenharNovas(); } else formAcao(d, oid, av, membros).then((ok) => { if (ok) montar(); });
        } }, icone('mais'), 'Adicionar ação') : null);
    }

    /* ---------- conversa ---------- */
    let secConversa = null;
    if (av && av.situacao === 'CONVERSADA') {
      secConversa = h('section', { class: 'bloco', 'data-teste': 'conversa' }, h('h2', {}, 'Feedback conversado'),
        ficha([['Data', fmtDia(av.conversada_dia)], ['Registrado por', av.conversada_por_nome], ['Observação', av.conversa_obs]]),
        av.assinatura_id ? h('button', { class: 'btn-link', onclick: () => abrirArquivo(av.assinatura_id) }, icone('editar'), 'Ver assinatura') : h('p', { class: 'ajuda' }, 'Sem assinatura.'));
    } else if (av && av.situacao === 'CONCLUIDA' && podeAvaliar) {
      secConversa = h('section', { class: 'bloco' }, h('h2', {}, 'Feedback conversado'),
        h('p', { class: 'ajuda' }, 'Depois de conversar com a equipe sobre a avaliação, registre a data (a assinatura é opcional).'),
        h('button', { class: 'btn btn-pri', 'data-teste': 'conversar', onclick: () => conversar(av, oid, montar) }, icone('ok'), 'Registrar feedback conversado'));
    }

    /* ---------- botões ---------- */
    const enviar = async (concluir) => {
      const fichasEnvio = editaveis.filter((m) => concluir || temAlgo(estado.fichas[m.id]));
      if (concluir) {
        if (eqEditavel) {
          const falta = FbCalculo.faltando(estado.equipe.notas, criterios);
          if (falta.length) return toast('Falta nota da equipe em: ' + falta.map((c) => c.nome).join(', ') + '.', 'erro');
          if (semCiencia.length) return toast('Registre a ciência de ' + semCiencia.map((m) => m.nome).join(', ') + ' e preencha a ficha antes de concluir.', 'erro', 6000);
        }
        for (const m of fichasEnvio) {
          const falta = FbCalculo.faltando(estado.fichas[m.id].notas, criterios);
          if (falta.length) return toast(`Falta nota de ${m.nome} em: ${falta.map((c) => c.nome).join(', ')}.`, 'erro', 6000);
        }
      }
      if (!eqEditavel && !fichasEnvio.length && !estado.acoes.length) return toast('Nada para salvar.', 'erro');
      const motivo = String(estado.motivo || '').trim();
      if (fora && !av?.fora_prazo_motivo && (!av || concluir) && !motivo) { motivoEl?.focus(); return toast('Informe o motivo do lançamento fora do prazo.', 'erro'); }
      for (const ac of estado.acoes) {
        if (!ac.descricao.trim() || !ac.responsavel.trim()) return toast('Preencha o que fazer e o responsável de cada ação.', 'erro');
      }
      if (concluir && !(await confirmar(eqEditavel ? 'Concluir avaliação' : 'Concluir fichas',
        'Depois de concluída, a avaliação só pode ser corrigida por retificação do Supervisor, com motivo. Confirmar?', 'Concluir'))) return;
      const payload = { id: estado.id, semana_inicio: seg, concluir, fora_prazo_motivo: motivo, _nome: nomeUsuario(), _uid: meuId(),
        individuais: fichasEnvio.map((m) => ({ id: estado.fichas[m.id].id, membro_id: m.id, ...limpo(estado.fichas[m.id]) })),
        acoes: estado.acoes.map((a) => ({ id: a.id, membro_id: a.membro_id, descricao: a.descricao.trim(), responsavel: a.responsavel.trim(), prazo: a.prazo })) };
      if (eqEditavel) payload.equipe = { ...limpo(estado.equipe), foto_ids: estado.equipe.fotos.slice() };
      try {
        await sync.enfileirar('fb.avaliacao.salvar', payload, { obra_id: oid, descricao: `Feedback da semana ${fmtSemana(seg)}${concluir ? ' (concluída)' : ''}` });
        toast(mensagemFila(), 'ok');
        sujo = false;
        estado = null;
        montar();
      } catch (e) { toast(e.message, 'erro'); }
    };
    const botoes = [];
    if (eqEditavel) {
      botoes.push(h('button', { class: 'btn btn-sec', 'data-teste': 'salvar-rascunho', onclick: () => enviar(false) }, 'Salvar rascunho'),
        h('button', { class: 'btn btn-pri', 'data-teste': 'concluir', onclick: () => enviar(true) }, icone('ok'), 'Concluir avaliação'));
    } else if (editaveis.length) {
      botoes.push(h('button', { class: 'btn btn-sec', 'data-teste': 'salvar-rascunho', onclick: () => enviar(false) }, 'Salvar fichas'),
        h('button', { class: 'btn btn-pri', 'data-teste': 'concluir-fichas', onclick: () => enviar(true) }, icone('ok'), 'Concluir fichas'));
    } else if (estado.acoes.length) {
      botoes.push(h('button', { class: 'btn btn-pri', 'data-teste': 'salvar-acoes', onclick: () => enviar(false) }, 'Salvar ações'));
    }
    if (av) botoes.push(h('button', { class: 'btn btn-sec', 'data-teste': 'historico', onclick: () => historico({ avaliacao_id: av.id }) }, icone('auditoria'), 'Histórico'));

    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoFb('Semana ' + fmtSemana(seg), obraAv, null, '#/feedbacks/avaliacoes', 'Avaliações'),
      cab, secEquipe, secFichas, secAcoes, secConversa,
      botoes.length ? h('div', { class: 'barra-botoes barra-fixa' }, botoes) : null));
  };
  await montar();
  if (navigator.onLine && !sync.emAndamento) sync.sincronizar().catch(() => {});
  return sync.ouvir(() => { if (!sync.emAndamento && !sujo && raiz.isConnected) { estado = null; montar(); } });
}

const limpo = (x) => ({ notas: { ...x.notas }, pontos_positivos: String(x.pontos_positivos || '').trim(), pontos_melhoria: String(x.pontos_melhoria || '').trim(),
  observacoes: String(x.observacoes || '').trim() });

/* ---------- retificação (Supervisor) ---------- */
function retificar(av, fichaInd, criterios, oid, depois) {
  const alvo = fichaInd || av;
  const novo = { notas: { ...(alvo.notas || {}) }, pontos_positivos: alvo.pontos_positivos || '', pontos_melhoria: alvo.pontos_melhoria || '', observacoes: alvo.observacoes || '' };
  const motivo = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'ret-motivo', placeholder: 'Por que a avaliação está sendo corrigida?' });
  modal('Retificar ' + (fichaInd ? 'ficha de ' + fichaInd.nome : 'avaliação da equipe'), (fechar) => h('div', {},
    h('p', { class: 'ajuda' }, 'A versão anterior fica guardada no histórico.'),
    blocoNotas(criterios, novo, 'ret'), blocoTextos(novo, 'ret'), campo('Motivo da retificação', motivo),
    h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', onclick: () => fechar(null) }, 'Cancelar'),
      h('button', { class: 'btn btn-pri', 'data-teste': 'ret-salvar', onclick: async () => {
        const falta = FbCalculo.faltando(novo.notas, criterios);
        if (falta.length) return toast('Falta nota em: ' + falta.map((c) => c.nome).join(', ') + '.', 'erro');
        if (!motivo.value.trim()) return toast('Informe o motivo da retificação.', 'erro');
        try {
          await sync.enfileirar('fb.retificar', { avaliacao_id: av.id, individual_id: fichaInd ? fichaInd.id : '', ...limpo(novo), motivo: motivo.value.trim(), _nome: nomeUsuario() },
            { obra_id: oid, versao_base: alvo.versao ?? null, descricao: 'Retificação: ' + (fichaInd ? fichaInd.nome : 'equipe') + ' · semana ' + fmtSemana(av.semana_inicio) });
          toast(mensagemFila(), 'ok');
          fechar(true);
          depois();
        } catch (e) { toast(e.message, 'erro'); }
      } }, 'Salvar retificação'))));
}

/* ---------- feedback conversado ---------- */
function conversar(av, oid, depois) {
  const dia = h('input', { type: 'date', value: LocCalculo.hoje(new Date()), max: LocCalculo.hoje(new Date()), min: av.semana_inicio, 'data-teste': 'conv-dia' });
  const obs = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'conv-obs' });
  const pad = padAssinatura();
  modal('Feedback conversado', (fechar) => h('div', { class: 'form' },
    campo('Data da conversa', dia), campo('Observação (opcional)', obs),
    campo('Assinatura do componente ou do líder (opcional)', h('div', {}, pad.el, h('button', { type: 'button', class: 'btn-link', onclick: () => pad.limpar() }, 'Limpar'))),
    h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', onclick: () => fechar(null) }, 'Cancelar'),
      h('button', { class: 'btn btn-pri', 'data-teste': 'conv-salvar', onclick: async () => {
        if (!dia.value) return toast('Informe a data da conversa.', 'erro');
        if (dia.value < av.semana_inicio || dia.value > LocCalculo.hoje(new Date())) return toast('Data fora do intervalo permitido.', 'erro');
        try {
          let assinatura = '';
          if (!pad.vazia()) assinatura = (await guardarImagem({ base64: pad.png(), mime: 'image/png', nome: 'assinatura.png', obraId: oid, tipo: 'ASSINATURA', avaliacaoId: av.id })).id;
          await sync.enfileirar('fb.conversar', { avaliacao_id: av.id, dia: dia.value, observacao: obs.value.trim(), assinatura_id: assinatura, _nome: nomeUsuario() },
            { obra_id: oid, descricao: 'Feedback conversado · semana ' + fmtSemana(av.semana_inicio) });
          toast(mensagemFila(), 'ok');
          fechar(true);
          depois();
        } catch (e) { toast(e.message, 'erro'); }
      } }, 'Registrar'))));
}

/* ---------- histórico ---------- */
export async function historico(filtro) {
  if (!navigator.onLine) return toast('O histórico precisa de internet.', 'erro');
  try {
    const r = await chamar('fb.historico', filtro);
    modal('Histórico', h('div', { 'data-teste': 'historico-lista' }, linhaTempo(r.movimentacoes)));
  } catch (e) { toast(e.message, 'erro'); }
}

/* ============================== lista de semanas ============================== */
export async function telaAvaliacoes(raiz, { obra, navegar }) {
  const desenhar = async () => {
    const d = await dadosFb(obra.id);
    const lista = h('ul', { class: 'lista-cards', 'data-teste': 'lista-semanas' });
    if (d.regional) {
      const avs = d.avaliacoesObra.slice(0, 200);
      trocar(lista, avs.length ? avs.map((a) => h('li', {}, h('a', { class: 'item', href: '#/feedbacks/avaliacao/' + a.id },
        h('div', { class: 'item-principal' }, h('strong', {}, d.codObra(a.obra_id) + ' · ' + fmtSemana(a.semana_inicio)), h('small', {}, 'Avaliador: ' + (a.avaliador_nome || '—'))),
        h('div', { class: 'item-selos' }, seloSituacao(a.situacao), a.situacao !== 'RASCUNHO' ? seloNota(a.nota, d.limite) : null)))) : h('li', {}, vazio('Nenhuma avaliação.', 'auditoria')));
    } else {
      const ini = d.membrosObra.reduce((x, m) => (!x || m.entrada < x ? m.entrada : x), '');
      const limite = LocCalculo.txt(LocCalculo.dn(d.hoje) - 7 * 26);
      const semanas = ini ? FbCalculo.semanas(ini > limite ? ini : limite, d.hoje).reverse() : [];
      d.avaliacoesObra.forEach((a) => { if (!semanas.includes(a.semana_inicio)) semanas.push(a.semana_inicio); });
      semanas.sort((a, b) => (a < b ? 1 : -1));
      const avalia = d.pode('fb.avaliar');
      trocar(lista, semanas.length ? semanas.map((s) => {
        const a = d.daSemana(s);
        const temGente = d.membrosObra.some((m) => FbCalculo.naSemana(m, s));
        const selos = a ? [seloSituacao(a.situacao), a.situacao !== 'RASCUNHO' ? seloNota(a.nota, d.limite) : null, pendente(a)]
          : [!temGente ? selo('Sem equipe', 'neutro') : d.foraDoPrazo(s) ? selo('Sem avaliação · prazo vencido', 'erro') : selo('No prazo até ' + fmtDia(d.prazoDe(s)).slice(0, 5), 'info')];
        const destino = a ? '#/feedbacks/avaliacao/' + a.id : avalia && temGente ? '#/feedbacks/semana/' + s : null;
        return h('li', {}, h(destino ? 'a' : 'div', { class: 'item', href: destino, 'data-teste': 'semana-' + s },
          h('div', { class: 'item-principal' }, h('strong', {}, fmtSemana(s)), h('small', {}, a ? 'Avaliador: ' + (a.avaliador_nome || '—') : '')),
          h('div', { class: 'item-selos' }, selos)));
      }) : h('li', {}, vazio('A equipe ainda não tem componentes.', 'equipe')));
    }
    const escolha = h('input', { type: 'date', max: d.hoje, 'data-teste': 'outra-semana' });
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoFb('Avaliações', obra),
      !d.regional && d.pode('fb.avaliar') ? h('div', { class: 'filtros' }, campo('Avaliar outra semana (escolha qualquer dia dela)', escolha),
        h('button', { class: 'btn btn-sec', 'data-teste': 'ir-semana', onclick: () => { if (escolha.value) navegar('/feedbacks/semana/' + FbCalculo.segunda(escolha.value)); } }, 'Abrir')) : null,
      lista));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}
