import { calcularOpcoesVendidas, type OpcaoVendida } from '../lib/opcoesRelatorio'
import { calcularDescontosCupom, type DescontosCupom } from '../lib/descontosCupom'
import { calcularDescontosManuais, type DescontosManuais } from '../lib/descontoManual'
import { calcularCashbackUsado, type CashbackUsado } from '../lib/descontosCashback'
import type { ResumoCashback } from '../lib/cashbackResumo'
import { carregarResumoCashback } from '../lib/cashbackResumoDados'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import {
  aReceberDasMesas,
  calcularDivisaoPorConsumo,
  calcularDivisaoPorMetodo,
  calcularEstimativaLiquida,
  calcularIntervalosRelatorio,
  calcularMaisVendidos,
  
  calcularPontosAtencao,
  calcularRitmoDoDia,
  agregarProdutosIsolados,
  calcularSeriePorDia,
  calcularSeriePorHora,
  calcularTotalBruto,
  calcularTotalItensVendidos,
  janelaDoIntervalo,
  somarTaxasServico,
} from '../lib/relatorio'
import type { TaxasServico } from '../lib/relatorio'
import { buscarComandasFechadas } from '../lib/comandasPeriodo'
import { comandaAbertaLigada } from '../lib/comandaAberta'
import type {
  DivisaoMetodo,
  DivisaoPorConsumo,
  EstimativaLiquida,
  FiltroRelatorio,
  IntervaloData,
  ItemMaisVendido,

  MetodoOuNaoInformado,
  PontoSerie,
  PontosAtencao,
  RitmoDoDia,
} from '../lib/relatorio'
import type { Barraca, PedidoComItens } from '../types/database'

export type { FiltroRelatorio, TipoFiltroRelatorio } from '../lib/relatorio'

export type AgregadosRelatorio = {
  pedidos: PedidoComItens[]
  totalBruto: number
  /** Mesas abertas ainda não pagas: subconjunto de `totalBruto` (já incluído nele; não somar de novo). */
  aReceberMesas: { valorCentavos: number; mesas: number }
  quantidadePedidos: number
  divisaoPorMetodo: Record<MetodoOuNaoInformado, DivisaoMetodo>
  divisaoPorConsumo: DivisaoPorConsumo
  estimativaLiquida: EstimativaLiquida | null
  pontosAtencao: PontosAtencao
  maisVendidos: ItemMaisVendido[]
  opcoesVendidas: OpcaoVendida[]
  descontosCupom: DescontosCupom
  descontosManuais: DescontosManuais
  /** Saldo de cashback usado nos pedidos do período (À PARTE dos itens, como o cupom). */
  cashbackUsado: CashbackUsado
  /** Resumo do razão (`cashback_resumo`); null = banco sem a função, sem acesso ou falha (nunca derruba o relatório). */
  cashbackResumo: ResumoCashback | null
  /** Taxa de serviço das comandas fechadas no período: À PARTE, nunca somada a `totalBruto`. */
  taxaServico: TaxasServico
  ritmoDoDia: RitmoDoDia
  serieTemporal: { granularidade: 'dia' | 'hora'; pontos: PontoSerie[] }
  itensVendidos: number
}

export type AgregadoProdutoIsolado = {
  totalIsolado: number
  unidadesVendidas: number
  serieTemporal: { granularidade: 'dia' | 'hora'; pontos: PontoSerie[] }
}

export async function buscarPedidosDoPeriodo(
  barracaId: string,
  inicio: string,
  fim: string,
): Promise<PedidoComItens[]> {
  const { data, error } = await supabase
    .from('pedidos')
    .select('*, itens_do_pedido(*)')
    .eq('barraca_id', barracaId)
    .gte('data_operacao', inicio)
    .lte('data_operacao', fim)

  if (error) throw error
  return (data ?? []) as PedidoComItens[]
}

/**
 * !inner + filtro no campo embutido faz o PostgREST filtrar tanto os
 * pedidos (so os que tem o item) quanto o array itens_do_pedido aninhado
 * (so a linha do item filtrado) — mas o filtro client-side em
 * agregarProdutoIsolado continua conferindo isso, sem depender só desse
 * comportamento do embed.
 */
async function buscarPedidosComItens(
  barracaId: string,
  itemIds: readonly string[],
  inicio: string,
  fim: string,
): Promise<PedidoComItens[]> {
  const { data, error } = await supabase
    .from('pedidos')
    .select('*, itens_do_pedido!inner(*)')
    .eq('barraca_id', barracaId)
    .in('itens_do_pedido.item_id', itemIds as string[])
    .gte('data_operacao', inicio)
    .lte('data_operacao', fim)

  if (error) throw error
  return (data ?? []) as PedidoComItens[]
}

async function buscarCatalogoPrecos(barracaId: string): Promise<Map<string, number>> {
  const { data, error } = await supabase
    .from('itens')
    .select('id, preco_centavos')
    .eq('barraca_id', barracaId)

  if (error) throw error
  return new Map(
    (data ?? []).map((item) => [item.id as string, item.preco_centavos as number]),
  )
}

