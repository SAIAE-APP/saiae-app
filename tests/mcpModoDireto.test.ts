// Gestão por IA (MCP): migration 20261202100000 (modo direto por chave) rodando de verdade no PGlite, junto das anteriores.
// Cobre: interruptor só do dono, `mcp_token_validar`/`mcp_token_listar` com o modo, aprovação direta só da própria chave
// e só com o modo ligado, chave revogada, dono removido, proposta expirada/recusada, auditoria e permissões. Rodar: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const sql = (n: string) => readFileSync(new URL(`../supabase/migrations/${n}`, import.meta.url), 'utf8')

const DONO = 'd0000000-0000-4000-8000-000000000001'
const OUTRO = 'd0000000-0000-4000-8000-000000000002'
const EX_DONO = 'd0000000-0000-4000-8000-000000000003'
const BARRACA = 'b1000000-0000-4000-8000-000000000001'
const BARRACA_2 = 'b2000000-0000-4000-8000-000000000002'
const BARRACA_3 = 'b3000000-0000-4000-8000-000000000003'
const TOKEN = 'a1000000-0000-4000-8000-000000000001'
const TOKEN_2 = 'a2000000-0000-4000-8000-000000000002'
const TOKEN_REVOGAVEL = 'a3000000-0000-4000-8000-000000000003'
const TOKEN_EX = 'a4000000-0000-4000-8000-000000000004'
const POKE = 'e1000000-0000-4000-8000-000000000001'
const SUSHI = 'e2000000-0000-4000-8000-000000000002'
const ALHEIO = 'e3000000-0000-4000-8000-000000000003'
const ITEM_EX = 'e4000000-0000-4000-8000-000000000004'

type Json = Record<string, unknown>
let db: PGlite

async function rpc(papel: 'service_role' | 'authenticated' | 'anon', uid: string | null, chamada: string, params: unknown[] = []): Promise<Json> {
  await db.exec(`reset role; select set_config('test.uid', '${uid ?? ''}', false); set role ${papel}`)
  try {
    return (await db.query<{ r: Json }>(`select ${chamada} as r`, params)).rows[0].r
  } finally {
    await db.exec('reset role')
  }
}
const criar = (item: string, para: number, token = TOKEN) =>
  rpc('service_role', null, 'public.mcp_proposta_criar($1, $2, $3, $4::jsonb)', [token, 'preco', item, JSON.stringify({ para })])
const direto = (proposta: string, token = TOKEN) => rpc('service_role', null, 'public.mcp_proposta_aprovar_direto($1, $2)', [token, proposta])
const aplicar = (proposta: string, token = TOKEN) => rpc('service_role', null, 'public.mcp_proposta_aplicar($1, $2, $3)', [token, proposta, 'preco'])
const modo = (token: string, ligado: boolean | null, uid: string | null = DONO) =>
  rpc('authenticated', uid, 'public.mcp_token_modo($1, $2)', [token, ligado])
const validar = (hash: string) => rpc('service_role', null, 'public.mcp_token_validar($1)', [hash])
const linhas = async (consulta: string, params: unknown[] = []) => (await db.query<Json>(consulta, params)).rows
const estado = async (id: string) => ((await linhas('select estado from public.mcp_propostas where id = $1', [id]))[0].estado as string)
const preco = async (id: string) => ((await linhas('select preco_centavos from public.itens where id = $1', [id]))[0].preco_centavos as number)

