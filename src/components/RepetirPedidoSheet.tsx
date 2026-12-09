import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { nomeCasa, planoDeBusca } from '../lib/clientesBusca'
import { formatarTelefoneBR } from '../lib/entrega'
import { clienteDoPedido, ultimoPorCliente, type PedidoAntigo } from '../lib/repetirPedido'
import { BottomSheet } from './ui/BottomSheet'
import { Input } from './ui/Input'

const LIMITE = 20

/** Pedidos antigos do cliente, pelo nome ou telefone, tanto da Entrega (`entrega_*`) quanto do balcão (`cliente_*`). */
async function buscarPedidosDoCliente(barracaId: string, termo: string): Promise<PedidoAntigo[]> {
  const plano = planoDeBusca(termo)
  if (plano.tipo === 'vazio') return []
  const colunas = plano.tipo === 'telefone' ? ['entrega_telefone', 'cliente_telefone'] : ['entrega_nome', 'cliente_nome']

  const respostas = await Promise.all(
    colunas.map((coluna) => {
      const base = supabase
        .from('pedidos')
        .select('*, itens_do_pedido(*)')
        .eq('barraca_id', barracaId)
        .neq('status', 'cancelado')
      // No telefone só entram dígitos no filtro, nada a escapar.
      const filtrada =
        plano.tipo === 'telefone'
          ? base.or(plano.padroes.map((p) => `${coluna}.like.${p}`).join(','))
          : base.ilike(coluna, plano.padrao)
      return filtrada.order('criado_em', { ascending: false }).limit(LIMITE)
    }),
  )

  const porId = new Map<string, PedidoAntigo>()
  for (const { data, error } of respostas) {
    if (error) throw error
    for (const p of (data ?? []) as PedidoAntigo[]) porId.set(p.id, p)
  }
  const pedidos = [...porId.values()]
    .filter((p) => plano.tipo !== 'nome' || nomeCasa(clienteDoPedido(p).nome, plano.palavras))
    .sort((a, b) => b.criado_em.localeCompare(a.criado_em))
  return ultimoPorCliente(pedidos).slice(0, 5)
}

export function RepetirPedidoSheet({
  barracaId,
  carrinhoVazio,
  onRepetir,
  onClose,
}: {
  barracaId: string
  carrinhoVazio: boolean
  onRepetir: (pedido: PedidoAntigo) => void
  onClose: () => void
}) {
  const [termo, setTermo] = useState('')
  const [resultado, setResultado] = useState<{ termo: string; pedidos: PedidoAntigo[]; erro: boolean }>({
    termo: '',
    pedidos: [],
    erro: false,
  })

  useEffect(() => {
    if (planoDeBusca(termo).tipo === 'vazio') return
    let cancelado = false
    const timer = window.setTimeout(() => {
      buscarPedidosDoCliente(barracaId, termo)
        .then((pedidos) => {
          if (!cancelado) setResultado({ termo, pedidos, erro: false })
        })
        .catch(() => {
          if (!cancelado) setResultado({ termo, pedidos: [], erro: true })
        })
    }, 300)
    return () => {
      cancelado = true
      window.clearTimeout(timer)
    }
  }, [barracaId, termo])

  const atual = planoDeBusca(termo).tipo !== 'vazio' && resultado.termo === termo ? resultado : null

  return (
    <BottomSheet open onClose={onClose} aria-label="Repetir pedido de cliente">
      <h2 className="text-lg font-semibold text-mesa-text-primary">Repetir pedido de cliente</h2>
      <p className="mt-1 text-sm text-mesa-text-secondary">
        Busque por nome ou telefone. {carrinhoVazio ? '' : 'O pedido escolhido substitui os itens já selecionados.'}
      </p>
      <Input
        type="search"
        autoFocus
        className="mt-4"
        value={termo}
        onChange={(e) => setTermo(e.target.value)}
        onClear={() => setTermo('')}
        placeholder="Nome ou telefone"
        aria-label="Nome ou telefone do cliente"
      />
      <div className="mt-3 flex max-h-[50dvh] flex-col gap-2 overflow-y-auto">
        {atual?.erro && <p role="alert" className="text-sm text-mesa-error-500">Não deu para buscar. Confira a internet.</p>}
        {atual && !atual.erro && atual.pedidos.length === 0 && (
          <p className="text-sm text-mesa-text-secondary">Nenhum pedido anterior desse cliente.</p>
        )}
        {atual?.pedidos.map((p) => {
          const { nome, telefone } = clienteDoPedido(p)
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onRepetir(p)}
              className="min-h-14 rounded-mesa-lg border border-mesa-border-subtle bg-mesa-surface p-3 text-left outline-none"
            >
              <span className="block text-sm font-semibold text-mesa-text-primary">
                {[nome, telefone && formatarTelefoneBR(telefone)].filter(Boolean).join(' · ')}
              </span>
              <span className="mt-0.5 block text-xs text-mesa-text-secondary">
                Último pedido em {new Date(p.criado_em).toLocaleDateString('pt-BR')}:{' '}
                {p.itens_do_pedido
                  .filter((i) => !i.removido)
                  .map((i) => `${i.quantidade}x ${i.nome_item}`)
                  .join(', ')}
              </span>
            </button>
          )
        })}
      </div>
    </BottomSheet>
  )
}
