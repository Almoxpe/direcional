/**
 * Ferramentaria — Manutenção, pendências, atrasos, solicitações e transferências a receber,
 * e as janelas de ação usadas também nos dossiês.
 */
import { h, trocar, icone, toast, modal, campo, vazio, selo, dataHora } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { db } from '../../core/db.js';
import { dadosObra, cabecalhoModulo, rotuloEq, textoPrazo, pode, pendente, mensagemFila, botaoFoto, normalizarLacre, lerCodigo } from './comum.js';

const ABAS = [
  ['atrasados', 'Atrasados', 'relogio'], ['manutencao', 'Manutenção', 'ferramenta'], ['pendencias', 'Pendências', 'alerta'],
  ['solicitacoes', 'Solicitações e recebimentos', 'obra']
];

export async function telaGestao(raiz, { obra, params }) {
  let aba = ABAS.find((a) => a[0] === params[0])?.[0] || 'atrasados';
  const area = h('div');
  const abas = h('nav', { class: 'abas' });
  const desenhar = async () => {
    const d = await dadosObra(obra.id);
    const conta = { atrasados: d.atrasados.length, manutencao: d.manutencoes.filter((m) => m.aberta).length,
      pendencias: d.pendencias.filter((p) => !p.resolvida).length, solicitacoes: d.solicitacoes.filter((s) => s.status === 'PENDENTE').length + d.aReceber.length };
    trocar(abas, ABAS.map(([id, n, ic]) => h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), 'data-teste': 'aba-' + id, onclick: () => { aba = id; desenhar(); } },
      icone(ic), h('span', {}, n), conta[id] ? h('b', { class: 'contagem' }, String(conta[id])) : null)));
    if (aba === 'atrasados') abaAtrasados(area, d, obra, desenhar);
    else if (aba === 'manutencao') abaManutencao(area, d, obra, desenhar);
    else if (aba === 'pendencias') abaPendencias(area, d, obra, desenhar);
    else abaSolicitacoes(area, d, obra, desenhar);
  };
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoModulo('Manutenção e pendências', obra), abas, area));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

function abaAtrasados(area, d, obra, voltar) {
  const lista = d.abertos.slice().sort((a, b) => (a.prazo || '9') < (b.prazo || '9') ? -1 : 1);
  const agora = new Date().toISOString();
  trocar(area, h('p', { class: 'ajuda' }, `${d.atrasados.length} atrasado(s) de ${lista.length} em uso.`),
    lista.length ? h('ul', { class: 'lista-cards' }, lista.map((e) => h('li', { class: 'item' },
      h('div', { class: 'item-principal' }, h('strong', {}, e.descricao), h('span', {}, d.func(e.funcionario_id)?.nome || '—'),
        h('small', {}, [e.lacre_numero && 'Lacre ' + e.lacre_numero, 'Liberado ' + dataHora(e.liberado_em), textoPrazo(e)].filter(Boolean).join(' · '))),
      h('div', { class: 'item-selos' }, e.prazo && e.prazo < agora ? selo('Atrasado', 'erro') : selo('No prazo', 'ok'), pendente(e)),
      pode('ferr.operar') ? h('div', { class: 'barra-botoes' },
        h('button', { class: 'btn btn-sec', onclick: () => acaoPrazo(obra, e, voltar) }, 'Prazo'),
        h('button', { class: 'btn btn-sec', onclick: () => acaoEstorno(obra, e, voltar) }, 'Estornar'),
        h('a', { class: 'btn btn-pri', href: '#/ferr/devolver/' + e.funcionario_id }, 'Devolver')) : null))) : vazio('Nenhum equipamento em uso.', 'ok'));
}

