# DIRECIONAL – Relatório de conclusão da Fase 1 (Fundação)

Data: 27/11/2026 · Versão 1.0.0 · Status: **pronta para implantação e testes de aceitação da Karol**

## 1. O que foi implementado

| Item | Situação |
| --- | --- |
| Identidade visual | Azul #003DA5, vermelho #BA0C2F, fundo cinza-claro, Inter, botões de 48 px ou mais, cabeçalho padrão, cards com indicadores. |
| Ícone PWA | Gerado em 192, 512, maskable e iPhone. **O "D" é provisório**: troco pelo da logomarca oficial quando o arquivo chegar. |
| Login | E-mail + PIN de 6 dígitos; só `@direcional.com.br` e exceções cadastradas (hoje: regionalpe27@gmail.com). |
| Segurança do PIN | Hash SHA-256 iterado (1.000 rodadas) com salt por usuário e segredo fora da planilha. PIN provisório com troca obrigatória. PINs fracos recusados. |
| Bloqueio | 5 tentativas erradas bloqueiam por 10 minutos, com contagem regressiva na tela. |
| Sessão | 12 horas, renovada automaticamente quando faltam menos de 2 h. Token guardado só como hash. Logout e desativação derrubam a sessão na hora. |
| Perfis | Administrador, Gestor regional, Gestor de obra, Engenheiro, Almoxarife e Funcionário, com permissões por código. |
| Obras | 747C, 652C, 530C, 530CB, 669C, 792C e 656C cadastradas na instalação. Inclusão, edição e desativação pela Administração. |
| Escopo por obra | Cada usuário recebe e guarda no aparelho só as obras autorizadas; perfis regionais veem todas. Tudo conferido no servidor. |
| Banco de dados | Planilha `DIRECIONAL_CORE` com 9 abas, colunas padrão em todo registro e IDs únicos. Acesso a dados isolado em `Repo.gs`, para migração futura. |
| Auditoria | Registro imutável de logins, falhas, bloqueios, PINs, alterações (antes e depois), conflitos e descartes. Consulta com filtros e exportação CSV. |
| Sincronização offline | IndexedDB, fila real, chave de idempotência, controle de versão, conflitos com decisão do usuário, reenvio automático com espera crescente e tela de sincronização completa. |
| Menu principal | 8 módulos; os 7 ainda não construídos aparecem como "Em breve · Fase N". Ativação e desativação pela Administração. |
| Rotinas automáticas | Backup diário da planilha às 02h, mantendo 30 cópias. |
| Dados de demonstração | Coluna `demo` em todos os cadastros e ação de remoção que nunca toca no histórico. Não há dados fictícios na instalação. |

## 2. O que foi testado

**28 testes automatizados, todos passando.**

**Back-end: 17 testes.** Eles rodam o código `.gs` real numa simulação local dos serviços do Google.

- instalação (abas, perfis, módulos, parâmetros, 7 obras, admin) e reinstalação sem duplicar;
- PIN nunca em texto aberto, nem na planilha nem na auditoria;
- troca obrigatória do PIN provisório e recusa de PINs fracos;
- restrição de domínio de e-mail;
- bloqueio após 5 erros, liberação após 10 minutos, eventos na auditoria;
- expiração de 12 h, renovação e logout;
- reenvio da mesma operação 3 vezes gravando uma única vez;
- conflito de versão sem aplicar a alteração e preservando o servidor;
- código de obra duplicado recusado;
- permissões no servidor contra chamadas diretas à API (perfil e obra);
- desativação derrubando sessões; admin não desativa a si mesmo;
- carga incremental; validação de parâmetros;
- auditoria paginada e imutável; requisições inválidas.

**Ponta a ponta no navegador Chromium: 11 testes**, com o app real, Service Worker e IndexedDB:

1. primeiro acesso com troca de PIN;
2. seleção de obra e menu com 8 módulos;
3. cadastro **sem internet**, recarga do app offline, envio automático ao voltar;
4. queda de conexão **depois** de o servidor gravar: o reenvio não duplica;
5. conflito entre dois aparelhos: aparece na tela e não é confirmado em silêncio; o descarte vai para a auditoria;
6. cadastro de usuário com obra e geração de PIN provisório;
7. consulta da auditoria;
8. usuário de obra vê só a sua obra e não acessa a Administração, nem digitando o endereço;
9. bloqueio após 5 PINs errados;
10. layout no iPhone e no tablet, sem rolagem horizontal;
11. nenhum erro de JavaScript na página.

