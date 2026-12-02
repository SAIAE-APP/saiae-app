import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const sql = readFileSync('supabase/migrations/20261201100000_onboarding_backfill_barracas_antigas.sql', 'utf8')

test('backfill preenche só barracas antigas sem etapa, com janela de 1 hora', () => {
  assert.match(sql, /update public\.barracas\s+set onboarding_concluido_em = criada_em\s+where onboarding_concluido_em is null\s+and onboarding_etapa = 0\s+and criada_em < now\(\) - interval '1 hour';/)
  assert.doesNotMatch(sql, /\b(delete|drop|alter)\b/i)
})
