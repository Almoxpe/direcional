/**
 * Reobra — catálogo regional (sobras disponíveis de todas as obras) e o pedido em montagem.
 * O pedido é separado em uma solicitação por obra de origem e reserva o saldo no envio.
 */
import { h, trocar, icone, toast, campo, vazio, normalizar, paginar, barraPaginas, confirmar, selo } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { auth } from '../../core/auth.js';
import {
  dadosReobra, cabecalhoReobra, rotulo, pendente, fmtQtd, moeda, temValor, lerQtd, carrinho, salvarCarrinho, mensagemFila, dataCurta, galeria,
  diasParado, faixaDe, sobraDoItem, seloAvaliacao
} from './comum.js';
import { adicionarAoPedido } from './sobras.js';

export async function telaCatalogo(raiz, { obra, navegar }) {
  let pagina = 1;
  const busca = h('input', { type: 'search', placeholder: 'Código ou descrição do material', 'aria-label': 'Buscar no catálogo', 'data-teste': 'catalogo-busca' });
  const selObra = h('select', { 'aria-label': 'Obra de origem', 'data-teste': 'catalogo-obra' });
  const selTipo = h('select', { 'aria-label': 'Mostrar', 'data-teste': 'catalogo-tipo' },
    h('option', { value: '' }, 'Tudo'), h('option', { value: 'PEDIR' }, 'Disponível para pedir'), h('option', { value: 'AVALIADO' }, 'Avaliado pelo engenheiro'),
    h('option', { value: 'PENDENTE' }, 'Estoque parado aguardando avaliação'), h('option', { value: 'UTILIZAR' }, 'Será utilizado pela obra'));
  const selOrdem = h('select', { 'aria-label': 'Ordenar' },
    h('option', { value: 'desc' }, 'Ordem alfabética'), h('option', { value: 'recentes' }, 'Mais recentes'), h('option', { value: 'valor' }, 'Maior valor'));
  const lista = h('div');
  const resumo = h('p', { class: 'ajuda' });
  const btnPedido = h('a', { class: 'btn btn-pri', href: '#/reobra/carrinho', 'data-teste': 'ver-pedido' });
  let primeira = true;
  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    const c = d.regional ? { itens: [] } : await carrinho(obra.id);
    const noPedido = new Set(c.itens.map((i) => i.sobra_id));
    // o catálogo junta as sobras disponíveis e todo o estoque parado (planilha do BI) das outras obras
    const estoque = d.estoque.filter((r) => r.obra_id !== obra.id && d.obrasR[r.obra_id]?.ativo !== false);
    const ligadas = new Set(estoque.map((r) => r.sobra_id).filter(Boolean));
    const vd = (s) => (temValor(s.valor_medio) ? Number(s.valor_medio) * Number(s.qtd_disponivel) : 0);
    const entradas = [
      ...d.catalogo.filter((s) => !ligadas.has(s.id)).map((s) => ({ tipo: 'SOBRA', s, obra_id: s.obra_id, codigo: s.codigo_insumo, descricao: s.descricao,
        valor: vd(s), data: s.data_cadastro || '', estado: 'PEDIR' })),
      ...estoque.map((r) => {
        const sb = sobraDoItem(d, r);
        const disp = sb && sb.ativo && Number(sb.qtd_disponivel) > 0 ? sb : null;
        const a = r.avaliacao || 'PENDENTE';
        return { tipo: 'ESTOQUE', r, s: disp, obra_id: r.obra_id, codigo: r.codigo_insumo, descricao: r.descricao, valor: disp ? vd(disp) || Number(r.valor_bi) : Number(r.valor_bi),
          data: r.primeira_vez_em || r.criado_em || '', estado: a === 'PENDENTE' ? 'PENDENTE' : a === 'UTILIZAR' ? 'UTILIZAR' : (disp ? 'PEDIR' : 'ESGOTADA') };
      })];
    if (primeira) {
      const obrasCat = [...new Set(entradas.map((e) => e.obra_id))].map((id) => d.obra(id) || { id, codigo: id }).sort((a, b) => a.codigo.localeCompare(b.codigo));
      trocar(selObra, h('option', { value: '' }, 'Todas as obras'), obrasCat.map((o) => h('option', { value: o.id }, o.codigo + (o.nome ? ' – ' + o.nome : ''))));
      primeira = false;
    }
    const t = normalizar(busca.value);
    const tipoOk = (e) => {
      switch (selTipo.value) {
        case 'PEDIR': return e.estado === 'PEDIR';
        case 'AVALIADO': return e.tipo === 'ESTOQUE' && e.estado !== 'PENDENTE';
        case 'PENDENTE': return e.estado === 'PENDENTE';
        case 'UTILIZAR': return e.estado === 'UTILIZAR';
        default: return true;
      }
    };
    const f = entradas.filter((e) => tipoOk(e) && (!selObra.value || e.obra_id === selObra.value) && (!t || normalizar(`${e.codigo} ${e.descricao}`).includes(t)));
    f.sort(selOrdem.value === 'recentes' ? (a, b) => (a.data < b.data ? 1 : -1)
      : selOrdem.value === 'valor' ? (a, b) => b.valor - a.valor : (a, b) => String(a.descricao).localeCompare(String(b.descricao), 'pt-BR'));
    const pedir = f.filter((e) => e.estado === 'PEDIR');
    const total = pedir.reduce((t2, e) => t2 + (e.s ? vd(e.s) : 0), 0);
    trocar(resumo, `${f.length} material(is) · ${pedir.length} disponível(is) para pedir` + (total ? ' (' + moeda(total) + ' em valor médio)' : '') +
      ` · ${f.filter((e) => e.estado === 'PENDENTE').length} do estoque parado aguardando avaliação`);
    trocar(btnPedido, icone('carrinho'), 'Meu pedido', c.itens.length ? h('b', { class: 'contagem' }, String(c.itens.length)) : null);
    const podePedir = !d.regional && d.pode('reobra.solicitar');
    btnPedido.hidden = !podePedir;
    const botaoPedir = (s) => (podePedir ? h('button', { class: 'btn ' + (noPedido.has(s.id) ? 'btn-sec' : 'btn-pri'), 'data-teste': 'catalogo-adicionar',
      onclick: async () => { if (await adicionarAoPedido(obra, s, null)) desenhar(); } }, noPedido.has(s.id) ? 'No pedido ✓' : 'Pedir') : null);
    const pg = paginar(f, pagina, 30);
    trocar(lista, pg.itens.length ? h('ul', { class: 'lista-cards' }, pg.itens.map((e) => {
      const o = d.obra(e.obra_id);
      if (e.tipo === 'SOBRA') {
        const s = e.s;
        return h('li', { class: 'item', 'data-teste': 'item-catalogo' },
          galeria((s.foto_ids || []).slice(0, 1)),
          h('a', { class: 'item-principal item-link', href: '#/reobra/sobra/' + s.id },
            h('strong', {}, rotulo(s)),
            h('span', {}, `${fmtQtd(s.qtd_disponivel, s.unidade)} disponível · obra ${o?.codigo || '—'}` + (o?.cidade ? ' (' + o.cidade + ')' : '')),
            h('small', {}, [temValor(s.valor_medio) ? moeda(s.valor_medio) + '/' + s.unidade : 'Sem valor médio', s.localizacao, 'cadastrada ' + dataCurta(s.data_cadastro)].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, pendente(s)),
          botaoPedir(s));
      }
      const r = e.r;
      const dias = diasParado(r);
      const fx = faixaDe(dias);
      const interesses = Array.isArray(r.interesses) ? r.interesses : [];
      const meu = interesses.some((x) => x.obra_id === obra.id);
      const cls = e.estado === 'UTILIZAR' ? ' ep-utilizar' : e.estado === 'PEDIR' || e.estado === 'ESGOTADA' ? ' ep-sobra ep-avaliado' : '';
      return h('li', { class: 'item ep-item' + cls, 'data-teste': 'item-catalogo' },
        h('div', { class: 'item-principal' },
          h('strong', {}, r.codigo_insumo + ' – ' + r.descricao),
          h('span', {}, e.s ? `${fmtQtd(e.s.qtd_disponivel, e.s.unidade)} disponível · obra ${o?.codigo || '—'}`
            : `${fmtQtd(r.qtd_bi, r.unidade)} parado no estoque · obra ${o?.codigo || '—'}`),
          h('small', {}, [moeda(r.valor_bi) + ' parado', dias + ' dias parado',
            e.estado !== 'PENDENTE' && r.avaliado_por_nome ? 'avaliado por ' + r.avaliado_por_nome + ' em ' + dataCurta(r.avaliado_em) : ''].filter(Boolean).join(' · ')),
          interesses.length ? h('small', { class: 'ep-interesse' }, 'Interesse: ' + interesses.map((x) => 'obra ' + d.codObra(x.obra_id)).join(', ')) : null),
        h('div', { class: 'item-selos' }, selo('Estoque parado', 'neutro'), h('span', { class: 'selo ' + fx.cls }, fx.nome), seloAvaliacao(r, d), pendente(r)),
        e.s ? botaoPedir(e.s) : null,
        podePedir && e.estado === 'PENDENTE' ? h('button', { class: 'btn btn-sec', 'data-teste': 'catalogo-interesse', onclick: async () => {
          await sync.enfileirar('reobra.estoque.interesse', { id: r.id, interesse: !meu, _nome: auth.usuario?.nome || '' }, { obra_id: obra.id,
            descricao: (!meu ? 'Interesse em ' : 'Interesse retirado: ') + r.codigo_insumo });
          toast(!meu ? 'Interesse registrado. O engenheiro da obra será avisado.' : 'Interesse retirado.', 'ok');
          desenhar();
        } }, meu ? 'Retirar interesse' : 'Tenho interesse') : null);
    })) : vazio(entradas.length ? 'Nenhum material encontrado com esse filtro.' : 'Nenhuma outra obra tem sobras ou estoque parado no momento.', 'reciclar'),
    barraPaginas(pg, (p) => { pagina = p; desenhar(); window.scrollTo(0, 0); }));
  };
  [busca, selObra, selTipo, selOrdem].forEach((el) => el.addEventListener(el === busca ? 'input' : 'change', () => { pagina = 1; desenhar(); }));
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoReobra('Catálogo regional', obra, null),
    h('div', { class: 'barra' }, h('label', { class: 'busca' }, icone('busca'), busca), btnPedido),
    h('div', { class: 'filtros' }, campo('Obra de origem', selObra), campo('Mostrar', selTipo), campo('Ordenar', selOrdem)),
    h('p', { class: 'ajuda ep-legenda' }, h('span', { class: 'ep-leg ep-leg-sobra' }), 'Sobra informada pelo engenheiro ',
      h('span', { class: 'ep-leg ep-leg-utilizar' }), 'Será utilizado pela obra'),
    resumo, lista));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== pedido ============================== */
