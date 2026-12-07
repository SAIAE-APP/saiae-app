# Escrita pelo MCP (parte 3) — design

Data: 2026-12-07. Escopo aprovado pelo dono do produto. Complementa `2026-11-27-mcp-gestao-ia-design.md`.

## Objetivo
O app editável por agente/LLM, para o dono não precisar mexer em tela.

## Abordagem
Reaproveita o fluxo proposta → aprovação no app (ou modo direto) → aplicar, com a mesma auditoria e os mesmos limites. Um caminho de escrita paralelo duplicaria essas travas e foi descartado.

## Entregas (um PR cada)
1. **Pedidos e clientes** (implementada): `marcar_cliente_chegou`, `aplicar_desconto_pedido`, `definir_pagamento_pedido`, `salvar_cliente`.
2. **Cardápio** (implementada): `editar_item` (nome, descrição, categoria, ativo, popular), `criar_item`, `salvar_categoria`.
3. **Configurações** (implementada): taxa de entrega padrão e por bairro, horário, modos de atendimento, ligar/pausar cupom (muda a regra atual de o cupom da IA só ser ligado no app).

Fora de escopo: apagar dados, estorno, fiscal, senha/PIN, chaves de acesso, acesso do suporte, cancelar pedido.

## Entrega 1
- Migration `20261207100000_mcp_escrita_pedidos.sql`: `_mcp_acao` valida, gera o resumo em português e grava; `mcp_acao_criar` e `mcp_acao_aplicar` (só `service_role`).
- Na aplicação o resumo é recalculado e precisa ser igual ao aprovado; senão `item_mudou`.
- Pedido identificado por senha + dia (padrão: hoje, no fuso da barraca).
- Desconto recusa pedido cancelado, de comanda, pago online ou grátis, com NFC-e, com cupom ou cashback, ou maior que os itens. Vale para pedido já entregue (muda o relatório).
- Pagamento só em pedido `na_entrega` fora de comanda.
- Cliente: campo omitido não apaga; sem consentimento LGPD nem de marketing; origem `ia`. A auditoria não guarda os dados; a proposta é limpa ao aplicar. Proposta recusada ou vencida mantém os dados até a purga (`mcp_auditoria_purgar`, ainda sem agendamento).
- A tela de aprovação mostra o resumo. App Android antigo mostra o resumo seguido de "R$ 0,00 → R$ 0,00" até receber o `.aab` novo.

## Entrega 2
- Migration `20261207110000_mcp_escrita_cardapio.sql`: `_mcp_acao_cardapio`, escolhida por `_mcp_acao_despachar`.
- Nunca apaga. Categoria precisa existir (criar com `salvar_categoria` antes). Nomes comparados sem acento nem maiúscula.
- Item sem preço (exemplo de kit) não pode ser ativado, mesmo que o preço venha de uma opção de variação.
- Preço aberto, ordenação, foto, dados fiscais e grupos de opções não são editados aqui.

## Entrega 3
- Migration `20261207120000_mcp_escrita_configuracoes.sql`: `_mcp_acao_config` e a leitura `mcp_configuracoes`.
- Ferramentas: `ver_configuracoes`, `configurar_taxa_entrega`, `salvar_taxa_bairro`, `definir_horario`, `definir_modos_atendimento`, `ligar_cupom`.
- Decisão nova: a IA pode ligar cupom. Em chave de modo direto ela cria e liga sem passar pelo app.
- Não liga o interruptor de cupons da barraca nem muda pagamento online, comanda aberta, taxa de serviço ou identidade da loja. Bairro não é removido, só desativado.

## Ordem de deploy
Migration → function `mcp-saiae` (`--no-verify-jwt`) → app.
