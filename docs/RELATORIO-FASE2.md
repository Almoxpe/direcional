# DIRECIONAL – Relatório da Fase 2 (Ferramentaria)

Versão 2.0.0 · 28/11/2026

## 1. O que foi implementado

**Operação (funciona sem internet)**
- **Liberação** com várias máquinas de uma vez, em regime de tudo ou nada. Exige colaborador, encarregado ou mestre, foto do colaborador com GPS obrigatório, foto do equipamento e foto do lacre. Data, hora e coordenadas são gravadas na imagem, e o endereço é obtido quando sincroniza.
- **Lacre**: leitura por câmera (QR ou código de barras) ou digitação, e conferência com o cadastro. Na primeira liberação de máquina sem lacre, o almoxarife registra o lacre. Máquinas locadas são identificadas pelo patrimônio. A troca de lacre é feita só pelo Administrador.
- **Prazo** até as 17h; liberação às 17h ou depois vence às 17h do dia seguinte. A categoria ou o equipamento pode definir prazo em dias ou sem prazo.
- **Extensões**: quantidade que sai e quantidade que volta. A que não volta vira pendência.
- **Maletas**: saem e voltam como conjunto, com conferência dos itens.
- **LGPD**: termo de uso de dados com aceite e assinatura na tela, pedido na primeira vez e de novo quando o texto muda.
- **Devolução**: lista só quem está com equipamento e permite devolver um, vários ou todos. Pede conservação Boa ou Defeito, lacre rompido e foto do lacre. Defeito ou lacre rompido levam a máquina para manutenção automaticamente.

**Gestão**
- **Atrasados**: alterar prazo (o almoxarife pode estender até o fim do dia; além disso, só o gestor), estornar e devolver.
- **Manutenção**: oficina, previsão, conclusão como *Reparado* e baixa (só o gestor).
- **Pendências** com registro de como foram resolvidas.
- **Solicitações**: estorno e transferência entre obras precisam de aprovação do gestor, e a obra de destino confirma o recebimento.

**Consulta**: busca por código, descrição, lacre, patrimônio ou nome. Dossiê do equipamento e do funcionário, com histórico completo e fotos.

**Cadastros**: funcionários (CPF validado, matrícula, terceirizado), equipamentos, categorias, localizações, fornecedores e locadoras, e lacres em estoque. Importação por planilha modelo (.xlsx) em regime de tudo ou nada, com a lista de erros por linha.

**Relatórios** (na tela, em Excel ou PDF): em uso, atrasados, movimentações por período, pendências, manutenções, inventário, lacres e funcionários.

**Termos semanais**: toda sexta às 7h, cada obra recebe por e-mail um .zip com um PDF por colaborador (período de sexta a quinta), enviado aos almoxarifes, aos gestores da obra e às cópias configuradas. Os termos também podem ser baixados ou gerados na hora pelo app.

**Alertas**: todo dia às 17h30, cada obra recebe por e-mail a lista de devoluções atrasadas.

**Segurança**: as permissões valem por obra e por perfil. O CPF aparece mascarado para quem não cadastra. Toda alteração fica na auditoria, e as movimentações não podem ser apagadas.

## 2. O que foi testado

- **Servidor: 34 testes automáticos, todos passando** (17 deles são novos, da Ferramentaria). Cobrem liberação, devolução, prazo das 17h, lacre, maleta, extensão, manutenção, estorno e transferência com aprovação, importação, relatórios, termos semanais com envio e retomada, alertas e permissões.
- **Navegador: 20 testes de ponta a ponta, todos passando** (8 deles são novos). Cobrem cadastro, liberação completa com fotos, GPS e assinatura, devolução sem internet com defeito e sincronização depois, manutenção, dossiê, relatório e layout no celular sem rolagem lateral.

## 3. Diferenças em relação ao plano

- **Situação do lacre**: *Em uso* significa aplicado numa máquina, e *Disponível* significa em estoque, ainda não aplicado. Assim a mesma regra serve para máquina guardada e máquina emprestada.
- **Categorias iniciais**: são criadas 5 categorias padrão uma única vez, e podem ser editadas ou desativadas.
- **Fornecedores**: o cadastro foi mantido, porque é usado para locadoras e oficinas.

## 4. Pendências e limitações

- **Logotipo oficial**: segue o "D" provisório até o envio do arquivo.
- **Endereço da foto**: vem do Google Maps na sincronização. Se o serviço falhar, a foto guarda só as coordenadas, sem nova tentativa automática.
- **Falha no meio da gravação**: se o Google Sheets cair no meio de uma operação, uma parte pode ficar gravada. O sistema valida tudo antes de gravar para reduzir esse risco, mas não há transação real na planilha.
- **Cota de e-mail**: uma conta Gmail comum envia para até cerca de 100 destinatários por dia, o que é suficiente para os termos e alertas de algumas dezenas de obras.
- **PDF dos termos** traz os dados e a assinatura, mas não as fotos. As fotos ficam no Drive e no dossiê.
- **Leitura do lacre pela câmera** depende da permissão de câmera do navegador. Sem ela, digite o número.
- **Relatórios, termos, importação e histórico completo** precisam de internet. A operação do dia a dia funciona sem.

## 5. Arquivos entregues

- `backend/`: novos `Ferramentaria.gs` e `FerrServicos.gs`; alterados `Admin.gs`, `Main.gs`, `Perms.gs`, `Repo.gs`, `Schema.gs`, `Setup.gs`, `Sync.gs`, `Triggers.gs` e `appsscript.json`.
- `frontend/`: novo módulo `modules/ferramentaria/` (9 arquivos), `vendor/` (leitor de QR e Excel, com licenças) e arquivos do núcleo atualizados.
- `atualizacao-2.0.0/`: só os arquivos que mudaram, prontos para enviar ao GitHub, **sem `core/config.js`**.
- `docs/ATUALIZACAO-FASE2.md` (passo a passo), `docs/MANUAL-FERRAMENTARIA.md` (manual do almoxarife) e este relatório.

## 6. Roteiro de aceite

1. A tela de login mostra **Versão 2.0.0**.
2. Cadastrar 1 encarregado, 1 funcionário e 1 equipamento elétrico sem lacre.
3. Liberar o equipamento com 1 extensão, registrando o lacre e as fotos.
4. Com o celular em modo avião, devolver o equipamento sem a extensão e marcar Defeito. Desligar o modo avião e conferir que sincronizou.
5. Conferir: o equipamento está em Manutenção, a pendência da extensão foi criada e o dossiê mostra as fotos.
6. Em Relatórios → Termos, gerar o termo da semana e baixar o .zip.
