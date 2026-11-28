# DIRECIONAL – Como atualizar para a Fase 2 (Ferramentaria)

Tempo estimado: 30 minutos. Faça num horário sem uso do app. Nenhum dado da Fase 1 é apagado.

Antes de começar, tenha à mão a pasta `fase2` (ou o arquivo `direcional-fase2.zip` descompactado).

---

## Parte 1 — Apps Script (servidor)

1. Abra o projeto do Apps Script (o mesmo da Fase 1), logado com **regionalpe27@gmail.com**.
2. **Substitua o conteúdo** destes arquivos pelos da pasta `backend` (abra o arquivo no editor, apague tudo com Ctrl+A e Delete, e cole o conteúdo novo):
   `Admin.gs`, `Main.gs`, `Perms.gs`, `Repo.gs`, `Schema.gs`, `Setup.gs`, `Sync.gs`, `Triggers.gs`.
   Os arquivos `Audit.gs`, `Auth.gs` e `Util.gs` **não mudaram**.
3. **Crie dois arquivos novos**: clique no **+** ao lado de "Arquivos" → **Script**, dê o nome `Ferramentaria` (o editor acrescenta `.gs`) e cole o conteúdo de `backend/Ferramentaria.gs`. Repita com o nome `FerrServicos`, colando `backend/FerrServicos.gs`.
4. Atualize o `appsscript.json`: em **Configurações do projeto** (engrenagem), marque "Mostrar arquivo de manifesto appsscript.json" se ainda não estiver marcado; abra `appsscript.json` e substitua pelo conteúdo novo (ele acrescenta a permissão de enviar e-mails, usada nos termos e alertas).
5. Salve tudo (ícone de disquete ou Ctrl+S).
6. No topo, escolha a função **instalar** e clique em **Executar**. O Google vai pedir autorização de novo, porque agora o sistema envia e-mails: clique em **Revisar permissões** → escolha a conta → **Avançado** → **Acessar (não seguro)** → **Permitir**.
   - O log deve terminar com "Instalação concluída". Ela cria a planilha **DIRECIONAL_FERRAMENTARIA** na pasta DIRECIONAL/Planilhas, as categorias iniciais, a localização "Almoxarifado" em cada obra e libera o módulo. Ela **não** gera PIN novo.
7. Escolha a função **instalarGatilhos** e clique em **Executar**. Ela agenda: backup diário (2h), alerta de atrasos (17h30) e termos semanais (sexta, 7h).
8. **Publique a nova versão mantendo a mesma URL** (importante):
   **Implantar → Gerenciar implantações →** lápis (Editar) na implantação existente → em "Versão" escolha **Nova versão** → **Implantar**.
   Não use "Nova implantação": isso criaria outra URL e o app deixaria de falar com o servidor.

## Parte 2 — GitHub (aplicativo)

No repositório **almoxpe/direcional**, envie (arrastando em **Add file → Upload files**) os itens da pasta `frontend`, **exceto `core/config.js`**:

- pastas novas: `modules/ferramentaria` e `vendor`
- arquivos alterados: `sw.js`, `css/app.css`, `core/app.js`, `core/db.js`, `core/sync.js`, `core/ui.js`, `core/versao.js` (novo), `modules/auth/telas.js`, `modules/menu/menu.js`

Dica: a pasta `atualizacao-2.0.0` já contém só esses arquivos, na estrutura certa. Basta arrastar o conteúdo dela para a raiz do repositório e clicar em **Commit changes**.

**Não envie `core/config.js`** — o seu tem a URL do Apps Script e o do pacote não tem.

Aguarde 1 a 2 minutos e abra o app. Na primeira abertura ele baixa a nova versão; feche e abra de novo (ou recarregue a página) para usá-la. A tela de login mostra **Versão 2.0.0**.

## Parte 3 — Preparar a Ferramentaria

1. Entre como Administrador, escolha a obra e toque em **Ferramentaria**.
2. **Cadastros → Funcionários**: cadastre (ou importe pela planilha modelo) os funcionários, com CPF e matrícula. Quem libera ou responde pelas liberações precisa ter a função **Encarregado** ou **Mestre**.
3. **Cadastros → Equipamentos**: cadastre ou importe. Máquina própria: informe o lacre (ou deixe para a primeira liberação). Máquina locada: marque "locada" e informe o patrimônio.
4. **Cadastros → Fornecedores e locadoras**: locadoras e oficinas de manutenção.
5. **Administração → Usuários e acessos**: crie os usuários dos almoxarifes (perfil Almoxarife) e gestores (perfil Gestor de obra) e vincule cada um à sua obra. Os termos semanais e os alertas de atraso vão para esses e-mails.
6. Opcional, em **Administração → Parâmetros**: `FERR_EMAILS_COPIA` (e-mails que também recebem termos e alertas), `FERR_LGPD_TEXTO` (texto do termo de dados) e `PRAZO_DEVOLUCAO_PADRAO` (17:00).

## Se algo der errado

- **"Planilha FERRAMENTARIA não instalada"**: a função `instalar` não foi executada depois de colar os arquivos. Execute-a.
- **App continua mostrando o módulo "Em breve"**: confira se a nova versão foi publicada (Parte 1, passo 8) e recarregue o app.
- **E-mails não chegam**: confira se `instalarGatilhos` foi executado e se os usuários estão vinculados à obra com perfil Almoxarife ou Gestor de obra. Contas Gmail comuns enviam até 100 destinatários por dia.
