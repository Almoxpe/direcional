/**
 * Reobra — sobras da obra: lista, cadastro (com até 3 fotos), edição, ajuste de saldo,
 * retirada do catálogo e dossiê da sobra (também usado a partir do catálogo regional).
 */
import { h, trocar, icone, toast, modal, campo, vazio, dataHora, normalizar, paginar, barraPaginas, confirmar } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { tirarFoto } from '../ferramentaria/comum.js';
import {
  dadosReobra, cabecalhoReobra, rotulo, seloSobra, situacaoSobra, pendente, fmtQtd, moeda, temValor, lerQtd, lerValor, unidades,
  mensagemFila, ficha, galeria, linhaTempo, seloStatus, carrinho, salvarCarrinho
} from './comum.js';

const FILTROS = [['ativas', 'Disponíveis'], ['reservadas', 'Com reserva'], ['encerradas', 'Esgotadas e retiradas'], ['todas', 'Todas']];

export async function telaSobras(raiz, ctx) {
  if (ctx.params[0] === 'nova') return formSobra(raiz, ctx, null);
  if (ctx.params[0] === 'editar') return formSobra(raiz, ctx, ctx.params[1]);
  const { obra } = ctx;
  let filtro = 'ativas', pagina = 1;
  const busca = h('input', { type: 'search', placeholder: 'Código, descrição ou localização', 'aria-label': 'Buscar', 'data-teste': 'sobras-busca' });
  const chips = h('div', { class: 'chips' });
  const lista = h('div');
  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    const t = normalizar(busca.value);
    const sit = (s) => situacaoSobra(s);
    const f = d.minhasSobras.filter((s) => {
      if (filtro === 'ativas' && sit(s) !== 'DISPONIVEL') return false;
      if (filtro === 'reservadas' && !(Number(s.qtd_reservada) > 0)) return false;
      if (filtro === 'encerradas' && !['ESGOTADA', 'RETIRADA'].includes(sit(s))) return false;
      return !t || normalizar(`${s.codigo_insumo} ${s.descricao} ${s.localizacao}`).includes(t);
    }).sort((a, b) => a.descricao.localeCompare(b.descricao, 'pt-BR'));
    trocar(chips, FILTROS.map(([id, n]) => h('button', { class: 'chip' + (filtro === id ? ' chip-ativo' : ''), onclick: () => { filtro = id; pagina = 1; desenhar(); } }, n)));
    const pg = paginar(f, pagina, 30);
    trocar(lista, h('p', { class: 'ajuda' }, `${f.length} sobra(s)`),
      pg.itens.length ? h('ul', { class: 'lista-cards' }, pg.itens.map((s) => h('li', {},
        h('a', { class: 'item item-link', href: '#/reobra/sobra/' + s.id, 'data-teste': 'item-sobra' },
          h('div', { class: 'item-principal' }, h('strong', {}, rotulo(s)),
            h('span', {}, `Disponível ${fmtQtd(s.qtd_disponivel, s.unidade)}` + (Number(s.qtd_reservada) > 0 ? ` · reservado ${fmtQtd(s.qtd_reservada, s.unidade)}` : '')),
            h('small', {}, [temValor(s.valor_medio) ? moeda(s.valor_medio) + '/' + s.unidade : 'Sem valor médio', s.localizacao].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, seloSobra(s), pendente(s)))))) : vazio('Nenhuma sobra encontrada.', 'reciclar'),
      barraPaginas(pg, (p) => { pagina = p; desenhar(); }));
  };
  busca.addEventListener('input', () => { pagina = 1; desenhar(); });
  const d0 = await dadosReobra(obra.id);
  trocar(raiz, h('section', { class: 'conteudo' },
    cabecalhoReobra('Sobras da obra', obra),
    h('div', { class: 'barra' }, h('label', { class: 'busca' }, icone('busca'), busca),
      d0.pode('reobra.cadastrar') ? h('a', { class: 'btn btn-pri', href: '#/reobra/sobras/nova', 'data-teste': 'nova-sobra' }, icone('mais'), 'Cadastrar sobra') : null),
    chips, lista));
  await desenhar();
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

/* ============================== cadastro / edição ============================== */
async function formSobra(raiz, { obra, navegar }, id) {
  const d = await dadosReobra(obra.id);
  if (!d.pode('reobra.cadastrar')) return navegar('/reobra');
  const atual = id ? d.sobra(id) : null;
  if (id && (!atual || atual.obra_id !== obra.id)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoReobra('Sobra', obra), vazio('Sobra não encontrada nesta obra.', 'busca')));
    return;
  }
  if (atual && (atual.versao === undefined || atual.versao === null)) {
    trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoReobra('Editar sobra', obra, null, '#/reobra/sobra/' + atual.id, 'Voltar'),
      vazio('Esta sobra ainda está aguardando sincronização. Edite depois que ela for enviada ao servidor.', 'sync')));
    return;
  }
  const sobraId = atual?.id || crypto.randomUUID();
  const movimentada = atual && (Number(atual.qtd_reservada) > 0 || Number(atual.qtd_transferida) > 0);
  const listaUn = await unidades();
  const insumos = d.insumos.filter((i) => i.ativo !== false);
  const porCodigo = Object.fromEntries(insumos.map((i) => [String(i.codigo).toUpperCase(), i]));
  const lista = h('datalist', { id: 'lista-insumos' }, insumos.slice(0, 3000).map((i) => h('option', { value: i.codigo }, i.descricao + ' (' + i.unidade + ')')));

  const codigo = h('input', { name: 'codigo_insumo', required: true, maxlength: 40, list: 'lista-insumos', autocapitalize: 'characters', value: atual?.codigo_insumo || '',
    disabled: movimentada, 'data-teste': 'sobra-codigo', autocomplete: 'off' });
  const descricao = h('input', { name: 'descricao', required: true, maxlength: 150, value: atual?.descricao || '', 'data-teste': 'sobra-descricao' });
  const unidade = h('select', { name: 'unidade', required: true, disabled: movimentada, 'data-teste': 'sobra-unidade' },
    h('option', { value: '' }, 'Escolha'), listaUn.map((u) => h('option', { value: u, selected: atual?.unidade === u }, u)),
    atual && !listaUn.includes(atual.unidade) ? h('option', { value: atual.unidade, selected: true }, atual.unidade) : null);
  const qtd = h('input', { name: 'quantidade', inputmode: 'decimal', required: !atual, 'data-teste': 'sobra-qtd', placeholder: 'Ex.: 12 ou 2,5' });
  const valor = h('input', { name: 'valor_medio', inputmode: 'decimal', value: temValor(atual?.valor_medio) ? String(atual.valor_medio).replace('.', ',') : '',
    placeholder: 'R$ por unidade (opcional)', 'data-teste': 'sobra-valor' });
  const local = h('input', { name: 'localizacao', maxlength: 120, value: atual?.localizacao || '', placeholder: 'Ex.: Almoxarifado, Torre B térreo' });
  const obs = h('textarea', { name: 'observacao', rows: 2, maxlength: 500 }, atual?.observacao || '');
  const dica = h('small', { class: 'ajuda' });
  let fotos = (atual?.foto_ids || []).slice();
  const areaFotos = h('div', { class: 'fotos-item' });

  const conferirCodigo = () => {
    const ins = porCodigo[codigo.value.trim().toUpperCase()];
    if (ins) {
      if (!descricao.value.trim() || !atual) descricao.value = ins.descricao;
      if (!listaUn.includes(ins.unidade)) unidade.append(h('option', { value: ins.unidade }, ins.unidade));
      unidade.value = ins.unidade;
      unidade.disabled = true;
      trocar(dica, 'Código do catálogo de insumos: unidade ' + ins.unidade + '.');
    } else {
      unidade.disabled = !!movimentada;
      trocar(dica, codigo.value.trim() ? 'Código novo: será incluído no catálogo de insumos.' : '');
    }
  };
  codigo.addEventListener('change', conferirCodigo);
  codigo.addEventListener('input', () => { if (porCodigo[codigo.value.trim().toUpperCase()]) conferirCodigo(); });

  const desenharFotos = () => {
    trocar(areaFotos, galeria(fotos), fotos.map((f, i) => h('button', { type: 'button', class: 'btn btn-link', onclick: () => { fotos.splice(i, 1); desenharFotos(); } }, icone('fechar'), 'Remover foto ' + (i + 1))),
      fotos.length < 3 ? h('button', { type: 'button', class: 'btn btn-sec btn-foto', 'data-teste': 'foto-sobra', onclick: async () => {
        try {
          const f = await tirarFoto({ tipo: 'FOTO_SOBRA', obraId: obra.id, carimbo: 'Sobra · ' + obra.codigo, extra: { acao: 'reobra.arq.enviar', sobra_id: sobraId } });
          if (f) { fotos.push(f.id); desenharFotos(); }
        } catch (e) { /* mensagem já exibida */ }
      } }, icone('camera'), fotos.length ? 'Mais uma foto' : 'Tirar foto (opcional)') : h('small', { class: 'ajuda' }, 'Limite de 3 fotos.'));
  };
  desenharFotos();
  if (atual) conferirCodigo();

  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  const form = h('form', { class: 'form form-largo', 'data-teste': 'form-sobra', onsubmit: async (e) => {
    e.preventDefault();
    trocar(msg);
    const cod = codigo.value.trim().toUpperCase();
    const q = lerQtd(qtd.value);
    const v = lerValor(valor.value);
    if (!cod) return trocar(msg, 'Informe o código do insumo.');
    if (!/^[A-Z0-9][A-Z0-9.\-\/_]{0,39}$/.test(cod)) return trocar(msg, 'Código do insumo: use letras, números, ponto, hífen ou barra.');
    if (!descricao.value.trim()) return trocar(msg, 'Informe a descrição.');
    if (!unidade.value) return trocar(msg, 'Escolha a unidade.');
    if (!atual && !(q > 0)) return trocar(msg, 'Informe a quantidade (maior que zero, até 3 casas decimais).');
    if (Number.isNaN(v)) return trocar(msg, 'Valor médio inválido.');
    const ins = porCodigo[cod];
    if (ins && ins.unidade !== unidade.value) return trocar(msg, `O código ${cod} usa a unidade ${ins.unidade}.`);
    const payload = { id: sobraId, codigo_insumo: cod, descricao: descricao.value.trim(), unidade: unidade.value, valor_medio: v,
      localizacao: local.value.trim(), observacao: obs.value.trim(), foto_ids: fotos, _novo_insumo: !ins, _responsavel_nome: auth.usuario?.nome || '' };
    if (!atual) payload.quantidade = q;
    await sync.enfileirar('reobra.sobra.salvar', payload, { obra_id: obra.id, versao_base: atual?.versao ?? null,
      descricao: (atual ? 'Sobra alterada: ' : 'Sobra cadastrada: ') + payload.descricao });
    toast(mensagemFila(), 'ok');
    navegar(atual ? '/reobra/sobra/' + sobraId : '/reobra/sobras');
  } },
  lista,
  campo('Código do insumo *', codigo, movimentada ? 'Esta sobra já tem pedidos: código e unidade não mudam.' : 'Digite ou escolha da lista.'), dica,
  campo('Descrição *', descricao),
  h('div', { class: 'form-2col' }, campo('Unidade *', unidade), atual ? campo('Disponível', h('input', { value: fmtQtd(atual.qtd_disponivel, atual.unidade), disabled: true }), 'Para corrigir, use "Ajustar saldo".') : campo('Quantidade *', qtd)),
  campo('Valor médio (R$ por unidade)', valor, 'Usado para medir a economia. Pode ficar em branco.'),
  campo('Localização', local, 'Opcional.'),
  campo('Observação', obs),
  h('div', { class: 'campo' }, h('label', {}, 'Fotos'), areaFotos),
  msg,
  h('div', { class: 'barra-botoes' }, h('a', { class: 'btn btn-sec', href: atual ? '#/reobra/sobra/' + sobraId : '#/reobra/sobras' }, 'Cancelar'),
    h('button', { class: 'btn btn-pri', type: 'submit', 'data-teste': 'salvar-sobra' }, atual ? 'Salvar alterações' : 'Cadastrar sobra')));
  trocar(raiz, h('section', { class: 'conteudo conteudo-estreito' }, cabecalhoReobra(atual ? 'Editar sobra' : 'Cadastrar sobra', obra, null, '#/reobra/sobras', 'Sobras da obra'), form));
}

