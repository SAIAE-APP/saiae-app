# Onboarding obrigatório com cozinha e conexão da IA (design curto)

Data: 2026-12-01. Status: aguardando aprovação do João. Evolui o assistente de `2026-10-08-onboarding-configuracao-design.md`.

## Intenção
O onboarding passa a decidir como a pessoa opera o app. Duas escolhas definem isso: se a barraca **usa cozinha** (hoje só existe como toggle em Ajustes, `SecaoSemCozinha`) e os **modos de atendimento** (já existe, passo 8). No fim, o onboarding ensina a conectar ChatGPT e Claude ao MCP do Sai aê, para a IA seguir com o cardápio.

## Metas
- Conta nova não usa o app sem terminar o assistente.
- A pergunta "usa cozinha?" é feita e explicada no assistente, antes dos modos.
- Última tela: passo a passo para ChatGPT e Claude, com a chave criada na hora.

## Não metas
- Nenhuma outra escolha de "como opera" além de cozinha e modos (decisão do João).
- Nenhuma ferramenta nova no MCP: a IA continua só com cardápio, preço, esgotado, estoque, cupom e foto. A tela diz isso.
- Barraca antiga nunca é redirecionada nem bloqueada (regra de ouro do assistente, mantida).
- Não há OAuth: a conexão é pela chave de Ajustes, como hoje.

## Anti-metas
- Travar a pessoa se ChatGPT/Claude não aceitarem a chave fixa (não validado). O passo da IA sempre tem "Pular, conecto depois".
- Reordenar ou renumerar as etapas: contas com o assistente pela metade precisam retomar no mesmo lugar.

## Abordagens consideradas
1. **Passo novo numerado** (11, mostrado antes do 8 via `ordemDoAssistente`): a retomada usa "último passo + 1" e `onboarding_etapa`, então a ordem fora de número quebra a retomada, e a RPC `onboarding_salvar_passo` só aceita etapas 3 a 10.
2. **Renumerar os passos**: quebra quem está no meio e as referências `passo` do checklist do Hub.
3. **Dois telas dentro do passo 8** (escolhida): "8a Cozinha" e "8b Modos". Sem etapa nova, sem renumerar, sem mexer na RPC. A cozinha grava na hora ao continuar; a etapa 8 só conclui ao salvar os modos. Fechar o app entre as duas volta ao 8a já preenchido.

## Design
**Cozinha (8a).** Duas cartas grandes, uma pré-marcada como "Tenho cozinha" (padrão atual, `usa_cozinha = true`):
- *Tenho cozinha*: o pedido passa por A fazer → Pronto na tela Cozinha, e a Chamada chama a senha.
- *Não tenho cozinha*: o pedido sai direto para o Histórico e as telas Cozinha e Chamada somem do app.
Grava `barracas.usa_cozinha` por update direto pela RLS do dono (o mesmo caminho de `useSalvarBarraca` em Ajustes); sem RPC nem migration. Se a coluna não existir (`usa_cozinha === undefined`), o 8a é pulado. O toggle em Ajustes continua, com o mesmo campo.

**Obrigatório.** `onboardingConfigHabilitado` passa a ser verdadeiro por padrão e só desliga com `VITE_ONBOARDING_CONFIG=0` (chave de emergência). Origem (1), categoria (2), CNPJ (4), endereço (5) e taxa (9) mantêm "fazer depois"; os demais não têm. `GuardaAssistente`, `Dispatcher` e o cartão do Hub seguem as regras atuais.

**Conexão da IA.** O botão principal da `TelaFinal` leva a uma tela nova "Conecte sua IA" (só tela, não é etapa): cria a chave (`mcp_token_criar`, a mesma RPC de `SecaoGestaoIA`), mostra o endereço do conector e a chave uma única vez com botão de copiar, e dá o passo a passo de ChatGPT e Claude e três exemplos de pedido (preço, foto, importar cardápio de foto). Texto honesto: a IA só mexe no cardápio e sempre pede sua aprovação no app. "Pular, conecto depois" leva ao Hub; o caminho em Ajustes > Conta > Gestão por IA segue igual. Falha ao criar a chave mostra o erro e deixa pular.

**Ajuste de texto.** O spinner "Preparando a cozinha..." vira "Preparando seu app...", porque a barraca pode não ter cozinha.

## Testes e validação
- Funções puras e testes de fonte em `tests/onboarding*.test.ts` (flag padrão ligada, `=0` desliga; 8a pulado sem a coluna).
- Extrair o endereço do conector para uma constante compartilhada com `SecaoGestaoIA`.
- Roteiro manual (`docs/onboarding-roteiro-e2e.md`, nova seção): conta nova com e sem cozinha; fechar entre 8a e 8b; passo da IA com falha.

## Riscos
- O assistente nunca foi executado ponta a ponta (roteiro E2E pendente) e passa a valer para toda conta nova; testar no staging antes de publicar.
- Conexão real com ChatGPT e Claude não validada; a tela promete só o que foi testado (a validar no roteiro de `docs/roteiro-gestao-ia.md`).

## Deixado ao construtor
Visual das cartas (seguir `Chip`/`Card`, 44px de toque), texto exato do passo a passo, rótulo do progresso ("Passo N de M" não muda com o 8a/8b).
