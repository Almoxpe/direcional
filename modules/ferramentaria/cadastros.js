/**
 * Ferramentaria — Cadastros: funcionários, equipamentos, categorias, localizações,
 * fornecedores/locadoras, lacres avulsos e importação por planilha (modelo .xlsx).
 */
import { h, trocar, icone, toast, modal, campo, valoresForm, vazio, selo, normalizar, paginar, barraPaginas } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { chamar } from '../../core/api.js';
import { dadosObra, cabecalhoModulo, rotuloEq, seloSituacao, PRAZOS, SIT_LACRE, pode, pendente, mensagemFila, carregarScript, normalizarLacre } from './comum.js';

const ABAS = [
  ['funcionarios', 'Funcionários', 'usuario'], ['equipamentos', 'Equipamentos', 'ferramenta'], ['categorias', 'Categorias', 'modulos'],
  ['localizacoes', 'Localizações', 'obra'], ['fornecedores', 'Fornecedores e locadoras', 'maquina'], ['lacres', 'Lacres', 'cadeado'],
  ['importar', 'Importar planilha', 'relatorio']
];

export async function telaCadastros(raiz, { obra, params }) {
  const regional = obra.id === 'REGIONAL';
  const abas = ABAS.filter(([id]) => !(regional && ['importar', 'lacres', 'localizacoes'].includes(id)) && (id !== 'importar' || pode('ferr.cadastrar')));
  let aba = abas.find((a) => a[0] === params[0])?.[0] || 'funcionarios';
  const nav = h('nav', { class: 'abas' });
  const area = h('div');
  let termo = '';
  let pagina = 1;
  const desenhar = async () => {
    trocar(nav, abas.map(([id, n, ic]) => h('button', { class: 'aba' + (aba === id ? ' aba-ativa' : ''), 'data-teste': 'cad-' + id,
      onclick: () => { aba = id; termo = ''; pagina = 1; desenhar(); } }, icone(ic), h('span', {}, n))));
    const d = await dadosObra(obra.id);
    const busca = (ph, acao) => h('div', { class: 'barra' }, h('div', { class: 'busca' }, icone('busca'), h('input', { type: 'search', placeholder: ph, value: termo,
      oninput: (e) => { termo = e.target.value; pagina = 1; lista(); } })), acao);
    const corpo = h('div');
    const novoBtn = (rot, fn) => (pode('ferr.cadastrar') && !regional ? h('button', { class: 'btn btn-pri', 'data-teste': 'novo-cadastro', onclick: fn }, icone('mais'), rot) : null);
    const t = () => normalizar(termo);
    let lista = () => {};
    if (aba === 'funcionarios') {
      lista = () => {
        const f = d.funcionarios.filter((x) => !t() || normalizar([x.nome, x.matricula, x.funcao, x.empresa, x.equipe].join(' ')).includes(t())).sort((a, b) => a.nome.localeCompare(b.nome));
        const pag = paginar(f, pagina, 30);
        trocar(corpo, pag.total ? h('ul', { class: 'lista-cards' }, pag.itens.map((x) => h('li', { class: 'item' + (x.ativo ? '' : ' inativo') },
          h('div', { class: 'item-principal' }, h('strong', {}, x.nome), h('small', {}, [x.matricula && 'Mat. ' + x.matricula, x.funcao, x.equipe, x.terceirizado && 'Terceirizado · ' + x.empresa].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, x.terceirizado ? selo('Terceirizado', 'info') : null, x.ativo ? null : selo('Inativo', 'neutro'), pendente(x)),
          pode('ferr.cadastrar') ? h('button', { class: 'btn btn-sec', onclick: () => formFuncionario(obra, x, desenhar) }, icone('editar'), 'Editar') : null)))
          : vazio('Nenhum funcionário cadastrado.', 'usuario'), barraPaginas(pag, (p) => { pagina = p; lista(); }));
      };
      trocar(area, busca('Buscar por nome, matrícula, função ou empresa', novoBtn('Novo funcionário', () => formFuncionario(obra, null, desenhar))), corpo);
    } else if (aba === 'equipamentos') {
      lista = () => {
        const f = d.equipamentos.filter((x) => !t() || normalizar([x.codigo, x.descricao, x.lacre_numero, x.patrimonio, x.marca, x.modelo].join(' ')).includes(t()))
          .sort((a, b) => String(a.codigo).localeCompare(b.codigo));
        const pag = paginar(f, pagina, 30);
        trocar(corpo, pag.total ? h('ul', { class: 'lista-cards' }, pag.itens.map((x) => h('li', { class: 'item' + (x.ativo ? '' : ' inativo') },
          h('div', { class: 'item-principal' }, h('a', { href: '#/ferr/equipamento/' + x.id }, h('strong', {}, rotuloEq(x))),
            h('small', {}, [d.cat(x.categoria_id)?.nome, x.lacre_numero ? 'Lacre ' + x.lacre_numero : (x.locado ? 'Pat. ' + x.patrimonio : 'Sem lacre'), d.loc(x.localizacao_id)?.nome].filter(Boolean).join(' · '))),
          h('div', { class: 'item-selos' }, seloSituacao(x.situacao), x.locado ? selo('Locada', 'neutro') : null, pendente(x)),
          pode('ferr.cadastrar') ? h('button', { class: 'btn btn-sec', onclick: () => formEquipamento(d, obra, x, desenhar) }, icone('editar'), 'Editar') : null)))
          : vazio('Nenhum equipamento cadastrado.', 'ferramenta'), barraPaginas(pag, (p) => { pagina = p; lista(); }));
      };
      trocar(area, busca('Buscar por código, descrição, lacre ou patrimônio', novoBtn('Novo equipamento', () => formEquipamento(d, obra, null, desenhar))), corpo);
    } else if (aba === 'categorias') {
      lista = () => trocar(corpo, d.categorias.length ? h('ul', { class: 'lista-cards' }, d.categorias.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map((c) => h('li', { class: 'item' + (c.ativo ? '' : ' inativo') },
        h('div', { class: 'item-principal' }, h('strong', {}, c.nome), h('small', {}, [PRAZOS[c.prazo_tipo] && (c.prazo_tipo === 'DIAS' ? c.prazo_dias + ' dia(s)' : PRAZOS[c.prazo_tipo]), c.descricao].filter(Boolean).join(' · '))),
        h('div', { class: 'item-selos' }, c.eletrica ? selo('Elétrica', 'info') : null, c.maleta ? selo('Maleta', 'info') : null, pendente(c)),
        pode('ferr.cadastrar') ? h('button', { class: 'btn btn-sec', onclick: () => formCategoria(c, desenhar) }, icone('editar'), 'Editar') : null))) : vazio('Nenhuma categoria.', 'modulos'));
      trocar(area, busca('Buscar', novoBtn('Nova categoria', () => formCategoria(null, desenhar))), corpo);
    } else if (aba === 'localizacoes') {
      lista = () => trocar(corpo, d.localizacoes.length ? h('ul', { class: 'lista-cards' }, d.localizacoes.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map((l) => h('li', { class: 'item' + (l.ativo ? '' : ' inativo') },
        h('div', { class: 'item-principal' }, h('strong', {}, l.nome), h('small', {}, [l.tipo, l.responsavel].filter(Boolean).join(' · ')),
          h('small', {}, d.equipamentos.filter((e) => e.ativo && e.localizacao_id === l.id).length + ' equipamento(s)')),
        h('div', { class: 'item-selos' }, l.padrao ? selo('Padrão', 'ok') : null, pendente(l)),
        pode('ferr.cadastrar') ? h('button', { class: 'btn btn-sec', onclick: () => formLocalizacao(obra, l, desenhar) }, icone('editar'), 'Editar') : null))) : vazio('Nenhuma localização.', 'obra'));
      trocar(area, busca('Buscar', novoBtn('Nova localização', () => formLocalizacao(obra, null, desenhar))), corpo);
    } else if (aba === 'fornecedores') {
      lista = () => trocar(corpo, d.fornecedores.length ? h('ul', { class: 'lista-cards' }, d.fornecedores.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map((f) => h('li', { class: 'item' + (f.ativo ? '' : ' inativo') },
        h('div', { class: 'item-principal' }, h('strong', {}, f.nome), h('small', {}, [f.tipo, f.contato, f.telefone, f.email].filter(Boolean).join(' · '))), pendente(f),
        pode('ferr.cadastrar') ? h('button', { class: 'btn btn-sec', onclick: () => formFornecedor(f, desenhar) }, icone('editar'), 'Editar') : null))) : vazio('Nenhum fornecedor ou locadora cadastrado.', 'maquina'));
      trocar(area, busca('Buscar', novoBtn('Novo fornecedor', () => formFornecedor(null, desenhar))), corpo);
    } else if (aba === 'lacres') {
      lista = () => {
        const f = d.lacres.filter((l) => !t() || normalizar(l.numero).includes(t())).sort((a, b) => a.numero.localeCompare(b.numero));
        const pag = paginar(f, pagina, 50);
        trocar(corpo, pag.total ? h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela' }, h('tr', {}, ['Lacre', 'Situação', 'Equipamento'].map((c) => h('th', {}, c))),
          pag.itens.map((l) => h('tr', {}, h('td', {}, l.numero), h('td', {}, SIT_LACRE[l.situacao] || l.situacao), h('td', {}, l.equipamento_id ? rotuloEq(d.eq(l.equipamento_id)) : '—')))))
          : vazio('Nenhum lacre cadastrado.', 'cadeado'), barraPaginas(pag, (p) => { pagina = p; lista(); }));
      };
      trocar(area, busca('Buscar lacre', novoBtn('Cadastrar lacres', () => formLacres(obra, desenhar))), corpo);
    } else {
      telaImportar(area, obra, d);
    }
    lista();
  };
  trocar(raiz, h('section', { class: 'conteudo' }, cabecalhoModulo('Cadastros', obra), nav, area));
  await desenhar();
}

