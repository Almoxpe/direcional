/**
 * Ferramentaria — Liberação de equipamentos.
 * 1) colaborador (foto com GPS e aceite LGPD) · 2) encarregado ou mestre · 3) equipamentos
 * (lacre/patrimônio, extensões, itens da maleta, fotos) · 4) conferência e confirmação.
 * Funciona offline: a operação e as fotos ficam no aparelho até sincronizar.
 */
import { h, trocar, icone, toast, modal, selo, vazio, dataHora } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { auth } from '../../core/auth.js';
import {
  dadosObra, cabecalhoModulo, rotuloEq, normalizarLacre, ENCARREGADO, escolher, botaoFoto, padAssinatura, lerCodigo, obterGps,
  calcularPrazo, prazoDoEquipamento, parametro, seloSituacao, pode, mensagemFila
} from './comum.js';

export async function telaLiberar(raiz, { obra, navegar }) {
  const d = await dadosObra(obra.id);
  const lgpdVersao = await parametro('FERR_LGPD_VERSAO', '1');
  const lgpdTexto = await parametro('FERR_LGPD_TEXTO', '');
  const limite = await parametro('PRAZO_DEVOLUCAO_PADRAO', '17:00');
  const st = { func: null, enc: null, fotoColab: null, gps: null, aceite: false, itens: [] };
  let pad = null;

  const secFunc = h('div', { class: 'passo-corpo' });
  const secEnc = h('div', { class: 'passo-corpo' });
  const secItens = h('div', { class: 'passo-corpo' });
  const secResumo = h('div', { class: 'passo-corpo' });
  const ativos = d.funcionarios.filter((f) => f.ativo);

  const passo = (n, titulo, corpo) => h('section', { class: 'passo' }, h('h2', { class: 'passo-titulo' }, h('span', { class: 'passo-n' }, String(n)), titulo), corpo);

  /* ---------- 1. colaborador ---------- */
  const desenharFunc = () => {
    const f = st.func;
    const abertos = f ? d.abertos.filter((e) => e.funcionario_id === f.id) : [];
    const pend = f ? d.pendencias.filter((p) => p.funcionario_id === f.id && !p.resolvida) : [];
    const precisaLgpd = f && f.lgpd_versao !== lgpdVersao;
    if (precisaLgpd && !pad) pad = padAssinatura();
    trocar(secFunc,
      h('button', { class: 'btn btn-sec btn-grande escolha-grande', 'data-teste': 'escolher-funcionario', onclick: async () => {
        const r = await escolher('Funcionário', ativos.sort((a, b) => a.nome.localeCompare(b.nome)), {
          texto: (x) => x.nome, detalhe: (x) => [x.matricula && 'Mat. ' + x.matricula, x.funcao, x.terceirizado && x.empresa].filter(Boolean).join(' · '),
          vazioMsg: 'Nenhum funcionário ativo nesta obra. Cadastre em Cadastros → Funcionários.', teste: 'funcionario' });
        if (r) { st.func = r; st.fotoColab = null; st.aceite = false; pad = null; desenharFunc(); desenharResumo(); }
      } }, icone('usuario'), f ? h('span', {}, h('strong', {}, f.nome), h('small', {}, [f.matricula && 'Mat. ' + f.matricula, f.funcao, f.terceirizado && 'Terceirizado · ' + f.empresa].filter(Boolean).join(' · '))) : 'Selecionar funcionário'),
      f && abertos.length ? h('p', { class: 'aviso' }, icone('alerta'), `${f.nome.split(' ')[0]} já está com ${abertos.length} equipamento(s)` + (abertos.some((e) => e.prazo && e.prazo < new Date().toISOString()) ? ', com devolução em atraso.' : '.')) : null,
      f && pend.length ? h('p', { class: 'aviso' }, icone('alerta'), `${pend.length} pendência(s) em aberto: ` + pend.map((p) => p.descricao).join('; ')) : null,
      f ? botaoFoto('Foto do colaborador', { tipo: 'FOTO_COLABORADOR', obraId: obra.id, funcionarioId: f.id, exigirGps: true, frontal: true, carimbo: f.nome, teste: 'colaborador' },
        (foto) => { st.fotoColab = foto; st.gps = foto.gps; desenharResumo(); }, st.fotoColab) : null,
      f && st.gps ? h('small', { class: 'ajuda' }, `GPS: ${st.gps.latitude.toFixed(5)}, ${st.gps.longitude.toFixed(5)} (±${st.gps.precisao_m} m)`) : null,
      precisaLgpd ? h('div', { class: 'lgpd' },
        h('h3', {}, 'Termo de uso de dados (LGPD)'), h('p', {}, lgpdTexto),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.aceite, 'data-teste': 'lgpd-aceite', onchange: (e) => { st.aceite = e.target.checked; desenharResumo(); } }),
          'O colaborador leu e aceita o termo'),
        h('p', { class: 'ajuda' }, 'Assinatura do colaborador:'), pad.el,
        h('button', { type: 'button', class: 'btn btn-link', onclick: () => pad.limpar() }, 'Limpar assinatura')) : null);
  };

  /* ---------- 2. encarregado ---------- */
  const encarregados = ativos.filter((f) => ENCARREGADO.test(f.funcao || ''));
  const desenharEnc = () => trocar(secEnc,
    encarregados.length ? h('button', { class: 'btn btn-sec btn-grande escolha-grande', 'data-teste': 'escolher-encarregado', onclick: async () => {
      const r = await escolher('Encarregado ou mestre', encarregados, { texto: (x) => x.nome, detalhe: (x) => x.funcao, teste: 'encarregado' });
      if (r) { st.enc = r; desenharEnc(); desenharResumo(); }
    } }, icone('equipe'), st.enc ? h('span', {}, h('strong', {}, st.enc.nome), h('small', {}, st.enc.funcao)) : 'Selecionar encarregado ou mestre')
      : h('p', { class: 'msg-erro' }, 'Nenhum funcionário com função Encarregado ou Mestre nesta obra. Cadastre em Cadastros → Funcionários.'));

  /* ---------- 3. equipamentos ---------- */
  const disponiveis = () => d.equipamentos.filter((e) => e.ativo && e.situacao === 'DISPONIVEL' && !st.itens.some((i) => i.eq.id === e.id));
  const adicionar = (eq, lacreLido = '') => {
    if (st.itens.some((i) => i.eq.id === eq.id)) return toast('Este equipamento já está na lista.', 'erro');
    if (eq.situacao !== 'DISPONIVEL') {
      const emp = d.abertos.find((e) => e.equipamento_id === eq.id);
      return toast(rotuloEq(eq) + ' está ' + (eq.situacao === 'EM_USO' && emp ? 'com ' + (d.func(emp.funcionario_id)?.nome || 'outro funcionário') : (SITUACAO_TEXTO[eq.situacao] || eq.situacao)) + '.', 'erro', 5000);
    }
    const cat = d.cat(eq.categoria_id);
    const pz = prazoDoEquipamento(eq, cat);
    st.itens.push({
      eq, cat, emprestimo_id: crypto.randomUUID(), lacre: eq.lacre_numero ? (lacreLido ? normalizarLacre(lacreLido) : '') : normalizarLacre(lacreLido),
      locado: !!eq.locado, patrimonio: eq.patrimonio || '', extensoes: 0, eletrica: !!(eq.eletrica || cat?.eletrica),
      maleta: Array.isArray(eq.itens_maleta) ? eq.itens_maleta.slice() : [], fotoEq: null, fotoLacre: null, prazoPadrao: pz, prazo: ''
    });
    desenharItens(); desenharResumo();
  };
  const porCodigo = async (codigo) => {
    const c = normalizarLacre(codigo);
    if (!c) return;
    const eq = d.equipamentos.find((e) => normalizarLacre(e.lacre_numero) === c) ||
      d.equipamentos.find((e) => normalizarLacre(e.patrimonio) === c) || d.equipamentos.find((e) => normalizarLacre(e.codigo) === c);
    if (eq) return adicionar(eq, normalizarLacre(eq.lacre_numero) === c ? c : '');
    const semLacre = disponiveis().filter((e) => !e.lacre_numero && !e.locado);
    const ok = await modal('Lacre ' + c + ' não encontrado', h('p', {}, semLacre.length
      ? 'Nenhuma máquina tem este lacre. Se for a primeira liberação de uma máquina sem lacre, escolha a máquina e o lacre ' + c + ' será cadastrado nela.'
      : 'Nenhuma máquina tem este lacre e não há máquinas sem lacre disponíveis nesta obra.'),
    semLacre.length ? [{ texto: 'Cancelar', valor: false }, { texto: 'Escolher máquina', valor: true, classe: 'btn-pri' }] : [{ texto: 'Fechar', valor: false }]);
    if (!ok) return;
    const r = await escolher('Máquina sem lacre', semLacre, { texto: rotuloEq, detalhe: (x) => d.cat(x.categoria_id)?.nome || '' });
    if (r) adicionar(r, c);
  };

  const cartaoItem = (it, i) => {
    const eq = it.eq;
    const proprio = !it.locado;
    const temLacreCadastrado = !!eq.lacre_numero;
    const remover = h('button', { class: 'btn-icone', 'aria-label': 'Remover', onclick: () => { st.itens.splice(i, 1); desenharItens(); desenharResumo(); } }, icone('fechar'));
    const atualizar = () => desenharResumo();
    const entradaLacre = h('input', { type: 'text', value: it.lacre, autocapitalize: 'characters', placeholder: temLacreCadastrado ? 'Confirme o lacre' : 'Número do lacre novo',
      'data-teste': 'item-lacre', oninput: (e) => { it.lacre = normalizarLacre(e.target.value); marcaLacre(); atualizar(); } });
    const statusLacre = h('span', { class: 'lacre-status' });
    const marcaLacre = () => {
      if (!temLacreCadastrado) return trocar(statusLacre, it.lacre ? selo('Lacre novo: ' + it.lacre, 'info') : selo('Informe o lacre', 'alerta'));
      trocar(statusLacre, it.lacre === normalizarLacre(eq.lacre_numero) ? selo('Lacre confere', 'ok') : it.lacre ? selo('Não confere', 'erro') : selo('Confirme o lacre', 'alerta'));
    };
    marcaLacre();
    const pzTexto = it.prazo ? dataHora(it.prazo) : (it.prazoPadrao.tipo === 'SEM_PRAZO' ? 'Sem prazo' : dataHora(calcularPrazo(new Date(), it.prazoPadrao.tipo, it.prazoPadrao.dias, limite)));
    return h('li', { class: 'item-lib', 'data-teste': 'item-liberacao' },
      h('div', { class: 'item-lib-cab' }, h('div', {}, h('strong', {}, rotuloEq(eq)), h('small', {}, [it.cat?.nome, eq.marca, eq.modelo].filter(Boolean).join(' · '))), remover),
      !temLacreCadastrado && !eq.locado ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: it.locado, 'data-teste': 'item-locado',
        onchange: (e) => { it.locado = e.target.checked; desenharItens(); atualizar(); } }), 'Máquina locada (identificada pelo patrimônio)') : null,
      proprio ? h('div', { class: 'campo' }, h('label', {}, temLacreCadastrado ? 'Lacre (cadastrado: ' + eq.lacre_numero + ')' : 'Máquina sem lacre — lacre que está sendo colocado'),
        h('div', { class: 'linha-lacre' }, entradaLacre, h('button', { type: 'button', class: 'btn btn-sec', 'aria-label': 'Ler lacre', onclick: async () => {
          const v = await lerCodigo('Ler lacre'); if (v) { it.lacre = normalizarLacre(v); entradaLacre.value = it.lacre; marcaLacre(); atualizar(); }
        } }, icone('qr')), statusLacre))
        : h('div', { class: 'campo' }, h('label', {}, 'Patrimônio (máquina locada)'), eq.patrimonio ? h('strong', {}, eq.patrimonio)
          : h('input', { type: 'text', value: it.patrimonio, autocapitalize: 'characters', 'data-teste': 'item-patrimonio', oninput: (e) => { it.patrimonio = e.target.value.trim().toUpperCase(); atualizar(); } })),
      it.eletrica ? h('div', { class: 'campo' }, h('label', {}, 'Extensões que saem com a máquina'),
        h('div', { class: 'contador' },
          h('button', { type: 'button', class: 'btn btn-sec', 'aria-label': 'Menos', onclick: () => { it.extensoes = Math.max(0, it.extensoes - 1); desenharItens(); atualizar(); } }, '−'),
          h('strong', { 'data-teste': 'item-extensoes' }, String(it.extensoes)),
          h('button', { type: 'button', class: 'btn btn-sec', 'aria-label': 'Mais', onclick: () => { it.extensoes = Math.min(10, it.extensoes + 1); desenharItens(); atualizar(); } }, '+'))) : null,
      Array.isArray(eq.itens_maleta) && eq.itens_maleta.length ? h('fieldset', { class: 'maleta' }, h('legend', {}, 'Conferência da maleta (itens que saem)'),
        eq.itens_maleta.map((m) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: it.maleta.includes(m), onchange: (e) => {
          it.maleta = e.target.checked ? [...new Set([...it.maleta, m])] : it.maleta.filter((x) => x !== m); atualizar();
        } }), m))) : null,
      h('div', { class: 'fotos-item' },
        botaoFoto('Foto do equipamento', { tipo: 'FOTO_EQUIPAMENTO', obraId: obra.id, equipamentoId: eq.id, funcionarioId: st.func?.id, carimbo: rotuloEq(eq), teste: 'equipamento' },
          (f) => { it.fotoEq = f; atualizar(); }, it.fotoEq),
        proprio ? botaoFoto('Foto do lacre', { tipo: 'FOTO_LACRE', obraId: obra.id, equipamentoId: eq.id, funcionarioId: st.func?.id, carimbo: 'Lacre ' + (it.lacre || ''), teste: 'lacre' },
          (f) => { it.fotoLacre = f; atualizar(); }, it.fotoLacre) : null),
      h('p', { class: 'ajuda' }, 'Prazo de devolução: ', h('strong', {}, pzTexto),
        pode('ferr.gerir') ? h('button', { type: 'button', class: 'btn btn-link', onclick: async () => {
          const inp = h('input', { type: 'datetime-local' });
          const v = await modal('Prazo especial', h('div', { class: 'form' }, h('p', {}, 'Defina outro prazo para este equipamento.'), inp),
            [{ texto: 'Cancelar', valor: null }, { texto: 'Usar padrão', valor: '' }, { texto: 'Definir', classe: 'btn-pri', fn: (fechar) => fechar(inp.value) }]);
          if (v === null) return;
          it.prazo = v ? new Date(v).toISOString() : '';
          desenharItens(); atualizar();
        } }, 'alterar') : null));
  };

  const desenharItens = () => trocar(secItens,
    h('div', { class: 'barra-botoes' },
      h('button', { class: 'btn btn-pri', 'data-teste': 'ler-lacre', onclick: async () => { const v = await lerCodigo('Ler lacre ou patrimônio'); if (v) porCodigo(v); } }, icone('qr'), 'Ler lacre'),
      h('button', { class: 'btn btn-sec', 'data-teste': 'escolher-equipamento', onclick: async () => {
        const r = await escolher('Equipamentos disponíveis', disponiveis().sort((a, b) => String(a.codigo).localeCompare(b.codigo)), {
          texto: rotuloEq, detalhe: (x) => [x.lacre_numero ? 'Lacre ' + x.lacre_numero : (x.locado ? 'Locada · Pat. ' + x.patrimonio : 'Sem lacre'), d.loc(x.localizacao_id)?.nome].filter(Boolean).join(' · '),
          vazioMsg: 'Nenhum equipamento disponível.', teste: 'equipamento' });
        if (r) adicionar(r);
      } }, icone('lista'), 'Escolher da lista')),
    st.itens.length ? h('ul', { class: 'lista-cards' }, st.itens.map(cartaoItem)) : vazio('Nenhum equipamento adicionado.', 'ferramenta'));

  /* ---------- 4. conferência ---------- */
  const problemas = () => {
    const p = [];
    if (!st.func) p.push('Selecione o funcionário.');
    else {
      if (!st.fotoColab) p.push('Tire a foto do colaborador.');
      else if (!st.gps) p.push('A foto do colaborador precisa da localização (GPS).');
      if (st.func.lgpd_versao !== lgpdVersao) {
        if (!st.aceite) p.push('O colaborador precisa aceitar o termo de uso de dados.');
        if (!pad || pad.vazia()) p.push('Colete a assinatura do colaborador.');
      }
    }
    if (!st.enc) p.push('Selecione o encarregado ou mestre.');
    if (!st.itens.length) p.push('Adicione ao menos um equipamento.');
    st.itens.forEach((it) => {
      const r = rotuloEq(it.eq);
      if (!it.locado) {
        if (!it.lacre) p.push(r + ': informe o lacre.');
        else if (it.eq.lacre_numero && it.lacre !== normalizarLacre(it.eq.lacre_numero)) p.push(r + ': o lacre não confere.');
        if (!it.fotoLacre) p.push(r + ': tire a foto do lacre.');
      } else if (!it.patrimonio) p.push(r + ': informe o patrimônio.');
      if (!it.fotoEq) p.push(r + ': tire a foto do equipamento.');
    });
    const novos = st.itens.filter((i) => !i.locado && !i.eq.lacre_numero).map((i) => i.lacre);
    if (new Set(novos).size !== novos.length) p.push('O mesmo lacre foi informado em duas máquinas.');
    novos.forEach((n) => { if (d.todosEquipamentos.some((e) => normalizarLacre(e.lacre_numero) === n)) p.push('O lacre ' + n + ' já pertence a outra máquina.'); });
    return p;
  };
  const desenharResumo = () => {
    const p = problemas();
    trocar(secResumo,
      p.length ? h('ul', { class: 'lista-problemas', 'data-teste': 'problemas' }, p.map((x) => h('li', {}, x)))
        : h('p', { class: 'aviso aviso-ok' }, icone('ok'), `Tudo certo: ${st.itens.length} equipamento(s) para ${st.func.nome}.`),
      h('button', { class: 'btn btn-pri btn-grande', disabled: !!p.length, 'data-teste': 'confirmar-liberacao', onclick: confirmar }, icone('ok'), 'Confirmar liberação'));
  };

  const confirmar = async () => {
    if (problemas().length) return;
    let assinaturaId = '';
    const precisaLgpd = st.func.lgpd_versao !== lgpdVersao;
    if (precisaLgpd) {
      assinaturaId = crypto.randomUUID();
      await sync.guardarArquivo({ id: assinaturaId, tipo: 'ASSINATURA', obra_id: obra.id, funcionario_id: st.func.id, mime: 'image/png', base64: pad.png(),
        latitude: st.gps?.latitude ?? '', longitude: st.gps?.longitude ?? '', capturado_em: new Date().toISOString() });
    }
    const gps = st.gps || await obterGps({ obrigatorio: true }).catch(() => null);
    const payload = {
      id: crypto.randomUUID(), funcionario_id: st.func.id, encarregado_id: st.enc.id, latitude: gps?.latitude ?? '', longitude: gps?.longitude ?? '',
      precisao_m: gps?.precisao_m ?? '', foto_colaborador_id: st.fotoColab.id, lgpd_aceite: precisaLgpd ? st.aceite : false, lgpd_assinatura_id: assinaturaId,
      lgpd_versao_local: lgpdVersao,
      itens: st.itens.map((it) => ({
        emprestimo_id: it.emprestimo_id, equipamento_id: it.eq.id, lacre_numero: it.locado ? '' : it.lacre, locado: it.locado,
        patrimonio: it.patrimonio, extensoes_qtd: it.eletrica ? it.extensoes : 0, foto_equipamento_id: it.fotoEq.id,
        foto_lacre_id: it.fotoLacre?.id || '', itens_maleta: Array.isArray(it.eq.itens_maleta) && it.eq.itens_maleta.length ? it.maleta : undefined,
        prazo: it.prazo || undefined
      }))
    };
    await sync.enfileirar('ferr.liberar', payload, { obra_id: obra.id, descricao: `Liberação: ${st.func.nome} (${st.itens.length} item(ns))` });
    toast(mensagemFila(), 'ok', 5000);
    navegar('/ferr');
  };

  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' },
    cabecalhoModulo('Liberar equipamento', obra),
    passo(1, 'Colaborador', secFunc), passo(2, 'Encarregado ou mestre', secEnc), passo(3, 'Equipamentos', secItens), passo(4, 'Conferir e confirmar', secResumo),
    h('p', { class: 'ajuda centro' }, 'Responsável pelo registro: ', auth.usuario?.nome)));
  desenharFunc(); desenharEnc(); desenharItens(); desenharResumo();
}

const SITUACAO_TEXTO = { MANUTENCAO: 'em manutenção', EM_TRANSFERENCIA: 'em transferência', BAIXADO: 'baixado', DEVOLVIDO_LOCADORA: 'devolvido à locadora', EM_USO: 'em uso' };
export { seloSituacao };
