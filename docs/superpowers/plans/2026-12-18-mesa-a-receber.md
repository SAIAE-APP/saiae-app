# Mesa "a receber" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar a conta aberta de cada mesa numa aba "A receber" da Cozinha (com "Fechar conta") e destacar o valor das mesas abertas no Faturamento.

**Architecture:** Reaproveita a comanda aberta (`useComandasAbertas`, `FecharComandaSheet`, `fechar_comanda`). Sem migration. Regras novas são funções puras testadas com `node --test`; as telas só ligam essas funções. Tudo atrás de `comandaAbertaLigada(barraca)`: desligado, nada muda.

**Tech Stack:** React + Vite + TypeScript, Tailwind v4, Supabase, testes `node --test` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-18-mesa-a-receber-design.md`

## Global Constraints

- Cobrança POR MESA: sem cobrança por pedido e sem pagamento dividido.
- Sem migration e sem mudança de RPC.
- O total faturado NÃO muda: o "A receber" é só um bloco à parte, nunca somado ao faturamento recebido.
- Áreas de toque de no mínimo 44px (`min-h-11`); mobile-first; Cozinha continua funcionando offline (nenhuma tela fixa vira `React.lazy`).
- Textos visíveis em português, com acento; ícones só da lista de `src/assets/fonts/icones.txt` (`npm test` falha se faltar).
- Tema: nenhuma cor escrita direto no componente (tokens `mesa-*`); um acento mostarda por tela.
- Código, docs e commits em redação normal e completa.

## Review Focus

- Mesa com todas as rodadas canceladas: não conta como "a receber" no relatório (rodada cancelada fica fora; a comanda vazia continua fechável em `/:slug/mesas`).
- Mesmo pedido de Retirada/Entrega `na_entrega` sem `comanda_id`: não entra no bloco de mesas.
- Comanda aberta com a opção desligada na barraca: a aba "A receber" não aparece, mas o bloco do Faturamento aparece se o período tiver rodada aberta.
- Sem rede: a aba mostra o cache do aparelho e o erro não bloqueia a Cozinha.
- Barraca com "Saiu para entrega" ligado: a ordem das abas fica A Fazer, Pronto, Saiu, A receber.

---

### Task 1: Regras puras (abas da Cozinha, resumo do Faturamento, texto do botão)

**Files:**
- Create: `src/lib/abasCozinha.ts`
- Modify: `src/lib/relatorio.ts` (nova função), `src/lib/comandaAberta.ts:40`
- Test: `tests/abasCozinha.test.ts` (novo), `tests/relatorioComanda.test.ts`, `tests/comandaAberta.test.ts:86-90`, `tests/comandaLancar.test.ts:23-24`

**Interfaces:**
- Produces:
  - `export type AbaCozinha = 'a_fazer' | 'pronto' | 'saiu' | 'a_receber'`
  - `export function abasDaCozinha(opcoes: { saiu: boolean; aReceber: boolean }): AbaCozinha[]` — ordem fixa `a_fazer, pronto, saiu?, a_receber?`.
  - `export function aReceberDasMesas(pedidos: PedidoComItens[]): { valorCentavos: number; mesas: number }` em `relatorio.ts` — soma `calcularTotalPedido` dos pedidos com `metodo_pagamento === 'na_entrega'`, `comanda_id` preenchido e status diferente de `cancelado`; `mesas` = quantidade de `comanda_id` distintos.
  - `textoBotaoEnviar` passa a devolver "Abrir conta da Mesa N" / "Adicionar à conta da Mesa N" (resto igual).

- [ ] **Step 1: Escrever os testes que falham**
  - `tests/abasCozinha.test.ts`: `abasDaCozinha({saiu:false,aReceber:false})` = `['a_fazer','pronto']`; `{saiu:true,aReceber:false}` = `[..., 'saiu']`; `{saiu:false,aReceber:true}` = `['a_fazer','pronto','a_receber']`; `{saiu:true,aReceber:true}` = `['a_fazer','pronto','saiu','a_receber']`.
  - `tests/relatorioComanda.test.ts`: `aReceberDasMesas` com 3 pedidos (duas rodadas da comanda "c1" `na_entrega` de R$ 10,00 e R$ 5,00; uma rodada cancelada de R$ 99,00 da "c2"; um `na_entrega` de Entrega sem `comanda_id` de R$ 20,00) devolve `{ valorCentavos: 1500, mesas: 1 }`; lista vazia devolve `{ valorCentavos: 0, mesas: 0 }`.
  - Atualizar os 7 `assert.equal` de `textoBotaoEnviar` em `tests/comandaAberta.test.ts` e `tests/comandaLancar.test.ts` para "conta".
- [ ] **Step 2: Rodar e ver falhar**
  Run: `npm test -- --test-name-pattern="abasDaCozinha|aReceberDasMesas|textoBotaoEnviar"` (ou `node --test tests/abasCozinha.test.ts tests/relatorioComanda.test.ts tests/comandaAberta.test.ts tests/comandaLancar.test.ts`)
  Expected: FAIL (módulo/função ausente e textos antigos).
- [ ] **Step 3: Implementar** as três mudanças acima nos arquivos listados (função pura, sem importar React; seguir o estilo de `src/lib/pagarDepois.ts`).
- [ ] **Step 4: Rodar e ver passar**
  Run: `node --test tests/abasCozinha.test.ts tests/relatorioComanda.test.ts tests/comandaAberta.test.ts tests/comandaLancar.test.ts`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git add src/lib tests && git commit -m "feat(mesa): regras puras da aba A receber e do resumo das mesas abertas"`

