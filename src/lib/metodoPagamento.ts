export type MetodoPagamento = 'dinheiro' | 'debito' | 'credito' | 'pix' | 'vale_alimentacao' | 'vale_refeicao'

/** Métodos que toda barraca tem por padrão. Os vales são opt-in: só valem quando estão em `metodos_pagamento_ativos`. */
export const METODOS_PADRAO: MetodoPagamento[] = ['dinheiro', 'debito', 'credito', 'pix']

export const METODOS_VALE: MetodoPagamento[] = ['vale_alimentacao', 'vale_refeicao']

// Nomes do Material Symbols Rounded — mesmos da IDV Sai aê (payments/
// credit_card/qr_code_2, ver DESIGN.md "Ícones-chave").
export const METODOS_DISPONIVEIS: { chave: MetodoPagamento; label: string; icone: string }[] = [
  { chave: 'dinheiro', label: 'Dinheiro', icone: 'payments' },
  { chave: 'debito', label: 'Débito', icone: 'credit_card' },
  { chave: 'credito', label: 'Crédito', icone: 'credit_card' },
  { chave: 'pix', label: 'Pix', icone: 'qr_code_2' },
  { chave: 'vale_alimentacao', label: 'Vale alimentação', icone: 'shopping_bag' },
  { chave: 'vale_refeicao', label: 'Vale refeição', icone: 'restaurant' },
]

/** Métodos que a barraca oferece ao operador: os 4 de sempre + os vales que ela ligou (opt-in). `ativos` nulo = só os 4. */
export function metodosOferecidos(ativos: readonly string[] | null | undefined) {
  return METODOS_DISPONIVEIS.filter((m) => METODOS_PADRAO.includes(m.chave) || (ativos ?? []).includes(m.chave))
}

/** Pedido do cardápio digital "Pagar na entrega": o método real só é definido na entrega. */
export const METODO_NA_ENTREGA = 'na_entrega'

/** Pedido que o cupom cobriu por inteiro (sem taxa a pagar): ninguém pagou nada, não é Pix nem dinheiro. */
export const METODO_GRATIS = 'gratis'

/** Opção "Pagar na entrega" do operador: só no modo Entrega. Fica fora de
 * `METODOS_DISPONIVEIS` de propósito (não é método real nem configurável por
 * barraca, e Ajustes/Histórico/relatórios percorrem essa lista). */
export const OPCAO_PAGAR_NA_ENTREGA = {
  chave: METODO_NA_ENTREGA,
  label: 'Pagar na entrega',
  icone: 'two_wheeler',
} as const

export function humanizarMetodo(chave: string | null): string {
  if (!chave) return 'Método não informado'
  if (chave === METODO_NA_ENTREGA) return 'A definir na entrega'
  if (chave === METODO_GRATIS) return 'Grátis (cupom)'
  return METODOS_DISPONIVEIS.find((m) => m.chave === chave)?.label ?? 'Método não informado'
}

/** Método de UM pedido. Rodada de comanda aberta da Mesa também fica 'na_entrega' até a comanda fechar, mas não é
 * "a definir na entrega": mostra "Comanda aberta". */
export function humanizarMetodoDoPedido(chave: string | null, daComanda: boolean): string {
  return daComanda && chave === METODO_NA_ENTREGA ? 'Comanda aberta' : humanizarMetodo(chave)
}

// Cores por método vêm de tokens dedicados (mesa-payment-*, ver
// tokens.css) — categóricas, não confundir com as semânticas
// (sucesso/erro/aviso) nem com o semáforo operacional do kanban.
export function corMetodo(chave: string | null): string {
  switch (chave) {
    case 'dinheiro':
      return 'bg-[var(--color-mesa-payment-cash-bg)] text-[var(--color-mesa-payment-cash-fg)]'
    case 'debito':
      return 'bg-[var(--color-mesa-payment-debit-bg)] text-[var(--color-mesa-payment-debit-fg)]'
    case 'credito':
      return 'bg-[var(--color-mesa-payment-credit-bg)] text-[var(--color-mesa-payment-credit-fg)]'
    case 'pix':
      return 'bg-[var(--color-mesa-payment-pix-bg)] text-[var(--color-mesa-payment-pix-fg)]'
    case 'vale_alimentacao':
      return 'bg-[var(--color-mesa-payment-vale-bg)] text-[var(--color-mesa-payment-vale-fg)]'
    case 'vale_refeicao':
      return 'bg-[var(--color-mesa-payment-vale-bg)] text-[var(--color-mesa-payment-vale-fg)]'
    default:
      return 'bg-[var(--color-mesa-payment-unknown-bg)] text-[var(--color-mesa-payment-unknown-fg)]'
  }
}
