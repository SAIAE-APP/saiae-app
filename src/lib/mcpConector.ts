// Conector MCP (Gestão por IA): endereço, cópia e criação de chave, compartilhados por Ajustes e pelo assistente.

const SUPABASE_URL = String(import.meta.env?.VITE_SUPABASE_URL ?? '').replace(/\/$/, '')
const REF_PRODUCAO = 'vimjwzumjggrlvlxdejr'

/**
 * Em produção o endereço é o domínio do Sai aê (functions/mcp.ts repassa para a Edge Function e serve o favicon, que o
 * ChatGPT e o Claude mostram ao lado do conector). Fora da produção (staging, local) o repasse não vale: usa o do Supabase.
 */
export const URL_MCP = SUPABASE_URL.includes(REF_PRODUCAO) ? 'https://mcp.saiae.com.br/mcp' : `${SUPABASE_URL}/functions/v1/mcp-saiae`

export const EXEMPLOS_PEDIDO_IA: readonly string[] = [
  'Aumente o preço do X-Burger para R$ 28',
  'Marque a coca 2 litros como esgotada',
  'Monte meu cardápio a partir desta foto',
]

export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto)
    return true
  } catch {
    return false
  }
}

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>

/** A chave só existe no retorno: quem chama mostra uma vez e não guarda nem registra em log. */
export async function criarChaveMcp(
  barracaId: string,
  nome: string,
  rpc?: Rpc,
): Promise<{ ok: true; token: string } | { ok: false; erro: string }> {
  // Import tardio: o cliente do Supabase exige variáveis de ambiente ao carregar (os testes injetam o rpc).
  const chamar = rpc ?? (async (fn, args) => (await import('./supabase')).supabase.rpc(fn, args))
  const { data, error } = await chamar('mcp_token_criar', { p_barraca_id: barracaId, p_nome: nome })
  const r = data as { estado?: string; token?: string } | null
  if (error || r?.estado !== 'ok' || !r.token) {
    return { ok: false, erro: r?.estado === 'limite_de_tokens' ? 'Limite de 5 conexões ativas. Revogue uma antes.' : 'Não foi possível criar a conexão. Tente de novo.' }
  }
  return { ok: true, token: r.token }
}
