/**
 * Ferramentaria — Consulta de equipamentos e funcionários e dossiês com histórico completo.
 */
import { h, trocar, icone, toast, modal, vazio, selo, dataHora, normalizar, paginar, barraPaginas } from '../../core/ui.js';
import { chamar } from '../../core/api.js';
import { db } from '../../core/db.js';
import { sync } from '../../core/sync.js';
import { dadosObra, cabecalhoModulo, rotuloEq, seloSituacao, SITUACOES, SIT_LACRE, textoPrazo, pode, pendente, baixarBase64 } from './comum.js';
import { acaoManutencao, acaoTransferir, acaoAjuste, acaoTrocarLacre, acaoPrazo, acaoEstorno } from './gestao.js';
import { formEquipamento, formFuncionario } from './cadastros.js';

export async function telaConsulta(raiz, { obra, params }) {
  let aba = params[0] === 'funcionarios' ? 'funcionarios' : 'equipamentos';
  let filtro = params[0] === 'emuso' ? 'EM_USO' : '';
  let termo = '';
  let pagina = 1;
  const area = h('div');
  const desenhar = async () => {
    const d = await dadosObra(obra.id);
    const t = normalizar(termo);
    let conteudo;
    if (aba === 'equipamentos') {
      const lista = d.equipamentos.filter((e) => (!filtro || e.situacao === filtro) && (e.ativo || filtro === 'INATIVOS') &&
        (!t || normalizar([e.codigo, e.descricao, e.lacre_numero, e.patrimonio, e.marca, e.modelo, e.numero_serie, d.cat(e.categoria_id)?.nome].join(' ')).includes(t)))
        .sort((a, b) => String(a.codigo).localeCompare(b.codigo));
      const pag = paginar(lista, pagina, 30);
      conteudo = [h('div', { class: 'chips' }, [['', 'Todos'], ...Object.entries(SITUACOES).map(([k, v]) => [k, v.nome])].map(([k, n]) =>
        h('button', { class: 'chip' + (filtro === k ? ' chip-ativo' : ''), onclick: () => { filtro = k; pagina = 1; desenhar(); } }, n + (k ? ` (${d.equipamentos.filter((e) => e.ativo && e.situacao === k).length})` : '')))),
      pag.total ? h('ul', { class: 'lista-cards' }, pag.itens.map((e) => {
        const emp = d.abertos.find((x) => x.equipamento_id === e.id);
        return h('li', {}, h('a', { class: 'item item-link', href: '#/ferr/equipamento/' + e.id, 'data-teste': 'item-equipamento' },
          h('div', { class: 'item-principal' }, h('strong', {}, rotuloEq(e)),
            h('small', {}, [e.lacre_numero ? 'Lacre ' + e.lacre_numero : (e.locado ? 'Locada · Pat. ' + (e.patrimonio || '—') : 'Sem lacre'), d.loc(e.localizacao_id)?.nome].filter(Boolean).join(' · ')),
            emp ? h('small', {}, 'Com ' + (d.func(emp.funcionario_id)?.nome || '—') + ' · ' + textoPrazo(emp)) : null),
          h('div', { class: 'item-selos' }, seloSituacao(e.situacao), emp && emp.prazo && emp.prazo < new Date().toISOString() ? selo('Atrasado', 'erro') : null, e.locado ? selo('Locada', 'neutro') : null, pendente(e))));
      })) : vazio('Nenhum equipamento encontrado.', 'ferramenta'), barraPaginas(pag, (p) => { pagina = p; desenhar(); })];
    } else {
      const lista = d.funcionarios.filter((f) => !t || normalizar([f.nome, f.matricula, f.funcao, f.empresa, f.equipe].join(' ')).includes(t))
        .sort((a, b) => a.nome.localeCompare(b.nome));
      const pag = paginar(lista, pagina, 30);
      conteudo = [pag.total ? h('ul', { class: 'lista-cards' }, pag.itens.map((f) => {
        const n = d.abertos.filter((e) => e.funcionario_id === f.id).length;
        const p = d.pendencias.filter((x) => x.funcionario_id === f.id && !x.resolvida).length;
        return h('li', {}, h('a', { class: 'item item-link' + (f.ativo ? '' : ' inativo'), href: '#/ferr/funcionario/' + f.id, 'data-teste': 'item-funcionario' },
          h('div', { class: 'item-principal' }, h('strong', {}, f.nome), h('small', {}, [f.matricula && 'Mat. ' + f.matricula, f.funcao, f.terceirizado && 'Terceirizado · ' + f.empresa].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, n ? selo(n + ' em uso', 'info') : null, p ? selo(p + ' pendência(s)', 'alerta') : null, f.ativo ? null : selo('Inativo', 'neutro'), pendente(f))));
      })) : vazio('Nenhum funcionário encontrado.', 'usuario'), barraPaginas(pag, (p) => { pagina = p; desenhar(); })];
    }
    trocar(area, ...conteudo);
  };
  const busca = h('input', { type: 'search', placeholder: 'Buscar por código, descrição, lacre, patrimônio, nome ou matrícula', 'data-teste': 'busca-consulta',
    oninput: (e) => { termo = e.target.value; pagina = 1; desenhar(); } });
  const abas = h('nav', { class: 'abas' });
  const desenharAbas = () => trocar(abas, [['equipamentos', 'Equipamentos', 'ferramenta'], ['funcionarios', 'Funcionários', 'usuario']].map(([id, n, ic]) =>
    h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), onclick: () => { aba = id; pagina = 1; filtro = ''; desenharAbas(); desenhar(); } }, icone(ic), h('span', {}, n))));
  desenharAbas();
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoModulo('Consulta', obra), abas, h('div', { class: 'barra' }, h('div', { class: 'busca' }, icone('busca'), busca)), area));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ================= histórico (online, com reserva local) ================= */
async function historico(tipo, id) {
  try {
    return { online: true, ...(await chamar('ferr.dossie', { tipo, id })) };
  } catch (e) {
    return { online: false, erro: e.message, movimentacoes: [], extra: {} };
  }
}