function abaManutencao(area, d, obra, voltar) {
  const abertas = d.manutencoes.filter((m) => m.aberta).sort((a, b) => (a.enviado_em < b.enviado_em ? -1 : 1));
  const recentes = d.manutencoes.filter((m) => !m.aberta).sort((a, b) => (a.concluida_em < b.concluida_em ? 1 : -1)).slice(0, 20);
  const agora = new Date().toISOString();
  const disp = d.equipamentos.filter((e) => e.ativo && e.situacao === 'DISPONIVEL');
  trocar(area,
    pode('ferr.operar') ? h('div', { class: 'barra' }, h('span'), h('button', { class: 'btn btn-pri', onclick: async () => {
      const { escolher } = await import('./comum.js');
      const eq = await escolher('Equipamento para manutenção', disp, { texto: rotuloEq, detalhe: (x) => x.lacre_numero ? 'Lacre ' + x.lacre_numero : '' });
      if (eq) acaoManutencao(d, obra, eq, voltar);
    } }, icone('mais'), 'Enviar equipamento')) : null,
    abertas.length ? h('ul', { class: 'lista-cards' }, abertas.map((m) => {
      const eq = d.eq(m.equipamento_id);
      return h('li', { class: 'item', 'data-teste': 'item-manutencao' },
        h('div', { class: 'item-principal' }, h('a', { href: '#/ferr/equipamento/' + m.equipamento_id }, h('strong', {}, rotuloEq(eq))),
          h('span', {}, m.motivo), h('small', {}, [m.origem === 'DEVOLUCAO_DEFEITO' ? 'Devolução com defeito' : 'Envio manual', 'desde ' + dataHora(m.enviado_em),
            d.forn(m.fornecedor_id)?.nome, m.previsao && 'previsão ' + dataHora(m.previsao)].filter(Boolean).join(' · '))),
        h('div', { class: 'item-selos' }, m.previsao && m.previsao < agora ? selo('Retorno vencido', 'erro') : null, m.lacre_rompido ? selo('Lacre rompido', 'alerta') : null, pendente(m)),
        pode('ferr.operar') ? h('div', { class: 'barra-botoes' },
          h('button', { class: 'btn btn-sec', onclick: () => editarManutencao(d, obra, m, voltar) }, 'Fornecedor / previsão'),
          h('button', { class: 'btn btn-pri', 'data-teste': 'concluir-manutencao', onclick: () => concluirManutencao(obra, m, eq, voltar) }, 'Concluir')) : null);
    })) : vazio('Nenhum equipamento em manutenção.', 'ok'),
    recentes.length ? [h('h2', { class: 'subtitulo' }, 'Concluídas recentemente'), h('ul', { class: 'lista-cards' }, recentes.map((m) => h('li', { class: 'item' },
      h('div', { class: 'item-principal' }, h('strong', {}, rotuloEq(d.eq(m.equipamento_id))), h('small', {}, [m.resultado === 'BAIXADO' ? 'Baixado' : 'Reparado', dataHora(m.concluida_em), m.laudo].filter(Boolean).join(' · '))))))] : null);
}

function abaPendencias(area, d, obra, voltar) {
  const abertas = d.pendencias.filter((p) => !p.resolvida).sort((a, b) => (a.criado_em < b.criado_em ? -1 : 1));
  trocar(area, abertas.length ? h('ul', { class: 'lista-cards' }, abertas.map((p) => h('li', { class: 'item', 'data-teste': 'item-pendencia' },
    h('div', { class: 'item-principal' }, h('strong', {}, d.func(p.funcionario_id)?.nome || '—'), h('span', {}, p.descricao), h('small', {}, 'Desde ' + dataHora(p.criado_em))),
    h('div', { class: 'item-selos' }, selo(p.tipo === 'EXTENSAO' ? 'Extensão' : 'Item de maleta', 'alerta'), pendente(p)),
    pode('ferr.operar') ? h('button', { class: 'btn btn-sec', onclick: async () => {
      const t = h('textarea', { rows: 2, maxlength: 300, placeholder: 'Ex.: devolveu no dia seguinte; desconto autorizado…' });
      const v = await modal('Resolver pendência', h('div', { class: 'form' }, h('p', {}, p.descricao), campo('Como foi resolvida *', t)),
        [{ texto: 'Cancelar', valor: null }, { texto: 'Resolver', classe: 'btn-pri', fn: (f) => (t.value.trim() ? f(t.value.trim()) : toast('Descreva a resolução.', 'erro')) }]);
      if (!v) return;
      await sync.enfileirar('ferr.pendencia.resolver', { id: p.id, resolucao: v }, { obra_id: obra.id, versao_base: p.versao ?? null, descricao: 'Pendência resolvida' });
      toast(mensagemFila(), 'ok'); voltar();
    } }, 'Resolver') : null))) : vazio('Nenhuma pendência em aberto.', 'ok'));
}