/* ----------------------- formulários ----------------------- */
const salvarComo = async (tipo, payload, opcoes, msg) => {
  await sync.enfileirar(tipo, payload, opcoes);
  toast(msg || mensagemFila(), 'ok');
};

function cpfValido(c) {
  c = String(c).replace(/\D/g, '');
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (let t = 9; t < 11; t++) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(c[t])) return false;
  }
  return true;
}

export async function formFuncionario(obra, f, voltar) {
  const novo = !f;
  const terc = h('input', { type: 'checkbox', name: 'terceirizado', checked: !!f?.terceirizado, 'data-teste': 'func-terceirizado' });
  const empresa = campo('Empresa terceirizada *', h('input', { name: 'empresa', maxlength: 120, value: f?.empresa || '' }));
  const ajustar = () => { empresa.hidden = !terc.checked; };
  terc.addEventListener('change', ajustar);
  const form = h('form', { class: 'form' },
    campo('Nome completo *', h('input', { name: 'nome', required: true, maxlength: 120, value: f?.nome || '', 'data-teste': 'func-nome' })),
    h('div', { class: 'form-linha' },
      campo('CPF *', h('input', { name: 'cpf', required: novo, inputmode: 'numeric', maxlength: 14, value: f?.cpf || '', placeholder: '000.000.000-00', 'data-teste': 'func-cpf' })),
      campo('Matrícula', h('input', { name: 'matricula', maxlength: 30, value: f?.matricula || '', 'data-teste': 'func-matricula' }), 'Obrigatória para funcionário próprio')),
    h('div', { class: 'form-linha' },
      campo('Função *', h('input', { name: 'funcao', required: true, maxlength: 80, value: f?.funcao || '', list: 'lista-funcoes', 'data-teste': 'func-funcao' }), 'Encarregado ou Mestre podem responder pelas liberações'),
      campo('Equipe', h('input', { name: 'equipe', maxlength: 80, value: f?.equipe || '' }))),
    h('datalist', { id: 'lista-funcoes' }, ['Encarregado', 'Mestre de obras', 'Pedreiro', 'Servente', 'Eletricista', 'Encanador', 'Carpinteiro', 'Armador', 'Pintor', 'Operador'].map((x) => h('option', { value: x }))),
    h('label', { class: 'check' }, terc, 'Funcionário de empresa terceirizada'), empresa,
    h('div', { class: 'form-linha' }, campo('Telefone', h('input', { name: 'telefone', maxlength: 30, value: f?.telefone || '', inputmode: 'tel' })),
      campo('E-mail', h('input', { name: 'email', type: 'email', maxlength: 200, value: f?.email || '' }))),
    campo('Observações', h('textarea', { name: 'observacoes', rows: 2, maxlength: 500 }, f?.observacoes || '')),
    novo ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ativo', checked: f.ativo }), 'Ativo'));
  ajustar();
  await modal(novo ? 'Novo funcionário' : 'Editar funcionário', form, [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: async (fechar) => {
    if (!form.reportValidity()) return;
    const v = valoresForm(form);
    const cpfMascarado = /\*/.test(v.cpf);
    if (!cpfMascarado && !cpfValido(v.cpf)) return toast('CPF inválido.', 'erro');
    if (!v.terceirizado && !v.matricula) return toast('Informe a matrícula (ou marque terceirizado).', 'erro');
    if (v.terceirizado && !v.empresa) return toast('Informe a empresa terceirizada.', 'erro');
    const id = f?.id || crypto.randomUUID();
    await salvarComo('ferr.funcionario.salvar', { ...v, id, cpf: cpfMascarado ? v.cpf : v.cpf.replace(/\D/g, ''), ativo: novo ? true : v.ativo, obra_id: f?.obra_id || obra.id },
      { obra_id: f?.obra_id || obra.id, versao_base: f?.versao ?? null, descricao: (novo ? 'Novo funcionário ' : 'Alterar funcionário ') + v.nome });
    fechar(true); voltar?.();
  } }]);
}

