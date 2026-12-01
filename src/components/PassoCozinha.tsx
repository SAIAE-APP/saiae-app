import { useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { OPCOES_COZINHA } from '../lib/onboardingConfig'

/** Passo 8a do assistente: a barraca tem cozinha? O rodapé vem de fora (é o mesmo `Rodape` dos outros passos). */
export function PassoCozinha({
  inicial,
  onSalvar,
  rodape,
}: {
  inicial: boolean
  onSalvar: (usaCozinha: boolean) => Promise<string | null>
  rodape: (p: { carregando: boolean; erro: string | null; onContinuar: () => void }) => ReactNode
}) {
  const [valor, setValor] = useState(inicial)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function continuar() {
    setSalvando(true)
    setErro(await onSalvar(valor))
    setSalvando(false)
  }

  return (
    <>
      <h2 className="text-xl font-bold text-mesa-text-primary">Sua barraca tem cozinha?</h2>
      <div role="radiogroup" aria-label="Sua barraca tem cozinha?" className="mt-4 flex flex-col gap-3">
        {OPCOES_COZINHA.map((o) => (
          <button
            key={String(o.valor)}
            type="button"
            role="radio"
            aria-checked={valor === o.valor}
            onClick={() => setValor(o.valor)}
            className={clsx(
              'min-h-11 rounded-mesa-xl border-2 bg-mesa-surface p-4 text-left shadow-mesa-1',
              valor === o.valor ? 'border-mesa-orange-500' : 'border-mesa-border-subtle',
            )}
          >
            <span className="block text-base font-semibold text-mesa-text-primary">{o.titulo}</span>
            <span className="mt-1 block text-sm text-mesa-text-secondary">{o.descricao}</span>
          </button>
        ))}
      </div>
      <div className="flex-1" />
      {rodape({ carregando: salvando, erro, onContinuar: continuar })}
    </>
  )
}
