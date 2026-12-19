import { deslocarDias, hojeISO } from './datas.ts'
import type { MetodoPagamento } from './metodoPagamento'
import { tipoDoPedido } from './atendimento.ts'
import type { PedidoComItens } from '../types/database'

/** `na_entrega`: pedido do cardápio digital cujo método real só se define na entrega. */
export type MetodoOuNaoInformado = MetodoPagamento | 'na_entrega' | 'gratis' | 'nao_informado'

export const METODOS_OU_NAO_INFORMADO: MetodoOuNaoInformado[] = [
  'dinheiro',
  'debito',
  'credito',
  'pix',
  'vale_alimentacao',
  'vale_refeicao',
  'na_entrega',
  'gratis',
  'nao_informado',
]

export function calcularTotalPedido(pedido: PedidoComItens): number {
  return pedido.itens_do_pedido
    .filter((item) => !item.removido)
    .reduce((soma, item) => soma + item.preco_centavos_unitario * item.quantidade, 0)
}

export function ehEntregaDireta(pedido: PedidoComItens): boolean {
  if (!pedido.pronto_em || !pedido.entregue_em) return false
  const diferencaMs = Math.abs(
    new Date(pedido.entregue_em).getTime() - new Date(pedido.pronto_em).getTime(),
  )
  return diferencaMs < 1000
}

/** Contas de Mesa ainda abertas: rodadas `na_entrega` presas a uma comanda, sem cancelados. Não altera o faturado. */
export function aReceberDasMesas(pedidos: PedidoComItens[]): { valorCentavos: number; mesas: number } {
  const rodadas = pedidos.filter(
    (p) => p.metodo_pagamento === 'na_entrega' && p.comanda_id && p.status !== 'cancelado',
  )
  return {
    valorCentavos: rodadas.reduce((soma, p) => soma + calcularTotalPedido(p), 0),
    mesas: new Set(rodadas.map((p) => p.comanda_id)).size,
  }
}

function naoCancelados(pedidos: PedidoComItens[]): PedidoComItens[] {
  return pedidos.filter((p) => p.status !== 'cancelado')
}

export function calcularTotalBruto(pedidos: PedidoComItens[]): number {
  return naoCancelados(pedidos).reduce((soma, p) => soma + calcularTotalPedido(p), 0)
}

export type DivisaoMetodo = { total: number; quantidade: number; percentual: number }

export function calcularDivisaoPorMetodo(
  pedidos: PedidoComItens[],
): Record<MetodoOuNaoInformado, DivisaoMetodo> {
  const validos = naoCancelados(pedidos)
  const totalGeral = validos.reduce((soma, p) => soma + calcularTotalPedido(p), 0)

  const resultado = {} as Record<MetodoOuNaoInformado, DivisaoMetodo>

  for (const chave of METODOS_OU_NAO_INFORMADO) {
    const doMetodo = validos.filter((p) =>
      chave === 'nao_informado' ? !p.metodo_pagamento : p.metodo_pagamento === chave,
    )
    const total = doMetodo.reduce((soma, p) => soma + calcularTotalPedido(p), 0)
    resultado[chave] = {
      total,
      quantidade: doMetodo.length,
      percentual: totalGeral > 0 ? (total / totalGeral) * 100 : 0,
    }
  }

  return resultado
}

export type DetalhamentoLiquido = {
  metodo: MetodoOuNaoInformado
  total: number
  totalLiquido: number
  taxaBps: number | null
}

export type EstimativaLiquida = {
  totalLiquido: number
  detalhamento: DetalhamentoLiquido[]
}