/* ============================== dossiê da sobra ============================== */
export async function telaSobra(raiz, { obra, params, navegar }) {
  const id = params[0];
  const hist = h('div', {}, h('p', { class: 'carregando' }, navigator.onLine ? 'Carregando histórico…' : ''));
  const desenhar = async () => {
    const d = await dadosReobra(obra.id);
    const s = d.sobra(id);
    if (!s) return trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoReobra('Sobra', obra), vazio('Sobra não encontrada no aparelho.', 'busca')));
    const minha = s.obra_id === obra.id;
    const podeEditar = minha && d.pode('reobra.cadastrar');
    const podePedir = !minha && !d.regional && d.pode('reobra.solicitar') && s.ativo && Number(s.qtd_disponivel) > 0;
    const o = d.obra(s.obra_id);
    trocar(raiz, h('section', { class: 'conteudo' },
      cabecalhoReobra(rotulo(s), obra, h('div', { class: 'item-selos' }, seloSobra(s), pendente(s)), minha ? '#/reobra/sobras' : '#/reobra/catalogo', minha ? 'Sobras da obra' : 'Catálogo'),
      galeria(s.foto_ids),
      ficha([
        ['Obra', o ? o.codigo + (o.nome ? ' – ' + o.nome : '') + (o.cidade ? ' (' + o.cidade + ')' : '') : '—'],
        ['Código', s.codigo_insumo], ['Descrição', s.descricao], ['Unidade', s.unidade],
        ['Disponível', fmtQtd(s.qtd_disponivel, s.unidade)],
        ['Reservado', Number(s.qtd_reservada) > 0 ? fmtQtd(s.qtd_reservada, s.unidade) : ''],
        ['Transferido', Number(s.qtd_transferida) > 0 ? fmtQtd(s.qtd_transferida, s.unidade) : ''],
        ['Baixado / retirado', Number(s.qtd_baixada) > 0 ? fmtQtd(s.qtd_baixada, s.unidade) : ''],
        ['Cadastrado', minha ? fmtQtd(s.qtd_cadastrada, s.unidade) : ''],
        ['Valor médio', temValor(s.valor_medio) ? moeda(s.valor_medio) + ' por ' + s.unidade : 'Não informado'],
        ['Valor disponível', temValor(s.valor_medio) ? moeda(Number(s.valor_medio) * Number(s.qtd_disponivel)) : ''],
        ['Localização', s.localizacao], ['Observação', s.observacao],
        ['Cadastro', [dataHora(s.data_cadastro || s.criado_em), s.responsavel_nome].filter(Boolean).join(' · ')]
      ]),
      h('div', { class: 'barra-botoes' },
        podePedir ? h('button', { class: 'btn btn-pri', 'data-teste': 'adicionar-pedido', onclick: () => adicionarAoPedido(obra, s, navegar) }, icone('carrinho'), 'Adicionar ao pedido') : null,
        podeEditar ? h('a', { class: 'btn btn-sec', href: '#/reobra/sobras/editar/' + s.id, 'data-teste': 'editar-sobra' }, icone('editar'), 'Editar') : null,
        podeEditar ? h('button', { class: 'btn btn-sec', 'data-teste': 'ajustar-sobra', onclick: () => ajustar(obra, s, desenhar) }, 'Ajustar saldo') : null,
        podeEditar && s.ativo ? h('button', { class: 'btn btn-perigo', 'data-teste': 'retirar-sobra', onclick: () => retirar(obra, s, desenhar) }, 'Retirar do catálogo') : null),
      h('h2', { class: 'subtitulo' }, 'Histórico'), hist));
  };
  await desenhar();
  if (navigator.onLine) {
    chamar('reobra.dossie', { tipo: 'SOBRA', id }).then((r) => {
      trocar(hist,
        r.solicitacoes?.length ? h('ul', { class: 'lista-cards' }, r.solicitacoes.map((x) => h('li', { class: 'item' },
          h('div', { class: 'item-principal' }, x.acesso ? h('a', { href: '#/reobra/solicitacao/' + x.id }, h('strong', {}, x.numero)) : h('strong', {}, x.numero),
            h('small', {}, `Pedido ${fmtQtd(x.qtd)}` + (x.status === 'RECEBIDA' ? ` · recebido ${fmtQtd(x.recebido)}` : '') + ' · ' + dataHora(x.criado_em))),
          seloStatus(x.status)))) : null,
        linhaTempo(r.movimentacoes));
    }).catch((e) => trocar(hist, h('p', { class: 'ajuda' }, 'Histórico indisponível: ' + e.message)));
  } else trocar(hist, h('p', { class: 'aviso' }, icone('nuvemOff'), 'O histórico completo precisa de internet.'));
  return sync.ouvir(() => { if (!sync.emAndamento && raiz.isConnected) desenhar(); });
}