function abaSolicitacoes(area, d, obra, voltar) {
  const pend = d.solicitacoes.filter((s) => s.status === 'PENDENTE');
  const decidir = async (s, aprovar) => {
    const t = h('textarea', { rows: 2, maxlength: 500 });
    const v = await modal(aprovar ? 'Aprovar solicitação' : 'Reprovar solicitação', h('div', { class: 'form' }, campo(aprovar ? 'Observação' : 'Justificativa *', t)),
      [{ texto: 'Cancelar', valor: null }, { texto: aprovar ? 'Aprovar' : 'Reprovar', classe: aprovar ? 'btn-pri' : 'btn-perigo', fn: (f) => (!aprovar && !t.value.trim() ? toast('Informe a justificativa.', 'erro') : f(t.value.trim() || ' ')) }]);
    if (v === null) return;
    await sync.enfileirar('ferr.solicitacao.decidir', { id: s.id, aprovar, justificativa: v.trim() }, { obra_id: obra.id, descricao: (aprovar ? 'Aprovação' : 'Reprovação') + ' de solicitação' });
    toast(mensagemFila(), 'ok'); voltar();
  };
  const descricao = (s) => {
    if (s.tipo === 'ESTORNO') { const e = d.emprestimos.find((x) => x.id === s.dados?.emprestimo_id); return 'Estorno da liberação: ' + (e ? e.descricao + ' · ' + (d.func(e.funcionario_id)?.nome || '') : s.dados?.descricao || ''); }
    return 'Transferência: ' + (rotuloEq(d.eq(s.dados?.equipamento_id)) || s.dados?.descricao);
  };
  trocar(area,
    h('h2', { class: 'subtitulo' }, `Aguardando aprovação (${pend.length})`),
    pend.length ? h('ul', { class: 'lista-cards' }, pend.map((s) => h('li', { class: 'item', 'data-teste': 'item-solicitacao' },
      h('div', { class: 'item-principal' }, h('strong', {}, descricao(s)), h('span', {}, 'Motivo: ' + s.motivo), h('small', {}, dataHora(s.criado_em))),
      pendente(s),
      pode('ferr.gerir') ? h('div', { class: 'barra-botoes' }, h('button', { class: 'btn btn-sec', onclick: () => decidir(s, false) }, 'Reprovar'),
        h('button', { class: 'btn btn-pri', 'data-teste': 'aprovar', onclick: () => decidir(s, true) }, 'Aprovar')) : selo('Aguardando o gestor', 'alerta')))) : vazio('Nenhuma solicitação pendente.', 'ok'),
    h('h2', { class: 'subtitulo' }, `A receber de outras obras (${d.aReceber.length})`),
    d.aReceber.length ? h('ul', { class: 'lista-cards' }, d.aReceber.map((e) => h('li', { class: 'item' },
      h('div', { class: 'item-principal' }, h('strong', {}, rotuloEq(e)), h('small', {}, e.lacre_numero ? 'Lacre ' + e.lacre_numero : '')),
      pode('ferr.operar') ? h('button', { class: 'btn btn-pri', 'data-teste': 'receber', onclick: async () => {
        const sel = h('select', {}, d.localizacoes.filter((l) => l.ativo).map((l) => h('option', { value: l.id, selected: l.padrao }, l.nome)));
        const ok = await modal('Receber ' + rotuloEq(e), h('div', { class: 'form' }, campo('Localização nesta obra', sel)), [{ texto: 'Cancelar', valor: false }, { texto: 'Receber', valor: true, classe: 'btn-pri' }]);
        if (!ok) return;
        await sync.enfileirar('ferr.receber', { id: e.id, equipamento_id: e.id, localizacao_id: sel.value }, { obra_id: obra.id, descricao: 'Recebimento: ' + rotuloEq(e) });
        toast(mensagemFila(), 'ok'); voltar();
      } }, 'Receber') : null))) : vazio('Nenhum equipamento a receber.', 'ok'));
}