before(async () => {
  db = new PGlite()
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema auth; grant usage on schema auth to authenticated, anon, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create schema extensions;
    grant usage on schema public to authenticated, anon, service_role;
    create table public.barracas (id uuid primary key, nome text, fuso text not null default 'America/Sao_Paulo', cupons_habilitado boolean not null default false);
    create table public.usuarios_barracas (barraca_id uuid, usuario_id uuid, papel text);
    create function public.usuario_tem_acesso_barraca(b uuid) returns boolean language sql stable as
      $$ select exists (select 1 from public.usuarios_barracas where barraca_id = b and usuario_id = auth.uid()) $$;
    create table public.categorias (id uuid primary key default gen_random_uuid(), barraca_id uuid not null references public.barracas(id),
      nome text not null, ordem integer not null default 0);
    create table public.itens (
      id uuid primary key default gen_random_uuid(), barraca_id uuid not null references public.barracas(id), nome text not null,
      preco_centavos integer not null default 0, preco_aberto boolean not null default false, esgotado boolean not null default false,
      categoria_id uuid references public.categorias(id), descricao text, ativo boolean not null default true, ordem integer not null default 0,
      foto_url text);
    create table public.cupons (
      id uuid primary key default gen_random_uuid(),
      barraca_id uuid not null references public.barracas(id) on delete cascade,
      codigo text not null check (codigo ~ '^[A-Z0-9_-]{3,20}$'),
      tipo text not null check (tipo in ('percentual', 'fixo')),
      valor integer not null check (valor > 0),
      inicio_em timestamptz, fim_em timestamptz,
      limite_usos integer check (limite_usos is null or limite_usos > 0),
      uma_por_cliente boolean not null default false,
      pedido_minimo_centavos integer not null default 0 check (pedido_minimo_centavos >= 0),
      ativo boolean not null default true,
      criado_em timestamptz not null default now(),
      constraint cupons_percentual_ate_100 check (tipo <> 'percentual' or valor <= 100),
      constraint cupons_janela check (fim_em is null or inicio_em is null or fim_em > inicio_em),
      constraint cupons_barraca_codigo_unico unique (barraca_id, codigo));
    create table public.pedidos (
      id uuid primary key default gen_random_uuid(), barraca_id uuid not null, status text not null default 'a_fazer',
      criado_em timestamptz not null default now(), taxa_entrega_centavos integer default 0, desconto_cupom_centavos integer default 0);
    create table public.itens_do_pedido (
      id uuid primary key default gen_random_uuid(), pedido_id uuid, barraca_id uuid, item_id uuid, nome text,
      quantidade integer not null default 1, preco_centavos_unitario integer not null default 0, removido boolean not null default false);
    insert into auth.users values ('${DONO}'), ('${OUTRO}'), ('${EX_DONO}');
    insert into public.barracas (id, nome) values ('${BARRACA}', 'Kawashima'), ('${BARRACA_2}', 'Outra'), ('${BARRACA_3}', 'Terceira');
    insert into public.usuarios_barracas values
      ('${BARRACA}', '${DONO}', 'dono'), ('${BARRACA_2}', '${OUTRO}', 'dono'), ('${BARRACA_3}', '${EX_DONO}', 'dono');
  `)
  await db.exec(sql('20261010110000_estoque_por_item.sql'))
  for (const m of [
    '20261127100000_mcp_gestao.sql',
    '20261127110000_mcp_aprovacao.sql',
    '20261128100000_mcp_propostas_tipos.sql',
    '20261129100000_mcp_cupom_foto_cardapio.sql',
    '20261202100000_mcp_modo_direto.sql',
  ]) {
    await db.exec(sql(m))
  }
  await db.exec(`
    insert into public.itens (id, barraca_id, nome, preco_centavos) values
      ('${POKE}', '${BARRACA}', 'Poke', 3800), ('${SUSHI}', '${BARRACA}', 'Sushi', 5000),
      ('${ALHEIO}', '${BARRACA_2}', 'Alheio', 1000), ('${ITEM_EX}', '${BARRACA_3}', 'Do ex', 700);
    insert into public.mcp_tokens (id, barraca_id, nome, token_hash, prefixo, criado_por) values
      ('${TOKEN}', '${BARRACA}', 'ChatGPT', 'h1', 'sae_aaaa', '${DONO}'),
      ('${TOKEN_2}', '${BARRACA_2}', 'Outro', 'h2', 'sae_bbbb', '${OUTRO}'),
      ('${TOKEN_REVOGAVEL}', '${BARRACA}', 'Claude', 'h3', 'sae_cccc', '${DONO}'),
      ('${TOKEN_EX}', '${BARRACA_3}', 'Do ex', 'h4', 'sae_dddd', '${EX_DONO}');
  `)
})
after(async () => {
  await db.close()
})

describe('modo direto: interruptor da chave', () => {
  test('padrão desligado; validar e listar mostram o modo', async () => {
    assert.deepEqual(await validar('h1'), { barraca_id: BARRACA, token_id: TOKEN, direto: false })
    const lista = (await rpc('authenticated', DONO, 'public.mcp_token_listar($1)', [BARRACA])) as unknown as Array<Json>
    assert.ok(lista.length >= 2)
    assert.ok(lista.every((t) => t.modo_direto === false))
  })

  test('só o dono da barraca liga e desliga, e fica auditado', async () => {
    assert.equal((await modo(TOKEN, true, OUTRO)).estado, 'sem_acesso')
    assert.equal((await modo(TOKEN, true, null)).estado, 'nao_autenticado')
    assert.equal((await modo(TOKEN, null)).estado, 'dados_invalidos')
    assert.equal((await validar('h1')).direto, false)

    assert.deepEqual(await modo(TOKEN, true), { estado: 'ok', modo_direto: true })
    assert.equal((await validar('h1')).direto, true)
    const lista = (await rpc('authenticated', DONO, 'public.mcp_token_listar($1)', [BARRACA])) as unknown as Array<Json>
    assert.equal(lista.find((t) => t.id === TOKEN)?.modo_direto, true)
    assert.equal(lista.find((t) => t.id === TOKEN_REVOGAVEL)?.modo_direto, false)

    assert.deepEqual(await modo(TOKEN, false), { estado: 'ok', modo_direto: false })
    assert.equal((await validar('h1')).direto, false)
    const aud = await linhas(`select resultado from public.mcp_auditoria where token_id = $1 and ferramenta = 'modo_direto' order by criado_em`, [TOKEN])
    assert.deepEqual(aud.map((a) => a.resultado), ['dono ligou o modo direto', 'dono desligou o modo direto'])
  })

  test('chave inexistente ou revogada: sem_acesso', async () => {
    assert.equal((await modo('a9000000-0000-4000-8000-000000000009', true)).estado, 'sem_acesso')
    await db.exec(`update public.mcp_tokens set revogado_em = now() where id = '${TOKEN_REVOGAVEL}'`)
    assert.equal((await modo(TOKEN_REVOGAVEL, true)).estado, 'sem_acesso')
    await db.exec(`update public.mcp_tokens set revogado_em = null where id = '${TOKEN_REVOGAVEL}'`)
  })

  test('listar de outra barraca não mostra as chaves alheias', async () => {
    assert.deepEqual(await rpc('authenticated', OUTRO, 'public.mcp_token_listar($1)', [BARRACA]), [])
  })
})

describe('modo direto: aprovar_direto', () => {
  test('chave comum: modo_desligado e a proposta continua pendente (nada aprovado)', async () => {
    const c = await criar(POKE, 3400)
    assert.equal(c.estado, 'ok')
    assert.equal((await direto(c.proposta_id as string)).estado, 'modo_desligado')
    assert.equal(await estado(c.proposta_id as string), 'pendente')
    assert.equal((await aplicar(c.proposta_id as string)).estado, 'aguardando_aprovacao')
    assert.equal(await preco(POKE), 3800)
  })

  test('chave direta: aprova em nome do dono que criou a chave, aplica e audita', async () => {
    await modo(TOKEN, true)
    const c = await criar(POKE, 3400)
    const id = c.proposta_id as string
    assert.deepEqual(await direto(id), { estado: 'ok' })
    const [p] = await linhas('select estado, decidido_por, decidido_em from public.mcp_propostas where id = $1', [id])
    assert.equal(p.estado, 'aprovada')
    assert.equal(p.decidido_por, DONO)
    assert.ok(p.decidido_em)
    assert.deepEqual(await direto(id), { estado: 'ok' }, 'repetir é idempotente')

    const r = await aplicar(id)
    assert.equal(r.estado, 'ok')
    assert.equal(await preco(POKE), 3400)
    assert.equal((await direto(id)).estado, 'aplicada', 'depois de aplicada não aprova de novo')

    const aud = await linhas(`select ferramenta, resultado from public.mcp_auditoria where argumentos ->> 'proposta_id' = $1 order by criado_em`, [id])
    assert.ok(aud.some((a) => a.resultado === 'aprovada direto (chave em modo direto)' && a.ferramenta === 'alterar_preco_item'))
    await db.exec(`update public.itens set preco_centavos = 3800 where id = '${POKE}'`)
  })

  test('só a proposta da própria chave: de outra chave ou outra barraca dá nao_encontrada', async () => {
    await modo(TOKEN, true)
    await db.exec(`update public.mcp_tokens set modo_direto = true where id = '${TOKEN_2}'`)
    const c = await criar(SUSHI, 4500)
    assert.equal((await direto(c.proposta_id as string, TOKEN_2)).estado, 'nao_encontrada')
    assert.equal((await direto(c.proposta_id as string, TOKEN_REVOGAVEL)).estado, 'nao_encontrada')
    assert.equal(await estado(c.proposta_id as string), 'pendente')
    assert.equal((await direto('a0000000-0000-4000-8000-0000000000ff')).estado, 'nao_encontrada')
  })

  test('desligar depois de propor: a aprovação direta passa a recusar (modo_desligado)', async () => {
    await modo(TOKEN, true)
    const c = await criar(SUSHI, 4400)
    await modo(TOKEN, false)
    assert.equal((await direto(c.proposta_id as string)).estado, 'modo_desligado')
    assert.equal(await estado(c.proposta_id as string), 'pendente')
  })

  test('chave revogada: token_invalido, mesmo em modo direto', async () => {
    await db.exec(`update public.mcp_tokens set modo_direto = true where id = '${TOKEN_REVOGAVEL}'`)
    const c = await criar(SUSHI, 4300, TOKEN_REVOGAVEL)
    assert.equal(c.estado, 'ok')
    await db.exec(`update public.mcp_tokens set revogado_em = now() where id = '${TOKEN_REVOGAVEL}'`)
    assert.equal((await direto(c.proposta_id as string, TOKEN_REVOGAVEL)).estado, 'token_invalido')
    assert.equal(await estado(c.proposta_id as string), 'pendente')
    assert.equal((await validar('h3')), null)
  })

  test('criador deixou de ser dono: token_invalido', async () => {
    await db.exec(`update public.mcp_tokens set modo_direto = true where id = '${TOKEN_EX}'`)
    const c = await criar(ITEM_EX, 800, TOKEN_EX)
    assert.equal(c.estado, 'ok')
    await db.exec(`delete from public.usuarios_barracas where usuario_id = '${EX_DONO}'`)
    assert.equal((await direto(c.proposta_id as string, TOKEN_EX)).estado, 'token_invalido')
    assert.equal(await estado(c.proposta_id as string), 'pendente')
    assert.equal(await validar('h4'), null)
  })

  test('proposta expirada vira expirada; recusada pelo dono não é aprovada por cima', async () => {
    await modo(TOKEN, true)
    const e = await criar(SUSHI, 4200)
    await db.exec(`update public.mcp_propostas set criado_em = now() - interval '1 hour', expira_em = now() - interval '1 minute' where id = '${e.proposta_id}'`)
    assert.equal((await direto(e.proposta_id as string)).estado, 'expirada')
    assert.equal(await estado(e.proposta_id as string), 'expirada')

    const r = await criar(SUSHI, 4100)
    assert.equal((await rpc('authenticated', DONO, 'public.mcp_proposta_decidir($1, false)', [r.proposta_id])).estado, 'ok')
    assert.equal((await direto(r.proposta_id as string)).estado, 'recusada')
    assert.equal(await estado(r.proposta_id as string), 'recusada')
    assert.equal(await preco(SUSHI), 5000)
  })
})

describe('modo direto: permissões', () => {
  test('aprovar_direto e validar só o service_role; o interruptor só logado', async () => {
    const c = await criar(SUSHI, 4000)
    for (const papel of ['authenticated', 'anon'] as const) {
      await assert.rejects(rpc(papel, DONO, 'public.mcp_proposta_aprovar_direto($1, $2)', [TOKEN, c.proposta_id]), /permission denied/i, papel)
      await assert.rejects(rpc(papel, DONO, 'public.mcp_token_validar($1)', ['h1']), /permission denied/i, papel)
    }
    await assert.rejects(rpc('anon', null, 'public.mcp_token_modo($1, $2)', [TOKEN, true]), /permission denied/i)
    await assert.rejects(rpc('service_role', null, 'public.mcp_token_modo($1, $2)', [TOKEN, true]), /permission denied/i)
    assert.equal(await estado(c.proposta_id as string), 'pendente')
  })
})