---

### Task 2: Aba "A receber" na Cozinha

**Files:**
- Create: `src/components/ListaAReceberMesas.tsx`
- Modify: `src/pages/Cozinha.tsx` (tipo `Coluna` na linha 37, `aba`/SegmentedControl ~860-880, grade desktop ~892-915)
- Test: `tests/carregamentoSobDemanda.test.ts` e `tests/icones.test.ts` (já existentes, devem seguir passando)

**Interfaces:**
- Consumes: `abasDaCozinha`, `AbaCozinha` (Task 1); `useComandasAbertas(barracaId, ativo)` de `src/hooks/useComandas.ts`; `ComandaAberta` e `comandaAbertaLigada` de `src/lib/comandaAberta.ts`; `FecharComandaSheet({ comanda, barraca, aoFechar, aoCancelar })`; `textoBotaoFecharComanda`.
- Produces: `export function ListaAReceberMesas(props: { comandas: ComandaAberta[]; barraca: Barraca; aoFechada: () => void }): JSX.Element` — um `Card` por mesa (mesa, "N rodadas · aberta há X", total com `formatarPrecoBR`, botão "Fechar conta" `min-h-11` que abre `FecharComandaSheet` guardando só o id em fechamento, como `Mesas.tsx`); lista vazia mostra "Nenhuma mesa para receber."

- [ ] **Step 1: Criar `ListaAReceberMesas`** copiando o padrão visual e o controle de `fechandoId` de `src/pages/Mesas.tsx` (sem navegação; `aoFechar(confirmado)` chama `aoFechada` quando confirmado). Reaproveitar `tempoAberta`: extrair para `src/lib/comandaAberta.ts` como `export function tempoAberta(abertaEm: string): string` e usar nos dois lugares (sem mudar o texto atual).
- [ ] **Step 2: Cozinha — estado das abas.** `Coluna` passa a ser `AbaCozinha`. Chamar `useComandasAbertas(barraca.id, comandaAbertaLigada(barraca))`. `const abas = abasDaCozinha({ saiu: colunaSaiu, aReceber: comandaAbertaLigada(barraca) })`. Trocar o `activeIndex`/`onChange` da linha ~871-872 por `abas.indexOf(aba)` (caindo em `1` se a aba atual sumiu) e `abas[indice]`.
- [ ] **Step 3: Cozinha — mobile e desktop.** Adicionar o item "A receber" (ícone `receipt_long`, contador = `comandas.length`) ao SegmentedControl só quando `abas` o inclui; quando `aba === 'a_receber'` renderizar `ListaAReceberMesas` no lugar de `renderLista`. No desktop, acrescentar a coluna "A receber (N)" e ajustar `md:grid-cols-*` para 3 ou 4 conforme `abas.length`. Se `receipt_long` não estiver em `src/assets/fonts/icones.txt`, acrescentar e rodar `node scripts/gerar-fonte-icones.mjs` (precisa de internet); senão usar um ícone já listado.
- [ ] **Step 4: Verificar**
  Run: `npm test && npm run build`
  Expected: todos os testes passam e `tsc -b && vite build` termina sem erro.