/* ======================= janelas de ação ======================= */
export async function acaoManutencao(d, obra, eq, voltar) {
  const motivo = h('textarea', { rows: 2, maxlength: 500, required: true, 'data-teste': 'motivo-manutencao' });
  const forn = h('select', {}, h('option', { value: '' }, '—'), d.fornecedores.filter((f) => f.ativo).map((f) => h('option', { value: f.id }, f.nome)));
  const prev = h('input', { type: 'date' });
  const ok = await modal('Enviar para manutenção', h('div', { class: 'form' }, h('p', {}, rotuloEq(eq)), campo('Motivo *', motivo), campo('Fornecedor / oficina', forn), campo('Previsão de retorno', prev)),
    [{ texto: 'Cancelar', valor: false }, { texto: 'Enviar', classe: 'btn-pri', fn: (f) => (motivo.value.trim() ? f(true) : toast('Informe o motivo.', 'erro')) }]);
  if (!ok) return;
  await sync.enfileirar('ferr.manutencao.enviar', { id: crypto.randomUUID(), equipamento_id: eq.id, motivo: motivo.value.trim(), fornecedor_id: forn.value,
    previsao: prev.value ? new Date(prev.value + 'T20:00:00Z').toISOString() : '' }, { obra_id: obra.id, descricao: 'Manutenção: ' + rotuloEq(eq) });
  toast(mensagemFila(), 'ok'); voltar();
}

async function editarManutencao(d, obra, m, voltar) {
  const forn = h('select', {}, h('option', { value: '' }, '—'), d.fornecedores.filter((f) => f.ativo).map((f) => h('option', { value: f.id, selected: f.id === m.fornecedor_id }, f.nome)));
  const prev = h('input', { type: 'date', value: m.previsao ? m.previsao.slice(0, 10) : '' });
  const laudo = h('textarea', { rows: 2, maxlength: 1000 }, m.laudo || '');
  const ok = await modal('Manutenção', h('div', { class: 'form' }, campo('Fornecedor / oficina', forn), campo('Previsão de retorno', prev), campo('Laudo / observações', laudo)),
    [{ texto: 'Cancelar', valor: false }, { texto: 'Salvar', valor: true, classe: 'btn-pri' }]);
  if (!ok) return;
  await sync.enfileirar('ferr.manutencao.atualizar', { id: m.id, fornecedor_id: forn.value, previsao: prev.value ? new Date(prev.value + 'T20:00:00Z').toISOString() : '', laudo: laudo.value.trim() },
    { obra_id: obra.id, versao_base: m.versao ?? null, descricao: 'Atualizar manutenção' });
  toast(mensagemFila(), 'ok'); voltar();
}

