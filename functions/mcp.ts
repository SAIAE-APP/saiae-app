// Conector MCP em mcp.saiae.com.br/mcp: repassa para a Edge Function `mcp-saiae` do Supabase.
// Em qualquer outro host cai no app (next()).
const HOST_MCP = 'mcp.saiae.com.br'
const SUPABASE_MCP = 'https://vimjwzumjggrlvlxdejr.supabase.co/functions/v1/mcp-saiae'

export const onRequest: PagesFunction = async ({ request, next }) => {
  const url = new URL(request.url)
  if (url.hostname !== HOST_MCP) return next()
  return fetch(new Request(SUPABASE_MCP + url.search, request))
}
