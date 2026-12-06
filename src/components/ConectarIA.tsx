import { useRef, useState } from 'react'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { EXEMPLOS_PEDIDO_IA, URL_MCP, copiarTexto, criarChaveMcp } from '../lib/mcpConector'
import type { Barraca } from '../types/database'

const PASSOS = 'Em geral: abra Configurações, vá em Conectores, adicione um conector personalizado e cole o endereço e a chave acima. Os passos podem variar conforme a versão do aplicativo.'

function CampoCopiavel({ id, rotulo, valor }: { id: string; rotulo: string; valor: string }) {
  const [copiado, setCopiado] = useState(false)
  const [falhou, setFalhou] = useState(false)
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-mesa-text-primary">{rotulo}</label>
      <div className="flex gap-2">
        <input
          id={id}
          readOnly
          value={valor}
          onFocus={(e) => e.currentTarget.select()}
          className="min-h-11 min-w-0 flex-1 rounded-mesa-lg border border-mesa-border-default bg-mesa-neutral-100 px-3 font-mesa-mono text-sm text-mesa-text-primary dark:bg-mesa-neutral-800"
        />
        <Button
          variant="outline"
          size="md"
          onClick={async () => {
            const ok = await copiarTexto(valor)
            setCopiado(ok)
            setFalhou(!ok)
          }}
        >
          {copiado ? 'Copiado' : 'Copiar'}
        </Button>
      </div>
      {falhou && <p className="text-xs text-mesa-text-secondary">Não deu para copiar sozinho. Toque no campo, selecione e copie.</p>}
    </div>
  )
}

/** Última tela do assistente: cria uma chave do conector de IA. A chave aparece só desta vez e nunca é guardada nem registrada. */
export function ConectarIA({ barraca, onConcluir }: { barraca: Barraca; onConcluir: () => void }) {
  const [token, setToken] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const criando = useRef(false)

  async function criar() {
    if (criando.current) return
    criando.current = true
    setOcupado(true)
    setErro(null)
    try {
      const r = await criarChaveMcp(barraca.id, 'Onboarding')
      if (r.ok) setToken(r.token)
      else setErro(r.erro)
    } catch {
      setErro('Não foi possível criar a conexão. Tente de novo.')
    } finally {
      criando.current = false
      setOcupado(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 bg-mesa-bg-base px-6 py-8">
      <h1 className="text-[28px] font-bold leading-[34px] text-mesa-text-primary">Conecte sua IA</h1>
      <p className="text-sm text-mesa-text-secondary">Peça ao ChatGPT ou ao Claude para cuidar do cardápio por você.</p>
      <p className="text-sm text-mesa-text-primary">A IA só mexe no cardápio (preços, esgotado, estoque, cupons e fotos) e nada muda sem a sua aprovação no app, em Ajustes &gt; Gestão por IA.</p>
      <Card>
        <p className="text-sm font-semibold text-mesa-text-primary">Exemplos do que pedir</p>
        <ul className="mt-2 list-disc pl-5 text-sm text-mesa-text-primary">
          {EXEMPLOS_PEDIDO_IA.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      </Card>

      {token ? (
        <>
          <CampoCopiavel id="conectar-ia-url" rotulo="Endereço do conector" valor={URL_MCP} />
          <CampoCopiavel id="conectar-ia-chave" rotulo="Sua chave (aparece só desta vez)" valor={token} />
          <Card>
            <p className="text-sm font-semibold text-mesa-text-primary">ChatGPT</p>
            <p className="mt-1 text-sm text-mesa-text-secondary">{PASSOS}</p>
          </Card>
          <Card>
            <p className="text-sm font-semibold text-mesa-text-primary">Claude</p>
            <p className="mt-1 text-sm text-mesa-text-secondary">{PASSOS}</p>
          </Card>
          <p className="text-xs text-mesa-text-secondary">Alguns aplicativos ainda podem não aceitar esse tipo de chave, e os caminhos mudam de vez em quando. Se o seu não aceitar, você pode tentar de novo depois em Ajustes &gt; Gestão por IA.</p>
          <Button size="xl" className="w-full" onClick={onConcluir}>Ir para o início</Button>
        </>
      ) : (
        <>
          {erro && <p role="alert" className="text-sm font-medium text-mesa-error-500">{erro}</p>}
          <Button size="xl" className="w-full" onClick={criar} disabled={ocupado}>{ocupado ? 'Criando...' : 'Criar minha chave'}</Button>
          <Button variant="ghost" size="md" className="w-full" onClick={onConcluir}>Pular, conecto depois</Button>
        </>
      )}
    </div>
  )
}