export async function adicionarAoPedido(obra, s, navegar) {
  const c = await carrinho(obra.id);
  const ja = c.itens.find((i) => i.sobra_id === s.id);
  const q = h('input', { inputmode: 'decimal', value: ja ? String(ja.quantidade).replace('.', ',') : '', placeholder: 'Até ' + fmtQtd(s.qtd_disponivel, s.unidade), 'data-teste': 'pedido-qtd' });
  const v = await modal('Adicionar ao pedido', (fechar) => h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); fechar(q.value); } },
    h('p', {}, h('strong', {}, rotulo(s)), h('br'), `Disponível: ${fmtQtd(s.qtd_disponivel, s.unidade)}`),
    campo('Quantidade (' + s.unidade + ')', q)),
  [{ texto: 'Cancelar', valor: null }, { texto: ja ? 'Atualizar' : 'Adicionar', classe: 'btn-pri', fn: (f) => f(q.value) }]);
  if (v === null || v === undefined) return false;
  const n = lerQtd(v);
  if (!(n > 0)) { toast('Informe uma quantidade maior que zero.', 'erro'); return false; }
  if (n > Number(s.qtd_disponivel)) { toast(`Disponível só ${fmtQtd(s.qtd_disponivel, s.unidade)}.`, 'erro'); return false; }
  if (ja) ja.quantidade = n; else c.itens.push({ sobra_id: s.id, obra_origem_id: s.obra_id, quantidade: n });
  await salvarCarrinho(obra.id, c);
  toast('Adicionado ao pedido.', 'ok');
  if (navegar && !ja) {
    const ir = await confirmar('Material adicionado', 'Quer ver o pedido agora ou continuar escolhendo no catálogo?', 'Ver pedido');
    if (ir) navegar('/reobra/carrinho');
  }
  return true;
}

