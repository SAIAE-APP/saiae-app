// Desconto de cupom na NFC-e: a nota deve refletir o que o cliente pagou. A FocusNFe recebe o desconto
// POR ITEM (`valor_desconto`, opcional, junto de `valor_bruto`), então o desconto do pedido é rateado
// entre os itens. Funções puras (Deno e Node); tudo em centavos inteiros.

/**
 * Rateia `descontoCentavos` entre as linhas proporcionalmente ao valor bruto de cada uma (floor), manda
 * o resto de centavos para a ÚLTIMA linha e nunca deixa uma linha ter desconto maior que o próprio valor
 * (o excedente, se houver, volta para as outras linhas com folga). A soma devolvida é sempre igual ao
 * desconto pedido, limitado ao total bruto.
 */
export function ratearDesconto(brutosCentavos: number[], descontoCentavos: number): number[] {
  const n = brutosCentavos.length
  const total = brutosCentavos.reduce((s, v) => s + v, 0)
  const alvo = Math.max(0, Math.min(Math.floor(descontoCentavos), total))
  if (n === 0 || total <= 0 || alvo === 0) return brutosCentavos.map(() => 0)

  const parte = brutosCentavos.map((v) => Math.floor((v * alvo) / total))
  let resto = alvo - parte.reduce((s, v) => s + v, 0)
  // Resto na última linha; o que não couber nela (limite = valor da linha) segue para as anteriores.
  for (let i = n - 1; i >= 0 && resto > 0; i--) {
    const folga = brutosCentavos[i] - parte[i]
    const dar = Math.min(folga, resto)
    parte[i] += dar
    resto -= dar
  }
  return parte
}

/** Valor da nota em centavos: itens ativos − desconto do cupom (a taxa de entrega fica fora). Zero = pedido
 * grátis (cupom de 100%): não há o que faturar, então NÃO se emite nota nem se chama a FocusNFe. */
export function totalDaNotaCentavos(brutosCentavos: number[], descontoCentavos: number): number {
  const bruto = brutosCentavos.reduce((s, v) => s + v, 0)
  return Math.max(0, bruto - Math.max(0, Math.min(Math.floor(descontoCentavos), bruto)))
}

/**
 * Desconto total da nota: cupom OU saldo de cashback (SUPOSIÇÃO-CASHBACK-4, um benefício por pedido). O saldo
 * usado é tratado como o cupom: rateado entre os itens. Lança RangeError se os dois forem maiores que zero.
 */
export function descontoTotalNfceCentavos(cupomCentavos: number, cashbackCentavos: number, manualCentavos = 0): number {
  const cupom = Math.max(0, Math.floor(cupomCentavos))
  const cashback = Math.max(0, Math.floor(cashbackCentavos))
  if (cupom > 0 && cashback > 0) throw new RangeError('cupom e saldo não somam: um benefício por pedido')
  // Desconto manual do balcão (operador): o servidor já o zera quando há cupom ou cashback, então só soma aqui.
  return cupom + cashback + Math.max(0, Math.floor(manualCentavos))
}

export const MENSAGEM_PEDIDO_GRATIS =
  'Este pedido foi grátis (cupom de 100%): o total é R$ 0,00, então não há nota fiscal para emitir.'
