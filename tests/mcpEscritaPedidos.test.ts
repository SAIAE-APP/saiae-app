// Gestão por IA (MCP): migration 20261207100000 (escrita de pedidos e clientes) rodando no PGlite. Rodar: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const sql = (n: string) => readFileSync(new URL(`../supabase/migrations/${n}`, import.meta.url), 'utf8')

const DONO = 'd0000000-0000-4000-8000-000000000001'
const BARRACA = 'b1000000-0000-4000-8000-000000000001'
const TOKEN = 'a1000000-0000-4000-8000-000000000001'

type Json = Record<string, unknown>
let db: PGlite

async function rpc(papel: 'service_role' | 'authenticated' | 'anon', chamada: string, params: unknown[] = []): Promise<Json> {
  await db.exec(`reset role; select set_config('test.uid', '${DONO}', false); set role ${papel}`)
  try {
    return (await db.query<{ r: Json }>(`select ${chamada} as r`, params)).rows[0].r
  } finally {
    await db.exec('reset role')
  }
}
const criar = (tipo: string, dados: Json) => rpc('service_role', 'public.mcp_acao_criar($1, $2, $3::jsonb)', [TOKEN, tipo, JSON.stringify(dados)])
const decidir = (id: unknown) => rpc('authenticated', 'public.mcp_proposta_decidir($1, true)', [id])
const aplicar = (id: unknown, tipo: string) => rpc('service_role', 'public.mcp_acao_aplicar($1, $2, $3)', [TOKEN, id, tipo])
const um = async (consulta: string) => (await db.query<Json>(consulta)).rows[0]
const pedido = (senha: number) => um(`select * from public.pedidos where senha = ${senha}`)
const executar = async (tipo: string, dados: Json) => {
  const c = await criar(tipo, dados)
  assert.equal(c.estado, 'ok', JSON.stringify(c))
  await decidir(c.proposta_id)
  return aplicar(c.proposta_id, tipo)
}

