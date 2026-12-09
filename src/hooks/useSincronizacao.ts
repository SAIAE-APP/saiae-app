import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { bancoSemRecurso } from '../lib/semMigration'
import { registrarErroApp } from '../lib/erroApp'
import {
  descartarParaFalhas,
  incrementarRecusa,
  incrementarTentativa,
  emitirPedidoCriadoLocal,
  listarPendentes,
  marcarConcluida,
  notificarCriacaoPedido,
  ouvirMudancaFila,
} from '../lib/fila'
import type { OperacaoPendente } from '../lib/fila'
import { EVENTO_CLIENTE_NAO_SALVO, enfileirar } from '../lib/fila'
import { processarOperacoes } from '../lib/filaProcessamento'
import { salvarClienteComReenvio } from '../lib/salvarClienteComReenvio'
import { salvarClienteFinal } from '../lib/clientesFinais'
import type { DadosEntrega } from '../lib/entrega'
import { desfechoDefinirMetodo } from '../lib/definirMetodoFila'
import { desfechoFecharComanda } from '../lib/fecharComandaFila'

const ATRASO_INICIAL_MS = 1000
const ATRASO_MAXIMO_MS = 30000
/** Tentativas de salvar o cadastro de um cliente antes de desistir (com o atraso máximo, ~10 min). */
const MAX_TENTATIVAS_CLIENTE = 20

/** A operação não pode ser enviada AGORA por causa de algo que só o servidor
 * resolve (ex.: banco sem a criar_pedido v6), mas não tem nada a ver com as
 * outras operações da fila. Fica na fila e é reenviada com backoff, sem
 * travar as que vêm depois. */
class OperacaoAdiadaError extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'OperacaoAdiadaError'
  }
}

/** Payload com endereço de entrega ou taxa > 0 só vale na criar_pedido v6. */
function pedidoPrecisaDaV6(payload: Record<string, unknown>): boolean {
  const taxa = payload.p_taxa_entrega_centavos
  return payload.p_entrega != null || (typeof taxa === 'number' && taxa > 0)
}

/** Guarda o cliente de um pedido de Entrega no cadastro da barraca. Roda depois
 * do pedido já confirmado, em segundo plano: falha (rede, tabela ainda sem
 * migration) só vai pro console e nunca atrapalha a fila. O upsert por
 * barraca+telefone é idempotente, então reenvio não duplica. */
function salvarClienteDoPedido(payload: Record<string, unknown>) {
  const entrega = payload.p_entrega as DadosEntrega | null | undefined
  const barracaId = payload.p_barraca_id
  if (!entrega || typeof barracaId !== 'string') return
  // Falhou: o operador é avisado e o salvamento vira uma operação da fila (reenvia sozinha, sem travar os pedidos).
  void salvarClienteComReenvio({
    salvar: () => salvarClienteFinal(barracaId, entrega),
    enfileirar: () => enfileirar('salvar_cliente', { p_barraca_id: barracaId, p_entrega: entrega }),
    avisar: () => window.dispatchEvent(new Event(EVENTO_CLIENTE_NAO_SALVO)),
  })
}

