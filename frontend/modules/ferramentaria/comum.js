/**
 * Ferramentaria — utilitários compartilhados pelas telas do módulo:
 * dados locais da obra, nomes, prazos, GPS, fotos (câmera), assinatura, leitor de QR Code,
 * bibliotecas sob demanda e downloads.
 */
import { h, trocar, icone, modal, toast, normalizar, selo } from '../../core/ui.js';
import { db } from '../../core/db.js';
import { auth } from '../../core/auth.js';
import { sync } from '../../core/sync.js';
import { obraAtiva } from '../menu/menu.js';

export const SITUACOES = {
  DISPONIVEL: { nome: 'Disponível', tipo: 'ok' },
  EM_USO: { nome: 'Em uso', tipo: 'info' },
  MANUTENCAO: { nome: 'Manutenção', tipo: 'alerta' },
  EM_TRANSFERENCIA: { nome: 'Em transferência', tipo: 'alerta' },
  BAIXADO: { nome: 'Baixado', tipo: 'neutro' },
  DEVOLVIDO_LOCADORA: { nome: 'Devolvido à locadora', tipo: 'neutro' }
};
export const SIT_LACRE = { DISPONIVEL: 'Disponível', EM_USO: 'Em uso', ROMPIDO: 'Rompido', SUBSTITUIDO: 'Substituído' };
export const PRAZOS = { HORA17: 'Até 17h (após 17h, 17h do dia seguinte)', DIAS: 'Número de dias', SEM_PRAZO: 'Sem prazo' };
export const ENCARREGADO = /encarregad|mestre/i;

export const seloSituacao = (s) => selo(SITUACOES[s]?.nome || s, SITUACOES[s]?.tipo || 'neutro');
export const rotuloEq = (e) => (e ? (e.codigo ? e.codigo + ' – ' : '') + e.descricao : '—');
export const normalizarLacre = (v) => String(v || '').trim().toUpperCase().replace(/\s+/g, '');
export const pendente = (r) => (r?._pendente ? selo('Aguardando sincronização', 'alerta') : null);

/** Obra ativa (obrigatória para o módulo — a visão regional usa só consulta e relatórios). */
export async function obraDoModulo() {
  return obraAtiva();
}

export const pode = (perm) => auth.tem(perm);

/** Carrega as entidades da Ferramentaria da obra (ou de todas, na visão regional). */
export async function dadosObra(obraId) {
  const filtro = (lista) => (obraId && obraId !== 'REGIONAL' ? lista.filter((x) => x.obra_id === obraId) : lista);
  const [func, eqs, emps, pend, mans, sols, locs, cats, forns, lacres] = await Promise.all(
    ['FUNCIONARIOS', 'EQUIPAMENTOS', 'EMPRESTIMOS', 'PENDENCIAS', 'MANUTENCOES', 'SOLICITACOES', 'LOCALIZACOES', 'CATEGORIAS', 'FORNECEDORES', 'LACRES']
      .map((t) => db.todos(t)));
  const d = {
    funcionarios: filtro(func), equipamentos: filtro(eqs).filter((e) => e.situacao !== 'EM_TRANSFERENCIA' || e.obra_id === obraId || obraId === 'REGIONAL'),
    aReceber: eqs.filter((e) => e.situacao === 'EM_TRANSFERENCIA' && e.obra_destino_id === obraId),
    emprestimos: filtro(emps), pendencias: filtro(pend), manutencoes: filtro(mans), solicitacoes: filtro(sols), localizacoes: filtro(locs),
    categorias: cats, fornecedores: forns, lacres: filtro(lacres), todosFuncionarios: func, todosEquipamentos: eqs
  };
  d.func = (id) => func.find((f) => f.id === id);
  d.eq = (id) => eqs.find((e) => e.id === id);
  d.cat = (id) => cats.find((c) => c.id === id);
  d.loc = (id) => locs.find((l) => l.id === id);
  d.forn = (id) => forns.find((f) => f.id === id);
  d.abertos = d.emprestimos.filter((e) => e.aberto);
  const agora = new Date().toISOString();
  d.atrasados = d.abertos.filter((e) => e.prazo && e.prazo < agora);
  return d;
}

