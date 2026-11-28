/**
 * Servidor de desenvolvimento/homologação local.
 *  - Serve o front-end (pasta frontend/).
 *  - Responde POST /api executando o back-end .gs real sobre o gas-mock.
 *
 * Uso: node dev/server.js [porta]      (padrão 8080)
 * Variáveis: ESTADO=arquivo.json (persistência), LATENCIA_MS=atraso artificial
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { criarAmbiente } = require('./gas-mock');

const PORTA = Number(process.argv[2] || process.env.PORTA || 8080);
const RAIZ = path.join(__dirname, '..', 'frontend');
const ESTADO = process.env.ESTADO || path.join(__dirname, '.estado-dev.json');
const LATENCIA = Number(process.env.LATENCIA_MS || 0);

const amb = criarAmbiente({ arquivoEstado: ESTADO, silencioso: !process.env.DEBUG });
if (!amb.estado().props.CORE_ID) {
  amb.rodar('instalar');
  const l = amb.logs.find((x) => x.includes('PIN PROVISÓRIO'));
  console.log('\n*** Instalação local concluída. ' + l + ' ***\n');
}

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

const servidor = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/api')) {
    let corpo = '';
    req.on('data', (c) => { corpo += c; if (corpo.length > 5e6) req.destroy(); });
    req.on('end', () => {
      setTimeout(() => {
        let saida;
        try { saida = amb.contexto.doPost({ postData: { contents: corpo } }).getContent(); amb.salvar(); }
        catch (e) { saida = JSON.stringify({ ok: false, erro: { codigo: 'INTERNO', mensagem: String(e) } }); }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(saida);
      }, LATENCIA);
    });
    return;
  }
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const arq = path.normalize(path.join(RAIZ, p));
  if (!arq.startsWith(RAIZ) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) {
    res.writeHead(404); res.end('não encontrado'); return;
  }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arq)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(arq).pipe(res);
});

servidor.listen(PORTA, () => console.log('DIRECIONAL dev: http://localhost:' + PORTA));
module.exports = { servidor, amb };