async function concluirManutencao(obra, m, eq, voltar) {
  const res = h('select', { 'data-teste': 'resultado-manutencao' }, h('option', { value: 'REPARADO' }, 'Reparado — volta a disponível'),
    pode('ferr.gerir') ? h('option', { value: 'BAIXADO' }, 'Sem conserto — dar baixa') : null);
  const laudo = h('textarea', { rows: 2, maxlength: 1000 }, m.laudo || '');
  const custo = h('input', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal' });
  const ok = await modal('Concluir manutenção', h('div', { class: 'form' }, h('p', {}, rotuloEq(eq)), campo('Resultado', res), campo('Laudo', laudo), campo('Custo (R$)', custo),
    m.lacre_rompido || !eq?.lacre_numero ? h('p', { class: 'aviso' }, icone('cadeado'), 'A máquina está sem lacre. O Administrador precisa cadastrar o novo lacre antes da próxima liberação.') : null),
  [{ texto: 'Cancelar', valor: false }, { texto: 'Concluir', classe: 'btn-pri', fn: (f) => (res.value === 'BAIXADO' && !laudo.value.trim() ? toast('Informe o laudo da baixa.', 'erro') : f(true)) }]);
  if (!ok) return;
  await sync.enfileirar('ferr.manutencao.concluir', { id: m.id, resultado: res.value, laudo: laudo.value.trim(), custo: custo.value }, { obra_id: obra.id, descricao: 'Concluir manutenção: ' + rotuloEq(eq) });
  toast(mensagemFila(), 'ok'); voltar();
}

export async function acaoTransferir(d, obra, eq, voltar) {
  const obras = (await db.todos('OBRAS')).filter((o) => o.ativo && o.id !== obra.id).sort((a, b) => a.codigo.localeCompare(b.codigo));
  const tipo = h('select', {}, h('option', { value: 'LOCAL' }, 'Outra localização nesta obra'), eq.situacao === 'DISPONIVEL' ? h('option', { value: 'OBRA' }, 'Outra obra') : null);
  const loc = h('select', {}, d.localizacoes.filter((l) => l.ativo && l.id !== eq.localizacao_id).map((l) => h('option', { value: l.id }, l.nome)));
  const dest = h('select', {}, obras.map((o) => h('option', { value: o.id }, o.codigo + (o.nome ? ' – ' + o.nome : ''))));
  const motivo = h('textarea', { rows: 2, maxlength: 500 });
  const cLoc = campo('Nova localização', loc), cDest = campo('Obra de destino', dest);
  const ajustar = () => { cLoc.hidden = tipo.value !== 'LOCAL'; cDest.hidden = tipo.value !== 'OBRA'; };
  tipo.addEventListener('change', ajustar); ajustar();
  const ok = await modal('Transferir ' + rotuloEq(eq), h('div', { class: 'form' }, campo('Para', tipo), cLoc, cDest, campo('Motivo', motivo),
    !pode('ferr.gerir') ? h('p', { class: 'ajuda' }, 'Transferência para outra obra precisa da aprovação do gestor.') : null),
  [{ texto: 'Cancelar', valor: false }, { texto: 'Transferir', classe: 'btn-pri', fn: (f) => {
    if (tipo.value === 'LOCAL' && !loc.value) return toast('Cadastre outra localização na obra.', 'erro');
    if (tipo.value === 'OBRA' && !motivo.value.trim()) return toast('Informe o motivo.', 'erro');
    f(true);
  } }]);
  if (!ok) return;
  const payload = tipo.value === 'LOCAL' ? { id: eq.id, equipamento_id: eq.id, localizacao_id: loc.value, motivo: motivo.value.trim() }
    : { id: eq.id, equipamento_id: eq.id, obra_destino_id: dest.value, motivo: motivo.value.trim(), direto: pode('ferr.gerir'), solicitacao_id: crypto.randomUUID() };
  await sync.enfileirar('ferr.transferir', payload, { obra_id: obra.id, descricao: 'Transferência: ' + rotuloEq(eq) });
  toast(mensagemFila(), 'ok'); voltar();
}

export async function acaoAjuste(obra, eq, voltar) {
  const opcoes = [['DISPONIVEL', 'Disponível'], ['BAIXADO', 'Baixado (perda, furto, sem conserto)'], ['DEVOLVIDO_LOCADORA', 'Devolvido à locadora']]
    .filter(([k]) => k !== eq.situacao && (k !== 'DEVOLVIDO_LOCADORA' || eq.locado));
  const sel = h('select', {}, opcoes.map(([k, n]) => h('option', { value: k }, n)));
  const motivo = h('textarea', { rows: 2, maxlength: 500 });
  const ok = await modal('Ajustar situação', h('div', { class: 'form' }, h('p', {}, rotuloEq(eq)), campo('Nova situação', sel), campo('Motivo *', motivo)),
    [{ texto: 'Cancelar', valor: false }, { texto: 'Ajustar', classe: 'btn-pri', fn: (f) => (motivo.value.trim() ? f(true) : toast('Informe o motivo.', 'erro')) }]);
  if (!ok) return;
  await sync.enfileirar('ferr.ajuste', { id: eq.id, equipamento_id: eq.id, situacao_nova: sel.value, motivo: motivo.value.trim() }, { obra_id: obra.id, versao_base: eq.versao ?? null, descricao: 'Ajuste: ' + rotuloEq(eq) });
  toast(mensagemFila(), 'ok'); voltar();
}

export async function acaoTrocarLacre(obra, eq, voltar) {
  const novo = h('input', { type: 'text', autocapitalize: 'characters', 'data-teste': 'lacre-novo' });
  const sit = h('select', {}, h('option', { value: 'SUBSTITUIDO' }, 'Substituído'), h('option', { value: 'ROMPIDO' }, 'Rompido'));
  const motivo = h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'motivo-lacre' });
  let foto = null;
  const ok = await modal(eq.lacre_numero ? 'Trocar lacre' : 'Cadastrar lacre', h('div', { class: 'form' },
    h('p', {}, rotuloEq(eq) + (eq.lacre_numero ? ' · lacre atual ' + eq.lacre_numero : ' · sem lacre')),
    h('div', { class: 'linha-lacre' }, campo('Número do novo lacre *', novo), h('button', { type: 'button', class: 'btn btn-sec', onclick: async () => { const v = await lerCodigo(); if (v) novo.value = normalizarLacre(v); } }, icone('qr'))),
    eq.lacre_numero ? campo('O lacre atual foi', sit) : null, campo('Motivo *', motivo),
    botaoFoto('Foto do novo lacre', { tipo: 'FOTO_LACRE', obraId: obra.id, equipamentoId: eq.id, carimbo: 'Novo lacre' }, (f) => { foto = f; })),
  [{ texto: 'Cancelar', valor: false }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => (normalizarLacre(novo.value) && motivo.value.trim() ? f(true) : toast('Informe o lacre e o motivo.', 'erro')) }]);
  if (!ok) return;
  await sync.enfileirar('ferr.lacre.trocar', { id: eq.id, equipamento_id: eq.id, lacre_novo: normalizarLacre(novo.value), situacao_antigo: sit.value, motivo: motivo.value.trim(), foto_lacre_id: foto?.id || '' },
    { obra_id: obra.id, descricao: 'Lacre: ' + rotuloEq(eq) });
  toast(mensagemFila(), 'ok'); voltar();
}