async function verFoto(id) {
  const local = await db.get('arquivos', id);
  let src = local?.base64;
  if (!src) {
    try {
      const r = await chamar('arq.obter', { id });
      src = `data:${r.mime};base64,${r.base64}`;
    } catch (e) { return toast('Foto indisponível offline.', 'erro'); }
  }
  modal('Foto', h('img', { src, alt: 'Foto', class: 'foto-grande' }));
}

function linhaTempo(movs) {
  if (!movs.length) return vazio('Sem movimentações registradas.', 'auditoria');
  return h('ol', { class: 'linha-tempo' }, movs.map((m) => {
    const det = m.detalhes || {};
    const fotos = [det.foto_equipamento_id, det.foto_lacre_id].filter(Boolean);
    const txt = [m.funcionario_nome && 'Funcionário: ' + m.funcionario_nome, m.encarregado_nome && 'Encarregado: ' + m.encarregado_nome,
      m.equipamento_nome && m.tipo !== 'CADASTRO' ? m.equipamento_nome : '', m.lacre_numero && 'Lacre ' + m.lacre_numero,
      det.extensoes ? det.extensoes + ' extensão(ões)' : '', det.conservacao && 'Conservação: ' + (det.conservacao === 'BOA' ? 'boa' : 'defeito'),
      det.defeito, det.motivo, det.resolucao, det.extensoes_saida ? `Extensões ${det.extensoes_devolvidas}/${det.extensoes_saida}` : '',
      det.itens_faltando?.length ? 'Faltando: ' + det.itens_faltando.join(', ') : '', det.lacre_rompido ? 'Lacre rompido' : '',
      det.prazo_novo !== undefined ? 'Novo prazo: ' + (det.prazo_novo ? dataHora(det.prazo_novo) : 'sem prazo') : '',
      m.origem && m.destino ? m.origem + ' → ' + m.destino : '', m.endereco].filter(Boolean);
    return h('li', { class: 'lt-item lt-' + String(m.tipo).toLowerCase() },
      h('div', { class: 'lt-cab' }, h('strong', {}, m.tipo_nome || m.tipo), h('small', {}, dataHora(m.data_hora_local || m.data_hora) + (m.obra_codigo ? ' · ' + m.obra_codigo : ''))),
      txt.length ? h('p', {}, txt.join(' · ')) : null,
      h('small', { class: 'ajuda' }, 'Registrado por ' + (m.usuario_nome || '—')),
      fotos.length ? h('div', { class: 'barra-botoes' }, fotos.map((f, i) => h('button', { class: 'btn btn-link', onclick: () => verFoto(f) }, icone('camera'), i === 0 && det.foto_equipamento_id ? 'Foto do equipamento' : 'Foto do lacre'))) : null);
  }));
}