export function calcularEstimativaLiquida(
  pedidos: PedidoComItens[],
  taxaDebitoBps: number | null,
  taxaCreditoBps: number | null,
  taxaValeAlimentacaoBps: number | null = null,
  taxaValeRefeicaoBps: number | null = null,
): EstimativaLiquida | null {
  if (
    taxaDebitoBps === null &&
    taxaCreditoBps === null &&
    taxaValeAlimentacaoBps === null &&
    taxaValeRefeicaoBps === null
  )
    return null

  const divisao = calcularDivisaoPorMetodo(pedidos)
  const taxaPorMetodo: Record<MetodoOuNaoInformado, number | null> = {
    dinheiro: null,
    debito: taxaDebitoBps,
    credito: taxaCreditoBps,
    pix: null,
    vale_alimentacao: taxaValeAlimentacaoBps,
    vale_refeicao: taxaValeRefeicaoBps,
    na_entrega: null,
    gratis: null,
    nao_informado: null,
  }

  const detalhamento: DetalhamentoLiquido[] = METODOS_OU_NAO_INFORMADO.filter(
    (chave) => divisao[chave].total > 0,
  ).map((chave) => {
    const taxaBps = taxaPorMetodo[chave]
    const total = divisao[chave].total
    const totalLiquido = taxaBps ? Math.round(total * (1 - taxaBps / 10000)) : total
    return { metodo: chave, total, totalLiquido, taxaBps }
  })

  const totalLiquido = detalhamento.reduce((soma, d) => soma + d.totalLiquido, 0)

  return { totalLiquido, detalhamento }
}

export type PontosAtencao = {
  cancelados: { quantidade: number; valor: number; motivos: Record<string, number> }
  entregaDireta: { quantidade: number }
  itensSemPreco: { pedidos: number; valorEstimado: number }
  itensRemovidos: { quantidade: number }
}

export function calcularPontosAtencao(
  pedidos: PedidoComItens[],
  catalogoPrecos: Map<string, number>,
): PontosAtencao {
  const cancelados = pedidos.filter((p) => p.status === 'cancelado')
  const valorCancelados = cancelados.reduce((soma, p) => soma + calcularTotalPedido(p), 0)
  const motivos: Record<string, number> = {}
  for (const pedido of cancelados) {
    const chave = pedido.motivo_cancelamento ?? 'outro'
    motivos[chave] = (motivos[chave] ?? 0) + 1
  }

  const entregaDireta = naoCancelados(pedidos).filter(ehEntregaDireta)

  let pedidosComItemSemPreco = 0
  let valorEstimado = 0
  for (const pedido of naoCancelados(pedidos)) {
    const semPreco = pedido.itens_do_pedido.filter(
      (item) => !item.removido && item.preco_centavos_unitario === 0,
    )
    if (semPreco.length === 0) continue
    pedidosComItemSemPreco += 1
    for (const item of semPreco) {
      const precoAtual = item.item_id ? catalogoPrecos.get(item.item_id) : undefined
      if (precoAtual) valorEstimado += precoAtual * item.quantidade
    }
  }

  const itensRemovidos = pedidos.reduce(
    (soma, p) => soma + p.itens_do_pedido.filter((item) => item.removido).length,
    0,
  )

  return {
    cancelados: { quantidade: cancelados.length, valor: valorCancelados, motivos },
    entregaDireta: { quantidade: entregaDireta.length },
    itensSemPreco: { pedidos: pedidosComItemSemPreco, valorEstimado },
    itensRemovidos: { quantidade: itensRemovidos },
  }
}

export function calcularTotalItensVendidos(pedidos: PedidoComItens[]): number {
  return naoCancelados(pedidos).reduce(
    (soma, p) =>
      soma + p.itens_do_pedido.filter((item) => !item.removido).reduce((s, item) => s + item.quantidade, 0),
    0,
  )
}

export type ItemMaisVendido = {
  item_id: string | null
  nome_item: string
  quantidade_total: number
  valor_total: number
}

export function calcularMaisVendidos(pedidos: PedidoComItens[]): ItemMaisVendido[] {
  const grupos = new Map<string, ItemMaisVendido>()

  for (const pedido of naoCancelados(pedidos)) {
    for (const item of pedido.itens_do_pedido) {
      if (item.removido) continue
      const chave = item.item_id ?? `nome:${item.nome_item}`
      const atual = grupos.get(chave) ?? {
        item_id: item.item_id,
        nome_item: item.nome_item,
        quantidade_total: 0,
        valor_total: 0,
      }
      atual.quantidade_total += item.quantidade
      atual.valor_total += item.preco_centavos_unitario * item.quantidade
      grupos.set(chave, atual)
    }
  }

  return [...grupos.values()].sort((a, b) => b.quantidade_total - a.quantidade_total).slice(0, 5)
}