function agregar(
  pedidos: PedidoComItens[],
  catalogoPrecos: Map<string, number>,
  taxaDebitoBps: number | null,
  taxaCreditoBps: number | null,
  taxaValeAlimentacaoBps: number | null,
  taxaValeRefeicaoBps: number | null,
  intervalo: IntervaloData,
  taxaServico: TaxasServico,
  cashbackResumo: ResumoCashback | null,
): AgregadosRelatorio {
  const serieTemporal: AgregadosRelatorio['serieTemporal'] =
    intervalo.inicio === intervalo.fim
      ? { granularidade: 'hora', pontos: calcularSeriePorHora(pedidos) }
      : { granularidade: 'dia', pontos: calcularSeriePorDia(pedidos, intervalo.inicio, intervalo.fim) }

  return {
    pedidos,
    totalBruto: calcularTotalBruto(pedidos),
    aReceberMesas: aReceberDasMesas(pedidos),
    quantidadePedidos: pedidos.filter((p) => p.status !== 'cancelado').length,
    divisaoPorMetodo: calcularDivisaoPorMetodo(pedidos),
    divisaoPorConsumo: calcularDivisaoPorConsumo(pedidos),
    estimativaLiquida: calcularEstimativaLiquida(pedidos, taxaDebitoBps, taxaCreditoBps, taxaValeAlimentacaoBps, taxaValeRefeicaoBps),
    pontosAtencao: calcularPontosAtencao(pedidos, catalogoPrecos),
    maisVendidos: calcularMaisVendidos(pedidos),
    opcoesVendidas: calcularOpcoesVendidas(pedidos),
    descontosCupom: calcularDescontosCupom(pedidos),
    descontosManuais: calcularDescontosManuais(pedidos),
    cashbackUsado: calcularCashbackUsado(pedidos),
    cashbackResumo,
    taxaServico,
    ritmoDoDia: calcularRitmoDoDia(pedidos),
    serieTemporal,
    itensVendidos: calcularTotalItensVendidos(pedidos),
  }
}

export type ResultadoRelatorio =
  | {
      modo: 'completo'
      atual: AgregadosRelatorio | null
      comparacao: AgregadosRelatorio | null
      carregando: boolean
      erro: string | null
    }
  | {
      modo: 'produto_isolado'
      atual: AgregadoProdutoIsolado | null
      comparacao: AgregadoProdutoIsolado | null
      carregando: boolean
      erro: string | null
    }

const SEM_TAXA_SERVICO: TaxasServico = { totalCentavos: 0, porMetodo: {} }

/** Consulta as comandas fechadas só quando o interruptor da barraca está ligado ou o período já tem pedido
 * de comanda (barraca que desligou depois continua vendo a taxa do que já fechou). Fora disso: nenhuma consulta. */
async function buscarTaxaServico(
  barracaId: string,
  ligada: boolean,
  pedidos: PedidoComItens[],
  intervalo: IntervaloData,
): Promise<TaxasServico> {
  if (!ligada && !pedidos.some((p) => p.comanda_id)) return SEM_TAXA_SERVICO
  const { de, ate } = janelaDoIntervalo(intervalo)
  return somarTaxasServico(await buscarComandasFechadas(barracaId, de, ate), de, ate)
}