export async function formEquipamento(d, obra, eq, voltar) {
  const novo = !eq;
  const cats = d.categorias.filter((c) => c.ativo || c.id === eq?.categoria_id);
  const locs = d.localizacoes.filter((l) => l.ativo || l.id === eq?.localizacao_id);
  if (!locs.length) return toast('Cadastre uma localização na obra antes.', 'erro');
  const cat = h('select', { name: 'categoria_id', required: true, 'data-teste': 'eq-categoria' }, h('option', { value: '' }, 'Selecione'), cats.map((c) => h('option', { value: c.id, selected: c.id === eq?.categoria_id }, c.nome)));
  const locado = h('input', { type: 'checkbox', name: 'locado', checked: !!eq?.locado, 'data-teste': 'eq-locado' });
  const prazo = h('select', { name: 'prazo_tipo' }, h('option', { value: '' }, 'Igual à categoria'), Object.entries(PRAZOS).map(([k, n]) => h('option', { value: k, selected: eq?.prazo_tipo === k }, n)));
  const dias = campo('Dias de prazo', h('input', { name: 'prazo_dias', type: 'number', min: 1, max: 365, value: eq?.prazo_dias || '' }));
  const maleta = campo('Itens da maleta (um por linha)', h('textarea', { name: 'itens_maleta', rows: 4 }, (eq?.itens_maleta || []).join('\n')));
  const blocoLocada = h('div', { class: 'form' },
    campo('Locadora', h('select', { name: 'locadora_id' }, h('option', { value: '' }, '—'), d.fornecedores.filter((f) => f.ativo).map((f) => h('option', { value: f.id, selected: f.id === eq?.locadora_id }, f.nome)))));
  const lacreAtual = eq?.lacre_numero;
  const ajustar = () => {
    dias.hidden = prazo.value !== 'DIAS';
    blocoLocada.hidden = !locado.checked;
    const c = d.cat(cat.value);
    maleta.hidden = !(c?.maleta || (eq?.itens_maleta || []).length);
  };
  [cat, locado, prazo].forEach((x) => x.addEventListener('change', ajustar));
  const form = h('form', { class: 'form' },
    h('div', { class: 'form-linha' },
      campo('Código *', h('input', { name: 'codigo', required: true, maxlength: 30, value: eq?.codigo || '', autocapitalize: 'characters', 'data-teste': 'eq-codigo' })),
      campo('Categoria *', cat)),
    campo('Descrição *', h('input', { name: 'descricao', required: true, maxlength: 150, value: eq?.descricao || '', 'data-teste': 'eq-descricao' })),
    h('div', { class: 'form-linha' }, campo('Marca', h('input', { name: 'marca', maxlength: 60, value: eq?.marca || '' })), campo('Modelo', h('input', { name: 'modelo', maxlength: 60, value: eq?.modelo || '' }))),
    h('div', { class: 'form-linha' }, campo('Nº de série', h('input', { name: 'numero_serie', maxlength: 60, value: eq?.numero_serie || '' })),
      campo('Valor (R$)', h('input', { name: 'valor', type: 'number', min: 0, step: '0.01', value: eq?.valor || '' }))),
    campo('Localização *', h('select', { name: 'localizacao_id', required: true, 'data-teste': 'eq-localizacao' }, locs.map((l) => h('option', { value: l.id, selected: eq ? l.id === eq.localizacao_id : l.padrao }, l.nome)))),
    h('label', { class: 'check' }, locado, 'Máquina locada (identificada pelo patrimônio)'), blocoLocada,
    h('div', { class: 'form-linha' },
      campo('Patrimônio', h('input', { name: 'patrimonio', maxlength: 40, value: eq?.patrimonio || '', autocapitalize: 'characters', 'data-teste': 'eq-patrimonio' }), 'Obrigatório para locada'),
      novo ? campo('Lacre', h('input', { name: 'lacre_numero', maxlength: 40, autocapitalize: 'characters', 'data-teste': 'eq-lacre' }), 'Pode ser informado na primeira liberação')
        : campo('Lacre', h('input', { value: lacreAtual || 'Sem lacre', disabled: true }), 'Troca de lacre: somente o Administrador, no dossiê do equipamento')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'eletrica', checked: eq ? !!eq.eletrica : false }), 'Máquina elétrica (controle de extensões)'),
    h('div', { class: 'form-linha' }, campo('Prazo de devolução', prazo), dias),
    maleta,
    campo('Observações', h('textarea', { name: 'observacoes', rows: 2, maxlength: 500 }, eq?.observacoes || '')),
    novo ? null : h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ativo', checked: eq.ativo }), 'Ativo'));
  cat.addEventListener('change', () => { const c = d.cat(cat.value); if (c && novo) form.elements.eletrica.checked = !!c.eletrica; });
  ajustar();
  await modal(novo ? 'Novo equipamento' : 'Editar ' + rotuloEq(eq), form, [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: async (fechar) => {
    if (!form.reportValidity()) return;
    const v = valoresForm(form);
    if (v.locado && !v.patrimonio) return toast('Máquina locada precisa do patrimônio.', 'erro');
    const codigo = v.codigo.toUpperCase();
    if (d.todosEquipamentos.some((e) => e.id !== eq?.id && String(e.codigo).toUpperCase() === codigo)) return toast('Já existe equipamento com este código.', 'erro');
    const lac = normalizarLacre(v.lacre_numero);
    if (lac && d.todosEquipamentos.some((e) => normalizarLacre(e.lacre_numero) === lac)) return toast('Este lacre já pertence a outra máquina.', 'erro');
    const id = eq?.id || crypto.randomUUID();
    const payload = { ...v, id, codigo, patrimonio: v.patrimonio.toUpperCase(), lacre_numero: novo ? lac : undefined, ativo: novo ? true : v.ativo,
      itens_maleta: v.itens_maleta ? v.itens_maleta.split('\n').map((x) => x.trim()).filter(Boolean) : [], obra_id: obra.id };
    if (novo) payload.situacao = 'DISPONIVEL';
    await salvarComo('ferr.equipamento.salvar', payload, { obra_id: obra.id, versao_base: eq?.versao ?? null, descricao: (novo ? 'Novo equipamento ' : 'Alterar equipamento ') + codigo });
    fechar(true); voltar?.();
  } }]);
}