Capturas de tela: pasta `tests/capturas/`.

**Ainda não testado:** a execução no Google real (Apps Script, Planilhas e Drive). Isso só acontece depois da implantação na sua conta. O roteiro está na seção 6.

## 3. Pendências

- Logotipo oficial, para o ícone definitivo.
- Nome e cidade de cada obra; podem ser preenchidos direto pela Administração.
- Cadastro de funcionários (dados pessoais, fotos, LGPD): entra na Fase 2, junto da Ferramentaria.
- Textos de política de privacidade e consentimento LGPD: dependem de aprovação jurídica ou do DPO. Entram com a primeira coleta de dados pessoais, na Fase 2.

## 4. Diferenças em relação ao planejamento aprovado

- A aba `DEMO_FLAG` virou uma coluna `demo` em cada cadastro. É mais simples e funciona igual.
- No vínculo usuário × obra, as colunas se chamam `usuario_ref` e `obra_ref`. Assim `usuario_id` e `obra_id` mantêm o significado padrão: quem criou o registro e a obra dona.

## 5. Arquivos criados

```
backend/   Main.gs Auth.gs Perms.gs Repo.gs Sync.gs Audit.gs Admin.gs Setup.gs Triggers.gs Schema.gs Util.gs appsscript.json
frontend/  index.html manifest.webmanifest sw.js css/app.css icons/*
           core/ app.js api.js auth.js db.js sync.js ui.js config.js
           modules/ auth/telas.js menu/menu.js sync/tela.js admin/admin.js
dev/       gas-mock.js (simulação do Google) server.js (servidor local)
tests/     backend.test.js e2e.test.js capturas/
docs/      IMPLANTACAO.md MANUAL-RAPIDO.md RELATORIO-FASE1.md
```

Para acrescentar um módulo nas próximas fases:

- **Back-end:** um arquivo `.gs` próprio, que chama `registrarAcao()` e `registrarOperacao()`, e suas abas em `Schema.gs`.
- **Front-end:** uma pasta em `modules/`, registrada em `ROTAS` (`app.js`) e em `TIPOS` (`sync.js`).

O núcleo não precisa mudar.

## 6. Roteiro de aceitação (após implantar)

1. Entrar com o PIN provisório e criar o PIN pessoal.
2. Completar os nomes das obras.
3. Cadastrar um usuário de teste `@direcional.com.br` com perfil Almoxarife numa obra e gerar o PIN.
4. No celular desse usuário, instalar o app, entrar e conferir que só aparece a obra dele.
5. No computador do admin, ativar o modo avião, editar uma obra, reabrir o app, desligar o modo avião e ver o envio automático.
6. Errar o PIN 5 vezes e ver o bloqueio. Em seguida, desbloquear pela Administração.
7. Conferir a auditoria e a planilha `DIRECIONAL_CORE` no Drive.

## 7. Limitações conhecidas

- **Conta Gmail comum:** o Google limita o tempo diário de gatilhos (cerca de 90 min por dia) e as execuções simultâneas (cerca de 30). Para a Fase 1 isso basta. Com dezenas de almoxarifes operando ao mesmo tempo, vale migrar para uma conta Google Workspace da Direcional.
- **Gravações em fila única:** para não haver conflito, o servidor grava uma requisição por vez. Cada chamada leva de 1 a 3 segundos. O app trabalha em lotes para compensar.
- **Primeiro acesso exige internet.** Depois, o app funciona offline até a sessão de 12 h expirar.
- **Envio automático só com o app aberto** (ou ao reabri-lo). O iPhone não permite sincronizar com o app fechado.
- **iPhone:** instale na tela de início, senão o Safari pode limpar os dados após 7 dias sem uso.
- **Hash do PIN:** o Apps Script não oferece bcrypt ou Argon2. A proteção vem do hash iterado com salt e segredo, mais o bloqueio por tentativas.
- **Mensagem de bloqueio:** ela revela que o e-mail existe. É uma troca aceita para orientar o usuário; os demais erros não revelam.
- **Ícone:** provisório até a logomarca oficial chegar.
