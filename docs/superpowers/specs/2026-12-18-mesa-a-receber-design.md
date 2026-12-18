# Mesa "a receber": conta por mesa visível na Cozinha e no Faturamento

Data: 2026-12-18. Estado: aguardando aprovação do João. Pedido de cliente (áudio, 2026-12-18).

## Intenção
O cliente quer lançar pedido de Mesa e cobrar depois (a pessoa senta, consome e ainda não pagou). Hoje a comanda aberta já
faz isso, mas ele relata que o valor "some lá embaixo" no Faturamento e que falta uma visão em abas, como a do iFood
(preparando, pronto, saiu, a receber).

## Decisões (João, 2026-12-18)
- Opção A: reaproveitar o mecanismo existente, sem montar um segundo fluxo de pagamento.
- Cobrança POR MESA: as rodadas ficam juntas na comanda e a conta é fechada no fim (`fechar_comanda`, já existe).

## Abordagem
Sem migration nova. Tudo atrás de `comanda_aberta_habilitada` (desligado = app igual ao de antes).
1. **Aba "A receber" na Cozinha** (mobile: mais um item do SegmentedControl; desktop: mais uma coluna). Lista as comandas
   abertas, uma por mesa: número da mesa, rodadas, tempo aberto, total parcial e botão "Fechar conta" (abre o
   `FecharComandaSheet` atual). Usa `useComandasAbertas`, então vale offline e por Realtime como `/:slug/mesas`.
2. **Faturamento/Relatório**: a linha hoje chamada "A definir (entrega ou comanda aberta)" ganha, para as mesas abertas,
   um bloco "A receber (mesas abertas)" logo abaixo do total, com valor e número de mesas. O bloco mostra o valor JÁ
   INCLUÍDO no faturamento, destacado à parte (as rodadas `na_entrega` das comandas abertas já entram no total e na linha
   "A definir"); ele não altera o total faturado, só tira da sombra o valor ainda não recebido.
3. **Textos**: botão de envio na Mesa passa a dizer que a conta fica aberta ("Abrir conta da Mesa N") e o aviso explica que
   a cobrança é no fechamento.

## Fora de escopo
Pagamento dividido (Fase 2 da spec de 2026-10-08), cobrança por pedido, Balcão, mudanças de banco, NFC-e (segue por
rodada, como hoje).

## Riscos / não validado
Não validado em aparelho nem com duas sessões simultâneas. Aba nova na Cozinha mexe em tela de balcão (offline): testar
mobile e desktop. A leitura do pedido do cliente como "abas estilo iFood" é interpretação: confirmar com ele depois do
primeiro teste.

## Entrega
Front apenas. Depois: versão Android 3.3 (versionCode 27) para a Play; o web (inclui o teste de impressão #237) já
está testável sem build.
