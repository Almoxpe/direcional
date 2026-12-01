/**
 * Feedbacks — equipe do almoxarifado da obra: componentes (escolhidos do cadastro de funcionários),
 * almoxarife responsável, ciência do texto de avaliação (LGPD) com assinatura opcional, saída da equipe
 * e evolução de cada componente.
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, selo } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { padAssinatura, escolher } from '../ferramentaria/comum.js';
import {
  dadosFb, cabecalhoFb, fmtDia, fmtSemana, notaTxt, nomeUsuario, ehEu, mensagemFila, pendente, seloNota, seloAcao, barraNota, tabelaNotas,
  guardarImagem, abrirArquivo, ficha
} from './comum.js';
import { historico } from './avaliar.js';

export async function telaEquipe(raiz, { obra, navegar }) {
  const desenhar = async () => {
    const d = await dadosFb(obra.id);
    const gerir = (m) => !d.regional && d.pode('fb.equipes', m ? m.obra_id : obra.id);
    const ativos = d.ativos;
    const saidos = d.membrosObra.filter((m) => m.saida);
    const item = (m, k) => h('li', { class: 'item item-coluna', 'data-teste': 'membro-' + k },
      h('a', { class: 'item-principal', href: '#/feedbacks/componente/' + m.id },
        h('strong', {}, m.nome), h('small', {}, [d.regional ? d.codObra(m.obra_id) : '', m.funcao, 'na equipe desde ' + fmtDia(m.entrada),
          m.saida ? 'saiu em ' + fmtDia(m.saida) : ''].filter(Boolean).join(' · '))),
      h('div', { class: 'item-selos' },
        m.lider ? selo('Almoxarife responsável', 'info') : null,
        !m.saida ? (d.cienciaOk(m) ? selo('Ciência registrada', 'ok') : selo(m.ciencia_em ? 'Ciência de versão antiga' : 'Sem ciência', 'erro')) : selo('Saiu', 'neutro'),
        pendente(m)),
      !m.saida && gerir(m) ? h('div', { class: 'barra-botoes' },
        !d.cienciaOk(m) ? h('button', { class: 'btn btn-pri', 'data-teste': 'ciencia-' + k, onclick: () => ciencia(d, m, desenhar) }, icone('ok'), 'Registrar ciência') : null,
        !m.lider ? h('button', { class: 'btn btn-sec', 'data-teste': 'lider-' + k, onclick: () => marcarLider(m, true, desenhar) }, 'Marcar como responsável')
          : h('button', { class: 'btn btn-sec', onclick: () => marcarLider(m, false, desenhar) }, 'Tirar marcação de responsável'),
        h('button', { class: 'btn btn-link', 'data-teste': 'sair-' + k, onclick: () => sair(d, m, desenhar) }, 'Saída da equipe')) : null);
    const semResp = !d.regional && ativos.length && !ativos.some((m) => m.lider);
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoFb('Equipe do almoxarifado', obra, gerir() ? h('button', { class: 'btn btn-pri', 'data-teste': 'add-membro', onclick: () => adicionar(d, obra, desenhar) },
        icone('mais'), 'Adicionar componente') : null),
      !d.cienciaAprovada ? h('div', { class: 'bloco-alerta' }, icone('alerta'), h('p', {}, 'O texto de ciência ainda é PROVISÓRIO: aguarda aprovação do jurídico/DPO. A ciência registrada agora fica guardada com a versão ' + d.versaoCiencia + '.')) : null,
      semResp ? h('p', { class: 'aviso' }, icone('alerta'), 'Nenhum componente marcado como almoxarife responsável (a ficha dele é preenchida pelo Supervisor).') : null,
      h('ul', { class: 'lista-cards', 'data-teste': 'lista-membros' }, ativos.length ? ativos.map(item) : h('li', {}, vazio('Nenhum componente na equipe.', 'equipe'))),
      saidos.length ? h('details', { class: 'bloco' }, h('summary', {}, `Ex-componentes (${saidos.length})`), h('ul', { class: 'lista-cards' }, saidos.map((m, i) => item(m, 'x' + i)))) : null,
      h('p', { class: 'ajuda' }, 'Os componentes vêm do cadastro de funcionários da obra (Ferramentaria). Entram na avaliação da semana os que estavam na equipe em algum dia de segunda a sexta.')));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

async function adicionar(d, obra, depois) {
  const ja = new Set(d.ativos.map((m) => m.funcionario_id));
  const lista = d.funcionarios.filter((f) => f.obra_id === obra.id && f.ativo !== false && !ja.has(f.id)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const f = await escolher('Adicionar componente', lista, { texto: (x) => x.nome, detalhe: (x) => [x.funcao, x.matricula, x.terceirizado ? x.empresa || 'Terceirizado' : ''].filter(Boolean).join(' · '),
    vazioMsg: 'Nenhum funcionário disponível. Cadastre na Ferramentaria.', teste: 'func' });
  if (!f) return;
  const entrada = h('input', { type: 'date', value: d.hoje, max: d.hoje, 'data-teste': 'membro-entrada' });
  const lider = h('input', { type: 'checkbox', 'data-teste': 'membro-lider' });
  const ok = await modal(f.nome, (fechar) => h('div', { class: 'form' },
    campo('Na equipe desde', entrada, 'Pode ser uma data passada, para avaliar semanas anteriores.'),
    h('label', { class: 'check' }, lider, ' Almoxarife responsável (a ficha é preenchida pelo Supervisor)'),
    !f.email ? h('p', { class: 'ajuda' }, 'Sem e-mail no cadastro: se este componente também usa o aplicativo, cadastre o e-mail dele para que ele não avalie a si mesmo.') : null,
    h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', onclick: () => fechar(null) }, 'Cancelar'),
      h('button', { class: 'btn btn-pri', 'data-teste': 'membro-salvar', onclick: () => fechar(true) }, 'Adicionar'))));
  if (!ok) return;
  if (!entrada.value || entrada.value > d.hoje) return toast('Data de entrada inválida.', 'erro');
  try {
    await sync.enfileirar('fb.membro.salvar', { id: crypto.randomUUID(), funcionario_id: f.id, entrada: entrada.value, lider: lider.checked, _nome: nomeUsuario() },
      { obra_id: obra.id, descricao: 'Equipe: ' + f.nome + ' incluído(a)' });
    toast(mensagemFila(), 'ok');
    depois();
  } catch (e) { toast(e.message, 'erro'); }
}

async function marcarLider(m, lider, depois) {
  try {
    await sync.enfileirar('fb.membro.salvar', { id: m.id, lider, _nome: nomeUsuario() },
      { obra_id: m.obra_id, versao_base: m.versao ?? null, descricao: `Equipe: ${m.nome} ${lider ? 'marcado(a)' : 'desmarcado(a)'} como responsável` });
    toast(mensagemFila(), 'ok');
    depois();
  } catch (e) { toast(e.message, 'erro'); }
}

function sair(d, m, depois) {
  const dia = h('input', { type: 'date', value: d.hoje, max: d.hoje, min: m.entrada, 'data-teste': 'saida-dia' });
  const motivo = h('input', { type: 'text', maxlength: 300, 'data-teste': 'saida-motivo', placeholder: 'Transferência, desligamento, mudança de função…' });
  modal('Saída da equipe: ' + m.nome, (fechar) => h('div', { class: 'form' }, campo('Data de saída', dia), campo('Motivo', motivo),
    h('p', { class: 'ajuda' }, 'O histórico de avaliações continua guardado. Ele ainda aparece nas semanas em que esteve na equipe.'),
    h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', onclick: () => fechar(null) }, 'Cancelar'),
      h('button', { class: 'btn btn-pri', 'data-teste': 'saida-salvar', onclick: async () => {
        if (!dia.value || dia.value > d.hoje || dia.value < m.entrada) return toast('Data de saída inválida.', 'erro');
        if (!motivo.value.trim()) return toast('Informe o motivo da saída.', 'erro');
        try {
          await sync.enfileirar('fb.membro.sair', { membro_id: m.id, saida: dia.value, motivo: motivo.value.trim(), _nome: nomeUsuario() },
            { obra_id: m.obra_id, descricao: 'Equipe: saída de ' + m.nome });
          toast(mensagemFila(), 'ok');
          fechar(true);
          depois();
        } catch (e) { toast(e.message, 'erro'); }
      } }, 'Registrar saída'))));
}

function ciencia(d, m, depois) {
  const pad = padAssinatura();
  modal('Ciência: ' + m.nome, (fechar) => h('div', { class: 'form' },
    !d.cienciaAprovada ? h('p', { class: 'aviso' }, icone('alerta'), 'Texto provisório, aguardando aprovação do jurídico/DPO.') : null,
    h('div', { class: 'texto-ciencia', 'data-teste': 'texto-ciencia' }, String(d.textoCiencia || 'Texto de ciência não cadastrado.').split(/\n+/).map((p) => h('p', {}, p))),
    h('p', { class: 'ajuda' }, 'Versão ' + d.versaoCiencia + '. Leia o texto para o componente (ou peça para ele ler) antes de registrar.'),
    campo('Assinatura do componente (opcional)', h('div', {}, pad.el, h('button', { type: 'button', class: 'btn-link', onclick: () => pad.limpar() }, 'Limpar'))),
    h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', onclick: () => fechar(null) }, 'Cancelar'),
      h('button', { class: 'btn btn-pri', 'data-teste': 'ciencia-salvar', onclick: async () => {
        try {
          let assinatura = '';
          if (!pad.vazia()) assinatura = (await guardarImagem({ base64: pad.png(), mime: 'image/png', nome: 'ciencia.png', obraId: m.obra_id, tipo: 'CIENCIA', membroId: m.id })).id;
          await sync.enfileirar('fb.ciencia', { membro_id: m.id, assinatura_id: assinatura, ciencia_em: new Date().toISOString(), versao: d.versaoCiencia, _nome: nomeUsuario() },
            { obra_id: m.obra_id, descricao: 'Ciência de ' + m.nome });
          toast(mensagemFila(), 'ok');
          fechar(true);
          depois();
        } catch (e) { toast(e.message, 'erro'); }
      } }, 'Registrar ciência'))));
}

/* ============================== componente ============================== */
export async function telaComponente(raiz, { obra, params }) {
  const desenhar = async () => {
    const d = await dadosFb(obra.id);
    const m = d.membro(params[0]);
    if (!m) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoFb('Componente', obra, null, '#/feedbacks/equipe', 'Equipe'), vazio('Componente não encontrado.', 'equipe')));
    const individual = d.pode('fb.individual', m.obra_id);
    const fichas = individual ? d.fichas.filter((f) => f.ativo !== false && f.membro_id === m.id && f.situacao === 'CONCLUIDA').sort((a, b) => (a.semana_inicio < b.semana_inicio ? 1 : -1)) : [];
    const acoes = individual ? d.acoesObra.filter((a) => a.membro_id === m.id) : [];
    const ult4 = fichas.slice(0, 4).map((f) => f.nota);
    const media = ult4.length ? ult4.reduce((s, x) => s + Number(x), 0) / ult4.length : 0;
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoFb(m.nome, d.regional ? { codigo: d.codObra(m.obra_id) } : obra, null, '#/feedbacks/equipe', 'Equipe'),
      ficha([['Função', m.funcao], ['Na equipe desde', fmtDia(m.entrada)], ['Saída', m.saida ? fmtDia(m.saida) + ' · ' + (m.motivo_saida || '') : ''],
        ['Almoxarife responsável', m.lider ? 'Sim' : ''],
        ['Ciência', m.ciencia_em ? `${dataHora(m.ciencia_em)} · versão ${m.ciencia_versao}` + (d.cienciaOk(m) ? '' : ' (versão antiga — registrar de novo)') + ` · por ${m.ciencia_por_nome || '—'}` : 'Não registrada'],
        ['Assinatura da ciência', m.ciencia_assinatura_id ? h('button', { class: 'btn-link', onclick: () => abrirArquivo(m.ciencia_assinatura_id) }, 'Ver') : '']]),
      individual ? h('section', { class: 'bloco', 'data-teste': 'evolucao' }, h('h2', {}, 'Evolução'),
        fichas.length ? [h('p', {}, 'Média das 4 últimas: ', seloNota(Math.round(media * 100) / 100, d.limite)),
          h('ul', { class: 'lista-cards' }, fichas.map((f) => h('li', {}, h('details', { class: 'item ficha-ind' },
            h('summary', {}, h('div', { class: 'item-principal' }, h('strong', {}, fmtSemana(f.semana_inicio)), h('small', {}, 'Avaliador: ' + (f.avaliador_nome || '—'))), barraNota(f.nota, d.limite)),
            tabelaNotas(f.notas, f.criterios), ficha([['Pontos positivos', f.pontos_positivos], ['Pontos de melhoria', f.pontos_melhoria], ['Observações', f.observacoes]]),
            h('a', { href: '#/feedbacks/avaliacao/' + f.avaliacao_id, class: 'btn-link' }, 'Abrir a semana')))))]
          : vazio(ehEu(m) ? 'As suas fichas aparecem aqui depois de concluídas pelo Supervisor.' : 'Nenhuma ficha concluída.', 'auditoria')) : null,
      acoes.length ? h('section', { class: 'bloco' }, h('h2', {}, 'Ações individuais'), h('ul', { class: 'lista-cards' }, acoes.map((a) => h('li', { class: 'item' },
        h('div', { class: 'item-principal' }, h('strong', {}, a.descricao), h('small', {}, `${a.responsavel} · prazo ${fmtDia(a.prazo)}`)), h('div', { class: 'item-selos' }, seloAcao(a, d.hoje)))))) : null,
      h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', 'data-teste': 'historico-membro', onclick: () => historico({ membro_id: m.id }) }, icone('auditoria'), 'Histórico'))));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