export type DivisaoConsumo = { quantidade: number; valor: number; percentual: number }

export type DivisaoPorConsumo = {
  retirada: DivisaoConsumo
  entrega: DivisaoConsumo
  mesaComNumero: DivisaoConsumo
  mesaSemNumero: DivisaoConsumo
  /** Taxas de entrega cobradas: ficam À PARTE, nunca somadas aos valores dos
   * buckets acima nem ao faturamento dos itens (a taxa também fica fora da NFC-e). */
  taxaEntrega: { quantidade: number; valor: number }
}

/** Retirada e Entrega são as duas formas de "não consome no local" (viagem).
 * Viagem sempre desabilita o campo mesa (regra de produto), então "mesa sem
 * número" só existe pra quem ficou no local mas não preencheu a mesa. */
export function calcularDivisaoPorConsumo(pedidos: PedidoComItens[]): DivisaoPorConsumo {
  const validos = naoCancelados(pedidos)
  const totalGeral = validos.reduce((soma, p) => soma + calcularTotalPedido(p), 0)

  function bucket(filtro: (p: PedidoComItens) => boolean): DivisaoConsumo {
    const doBucket = validos.filter(filtro)
    const valor = doBucket.reduce((soma, p) => soma + calcularTotalPedido(p), 0)
    return {
      quantidade: doBucket.length,
      valor,
      percentual: totalGeral > 0 ? (valor / totalGeral) * 100 : 0,
    }
  }

  const comTaxa = validos.filter((p) => (p.taxa_entrega_centavos ?? 0) > 0)

  return {
    retirada: bucket((p) => p.viagem && tipoDoPedido(p) !== 'entrega'),
    entrega: bucket((p) => tipoDoPedido(p) === 'entrega'),
    mesaComNumero: bucket((p) => !p.viagem && !!p.mesa),
    mesaSemNumero: bucket((p) => !p.viagem && !p.mesa),
    taxaEntrega: {
      quantidade: comTaxa.length,
      valor: comTaxa.reduce((soma, p) => soma + (p.taxa_entrega_centavos ?? 0), 0),
    },
  }
}

export type PontoSerie = { chave: string; rotulo: string; valor: number; quantidade: number }

type AcumuladorSerie = { valor: number; quantidade: number }

function pontosDeMapaPorDia(
  mapa: Map<string, AcumuladorSerie>,
  inicio: string,
  fim: string,
): PontoSerie[] {
  const pontos: PontoSerie[] = []
  for (let cursor = inicio; cursor <= fim; cursor = deslocarDias(cursor, 1)) {
    const dado = mapa.get(cursor) ?? { valor: 0, quantidade: 0 }
    const [, mes, dia] = cursor.split('-')
    pontos.push({ chave: cursor, rotulo: `${dia}/${mes}`, valor: dado.valor, quantidade: dado.quantidade })
  }
  return pontos
}

/** Recorta pras horas com movimento de verdade — mostrar as 24h de um dia
 * inclui várias madrugadas vazias que só poluem o gráfico. */
function pontosDeMapaPorHora(mapa: Map<number, AcumuladorSerie>): PontoSerie[] {
  if (mapa.size === 0) return []

  const horasComMovimento = [...mapa.keys()].sort((a, b) => a - b)
  const primeira = horasComMovimento[0]
  const ultima = horasComMovimento[horasComMovimento.length - 1]

  const pontos: PontoSerie[] = []
  for (let hora = primeira; hora <= ultima; hora++) {
    const dado = mapa.get(hora) ?? { valor: 0, quantidade: 0 }
    pontos.push({ chave: String(hora), rotulo: `${hora}h`, valor: dado.valor, quantidade: dado.quantidade })
  }
  return pontos
}

