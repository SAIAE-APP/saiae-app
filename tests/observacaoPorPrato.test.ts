import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { dividirPorObservacao, juntarObservacoes, resumoObservacao } from '../src/lib/observacaoPorPrato.ts'

describe('observação por prato', () => {
  test('um texto só vale para todas as unidades (como antes)', () => {
    assert.deepEqual(dividirPorObservacao(3, 'sem cebola'), [{ quantidade: 3, observacao: 'sem cebola' }])
    assert.deepEqual(dividirPorObservacao(2, ''), [{ quantidade: 2, observacao: null }])
  })

  test('observações diferentes viram linhas separadas; iguais ficam juntas', () => {
    const obs = juntarObservacoes(['sem cebola', '', 'sem cebola'])
    assert.deepEqual(dividirPorObservacao(3, obs), [
      { quantidade: 2, observacao: 'sem cebola' },
      { quantidade: 1, observacao: null },
    ])
  })

  test('quantidade mudou depois: sobra é descartada, unidade nova fica sem observação', () => {
    const obs = juntarObservacoes(['a', 'b', 'c'])
    assert.deepEqual(dividirPorObservacao(2, obs).map((l) => l.observacao), ['a', 'b'])
    assert.deepEqual(dividirPorObservacao(4, obs).map((l) => l.observacao), ['a', 'b', 'c', null])
  })

  test('tudo vazio apaga; resumo numera só os pratos com observação', () => {
    assert.equal(juntarObservacoes(['', '  ']), '')
    assert.equal(resumoObservacao(juntarObservacoes(['', 'bem passado']), 2), 'Prato 2: bem passado')
  })
})