async function formCategoria(c, voltar) {
  const prazo = h('select', { name: 'prazo_tipo' }, Object.entries(PRAZOS).map(([k, n]) => h('option', { value: k, selected: (c?.prazo_tipo || 'HORA17') === k }, n)));
  const dias = campo('Dias', h('input', { name: 'prazo_dias', type: 'number', min: 1, max: 365, value: c?.prazo_dias || '' }));
  const ajustar = () => { dias.hidden = prazo.value !== 'DIAS'; };
  prazo.addEventListener('change', ajustar);
  const form = h('form', { class: 'form' }, campo('Nome *', h('input', { name: 'nome', required: true, maxlength: 80, value: c?.nome || '' })),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'eletrica', checked: !!c?.eletrica }), 'Elétrica (controle de extensões)'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'maleta', checked: !!c?.maleta }), 'Maleta / kit (conferência de itens)'),
    h('div', { class: 'form-linha' }, campo('Prazo de devolução', prazo), dias),
    campo('Descrição', h('textarea', { name: 'descricao', rows: 2, maxlength: 300 }, c?.descricao || '')),
    c ? h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ativo', checked: c.ativo }), 'Ativa') : null);
  ajustar();
  await modal(c ? 'Editar categoria' : 'Nova categoria', form, [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: async (fechar) => {
    if (!form.reportValidity()) return;
    const v = valoresForm(form);
    await salvarComo('ferr.categoria.salvar', { ...v, id: c?.id || crypto.randomUUID(), ativo: c ? v.ativo : true, obra_id: '' }, { versao_base: c?.versao ?? null, descricao: 'Categoria ' + v.nome });
    fechar(true); voltar();
  } }]);
}

