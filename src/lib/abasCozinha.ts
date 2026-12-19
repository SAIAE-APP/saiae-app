// Abas da Cozinha. Ordem fixa: A fazer, Pronto, Saiu para entrega (se ligada), A receber (se há conta a receber).
// PURO, testado em tests/abasCozinha.test.ts.
export type AbaCozinha = 'a_fazer' | 'pronto' | 'saiu' | 'a_receber'

export function abasDaCozinha(opcoes: { saiu: boolean; aReceber: boolean }): AbaCozinha[] {
  const abas: AbaCozinha[] = ['a_fazer', 'pronto']
  if (opcoes.saiu) abas.push('saiu')
  if (opcoes.aReceber) abas.push('a_receber')
  return abas
}
