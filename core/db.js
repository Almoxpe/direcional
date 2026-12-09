/**
 * db.js — armazenamento local (IndexedDB).
 * Stores:
 *   OBRAS, USUARIOS, PERFIS, USUARIO_OBRA, MODULOS, PARAMETROS  → cópia local dos dados sincronizados
 *   fila      → operações aguardando/confirmadas pela sincronização
 *   arquivos  → fotos e assinaturas (enviadas ao servidor antes das operações que as usam)
 *   meta      → sessão, dispositivo, datas da última sincronização
 */
const NOME = 'direcional';
const VERSAO = 9;
export const ENTIDADES = ['OBRAS', 'USUARIOS', 'PERFIS', 'USUARIO_OBRA', 'MODULOS', 'PARAMETROS',
  // Fase 2 — Ferramentaria
  'FUNCIONARIOS', 'CATEGORIAS', 'LOCALIZACOES', 'FORNECEDORES', 'EQUIPAMENTOS', 'LACRES', 'EMPRESTIMOS',
  'PENDENCIAS', 'MANUTENCOES', 'SOLICITACOES',
  // Fase 3 — Reobra
  'REOBRA_OBRAS', 'INSUMOS', 'SOBRAS', 'SOLICITACOES_REOBRA', 'ITENS_REOBRA', 'FERIADOS', 'ESTOQUE_PARADO', 'IMPORTACOES_ESTOQUE',
  // Fase 4 — Locações de Máquinas
  'LOC_OBRAS', 'CATEGORIAS_MAQUINA', 'MAQUINAS', 'VALORES_LOCACAO', 'PARADAS', 'CUSTOS_MAQUINA', 'TRANSF_MAQUINAS', 'ARQUIVOS_LOCACAO',
  // Fase 5 — Locações de Contêineres
  'CONT_OBRAS', 'TIPOS_CONTEINER', 'CONTRATOS_CONT', 'CONTEINERES', 'VALORES_CONT', 'CUSTOS_CONT', 'FATURAS_CONT', 'TRANSF_CONT', 'ARQUIVOS_CONT',
  // Fase 6 — Caçambas
  'CAC_OBRAS', 'TIPOS_CACAMBA', 'CONFIG_FORN_CACAMBA', 'PRECOS_CACAMBA', 'CACAMBAS', 'RETIRADAS_CACAMBA', 'MEDICOES_CACAMBA', 'ARQUIVOS_CACAMBA',
  // Fase 7 — Feedbacks por Equipe
  'FB_OBRAS', 'CRITERIOS_FB', 'EQUIPES_FB', 'MEMBROS_FB', 'AVALIACOES_FB', 'INDIVIDUAIS_FB', 'ACOES_FB', 'ARQUIVOS_FB', 'FB_FUNCIONARIOS',
  // Fase 8 — Painel Gerencial Integrado
  'PAINEL_OBRAS', 'PAINEL_METAS', 'PAINEL_MENSAL'];

let conexao = null;

function abrir() {
  if (conexao) return conexao;
  conexao = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOME, VERSAO);
    req.onupgradeneeded = () => {
      const db = req.result;
      ENTIDADES.forEach((e) => {
        if (!db.objectStoreNames.contains(e)) {
          const s = db.createObjectStore(e, { keyPath: 'id' });
          s.createIndex('obra_id', 'obra_id');
        }
      });
      if (!db.objectStoreNames.contains('fila')) {
        const f = db.createObjectStore('fila', { keyPath: 'id' });
        f.createIndex('status', 'status');
        f.createIndex('seq', 'seq');
        f.createIndex('idempotency_key', 'idempotency_key', { unique: true });
      }
      if (!db.objectStoreNames.contains('arquivos')) db.createObjectStore('arquivos', { keyPath: 'id' });
      const arq = req.transaction.objectStore('arquivos');
      if (!arq.indexNames.contains('status')) arq.createIndex('status', 'status');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'chave' });
    };
    req.onsuccess = () => {
      const d = req.result;
      d.onversionchange = () => { d.close(); location.reload(); }; // outra aba abriu versão nova do banco
      resolve(d);
    };
    req.onerror = () => reject(req.error);
  });
  return conexao;
}

function tx(store, modo, fn) {
  return abrir().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, modo);
    const s = t.objectStore(store);
    let resultado;
    Promise.resolve(fn(s)).then((r) => { resultado = r; });
    t.oncomplete = () => resolve(resultado);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const db = {
  get: (store, id) => tx(store, 'readonly', (s) => req2p(s.get(id))),
  todos: (store) => tx(store, 'readonly', (s) => req2p(s.getAll())),
  porIndice: (store, indice, valor) => tx(store, 'readonly', (s) => req2p(s.index(indice).getAll(valor))),
  put: (store, obj) => tx(store, 'readwrite', (s) => req2p(s.put(obj))),
  putVarios: (store, lista) => tx(store, 'readwrite', (s) => Promise.all(lista.map((o) => req2p(s.put(o))))),
  remover: (store, id) => tx(store, 'readwrite', (s) => req2p(s.delete(id))),
  limpar: (store) => tx(store, 'readwrite', (s) => req2p(s.clear())),
  async meta(chave, valor) {
    if (valor === undefined) {
      const r = await db.get('meta', chave);
      return r ? r.valor : null;
    }
    if (valor === null) return db.remover('meta', chave);
    return db.put('meta', { chave, valor });
  },
  /** Apaga a cópia local dos dados (não apaga a fila). */
  async limparCache() {
    for (const e of ENTIDADES) await db.limpar(e);
    await db.meta('desde', null);
  }
};
