# Roteiro de teste: Mesa a receber

Pré-requisito: sem migration. Ajustes > Cardápio & Operação > "Comanda aberta" ligada e o modo Mesa ativo. Teste primeiro numa conta de teste.

1. **Lançar na Mesa**: em Lançar Pedido, escolha Mesa, informe a mesa (ex.: 5), adicione itens e confirme. O botão deve dizer "Abrir conta da Mesa 5" e o aviso explica que a cobrança é no fechamento.
2. **Aba A receber**: abra a Cozinha. Deve existir a aba "A receber" (no desktop, uma coluna) com a Mesa 5: rodadas, tempo aberta e total parcial.
3. **Adicionar rodada**: lance outro pedido para a mesa 5. O botão deve dizer "Adicionar à conta da Mesa 5". A aba mostra 2 rodadas e o total somado.
4. **Fechar conta**: na aba, toque "Fechar conta", escolha a forma de pagamento (e a taxa de serviço, se ligada) e confirme. A mesa some da aba.
5. **Faturamento**: no desktop, abra Faturamento. Com uma mesa ainda aberta, deve aparecer o bloco "A receber (mesas abertas)" com o valor e o número de mesas, e o texto "Já incluído no faturamento, mas ainda não recebido até a conta ser fechada." O total faturado não muda por causa do bloco. Depois de fechar a conta, o bloco some.
6. **Opção desligada**: desligue a comanda aberta. A Cozinha volta a ter só as abas de sempre, sem "A receber" de mesas, e o botão da Mesa volta ao texto antigo.
7. **Offline**: sem internet, a aba continua mostrando as comandas já carregadas; fechar a conta vai para a fila.
