// Abas da Cozinha: ordem fixa a_fazer, pronto, saiu?, a_receber?. Rodar: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { abasDaCozinha } from '../src/lib/abasCozinha.ts'

test('abasDaCozinha: ordem fixa e abas opcionais', () => {
  assert.deepEqual(abasDaCozinha({ saiu: false, aReceber: false }), ['a_fazer', 'pronto'])
  assert.deepEqual(abasDaCozinha({ saiu: true, aReceber: false }), ['a_fazer', 'pronto', 'saiu'])
  assert.deepEqual(abasDaCozinha({ saiu: false, aReceber: true }), ['a_fazer', 'pronto', 'a_receber'])
  assert.deepEqual(abasDaCozinha({ saiu: true, aReceber: true }), ['a_fazer', 'pronto', 'saiu', 'a_receber'])
})