export function calcularSeriePorDia(
  pedidos: PedidoComItens[],
  inicio: string,
  fim: string,
): PontoSerie[] {
  const porDia = new Map<string, AcumuladorSerie>()

  for (const pedido of naoCancelados(pedidos)) {
    const atual = porDia.get(pedido.data_operacao) ?? { valor: 0, quantidade: 0 }
    atual.valor += calcularTotalPedido(pedido)
    atual.quantidade += 1
    porDia.set(pedido.data_operacao, atual)
  }

  return pontosDeMapaPorDia(porDia, inicio, fim)
}

export function calcularSeriePorHora(pedidos: PedidoComItens[]): PontoSerie[] {
  const porHora = new Map<number, AcumuladorSerie>()

  for (const pedido of naoCancelados(pedidos)) {
    const hora = new Date(pedido.criado_em).getHours()
    const atual = porHora.get(hora) ?? { valor: 0, quantidade: 0 }
    atual.valor += calcularTotalPedido(pedido)
    atual.quantidade += 1
    porHora.set(hora, atual)
  }

  return pontosDeMapaPorHora(porHora)
}

/** Mesma lógica de calcularSeriePorDia/Hora, mas isolando um ou mais itens —
 * usada pelo painel de produto(s) isolado(s). `quantidade` aqui é unidades
 * vendidas dos itens, não número de pedidos. */
export function calcularSerieItemPorDia(
  pedidos: PedidoComItens[],
  itemIds: ReadonlySet<string>,
  inicio: string,
  fim: string,
): PontoSerie[] {
  const porDia = new Map<string, AcumuladorSerie>()

  for (const pedido of naoCancelados(pedidos)) {
    for (const item of pedido.itens_do_pedido) {
      if (item.removido || !itemIds.has(item.item_id ?? '')) continue
      const atual = porDia.get(pedido.data_operacao) ?? { valor: 0, quantidade: 0 }
      atual.valor += item.preco_centavos_unitario * item.quantidade
      atual.quantidade += item.quantidade
      porDia.set(pedido.data_operacao, atual)
    }
  }

  return pontosDeMapaPorDia(porDia, inicio, fim)
}

export function calcularSerieItemPorHora(
  pedidos: PedidoComItens[],
  itemIds: ReadonlySet<string>,
): PontoSerie[] {
  const porHora = new Map<number, AcumuladorSerie>()

  for (const pedido of naoCancelados(pedidos)) {
    for (const item of pedido.itens_do_pedido) {
      if (item.removido || !itemIds.has(item.item_id ?? '')) continue
      const hora = new Date(pedido.criado_em).getHours()
      const atual = porHora.get(hora) ?? { valor: 0, quantidade: 0 }
      atual.valor += item.preco_centavos_unitario * item.quantidade
      atual.quantidade += item.quantidade
      porHora.set(hora, atual)
    }
  }

  return pontosDeMapaPorHora(porHora)
}

/** Soma valor e unidades dos itens marcados (cancelados e itens removidos ficam de fora). */
export function agregarProdutosIsolados(
  pedidos: PedidoComItens[],
  itemIds: ReadonlySet<string>,
  intervalo: IntervaloData,
): {
  totalIsolado: number
  unidadesVendidas: number
  serieTemporal: { granularidade: 'dia' | 'hora'; pontos: PontoSerie[] }
} {
  let totalIsolado = 0
  let unidadesVendidas = 0

  for (const pedido of naoCancelados(pedidos)) {
    for (const item of pedido.itens_do_pedido) {
      if (item.removido || !itemIds.has(item.item_id ?? '')) continue
      totalIsolado += item.preco_centavos_unitario * item.quantidade
      unidadesVendidas += item.quantidade
    }
  }

  const serieTemporal =
    intervalo.inicio === intervalo.fim
      ? { granularidade: 'hora' as const, pontos: calcularSerieItemPorHora(pedidos, itemIds) }
      : {
          granularidade: 'dia' as const,
          pontos: calcularSerieItemPorDia(pedidos, itemIds, intervalo.inicio, intervalo.fim),
        }

  return { totalIsolado, unidadesVendidas, serieTemporal }
}

