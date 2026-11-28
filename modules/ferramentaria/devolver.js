/**
 * Ferramentaria — Devolução. Lista só quem está com equipamento; devolve um, vários ou todos.
 * Para cada item: conservação (Boa/Defeito), extensões devolvidas, itens faltando da maleta,
 * lacre rompido e foto do lacre. Defeito vai direto para manutenção; o que falta vira pendência.
 */
import { h, trocar, icone, toast, vazio, selo, dataHora, normalizar } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { dadosObra, cabecalhoModulo, botaoFoto, lerCodigo, normalizarLacre, obterGps, textoPrazo, mensagemFila } from './comum.js';

export async function telaDevolver(raiz, { obra, params, navegar }) {
  const d = await dadosObra(obra.id);
  const porFunc = {};
  d.abertos.forEach((e) => { (porFunc[e.funcionario_id] = porFunc[e.funcionario_id] || []).push(e); });
  const funcs = Object.keys(porFunc).map((id) => d.func(id) || { id, nome: '(funcionário não encontrado)' }).sort((a, b) => a.nome.localeCompare(b.nome));
  const area = h('div');
  let termo = '';

  const lista = () => {
    const t = normalizar(termo);
    const f = funcs.filter((x) => !t || normalizar(x.nome + ' ' + (x.matricula || '')).includes(t) ||
      porFunc[x.id].some((e) => normalizar(e.lacre_numero + ' ' + e.patrimonio + ' ' + e.descricao).includes(t)));
    trocar(area,
      h('div', { class: 'barra' }, h('div', { class: 'busca' }, icone('busca'), h('input', { type: 'search', placeholder: 'Buscar funcionário, lacre ou equipamento', value: termo,
        'data-teste': 'busca-devolucao', oninput: (e) => { termo = e.target.value; lista(); setTimeout(() => area.querySelector('input')?.focus(), 0); } })),
      h('button', { class: 'btn btn-sec', onclick: async () => {
        const v = normalizarLacre(await lerCodigo('Ler lacre do equipamento devolvido'));
        if (!v) return;
        const emp = d.abertos.find((e) => normalizarLacre(e.lacre_numero) === v || normalizarLacre(e.patrimonio) === v);
        if (!emp) return toast('Nenhum equipamento em uso com o lacre ' + v + '.', 'erro');
        formulario(d.func(emp.funcionario_id), [emp.id]);
      } }, icone('qr'), 'Ler lacre')),
      f.length ? h('ul', { class: 'lista-cards' }, f.map((x) => {
        const itens = porFunc[x.id];
        const atrasados = itens.filter((e) => e.prazo && e.prazo < new Date().toISOString()).length;
        return h('li', { class: 'item item-clicavel', onclick: () => formulario(x, []), 'data-teste': 'func-devolucao' },
          h('div', { class: 'item-principal' }, h('strong', {}, x.nome), h('small', {}, itens.map((e) => e.descricao).join(', '))),
          h('div', { class: 'item-selos' }, selo(itens.length + ' item(ns)', 'info'), atrasados ? selo(atrasados + ' atrasado(s)', 'erro') : null));
      })) : vazio(funcs.length ? 'Nada encontrado.' : 'Nenhum funcionário está com equipamento nesta obra.', 'devolver'));
  };

  const formulario = (func, marcados) => {
    const itens = porFunc[func.id] || [];
    const st = itens.map((e) => ({ emp: e, sel: marcados.length ? marcados.includes(e.id) : itens.length === 1, conservacao: 'BOA', defeito: '',
      ext: e.extensoes_qtd || 0, faltando: [], rompido: false, foto: null, lacreLido: '' }));
    const corpo = h('div');
    const resumo = h('div');
    const desenhar = () => {
      trocar(corpo,
        h('div', { class: 'barra-botoes' },
          h('button', { class: 'btn btn-sec', onclick: () => { st.forEach((s) => { s.sel = true; }); desenhar(); } }, 'Selecionar todos'),
          h('button', { class: 'btn btn-link', onclick: () => { lista(); } }, 'Trocar funcionário')),
        h('ul', { class: 'lista-cards' }, st.map((s) => {
          const e = s.emp;
          const proprio = !!e.lacre_numero && !e.patrimonio;
          return h('li', { class: 'item-lib' + (s.sel ? '' : ' item-desmarcado'), 'data-teste': 'item-devolucao' },
            h('label', { class: 'check item-lib-cab' }, h('input', { type: 'checkbox', checked: s.sel, 'data-teste': 'devolver-marcar', onchange: (ev) => { s.sel = ev.target.checked; desenhar(); } }),
              h('span', {}, h('strong', {}, e.descricao), h('small', {}, [e.lacre_numero && 'Lacre ' + e.lacre_numero, e.patrimonio && 'Pat. ' + e.patrimonio,
                'Liberado ' + dataHora(e.liberado_em), textoPrazo(e)].filter(Boolean).join(' · ')))),
            s.sel ? h('div', { class: 'item-lib-corpo' },
              h('div', { class: 'segmentado', role: 'radiogroup', 'aria-label': 'Conservação' },
                ['BOA', 'DEFEITO'].map((c) => h('button', { type: 'button', class: 'seg' + (s.conservacao === c ? ' seg-ativo' : ''), 'data-teste': 'conservacao-' + c.toLowerCase(),
                  'aria-pressed': s.conservacao === c ? 'true' : 'false', onclick: () => { s.conservacao = c; desenhar(); } }, c === 'BOA' ? 'Boa' : 'Defeito'))),
              s.conservacao === 'DEFEITO' ? h('div', { class: 'campo' }, h('label', {}, 'Descreva o defeito (vai para manutenção)'),
                h('textarea', { rows: 2, maxlength: 300, 'data-teste': 'defeito', oninput: (ev) => { s.defeito = ev.target.value; atualizar(); } }, s.defeito)) : null,
              e.extensoes_qtd ? h('div', { class: 'campo' }, h('label', {}, `Extensões devolvidas (saíram ${e.extensoes_qtd})`),
                h('div', { class: 'contador' },
                  h('button', { type: 'button', class: 'btn btn-sec', onclick: () => { s.ext = Math.max(0, s.ext - 1); desenhar(); } }, '−'),
                  h('strong', { 'data-teste': 'extensoes-devolvidas' }, String(s.ext)),
                  h('button', { type: 'button', class: 'btn btn-sec', onclick: () => { s.ext = Math.min(e.extensoes_qtd, s.ext + 1); desenhar(); } }, '+')),
                s.ext < e.extensoes_qtd ? h('small', { class: 'texto-alerta' }, `${e.extensoes_qtd - s.ext} extensão(ões) ficarão como pendência do funcionário.`) : null) : null,
              Array.isArray(e.itens_maleta) && e.itens_maleta.length ? h('fieldset', { class: 'maleta' }, h('legend', {}, 'Conferência da maleta — marque o que NÃO voltou'),
                e.itens_maleta.map((m) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.faltando.includes(m), onchange: (ev) => {
                  s.faltando = ev.target.checked ? [...s.faltando, m] : s.faltando.filter((x) => x !== m); atualizar();
                } }), m))) : null,
              e.lacre_numero ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.rompido, 'data-teste': 'lacre-rompido', onchange: (ev) => { s.rompido = ev.target.checked; desenhar(); } }),
                'Lacre rompido (a máquina vai para inspeção na manutenção)') : null,
              botaoFoto(proprio ? 'Foto do lacre' : 'Foto do equipamento', { tipo: 'FOTO_LACRE', obraId: obra.id, equipamentoId: e.equipamento_id, funcionarioId: func.id,
                carimbo: 'Devolução ' + (e.lacre_numero ? 'lacre ' + e.lacre_numero : e.descricao), teste: 'lacre-devolucao' }, (f) => { s.foto = f; atualizar(); }, s.foto)) : null);
        })));
      atualizar();
    };
    const problemas = () => {
      const p = [];
      const sel = st.filter((s) => s.sel);
      if (!sel.length) p.push('Marque ao menos um equipamento.');
      sel.forEach((s) => {
        if (s.conservacao === 'DEFEITO' && !s.defeito.trim()) p.push(s.emp.descricao + ': descreva o defeito.');
        if (s.emp.lacre_numero && !s.emp.patrimonio && !s.foto) p.push(s.emp.descricao + ': tire a foto do lacre.');
      });
      return p;
    };
    const atualizar = () => {
      const p = problemas();
      const sel = st.filter((s) => s.sel);
      trocar(resumo, p.length ? h('ul', { class: 'lista-problemas' }, p.map((x) => h('li', {}, x))) : h('p', { class: 'aviso aviso-ok' }, icone('ok'),
        `${sel.length} equipamento(s) · ${sel.filter((s) => s.conservacao === 'DEFEITO' || s.rompido).length} para manutenção`),
      h('button', { class: 'btn btn-pri btn-grande', disabled: !!p.length, 'data-teste': 'confirmar-devolucao', onclick: confirmar }, icone('ok'), 'Confirmar devolução'));
    };
    const confirmar = async () => {
      if (problemas().length) return;
      const sel = st.filter((s) => s.sel);
      const gps = await obterGps().catch(() => null);
      await sync.enfileirar('ferr.devolver', {
        id: crypto.randomUUID(), funcionario_id: func.id, latitude: gps?.latitude ?? '', longitude: gps?.longitude ?? '', precisao_m: gps?.precisao_m ?? '',
        itens: sel.map((s) => ({ emprestimo_id: s.emp.id, conservacao: s.conservacao, defeito: s.defeito.trim(), extensoes_devolvidas: s.ext,
          itens_faltando: s.faltando, lacre_rompido: s.rompido, foto_lacre_id: s.foto?.id || '' }))
      }, { obra_id: obra.id, descricao: `Devolução: ${func.nome} (${sel.length} item(ns))` });
      toast(mensagemFila(), 'ok', 5000);
      navegar('/ferr');
    };
    trocar(area, h('div', { class: 'cartao-func' }, h('strong', {}, func.nome), h('small', {}, [func.matricula && 'Mat. ' + func.matricula, func.funcao].filter(Boolean).join(' · '))),
      corpo, resumo);
    desenhar();
  };

  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoModulo('Devolver equipamento', obra), area));
  const inicial = params[0] && d.func(params[0]);
  if (inicial && porFunc[inicial.id]) formulario(inicial, []); else lista();
}
