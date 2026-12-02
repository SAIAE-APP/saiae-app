// Tela "Conecte sua IA" ao fim do assistente. Rodar: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { EXEMPLOS_PEDIDO_IA, criarChaveMcp } from '../src/lib/mcpConector.ts'

const ler = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

describe('conectar IA no assistente', () => {
  test('três exemplos de pedido', () => {
    assert.equal(EXEMPLOS_PEDIDO_IA.length, 3)
  })
  test('criarChaveMcp traduz o limite de conexões', async () => {
    const r = await criarChaveMcp('b1', 'Onboarding', async () => ({ data: { estado: 'limite_de_tokens' }, error: null }))
    assert.deepEqual(r, { ok: false, erro: 'Limite de 5 conexões ativas. Revogue uma antes.' })
  })
  test('criarChaveMcp devolve a chave quando ok e erro genérico nos demais casos', async () => {
    const ok = await criarChaveMcp('b1', 'Onboarding', async () => ({ data: { estado: 'ok', token: 'abc' }, error: null }))
    assert.deepEqual(ok, { ok: true, token: 'abc' })
    const ruim = await criarChaveMcp('b1', 'Onboarding', async () => ({ data: null, error: { message: 'x' } }))
    assert.deepEqual(ruim, { ok: false, erro: 'Não foi possível criar a conexão. Tente de novo.' })
  })
  test('SecaoGestaoIA importa URL_MCP do módulo compartilhado', () => {
    const s = ler('src/components/SecaoGestaoIA.tsx')
    assert.match(s, /import \{[^}]*URL_MCP[^}]*\} from '\.\.\/lib\/mcpConector'/)
    assert.doesNotMatch(s, /const URL_MCP/)
  })
  test('ConectarIA tem o pular e o aviso de aprovação', () => {
    const c = ler('src/components/ConectarIA.tsx')
    assert.match(c, /Pular, conecto depois/)
    assert.equal((c.match(/Pular, conecto depois/g) ?? []).length, 1) // só antes de criar a chave (ramo sem token)
    assert.match(c, /nada muda sem a sua aprovação/)
  })
  test('o endereço mostrado em produção é o domínio do Sai aê (favicon), e nunca o do Supabase', () => {
    const m = ler('src/lib/mcpConector.ts')
    assert.match(m, /REF_PRODUCAO = 'vimjwzumjggrlvlxdejr'/)
    assert.match(m, /SUPABASE_URL\.includes\(REF_PRODUCAO\) \? 'https:\/\/mcp\.saiae\.com\.br\/mcp'/)
    assert.match(ler('functions/mcp.ts'), /HOST_MCP = 'mcp\.saiae\.com\.br'/)
  })
  test('Ajustes liga o modo direto por conexão, com aviso antes de ligar', () => {
    const s = ler('src/components/SecaoGestaoIA.tsx')
    assert.match(s, /rpc\('mcp_token_modo', \{ p_token_id: id, p_direto: ligado \}\)/)
    assert.match(s, /ligar \? setConfirmandoDireto\(t\.id\) : void mudarModo\(t\.id, false\)/)
    assert.match(s, /não dá para desfazer/)
  })
  test('ConectarIA trata exceção ao criar a chave e libera o botão', () => {
    const c = ler('src/components/ConectarIA.tsx')
    assert.match(c, /catch \{\s*setErro\('Não foi possível criar a conexão\. Tente de novo\.'\)/)
    assert.match(c, /finally \{\s*criando\.current = false\s*setOcupado\(false\)/)
  })
  test('Configurar.tsx usa ConectarIA', () => {
    assert.match(ler('src/pages/Configurar.tsx'), /ConectarIA/)
  })
})