/* ---------------- prazo (mesma regra do servidor) ---------------- */
const FUSO_MS = -3 * 3600000; // America/Recife
export function calcularPrazo(liberadoEm, tipo = 'HORA17', dias = 0, limite = '17:00') {
  if (tipo === 'SEM_PRAZO') return '';
  const [hh, mm] = String(limite).split(':').map(Number);
  const l = new Date(liberadoEm.getTime() + FUSO_MS);
  const em = (d) => new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() + d, hh, mm) - FUSO_MS);
  if (tipo === 'DIAS') return em(Math.max(1, Number(dias) || 1)).toISOString();
  const hoje = em(0);
  return (liberadoEm < hoje ? hoje : em(1)).toISOString();
}

export function prazoDoEquipamento(eq, cat) {
  if (eq?.prazo_tipo) return { tipo: eq.prazo_tipo, dias: eq.prazo_dias };
  if (cat?.prazo_tipo) return { tipo: cat.prazo_tipo, dias: cat.prazo_dias };
  return { tipo: 'HORA17', dias: 0 };
}

export function textoPrazo(emp) {
  if (!emp.prazo) return 'Sem prazo';
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Recife', dateStyle: 'short', timeStyle: 'short' }).format(new Date(emp.prazo));
  return (emp.prazo < new Date().toISOString() ? 'Venceu ' : 'Até ') + f;
}

export async function parametro(chave, padrao) {
  const p = (await db.todos('PARAMETROS')).find((x) => x.chave === chave && x.escopo === 'GLOBAL');
  return p ? p.valor : padrao;
}

/* ---------------- GPS ---------------- */
export function obterGps({ obrigatorio = false, tempo = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      return obrigatorio ? reject(new Error('Este aparelho não informa a localização (GPS).')) : resolve(null);
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, precisao_m: Math.round(p.coords.accuracy || 0), em: new Date().toISOString() }),
      (e) => (obrigatorio ? reject(new Error(e.code === 1 ? 'Permita o acesso à localização (GPS) para continuar.' : 'Não foi possível obter a localização. Vá para um local aberto e tente de novo.')) : resolve(null)),
      { enableHighAccuracy: true, timeout: tempo, maximumAge: 30000 });
  });
}

/* ---------------- fotos ---------------- */
function lerArquivo(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
}
function carregarImagem(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Imagem inválida.')); i.src = src; });
}

/** Reduz a foto e grava data, hora e coordenadas no canto (carimbo). */
async function prepararFoto(file, gps, carimbo) {
  const max = Number(await parametro('FERR_FOTO_MAX_PX', '1280')) || 1280;
  const img = await carregarImagem(await lerArquivo(file));
  const escala = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, c.width, c.height);
  const linhas = [carimbo, new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Recife', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()),
    gps ? `GPS ${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)} (±${gps.precisao_m} m)` : 'GPS indisponível'].filter(Boolean);
  const fs = Math.max(12, Math.round(c.width / 45));
  g.font = `600 ${fs}px Arial, sans-serif`;
  const alt = (fs + 6) * linhas.length + 8;
  g.fillStyle = 'rgba(0,0,0,.55)';
  g.fillRect(0, c.height - alt, c.width, alt);
  g.fillStyle = '#fff';
  linhas.forEach((t, i) => g.fillText(t, 10, c.height - alt + 6 + fs + i * (fs + 6)));
  return c.toDataURL('image/jpeg', 0.72);
}

/**
 * Abre a câmera (ou a galeria, no computador) e guarda a foto no aparelho para envio.
 * Precisa ser chamada direto do clique do usuário.
 * @returns Promise<{id, dataUrl, gps}|null>
 */