/** Histórico: a comanda aparece se algum item não removido dela está marcado. */
export function pedidoTemItemSelecionado(
  pedido: PedidoComItens,
  itemIds: ReadonlySet<string>,
): boolean {
  return pedido.itens_do_pedido.some((item) => !item.removido && itemIds.has(item.item_id ?? ''))
}

export type RitmoDoDia = {
  tempoMedioPreparoMin: number | null
  horarioPico: { hora: number; quantidade: number } | null
}

export function calcularRitmoDoDia(pedidos: PedidoComItens[]): RitmoDoDia {
  const validos = naoCancelados(pedidos)
  if (validos.length < 3) {
    return { tempoMedioPreparoMin: null, horarioPico: null }
  }

  // entrega direta pula o Pronto, entao pronto_em=entregue_em daria preparo
  // ~0min e distorceria a media pra baixo — nao entra na conta
  let somaMinutos = 0
  let contagemPreparo = 0
  for (const pedido of validos) {
    if (!pedido.pronto_em || ehEntregaDireta(pedido)) continue
    // criado_em é do servidor e pronto_em do aparelho: relógio atrasado daria preparo negativo e puxaria a média pra baixo.
    somaMinutos += Math.max(0, (new Date(pedido.pronto_em).getTime() - new Date(pedido.criado_em).getTime()) / 60000)
    contagemPreparo += 1
  }
  const tempoMedioPreparoMin = contagemPreparo > 0 ? Math.round(somaMinutos / contagemPreparo) : null

  const contagemPorHora = new Map<number, number>()
  for (const pedido of validos) {
    const hora = new Date(pedido.criado_em).getHours()
    contagemPorHora.set(hora, (contagemPorHora.get(hora) ?? 0) + 1)
  }

  // varre 0-23 em ordem pra empate resolver sempre pro horario mais cedo
  // ("primeira encontrada")
  let horarioPico: { hora: number; quantidade: number } | null = null
  for (let hora = 0; hora < 24; hora++) {
    const quantidade = contagemPorHora.get(hora) ?? 0
    if (quantidade > 0 && (!horarioPico || quantidade > horarioPico.quantidade)) {
      horarioPico = { hora, quantidade }
    }
  }

  return { tempoMedioPreparoMin, horarioPico }
}

export type TipoFiltroRelatorio = 'hoje' | 'ontem' | '7dias' | 'mes' | 'intervalo'

export type FiltroRelatorio = {
  tipo: TipoFiltroRelatorio
  dataInicio?: string
  dataFim?: string
}

export type IntervaloData = { inicio: string; fim: string }

/** Período de comparação genérico: a janela imediatamente anterior, do
 * mesmo tamanho em dias — mesma lógica que "7 dias" já usava, generalizada
 * pra qualquer intervalo (mês, período customizado). */
function periodoAnterior(intervalo: IntervaloData): IntervaloData {
  const [anoI, mesI, diaI] = intervalo.inicio.split('-').map(Number)
  const [anoF, mesF, diaF] = intervalo.fim.split('-').map(Number)
  const diasNoIntervalo =
    Math.round(
      (new Date(anoF, mesF - 1, diaF).getTime() - new Date(anoI, mesI - 1, diaI).getTime()) / 86400000,
    ) + 1

  return {
    inicio: deslocarDias(intervalo.inicio, -diasNoIntervalo),
    fim: deslocarDias(intervalo.inicio, -1),
  }
}

