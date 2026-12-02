# Onboarding obrigatório com cozinha e conexão da IA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tornar o assistente `/configurar` obrigatório para conta nova, perguntar e explicar "usa cozinha?" antes dos modos (passo 8) e terminar ensinando a conectar ChatGPT e Claude ao MCP do Sai aê.

**Architecture:** O passo 8 vira duas telas (8a Cozinha, 8b Modos) sem etapa nova nem renumeração; a cozinha grava `barracas.usa_cozinha` por update direto (RLS do dono). A flag `VITE_ONBOARDING_CONFIG` passa a vir ligada (`=0` desliga). A tela "Conecte sua IA" é só tela, depois da `TelaFinal`, e reaproveita as RPCs `mcp_token_criar` já existentes.

**Tech Stack:** React + Vite + TypeScript, Tailwind v4, Supabase, testes `node --test "tests/*.test.ts"` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-01-onboarding-cozinha-ia-design.md`

## Global Constraints
- Português; código, docs e commits em redação normal e completa (nunca estilo caveman).
- Áreas de toque de no mínimo 44px; um primário mostarda por tela; texto sobre mostarda sempre tinta.
- Não renumerar nem reordenar etapas; `PASSOS`, `ordemDoAssistente` e a RPC `onboarding_salvar_passo` (etapas 3 a 10) NÃO mudam.
- Sem migration nova. Sem ferramenta nova no MCP.
- Barraca antiga (`onboarding_concluido_em` preenchido) nunca é redirecionada nem bloqueada.
- Ícone novo precisa estar em `src/assets/fonts/icones.txt` (`tests/icones.test.ts` falha senão); preferir ícones já listados.
- Não commitar sem o João pedir; cada tarefa termina com `npm test` verde e um commit local só se ele autorizar.

## Review Focus
- Fechar o app entre 8a e 8b: a etapa 8 não conclui, a retomada cai no 8 e o 8a vem preenchido com o valor salvo (teste em T2).
- `barraca.usa_cozinha === undefined` (coluna ausente): o 8a é pulado e o 8b abre direto (T2).
- Salvar a cozinha falha (sem rede ou update sem linha afetada): mostra erro em frase simples e não avança (T2).
- "Voltar" no 8b volta ao 8a, e "Voltar" no 8a vai ao passo 7 (T2).
- Copiar para a área de transferência negado: a chave continua visível e selecionável; a chave aparece uma vez só (T3).
- Falha ao criar a chave (limite de 5, rede): erro visível e "Pular, conecto depois" continua funcionando (T3).
- Conta com a flag `=0`: o assistente não abre e nada muda (T1).

---

### Task 1: Assistente obrigatório por padrão

**Files:**
- Modify: `src/lib/onboardingConfig.ts:302-304`
- Modify: `tests/onboardingConfig.test.ts:228-231` (teste da flag)
- Modify: `tests/onboardingAssistente.test.ts:14` (nome do teste, texto "só olha ... =1")
- Modify: `.env.example` e `docs/onboarding-roteiro-e2e.md` (onde citam `VITE_ONBOARDING_CONFIG=1`, se existirem; conferir com grep)

**Interfaces:**
- Produces: `onboardingConfigHabilitado(valor: unknown): boolean` — `false` só para `'0'` (string); `true` para `undefined`, `''`, `'1'`, qualquer outro valor.

- [ ] **Step 1: Reescrever o teste da flag** em `tests/onboardingConfig.test.ts`: `assert.equal(onboardingConfigHabilitado('0'), false)`; para `[undefined, '', '1', 'true', 1]` esperar `true`.
- [ ] **Step 2: Rodar** `node --test tests/onboardingConfig.test.ts` e ver FALHAR no teste da flag.
- [ ] **Step 3: Implementar** `onboardingConfigHabilitado` como `return valor !== '0'`; trocar o comentário do JSDoc para "ligada por padrão; `VITE_ONBOARDING_CONFIG=0` desliga (chave de emergência)".
- [ ] **Step 4: Ajustar o título** do teste em `tests/onboardingAssistente.test.ts:14` para "Dispatcher só olha o assistente se a flag não for 0" (os `assert.match` de código não mudam).
- [ ] **Step 5: Rodar** `npm test`. Esperado: tudo verde.
- [ ] **Step 6: Atualizar docs** citadas acima (grep `VITE_ONBOARDING_CONFIG`), dizendo que agora vem ligada e `=0` desliga. Commit só com autorização.

### Task 2: Passo da cozinha (8a) antes dos modos (8b)

**Files:**
- Create: `src/components/PassoCozinha.tsx`
- Modify: `src/lib/onboardingConfig.ts` (acrescentar `OPCOES_COZINHA`)
- Modify: `src/lib/onboardingApi.ts` (acrescentar `salvarCozinha`)
- Modify: `src/pages/Configurar.tsx` (render do passo 8, `anterior`, `MolduraPasso` com título opcional, texto do spinner em `TelaFinal` linha ~818)
- Test: `tests/onboardingCozinha.test.ts`

**Interfaces:**
- Produces em `onboardingConfig.ts`: `OPCOES_COZINHA: readonly [{ valor: true; titulo: string; descricao: string }, { valor: false; titulo: string; descricao: string }]`. Textos exatos: `true` → titulo "Tenho cozinha", descricao "O pedido passa pela tela Cozinha (A fazer, depois Pronto) e a Chamada chama a senha."; `false` → titulo "Não tenho cozinha", descricao "O pedido sai direto para o Histórico e as telas Cozinha e Chamada somem do app."
- Produces em `onboardingApi.ts`: `salvarCozinha(barracaId: string, usaCozinha: boolean): Promise<Resultado>` — `supabase.from('barracas').update({ usa_cozinha }).eq('id', barracaId).select('id')`; erro de rede/RLS ou zero linhas afetadas vira `{ ok: false, erro: mensagemErroOnboarding(...) }` em frase simples (mesmo padrão de `salvarMetodos`).
- Produces `PassoCozinha({ inicial, onSalvar }: { inicial: boolean; onSalvar: (usaCozinha: boolean) => Promise<string | null> })`: duas cartas selecionáveis (radiogroup, 44px+), título "Sua barraca tem cozinha?" no corpo, botão "Continuar" via o mesmo `Rodape`-style (copiar o padrão de `PassoPagamento`; sem "Fazer depois"). Exportar `Rodape` de `Configurar.tsx` ou receber `rodape` por props — escolher o mais simples sem duplicar o componente.
- `MolduraPasso` ganha prop opcional `tituloTela?: string` (padrão `titulo(numero)`); o 8a passa "Como você trabalha".

- [ ] **Step 1: Escrever `tests/onboardingCozinha.test.ts`** (teste de fonte + puro, no estilo de `onboardingAssistente.test.ts`): (a) `OPCOES_COZINHA` tem os dois valores `true`/`false` e os textos exatos acima; (b) `Configurar.tsx` chama `salvarCozinha(` e referencia `PassoCozinha`; (c) `Configurar.tsx` pula o 8a quando `barraca.usa_cozinha === undefined` (assert.match no trecho); (d) `onboardingApi.ts` tem `salvarCozinha` com `.from('barracas')` e `usa_cozinha`; (e) `ordemDoAssistente(true)` continua `[1..10]` (sem renumerar); (f) `TelaFinal` não contém mais "Preparando a cozinha" e contém "Preparando seu app".
- [ ] **Step 2: Rodar** `node --test tests/onboardingCozinha.test.ts`. Esperado: FALHA.
- [ ] **Step 3: Implementar** `OPCOES_COZINHA` e `salvarCozinha`.
- [ ] **Step 4: Implementar** `PassoCozinha` com as cartas (usar `Card` e o padrão de seleção de `SeletorModos`/`Chip`; selecionada = borda mostarda, nunca preenchimento).
- [ ] **Step 5: Ligar em `Configurar.tsx`:** estado local `cozinhaRespondida` (`useState(false)`); no `passo === 8`, se `barraca.usa_cozinha !== undefined && !cozinhaRespondida` renderizar `PassoCozinha` com `inicial={barraca.usa_cozinha !== false}`; ao salvar com sucesso, `setBarraca({ ...barraca, usa_cozinha })` e `setCozinhaRespondida(true)` (NÃO chamar `seguinte`/`registrarEvento` de conclusão do passo 8: a etapa só conclui no 8b). `anterior`: se `passo === 8 && cozinhaRespondida`, voltar para `cozinhaRespondida = false` em vez de mudar de passo. Trocar "Preparando a cozinha..." por "Preparando seu app..." na `TelaFinal`.
- [ ] **Step 6: Rodar** `npm test` e `npm run build` (tsc + vite). Esperado: verde, sem erro de tipo.
- [ ] **Step 7: Conferir no navegador** com `npm run dev` numa conta de teste (não faz parte do teste automático): 8a → 8b, voltar, fechar e reabrir entre os dois, escolher "Não tenho cozinha" e ver Cozinha e Chamada sumirem do app no fim.

### Task 3: Tela "Conecte sua IA"

**Files:**
- Create: `src/lib/mcpConector.ts`
- Create: `src/components/ConectarIA.tsx`
- Modify: `src/components/SecaoGestaoIA.tsx` (importar `URL_MCP` e `copiarTexto` de `mcpConector.ts`, removendo as cópias locais nas linhas ~136 e ~147)
- Modify: `src/pages/Configurar.tsx` (`TelaFinal`: botão principal e fase da tela da IA)
- Test: `tests/onboardingConectarIA.test.ts`

**Interfaces:**
- Produces em `mcpConector.ts`: `URL_MCP: string` (mesma expressão atual: `${VITE_SUPABASE_URL sem barra final}/functions/v1/mcp-saiae`); `copiarTexto(texto: string): Promise<boolean>`; `criarChaveMcp(barracaId: string, nome: string): Promise<{ ok: true; token: string } | { ok: false; erro: string }>` chamando `supabase.rpc('mcp_token_criar', { p_barraca_id, p_nome })`, com a mesma tradução de erros de `SecaoGestaoIA` (`limite_de_tokens` → "Limite de 5 conexões ativas. Revogue uma antes."; demais → "Não foi possível criar a conexão. Tente de novo."); `EXEMPLOS_PEDIDO_IA: readonly string[]` com exatamente 3 frases: "Aumente o preço do X-Burger para R$ 28", "Marque a coca 2 litros como esgotada", "Monte meu cardápio a partir desta foto".
- Produces `ConectarIA({ barraca, onConcluir }: { barraca: Barraca; onConcluir: () => void })`: botão "Criar minha chave" (nome fixo "Onboarding"); depois de criar mostra o endereço (`URL_MCP`) e a chave uma única vez, cada um com "Copiar" (mostrar "Copiado"; se `copiarTexto` devolver `false`, o texto continua em campo selecionável `readOnly`); duas seções "ChatGPT" e "Claude" com o passo a passo (Configurações > Conectores > adicionar conector personalizado > colar o endereço e a chave); texto de aviso: "A IA só mexe no cardápio (preços, esgotado, estoque, cupons e fotos) e nada muda sem a sua aprovação no app, em Ajustes > Gestão por IA."; três exemplos; botão "Pular, conecto depois" sempre visível, e "Ir para o início" depois de criar; ambos chamam `onConcluir`.
- Consumes: `TelaFinal` recebe `onIrParaHub`; o botão principal "Conectar minha IA" abre `ConectarIA` e `onConcluir` chama o `onIrParaHub` existente.

- [ ] **Step 1: Escrever `tests/onboardingConectarIA.test.ts`:** (a) `EXEMPLOS_PEDIDO_IA` tem 3 itens; (b) `criarChaveMcp` com cliente simulado devolve `ok:false` e a mensagem do limite para `{ estado: 'limite_de_tokens' }` e `ok:true` com o token para `{ estado: 'ok', token: 'abc' }` (injetar o `rpc` como argumento opcional `rpc = supabase.rpc.bind(supabase)` para testar sem rede); (c) teste de fonte: `SecaoGestaoIA.tsx` importa `URL_MCP` de `../lib/mcpConector` e não define mais `const URL_MCP`; (d) `ConectarIA.tsx` contém "Pular, conecto depois" e o aviso "nada muda sem a sua aprovação"; (e) `Configurar.tsx` referencia `ConectarIA`.
- [ ] **Step 2: Rodar** `node --test tests/onboardingConectarIA.test.ts`. Esperado: FALHA.
- [ ] **Step 3: Implementar** `mcpConector.ts` e refatorar `SecaoGestaoIA.tsx` para usá-lo (sem mudar o comportamento dela; o `import` de `supabase` em `mcpConector.ts` segue o padrão de `onboardingApi.ts`).
- [ ] **Step 4: Implementar** `ConectarIA.tsx` e a fase nova em `TelaFinal`.
- [ ] **Step 5: Rodar** `npm test` e `npm run build`. Esperado: verde.
- [ ] **Step 6: Conferir no navegador** (conta de teste): criar chave, copiar, pular, e erro simulado (revogar até o limite de 5 conexões).

### Task 4: Roteiro e documentação (depois das tarefas 1 a 3)

**Files:**
- Modify: `docs/onboarding-roteiro-e2e.md` (seção nova)
- Modify: `docs/roteiro-gestao-ia.md` (itens de conexão pelo onboarding)
- Modify: `CLAUDE.md` (entrada do assistente: obrigatório por padrão, passo 8 em duas telas, tela da IA)

- [ ] **Step 1: Seção de roteiro** com: conta nova com e sem cozinha; fechar entre 8a e 8b; flag `=0`; tela da IA com chave criada, copiada e pulada; checar que o passo a passo do ChatGPT e do Claude bate com as telas reais antes de publicar (NÃO validado: aceitação de chave fixa pelos dois).
- [ ] **Step 2: Atualizar o `CLAUDE.md`** no parágrafo "Assistente de configuração inicial" (flag, 8a/8b, tela da IA) e remover a frase "Atrás de `VITE_ONBOARDING_CONFIG=1`".
- [ ] **Step 3: Rodar** `npm test`. Esperado: verde.

## Execução sugerida
Onda 1 em paralelo, cada subagente em worktree própria: T1, T2 e T3 (T2 e T3 mexem em regiões diferentes de `Configurar.tsx`, o merge é por trechos). Onda 2: T4 e verificação final (`npm test`, `npm run build`, conferência no navegador). Revisão final de código por um revisor antes de qualquer commit ou deploy.

## Self-review
- Spec coberta: obrigatório (T1), cozinha 8a/8b e spinner (T2), tela da IA com chave, passo a passo, exemplos, aviso e "Pular" (T3), roteiro e riscos (T4). O ajuste "extrair a constante do conector" está em T3.
- Tipos conferidos: `salvarCozinha`, `PassoCozinha`, `OPCOES_COZINHA`, `criarChaveMcp`, `ConectarIA`, `URL_MCP`, `copiarTexto` com o mesmo nome em todas as tarefas.
- Fica de fora de propósito: decisão se o endereço mostrado será `mcp.saiae.com.br/mcp` (hoje seria o do Supabase, certo em staging e produção); o domínio aponta sempre para produção.