export function tirarFoto({ tipo, obraId, funcionarioId = '', equipamentoId = '', exigirGps = false, frontal = false, carimbo = '', extra = {} }) {
  const input = h('input', { type: 'file', accept: 'image/*', capture: frontal ? 'user' : 'environment', class: 'oculto', 'data-teste': 'entrada-foto' });
  document.body.append(input);
  const gpsP = obterGps({ obrigatorio: exigirGps }).catch((e) => e);
  return new Promise((resolve, reject) => {
    const fim = () => setTimeout(() => input.remove(), 0);
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      fim();
      if (!file) return resolve(null);
      try {
        const gps = await gpsP;
        if (gps instanceof Error) throw gps;
        const dataUrl = await prepararFoto(file, gps, carimbo);
        const id = crypto.randomUUID();
        await sync.guardarArquivo({ id, tipo, obra_id: obraId, funcionario_id: funcionarioId, equipamento_id: equipamentoId, mime: 'image/jpeg',
          base64: dataUrl, latitude: gps?.latitude ?? '', longitude: gps?.longitude ?? '', capturado_em: new Date().toISOString(), ...extra });
        resolve({ id, dataUrl, gps });
      } catch (e) { toast(e.message, 'erro', 6000); reject(e); }
    }, { once: true });
    input.addEventListener('cancel', () => { fim(); resolve(null); }, { once: true });
    input.click();
  });
}

/** Botão de foto com miniatura. onFoto recebe {id, dataUrl, gps}. */
export function botaoFoto(rotulo, opcoes, onFoto, atual = null) {
  const mini = h('span', { class: 'foto-mini' });
  const btn = h('button', { type: 'button', class: 'btn btn-sec btn-foto', 'data-teste': 'foto-' + (opcoes.teste || opcoes.tipo.toLowerCase()) });
  const desenhar = (f) => {
    trocar(mini, f ? h('img', { src: f.dataUrl, alt: rotulo }) : icone('camera'));
    trocar(btn, mini, h('span', {}, f ? rotulo + ' ✓' : rotulo));
    btn.classList.toggle('btn-foto-ok', !!f);
  };
  btn.addEventListener('click', async () => {
    try {
      const f = await tirarFoto(opcoes);
      if (f) { desenhar(f); onFoto(f); }
    } catch (e) { /* mensagem já exibida */ }
  });
  desenhar(atual);
  return btn;
}

/* ---------------- assinatura ---------------- */
export function padAssinatura() {
  const c = h('canvas', { class: 'assinatura', width: 600, height: 220, 'aria-label': 'Área de assinatura', 'data-teste': 'assinatura' });
  const g = c.getContext('2d');
  let desenhando = false, tracos = 0, ultimo = null;
  const fundo = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = '#C9D3E3'; g.beginPath(); g.moveTo(20, 180); g.lineTo(580, 180); g.stroke(); };
  fundo();
  const pos = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * (c.width / r.width), (e.clientY - r.top) * (c.height / r.height)]; };
  c.addEventListener('pointerdown', (e) => { desenhando = true; ultimo = pos(e); c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', (e) => {
    if (!desenhando) return;
    const p = pos(e);
    g.strokeStyle = '#0B1F4D'; g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath(); g.moveTo(...ultimo); g.lineTo(...p); g.stroke();
    ultimo = p; tracos++;
  });
  const parar = () => { desenhando = false; };
  c.addEventListener('pointerup', parar); c.addEventListener('pointercancel', parar);
  return {
    el: c,
    limpar() { tracos = 0; fundo(); },
    vazia: () => tracos < 5,
    png: () => c.toDataURL('image/png')
  };
}

/* ---------------- bibliotecas sob demanda ---------------- */
const scripts = {};
export function carregarScript(src) {
  if (!scripts[src]) {
    scripts[src] = new Promise((res, rej) => {
      const s = h('script', { src });
      s.onload = res; s.onerror = () => rej(new Error('Não foi possível carregar ' + src));
      document.head.append(s);
    });
  }
  return scripts[src];
}

