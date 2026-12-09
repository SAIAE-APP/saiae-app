// "Repetir o último pedido" do cliente (Lançar Pedido). Remonta o carrinho a partir de um pedido antigo usando o
// cardápio de HOJE: preço atual, e item que saiu, esgotou, virou valor livre ou mudou de opções fica de fora (o operador
// é avisado). PURO, testado em tests/repetirPedido.test.ts.
import type { Carrinho, ObservacaoPorItem, OpcoesPorLinha } from './carrinho'
import { chaveDaLinha, precoUnitario, resumoEscolhas, snapshotOpcoes, validarEscolhas, type GrupoItem } from './opcoes.ts'
import { juntarObservacoes } from './observacaoPorPrato.ts'
import type { Item, ItemDoPedido, Pedido } from '../types/database'

export type PedidoAntigo = Pedido & { itens_do_pedido: ItemDoPedido[] }

export function remontarCarrinho(
  linhas: ItemDoPedido[],
  itens: Item[],
  gruposDoItem: (itemId: string) => GrupoItem[],
) {
  const carrinho: Carrinho = {}
  const opcoesPorLinha: OpcoesPorLinha = {}
  const observacaoPorItem: ObservacaoPorItem = {}
  const ignorados = new Set<string>()
  /** Item sem opções: uma observação por unidade, porque o pedido antigo pode ter várias linhas do mesmo item. */
  const pratos = new Map<string, string[]>()

  for (const linha of linhas) {
    if (linha.removido) continue
    const item = itens.find((i) => i.id === linha.item_id)
    const grupos = item ? gruposDoItem(item.id) : []
    const ids = ((linha.opcoes ?? []) as { opcao_id?: string }[]).map((o) => o.opcao_id ?? '')
    if (!item || item.esgotado || item.preco_aberto || !validarEscolhas(grupos, ids).ok) {
      ignorados.add(linha.nome_item)
      continue
    }
    const obs = linha.observacao?.trim() ?? ''
    if (grupos.length === 0) {
      pratos.set(item.id, [...(pratos.get(item.id) ?? []), ...Array<string>(linha.quantidade).fill(obs)])
      continue
    }
    const chave = chaveDaLinha(item.id, ids, obs)
    opcoesPorLinha[chave] = {
      itemId: item.id,
      opcaoIds: ids,
      precoUnitarioCentavos: precoUnitario(item.preco_centavos, grupos, ids),
      resumo: resumoEscolhas(grupos, ids),
      snapshot: snapshotOpcoes(grupos, ids),
    }
    carrinho[chave] = (carrinho[chave] ?? 0) + linha.quantidade
    if (obs) observacaoPorItem[chave] = obs
  }

  for (const [itemId, observacoes] of pratos) {
    carrinho[itemId] = observacoes.length
    const obs = new Set(observacoes).size === 1 ? observacoes[0] : juntarObservacoes(observacoes)
    if (obs) observacaoPorItem[itemId] = obs
  }

  return { carrinho, opcoesPorLinha, observacaoPorItem, ignorados: [...ignorados] }
}

/** Identifica o cliente do pedido: telefone quando existe, senão o nome. */
export function clienteDoPedido(pedido: Pedido) {
  return {
    nome: (pedido.entrega_nome || pedido.cliente_nome || '').trim(),
    telefone: pedido.entrega_telefone || pedido.cliente_telefone || '',
  }
}

/** Só o pedido mais recente de cada cliente (a lista já chega do mais novo para o mais antigo). */
export function ultimoPorCliente(pedidos: PedidoAntigo[]): PedidoAntigo[] {
  const vistos = new Set<string>()
  return pedidos.filter((p) => {
    const { nome, telefone } = clienteDoPedido(p)
    const chave = telefone || nome.toLowerCase()
    if (!chave || vistos.has(chave) || p.itens_do_pedido.every((i) => i.removido)) return false
    vistos.add(chave)
    return true
  })
}