async function executarOperacao(op: OperacaoPendente): Promise<void> {
  switch (op.tipo) {
    case 'criar_pedido': {
      // Desconto manual e "cliente está aqui" viajam no payload da fila, mas NÃO são argumentos do criar_pedido: saem antes
      // da chamada e são gravados depois.
      const { desconto_manual: descontoManual, cliente_chegou: clienteChegou, ...argsRpc } = op.payload as Record<string, unknown> & {
        desconto_manual?: { centavos: number; motivo: string | null }
        cliente_chegou?: boolean
      }
      let payload: Record<string, unknown> = argsRpc
      let { data, error } = await supabase.rpc('criar_pedido', payload).single()
      // Banco ainda sem a v8 (p_cliente_telefone): reenvia sem o telefone. Ele só serve
      // pra avisar "pronto" (opcional), então o pedido entra normalmente.
      if (error?.code === 'PGRST202' && 'p_cliente_telefone' in payload) {
        const { p_cliente_telefone: _semTelefone, ...semTelefone } = payload
        void _semTelefone
        payload = semTelefone
        ;({ data, error } = await supabase.rpc('criar_pedido', payload).single())
      }
      // Banco ainda sem a v7 (p_cliente_nome): reenvia sem o nome. O nome é
      // opcional, então o pedido entra normalmente e a fila não trava (na
      // Entrega o nome continua indo em p_entrega).
      if (error?.code === 'PGRST202' && 'p_cliente_nome' in payload) {
        const { p_cliente_nome: _semNome, ...semNome } = payload
        void _semNome
        payload = semNome
        ;({ data, error } = await supabase.rpc('criar_pedido', payload).single())
      }
      // PGRST202 = função não existe com esses argumentos. Com o app novo
      // publicado antes da migration de modos_atendimento, o banco ainda só
      // conhece criar_pedido de 7 args; sem esta volta, o pedido novo falharia
      // pra sempre e (por causa do break abaixo) travaria toda a fila atrás
      // dele. Reenvia sem o campo novo: o pedido entra com tipo_atendimento
      // NULL, e o app deriva de mesa/viagem (tipoDoPedido).
      if (error?.code === 'PGRST202' && 'p_tipo_atendimento' in payload) {
        // Pedido com dados de entrega ou taxa NÃO cai pra assinatura antiga:
        // entraria no banco sem endereço e sem taxa. Fica adiado na fila (a
        // fila reenvia sozinha depois que a migration da v6 entrar) e NÃO
        // trava os pedidos seguintes, que não dependem dele.
        if (pedidoPrecisaDaV6(payload)) {
          throw new OperacaoAdiadaError(
            'Pedido de Entrega aguardando a atualização do servidor (criar_pedido v6)',
          )
        } else {
          const {
            p_tipo_atendimento: _semTipo,
            p_entrega: _semEntrega,
            p_taxa_entrega_centavos: _semTaxa,
            ...payloadAntigo
          } = payload
          void _semTipo
          void _semEntrega
          void _semTaxa
          ;({ data, error } = await supabase.rpc('criar_pedido', payloadAntigo).single())
        }
      }
      if (error) throw error
      const resultado = data as { pedido_id: string; senha: number }
      // Idempotente: se falhar aqui a operação inteira volta para a fila e o criar_pedido devolve o mesmo pedido (client_uuid).
      const depois = {
        ...(descontoManual && descontoManual.centavos > 0
          ? { desconto_manual_centavos: descontoManual.centavos, desconto_manual_motivo: descontoManual.motivo }
          : {}),
        ...(clienteChegou ? { cliente_chegou_em: op.criadoEm } : {}),
      }
      if (Object.keys(depois).length > 0) {
        const { error: erroDepois } = await supabase.from('pedidos').update(depois).eq('id', resultado.pedido_id)
        if (erroDepois) throw erroDepois
      }
      salvarClienteDoPedido(op.payload)
      notificarCriacaoPedido(op.id, { pedidoId: resultado.pedido_id, senha: resultado.senha })
      emitirPedidoCriadoLocal({
        idOperacao: op.id,
        pedidoId: resultado.pedido_id,
        senha: resultado.senha,
        payload: op.payload,
        enviadoEm: op.criadoEm,
      })
      return
    }

    case 'definir_metodo': {
      // "Pagar depois": forma de pagamento escolhida ao tocar Entregue. Idempotente no servidor (repetir o mesmo método
      // é ok; método já definido por outro lugar nunca é sobrescrito). Banco sem a RPC: adiada, sem travar a fila.
      const { pedido_id, metodo } = op.payload as { pedido_id: string; metodo: string }
      const { data, error } = await supabase.rpc('definir_metodo_pagamento', { p_pedido_id: pedido_id, p_metodo: metodo })
      const desfecho = desfechoDefinirMetodo(error, data as { estado?: string } | null)
      if (desfecho === 'concluida') return
      if (desfecho === 'adiar') throw new OperacaoAdiadaError('Forma de pagamento aguardando o servidor (definir_metodo_pagamento)')
      throw error ?? new Error('definir_metodo_pagamento não confirmou')
    }

    case 'fechar_comanda': {
      // Comanda aberta da Mesa: forma de pagamento + taxa de serviço (calculada no servidor). Idempotente: reenviar com
      // o mesmo método devolve ok. Banco sem a RPC: adiada, sem travar a fila. Estado sem solução sai da fila com aviso.
      const { comanda_id, metodo, cobrar_taxa_servico } = op.payload as {
        comanda_id: string
        metodo: string | null // null = comanda vazia (sem rodada ativa), encerrada sem cobrança
        cobrar_taxa_servico: boolean
      }
      const { data, error } = await supabase.rpc('fechar_comanda', {
        p_comanda_id: comanda_id,
        p_metodo: metodo,
        p_cobrar_taxa_servico: cobrar_taxa_servico,
      })
      const resposta = data as { estado?: string } | null
      const desfecho = desfechoFecharComanda(error, resposta)
      if (desfecho === 'concluida') return
      if (desfecho === 'adiar') throw new OperacaoAdiadaError('Fechamento da comanda aguardando o servidor (fechar_comanda)')
      if (desfecho === 'falha') {
        registrarErroApp('sync', new Error(`fechar_comanda ${comanda_id}: ${resposta?.estado}`))
        return
      }
      throw error ?? new Error('fechar_comanda não confirmou')
    }

    case 'salvar_cliente': {
      const entrega = op.payload.p_entrega as DadosEntrega | null | undefined
      const barracaId = op.payload.p_barraca_id
      if (!entrega || typeof barracaId !== 'string') return
      // Dado que o banco nunca aceita (ex.: telefone inválido) não fica na fila para sempre.
      if (op.tentativas >= MAX_TENTATIVAS_CLIENTE) {
        console.warn('[sincronizacao] cliente final descartado depois de várias tentativas')
        return
      }
      try {
        await salvarClienteFinal(barracaId, entrega)
      } catch (erro) {
        // Reenvia com backoff SEM travar os pedidos que vêm depois (o cadastro nunca pode atrasar a cozinha).
        console.warn('[sincronizacao] cliente final ainda não salvo', erro)
        throw new OperacaoAdiadaError('Cadastro do cliente aguardando para ser salvo')
      }
      return
    }

    case 'registrar_contato': {
      // Contato de balcão que aceitou promoções (RPC registrar_contato_marketing). Como o salvar_cliente, nunca trava a fila.
      if (op.tentativas >= MAX_TENTATIVAS_CLIENTE) {
        console.warn('[sincronizacao] contato de promoções descartado depois de várias tentativas')
        return
      }
      const { data, error } = await supabase.rpc('registrar_contato_marketing', op.payload)
      if (error) {
        if (bancoSemRecurso(error)) return
        throw new OperacaoAdiadaError('Contato do cliente aguardando para ser salvo')
      }
      const estado = (data as { estado?: string } | null)?.estado
      if (estado === 'ok' || estado === 'modulo_desligado' || estado === 'dados_invalidos' || estado === 'sem_acesso') return
      throw new OperacaoAdiadaError('Contato do cliente aguardando para ser salvo')
    }

    case 'mudar_status': {
      const { pedido_id, ...campos } = op.payload as { pedido_id: string }
      const { error } = await supabase.from('pedidos').update(campos).eq('id', pedido_id)
      if (error) throw error
      return
    }

    case 'remover_item': {
      const { item_id, ...campos } = op.payload as { item_id: string }
      const { error } = await supabase.from('itens_do_pedido').update(campos).eq('id', item_id)
      if (error) throw error
      return
    }

    case 'marcar_entregue': {
      const { item_id, ...campos } = op.payload as { item_id: string }
      const { error } = await supabase.from('itens_do_pedido').update(campos).eq('id', item_id)
      if (error) throw error
      return
    }
  }
}

