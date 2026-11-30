// Ícone do Sai aê para o domínio do conector MCP (o Claude/ChatGPT mostram o favicon do domínio).
const HOST_MCP = 'mcp.saiae.com.br'

export const onRequest: PagesFunction = async ({ request, next, env }) => {
  const url = new URL(request.url)
  if (url.hostname !== HOST_MCP) return next()
  const icone = await (env as { ASSETS: Fetcher }).ASSETS.fetch(new URL('/favicon.png', url))
  return new Response(icone.body, { status: icone.status, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } })
}
