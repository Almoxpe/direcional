# DIRECIONAL – Relatório da Fase 3 (Sobras de Materiais / Reobra)

Versão 3.0.0 · 28/11/2026

## 1. O que foi implementado

**Sobras (funciona sem internet)**
- **Cadastro** com código do insumo, descrição, unidade (lista fixa, editável pelo Administrador), quantidade com até 3 casas decimais, valor médio opcional, localização opcional, observação e até 3 fotos opcionais com data, hora e GPS.
- **Catálogo de insumos** formado pelos códigos usados nos cadastros. Um código sempre usa a mesma unidade. A lista também pode ser importada por planilha.
- **Saldo controlado**: cadastrado = disponível + reservado + transferido + baixado, nunca negativo. Ajuste de saldo e retirada do catálogo pedem motivo e ficam no histórico.

**Pedido e fluxo entre obras**
- **Catálogo regional** com as sobras disponíveis de todas as obras, com busca, filtro por obra, ordenação e fotos.
- **Pedido** montado no aparelho e separado em **uma solicitação por obra de origem**, com número RO-ano-sequência. O saldo é **reservado no envio**, em regime de tudo ou nada; se outra obra pediu antes, o app avisa e nada é gravado.
- **Aprovação** pelo engenheiro da obra que pediu. Pedido do próprio engenheiro sai aprovado. Reprovação pede motivo e devolve a reserva.
- **Prazo da BUILD**: 72 horas úteis (segunda a sexta), contadas a partir da aprovação, no horário de Recife. Pula os feriados nacionais, que são calculados automaticamente (com Carnaval, Sexta-feira Santa e Corpus Christi), e os feriados estaduais e municipais cadastrados, gerais ou por obra.
- **Transferência**: o almoxarife da origem abre o formulário da BUILD pelo link e informa o ID. O ID não pode se repetir. O saldo sai da origem.
- **Recebimento** item a item. Recebimento a menor exige observação, registra a divergência e avisa os gestores das duas obras, sem devolver saldo.
- **Cancelamento** antes do ID da BUILD, com motivo; a reserva volta para a origem.

**Consulta e relatórios**
- Dossiê da sobra e da solicitação, com histórico completo e imutável.
- Formulário da solicitação em PDF.
- Relatórios na tela, em Excel, CSV ou PDF: sobras disponíveis, solicitações, transferências realizadas, prazo da BUILD e economia gerada.
- Indicadores na tela inicial: catálogo regional, sobras da obra, pedidos para aprovar, transferir e receber, BUILD atrasada e economia do ano (recebida e cedida).
- Importação de sobras e de insumos por planilha modelo (.xlsx), em regime de tudo ou nada, com lista de erros por linha.

**Avisos por e-mail**: pedido para aprovar, aprovação (com prazo e link da BUILD), reprovação, cancelamento, transferência, divergência no recebimento e um resumo diário às 8h nos dias úteis (pedidos parados, BUILD vencendo ou atrasada, material sem recebimento).

**Segurança**: as permissões valem por obra e por perfil; o perfil do vínculo com a obra prevalece sobre o perfil padrão. Toda alteração fica na auditoria, e as movimentações não podem ser apagadas.

## 2. O que foi testado

- **Servidor: 45 testes automáticos, todos passando** (11 deles são novos, da Reobra). Cobrem instalação e permissões, validações do cadastro, fluxo completo, saldo disputado entre duas obras, separação por origem, aprovação automática, reprovação, cancelamento, prazo de 72 horas úteis (inclusive Carnaval de 2027 e feriado de uma obra só), ID da BUILD repetido, ajuste, retirada, relatórios, PDF, importação, alerta diário e módulo desligado.
- **Navegador: 3 roteiros de ponta a ponta, todos passando.** Fase 1, Ferramentaria e um roteiro novo da Reobra entre duas obras com três usuários. O roteiro da Reobra cobre cadastro com foto, cadastro sem internet com sincronização depois, pedido pelo catálogo, aprovação, ID da BUILD, recebimento com divergência, histórico, relatório de economia e as telas no celular sem rolagem lateral.

## 3. Decisões aplicadas (conforme o plano aprovado)

1. 72 horas úteis = segunda a sexta, sem feriados; o Administrador cadastra os feriados locais.
2. Uma solicitação por obra de origem.
3. Saldo reservado no envio do pedido.
4. Aprovação automática quando quem pede é o engenheiro da obra.
5. ID da BUILD só digitado, sem repetição.
6. Recebimento parcial registra divergência e avisa os gestores, sem devolver saldo.
7. Unidades em lista fixa, editável pelo Administrador.
8. Catálogo de insumos formado pelos cadastros, com importação opcional.
9. Fotos da sobra opcionais, até 3.
10. Localização da sobra opcional.
11. Link do formulário da BUILD no app e nos e-mails.

## 4. Pendências e limitações

- **Link da BUILD**: o endereço enviado tem um código de sessão (`flowId`) do login da Autodesk, que pode expirar. Ele fica no parâmetro `REOBRA_LINK_BUILD` e pode ser trocado a qualquer momento.
- **Integração com a BUILD**: o ID é digitado; o sistema não consulta a BUILD para conferir se o formulário existe.
- **Catálogo sem internet**: mostra o que o aparelho baixou na última sincronização. O saldo real é conferido no servidor quando o pedido sobe.
- **Valor médio** é informado pela obra de origem; a economia é estimada por ele.
- **Cota de e-mail**: a conta Gmail comum envia para cerca de 100 destinatários por dia, somando Ferramentaria e Reobra.
- **Falha no meio da gravação**: como na Fase 2, a planilha não tem transação real; o sistema valida tudo antes de gravar para reduzir o risco.
- **Logotipo oficial**: segue o "D" provisório até o envio do arquivo.

## 5. Arquivos entregues

- `backend/`: novos `Reobra.gs` e `ReobraServicos.gs`; alterados `Admin.gs`, `Ferramentaria.gs`, `Main.gs`, `Perms.gs`, `Schema.gs`, `Setup.gs` e `Triggers.gs`.
- `frontend/`: novo módulo `modules/reobra/` (7 arquivos); alterados `core/app.js`, `core/db.js`, `core/sync.js`, `core/ui.js`, `core/versao.js`, `css/app.css`, `sw.js`, `modules/menu/menu.js` e `modules/ferramentaria/comum.js`.
- `atualizacao-3.0.0/`: só os arquivos do app que mudaram, prontos para arrastar no GitHub, **sem `core/config.js`**.
- `docs/ATUALIZACAO-FASE3.md` (passo a passo), `docs/MANUAL-REOBRA.md` (manual dos usuários) e este relatório.

## 6. Roteiro de aceite

1. A tela de login mostra **Versão 3.0.0** e o card **Sobras de Materiais / Reobra** está liberado.
2. Na obra A, cadastrar uma sobra com valor médio e uma foto.
3. Na obra B (outro usuário), encontrar a sobra no catálogo regional e enviar um pedido. Conferir que o disponível na obra A diminuiu.
4. Com o engenheiro da obra B, aprovar. Conferir o prazo da BUILD e o e-mail na obra A.
5. Na obra A, informar o ID da BUILD.
6. Na obra B, registrar o recebimento com uma quantidade menor e observação. Conferir o e-mail de divergência e o histórico da solicitação.
7. Em Relatórios, gerar "Economia gerada" e baixar o formulário em PDF da solicitação.
