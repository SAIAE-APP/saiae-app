// Vale alimentação / vale refeição no balcão: migration (texto + CHECK no PGlite), mapa NFC-e e relatório. Rodar: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { FORMA_PAGAMENTO_POR_METODO } from '../supabase/functions/emitir-nfce/handler.ts'
import { calcularEstimativaLiquida } from '../src/lib/relatorio.ts'
import { metodosOferecidos } from '../src/lib/metodoPagamento.ts'
import type { PedidoComItens } from '../src/types/database.ts'

const sql = readFileSync(new URL('../supabase/migrations/20261206130000_vale_alimentacao_refeicao.sql', import.meta.url), 'utf8')

describe('migration vale alimentação/refeição', () => {
  test('toda lista de método do SQL inclui os dois vales (nenhuma lista antiga sobrou)', () => {
    assert.doesNotMatch(sql, /array\['dinheiro', 'debito', 'credito', 'pix'\]/)
    for (const fn of ['entregador_confirmar', 'definir_metodo_pagamento', 'corrigir_metodo_pagamento', 'fechar_comanda', 'onboarding_salvar_passo']) {
      assert.ok(sql.includes(`create or replace function public.${fn}(`), fn)
    }
    assert.equal((sql.match(/'vale_alimentacao', 'vale_refeicao'/g) ?? []).length, 6) // CHECK + 5 funções
  })

  test('mantém a trava de NFC-e na correção e o grant só para authenticated', () => {
    assert.match(sql, /'nfce_emitida'/)
    assert.match(sql, /grant execute on function public\.fechar_comanda\(uuid, text, boolean\) to authenticated;/)
  })

  test('CHECK aceita os vales, recusa método desconhecido; colunas de taxa nascem em 0 e limitadas', async () => {
    const db = new PGlite()
    await db.exec(`create table public.pedidos (id int, metodo_pagamento text);
      create table public.barracas (id int);`)
    // só as 3 primeiras instruções (CHECK + colunas): as funções dependem do schema inteiro.
    const trecho = sql.slice(sql.indexOf('alter table public.pedidos drop'), sql.indexOf('create or replace function'))
    await db.exec(trecho)
    await db.exec(trecho) // idempotente
    for (const m of ['vale_alimentacao', 'vale_refeicao', 'pix', 'gratis']) {
      await db.query('insert into public.pedidos values (1, $1)', [m])
    }
    await assert.rejects(db.query("insert into public.pedidos values (1, 'vale_combustivel')"))
    await db.exec('insert into public.barracas values (1)')
    const r = await db.query<{ a: number; b: number }>('select taxa_vale_alimentacao_bps a, taxa_vale_refeicao_bps b from public.barracas')
    assert.deepEqual(r.rows[0], { a: 0, b: 0 })
    await assert.rejects(db.exec('update public.barracas set taxa_vale_refeicao_bps = 5001'))
    await db.close()
  })
})

describe('NFC-e', () => {
  test('tPag: vale alimentação = 10, vale refeição = 11; os de sempre não mudam', () => {
    assert.deepEqual(FORMA_PAGAMENTO_POR_METODO, {
      dinheiro: '01', credito: '03', debito: '04', pix: '17', vale_alimentacao: '10', vale_refeicao: '11',
    })
  })
})

describe('relatório e opt-in', () => {
  const pedido = (metodo: string, centavos: number) =>
    ({ status: 'entregue', metodo_pagamento: metodo, itens_do_pedido: [{ removido: false, preco_centavos_unitario: centavos, quantidade: 1 }] }) as unknown as PedidoComItens

  test('taxa do vale entra no líquido; sem nenhuma taxa configurada continua nulo', () => {
    const peds = [pedido('vale_refeicao', 10000), pedido('vale_alimentacao', 10000), pedido('pix', 5000)]
    assert.equal(calcularEstimativaLiquida(peds, null, null), null)
    const r = calcularEstimativaLiquida(peds, null, null, 500, 600)!
    const por = Object.fromEntries(r.detalhamento.map((d) => [d.metodo, d.totalLiquido]))
    assert.equal(por.vale_alimentacao, 9500)
    assert.equal(por.vale_refeicao, 9400)
    assert.equal(por.pix, 5000)
  })

  test('vales só aparecem para a barraca que ligou', () => {
    assert.deepEqual(metodosOferecidos(undefined).map((m) => m.chave), ['dinheiro', 'debito', 'credito', 'pix'])
    assert.deepEqual(metodosOferecidos(['dinheiro', 'vale_refeicao']).map((m) => m.chave), ['dinheiro', 'debito', 'credito', 'pix', 'vale_refeicao'])
  })
})
