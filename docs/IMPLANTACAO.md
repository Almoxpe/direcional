# DIRECIONAL – Implantação da Fase 1

Tempo estimado: 30 a 40 minutos. Você precisa de:

- acesso à conta Google **regionalpe27@gmail.com**, que será a dona da planilha e do script;
- uma conta no GitHub (gratuita), para publicar o aplicativo.

---

## Parte 1 — Back-end (Google Apps Script)

1. Entre em <https://script.google.com> com a conta **regionalpe27@gmail.com**.
2. Clique em **Novo projeto** e renomeie-o para `DIRECIONAL API`.
3. Em **Configurações do projeto** (ícone de engrenagem), marque **"Mostrar arquivo de manifesto appsscript.json no editor"**.
4. No editor, abra `appsscript.json` e substitua o conteúdo pelo arquivo `backend/appsscript.json`.
5. Crie um arquivo de script para cada arquivo `.gs` da pasta `backend/` (botão **+ → Script**), com o **mesmo nome** e o mesmo conteúdo:
   `Admin`, `Audit`, `Auth`, `Main`, `Perms`, `Repo`, `Schema`, `Setup`, `Sync`, `Triggers`, `Util`.
   Apague o arquivo `Código.gs` que vem vazio.
6. No topo do editor, escolha a função **`instalar`** e clique em **Executar**.
   - O Google vai pedir autorização. Clique em **Revisar permissões → regionalpe27@gmail.com → Avançado → Acessar DIRECIONAL API (não seguro) → Permitir**. O aviso aparece porque o script é seu e não foi publicado na loja do Google; é esperado.
7. Abra o **Registro de execução** (embaixo). Ele mostra:
   ```
   Administrador inicial: regionalpe27@gmail.com
   PIN PROVISÓRIO: 123456
   ```
   **Anote o PIN.** Ele aparece uma única vez. (Se perder, execute `redefinirPinAdministrador`.)
8. Escolha a função **`instalarGatilhos`** e clique em **Executar** (backup diário às 02h).
9. Clique em **Implantar → Nova implantação**:
   - Tipo: **App da Web**
   - Executar como: **Eu (regionalpe27@gmail.com)**
   - Quem pode acessar: **Qualquer pessoa**
   - Clique em **Implantar** e **copie a URL** (termina em `/exec`).

> "Qualquer pessoa" é necessário para o aplicativo conseguir falar com a API. A segurança não depende disso: toda chamada exige e-mail + PIN válidos, sessão ativa e permissão conferida no servidor. A planilha **não** é compartilhada com ninguém.

O que foi criado no seu Google Drive:

```
DIRECIONAL/
  Planilhas/DIRECIONAL_CORE      ← banco de dados (não edite à mão)
  Arquivos por obra/747C, 652C…  ← fotos e documentos (a partir da Fase 2)
  Backups/                       ← cópia diária da planilha (30 dias)
```

---

## Parte 2 — Front-end (aplicativo PWA no GitHub Pages)

1. Na pasta `frontend/`, abra `core/config.js` e troque a linha
   `const API_PRODUCAO = 'https://script.google.com/macros/s/COLE_AQUI_O_ID_DA_IMPLANTACAO/exec';`
   pela URL copiada no passo 9.
2. Entre em <https://github.com>, clique em **New repository**, nome `direcional`, visibilidade **Public**, **Create repository**.
3. Clique em **uploading an existing file** e arraste **todo o conteúdo da pasta `frontend/`** (não a pasta em si: `index.html` precisa ficar na raiz do repositório). **Commit changes**.
4. Vá em **Settings → Pages**. Em *Branch*, escolha `main` e `/ (root)` e clique em **Save**.
5. Em 1 a 2 minutos o endereço aparece no topo da página, por exemplo `https://SEU-USUARIO.github.io/direcional/`.

> O repositório público contém só o código do aplicativo. Nenhum dado, PIN ou planilha fica no GitHub.

---

## Parte 3 — Primeiro acesso

1. Abra o endereço do aplicativo no celular ou computador.
2. Entre com `regionalpe27@gmail.com` e o PIN provisório. O app pede para criar seu PIN pessoal de 6 números.
3. Em **Administração → Obras**, complete nome e cidade de cada obra.
4. Em **Administração → Usuários e acessos**, cadastre as pessoas (só e-mails `@direcional.com.br`), escolha o perfil e as obras.
5. Para cada pessoa, abra **Editar → Gerar PIN provisório** e entregue o PIN pessoalmente.

### Instalar como aplicativo

- **Android (Chrome):** menu ⋮ → **Instalar aplicativo**.
- **iPhone/iPad (Safari):** botão Compartilhar → **Adicionar à Tela de Início**.
- **Computador (Chrome/Edge):** ícone de instalar na barra de endereço.

No iPhone, **instale na tela de início**: o Safari pode apagar dados de sites que ficam 7 dias sem uso, e o app instalado não sofre essa limpeza.

---

## Atualizar uma versão (fases seguintes)

- **Back-end:** cole os arquivos novos e use **Implantar → Gerenciar implantações → ✏️ → Versão: Nova versão → Implantar**. Assim a URL continua a mesma. Depois execute `instalar()` de novo: ele só acrescenta abas e colunas novas e não apaga nada.
- **Front-end:** suba os arquivos alterados no GitHub e aumente `VERSAO` em `sw.js` (ex.: `direcional-v1.1.0`). O app avisa "Nova versão disponível" e passa a usá-la na abertura seguinte.

---

## Ambiente de testes local (opcional, para desenvolvimento)

Requer Node.js 20+.

```bash
npm install            # instala o Playwright (só para os testes de navegador)
npm run dev            # http://localhost:8080 — o PIN provisório aparece no terminal
npm test               # testes do back-end + testes de ponta a ponta no navegador
```

O servidor local executa **os mesmos arquivos `.gs`** do Apps Script sobre uma simulação dos serviços do Google (`dev/gas-mock.js`). Os dados locais ficam em `dev/.estado-dev.json`; apague o arquivo para recomeçar.
