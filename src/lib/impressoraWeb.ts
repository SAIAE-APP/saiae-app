// Teste de impressão pelo navegador (Web Serial sobre Bluetooth clássico/SPP).
// Só o botão de teste usa isto: a impressão automática e os botões de comanda
// continuam exclusivos do app Android até a validação em aparelho.

/** Subconjunto da Web Serial usado aqui (o lib.dom do TypeScript não a declara). */
export type PortaSerial = {
  open(opcoes: { baudRate: number }): Promise<void>
  close(): Promise<void>
  forget?(): Promise<void>
  writable: WritableStream<Uint8Array> | null
}

export type SerialWeb = {
  getPorts(): Promise<PortaSerial[]>
  requestPort(): Promise<PortaSerial>
}

export function serialDoNavegador(): SerialWeb | null {
  if (typeof navigator === 'undefined') return null
  return (navigator as Navigator & { serial?: SerialWeb }).serial ?? null
}

/** Envia os bytes para a porta já autorizada ou pede uma (exige toque do operador).
 * Devolve qual dos dois caminhos foi usado, que é o que o teste em aparelho precisa saber. */
export async function enviarViaSerial(serial: SerialWeb, bytes: Uint8Array): Promise<'lembrada' | 'escolhida'> {
  const [lembrada] = await serial.getPorts()
  const porta = lembrada ?? (await serial.requestPort())
  try {
    // Bluetooth ignora a velocidade, mas o campo é obrigatório.
    await porta.open({ baudRate: 9600 })
    try {
      const escritor = porta.writable!.getWriter()
      await escritor.write(bytes)
      await escritor.close()
      escritor.releaseLock()
    } finally {
      await porta.close()
    }
  } catch (erro) {
    // Porta errada ou impressora trocada: o próximo toque abre o seletor de novo.
    await porta.forget?.()
    throw erro
  }
  return lembrada ? 'lembrada' : 'escolhida'
}
