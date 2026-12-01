import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../hooks/useAuth'
import { useBarracasDoUsuario } from '../hooks/useBarracasDoUsuario'
import { useBarracasPendentes } from '../hooks/useBarracasPendentes'
import { onboardingConfigHabilitado, precisaVoltarAoAssistente } from '../lib/onboardingConfig'
import { ehAppIOS } from '../lib/plataforma'
import { assistenteSuspenso, registrarSalto } from '../lib/disjuntorAssistente'

/**
 * Trava real do assistente de configuração (ligado por padrão; `VITE_ONBOARDING_CONFIG=0` desliga): enquanto o dono não chegar à tela final,
 * qualquer URL da barraca dele (/:slug/...) ou a tela de criar barraca devolve para /configurar. Digitar o endereço,
 * usar o histórico do navegador ou um link salvo não escapa. Não afeta funcionário, barraca concluída (toda barraca
 * antiga) nem login/logout. Deve ficar DENTRO de RotaProtegida (precisa de sessão). Falha de leitura nunca bloqueia.
 */
export function GuardaAssistente({ escopo, children }: { escopo: 'slug' | 'lista'; children: ReactNode }) {
  const location = useLocation()
  const { usuario } = useAuth()
  const { barracas, carregando } = useBarracasDoUsuario(usuario)
  const flagLigada = onboardingConfigHabilitado(import.meta.env.VITE_ONBOARDING_CONFIG)
  const pendentes = useBarracasPendentes(usuario, barracas, flagLigada)

  // iOS: o assistente cria a barraca, e criar conta de empresa no app é vetado pela Apple (3.1.1).
  if (!flagLigada || ehAppIOS()) return <>{children}</>
  if (carregando || pendentes === null) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-mesa-bg-base">
        <p className="text-mesa-text-secondary">Carregando...</p>
      </div>
    )
  }

  const voltar = precisaVoltarAoAssistente({
    flagLigada,
    escopo,
    slug: location.pathname.split('/')[1] ?? '',
    barracas: barracas.map((b) => ({ barraca_id: b.barraca_id, papel: b.papel, slug: b.barraca.slug })),
    pendentesIds: pendentes,
  })
  if (voltar) {
    registrarSalto()
    if (!assistenteSuspenso()) return <Navigate to="/configurar" replace />
  }
  return <>{children}</>
}