before(async () => {
  db = new PGlite()
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema auth; grant usage on schema auth to authenticated, anon, service_role;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create schema extensions;
    grant usage on schema public to authenticated, anon, service_role;
    create table public.barracas (id uuid primary key, nome text, fuso text not null default 'America/Sao_Paulo', cupons_habilitado boolean not null default false,
      modos_atendimento text[] not null default array['mesa','balcao','retirada'], taxa_entrega_habilitada boolean not null default false,
      taxa_entrega_centavos integer not null default 0, taxa_entrega_editavel boolean not null default true, entrega_bairro_nao_listado text not null default 'taxa_padrao');
    create table public.taxas_entrega_bairro (id uuid primary key default gen_random_uuid(), barraca_id uuid not null, bairro text not null,
      bairro_normalizado text not null, valor_centavos integer not null, ativo boolean not null default true, unique (barraca_id, bairro_normalizado));
    create function public.normalizar_bairro(p text) returns text language sql immutable as 'select lower(btrim(coalesce(p, '''')))';
    create table public.horarios_funcionamento (barraca_id uuid not null, dia_semana smallint not null, aberto boolean not null default false,
      hora_abertura time, hora_fechamento time, unique (barraca_id, dia_semana));
    create table public.usuarios_barracas (barraca_id uuid, usuario_id uuid, papel text);
    create function public.usuario_tem_acesso_barraca(b uuid) returns boolean language sql stable as
      $$ select exists (select 1 from public.usuarios_barracas where barraca_id = b and usuario_id = auth.uid()) $$;
    create table public.categorias (id uuid primary key default gen_random_uuid(), barraca_id uuid, nome text not null, ordem integer not null default 0);
    create table public.itens (id uuid primary key default gen_random_uuid(), barraca_id uuid not null references public.barracas(id), nome text not null,
      preco_centavos integer not null default 0, preco_aberto boolean not null default false, esgotado boolean not null default false,
      categoria_id uuid, descricao text, popular boolean not null default false, ativo boolean not null default true, ordem integer not null default 0, foto_url text);
    create table public.cupons (id uuid primary key default gen_random_uuid(), barraca_id uuid, codigo text, tipo text, valor integer,
      ativo boolean not null default false, fim_em timestamptz, limite_usos integer, pedido_minimo_centavos integer not null default 0);
    create table public.pedidos (id uuid primary key default gen_random_uuid(), barraca_id uuid not null, senha integer, status text not null default 'a_fazer',
      criado_em timestamptz not null default now(), viagem boolean not null default false, tipo_atendimento text, comanda_id uuid,
      metodo_pagamento text, metodo_definido_em timestamptz, metodo_definido_por uuid, nfce_chave text, nfce_status text,
      taxa_entrega_centavos integer default 0, desconto_cupom_centavos integer default 0, cashback_usado_centavos integer not null default 0,
      cliente_nome text, entrega_nome text);
    create table public.itens_do_pedido (id uuid primary key default gen_random_uuid(), pedido_id uuid, barraca_id uuid, item_id uuid, nome text,
      quantidade integer not null default 1, preco_centavos_unitario integer not null default 0, removido boolean not null default false);
    create table public.pagamentos_pendentes (id uuid primary key default gen_random_uuid(), pedido_id uuid);
    create table public.clientes_finais (id uuid primary key default gen_random_uuid(), barraca_id uuid not null, nome text not null, telefone text not null,
      rua text not null, numero text not null, bairro text not null, referencia text, origem text, unique (barraca_id, telefone));
    insert into auth.users values ('${DONO}');
    insert into public.barracas (id, nome) values ('${BARRACA}', 'Kawashima');
    insert into public.usuarios_barracas values ('${BARRACA}', '${DONO}', 'dono');
  `)
  for (const m of [
    '20261010110000_estoque_por_item.sql',
    '20261127100000_mcp_gestao.sql',
    '20261127110000_mcp_aprovacao.sql',
    '20261128100000_mcp_propostas_tipos.sql',
    '20261129100000_mcp_cupom_foto_cardapio.sql',
    '20261202100000_mcp_modo_direto.sql',
    '20261206150000_desconto_manual_e_cliente_chegou.sql',
    '20261207100000_mcp_escrita_pedidos.sql',
    '20261207110000_mcp_escrita_cardapio.sql',
    '20261207120000_mcp_escrita_configuracoes.sql',
  ]) {
    await db.exec(sql(m))
  }
  await db.exec(`
    insert into public.mcp_tokens (id, barraca_id, nome, token_hash, prefixo, criado_por) values ('${TOKEN}', '${BARRACA}', 'ChatGPT', 'h1', 'sae_aaaa', '${DONO}');
    insert into public.pedidos (barraca_id, senha, tipo_atendimento, viagem, metodo_pagamento, cliente_nome) values
      ('${BARRACA}', 1, 'retirada', true, 'dinheiro', 'Ana'),
      ('${BARRACA}', 2, 'entrega', true, 'na_entrega', null),
      ('${BARRACA}', 3, 'balcao', false, 'pix', null);
    insert into public.itens_do_pedido (pedido_id, preco_centavos_unitario, quantidade) select id, 1500, 2 from public.pedidos;
  `)
})

after(async () => {
  await db.close()
})

describe('mcp escrita: pedidos e clientes', () => {
  test('cliente chegou: só retirada, só aplica depois de aprovado, repetir não regrava', async () => {
    assert.equal((await criar('chegou', { senha: 3, chegou: true })).estado, 'nao_e_retirada')
    assert.equal((await criar('chegou', { senha: 99, chegou: true })).estado, 'pedido_nao_encontrado')
    const c = await criar('chegou', { senha: 1, chegou: true })
    assert.match(c.resumo as string, /Pedido 1 de .*\(Ana\): marcar que o cliente CHEGOU/)
    assert.equal((await aplicar(c.proposta_id, 'chegou')).estado, 'aguardando_aprovacao')
    await decidir(c.proposta_id)
    assert.equal((await aplicar(c.proposta_id, 'desconto')).estado, 'tipo_incorreto')
    assert.equal((await aplicar(c.proposta_id, 'chegou')).estado, 'ok')
    assert.ok((await pedido(1)).cliente_chegou_em)
    assert.equal((await aplicar(c.proposta_id, 'chegou')).estado, 'ja_aplicada')
  })

  test('desconto: limites, bloqueios e pedido que mudou depois da aprovação', async () => {
    assert.equal((await criar('desconto', { senha: 3, centavos: 3001 })).estado, 'maior_que_itens')
    const c = await criar('desconto', { senha: 3, centavos: 500, motivo: 'cortesia' })
    await decidir(c.proposta_id)
    await db.exec(`update public.itens_do_pedido set quantidade = 3 where pedido_id = (select id from public.pedidos where senha = 3)`)
    assert.equal((await aplicar(c.proposta_id, 'desconto')).estado, 'item_mudou')
    assert.equal((await pedido(3)).desconto_manual_centavos, 0)
    assert.equal((await executar('desconto', { senha: 3, centavos: 500, motivo: 'cortesia' })).estado, 'ok')
    assert.equal((await pedido(3)).desconto_manual_centavos, 500)
    for (const [mudanca, esperado] of [
      [`nfce_status = 'autorizado'`, 'nfce_emitida'],
      [`desconto_cupom_centavos = 100`, 'tem_beneficio'],
      [`comanda_id = gen_random_uuid()`, 'pedido_de_comanda'],
      [`status = 'cancelado'`, 'pedido_cancelado'],
    ]) {
      await db.exec(`update public.pedidos set nfce_status = null, desconto_cupom_centavos = 0, comanda_id = null, status = 'a_fazer' where senha = 3`)
      await db.exec(`update public.pedidos set ${mudanca} where senha = 3`)
      assert.equal((await criar('desconto', { senha: 3, centavos: 100 })).estado, esperado)
    }
    await db.exec(`insert into public.pagamentos_pendentes (pedido_id) select id from public.pedidos where senha = 1`)
    assert.equal((await criar('desconto', { senha: 1, centavos: 100 })).estado, 'pago_online')
  })

  test('pagamento: só "na entrega", nunca troca método definido', async () => {
    assert.equal((await criar('pagamento', { senha: 1, metodo: 'pix' })).estado, 'ja_definido')
    assert.equal((await criar('pagamento', { senha: 2, metodo: 'cheque' })).estado, 'metodo_invalido')
    assert.equal((await executar('pagamento', { senha: 2, metodo: 'vale_refeicao' })).estado, 'ok')
    const p = await pedido(2)
    assert.equal(p.metodo_pagamento, 'vale_refeicao')
    assert.equal(p.metodo_definido_por, DONO)
  })

  test('cliente: cadastra, atualiza só o informado e não guarda os dados depois de aplicar', async () => {
    assert.equal((await criar('cliente', { telefone: '11999998888' })).estado, 'nome_obrigatorio')
    assert.equal((await criar('cliente', { telefone: '12', nome: 'X' })).estado, 'telefone_invalido')
    assert.equal((await executar('cliente', { telefone: '+55 (11) 99999-8888', nome: 'Bia', bairro: 'Centro' })).estado, 'ok')
    assert.equal((await executar('cliente', { telefone: '11999998888', rua: 'Rua A' })).estado, 'ok')
    const c = await um(`select nome, rua, bairro, origem, telefone from public.clientes_finais`)
    assert.deepEqual(c, { nome: 'Bia', rua: 'Rua A', bairro: 'Centro', origem: 'ia', telefone: '11999998888' })
    assert.equal((await criar('cliente', { telefone: '11999998888', nome: 'Bia' })).estado, 'sem_mudanca')
    const guardado = await um(`select count(*)::int as n from public.mcp_propostas p where p.tipo = 'cliente' and p.payload::text like '%999998888%'`)
    assert.equal(guardado.n, 0)
    const auditoria = await um(`select count(*)::int as n from public.mcp_auditoria where argumentos::text like '%999998888%' or resultado like '%999998888%'`)
    assert.equal(auditoria.n, 0)
  })

  test('pendente aparece para o dono com resumo; funções fechadas para anon e authenticated', async () => {
    const c = await criar('chegou', { senha: 1, chegou: false })
    const lista = (await rpc('authenticated', `public.mcp_proposta_listar('${BARRACA}')`)) as unknown as Json[]
    const p = lista.find((x) => x.id === c.proposta_id)!
    assert.equal(p.item_nome, c.resumo)
    assert.equal((p.payload as Json).resumo, c.resumo)
    for (const papel of ['anon', 'authenticated'] as const) {
      await assert.rejects(rpc(papel, 'public.mcp_acao_criar($1, $2, $3::jsonb)', [TOKEN, 'chegou', '{}']), /permission denied/)
    }
  })
})

describe('mcp escrita: cardápio', () => {
  test('categoria: cria, renomeia e não duplica', async () => {
    assert.equal((await executar('categoria', { nome: 'Pratos' })).estado, 'ok')
    assert.equal((await criar('categoria', { nome: 'PRATOS' })).estado, 'categoria_existe')
    assert.equal((await criar('categoria', { nome: 'X', categoria_atual: 'nada' })).estado, 'categoria_nao_encontrada')
    assert.equal((await executar('categoria', { categoria_atual: 'pratos', nome: 'PF' })).estado, 'ok')
    assert.equal((await um(`select string_agg(nome, ',') as n from public.categorias`)).n, 'PF')
  })

  test('item: cria, edita só o informado e invalida proposta velha', async () => {
    assert.equal((await criar('item_criar', { nome: 'Frango', preco_centavos: 0 })).estado, 'preco_invalido')
    assert.equal((await criar('item_criar', { nome: 'Frango', preco_centavos: 2500, categoria: 'Bebidas' })).estado, 'categoria_nao_encontrada')
    assert.equal((await executar('item_criar', { nome: 'Frango', preco_centavos: 2500, categoria: 'pf', descricao: 'Com salada' })).estado, 'ok')
    assert.equal((await criar('item_criar', { nome: 'frango', preco_centavos: 900, categoria: 'PF' })).estado, 'item_existe')
    const item = () => um(`select id, nome, preco_centavos, descricao, ativo, popular, categoria_id from public.itens where preco_centavos = 2500`)
    const id = (await item()).id as string

    const velha = await criar('item_editar', { item_id: id, ativo: false })
    await decidir(velha.proposta_id)
    await db.exec(`update public.itens set nome = 'Frango grelhado' where id = '${id}'`)
    assert.equal((await aplicar(velha.proposta_id, 'item_editar')).estado, 'item_mudou')
    assert.equal((await item()).ativo, true)

    assert.equal((await executar('item_editar', { item_id: id, popular: true, descricao: '', categoria: '' })).estado, 'ok')
    const depois = await item()
    assert.deepEqual([depois.nome, depois.popular, depois.descricao, depois.categoria_id, depois.ativo], ['Frango grelhado', true, null, null, true])
    assert.equal((await criar('item_editar', { item_id: id, popular: true })).estado, 'sem_mudanca')
    assert.equal((await criar('item_editar', { item_id: 'x', popular: true })).estado, 'item_nao_encontrado')
  })

  test('não ativa item sem preço', async () => {
    const r = await um(`insert into public.itens (barraca_id, nome, ativo) values ('${BARRACA}', 'Exemplo', false) returning id`)
    assert.equal((await criar('item_editar', { item_id: r.id, ativo: true })).estado, 'sem_preco')
  })
})

describe('mcp escrita: configurações', () => {
  const ler = () => rpc('service_role', 'public.mcp_configuracoes($1)', [TOKEN])

  test('taxa padrão, bairro, modos e horário gravam só depois de aprovados e aparecem na leitura', async () => {
    assert.equal((await executar('taxa_entrega', { habilitada: true, valor_centavos: 700 })).estado, 'ok')
    assert.equal((await criar('taxa_entrega', { valor_centavos: 700 })).estado, 'sem_mudanca')
    assert.equal((await criar('taxa_bairro', { bairro: 'Centro' })).estado, 'valor_obrigatorio')
    assert.equal((await executar('taxa_bairro', { bairro: 'Centro', valor_centavos: 500 })).estado, 'ok')
    assert.equal((await executar('taxa_bairro', { bairro: ' CENTRO ', ativo: false })).estado, 'ok')
    assert.equal((await criar('modos', { modos: [] })).estado, 'modos_invalidos')
    assert.equal((await criar('modos', { modos: ['drive'] })).estado, 'modos_invalidos')
    assert.equal((await executar('modos', { modos: ['entrega', 'retirada'] })).estado, 'ok')
    assert.equal((await criar('horario', { dias: [1], aberto: true, abertura: '25:00', fechamento: '14:00' })).estado, 'hora_invalida')
    assert.equal((await criar('horario', { dias: [7], aberto: false })).estado, 'dados_invalidos')
    assert.equal((await executar('horario', { dias: [1, 2], aberto: true, abertura: '11:00', fechamento: '14:30' })).estado, 'ok')
    assert.equal((await executar('horario', { dias: [2], aberto: false })).estado, 'ok')
    const c = await ler()
    assert.deepEqual(c.modos_atendimento, ['retirada', 'entrega'])
    assert.deepEqual(c.taxa_entrega, { habilitada: true, valor_centavos: 700, editavel_no_pedido: true, bairro_nao_listado: 'taxa_padrao' })
    assert.deepEqual(c.bairros, [{ bairro: 'Centro', valor_centavos: 500, ativo: false }])
    assert.deepEqual(c.horarios, [
      { dia: 1, aberto: true, abertura: '11:00', fechamento: '14:30' },
      { dia: 2, aberto: false, abertura: null, fechamento: null },
    ])
  })

  test('cupom: liga, avisa que a barraca está com cupons desligados e não liga vencido', async () => {
    await db.exec(`insert into public.cupons (barraca_id, codigo, tipo, valor, fim_em) values
      ('${BARRACA}', 'DEZ', 'percentual', 10, null), ('${BARRACA}', 'VELHO', 'fixo', 500, now() - interval '1 day')`)
    assert.equal((await criar('cupom_ligar', { codigo: 'velho', ativo: true })).estado, 'cupom_vencido')
    const c = await criar('cupom_ligar', { codigo: 'dez', ativo: true })
    assert.match(c.resumo as string, /LIGAR o cupom DEZ \(10% de desconto\)\. Atenção/)
    await decidir(c.proposta_id)
    assert.equal((await aplicar(c.proposta_id, 'cupom_ligar')).estado, 'ok')
    assert.equal((await um(`select ativo from public.cupons where codigo = 'DEZ'`)).ativo, true)
  })
})