export function useRelatorio(
  barraca: Barraca,
  filtro: FiltroRelatorio,
  itensFiltradosIds?: readonly string[],
): ResultadoRelatorio {
  // chave estável: o chamador pode passar um array novo a cada render
  const idsChave = itensFiltradosIds?.join(',') ?? ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const idsSet = useMemo<ReadonlySet<string>>(() => new Set(itensFiltradosIds ?? []), [idsChave])
  const filtrandoProdutos = idsSet.size > 0

  const [pedidosAtuais, setPedidosAtuais] = useState<PedidoComItens[] | null>(null)
  const [pedidosComparacao, setPedidosComparacao] = useState<PedidoComItens[] | null>(null)
  const [taxaServicoAtual, setTaxaServicoAtual] = useState<TaxasServico>(SEM_TAXA_SERVICO)
  const [resumoCashbackAtual, setResumoCashbackAtual] = useState<ResumoCashback | null>(null)
  const [catalogoPrecos, setCatalogoPrecos] = useState<Map<string, number>>(new Map())
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let cancelado = false
    setCarregando(true)
    setErro(null)

    const intervalos = calcularIntervalosRelatorio(filtro)

    const buscaAtual = filtrandoProdutos
      ? buscarPedidosComItens(barraca.id, Array.from(idsSet), intervalos.atual.inicio, intervalos.atual.fim)
      : buscarPedidosDoPeriodo(barraca.id, intervalos.atual.inicio, intervalos.atual.fim)

    const buscaComparacao = filtrandoProdutos
      ? buscarPedidosComItens(
          barraca.id,
          Array.from(idsSet),
          intervalos.comparacao.inicio,
          intervalos.comparacao.fim,
        )
      : buscarPedidosDoPeriodo(barraca.id, intervalos.comparacao.inicio, intervalos.comparacao.fim)

    // catalogo de precos so importa pro modo completo (pontosAtencao.itensSemPreco)
    const buscaCatalogo = filtrandoProdutos
      ? Promise.resolve(new Map<string, number>())
      : buscarCatalogoPrecos(barraca.id)

    const ligada = comandaAbertaLigada(barraca)
    const buscaTaxa = filtrandoProdutos
      ? Promise.resolve(SEM_TAXA_SERVICO)
      : buscaAtual.then((pedidos) => buscarTaxaServico(barraca.id, ligada, pedidos, intervalos.atual))

    // Cashback é informativo: banco sem a função, sem acesso ou falha de rede viram null e o relatório segue.
    const janela = janelaDoIntervalo(intervalos.atual)
    const buscaCashback: Promise<ResumoCashback | null> = filtrandoProdutos
      ? Promise.resolve(null)
      : carregarResumoCashback(barraca.id, janela.de, janela.ate).catch(() => null)

    Promise.all([buscaAtual, buscaComparacao, buscaCatalogo, buscaTaxa, buscaCashback])
      .then(([atual, comparacao, catalogo, taxa, cashback]) => {
        if (cancelado) return
        setResumoCashbackAtual(cashback)
        setTaxaServicoAtual(taxa)
        setPedidosAtuais(atual)
        setPedidosComparacao(comparacao)
        setCatalogoPrecos(catalogo)
        setCarregando(false)
      })
      .catch((e: Error) => {
        if (cancelado) return
        setErro(e.message)
        setCarregando(false)
      })

    return () => {
      cancelado = true
    }
    // depende dos campos primitivos de filtro, não do objeto — o chamador
    // passa um literal inline, então uma dependência em `filtro` mudaria de
    // referência a cada render e refaria a busca sem necessidade
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barraca.id, barraca.comanda_aberta_habilitada, filtro.tipo, filtro.dataInicio, filtro.dataFim, idsSet, filtrandoProdutos])

  // mesmo motivo do efeito acima: depende dos campos primitivos de filtro
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const intervalos = useMemo(() => calcularIntervalosRelatorio(filtro), [filtro.tipo, filtro.dataInicio, filtro.dataFim])

  // barraca vem inteira (não só o id) especificamente pra isso: useBarraca
  // mostra o cache offline-first na hora e só troca pela versão de verdade
  // quando a rede responde. Como aqui não há edição do usuário pra proteger
  // (é leitura pura), basta recalcular via useMemo sempre que os campos de
  // taxa mudarem — sem precisar do guard de "debounce em voo" usado em
  // Ajustes.
  const atualCompleto = useMemo(() => {
    if (filtrandoProdutos || !pedidosAtuais) return null
    return agregar(
      pedidosAtuais,
      catalogoPrecos,
      barraca.taxa_debito_bps,
      barraca.taxa_credito_bps,
      barraca.taxa_vale_alimentacao_bps || null,
      barraca.taxa_vale_refeicao_bps || null,
      intervalos.atual,
      taxaServicoAtual,
      resumoCashbackAtual,
    )
  }, [
    taxaServicoAtual,
    resumoCashbackAtual,
    filtrandoProdutos,
    pedidosAtuais,
    catalogoPrecos,
    barraca.taxa_debito_bps,
    barraca.taxa_credito_bps,
    barraca.taxa_vale_alimentacao_bps,
    barraca.taxa_vale_refeicao_bps,
    intervalos.atual,
  ])

  const comparacaoCompleto = useMemo(() => {
    if (filtrandoProdutos || !pedidosComparacao) return null
    return agregar(
      pedidosComparacao,
      catalogoPrecos,
      barraca.taxa_debito_bps,
      barraca.taxa_credito_bps,
      barraca.taxa_vale_alimentacao_bps || null,
      barraca.taxa_vale_refeicao_bps || null,
      intervalos.comparacao,
      SEM_TAXA_SERVICO,
      null,
    )
  }, [
    filtrandoProdutos,
    pedidosComparacao,
    catalogoPrecos,
    barraca.taxa_debito_bps,
    barraca.taxa_credito_bps,
    barraca.taxa_vale_alimentacao_bps,
    barraca.taxa_vale_refeicao_bps,
    intervalos.comparacao,
  ])

  const atualIsolado = useMemo(() => {
    if (!filtrandoProdutos || !pedidosAtuais) return null
    return agregarProdutosIsolados(pedidosAtuais, idsSet, intervalos.atual)
  }, [filtrandoProdutos, idsSet, pedidosAtuais, intervalos.atual])

  const comparacaoIsolado = useMemo(() => {
    if (!filtrandoProdutos || !pedidosComparacao) return null
    return agregarProdutosIsolados(pedidosComparacao, idsSet, intervalos.comparacao)
  }, [filtrandoProdutos, idsSet, pedidosComparacao, intervalos.comparacao])

  if (filtrandoProdutos) {
    return {
      modo: 'produto_isolado',
      atual: atualIsolado,
      comparacao: comparacaoIsolado,
      carregando,
      erro,
    }
  }

  return { modo: 'completo', atual: atualCompleto, comparacao: comparacaoCompleto, carregando, erro }
}
