/**
 * Tela de sincronização: status, contadores, lista de operações e resolução de conflitos.
 */
import { h, trocar, icone, toast, dataHora, relativo, selo, confirmar, vazio, paginar, barraPaginas, modal } from '../../core/ui.js';
import { sync } from '../../core/sync.js';
import { conexao } from '../../core/api.js';
import { db } from '../../core/db.js';
import { auth } from '../../core/auth.js';

const ROTULOS = {
  PENDENTE: ['Aguardando envio', 'alerta'], ENVIANDO: ['Enviando', 'info'], CONFIRMADO: ['Confirmada no servidor', 'ok'],
  CONFLITO: ['Conflito', 'erro'], ERRO: ['Recusada', 'erro'], REAPLICADA: ['Conflito resolvido (reaplicada)', 'neutro'],
  DESCARTADA: ['Conflito resolvido (descartada)', 'neutro']
};

export async function telaSync(raiz) {
  let filtro = 'TODAS';
  let pagina = 1;
  const corpo = h('div');

  const desenhar = async () => {
    const c = await sync.contadores();
    const ultima = await db.meta('ultima_sync');
    const uid = auth.usuario?.id;
    let lista = (await sync.fila()).filter((o) => o.usuario_id === uid);
    if (filtro === 'AGUARDANDO') lista = lista.filter((o) => ['PENDENTE', 'ENVIANDO'].includes(o.status));
    if (filtro === 'ATENCAO') lista = lista.filter((o) => ['CONFLITO', 'ERRO'].includes(o.status));
    if (filtro === 'CONFIRMADAS') lista = lista.filter((o) => o.status === 'CONFIRMADO');
    const pag = paginar(lista, pagina, 20);

    const botaoSync = h('button', { class: 'btn btn-pri btn-grande', disabled: !navigator.onLine || sync.emAndamento,
      onclick: async () => {
        try { const r = await sync.sincronizar({ forcar: true }); toast(`Sincronização concluída (${r.enviado} operação(ões) enviada(s)).`, 'ok'); }
        catch (e) { toast(e.message, 'erro'); }
      } }, icone('sync'), sync.emAndamento ? 'Sincronizando…' : 'Sincronizar agora');

    const filtroBtn = (cod, txt, n) => h('button', { class: 'chip' + (filtro === cod ? ' chip-ativo' : ''),
      onclick: () => { filtro = cod; pagina = 1; desenhar(); } }, txt + (n !== undefined ? ` (${n})` : ''));

    trocar(corpo, 
      h('div', { class: 'indicadores' },
        h('div', { class: 'indicador ' + (conexao.online ? 'ind-ok' : 'ind-erro') },
          h('span', { class: 'ind-rotulo' }, 'Conexão'), h('strong', {}, conexao.online ? 'ONLINE' : 'OFFLINE'),
          h('span', { class: 'ind-sub' }, conexao.online ? 'Envio automático ativo' : 'Registros ficam guardados no aparelho')),
        h('div', { class: 'indicador' }, h('span', { class: 'ind-rotulo' }, 'Última sincronização'),
          h('strong', { class: 'ind-menor' }, relativo(ultima)), h('span', { class: 'ind-sub' }, dataHora(ultima))),
        h('div', { class: 'indicador' + (c.aguardando ? ' ind-alerta' : '') }, h('span', { class: 'ind-rotulo' }, 'Pendentes'),
          h('strong', { 'data-teste': 'pendentes' }, String(c.aguardando))),
        h('div', { class: 'indicador ind-ok' }, h('span', { class: 'ind-rotulo' }, 'Sincronizadas'),
          h('strong', { 'data-teste': 'confirmadas' }, String(c.CONFIRMADO))),
        h('div', { class: 'indicador' + (c.ERRO + c.CONFLITO ? ' ind-erro' : '') }, h('span', { class: 'ind-rotulo' }, 'Com erro ou conflito'),
          h('strong', { 'data-teste': 'erros' }, String(c.ERRO + c.CONFLITO)))),
      c.outros_usuarios ? h('p', { class: 'aviso' }, icone('alerta'),
        `${c.outros_usuarios} operação(ões) de outro usuário aguardam neste aparelho. Serão enviadas quando ele entrar novamente.`) : null,
      botaoSync,
      h('div', { class: 'chips' }, filtroBtn('TODAS', 'Todas'), filtroBtn('AGUARDANDO', 'Aguardando', c.aguardando),
        filtroBtn('ATENCAO', 'Atenção', c.ERRO + c.CONFLITO), filtroBtn('CONFIRMADAS', 'Confirmadas', c.CONFIRMADO)),
      pag.total ? h('ul', { class: 'lista-ops' }, pag.itens.map(itemOp)) : vazio('Nenhuma operação nesta lista.', 'sync'),
      barraPaginas(pag, (p) => { pagina = p; desenhar(); }));
  };

  const itemOp = (o) => {
    const [rot, tipo] = ROTULOS[o.status] || [o.status, 'neutro'];
    return h('li', { class: 'op op-' + o.status.toLowerCase() },
      h('div', { class: 'op-linha' }, h('strong', {}, o.descricao), selo(rot, tipo)),
      h('div', { class: 'op-meta' },
        h('span', {}, 'Registrada: ' + dataHora(o.criado_local_em)),
        o.confirmado_em ? h('span', {}, 'Confirmada: ' + dataHora(o.confirmado_em)) : null,
        o.tentativas ? h('span', {}, `Tentativas: ${o.tentativas}`) : null,
        h('span', { class: 'op-id', title: o.idempotency_key }, 'ID ' + o.id.slice(0, 8))),
      o.erro && o.status !== 'CONFIRMADO' ? h('p', { class: 'op-erro' }, o.erro) : null,
      o.status === 'CONFLITO' ? h('div', { class: 'op-acoes' },
        h('button', { class: 'btn btn-sec', onclick: () => compararConflito(o) }, 'Ver diferenças'),
        h('button', { class: 'btn btn-pri', onclick: async () => {
          if (await confirmar('Reaplicar alteração', 'Sua alteração será aplicada por cima da versão atual do servidor. Continuar?', 'Reaplicar')) {
            await sync.reaplicar(o.id); toast('Alteração reenviada.', 'ok');
          }
        } }, 'Reaplicar minha alteração'),
        h('button', { class: 'btn btn-perigo', onclick: async () => {
          if (await confirmar('Descartar alteração', 'Sua alteração será descartada e a versão do servidor será mantida. O descarte fica registrado na auditoria.', 'Descartar', 'btn-perigo')) {
            await sync.descartar(o.id); toast('Alteração descartada.', 'ok');
          }
        } }, 'Manter versão do servidor')) : null);
  };

  const compararConflito = (o) => {
    const srv = o.registro_servidor || {};
    const campos = Object.keys(o.payload).filter((k) => k !== 'id');
    modal('Diferenças', h('table', { class: 'tabela' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Campo'), h('th', {}, 'Sua alteração'), h('th', {}, 'Servidor agora'))),
      h('tbody', {}, campos.map((k) => h('tr', { class: String(o.payload[k]) !== String(srv[k]) ? 'dif' : '' },
        h('td', {}, k), h('td', {}, String(o.payload[k] ?? '')), h('td', {}, String(srv[k] ?? '')))))),
    [{ texto: 'Fechar', valor: null }]);
  };

  trocar(raiz, h('section', { class: 'conteudo' }, h('h1', { class: 'titulo-tela' }, 'Sincronização'), corpo));
  await desenhar();
  const parar = [sync.ouvirStatus(desenhar), conexao.ouvir(desenhar)];
  return () => parar.forEach((f) => f());
}
