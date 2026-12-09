// Observação por prato: várias unidades do MESMO item, cada uma com a sua observação. No carrinho continua sendo uma
// string por linha; com observações diferentes, ela guarda uma por unidade, separadas por quebra de linha (posição =
// prato 1, 2, 3...). Sem quebra de linha vale para todas as unidades, como sempre. No envio vira uma linha de
// `itens_do_pedido` para cada observação diferente. PURO, testado em tests/observacaoPorPrato.test.ts.

const umaLinha = (texto: string) => texto.replace(/\s*\n\s*/g, ' ').trim()

export function ehPorPrato(observacao: string): boolean {
  return observacao.includes('\n')
}

/** Texto de cada prato, no tamanho da quantidade (para preencher o formulário). */
export function observacoesDosPratos(observacao: string, quantidade: number): string[] {
  const partes = observacao.split('\n')
  return Array.from({ length: quantidade }, (_, i) => (ehPorPrato(observacao) ? (partes[i] ?? '') : observacao))
}

/** Valor a guardar no carrinho. Um texto só (mesmo para todos) ou um por prato; tudo vazio = ''. */
export function juntarObservacoes(textos: string[]): string {
  const limpos = textos.map(umaLinha)
  return limpos.every((t) => t === '') ? '' : limpos.join('\n')
}

/** Linhas do pedido: pratos com a mesma observação ficam juntos, os diferentes se separam. */
export function dividirPorObservacao(quantidade: number, observacao: string): { quantidade: number; observacao: string | null }[] {
  const grupos = new Map<string, number>()
  for (const texto of observacoesDosPratos(observacao, quantidade)) {
    const chave = umaLinha(texto)
    grupos.set(chave, (grupos.get(chave) ?? 0) + 1)
  }
  return [...grupos].map(([texto, qtd]) => ({ quantidade: qtd, observacao: texto || null }))
}

/** Texto para as telas antes do envio: "Prato 1: sem cebola · Prato 3: bem passado". */
export function resumoObservacao(observacao: string, quantidade: number): string {
  if (!ehPorPrato(observacao)) return observacao
  return observacoesDosPratos(observacao, quantidade)
    .map((texto, i) => (texto ? `Prato ${i + 1}: ${texto}` : ''))
    .filter(Boolean)
    .join(' · ')
}
