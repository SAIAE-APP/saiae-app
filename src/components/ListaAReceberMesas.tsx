import { useState } from 'react'
import { tempoAberta, textoBotaoFecharComanda, type ComandaAberta } from '../lib/comandaAberta'
import { formatarPrecoBR } from '../lib/preco'
import { FecharComandaSheet } from './FecharComandaSheet'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { Icone } from './ui/Icone'
import type { Barraca } from '../types/database'

export function ListaAReceberMesas({
  comandas,
  carregando,
  erro,
  barraca,
  aoFechada,
}: {
  comandas: ComandaAberta[]
  carregando: boolean
  erro: string | null
  barraca: Barraca
  aoFechada: () => void
}) {
  // Id (não booleano): se a comanda sumir da lista, a folha não reaparece na próxima mesa.
  const [fechandoId, setFechandoId] = useState<string | null>(null)
  const fechando = comandas.find((c) => c.id === fechandoId) ?? null

  return (
    <div className="flex flex-col gap-3">
      {erro && <p className="text-sm font-medium text-mesa-error-700">{erro}</p>}
      {!carregando && !erro && comandas.length === 0 && (
        <p className="py-8 text-center text-sm text-mesa-text-secondary">Nenhuma mesa para receber.</p>
      )}
      {comandas.map((c) => (
        <Card key={c.id} className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <Icone nome="table_restaurant" size={24} />
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-mesa-text-primary">Mesa {c.mesa}</p>
              <p className="text-sm text-mesa-text-secondary">
                {c.rodadas.length} rodada{c.rodadas.length === 1 ? '' : 's'} · aberta há {tempoAberta(c.abertaEm)}
              </p>
            </div>
            <span className="font-mesa-display text-lg font-bold text-mesa-text-primary">
              {formatarPrecoBR(c.subtotalCentavos)}
            </span>
          </div>
          <Button size="lg" className="min-h-11" onClick={() => setFechandoId(c.id)}>
            {c.rodadas.length === 0 ? textoBotaoFecharComanda(0) : 'Fechar conta'}
          </Button>
        </Card>
      ))}
      {fechando && (
        <FecharComandaSheet
          comanda={fechando}
          barraca={barraca}
          aoCancelar={() => setFechandoId(null)}
          aoFechar={(confirmado) => {
            setFechandoId(null)
            if (confirmado) aoFechada()
          }}
        />
      )}
    </div>
  )
}
