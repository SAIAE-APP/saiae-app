import { test } from 'node:test'
import assert from 'node:assert/strict'
import { enviarViaSerial, type SerialWeb, type PortaSerial } from '../src/lib/impressoraWeb.ts'

function portaFalsa(registro: string[], falhaAoAbrir = false): PortaSerial {
  return {
    async open() {
      if (falhaAoAbrir) throw new Error('ocupada')
      registro.push('open')
    },
    async close() {
      registro.push('close')
    },
    async forget() {
      registro.push('forget')
    },
    writable: new WritableStream<Uint8Array>({
      write(bytes) {
        registro.push(`write:${bytes.join(',')}`)
      },
    }),
  }
}

test('usa a porta lembrada sem abrir o seletor', async () => {
  const registro: string[] = []
  const serial: SerialWeb = {
    getPorts: async () => [portaFalsa(registro)],
    requestPort: async () => assert.fail('não devia pedir porta'),
  }
  assert.equal(await enviarViaSerial(serial, new Uint8Array([1, 2])), 'lembrada')
  assert.deepEqual(registro, ['open', 'write:1,2', 'close'])
})

test('sem porta lembrada, pede para o operador escolher', async () => {
  const registro: string[] = []
  const serial: SerialWeb = { getPorts: async () => [], requestPort: async () => portaFalsa(registro) }
  assert.equal(await enviarViaSerial(serial, new Uint8Array([3])), 'escolhida')
})

test('falha esquece a porta, para o próximo toque escolher de novo', async () => {
  const registro: string[] = []
  const serial: SerialWeb = {
    getPorts: async () => [portaFalsa(registro, true)],
    requestPort: async () => assert.fail('não devia pedir porta'),
  }
  await assert.rejects(enviarViaSerial(serial, new Uint8Array([1])), /ocupada/)
  assert.deepEqual(registro, ['forget'])
})