async function ajustar(obra, s, voltar) {
  const q = h('input', { inputmode: 'decimal', value: String(s.qtd_disponivel).replace('.', ','), 'data-teste': 'ajuste-qtd' });
  const m = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Ex.: contagem física de 28/11; material danificado pela chuva', 'data-teste': 'ajuste-motivo' });
  const v = await modal('Ajustar saldo disponível', h('div', { class: 'form' },
    h('p', {}, `${rotulo(s)} · disponível hoje ${fmtQtd(s.qtd_disponivel, s.unidade)}` + (Number(s.qtd_reservada) > 0 ? ` (mais ${fmtQtd(s.qtd_reservada, s.unidade)} reservado, que não muda)` : '')),
    campo('Nova quantidade disponível (' + s.unidade + ')', q), campo('Motivo *', m)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Ajustar', classe: 'btn-pri', fn: (f) => {
    const n = lerQtd(q.value);
    if (Number.isNaN(n)) return toast('Quantidade inválida.', 'erro');
    if (n === Number(s.qtd_disponivel)) return toast('A quantidade é igual à atual.', 'erro');
    if (!m.value.trim()) return toast('Informe o motivo do ajuste.', 'erro');
    f({ n, motivo: m.value.trim() });
  } }]);
  if (!v) return;
  await sync.enfileirar('reobra.sobra.ajustar', { id: s.id, nova_disponivel: v.n, motivo: v.motivo }, { obra_id: obra.id, versao_base: s.versao ?? null, descricao: 'Ajuste de saldo: ' + s.descricao });
  toast(mensagemFila(), 'ok'); voltar();
}

async function retirar(obra, s, voltar) {
  const m = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Ex.: material usado na própria obra', 'data-teste': 'retirar-motivo' });
  const v = await modal('Retirar do catálogo', h('div', { class: 'form' },
    h('p', {}, `${rotulo(s)} deixa de aparecer para as outras obras. O disponível (${fmtQtd(s.qtd_disponivel, s.unidade)}) fica como baixado.` +
      (Number(s.qtd_reservada) > 0 ? ` Os pedidos já reservados (${fmtQtd(s.qtd_reservada, s.unidade)}) seguem normalmente.` : '')),
    campo('Motivo *', m)),
  [{ texto: 'Cancelar', valor: null }, { texto: 'Retirar', classe: 'btn-perigo', fn: (f) => (m.value.trim() ? f(m.value.trim()) : toast('Informe o motivo.', 'erro')) }]);
  if (!v) return;
  await sync.enfileirar('reobra.sobra.retirar', { id: s.id, motivo: v }, { obra_id: obra.id, versao_base: s.versao ?? null, descricao: 'Sobra retirada: ' + s.descricao });
  toast(mensagemFila(), 'ok'); voltar();
}

