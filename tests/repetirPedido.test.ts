import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { remontarCarrinho, ultimoPorCliente, type PedidoAntigo } from '../src/lib/repetirPedido.ts'
import type { Item, ItemDoPedido } from '../src/types/database.ts'

const item = (id: string, extra: Partial<Item> = {}) => ({ id, nome: id, preco_centavos: 1000, ...extra }) as Item
const linha = (item_id: string, quantidade: number, extra: Partial<ItemDoPedido> = {}) =>
  ({ item_id, nome_item: item_id, quantidade, observacao: null, removido: false, opcoes: [], ...extra }) as ItemDoPedido
const semGrupos = () => []

describe('repetir pedido', () => {
  test('junta as linhas do mesmo prato e mantém a observação de cada um', () => {
    const r = remontarCarrinho([linha('pf', 2), linha('pf', 1, { observacao: 'sem cebola' })], [item('pf')], semGrupos)
    assert.deepEqual(r.carrinho, { pf: 3 })
    assert.equal(r.observacaoPorItem.pf, '\n\nsem cebola')
  })

  test('item que saiu, esgotou ou é valor livre fica de fora e é avisado; removido é ignorado', () => {
    const r = remontarCarrinho(
      [linha('saiu', 1), linha('acabou', 1), linha('livre', 1), linha('ok', 1, { removido: true })],
      [item('acabou', { esgotado: true }), item('livre', { preco_aberto: true }), item('ok')],
      semGrupos,
    )
    assert.deepEqual(r.carrinho, {})
    assert.deepEqual(r.ignorados, ['saiu', 'acabou', 'livre'])
  })

  test('opção que não existe mais não entra com preço errado', () => {
    const r = remontarCarrinho([linha('pf', 1, { opcoes: [{ opcao_id: 'x', nome: 'Grande' }] as ItemDoPedido['opcoes'] })], [item('pf')], semGrupos)
    assert.deepEqual(r.ignorados, ['pf'])
  })

  test('um pedido por cliente, o primeiro da lista (mais novo)', () => {
    const p = (id: string, cliente_telefone: string) =>
      ({ id, cliente_telefone, itens_do_pedido: [linha('pf', 1)] }) as unknown as PedidoAntigo
    assert.deepEqual(ultimoPorCliente([p('novo', '11999'), p('velho', '11999'), p('outro', '11888')]).map((x) => x.id), ['novo', 'outro'])
  })
})
