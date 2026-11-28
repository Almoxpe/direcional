/**
 * config.js — configuração do front-end.
 * Na implantação, cole em API_PRODUCAO a URL do Web App do Apps Script (termina em /exec).
 */
const API_PRODUCAO = 'https://script.google.com/macros/s/AKfycbyu7lMnhykeQKw1HOILdKiGUuONqdFxXTvTlccbObLTDtyw2nYmApSqB4vgcGxbGPii/exec';

const local = ['localhost', '127.0.0.1'].includes(location.hostname);

export const CONFIG = {
  VERSAO: '1.0.0',
  API_URL: local ? '/api' : API_PRODUCAO,
  TIMEOUT_MS: 30000,
  SYNC_LOTE: 25,
  SYNC_INTERVALO_MS: 60000,
  FUSO: 'America/Recife',
  RETER_CONFIRMADAS_DIAS: 30
};