export function calcularIntervalosRelatorio(filtro: FiltroRelatorio): {
  atual: IntervaloData
  comparacao: IntervaloData
} {
  const hoje = hojeISO()

  if (filtro.tipo === 'hoje') {
    return {
      atual: { inicio: hoje, fim: hoje },
      comparacao: { inicio: deslocarDias(hoje, -7), fim: deslocarDias(hoje, -7) },
    }
  }

  if (filtro.tipo === 'ontem') {
    const ontem = deslocarDias(hoje, -1)
    return {
      atual: { inicio: ontem, fim: ontem },
      comparacao: { inicio: deslocarDias(ontem, -7), fim: deslocarDias(ontem, -7) },
    }
  }

  if (filtro.tipo === '7dias') {
    const atual = { inicio: deslocarDias(hoje, -6), fim: hoje }
    return { atual, comparacao: periodoAnterior(atual) }
  }

  if (filtro.tipo === 'mes') {
    const atual = { inicio: `${hoje.slice(0, 8)}01`, fim: hoje }
    return { atual, comparacao: periodoAnterior(atual) }
  }

  const inicio = filtro.dataInicio ?? hoje
  const fim = filtro.dataFim && filtro.dataFim >= inicio ? filtro.dataFim : inicio
  const atual = { inicio, fim }
  return { atual, comparacao: periodoAnterior(atual) }
}

export type TaxasServico = { totalCentavos: number; porMetodo: Record<string, number> }

/** Taxa de serviço das comandas FECHADAS no período, à parte do faturamento dos itens.
 * Janela por `fechada_em`, inclusiva nas duas pontas (`de` <= fechada_em <= `ate`).
 * Taxa 0 não gera linha; método nulo cai em `nao_informado`. */
export function somarTaxasServico(
  comandas: { fechada_em: string; taxa_servico_centavos: number; metodo_pagamento: string | null }[],
  de: Date,
  ate: Date,
): TaxasServico {
  const porMetodo: Record<string, number> = {}
  let totalCentavos = 0
  for (const c of comandas) {
    const quando = new Date(c.fechada_em).getTime()
    if (!(c.taxa_servico_centavos > 0) || quando < de.getTime() || quando > ate.getTime()) continue
    const chave = c.metodo_pagamento ?? 'nao_informado'
    porMetodo[chave] = (porMetodo[chave] ?? 0) + c.taxa_servico_centavos
    totalCentavos += c.taxa_servico_centavos
  }
  return { totalCentavos, porMetodo }
}

/** Intervalo de datas do relatório (dia local) como instantes: 00:00:00.000 do início até 23:59:59.999 do fim. */
export function janelaDoIntervalo(intervalo: IntervaloData): { de: Date; ate: Date } {
  const [ai, mi, di] = intervalo.inicio.split('-').map(Number)
  const [af, mf, df] = intervalo.fim.split('-').map(Number)
  return { de: new Date(ai, mi - 1, di, 0, 0, 0, 0), ate: new Date(af, mf - 1, df, 23, 59, 59, 999) }
}

/** Pedidos em dinheiro que contam no Caixa de uma janela [de, ate]: os criados desde `de` (regra de sempre)
 * MAIS os de comandas fechadas na janela (`fechada_em`), mesmo criados antes dela, porque o dinheiro só
 * entrou ao fechar. `candidatos` pode ter pedidos repetidos (duas consultas): cada pedido conta uma vez. */
export function pedidosDinheiroDoCaixa(
  candidatos: PedidoComItens[],
  comandasFechadas: { id: string; fechada_em: string }[],
  de: Date,
  ate: Date,
): PedidoComItens[] {
  const naJanela = new Set(
    comandasFechadas
      .filter((c) => {
        const t = new Date(c.fechada_em).getTime()
        return t >= de.getTime() && t <= ate.getTime()
      })
      .map((c) => c.id),
  )
  const vistos = new Set<string>()
  const contam: PedidoComItens[] = []
  for (const p of candidatos) {
    if (vistos.has(p.id) || p.status === 'cancelado' || p.metodo_pagamento !== 'dinheiro') continue
    if (new Date(p.criado_em).getTime() >= de.getTime() || (p.comanda_id && naJanela.has(p.comanda_id))) {
      vistos.add(p.id)
      contam.push(p)
    }
  }
  return contam
}
