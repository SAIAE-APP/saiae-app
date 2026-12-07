// Desconto manual do operador (Confirmar Pedido): vale só sobre os ITENS, nunca sobre a taxa de entrega, e fica À PARTE
// dos itens (como o cupom). Puro, testado em tests/descontoManual.test.ts.
import { reaisParaCentavos } from './preco.ts'

export type ModoDesconto = 'reais' | 'percentual'

/** Quanto descontar (centavos) de um pedido de `itensCentavos`. Entrada vazia ou inválida = 0; nunca passa do valor dos itens. */
export function calcularDescontoManual(modo: ModoDesconto, texto: string, itensCentavos: number): number {
  const itens = Math.max(0, Math.floor(itensCentavos))
  if (itens === 0 || texto.trim() === '') return 0
  if (modo === 'percentual') {
    const pct = Number(texto.replace(',', '.'))
    if (!Number.isFinite(pct) || pct <= 0) return 0
    return Math.floor((itens * Math.min(pct, 100)) / 100)
  }
  return Math.min(Math.max(0, reaisParaCentavos(texto)), itens)
}

/** Linha do pedido: "Desconto: −R$ 5,00 (Cliente antigo)". Vazio sem desconto. */
export function textoDescontoManual(
  pedido: { desconto_manual_centavos?: number | null; desconto_manual_motivo?: string | null },
  formatar: (centavos: number) => string,
): string {
  const d = Number(pedido.desconto_manual_centavos ?? 0)
  if (d <= 0) return ''
  const motivo = (pedido.desconto_manual_motivo ?? '').trim()
  return `Desconto: −${formatar(d)}${motivo ? ` (${motivo})` : ''}`
}

export type DescontosManuais = { quantidade: number; valor: number }

/** Descontos manuais dos pedidos NÃO cancelados. À parte do faturamento, que continua sendo a soma dos itens. */
export function calcularDescontosManuais(pedidos: { status: string; desconto_manual_centavos?: number | null }[]): DescontosManuais {
  let quantidade = 0
  let valor = 0
  for (const p of pedidos) {
    if (p.status === 'cancelado') continue
    const d = Number(p.desconto_manual_centavos ?? 0)
    if (d > 0) {
      quantidade += 1
      valor += d
    }
  }
  return { quantidade, valor }
}