async function formLocalizacao(obra, l, voltar) {
  const form = h('form', { class: 'form' }, campo('Nome *', h('input', { name: 'nome', required: true, maxlength: 80, value: l?.nome || '', placeholder: 'Ex.: Almoxarifado, Torre A, Contêiner 2' })),
    h('div', { class: 'form-linha' }, campo('Tipo', h('input', { name: 'tipo', maxlength: 40, value: l?.tipo || '' })), campo('Responsável', h('input', { name: 'responsavel', maxlength: 120, value: l?.responsavel || '' }))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'padrao', checked: !!l?.padrao }), 'Localização padrão (recebimentos e importação)'),
    l ? h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ativo', checked: l.ativo }), 'Ativa') : null);
  await modal(l ? 'Editar localização' : 'Nova localização', form, [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: async (fechar) => {
    if (!form.reportValidity()) return;
    const v = valoresForm(form);
    await salvarComo('ferr.localizacao.salvar', { ...v, id: l?.id || crypto.randomUUID(), ativo: l ? v.ativo : true, obra_id: obra.id }, { obra_id: obra.id, versao_base: l?.versao ?? null, descricao: 'Localização ' + v.nome });
    fechar(true); voltar();
  } }]);
}

async function formFornecedor(f, voltar) {
  const form = h('form', { class: 'form' }, campo('Nome *', h('input', { name: 'nome', required: true, maxlength: 120, value: f?.nome || '' })),
    h('div', { class: 'form-linha' }, campo('CNPJ', h('input', { name: 'cnpj', maxlength: 20, value: f?.cnpj || '', inputmode: 'numeric' })),
      campo('Tipo', h('select', { name: 'tipo' }, ['Locadora', 'Oficina / assistência', 'Fornecedor'].map((x) => h('option', { selected: f?.tipo === x }, x))))),
    h('div', { class: 'form-linha' }, campo('Contato', h('input', { name: 'contato', maxlength: 120, value: f?.contato || '' })), campo('Telefone', h('input', { name: 'telefone', maxlength: 30, value: f?.telefone || '' }))),
    campo('E-mail', h('input', { name: 'email', type: 'email', maxlength: 200, value: f?.email || '' })),
    f ? h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ativo', checked: f.ativo }), 'Ativo') : null);
  await modal(f ? 'Editar fornecedor' : 'Novo fornecedor ou locadora', form, [{ texto: 'Cancelar', valor: null }, { texto: 'Salvar', classe: 'btn-pri', fn: async (fechar) => {
    if (!form.reportValidity()) return;
    const v = valoresForm(form);
    await salvarComo('ferr.fornecedor.salvar', { ...v, id: f?.id || crypto.randomUUID(), ativo: f ? v.ativo : true, obra_id: '' }, { versao_base: f?.versao ?? null, descricao: 'Fornecedor ' + v.nome });
    fechar(true); voltar();
  } }]);
}

async function formLacres(obra, voltar) {
  const t = h('textarea', { rows: 6, placeholder: 'Um número por linha, ou um intervalo como L-0001 a L-0050' });
  const ok = await modal('Cadastrar lacres (estoque)', h('div', { class: 'form' }, h('p', { class: 'ajuda' }, 'Lacres cadastrados aqui ficam disponíveis e podem ser usados na primeira liberação das máquinas.'), t),
    [{ texto: 'Cancelar', valor: null }, { texto: 'Cadastrar', classe: 'btn-pri', fn: (f) => f(t.value) }]);
  if (!ok) return;
  const nums = [];
  ok.split(/\n+/).map((x) => x.trim()).filter(Boolean).forEach((linha) => {
    const m = /^(.*?)(\d+)\s*(?:a|até|-)\s*(?:\1)?(\d+)$/i.exec(linha);
    if (m && Number(m[3]) >= Number(m[2]) && Number(m[3]) - Number(m[2]) < 500) {
      for (let n = Number(m[2]); n <= Number(m[3]); n++) nums.push(m[1] + String(n).padStart(m[2].length, '0'));
    } else nums.push(linha);
  });
  if (!nums.length) return;
  await salvarComo('ferr.lacres.cadastrar', { id: crypto.randomUUID(), numeros: nums.map(normalizarLacre) }, { obra_id: obra.id, descricao: nums.length + ' lacre(s)' });
  voltar();
}

/* ----------------------- importação ----------------------- */
const MODELOS = {
  FUNCIONARIOS: { titulo: 'Funcionários', colunas: ['nome', 'cpf', 'matricula', 'funcao', 'equipe', 'terceirizado', 'empresa', 'telefone', 'email', 'observacoes'],
    exemplo: ['(apague esta linha) Nome completo', '000.000.000-00', '12345', 'Pedreiro', 'Equipe A', 'Não', '', '(81) 90000-0000', '', ''] },
  EQUIPAMENTOS: { titulo: 'Equipamentos', colunas: ['codigo', 'descricao', 'categoria', 'marca', 'modelo', 'numero_serie', 'patrimonio', 'locado', 'locadora', 'valor', 'localizacao', 'lacre', 'eletrica', 'prazo_tipo', 'prazo_dias', 'itens_maleta', 'observacoes'],
    exemplo: ['(apague esta linha) FUR-001', 'Furadeira de impacto', 'Ferramenta elétrica', 'Marca', 'Modelo', 'SN123', '', 'Não', '', '450', 'Almoxarifado', 'L-0001', 'Sim', 'HORA17 | DIAS | SEM_PRAZO', '', 'item 1; item 2', ''] }
};

function telaImportar(area, obra, d) {
  const tipo = h('select', { 'data-teste': 'import-tipo' }, Object.entries(MODELOS).map(([k, m]) => h('option', { value: k }, m.titulo)));
  const arquivo = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', 'data-teste': 'import-arquivo' });
  const saida = h('div');
  let linhas = [];
  const baixarModelo = async () => {
    await carregarScript('vendor/xlsx.mini.min.js');
    const m = MODELOS[tipo.value];
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet([m.colunas, m.exemplo]), m.titulo);
    const ajuda = tipo.value === 'EQUIPAMENTOS'
      ? [['Campo', 'Como preencher'], ['categoria', 'Nome exato de uma categoria cadastrada: ' + d.categorias.map((c) => c.nome).join(', ')],
        ['localizacao', 'Nome de uma localização da obra (vazio = padrão): ' + d.localizacoes.map((l) => l.nome).join(', ')], ['locado / eletrica', 'Sim ou Não'],
        ['lacre', 'Só para máquina própria; deixe vazio se ainda não tem'], ['patrimonio', 'Obrigatório para locada'], ['itens_maleta', 'Itens separados por ponto e vírgula']]
      : [['Campo', 'Como preencher'], ['cpf', 'Com ou sem pontuação'], ['matricula', 'Obrigatória para funcionário próprio'], ['terceirizado', 'Sim ou Não'], ['empresa', 'Obrigatória para terceirizado'],
        ['funcao', 'Use Encarregado ou Mestre para quem responde pelas liberações']];
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(ajuda), 'Instruções');
    window.XLSX.writeFile(wb, `Modelo importação ${m.titulo}.xlsx`);
  };
  const ler = async () => {
    const f = arquivo.files[0];
    if (!f) return;
    await carregarScript('vendor/xlsx.mini.min.js');
    const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
    const bruto = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
    const chave = (k) => normalizar(k).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    linhas = bruto.map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [chave(k), String(v).trim()])))
      .filter((l) => Object.values(l).some((v) => v) && !String(Object.values(l)[0]).startsWith('(apague'));
    trocar(saida, h('p', {}, `${linhas.length} linha(s) lidas de "${f.name}".`), h('div', { class: 'barra-botoes' },
      h('button', { class: 'btn btn-sec', onclick: () => enviar(true) }, 'Conferir'), h('button', { class: 'btn btn-pri', 'data-teste': 'import-enviar', onclick: () => enviar(false) }, 'Importar')));
  };
  const enviar = async (simular) => {
    if (!navigator.onLine) return toast('A importação precisa de internet.', 'erro');
    trocar(saida, h('p', { class: 'carregando' }, simular ? 'Conferindo…' : 'Importando…'));
    try {
      const r = await chamar('ferr.importar', { obra_id: obra.id, tipo: tipo.value, linhas, simular });
      if (r.erros.length) {
        trocar(saida, h('p', { class: 'msg-erro' }, `${r.erros.length} linha(s) com erro. Nada foi gravado. Corrija a planilha e envie de novo.`),
          h('div', { class: 'tabela-rolagem' }, h('table', { class: 'tabela' }, h('tr', {}, h('th', {}, 'Linha'), h('th', {}, 'Problema')),
            r.erros.slice(0, 300).map((e) => h('tr', {}, h('td', {}, String(e.linha)), h('td', {}, e.mensagem))))));
      } else if (simular) {
        trocar(saida, h('p', { class: 'aviso aviso-ok' }, icone('ok'), `${r.validos} linha(s) prontas para importar.`),
          h('button', { class: 'btn btn-pri', onclick: () => enviar(false) }, 'Importar agora'));
      } else {
        trocar(saida, h('p', { class: 'aviso aviso-ok', 'data-teste': 'import-ok' }, icone('ok'), `${r.importados} registro(s) importado(s).`));
        sync.sincronizar().catch(() => {});
      }
    } catch (e) { trocar(saida, h('p', { class: 'msg-erro' }, e.message)); }
  };
  arquivo.addEventListener('change', ler);
  trocar(area, h('div', { class: 'form form-largo' },
    h('p', {}, 'Baixe o modelo, preencha uma linha por registro e envie o arquivo. Se alguma linha tiver erro, nada é gravado e o app mostra o que corrigir.'),
    h('div', { class: 'form-linha' }, campo('O que importar', tipo), h('div', { class: 'campo' }, h('label', {}, ' '), h('button', { class: 'btn btn-sec', onclick: baixarModelo }, icone('download'), 'Baixar modelo (.xlsx)'))),
    campo('Arquivo preenchido (.xlsx ou .csv)', arquivo), saida));
}
