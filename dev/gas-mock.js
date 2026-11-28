/**
 * gas-mock.js — simulação local (Node.js) dos serviços do Google Apps Script
 * usados pelo back-end: SpreadsheetApp, PropertiesService, LockService, Utilities,
 * ContentService, DriveApp, Session, ScriptApp, Logger.
 *
 * Permite rodar o MESMO código .gs do back-end em testes automatizados e no
 * servidor de desenvolvimento, sem precisar de uma conta Google.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function criarAmbiente(opcoes = {}) {
  const arquivoEstado = opcoes.arquivoEstado || null;
  let estado = { props: {}, planilhas: {}, pastas: {}, arquivos: {}, emails: [] };
  if (arquivoEstado && fs.existsSync(arquivoEstado)) estado = JSON.parse(fs.readFileSync(arquivoEstado, 'utf8'));
  estado.emails = estado.emails || [];
  const gatilhos = [];
  const logs = [];
  let relogio = opcoes.relogio || null; // função que retorna Date "agora" (para testes de tempo)

  const salvar = () => { if (arquivoEstado) fs.writeFileSync(arquivoEstado, JSON.stringify(estado)); };

  // ---------- Planilhas ----------
  function Range(sheetData, r, c, nr, nc) {
    const rows = sheetData.rows;
    const garantir = () => {
      while (rows.length < r - 1 + nr) rows.push([]);
    };
    const api = {
      getValues() {
        const out = [];
        for (let i = 0; i < nr; i++) {
          const row = rows[r - 1 + i] || [];
          const linha = [];
          for (let j = 0; j < nc; j++) linha.push(row[c - 1 + j] === undefined ? '' : row[c - 1 + j]);
          out.push(linha);
        }
        return out;
      },
      setValues(vals) {
        if (vals.length !== nr || vals[0].length !== nc) throw new Error('setValues: dimensão incorreta');
        garantir();
        for (let i = 0; i < nr; i++) {
          const row = rows[r - 1 + i] || (rows[r - 1 + i] = []);
          for (let j = 0; j < nc; j++) row[c - 1 + j] = String(vals[i][j]);
        }
        return api;
      },
      setValue(v) { return api.setValues([[v]]); },
      setFontWeight() { return api; }, setBackground() { return api; }, setFontColor() { return api; },
      setNumberFormat() { return api; }
    };
    return api;
  }

  function Sheet(ssData, nome) {
    const d = () => ssData.sheets[nome];
    const api = {
      getName: () => nome,
      getLastRow: () => d().rows.length,
      getLastColumn: () => d().rows.reduce((m, r) => Math.max(m, r.length), 0),
      getMaxRows: () => Math.max(1000, d().rows.length),
      getMaxColumns: () => Math.max(26, api.getLastColumn()),
      getRange(r, c, nr, nc) { return Range(d(), r, c, nr || 1, nc || 1); },
      appendRow(vals) { d().rows.push(vals.map(String)); return api; },
      deleteRow(n) { d().rows.splice(n - 1, 1); },
      setFrozenRows() { return api; },
      protect() {
        const p = { setDescription: () => p, setWarningOnly: () => p, getEditors: () => [], removeEditors: () => p };
        return p;
      }
    };
    return api;
  }

  function Spreadsheet(id) {
    const ssData = estado.planilhas[id];
    if (!ssData) throw new Error('Planilha não encontrada: ' + id);
    const api = {
      getId: () => id,
      getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id,
      getSheetByName: (n) => (ssData.sheets[n] ? Sheet(ssData, n) : null),
      insertSheet(n) { ssData.sheets[n] = { rows: [] }; return Sheet(ssData, n); },
      getSheets: () => Object.keys(ssData.sheets).map((n) => Sheet(ssData, n)),
      deleteSheet(sh) { delete ssData.sheets[sh.getName()]; }
    };
    return api;
  }

  const SpreadsheetApp = {
    create(nome) {
      const id = 'ss_' + crypto.randomUUID();
      estado.planilhas[id] = { nome, sheets: { Sheet1: { rows: [] } } };
      estado.arquivos[id] = { nome, pasta: null };
      return Spreadsheet(id);
    },
    openById: (id) => Spreadsheet(id),
    flush() {}
  };

  // ---------- Drive ----------
  function Folder(id) {
    const f = estado.pastas[id];
    if (!f) throw new Error('Pasta não encontrada');
    return {
      getId: () => id,
      getName: () => f.nome,
      createFolder(nome) { const nid = 'fd_' + crypto.randomUUID(); estado.pastas[nid] = { nome, pai: id }; return Folder(nid); },
      getFoldersByName(nome) {
        const ids = Object.keys(estado.pastas).filter((k) => estado.pastas[k].pai === id && estado.pastas[k].nome === nome);
        let i = 0;
        return { hasNext: () => i < ids.length, next: () => Folder(ids[i++]) };
      },
      createFile(blob) {
        const nid = 'fl_' + crypto.randomUUID();
        estado.arquivos[nid] = { nome: blob.getName(), pasta: id, criado: Date.now(), mime: blob.getContentType(),
          b64: Buffer.from(blob.getBytes().map((b) => (b < 0 ? b + 256 : b))).toString('base64') };
        return File(nid);
      },
      getFiles() {
        const fs2 = Object.keys(estado.arquivos).filter((k) => estado.arquivos[k].pasta === id && !estado.arquivos[k].lixeira);
        let i = 0;
        return { hasNext: () => i < fs2.length, next: () => File(fs2[i++]) };
      }
    };
  }
  function File(id) {
    const f = estado.arquivos[id];
    return {
      getId: () => id,
      getDateCreated: () => new Date(f.criado || 0),
      moveTo(pasta) { f.pasta = pasta.getId(); return this; },
      makeCopy(nome, pasta) {
        const nid = 'cp_' + crypto.randomUUID();
        estado.arquivos[nid] = { nome, pasta: pasta.getId(), criado: Date.now() };
        return File(nid);
      },
      setTrashed(v) { f.lixeira = v; },
      getName: () => f.nome,
      getBlob() { return Blob(Buffer.from(f.b64 || '', 'base64'), f.mime || 'application/octet-stream', f.nome); }
    };
  }
  const DriveApp = {
    createFolder(nome) { const id = 'fd_' + crypto.randomUUID(); estado.pastas[id] = { nome, pai: null }; return Folder(id); },
    getFolderById: (id) => Folder(id),
    getFileById: (id) => File(id)
  };

  // ---------- Blob ----------
  function Blob(buf, mime, nome) {
    let nm = nome || '';
    const api = {
      getBytes: () => Array.from(buf).map((b) => (b > 127 ? b - 256 : b)),
      getContentType: () => mime,
      getName: () => nm,
      setName(n) { nm = n; return api; },
      getDataAsString: () => buf.toString('utf8'),
      getAs(tipo) {
        // simula a conversão para PDF guardando o HTML depois de um cabeçalho %PDF
        return Blob(Buffer.concat([Buffer.from('%PDF-1.4 simulado\n'), buf]), tipo, nm.replace(/\.[^.]+$/, '') + '.pdf');
      }
    };
    return api;
  }
  const paraBuffer = (dados) => (Array.isArray(dados) ? Buffer.from(dados.map((b) => (b < 0 ? b + 256 : b))) : Buffer.from(String(dados), 'utf8'));

  // ---------- Demais serviços ----------
  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (k in estado.props ? estado.props[k] : null),
      setProperty: (k, v) => { estado.props[k] = String(v); }
    })
  };
  const LockService = { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) };
  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest(alg, texto) {
      const buf = crypto.createHash(alg).update(String(texto), 'utf8').digest();
      return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
    },
    getUuid: () => crypto.randomUUID(),
    newBlob: (dados, mime, nome) => Blob(paraBuffer(dados), mime, nome),
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')).map((b) => (b > 127 ? b - 256 : b)),
    base64Encode: (bytes) => paraBuffer(bytes).toString('base64'),
    zip(blobs, nome) {
      const conteudo = JSON.stringify(blobs.map((b) => ({ nome: b.getName(), tamanho: b.getBytes().length })));
      return Blob(Buffer.from('PK-simulado ' + conteudo), 'application/zip', nome);
    },
    formatDate(data, tz, fmt) {
      const partes = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(data)
        .reduce((o, p) => { o[p.type] = p.value; return o; }, {});
      return fmt.replace('yyyy', partes.year).replace('MM', partes.month).replace('dd', partes.day)
        .replace('HH', partes.hour).replace('mm', partes.minute);
    }
  };
  const ContentService = {
    MimeType: { JSON: 'application/json' },
    createTextOutput: (s) => ({ conteudo: s, setMimeType() { return this; }, getContent() { return s; } })
  };
  const Logger = { log: (m) => logs.push(String(m)) };
  const Session = { getEffectiveUser: () => ({ getEmail: () => 'dono@exemplo.com' }) };
  const ScriptApp = {
    WeekDay: { FRIDAY: 'FRIDAY' },
    getProjectTriggers: () => gatilhos.slice(),
    deleteTrigger(t) { const i = gatilhos.indexOf(t); if (i >= 0) gatilhos.splice(i, 1); },
    newTrigger: (fn) => {
      const cfg = { fn };
      const b = { timeBased: () => b, everyDays: (n) => { cfg.dias = n; return b; }, atHour: (h) => { cfg.hora = h; return b; },
        nearMinute: (m) => { cfg.minuto = m; return b; }, onWeekDay: (d) => { cfg.dia = d; return b; }, after: (ms) => { cfg.apos = ms; return b; },
        inTimezone: () => b, create: () => { const t = { cfg, getHandlerFunction: () => fn }; gatilhos.push(t); return t; } };
      return b;
    }
  };
  const cacheMem = {};
  const CacheService = { getScriptCache: () => ({ get: (k) => cacheMem[k] || null, put: (k, v) => { cacheMem[k] = v; } }) };
  const Maps = { newGeocoder: () => { const g = { setLanguage: () => g, reverseGeocode: (lat, lng) => ({ results: [{
    formatted_address: 'Endereço simulado ' + Number(lat).toFixed(4) + ', ' + Number(lng).toFixed(4) }] }) }; return g; } };
  let cotaEmail = 100;
  const MailApp = {
    getRemainingDailyQuota: () => cotaEmail,
    sendEmail(msg) {
      const n = String(msg.to).split(',').length;
      cotaEmail -= n;
      estado.emails.push({ to: msg.to, subject: msg.subject, anexos: (msg.attachments || []).map((a) => a.getName()) });
    }
  };

  // Date controlável (para testar bloqueio de 10 min e expiração de 12 h)
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0 && relogio) super(relogio()); else super(...a); }
    static now() { return relogio ? relogio().getTime() : RealDate.now(); }
  }

  const contexto = {
    SpreadsheetApp, DriveApp, PropertiesService, LockService, Utilities, ContentService, Logger, Session, ScriptApp,
    CacheService, Maps, MailApp, Buffer: undefined,
    console: opcoes.silencioso ? { log() {}, error() {}, warn() {} } : console,
    Date: FakeDate, JSON, Math, Object, Array, String, Number, Boolean, Error, RegExp, parseInt, isNaN
  };
  vm.createContext(contexto);

  const dirBackend = opcoes.dirBackend || path.join(__dirname, '..', 'backend');
  const arquivos = fs.readdirSync(dirBackend).filter((f) => f.endsWith('.gs')).sort();
  // Concatena num único script, como o Apps Script faz (escopo global compartilhado)
  const codigo = arquivos.map((f) => fs.readFileSync(path.join(dirBackend, f), 'utf8')).join('\n;\n');
  vm.runInContext(codigo, contexto, { filename: 'backend.gs' });

  return {
    contexto,
    logs,
    estado: () => estado,
    salvar,
    definirRelogio(fn) { relogio = fn; },
    /** Executa uma requisição da API (mesmo caminho do doPost). */
    api(req) {
      const saida = contexto.doPost({ postData: { contents: JSON.stringify(req) } });
      salvar();
      return JSON.parse(saida.getContent());
    },
    rodar(fn, ...args) { const r = contexto[fn](...args); salvar(); return r; },
    abas(chave) {
      const id = estado.props[{ FERRAMENTARIA: 'FERR_ID', REOBRA: 'REOBRA_ID' }[chave] || 'CORE_ID'];
      return estado.planilhas[id].sheets;
    },
    gatilhos,
    emails: () => estado.emails,
    definirCotaEmail(n) { cotaEmail = n; }
  };
}

module.exports = { criarAmbiente };