- [ ] **Step 5: Conferir no navegador** (`npm run dev`, barraca de teste com `comanda_aberta_habilitada` ligado): lançar pedido de Mesa 5, ver a mesa na aba "A receber", fechar a conta e ver a mesa sumir; com a opção desligada a aba não aparece. Registrar o que não deu para testar.
- [ ] **Step 6: Commit**
  `git add src && git commit -m "feat(cozinha): aba A receber com a conta de cada mesa aberta"`

---

### Task 3: Bloco "A receber (mesas abertas)" no Faturamento

**Files:**
- Modify: `src/components/PainelRelatorio.tsx` (bloco novo antes de "Por método de pagamento", ~linha 389; `labelMetodo` linha 72), `src/pages/Desktop.tsx:29` (mesmo rótulo)
- Test: cobertura vem de `aReceberDasMesas` (Task 1); `npm run build` para tipos.

**Interfaces:**
- Consumes: `aReceberDasMesas(pedidos)` (Task 1). Os pedidos do período já estão no hook do relatório; calcular com `useMemo` no painel a partir da mesma lista usada por `calcularDivisaoPorMetodo` (conferir em `src/hooks/useRelatorio.ts:146` o nome do campo e, se a lista não estiver exposta, acrescentar `aReceberMesas: { valorCentavos: number; mesas: number }` ao retorno do hook, calculado onde `totalBruto` é calculado).

- [ ] **Step 1:** Expor `aReceberMesas` no resultado do relatório (hook) calculado por `aReceberDasMesas(pedidos)`.
- [ ] **Step 2:** Em `PainelRelatorio`, quando `atual.aReceberMesas.mesas > 0`, renderizar `SecaoRelatorio titulo="A receber (mesas abertas)" icone="table_restaurant"` com o valor (`formatarPrecoBR`), "N mesa(s) ainda não paga(s)" e a frase "Fora do total faturado até a conta ser fechada." Mudar o rótulo `na_entrega` para "A definir (entrega ou comanda aberta)" → manter, pois ainda cobre Entrega.
- [ ] **Step 3: Verificar**
  Run: `npm test && npm run build`
  Expected: PASS e build sem erro.
- [ ] **Step 4: Commit**
  `git add src && git commit -m "feat(relatorio): destaca o valor das mesas abertas a receber"`

---

### Task 4: Documentação, versão Android 3.3 e roteiro

**Files:**
- Modify: `CLAUDE.md` (parágrafo "Comanda aberta na Mesa e taxa de serviço": aba A receber, bloco do Faturamento, texto "conta"; marcar NÃO validado em aparelho), `android/app/build.gradle:18-19` (`versionCode 27`, `versionName "3.3"`)
- Create: `docs/roteiro-mesa-a-receber.md` (roteiro curto de teste: lançar Mesa, ver na aba, adicionar rodada, fechar conta, conferir Faturamento; opção desligada)

- [ ] **Step 1:** Atualizar `CLAUDE.md` e criar o roteiro.
- [ ] **Step 2:** Subir `versionCode`/`versionName` em `android/app/build.gradle`.
- [ ] **Step 3: Verificar**
  Run: `npm test && npm run build`
  Expected: PASS.
- [ ] **Step 4: Commit** (`chore(android): versionCode 27 / versionName 3.3`) e abrir PR.
- [ ] **Step 5 (com o João, fora do código):** gerar o `.aab` conforme CLAUDE.md ("Build Android": `.env` de produção em `.env.local`, `npm run android:sync`, conferir a URL de produção em `dist/assets/index-*.js`, `gradlew bundleRelease` com o keystore da Play) e enviar à Play Console. Não é feito pelo agente.

## Self-review

- Cobertura da spec: aba Cozinha (Task 2), bloco do Faturamento (Task 3), textos "conta" (Task 1), sem migration, entrega Android (Task 4).
- Tipos consistentes: `AbaCozinha`, `abasDaCozinha`, `aReceberDasMesas`, `ListaAReceberMesas` e `tempoAberta` definidos antes de usados.
- Fora de escopo mantido: sem pagamento dividido, sem cobrança por pedido, sem Balcão.
