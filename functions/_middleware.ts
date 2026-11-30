// Domínio do conector MCP (mcp.saiae.com.br): serve o ícone do Sai aê e repassa o MCP para a Edge Function do Supabase.
// Só age nesse host; qualquer outro host segue direto para o app (next()).
const HOST_MCP = 'mcp.saiae.com.br'
const SUPABASE_MCP = 'https://vimjwzumjggrlvlxdejr.supabase.co/functions/v1/mcp-saiae'

export const onRequest: PagesFunction = async ({ request, next, env }) => {
  const url = new URL(request.url)
  if (url.hostname !== HOST_MCP) return next()

  if (url.pathname === '/favicon.ico' || url.pathname === '/favicon.png') {
    const icone = await (env as { ASSETS: Fetcher }).ASSETS.fetch(new URL('/favicon.png', url))
    return new Response(icone.body, { status: icone.status, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } })
  }

  // Só o MCP passa; o resto do domínio é 404 (não serve o app nem expõe o resto do Supabase).
  if (url.pathname !== '/' && url.pathname !== '/mcp') return new Response('Not found', { status: 404 })
  return fetch(new Request(SUPABASE_MCP + url.search, request))
}