/* ================= dossiê do equipamento ================= */
export async function telaEquipamento(raiz, { obra, params, navegar }) {
  const id = params[0];
  const desenhar = async () => {
    const d = await dadosObra(obra.id);
    const eq = d.eq(id);
    if (!eq) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoModulo('Equipamento', obra), vazio('Equipamento não encontrado neste aparelho.', 'ferramenta')));
    const emp = d.abertos.find((x) => x.equipamento_id === eq.id);
    const man = d.manutencoes.find((m) => m.equipamento_id === eq.id && m.aberta);
    const nossa = eq.obra_id === obra.id;
    const acoes = nossa ? [
      pode('ferr.cadastrar') ? h('button', { class: 'btn btn-sec', onclick: () => formEquipamento(d, obra, eq, desenhar) }, icone('editar'), 'Editar') : null,
      pode('ferr.lacre.trocar') && !eq.locado && eq.situacao !== 'EM_USO' ? h('button', { class: 'btn btn-sec', 'data-teste': 'trocar-lacre', onclick: () => acaoTrocarLacre(obra, eq, desenhar) }, icone('cadeado'), eq.lacre_numero ? 'Trocar lacre' : 'Cadastrar lacre') : null,
      pode('ferr.operar') && eq.situacao === 'DISPONIVEL' ? h('button', { class: 'btn btn-sec', onclick: () => acaoManutencao(d, obra, eq, desenhar) }, icone('ferramenta'), 'Enviar p/ manutenção') : null,
      pode('ferr.operar') && ['DISPONIVEL', 'EM_USO', 'MANUTENCAO'].includes(eq.situacao) ? h('button', { class: 'btn btn-sec', onclick: () => acaoTransferir(d, obra, eq, desenhar) }, icone('obra'), 'Transferir') : null,
      pode('ferr.gerir') && ['DISPONIVEL', 'EM_TRANSFERENCIA', 'BAIXADO', 'DEVOLVIDO_LOCADORA'].includes(eq.situacao) ? h('button', { class: 'btn btn-sec', onclick: () => acaoAjuste(obra, eq, desenhar) }, icone('admin'), 'Ajustar situação') : null,
      emp && pode('ferr.operar') ? h('button', { class: 'btn btn-sec', onclick: () => acaoPrazo(obra, emp, desenhar) }, icone('relogio'), 'Alterar prazo') : null,
      emp && pode('ferr.operar') ? h('button', { class: 'btn btn-sec', onclick: () => acaoEstorno(obra, emp, desenhar) }, icone('voltar'), 'Estornar liberação') : null,
      emp && pode('ferr.operar') ? h('a', { class: 'btn btn-pri', href: '#/ferr/devolver/' + emp.funcionario_id }, icone('devolver'), 'Devolver') : null
    ] : [];
    const ficha = [
      ['Situação', seloSituacao(eq.situacao)], ['Categoria', d.cat(eq.categoria_id)?.nome], ['Localização', d.loc(eq.localizacao_id)?.nome],
      ['Lacre', eq.lacre_numero || (eq.locado ? '— (locada)' : 'Sem lacre')], ['Patrimônio', eq.patrimonio], ['Locada', eq.locado ? 'Sim' + (d.forn(eq.locadora_id) ? ' · ' + d.forn(eq.locadora_id).nome : '') : 'Não'],
      ['Marca / modelo', [eq.marca, eq.modelo].filter(Boolean).join(' ')], ['Nº de série', eq.numero_serie], ['Elétrica', eq.eletrica ? 'Sim' : 'Não'],
      ['Valor', eq.valor ? Number(eq.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : ''],
      ['Itens da maleta', Array.isArray(eq.itens_maleta) ? eq.itens_maleta.join(', ') : ''], ['Observações', eq.observacoes]
    ].filter(([, v]) => v);
    const hist = h('div', {}, h('p', { class: 'carregando' }, 'Carregando histórico…'));
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoModulo(rotuloEq(eq), obra),
      emp ? h('p', { class: 'aviso' }, icone('usuario'), 'Com ', h('a', { href: '#/ferr/funcionario/' + emp.funcionario_id }, d.func(emp.funcionario_id)?.nome || '—'),
        ' desde ' + dataHora(emp.liberado_em) + ' · ' + textoPrazo(emp) + (emp.extensoes_qtd ? ` · ${emp.extensoes_qtd} extensão(ões)` : '')) : null,
      man ? h('p', { class: 'aviso' }, icone('ferramenta'), 'Em manutenção desde ' + dataHora(man.enviado_em) + ': ' + man.motivo) : null,
      eq.situacao === 'EM_TRANSFERENCIA' ? h('p', { class: 'aviso' }, icone('obra'), 'Em transferência para outra obra.') : null,
      h('div', { class: 'barra-botoes' }, acoes),
      h('dl', { class: 'ficha' }, ficha.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('h2', { class: 'subtitulo' }, 'Histórico'), hist));
    const r = await historico('EQUIPAMENTO', id);
    if (!raiz.isConnected) return;
    trocar(hist, r.online ? [
      r.extra.lacres?.length ? h('p', { class: 'ajuda' }, 'Lacres: ' + r.extra.lacres.map((l) => `${l.numero} (${SIT_LACRE[l.situacao] || l.situacao})`).join(', ')) : null,
      linhaTempo(r.movimentacoes)] : h('p', { class: 'aviso' }, icone('nuvemOff'), 'Histórico completo disponível com internet.'));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ================= dossiê do funcionário ================= */
