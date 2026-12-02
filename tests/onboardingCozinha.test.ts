// Passo 8a do assistente: "Sua barraca tem cozinha?" antes dos modos (8b). Rodar: npm test
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import { OPCOES_COZINHA, ordemDoAssistente } from '../src/lib/onboardingConfig.ts'

const ler = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const pagina = ler('src/pages/Configurar.tsx')
const api = ler('src/lib/onboardingApi.ts')

describe('passo da cozinha (8a)', () => {
  test('OPCOES_COZINHA tem os dois valores com os textos exatos', () => {
    assert.deepEqual(OPCOES_COZINHA.map((o) => o.valor), [true, false])
    assert.equal(OPCOES_COZINHA[0].titulo, 'Tenho cozinha')
    assert.equal(OPCOES_COZINHA[0].descricao, 'O pedido passa pela tela Cozinha (A fazer, depois Pronto) e a Chamada chama a senha.')
    assert.equal(OPCOES_COZINHA[1].titulo, 'Não tenho cozinha')
    assert.equal(OPCOES_COZINHA[1].descricao, 'O pedido sai direto para o Histórico e as telas Cozinha e Chamada somem do app.')
  })
  test('Configurar.tsx usa PassoCozinha e salvarCozinha', () => {
    assert.match(pagina, /PassoCozinha/)
    assert.match(pagina, /salvarCozinha\(/)
  })
  test('pula o 8a quando a coluna usa_cozinha não existe', () => {
    assert.match(pagina, /barraca\.usa_cozinha !== undefined && !cozinhaRespondida/)
  })
  test('salvarCozinha grava usa_cozinha em barracas', () => {
    assert.match(api, /export (const|async function) salvarCozinha/)
    assert.match(api, /\.from\('barracas'\)[\s\S]*?usa_cozinha/)
  })
  test('não renumera os passos', () => {
    assert.deepEqual(ordemDoAssistente(true), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  })
  test('TelaFinal diz "Preparando seu app"', () => {
    assert.doesNotMatch(pagina, /Preparando a cozinha/)
    assert.match(pagina, /Preparando seu app/)
  })
})