export function useSincronizacao() {
  const [pendentes, setPendentes] = useState(0)
  const [sincronizando, setSincronizando] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)

  const processandoRef = useRef(false)
  const atrasoRef = useRef(ATRASO_INICIAL_MS)
  const timerRef = useRef<number | null>(null)
  const canceladoRef = useRef(false)

  useEffect(() => {
    canceladoRef.current = false

    async function atualizarContagem() {
      const lista = await listarPendentes()
      if (!canceladoRef.current) setPendentes(lista.length)
    }

    function limparTimer() {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    function agendarProximaTentativa() {
      if (timerRef.current !== null) return
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        processarFila()
      }, atrasoRef.current)
      atrasoRef.current = Math.min(atrasoRef.current * 2, ATRASO_MAXIMO_MS)
    }

    async function processarFila() {
      if (processandoRef.current || !navigator.onLine) {
        await atualizarContagem()
        return
      }

      processandoRef.current = true
      setSincronizando(true)

      const lista = await listarPendentes()
      let falhou: boolean
      try {
        ;({ falhou } = await processarOperacoes(lista, {
          online: () => navigator.onLine,
          executar: executarOperacao,
          concluir: marcarConcluida,
          contarTentativa: incrementarTentativa,
          contarRecusa: incrementarRecusa,
          descartar: async (op, motivo) => {
            await descartarParaFalhas(op, motivo)
            registrarErroApp('sync', new Error(`${op.tipo} ${op.id} saiu da fila: ${motivo}`))
          },
          adiada: (erro) => erro instanceof OperacaoAdiadaError,
          aoFalhar: (op, erro) => {
            console.error(`[sincronizacao] falha em ${op.tipo} (tentativa ${op.tentativas + 1})`, erro)
            // Sem internet a falha é esperada (a fila segue sozinha): só conta quando estava online.
            if (navigator.onLine && !(erro instanceof OperacaoAdiadaError)) registrarErroApp('sync', erro)
          },
        }))
      } catch (erro) {
        // IndexedDB falhou no meio: não deixa a fila "ocupada" para sempre.
        console.error('[sincronizacao] fila interrompida', erro)
        falhou = true
      }

      // Operação criada DURANTE esta rodada (ex.: cliente que não salvou) não estava na lista lida no começo:
      // sem isto ninguém tentaria de novo até outro evento da fila.
      if (!falhou && (await listarPendentes()).length > 0) falhou = true

      await atualizarContagem()
      processandoRef.current = false
      setSincronizando(false)

      if (falhou) {
        agendarProximaTentativa()
      } else {
        atrasoRef.current = ATRASO_INICIAL_MS
      }
    }

    function aoFicarOnline() {
      setOnline(true)
      atrasoRef.current = ATRASO_INICIAL_MS
      limparTimer()
      processarFila()
    }

    function aoFicarOffline() {
      setOnline(false)
    }

    window.addEventListener('online', aoFicarOnline)
    window.addEventListener('offline', aoFicarOffline)
    const pararDeOuvirFila = ouvirMudancaFila(processarFila)

    atualizarContagem()
    processarFila()

    return () => {
      canceladoRef.current = true
      window.removeEventListener('online', aoFicarOnline)
      window.removeEventListener('offline', aoFicarOffline)
      pararDeOuvirFila()
      limparTimer()
    }
  }, [])

  return { pendentes, sincronizando, online }
}