export async function telaFuncionario(raiz, { obra, params }) {
  const id = params[0];
  const desenhar = async () => {
    const d = await dadosObra(obra.id);
    const f = d.func(id);
    if (!f) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoModulo('Funcionário', obra), vazio('Funcionário não encontrado neste aparelho.', 'usuario')));
    const abertos = d.abertos.filter((e) => e.funcionario_id === f.id);
    const pend = d.pendencias.filter((p) => p.funcionario_id === f.id && !p.resolvida);
    const hist = h('div', {}, h('p', { class: 'carregando' }, 'Carregando histórico…'));
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoModulo(f.nome, obra),
      h('div', { class: 'barra-botoes' },
        pode('ferr.cadastrar') ? h('button', { class: 'btn btn-sec', onclick: () => formFuncionario(obra, f, desenhar) }, icone('editar'), 'Editar') : null,
        abertos.length && pode('ferr.operar') ? h('a', { class: 'btn btn-pri', href: '#/ferr/devolver/' + f.id }, icone('devolver'), 'Devolver') : null,
        pode('ferr.relatorios') ? h('button', { class: 'btn btn-sec', onclick: async () => {
          try { const r = await chamar('ferr.termo.individual', { funcionario_id: f.id }); baixarBase64(r.base64, r.nome, r.mime); } catch (e) { toast(e.message, 'erro'); }
        } }, icone('relatorio'), 'Termo da semana (PDF)') : null),
      h('dl', { class: 'ficha' }, [['Matrícula', f.matricula], ['CPF', f.cpf], ['Função', f.funcao], ['Equipe', f.equipe],
        ['Vínculo', f.terceirizado ? 'Terceirizado · ' + f.empresa : 'Próprio'], ['Telefone', f.telefone],
        ['Termo de dados (LGPD)', f.lgpd_aceite_em ? 'Aceito em ' + dataHora(f.lgpd_aceite_em) + ' (versão ' + f.lgpd_versao + ')' : 'Ainda não aceito'],
        ['Situação', f.ativo ? 'Ativo' : 'Inativo']].filter(([, v]) => v).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('h2', { class: 'subtitulo' }, `Com o funcionário agora (${abertos.length})`),
      abertos.length ? h('ul', { class: 'lista-cards' }, abertos.map((e) => h('li', {}, h('a', { class: 'item item-link', href: '#/ferr/equipamento/' + e.equipamento_id },
        h('div', { class: 'item-principal' }, h('strong', {}, e.descricao), h('small', {}, [e.lacre_numero && 'Lacre ' + e.lacre_numero, e.patrimonio && 'Pat. ' + e.patrimonio,
          'Liberado ' + dataHora(e.liberado_em), textoPrazo(e)].filter(Boolean).join(' · '))),
        h('div', { class: 'item-selos' }, e.prazo && e.prazo < new Date().toISOString() ? selo('Atrasado', 'erro') : selo('No prazo', 'ok'), pendente(e)))))) : vazio('Nenhum equipamento com o funcionário.', 'ferramenta'),
      pend.length ? [h('h2', { class: 'subtitulo' }, `Pendências (${pend.length})`), h('ul', { class: 'lista-cards' }, pend.map((p) => h('li', { class: 'item' },
        h('div', { class: 'item-principal' }, h('strong', {}, p.descricao), h('small', {}, 'Desde ' + dataHora(p.criado_em))))))] : null,
      h('h2', { class: 'subtitulo' }, 'Histórico'), hist));
    const r = await historico('FUNCIONARIO', id);
    if (!raiz.isConnected) return;
    if (!r.online) return trocar(hist, h('p', { class: 'aviso' }, icone('nuvemOff'), 'Histórico completo disponível com internet.'));
    const fotos = (r.extra.liberacoes || []).filter((l) => l.foto_colaborador_id);
    trocar(hist, fotos.length ? h('div', { class: 'barra-botoes' }, h('span', { class: 'ajuda' }, 'Fotos nas liberações:'), fotos.slice(0, 10).map((l) =>
      h('button', { class: 'btn btn-link', onclick: () => verFoto(l.foto_colaborador_id) }, icone('camera'), dataHora(l.criado_local_em || l.criado_em)))) : null,
    linhaTempo(r.movimentacoes));
  };
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}
