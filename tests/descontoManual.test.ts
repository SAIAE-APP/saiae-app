import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { calcularDescontoManual, calcularDescontosManuais, textoDescontoManual } from '../src/lib/descontoManual.ts'
import { totalAPagarCentavos } from '../src/lib/definirMetodoFila.ts'
import { descontoTotalNfceCentavos } from '../supabase/functions/_shared/descontoNfce.ts'

const fmt = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`

describe('desconto manual', () => {
  test('em reais e em percentual, sempre limitado aos itens', () => {
    assert.equal(calcularDescontoManual('reais', '5,00', 5000), 500)
    assert.equal(calcularDescontoManual('reais', '999', 5000), 5000)
    assert.equal(calcularDescontoManual('percentual', '10', 5990), 599)
    assert.equal(calcularDescontoManual('percentual', '150', 5000), 5000)
    assert.equal(calcularDescontoManual('percentual', '33,3', 1000), 333)
  })

  test('vazio, inválido, negativo ou sem itens = 0', () => {
    for (const t of ['', '  ', 'abc', '-5', '0']) {
      assert.equal(calcularDescontoManual('reais', t, 5000), 0, t)
      assert.equal(calcularDescontoManual('percentual', t, 5000), 0, t)
    }
    assert.equal(calcularDescontoManual('reais', '5', 0), 0)
  })

  test('linha de texto, soma do relatório (cancelado fora), total a pagar e nota fiscal', () => {
    assert.equal(textoDescontoManual({ desconto_manual_centavos: 500, desconto_manual_motivo: ' Amigo ' }, fmt), 'Desconto: −R$ 5,00 (Amigo)')
    assert.equal(textoDescontoManual({ desconto_manual_centavos: 0 }, fmt), '')
    assert.deepEqual(
      calcularDescontosManuais([
        { status: 'pronto', desconto_manual_centavos: 300 },
        { status: 'cancelado', desconto_manual_centavos: 900 },
        { status: 'entregue', desconto_manual_centavos: 200 },
        { status: 'entregue' },
      ]),
      { quantidade: 2, valor: 500 },
    )
    const ped = { itens_do_pedido: [{ preco_centavos_unitario: 1000, quantidade: 3 }], taxa_entrega_centavos: 500, desconto_manual_centavos: 400 }
    assert.equal(totalAPagarCentavos(ped), 3000 + 500 - 400)
    assert.equal(descontoTotalNfceCentavos(0, 0, 400), 400)
    assert.equal(descontoTotalNfceCentavos(300, 0), 300)
  })
})
