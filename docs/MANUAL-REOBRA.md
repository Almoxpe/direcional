# DIRECIONAL – Manual da Reobra (Sobras de Materiais)

Para almoxarifes, engenheiros e gestores. Versão 3.0.0.

A Reobra serve para uma obra aproveitar o material que sobrou em outra. A obra que tem a sobra cadastra; qualquer obra do regional vê no **catálogo regional** e pede; o engenheiro de quem pediu aprova; a obra de origem transfere na **BUILD** e informa o ID; e a obra que pediu registra o recebimento.

## Como funciona, passo a passo

| Etapa | Quem faz | Onde | O que acontece |
|---|---|---|---|
| 1. Cadastrar a sobra | Almoxarife ou engenheiro da obra de origem | Reobra → **Cadastrar sobra** | A sobra entra no catálogo regional |
| 2. Pedir | Almoxarife ou engenheiro da obra que precisa | **Catálogo regional** → Pedir → **Meu pedido** → Enviar | O saldo fica **reservado** na hora |
| 3. Aprovar | Engenheiro da obra que pediu | **Solicitações → Para aprovar** | Começa a contar o prazo de 72 horas úteis para a BUILD |
| 4. Transferir na BUILD | Almoxarife da obra de origem | **Solicitações → Para transferir** → Informar ID da BUILD | O saldo sai da obra de origem |
| 5. Receber | Almoxarife ou engenheiro da obra que pediu | **Solicitações → Para receber** → Registrar recebimento | Encerra o pedido e conta a economia |

Pedido feito pelo **engenheiro** da própria obra já sai aprovado.

## 1. Cadastrar uma sobra

1. Toque em **Cadastrar sobra**.
2. **Código do insumo**: digite ou escolha da lista. Se o código já existe, a descrição e a unidade vêm sozinhas, e a unidade não pode ser outra. Código novo entra no catálogo de insumos.
3. **Descrição**, **unidade** e **quantidade**. A quantidade aceita até 3 casas decimais, com vírgula (por exemplo, 2,5).
4. **Valor médio** (R$ por unidade): opcional, mas é ele que mede a economia. Sem valor, a sobra aparece como "Sem valor médio".
5. **Localização** e **observação**: opcionais.
6. **Fotos**: até 3, opcionais. A foto leva data, hora e GPS gravados na imagem.
7. Toque em **Cadastrar sobra**. Funciona sem internet: a sobra aparece com "Aguardando sincronização" e sobe quando a conexão voltar.

Em **Sobras da obra** você acompanha o saldo de cada uma: disponível, reservado (em pedidos), transferido e baixado. Tocando numa sobra:

- **Editar**: muda descrição, valor, localização, observação e fotos. Depois que a sobra tem pedido, o código e a unidade não mudam.
- **Ajustar saldo**: corrige a quantidade disponível depois de uma contagem. Pede motivo e fica no histórico.
- **Retirar do catálogo**: quando o material foi usado na própria obra ou se perdeu. O que já estava reservado em pedidos segue normalmente.

## 2. Pedir materiais de outra obra

1. Abra o **Catálogo regional**. Busque pelo código ou descrição, filtre pela obra de origem e ordene.
2. Toque em **Pedir**, informe a quantidade (até o disponível) e confirme. Toque no material para ver fotos e detalhes.
3. Em **Meu pedido**, confira as quantidades, escreva uma observação (para que serve o material) e toque em **Enviar pedido**.

Se o pedido tiver materiais de mais de uma obra, o app gera **uma solicitação por obra de origem**, cada uma com seu número (RO-2026-0001, RO-2026-0002…).

O saldo fica reservado assim que o pedido chega ao servidor. Se outra obra tiver pedido o mesmo material antes e o saldo não for mais suficiente, o app avisa e nada é gravado: ajuste a quantidade e envie de novo.

## 3. Aprovar ou reprovar (engenheiro)

Em **Solicitações → Para aprovar**, abra o pedido, confira e toque em **Aprovar** ou **Reprovar** (a reprovação pede o motivo e devolve o saldo à obra de origem). Ao aprovar, a obra de origem recebe um e-mail com o prazo e o link da BUILD.

## 4. Transferir na BUILD (almoxarife da origem)

1. Em **Solicitações → Para transferir**, abra o pedido. O prazo aparece no topo; o selo fica amarelo no dia do vencimento e vermelho depois.
2. Toque em **Informar ID da BUILD** → **Abrir formulário da BUILD**, faça a transferência lá e copie o ID gerado.
3. Cole o ID e confirme. O mesmo ID não pode ser usado em duas solicitações.

**Prazo de 72 horas úteis**: conta só de segunda a sexta, pulando feriados nacionais (com Carnaval, Sexta-feira Santa e Corpus Christi) e os feriados cadastrados pelo Administrador. Exemplo: aprovado na sexta às 10h, vence na quarta seguinte às 10h. Aprovado no sábado, a contagem começa na segunda às 0h.

## 5. Receber

Em **Solicitações → Para receber**, abra o pedido e toque em **Registrar recebimento**. As quantidades já vêm preenchidas com o que foi transferido. Se chegou menos, corrija e **descreva o que aconteceu** na observação: os gestores das duas obras recebem um e-mail de divergência. O saldo não volta para a origem.

## Cancelar um pedido

Enquanto não tem ID da BUILD, o pedido pode ser cancelado por quem pediu, pelo engenheiro ou pelo gestor da obra que pediu, ou pelo gestor da obra de origem. O saldo reservado volta para a origem. Depois do ID da BUILD, não dá mais para cancelar.

## Formulário, histórico e relatórios

- Em cada solicitação: **Formulário em PDF** (no formato de ordem de transferência) e o histórico completo.
- Em cada sobra: todos os pedidos e movimentações.
- **Relatórios**: sobras disponíveis, solicitações, transferências realizadas, prazo da BUILD e economia gerada. Na tela, em Excel, CSV ou PDF. Escolha "Esta obra" ou "Todas as minhas obras / catálogo regional".
- Na tela inicial, o indicador **Economia** mostra o valor médio dos materiais recebidos no ano (e o que a obra cedeu).

## Avisos por e-mail

| Quando | Quem recebe |
|---|---|
| Pedido enviado | Engenheiros da obra que pediu |
| Pedido aprovado | Almoxarifes da obra de origem (com prazo e link da BUILD) e quem pediu |
| Pedido reprovado ou cancelado | Quem pediu e quem estava aguardando a próxima etapa |
| ID da BUILD informado | Quem recebe na obra que pediu e quem pediu |
| Recebimento com divergência | Gestores das duas obras |
| Todo dia útil às 8h | Cada obra com pedido parado há mais de 1 dia, BUILD vencendo ou vencida, ou material transferido há mais de 2 dias sem recebimento |

## Sem internet

Funcionam sem internet: cadastrar, editar, ajustar e retirar sobras; montar e enviar pedidos; aprovar, informar ID da BUILD, receber e cancelar. Tudo fica "Aguardando sincronização" e sobe quando a conexão volta.

Precisam de internet: relatórios, formulário em PDF, histórico completo, importação por planilha e fotos de sobras tiradas em outro aparelho.

O catálogo mostra o que o aparelho baixou na última sincronização. O saldo real é conferido no servidor quando o pedido sobe.