export async function telaCarrinho(raiz, { obra, navegar }) {
  const obs = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Ex.: para a concretagem da laje do 5º pavimento', 'data-teste': 'pedido-obs' });
  const area = h('div');
  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  let c = await carrinho(obra.id);
  obs.value = c.observacao || '';
  obs.addEventListener('change', async () => { c.observacao = obs.value.trim(); await salvarCarrinho(obra.id, c); });

  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    if (!d.pode('reobra.solicitar')) return navegar('/reobra');
    c = await carrinho(obra.id);
    const grupos = {};
    for (const it of c.itens) (grupos[it.obra_origem_id] = grupos[it.obra_origem_id] || []).push(it);
    let total = 0;
    const problemas = [];
    const blocos = Object.entries(grupos).map(([oid, itens]) => {
      const o = d.obra(oid);
      let sub = 0;
      return h('div', { class: 'passo', 'data-teste': 'grupo-origem' },
        h('h2', { class: 'passo-titulo' }, icone('obra'), 'Obra ' + (o?.codigo || '—') + (o?.nome ? ' – ' + o.nome : '')),
        h('ul', { class: 'lista-cards' }, itens.map((it) => {
          const s = d.sobra(it.sobra_id);
          if (!s) { problemas.push('Um material saiu do catálogo e foi removido do pedido.'); return null; }
          const disp = s.ativo ? Number(s.qtd_disponivel) : 0;
          if (it.quantidade > disp) problemas.push(`${rotulo(s)}: disponível agora ${fmtQtd(disp, s.unidade)}.`);
          const v = temValor(s.valor_medio) ? it.quantidade * Number(s.valor_medio) : 0;
          sub += v; total += v;
          const q = h('input', { inputmode: 'decimal', value: String(it.quantidade).replace('.', ','), class: 'input-qtd', 'aria-label': 'Quantidade de ' + s.descricao, 'data-teste': 'item-qtd' });
          q.addEventListener('change', async () => {
            const n = lerQtd(q.value);
            if (!(n > 0)) { toast('Quantidade inválida.', 'erro'); q.value = String(it.quantidade).replace('.', ','); return; }
            it.quantidade = n; await salvarCarrinho(obra.id, c); desenhar();
          });
          return h('li', { class: 'item' + (it.quantidade > disp ? ' item-problema' : '') },
            h('div', { class: 'item-principal' }, h('strong', {}, rotulo(s)),
              h('small', {}, `Disponível ${fmtQtd(disp, s.unidade)}` + (temValor(s.valor_medio) ? ' · ' + moeda(s.valor_medio) + '/' + s.unidade + ' · ' + moeda(v) : ' · sem valor médio'))),
            h('label', { class: 'qtd-linha' }, q, h('span', {}, s.unidade)),
            h('button', { class: 'btn-icone', 'aria-label': 'Remover ' + s.descricao, onclick: async () => {
              c.itens = c.itens.filter((x) => x !== it); await salvarCarrinho(obra.id, c); desenhar();
            } }, icone('fechar')));
        })),
        h('p', { class: 'ajuda' }, `${itens.length} material(is)` + (sub ? ' · ' + moeda(sub) : '')));
    });
    // remove do pedido o que sumiu do aparelho
    const antes = c.itens.length;
    c.itens = c.itens.filter((it) => d.sobra(it.sobra_id));
    if (c.itens.length !== antes) await salvarCarrinho(obra.id, c);
    const nGrupos = Object.keys(grupos).length;
    const auto = d.pode('reobra.aprovar');
    trocar(area,
      c.itens.length ? [
        nGrupos > 1 ? h('p', { class: 'aviso aviso-info' }, icone('alerta'), `O pedido tem materiais de ${nGrupos} obras e vai gerar ${nGrupos} solicitações, uma para cada obra de origem.`) : null,
        blocos,
        problemas.length ? h('ul', { class: 'lista-problemas' }, problemas.map((p) => h('li', {}, p))) : null,
        campo('Observação para o engenheiro e a obra de origem', obs),
        h('p', { class: 'total-pedido' }, 'Valor médio total: ', h('strong', {}, moeda(total))),
        h('p', { class: 'ajuda' }, auto ? 'Você é o engenheiro desta obra: o pedido já sai aprovado e a obra de origem é avisada para transferir na BUILD.'
          : 'Ao enviar, o saldo fica reservado e o engenheiro da obra recebe o pedido para aprovar.'),
        msg,
        h('div', { class: 'barra-botoes' },
          h('a', { class: 'btn btn-sec', href: '#/reobra/catalogo' }, icone('mais'), 'Adicionar mais'),
          h('button', { class: 'btn btn-link', onclick: async () => {
            if (await confirmar('Limpar pedido', 'Tirar todos os materiais do pedido?', 'Limpar', 'btn-perigo')) { await salvarCarrinho(obra.id, { itens: [], observacao: '' }); obs.value = ''; desenhar(); }
          } }, 'Limpar pedido'),
          h('button', { class: 'btn btn-pri', 'data-teste': 'enviar-pedido', disabled: problemas.length > 0, onclick: (ev) => enviar(ev, d, auto) }, 'Enviar pedido'))]
        : [vazio('Seu pedido está vazio. Escolha materiais no catálogo regional.', 'carrinho'),
          h('p', { class: 'centro' }, h('a', { class: 'btn btn-pri', href: '#/reobra/catalogo' }, 'Abrir catálogo'))]);
  };

  const enviar = async (ev, d, auto) => {
    trocar(msg);
    const grupos = {};
    for (const it of c.itens) (grupos[it.obra_origem_id] = grupos[it.obra_origem_id] || []).push(it);
    const solicitacoes = Object.entries(grupos).map(([oid, itens]) => ({ id: crypto.randomUUID(), obra_origem_id: oid,
      itens: itens.map((it) => ({ id: crypto.randomUUID(), sobra_id: it.sobra_id, quantidade: it.quantidade })) }));
    if (!solicitacoes.length) return;
    const n = solicitacoes.length;
    const ok = await confirmar('Enviar pedido', `${c.itens.length} material(is) de ${n} obra(s). ` + (auto ? 'O pedido sai aprovado.' : 'O saldo fica reservado até a decisão do engenheiro.'), 'Enviar');
    if (!ok) return;
    ev.target.disabled = true;
    try {
      await sync.enfileirar('reobra.solicitar', { grupo_id: crypto.randomUUID(), observacao: obs.value.trim(), solicitacoes,
        _auto_local: auto, _solicitante_nome: auth.usuario?.nome || '' },
      { obra_id: obra.id, descricao: `Pedido de sobras (${c.itens.length} material(is), ${n} obra(s))` });
      await salvarCarrinho(obra.id, { itens: [], observacao: '' });
      toast(mensagemFila(), 'ok');
      navegar('/reobra/solicitacoes/enviadas');
    } catch (e) { trocar(msg, e.message); ev.target.disabled = false; }
  };

  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoReobra('Meu pedido', obra, null, '#/reobra/catalogo', 'Catálogo'), area));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}