export async function acaoPrazo(obra, emp, voltar) {
  const gerir = pode('ferr.gerir');
  const inp = h('input', { type: 'datetime-local', 'data-teste': 'novo-prazo' });
  const sem = h('input', { type: 'checkbox' });
  const motivo = h('textarea', { rows: 2, maxlength: 300 });
  const ok = await modal('Alterar prazo', h('div', { class: 'form' }, h('p', {}, emp.descricao + ' · ' + textoPrazo(emp)), campo('Novo prazo', inp),
    gerir ? h('label', { class: 'check' }, sem, 'Sem prazo') : h('p', { class: 'ajuda' }, 'O almoxarife pode estender até o fim do dia de hoje. Prazos maiores precisam do gestor.'),
    campo('Motivo *', motivo)),
  [{ texto: 'Cancelar', valor: false }, { texto: 'Salvar', classe: 'btn-pri', fn: (f) => ((inp.value || sem.checked) && motivo.value.trim() ? f(true) : toast('Informe o prazo e o motivo.', 'erro')) }]);
  if (!ok) return;
  await sync.enfileirar('ferr.prazo.alterar', { id: emp.id, emprestimo_id: emp.id, prazo: inp.value ? new Date(inp.value).toISOString() : '', sem_prazo: sem.checked, motivo: motivo.value.trim() },
    { obra_id: obra.id, descricao: 'Prazo: ' + emp.descricao });
  toast(mensagemFila(), 'ok'); voltar();
}

export async function acaoEstorno(obra, emp, voltar) {
  const motivo = h('textarea', { rows: 2, maxlength: 500, 'data-teste': 'motivo-estorno' });
  const gerir = pode('ferr.gerir');
  const ok = await modal('Estornar liberação', h('div', { class: 'form' }, h('p', {}, 'Use quando a liberação foi registrada por engano. O equipamento volta a disponível e o estorno fica no histórico.'),
    h('p', {}, h('strong', {}, emp.descricao)), campo('Motivo *', motivo), gerir ? null : h('p', { class: 'ajuda' }, 'O estorno será enviado para aprovação do gestor.')),
  [{ texto: 'Cancelar', valor: false }, { texto: gerir ? 'Estornar' : 'Solicitar estorno', classe: 'btn-perigo', fn: (f) => (motivo.value.trim() ? f(true) : toast('Informe o motivo.', 'erro')) }]);
  if (!ok) return;
  await sync.enfileirar('ferr.estornar', { id: emp.id, emprestimo_id: emp.id, motivo: motivo.value.trim(), direto: gerir, solicitacao_id: crypto.randomUUID() },
    { obra_id: obra.id, descricao: 'Estorno: ' + emp.descricao });
  toast(mensagemFila(), 'ok'); voltar();
}
