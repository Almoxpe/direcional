# DIRECIONAL – Como atualizar para a Fase 3 (Sobras de Materiais / Reobra)

Tempo estimado: 25 minutos. Faça num horário sem uso do app. Nenhum dado das Fases 1 e 2 é apagado.

Antes de começar, tenha à mão a pasta `fase3` (ou o arquivo `direcional-fase3.zip` descompactado).

---

## Parte 1 — Apps Script (servidor)

1. Abra o projeto do Apps Script (o mesmo de antes), logado com **regionalpe27@gmail.com**.
2. **Substitua o conteúdo** destes arquivos pelos da pasta `backend`. Abra cada arquivo no editor, apague tudo (Ctrl+A e Delete) e cole o conteúdo novo:
   `Admin.gs`, `Ferramentaria.gs`, `Main.gs`, `Perms.gs`, `Schema.gs`, `Setup.gs` e `Triggers.gs`.
   Os demais (`Audit.gs`, `Auth.gs`, `FerrServicos.gs`, `Repo.gs`, `Sync.gs`, `Util.gs` e `appsscript.json`) **não mudaram**.
3. **Crie dois arquivos novos**: clique no **+** ao lado de "Arquivos" → **Script**, dê o nome `Reobra` (o editor acrescenta `.gs`) e cole o conteúdo de `backend/Reobra.gs`. Repita com o nome `ReobraServicos`, colando `backend/ReobraServicos.gs`.
4. Salve tudo (Ctrl+S).
5. No topo, escolha a função **instalar** e clique em **Executar**. O log deve terminar com "Instalação concluída". Ela:
   - cria a planilha **DIRECIONAL_REOBRA** na pasta DIRECIONAL/Planilhas;
   - libera o módulo **Sobras de Materiais / Reobra** e dá as permissões aos perfis;
   - cria os parâmetros novos (prazo da BUILD, unidades, link da BUILD).
   Ela **não** gera PIN novo e não mexe nos dados existentes.
6. Escolha a função **instalarGatilhos** e clique em **Executar**. Ela acrescenta o alerta diário da Reobra (dias úteis, às 8h) e passa a incluir a planilha nova no backup diário.
7. **Publique a nova versão mantendo a mesma URL** (importante):
   **Implantar → Gerenciar implantações →** lápis (Editar) na implantação existente → em "Versão" escolha **Nova versão** → **Implantar**.
   Não use "Nova implantação": isso criaria outra URL e o app deixaria de falar com o servidor.

## Parte 2 — GitHub (aplicativo)

A pasta `atualizacao-3.0.0` tem só os arquivos que mudaram, já na estrutura certa, **sem `core/config.js`**.

1. Abra o repositório **almoxpe/direcional** → **Add file → Upload files**.
2. Abra a pasta `atualizacao-3.0.0` no computador, selecione **tudo o que está dentro dela** (as pastas `core`, `css`, `modules` e o arquivo `sw.js`) e **arraste** para a área de upload do GitHub.
   **Arraste as pastas.** Não use o botão "choose your files": ele envia os arquivos soltos, sem as pastas, e o app não encontra o módulo (foi o que aconteceu na Fase 2).
3. Confira a lista que o GitHub mostra: os nomes devem aparecer com o caminho, por exemplo `modules/reobra/inicio.js` e `core/app.js`.
4. Clique em **Commit changes**.

**Não envie `core/config.js`.** O seu tem a URL do Apps Script; o do pacote não tem (por isso ele não está na pasta de atualização).

Aguarde 1 a 2 minutos e abra o app. Na primeira abertura ele baixa a versão nova; feche e abra de novo (ou recarregue a página). A tela de login mostra **Versão 3.0.0**.

### Limpeza opcional (arquivos soltos da Fase 2)

Se na raiz do repositório ainda existirem arquivos soltos da Fase 2 (por exemplo `inicio.js`, `liberar.js`, `comum.js` fora da pasta `modules`), eles não atrapalham, mas podem ser apagados: abra o arquivo no GitHub → menu **…** → **Delete file** → **Commit changes**. **Não apague** nada que esteja dentro das pastas `core`, `css`, `modules`, `vendor` e `icons`, nem `index.html`, `sw.js` e `manifest.webmanifest`.

## Parte 3 — Preparar a Reobra

1. **Administração → Usuários e acessos**: confira os perfis de quem vai usar o módulo em cada obra:
   - **Engenheiro**: cadastra sobras, pede, **aprova** os pedidos da própria obra (pedido feito por ele já sai aprovado) e recebe.
   - **Almoxarife**: cadastra sobras, pede, **faz a transferência na BUILD** quando a obra dele é a origem e recebe.
   - **Gestor de obra**: tudo, menos aprovar; recebe os avisos de divergência e pode cancelar pedidos.
   - **Gestor regional**: consulta e relatórios de todas as obras.
2. **Administração → Parâmetros** (opcional):
   - `REOBRA_PRAZO_BUILD_HORAS`: horas úteis para a transferência na BUILD (padrão 72).
   - `REOBRA_UNIDADES`: unidades aceitas no cadastro (padrão UN, M, M², M³, KG, L, SC, CX, PC, BR, RL, TON).
   - `REOBRA_LINK_BUILD`: link do formulário da BUILD. O link enviado tem um código de sessão (`flowId`) do login da Autodesk. Se ele expirar, troque aqui pelo endereço que vocês usam para abrir o formulário.
   - `REOBRA_EMAILS_COPIA`: e-mails que também recebem o alerta diário.
   - `APP_URL`: endereço do app, usado nos links dos e-mails.
3. **Reobra → Relatórios e cadastros → Feriados**: cadastre os feriados estaduais e municipais (por exemplo, Data Magna de Pernambuco e o São João, se a obra para). Os nacionais, com Carnaval, Sexta-feira Santa e Corpus Christi, já entram sozinhos.
4. **Reobra → Relatórios e cadastros → Importar planilha** (opcional): baixe o modelo e importe as sobras existentes de cada obra. O Gestor de obra também pode importar a lista de códigos de insumos.

## Se algo der errado

- **"Planilha REOBRA não instalada"**: a função `instalar` não foi executada depois de colar os arquivos. Execute-a.
- **O card Reobra aparece como "Em breve"**: a nova versão do servidor não foi publicada (Parte 1, passo 7). Publique e recarregue o app.
- **Toco no card e aparece "Este módulo chegou numa versão nova do aplicativo"**: o app no celular ainda é o antigo ou os arquivos não chegaram nas pastas certas do GitHub. Confira se existe `modules/reobra/inicio.js` no repositório, feche e abra o app.
- **E-mails não chegam**: confira se os usuários estão vinculados à obra com o perfil certo (Engenheiro para aprovar, Almoxarife para transferir e receber). Contas Gmail comuns enviam até cerca de 100 destinatários por dia, somando Ferramentaria e Reobra.