/* ---------------- leitor de QR Code / código de barras ---------------- */
/** Abre a câmera e devolve o texto lido (ou digitado). */
export async function lerCodigo(titulo = 'Ler lacre') {
  let stream = null, parar = false;
  const video = h('video', { class: 'leitor-video', playsinline: true, muted: true });
  const msg = h('p', { class: 'ajuda' }, 'Aponte a câmera para o QR Code ou código de barras.');
  const manual = h('input', { type: 'text', placeholder: 'Ou digite o número', autocapitalize: 'characters', 'data-teste': 'codigo-manual' });
  const resultado = modal(titulo, (fechar) => {
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        video.srcObject = stream;
        await video.play();
        let detector = null;
        if ('BarcodeDetector' in window) {
          try { detector = new window.BarcodeDetector({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'itf'] }); } catch (e) { detector = null; }
        }
        if (!detector) await carregarScript('vendor/jsQR.js');
        const c = document.createElement('canvas');
        const g = c.getContext('2d', { willReadFrequently: true });
        const quadro = async () => {
          if (parar) return;
          try {
            if (detector) {
              const r = await detector.detect(video);
              if (r.length) return fechar(r[0].rawValue);
            } else if (video.videoWidth) {
              c.width = video.videoWidth; c.height = video.videoHeight;
              g.drawImage(video, 0, 0);
              const r = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
              if (r && r.data) return fechar(r.data);
            }
          } catch (e) { /* continua tentando */ }
          setTimeout(quadro, 200);
        };
        quadro();
      } catch (e) {
        trocar(msg, 'Câmera indisponível. Digite o número abaixo.');
        video.remove();
      }
    })();
    return h('div', { class: 'leitor' }, video, msg, h('form', { class: 'form-linha', onsubmit: (e) => { e.preventDefault(); if (manual.value.trim()) fechar(manual.value.trim()); } },
      manual, h('button', { class: 'btn btn-pri', type: 'submit' }, 'Usar')));
  });
  const v = await resultado;
  parar = true;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  return v ? String(v).trim() : null;
}

/* ---------------- escolha em lista com busca ---------------- */
export function escolher(titulo, itens, { texto, detalhe, vazioMsg = 'Nada encontrado.', teste = 'escolha' } = {}) {
  return modal(titulo, (fechar) => {
    const lista = h('ul', { class: 'lista-escolha' });
    const busca = h('input', { type: 'search', placeholder: 'Buscar', 'aria-label': 'Buscar', 'data-teste': teste + '-busca' });
    const desenhar = () => {
      const t = normalizar(busca.value);
      const f = itens.filter((i) => !t || normalizar(texto(i) + ' ' + (detalhe ? detalhe(i) : '')).includes(t)).slice(0, 80);
      trocar(lista, f.length ? f.map((i) => h('li', {}, h('button', { type: 'button', class: 'escolha', onclick: () => fechar(i) },
        h('strong', {}, texto(i)), detalhe ? h('small', {}, detalhe(i)) : null))) : h('li', { class: 'vazio-mini' }, vazioMsg));
    };
    busca.addEventListener('input', desenhar);
    desenhar();
    return h('div', { class: 'escolher' }, busca, lista);
  });
}

/* ---------------- downloads ---------------- */
export function baixarBase64(base64, nome, mime) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  baixarBlob(new Blob([bytes], { type: mime }), nome);
}
export function baixarBlob(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nome });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Exporta uma tabela {colunas, linhas} para Excel (.xlsx) com SheetJS (carregado sob demanda). */
export async function exportarXlsx(titulo, colunas, linhas, nome) {
  await carregarScript('vendor/xlsx.mini.min.js');
  const ws = window.XLSX.utils.aoa_to_sheet([colunas, ...linhas]);
  ws['!cols'] = colunas.map((c, i) => ({ wch: Math.min(50, Math.max(String(c).length, ...linhas.slice(0, 200).map((l) => String(l[i] ?? '').length)) + 2) }));
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, String(titulo).slice(0, 31));
  window.XLSX.writeFile(wb, nome);
}

/** Cabeçalho das telas do módulo com "voltar para a Ferramentaria". */
export function cabecalhoModulo(titulo, obra, extra = null) {
  return h('div', { class: 'ferr-cab' },
    h('a', { href: '#/ferr', class: 'btn-link' }, icone('voltar'), 'Ferramentaria'),
    h('h1', { class: 'titulo-tela' }, titulo, obra ? h('small', { class: 'titulo-obra' }, ' · ' + obra.codigo) : null),
    extra);
}

export const mensagemFila = () => (navigator.onLine ? 'Registrado. Enviando ao servidor…' : 'Registrado no aparelho. Será enviado quando houver internet.');
