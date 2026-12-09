import { abrirLinkExterno } from '../lib/abrirExternoApp'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import clsx from 'clsx'
import { supabase } from '../lib/supabase'
import { classesBotaoIcone } from '../lib/estiloBotaoIcone'
import { useBarracaAtual, useSincronizacaoAtual } from '../layouts/contextoBarraca'
import { useTheme } from '../hooks/useTheme'
import { aoConcluirCriacaoPedido, aoCriarPedidoLocal } from '../lib/fila'
import { avisoPassaDoEstoque, excessosDoCarrinho, mensagemExcessos, textoRestam, verificarAdicao } from '../lib/estoque'
import { formatarPrecoBR } from '../lib/preco'
import {
  chaveDaLinha,
  montarGruposDoOperador,
  precoAPartirDe,
  precoUnitario,
  resumoEscolhas,
  snapshotOpcoes,
  type GrupoItem,
  type GrupoLeitura,
  type LigacaoLeitura,
  type OpcaoLeitura,
} from '../lib/opcoes'
import { linkWhatsAppSemNumero, montarMensagemEntregador } from '../lib/entrega'
import { comandaAbertaLigada, modoUsaComanda, normalizarMesa } from '../lib/comandaAberta'
import { tocarSomPedidoCriado } from '../lib/sons'
import { buscarIdsMaisPedidos } from '../lib/popularidade'
import type {
  Carrinho,
  EntregaDiretaPorItem,
  EstadoParaConfirmar,
  EstadoParaEditar,
  EstadoPedidoEnviado,
  ObservacaoPorItem,
  OpcoesPorLinha,
} from '../lib/carrinho'
import { SeletorOpcoes } from '../components/SeletorOpcoes'
import { RepetirPedidoSheet } from '../components/RepetirPedidoSheet'
import { clienteDoPedido, remontarCarrinho, type PedidoAntigo } from '../lib/repetirPedido'
import { FolhaValorLivre } from '../components/FolhaValorLivre'
import { chaveValorLivre } from '../lib/valorLivre'
import { BotoesLinkEntregador } from '../components/BotoesLinkEntregador'
import { useEntregaToken } from '../hooks/useEntregaToken'
import { Badge } from '../components/ui/Badge'
import { CabecalhoPagina } from '../components/ui/CabecalhoPagina'
import { BottomSheet } from '../components/ui/BottomSheet'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Chip } from '../components/ui/Chip'
import { Icone } from '../components/ui/Icone'
import { Input } from '../components/ui/Input'
import { SegmentedControl } from '../components/ui/SegmentedControl'
import { Textarea } from '../components/ui/Textarea'
import { ehPorPrato, juntarObservacoes, observacoesDosPratos, resumoObservacao } from '../lib/observacaoPorPrato'
import { useToast } from '../components/ui/useToast'
import { ROTULO_MODO, ajudaDoModo, avisoCozinha, ehViagem, modoInicial, modosAtivos, tipoDoPedido } from '../lib/atendimento'
import type { Categoria, Item, TipoAtendimento } from '../types/database'

type ModoVisualizacaoCardapio = 'lista' | 'grade'
const CHAVE_MODO_VISUALIZACAO = 'mesa-modo-visualizacao-cardapio'

function lerModoVisualizacaoSalvo(): ModoVisualizacaoCardapio {
  try {
    return window.localStorage.getItem(CHAVE_MODO_VISUALIZACAO) === 'grade' ? 'grade' : 'lista'
  } catch {
    return 'lista'
  }
}

const TEMPO_LIMITE_SENHA_MS = 15000

// valor null = pedido enfileirado, aguardando o servidor atribuir a senha
// real (nunca mostramos um número provisório que pode não bater com o
// definitivo — bug reportado em operação ao vivo, 2026-09-27). Exceção:
// entregaDireta=true nunca recebe senha (set_senha_pedido.sql pula a
// geração de propósito) — valor fica null pra sempre, não é "ainda
// aguardando" (bug corrigido em 2026-09-28: a tela ficava travada em
// "Gerando a senha..." pra sempre nesse caso).
type SenhaConfirmada = {
  valor: number | null
  /** Id do pedido no servidor (chega com a senha); usado pro link do entregador. */
  pedidoId?: string
  idFila: string
  entregaDireta: boolean
  /** Mesa da comanda aberta (rodada): a tela mostra a mesa em vez da senha como destaque. */
  comandaMesa?: string
  entrega?: EstadoPedidoEnviado['senhaEnviada']['entrega']
}

/**
 * Círculo visível de 40×40 (compacto o bastante pra caber lado a lado
 * num grid de 2 colunas), mas a área clicável real é 44×44 via padding
 * transparente — mesmo padrão do botão de apagar em Ajustes.tsx. A cor
 * de fundo mora só no <span> interno; o <button> em si é transparente.
 */
function BotaoStepper({
  icone,
  onClick,
  rotulo,
}: {
  icone: string
  onClick: () => void
  rotulo: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={rotulo}
      className="flex size-11 shrink-0 items-center justify-center outline-none"
    >
      <span className="flex size-10 items-center justify-center rounded-mesa-full bg-mesa-neutral-900 text-white transition-transform active:scale-90 dark:bg-mesa-neutral-50 dark:text-mesa-neutral-900">
        <Icone nome={icone} size={16} />
      </span>
    </button>
  )
}

function CardItemCardapio({
  item,
  quantidade,
  observacao,
  posicaoPopular,
  onIncrementar,
  onDecrementar,
  onAbrirObservacao,
  comOpcoes = false,
  precoCard = item.preco_centavos,
  totalCard = item.preco_centavos * quantidade,
}: {
  item: Item
  quantidade: number
  /** Item com variação/adicionais: o + abre o seletor, o preço vira "a partir de" e a observação
   * é pedida no próprio seletor. */
  comOpcoes?: boolean
  precoCard?: number
  totalCard?: number
  observacao: string
  posicaoPopular: number | null
  onIncrementar: () => void
  onDecrementar: () => void
  onAbrirObservacao: () => void
}) {
  const selecionado = quantidade > 0

  return (
    <Card
      className={clsx(
        'flex gap-3 border-2',
        selecionado ? 'border-mesa-neutral-900 dark:border-mesa-neutral-50' : 'border-transparent',
      )}
    >
      <div className="relative shrink-0">
        {item.foto_url ? (
          <img src={item.foto_url} alt="" className="size-[72px] rounded-mesa-md object-cover" />
        ) : (
          <span className="flex size-[72px] items-center justify-center rounded-mesa-md bg-mesa-neutral-100 text-mesa-text-tertiary dark:bg-mesa-neutral-700">
            <Icone nome="image" size={24} />
          </span>
        )}
        {posicaoPopular !== null && (
          <span className="absolute -left-1.5 -top-1.5 flex items-center gap-0.5 whitespace-nowrap rounded-mesa-balao bg-mesa-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-mesa-neutral-900 shadow-mesa-1">
            <Icone nome="star" size={10} preenchido />
            {posicaoPopular === 0 ? 'Top 1' : 'Popular'}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 flex-1 text-base font-semibold text-mesa-text-primary">{item.nome}</p>
          <div className="shrink-0">
            {item.esgotado ? (
              <span className="text-xs font-medium text-mesa-text-tertiary">Esgotado</span>
            ) : selecionado ? (
              <div className="flex items-center gap-1 rounded-mesa-full bg-mesa-neutral-100 py-1 pr-1 dark:bg-mesa-neutral-800">
                <BotaoStepper icone="remove" onClick={onDecrementar} rotulo={`Remover uma unidade de ${item.nome}`} />
                <span className="min-w-[1.5ch] text-center font-mesa-display text-base font-bold text-mesa-text-primary">
                  {quantidade}
                </span>
                <BotaoStepper icone="add" onClick={onIncrementar} rotulo={`Adicionar uma unidade de ${item.nome}`} />
              </div>
            ) : (
              <Button
                variant="outline"
                size="sm"
                icon={<Icone nome="add" size={16} />}
                onClick={onIncrementar}
              >
                Adicionar
              </Button>
            )}
          </div>
        </div>

        {item.descricao && (
          <p className="mt-0.5 line-clamp-2 text-xs text-mesa-text-secondary">{item.descricao}</p>
        )}
        <p className="mt-1 font-mesa-display text-sm font-semibold text-mesa-text-primary">
          {precoCard > 0 ? (
            <>
              {comOpcoes && <span className="mr-1 text-xs font-normal text-mesa-text-secondary">a partir de</span>}
              <span className="whitespace-nowrap">{formatarPrecoBR(precoCard)}</span>
            </>
          ) : item.preco_aberto ? (
            'Valor livre'
          ) : (
            'Sem preço'
          )}
        </p>
        {!item.esgotado && textoRestam(item) && (
          <p className="mt-0.5 text-xs font-semibold text-mesa-warning-700 dark:text-mesa-warning-500">
            {textoRestam(item)}
          </p>
        )}
        {selecionado && avisoPassaDoEstoque(item, quantidade) && (
          <p role="alert" className="mt-0.5 text-xs font-semibold text-mesa-error-500">
            {avisoPassaDoEstoque(item, quantidade)}
          </p>
        )}

        {selecionado && (
          <div className="mt-2 flex items-center justify-between gap-2">
            {comOpcoes ? (
              <span />
            ) : (
              <button
                type="button"
                onClick={onAbrirObservacao}
                className="flex min-h-11 min-w-0 items-center gap-1 truncate text-xs font-medium text-mesa-text-secondary"
              >
                <Icone nome="description" size={14} />
                <span className="truncate">{observacao ? `Obs: ${resumoObservacao(observacao, quantidade)}` : 'Adicionar observação'}</span>
              </button>
            )}
            {totalCard > 0 && (
              <span className="shrink-0 font-mesa-display text-xs font-semibold text-mesa-text-primary">
                Total: {formatarPrecoBR(totalCard)}
              </span>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

/** Mesma informação do CardItemCardapio, só que compacto e em coluna —
 * pro operador que prefere ver mais itens de uma vez em vez de detalhe
 * (descrição, observação inline). Alternado via o botão de visualização. */
function CardItemCardapioGrade({
  item,
  quantidade,
  observacao,
  posicaoPopular,
  onIncrementar,
  onDecrementar,
  onAbrirObservacao,
  comOpcoes = false,
  precoCard = item.preco_centavos,
}: {
  item: Item
  quantidade: number
  comOpcoes?: boolean
  precoCard?: number
  observacao: string
  posicaoPopular: number | null
  onIncrementar: () => void
  onDecrementar: () => void
  onAbrirObservacao: () => void
}) {
  const selecionado = quantidade > 0

  return (
    <Card
      className={clsx(
        'flex flex-col overflow-hidden border-2',
        selecionado ? 'border-mesa-neutral-900 dark:border-mesa-neutral-50' : 'border-transparent',
      )}
    >
      <div className="relative -mx-4 -mt-4 mb-3">
        {item.foto_url ? (
          <img
            src={item.foto_url}
            alt=""
            className="aspect-[4/3] w-[calc(100%+2rem)] rounded-t-mesa-md object-cover"
          />
        ) : (
          <span className="flex aspect-[4/3] w-[calc(100%+2rem)] items-center justify-center rounded-t-mesa-md bg-mesa-neutral-100 text-mesa-text-tertiary dark:bg-mesa-neutral-700">
            <Icone nome="image" size={24} />
          </span>
        )}
        {posicaoPopular !== null && (
          <span className="absolute left-2 top-2 flex items-center gap-0.5 whitespace-nowrap rounded-mesa-balao bg-mesa-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-mesa-neutral-900 shadow-mesa-1">
            <Icone nome="star" size={10} preenchido />
            {posicaoPopular === 0 ? 'Top 1' : 'Popular'}
          </span>
        )}
      </div>

      <p className="text-base font-semibold text-mesa-text-primary">{item.nome}</p>
      {item.descricao && (
        <p className="mt-0.5 line-clamp-2 text-xs text-mesa-text-secondary">{item.descricao}</p>
      )}
      <p className="mt-1 font-mesa-display text-sm font-semibold text-mesa-text-primary">
        {precoCard > 0 ? (
          <>
            {comOpcoes && <span className="mr-1 text-xs font-normal text-mesa-text-secondary">a partir de</span>}
            <span className="whitespace-nowrap">{formatarPrecoBR(precoCard)}</span>
          </>
        ) : item.preco_aberto ? (
          'Valor livre'
        ) : (
          'Sem preço'
        )}
      </p>
      {!item.esgotado && textoRestam(item) && (
        <p className="mt-0.5 text-xs font-semibold text-mesa-warning-700 dark:text-mesa-warning-500">
          {textoRestam(item)}
        </p>
      )}
      {selecionado && avisoPassaDoEstoque(item, quantidade) && (
        <p role="alert" className="mt-0.5 text-xs font-semibold text-mesa-error-500">
          {avisoPassaDoEstoque(item, quantidade)}
        </p>
      )}

      <div className="mt-3">
        {item.esgotado ? (
          <div className="flex h-11 items-center justify-center">
            <span className="text-xs font-medium text-mesa-text-tertiary">Esgotado</span>
          </div>
        ) : selecionado ? (
          <div className="flex items-center justify-center gap-1 rounded-mesa-full bg-mesa-neutral-100 py-1.5 dark:bg-mesa-neutral-800">
            <BotaoStepper icone="remove" onClick={onDecrementar} rotulo={`Remover uma unidade de ${item.nome}`} />
            <span className="min-w-[1.5ch] text-center font-mesa-display text-base font-bold text-mesa-text-primary">
              {quantidade}
            </span>
            <BotaoStepper icone="add" onClick={onIncrementar} rotulo={`Adicionar uma unidade de ${item.nome}`} />
          </div>
        ) : (
          <Button
            variant="outline"
            size="md"
            icon={<Icone nome="add" size={16} />}
            onClick={onIncrementar}
            className="w-full"
          >
            Adicionar
          </Button>
        )}
      </div>

      {selecionado && !comOpcoes && (
        <button
          type="button"
          onClick={onAbrirObservacao}
          className="mt-1 flex min-h-11 min-w-0 items-center gap-1 text-xs font-medium text-mesa-text-secondary"
        >
          <Icone nome="description" size={14} />
          <span className="truncate">{observacao ? `Obs: ${resumoObservacao(observacao, quantidade)}` : 'Adicionar observação'}</span>
        </button>
      )}
    </Card>
  )
}

/** "Chamar entregador": abre o WhatsApp na escolha de contato com a mensagem
 * pronta (wa.me sem número, sem API). Se a tela continua visível logo depois,
 * o WhatsApp provavelmente não abriu: avisa e oferece copiar a mensagem. */
function ChamarEntregador({
  dados,
  senha,
  aguardandoSenha,
  pedidoId,
}: {
  dados: NonNullable<SenhaConfirmada['entrega']>
  senha: number | null
  aguardandoSenha: boolean
  pedidoId?: string
}) {
  const tokenEntregador = useEntregaToken(pedidoId ?? null)
  const [aviso, setAviso] = useState(false)
  const [copiado, setCopiado] = useState(false)

  const mensagem = () => montarMensagemEntregador({ ...dados, senha: senha ?? 0 })

  function chamar() {
    setAviso(false)
    abrirLinkExterno(linkWhatsAppSemNumero(mensagem()))
    window.setTimeout(() => {
      if (!document.hidden) setAviso(true)
    }, 1500)
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(mensagem())
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2500)
    } catch {
      setAviso(true)
    }
  }

  return (
    <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
      <Button
        variant="outline"
        size="xl"
        icon={<Icone nome="two_wheeler" size={20} />}
        disabled={aguardandoSenha}
        onClick={chamar}
        className="w-full"
      >
        Chamar entregador
      </Button>
      {aviso && (
        <p
          role="alert"
          className="rounded-mesa-md border-l-[3px] border-mesa-warning-500 bg-mesa-warning-50 p-3 text-left text-sm font-medium text-mesa-warning-700 dark:bg-mesa-warning-500/15"
        >
          O WhatsApp não abriu. Confira se ele está instalado neste aparelho ou copie a mensagem.
        </p>
      )}
      <button
        type="button"
        onClick={copiar}
        disabled={aguardandoSenha}
        className="min-h-11 text-center text-sm font-semibold text-mesa-text-secondary disabled:opacity-40"
      >
        {copiado ? 'Mensagem copiada' : 'Copiar mensagem'}
      </button>
      <BotoesLinkEntregador token={tokenEntregador} senha={senha} />
    </div>
  )
}

function ehEstadoParaEditar(estado: unknown): estado is EstadoParaEditar {
  return typeof estado === 'object' && estado !== null && 'carrinho' in estado
}

function ehEstadoPedidoEnviado(estado: unknown): estado is EstadoPedidoEnviado {
  return typeof estado === 'object' && estado !== null && 'senhaEnviada' in estado
}

function comandaMesaDoState(estado: unknown): string | null {
  const v = (estado as { comandaMesa?: unknown } | null)?.comandaMesa
  return typeof v === 'string' && v.trim() !== '' ? v : null
}

export function LancarPedido() {
  const barraca = useBarracaAtual()
  const { mostrarToast } = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const { pendentes, online } = useSincronizacaoAtual()
  const { tema, alternarTema } = useTheme()
  const escuro = tema === 'escuro'

  // Arrastar com o mouse em cima dos chips pra rolar a fileira, não só
  // pela scrollbar — touch já rola assim nativamente (por isso ignora
  // pointerType 'touch'). setPointerCapture só é chamado depois que o
  // movimento passa do limiar: chamar ele logo no pointerdown redireciona
  // até o clique pro container (bug do Chromium com pointer capture),
  // quebrando o clique normal nos chips mesmo sem arrastar de verdade.
  const chipsRef = useRef<HTMLDivElement>(null)
  const arrastoChipsRef = useRef({
    ativo: false,
    capturado: false,
    pointerId: 0,
    comecouEmX: 0,
    scrollInicial: 0,
    moveu: false,
  })

  function aoPressionarChips(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'touch') return
    const el = chipsRef.current
    if (!el) return
    arrastoChipsRef.current = {
      ativo: true,
      capturado: false,
      pointerId: e.pointerId,
      comecouEmX: e.clientX,
      scrollInicial: el.scrollLeft,
      moveu: false,
    }
  }

  function aoMoverChips(e: ReactPointerEvent<HTMLDivElement>) {
    const el = chipsRef.current
    const estado = arrastoChipsRef.current
    if (!el || !estado.ativo) return

    const delta = e.clientX - estado.comecouEmX
    if (!estado.moveu && Math.abs(delta) > 4) {
      estado.moveu = true
      estado.capturado = true
      el.setPointerCapture(estado.pointerId)
    }
    if (estado.moveu) el.scrollLeft = estado.scrollInicial - delta
  }

  function aoSoltarChips() {
    const estado = arrastoChipsRef.current
    if (estado.capturado) chipsRef.current?.releasePointerCapture(estado.pointerId)
    estado.ativo = false
  }

  function aoClicarChipsCapturando(e: ReactMouseEvent<HTMLDivElement>) {
    if (arrastoChipsRef.current.moveu) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  // Estado recebido ao voltar de ConfirmarPedido ("Voltar e editar") ou
  // logo depois de um envio confirmado por lá — ver src/lib/carrinho.ts
  // pro contrato completo. Lido uma vez, nos inicializadores abaixo.
  const estadoRecebido = location.state as unknown
  const edicaoRecebida = ehEstadoParaEditar(estadoRecebido) ? estadoRecebido : null
  const envioRecebido = ehEstadoPedidoEnviado(estadoRecebido) ? estadoRecebido : null

  const [itens, setItens] = useState<Item[]>([])
  const [carregandoItens, setCarregandoItens] = useState(true)
  const [erroItens, setErroItens] = useState<string | null>(null)
  const [categorias, setCategorias] = useState<Categoria[]>([])

  const [carrinho, setCarrinho] = useState<Carrinho>(() => edicaoRecebida?.carrinho ?? {})
  // Vindo do painel de comandas ("Adicionar itens"): mesa e tipo travados em Mesa. Só vale com a comanda aberta ligada.
  const comandaMesaRecebida = comandaAbertaLigada(barraca) ? comandaMesaDoState(estadoRecebido) : null
  const [mesa, setMesa] = useState(() => comandaMesaRecebida ?? edicaoRecebida?.mesa ?? '')
  const [erroMesaComanda, setErroMesaComanda] = useState(false)
  // Modos que a barraca liga em Ajustes (ordem fixa). Um só = já vem
  // selecionado e o seletor nem aparece.
  const modosDisponiveis = useMemo(() => modosAtivos(barraca), [barraca])
  // Modo escolhido: "Balcão" e "Mesa vazia" resultam no mesmo par mesa/viagem
  // (null/false); o tipo existe pra deixar a intenção explícita e separar
  // Retirada de Entrega. `viagem` (não consome no local) é derivado dele.
  const [tipoAtendimento, setTipoAtendimento] = useState<TipoAtendimento>(() => {
    const salvo =
      edicaoRecebida?.tipoAtendimento ??
      (edicaoRecebida
        ? tipoDoPedido({ tipo_atendimento: null, mesa: edicaoRecebida.mesa, viagem: edicaoRecebida.viagem })
        : null)
    if (comandaMesaRecebida && modosDisponiveis.includes('mesa')) return 'mesa'
    return salvo && modosDisponiveis.includes(salvo) ? salvo : modoInicial(modosDisponiveis)
  })
  // Se a barraca desligar o modo escolhido (ex.: Ajustes mudou em outro
  // aparelho), cai pro modo inicial em vez de lançar com um modo que não existe.
  const tipoEfetivo = modosDisponiveis.includes(tipoAtendimento) ? tipoAtendimento : modoInicial(modosDisponiveis)
  const viagem = ehViagem(tipoEfetivo)
  const [buscaItem, setBuscaItem] = useState('')
  const [modoVisualizacao, setModoVisualizacao] = useState<ModoVisualizacaoCardapio>(lerModoVisualizacaoSalvo)
  const [idsMaisPedidos, setIdsMaisPedidos] = useState<string[]>([])
  // null = ainda não decidiu qual chip abre selecionado (depende dos dados
  // chegarem — "Mais Pedidos" só faz sentido se existir pedido no
  // histórico, senão cai pra primeira categoria com item).
  const [filtroAtivo, setFiltroAtivo] = useState<string | null>(null)
  const [observacao, setObservacao] = useState(() => edicaoRecebida?.observacao ?? '')
  const [observacaoPorItem, setObservacaoPorItem] = useState<ObservacaoPorItem>(
    () => edicaoRecebida?.observacaoPorItem ?? {},
  )
  const [itemObservacaoAberta, setItemObservacaoAberta] = useState<Item | null>(null)
  // SAI-010a: linhas do carrinho com variação/adicionais (chave da linha -> item e escolhas) e o
  // seletor aberto. Só existe com `opcoes_habilitado`; sem isso o operador vende como sempre.
  const [opcoesPorLinha, setOpcoesPorLinha] = useState<OpcoesPorLinha>(() => edicaoRecebida?.opcoesPorLinha ?? {})
  const [gruposPorItem, setGruposPorItem] = useState<Map<string, GrupoItem[]>>(() => new Map())
  const [itemSeletor, setItemSeletor] = useState<Item | null>(null)
  const [itemValorLivre, setItemValorLivre] = useState<Item | null>(null)
  const opcoesHabilitado = barraca.opcoes_habilitado === true
  // Não editável nesta tela — só guardado pra devolver pra ConfirmarPedido
  // intacto se o operador for e voltar sem mudar nada.
  const [entregaDiretaHerdada] = useState<EntregaDiretaPorItem>(
    () => edicaoRecebida?.entregaDireta ?? {},
  )

  // Não editável aqui: só guardado pra devolver pra ConfirmarPedido intacto ("Repetir pedido" também preenche).
  const [entregaHerdada, setEntregaHerdada] = useState(() => edicaoRecebida?.entrega)
  const [clienteNomeHerdado, setClienteNomeHerdado] = useState(() => edicaoRecebida?.clienteNome)
  const [clienteTelefoneHerdado, setClienteTelefoneHerdado] = useState(() => edicaoRecebida?.clienteTelefone)
  const [aceitaPromocoesHerdado] = useState(() => edicaoRecebida?.aceitaPromocoes)
  const [clienteChegouHerdado] = useState(() => edicaoRecebida?.clienteChegou)

  const [repetindo, setRepetindo] = useState(false)
  const [senhaDemorando, setSenhaDemorando] = useState(false)
  const [senha, setSenha] = useState<SenhaConfirmada | null>(
    () => envioRecebido?.senhaEnviada ?? null,
  )

  // Limpa o state da entrada de histórico depois de consumido: sem isso,
  // um refresh de página bem depois (ex: já em "Novo pedido") ressuscita a
  // senha antiga ou o carrinho antigo, porque location.state sobrevive no
  // history entry até algo sobrescrever.
  useEffect(() => {
    if (estadoRecebido) navigate(location.pathname, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Toca só ao chegar nessa tela já com um pedido recém-enviado (state de
  // navegação vindo de ConfirmarPedido) — mount-only de propósito, senão
  // tocaria de novo quando `senha.valor` chega do servidor.
  useEffect(() => {
    if (senha !== null) tocarSomPedidoCriado()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let cancelado = false
    setCarregandoItens(true)
    setErroItens(null)

    supabase
      .from('itens')
      .select('*')
      .eq('barraca_id', barraca.id)
      .eq('ativo', true)
      .order('ordem')
      .then(({ data, error }) => {
        if (cancelado) return
        if (error) {
          setErroItens(error.message)
          setCarregandoItens(false)
          return
        }
        setItens((data ?? []) as Item[])
        setCarregandoItens(false)
      })

    return () => {
      cancelado = true
    }
  }, [barraca.id])

  // Estoque (Sprint 6): o saldo/esgotado muda no banco a cada venda (deste e de outros
  // aparelhos, cardápio, Pix). Não há Realtime de itens, então relê o cardápio ao voltar
  // pro app/aba, quando um pedido deste aparelho sincroniza e a cada 60 s. Silencioso: não
  // pisca a lista nem mexe no carrinho.
  useEffect(() => {
    let cancelado = false
    function recarregar() {
      if (document.visibilityState === 'hidden') return
      supabase
        .from('itens')
        .select('*')
        .eq('barraca_id', barraca.id)
        .eq('ativo', true)
        .order('ordem')
        .then(({ data, error }) => {
          if (!cancelado && !error && data) setItens(data as Item[])
        })
    }
    document.addEventListener('visibilitychange', recarregar)
    window.addEventListener('focus', recarregar)
    const cancelarLocal = aoCriarPedidoLocal(() => recarregar())
    const timer = window.setInterval(recarregar, 60_000)
    return () => {
      cancelado = true
      document.removeEventListener('visibilitychange', recarregar)
      window.removeEventListener('focus', recarregar)
      cancelarLocal()
      window.clearInterval(timer)
    }
  }, [barraca.id])

  // Grupos e opções dos itens (SAI-010a). Cópia no aparelho: sem internet o operador segue vendendo
  // com a última lista conhecida; sem lista nenhuma, o item vende simples (nunca trava o balcão).
  useEffect(() => {
    if (!opcoesHabilitado) return
    let cancelado = false
    const chaveCache = `saiae-opcoes-operador:${barraca.id}`
    type Cadastro = { grupos: GrupoLeitura[]; opcoes: OpcaoLeitura[]; ligacoes: LigacaoLeitura[] }
    function aplicar(c: Cadastro) {
      setGruposPorItem(montarGruposDoOperador(c.grupos, c.opcoes, c.ligacoes))
    }
    try {
      const salvo = window.localStorage.getItem(chaveCache)
      if (salvo) aplicar(JSON.parse(salvo) as Cadastro)
    } catch {
      // cache ilegível: ignora, a leitura do servidor abaixo repõe
    }
    Promise.all([
      supabase.from('grupos_opcoes').select('id, nome, tipo, min_escolhas, max_escolhas, ordem, ativo').eq('barraca_id', barraca.id).eq('ativo', true),
      supabase.from('opcoes').select('id, grupo_id, nome, preco_centavos, ordem, ativo, esgotado').eq('barraca_id', barraca.id).eq('ativo', true),
      supabase.from('itens_grupos').select('item_id, grupo_id, ordem').eq('barraca_id', barraca.id),
    ])
      .then(([g, o, l]) => {
        if (cancelado || g.error || o.error || l.error) return
        const cadastro: Cadastro = {
          grupos: (g.data ?? []) as GrupoLeitura[],
          opcoes: (o.data ?? []) as OpcaoLeitura[],
          ligacoes: (l.data ?? []) as LigacaoLeitura[],
        }
        aplicar(cadastro)
        try {
          window.localStorage.setItem(chaveCache, JSON.stringify(cadastro))
        } catch {
          // sem espaço/privado: só perde o cache
        }
      })
      .catch(() => {
        // sem internet: fica com o cache
      })
    return () => {
      cancelado = true
    }
  }, [barraca.id, opcoesHabilitado, itens])

  useEffect(() => {
    let cancelado = false

    supabase
      .from('categorias')
      .select('*')
      .eq('barraca_id', barraca.id)
      .order('ordem')
      .then(({ data, error }) => {
        if (cancelado) return
        if (!error) setCategorias((data ?? []) as Categoria[])
      })

    return () => {
      cancelado = true
    }
  }, [barraca.id])

  useEffect(() => {
    let cancelado = false
    buscarIdsMaisPedidos(barraca.id).then((ids) => {
      if (!cancelado) setIdsMaisPedidos(ids)
    })
    return () => {
      cancelado = true
    }
  }, [barraca.id])

  const itensPorCategoria = useMemo(() => {
    const mapa = new Map<string, Item[]>()
    const semCategoria: Item[] = []
    for (const item of itens) {
      if (item.categoria_id) {
        const lista = mapa.get(item.categoria_id) ?? []
        lista.push(item)
        mapa.set(item.categoria_id, lista)
      } else {
        semCategoria.push(item)
      }
    }
    if (semCategoria.length > 0) mapa.set('sem-categoria', semCategoria)
    return mapa
  }, [itens])

  // Chips exibidos na fileira: "Todos" + uma por categoria com item ativo +
  // "Outros" se sobrar item sem categoria.
  const chipsCategoria = useMemo(() => {
    const chips: { id: string; nome: string; quantidade: number }[] = []
    for (const categoria of categorias) {
      const quantidade = itensPorCategoria.get(categoria.id)?.length ?? 0
      if (quantidade > 0) chips.push({ id: categoria.id, nome: categoria.nome, quantidade })
    }
    const semCategoria = itensPorCategoria.get('sem-categoria')?.length ?? 0
    if (semCategoria > 0) chips.push({ id: 'sem-categoria', nome: 'Outros', quantidade: semCategoria })
    return chips
  }, [categorias, itensPorCategoria])

  // Chip padrão antes do operador escolher algo: a primeira categoria com
  // item. Derivado direto do dado em vez de sincronizado por efeito —
  // `filtroAtivo` só existe de fato depois que o operador clica em algum chip.
  const filtroEfetivo = filtroAtivo ?? chipsCategoria[0]?.id ?? null

  const nomeSecaoAtiva =
    filtroEfetivo === 'todos'
      ? 'Todos os itens'
      : (chipsCategoria.find((c) => c.id === filtroEfetivo)?.nome ?? null)

  const itensFiltrados = useMemo(() => {
    const termo = buscaItem.trim().toLowerCase()
    // Busca por nome ignora o chip ativo de propósito — o operador digitando
    // um prato quer achar ele em qualquer categoria, não só na aberta.
    if (termo) return itens.filter((item) => item.nome.toLowerCase().includes(termo))
    if (filtroEfetivo === 'todos') return itens
    if (filtroEfetivo) return itensPorCategoria.get(filtroEfetivo) ?? []
    return itens
  }, [itens, buscaItem, filtroEfetivo, itensPorCategoria])

  // Blocos que a lista renderiza. "Todos" (sem busca) agrupa por categoria,
  // com o nome como cabeçalho de seção, na ordem das chips; qualquer outro
  // filtro (ou busca) é um bloco só, sem cabeçalho.
  const gruposExibidos = useMemo(() => {
    const grupos: { id: string; titulo: string | null; itens: Item[] }[] = []
    if (filtroEfetivo === 'todos' && !buscaItem.trim()) {
      for (const chip of chipsCategoria) {
        const lista = itensPorCategoria.get(chip.id)
        if (lista && lista.length > 0) grupos.push({ id: chip.id, titulo: chip.nome, itens: lista })
      }
    } else if (itensFiltrados.length > 0) {
      grupos.push({ id: 'unico', titulo: null, itens: itensFiltrados })
    }
    return grupos
  }, [filtroEfetivo, buscaItem, chipsCategoria, itensPorCategoria, itensFiltrados])

  useEffect(() => {
    if (!senha || senha.valor !== null) return

    return aoConcluirCriacaoPedido(senha.idFila, (resultado) => {
      setSenha((atual) =>
        atual ? { ...atual, valor: resultado.senha, pedidoId: resultado.pedidoId } : atual,
      )
    })
  }, [senha])

  useEffect(() => {
    if (!senha || senha.valor !== null || senha.entregaDireta) return

    const timer = window.setTimeout(() => setSenhaDemorando(true), TEMPO_LIMITE_SENHA_MS)
    return () => {
      window.clearTimeout(timer)
      setSenhaDemorando(false)
    }
  }, [senha])

  const totalItens = useMemo(
    () => Object.values(carrinho).reduce((soma, quantidade) => soma + quantidade, 0),
    [carrinho],
  )

  // A chave do carrinho é o id do item (simples) ou a chave da linha com opções (SAI-010a).
  const itemDaChave = (chave: string) => itens.find((i) => i.id === (opcoesPorLinha[chave]?.itemId ?? chave))
  const precoDaChave = (chave: string, item: Item) =>
    opcoesPorLinha[chave]?.precoUnitarioCentavos ?? item.preco_centavos

  // Quantidade por ITEM somando as linhas com opções (estoque e selo do card).
  const quantidadePorItem = useMemo(() => {
    const total: Carrinho = {}
    for (const [chave, quantidade] of Object.entries(carrinho)) {
      const itemId = opcoesPorLinha[chave]?.itemId ?? chave
      total[itemId] = (total[itemId] ?? 0) + quantidade
    }
    return total
  }, [carrinho, opcoesPorLinha])

  const totalCentavos = useMemo(
    () =>
      Object.entries(carrinho).reduce((soma, [chave, quantidade]) => {
        const item = itemDaChave(chave)
        if (!item) return soma
        const preco = precoDaChave(chave, item)
        return preco <= 0 ? soma : soma + preco * quantidade
      }, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [carrinho, itens, opcoesPorLinha],
  )

  const itensSemPreco = useMemo(
    () =>
      Object.entries(carrinho).filter(([chave, quantidade]) => {
        if (quantidade <= 0) return false
        const item = itemDaChave(chave)
        return item !== undefined && precoDaChave(chave, item) <= 0
      }).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [carrinho, itens, opcoesPorLinha],
  )

  /** Total em reais das linhas de um item (simples + com opções), para o card. */
  function totalDoItem(itemId: string): number {
    return Object.entries(carrinho).reduce((soma, [chave, quantidade]) => {
      if ((opcoesPorLinha[chave]?.itemId ?? chave) !== itemId) return soma
      const item = itens.find((i) => i.id === itemId)
      const preco = item ? precoDaChave(chave, item) : 0
      return preco > 0 ? soma + preco * quantidade : soma
    }, 0)
  }

  function gruposDoItem(itemId: string): GrupoItem[] {
    return opcoesHabilitado ? (gruposPorItem.get(itemId) ?? []) : []
  }

  /** Toque no + de um item com opções: abre o seletor (a linha só entra ao confirmar). */
  function abrirSeletor(item: Item) {
    const verificacao = verificarAdicao(item, quantidadePorItem[item.id] ?? 0, Boolean(barraca.estoque_bloqueia))
    if (!verificacao.ok) {
      mostrarToast(`${item.nome}: ${verificacao.mensagem}`, { variante: 'aviso', icone: 'error' })
      return
    }
    setItemSeletor(item)
  }

  function confirmarOpcoes(item: Item, opcaoIds: string[], obs: string) {
    const grupos = gruposDoItem(item.id)
    const chave = chaveDaLinha(item.id, opcaoIds, obs)
    const verificacao = verificarAdicao(item, quantidadePorItem[item.id] ?? 0, Boolean(barraca.estoque_bloqueia))
    if (!verificacao.ok) {
      mostrarToast(`${item.nome}: ${verificacao.mensagem}`, { variante: 'aviso', icone: 'error' })
      return
    }
    if (verificacao.aviso) mostrarToast(`${item.nome}: ${verificacao.aviso}`, { variante: 'aviso', icone: 'error' })
    setOpcoesPorLinha((atual) => ({
      ...atual,
      [chave]: {
        itemId: item.id,
        opcaoIds,
        precoUnitarioCentavos: precoUnitario(item.preco_centavos, grupos, opcaoIds),
        resumo: resumoEscolhas(grupos, opcaoIds),
        snapshot: snapshotOpcoes(grupos, opcaoIds),
      },
    }))
    setCarrinho((atual) => ({ ...atual, [chave]: (atual[chave] ?? 0) + 1 }))
    definirObservacaoItem(chave, obs)
    setItemSeletor(null)
  }

  /** Toque no + de um item de Preço aberto: abre a folha de valor (a linha só entra ao confirmar). */
  function abrirValorLivre(item: Item) {
    setItemValorLivre(item)
  }

  /** Cada confirmação cria uma linha própria (quantidade 1, nunca soma com outro valor). */
  function confirmarValorLivre(item: Item, centavos: number, obs: string) {
    const chave = chaveValorLivre(item.id, crypto.randomUUID())
    setOpcoesPorLinha((atual) => ({
      ...atual,
      [chave]: { itemId: item.id, opcaoIds: [], precoUnitarioCentavos: centavos, resumo: '', snapshot: [] },
    }))
    setCarrinho((atual) => ({ ...atual, [chave]: 1 }))
    definirObservacaoItem(chave, obs)
    setItemValorLivre(null)
  }

  /** "−" de item com opções: tira uma unidade da última linha adicionada daquele item. */
  function decrementarComOpcoes(itemId: string) {
    const chave = Object.keys(carrinho)
      .filter((k) => (opcoesPorLinha[k]?.itemId ?? k) === itemId)
      .pop()
    if (chave) decrementar(chave)
  }

  function incrementar(itemId: string) {
    // Estoque: com o bloqueio ligado não passa do saldo conhecido; desligado deixa passar
    // e avisa na hora. Item sem controle de estoque nunca é afetado.
    const item = itens.find((i) => i.id === itemId)
    if (item) {
      const verificacao = verificarAdicao(item, carrinho[itemId] ?? 0, Boolean(barraca.estoque_bloqueia))
      if (!verificacao.ok) {
        mostrarToast(`${item.nome}: ${verificacao.mensagem}`, { variante: 'aviso', icone: 'error' })
        return
      }
      if (verificacao.aviso) mostrarToast(`${item.nome}: ${verificacao.aviso}`, { variante: 'aviso', icone: 'error' })
    }
    setCarrinho((atual) => ({ ...atual, [itemId]: (atual[itemId] ?? 0) + 1 }))
  }

  function decrementar(itemId: string) {
    setCarrinho((atual) => {
      const quantidadeAtual = atual[itemId] ?? 0
      if (quantidadeAtual <= 1) {
        const copia = { ...atual }
        delete copia[itemId]
        return copia
      }
      return { ...atual, [itemId]: quantidadeAtual - 1 }
    })
  }

  /** Troca o carrinho pelos itens do último pedido do cliente (preço de hoje) e leva os dados dele para Confirmar. */
  function repetirPedido(pedido: PedidoAntigo) {
    setRepetindo(false)
    const r = remontarCarrinho(pedido.itens_do_pedido, itens, gruposDoItem)
    const aviso = r.ignorados.length > 0 ? `Ficou de fora, adicione à mão se quiser: ${r.ignorados.join(', ')}.` : null
    if (Object.keys(r.carrinho).length === 0) {
      mostrarToast(aviso ?? 'Esse pedido não tem itens para repetir.', { variante: 'aviso', icone: 'error', duracaoMs: 8000 })
      return
    }
    setCarrinho(r.carrinho)
    setOpcoesPorLinha(r.opcoesPorLinha)
    setObservacaoPorItem(r.observacaoPorItem)

    const { nome, telefone } = clienteDoPedido(pedido)
    setClienteNomeHerdado(nome)
    setClienteTelefoneHerdado(telefone)
    setEntregaHerdada(
      pedido.entrega_rua
        ? {
            nome,
            telefone,
            rua: pedido.entrega_rua,
            numero: pedido.entrega_numero ?? '',
            bairro: pedido.entrega_bairro ?? '',
            referencia: pedido.entrega_referencia ?? '',
          }
        : { nome, telefone, rua: '', numero: '', bairro: '', referencia: '' },
    )
    // Mesa travada (comanda) não muda de modo; mesa antiga também não é repetida.
    const tipo = tipoDoPedido(pedido)
    if (!comandaMesaRecebida && tipo !== 'mesa' && modosDisponiveis.includes(tipo)) selecionarModo(tipo)

    mostrarToast(aviso ?? 'Pedido repetido. Confira antes de enviar.', {
      variante: aviso ? 'aviso' : 'sucesso',
      icone: aviso ? 'error' : 'check',
      duracaoMs: aviso ? 8000 : 3000,
    })
  }

  function limparFormulario() {
    setCarrinho({})
    setOpcoesPorLinha({})
    setMesa('')
    setTipoAtendimento(modoInicial(modosDisponiveis))
    setObservacao('')
    setObservacaoPorItem({})
  }

  function selecionarModo(modo: TipoAtendimento) {
    setTipoAtendimento(modo)
    if (modo !== 'mesa') setMesa('')
  }

  function alternarModoVisualizacao() {
    setModoVisualizacao((atual) => {
      const novo: ModoVisualizacaoCardapio = atual === 'lista' ? 'grade' : 'lista'
      try {
        window.localStorage.setItem(CHAVE_MODO_VISUALIZACAO, novo)
      } catch {
        // localStorage indisponível — a escolha vale só pra essa sessão
      }
      return novo
    })
  }

  function definirObservacaoItem(itemId: string, texto: string) {
    setObservacaoPorItem((atual) => {
      if (!texto.trim()) {
        const copia = { ...atual }
        delete copia[itemId]
        return copia
      }
      // Sem trim: as quebras de linha marcam de qual prato é cada observação.
      return { ...atual, [itemId]: texto }
    })
  }

  function verNota() {
    if (totalItens === 0) return
    // Comanda aberta: a mesa identifica a comanda, então não pode ir vazia.
    if (modoUsaComanda(barraca, tipoEfetivo) && normalizarMesa(mesa) === '') {
      setErroMesaComanda(true)
      return
    }
    // Bloqueio ligado: o carrinho pode ter ficado acima do saldo (saldo atualizado depois
    // de adicionar). Só com o saldo que este aparelho conhece, nunca por rede.
    if (barraca.estoque_bloqueia) {
      const excessos = excessosDoCarrinho(itens, quantidadePorItem)
      if (excessos.length > 0) {
        mostrarToast(`Passa do estoque — ${mensagemExcessos(excessos)}`, { variante: 'aviso', icone: 'error', duracaoMs: 6000 })
        return
      }
    }
    navigate(`/${barraca.slug}/confirmar`, {
      state: {
        carrinho,
        itens,
        mesa: tipoEfetivo === 'mesa' ? mesa : '',
        viagem,
        tipoAtendimento: tipoEfetivo,
        observacao,
        entregaDireta: entregaDiretaHerdada,
        observacaoPorItem,
        opcoesPorLinha,
        entrega: tipoEfetivo === 'entrega' ? entregaHerdada : undefined,
        clienteNome: clienteNomeHerdado,
        clienteTelefone: clienteTelefoneHerdado,
        aceitaPromocoes: aceitaPromocoesHerdado,
        clienteChegou: clienteChegouHerdado,
        comandaMesa: comandaMesaRecebida ?? undefined,
      } satisfies EstadoParaConfirmar,
    })
  }

  // Confirmação pós-envio: sem mockup de referência nesta fase (só a tela de
  // seleção de itens tem). Linguagem visual emprestada da Chamada (overline
  // da marca, número herói), mas com o glow atmosférico normal — essa tela é
  // pro operador, não pro balcão, não precisa do contraste absoluto da Chamada.
  if (senha !== null) {
    // entregaDireta nunca recebe senha (set_senha_pedido.sql pula a geração
    // de propósito) — precisa do próprio estado visual, senão fica preso em
    // "aguardando" pra sempre (valor null nunca deixa de ser null aqui).
    const aguardandoSenha = !senha.entregaDireta && senha.valor === null

    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
        <span className="text-xs font-semibold uppercase tracking-[0.08em] text-mesa-orange-500">
          {barraca.nome}
        </span>
        <span className="text-xs font-semibold uppercase tracking-[0.08em] text-mesa-text-secondary">
          Pedido enviado
        </span>

        {senha.entregaDireta ? (
          <Icone
            nome="check_circle"
            size={80}
            preenchido
            className="text-mesa-success-700 dark:text-mesa-success-500"
          />
        ) : aguardandoSenha ? (
          <Icone
            nome="progress_activity"
            size={64}
            className="animate-spin text-mesa-text-tertiary"
          />
        ) : (
          <span className="text-[96px] font-bold leading-[104px] tracking-tight text-mesa-success-700 dark:text-mesa-success-500">
            {senha.comandaMesa ? `Mesa ${senha.comandaMesa}` : senha.valor}
          </span>
        )}
        {senha.comandaMesa && !aguardandoSenha && senha.valor !== null && (
          <span className="text-sm font-semibold text-mesa-text-secondary">senha {senha.valor}</span>
        )}

        {senha.entregaDireta ? (
          <span className="inline-flex items-center gap-2 rounded-mesa-balao bg-mesa-success-50 px-4 py-2 text-sm font-semibold text-mesa-success-700 dark:bg-mesa-success-500/15 dark:text-mesa-success-500">
            <Icone nome="local_shipping" size={16} />
            Entregue direto — sem senha, não passou pela cozinha
          </span>
        ) : aguardandoSenha ? (
          <span className="inline-flex items-center gap-2 rounded-mesa-balao bg-mesa-neutral-100 px-4 py-2 dark:bg-mesa-neutral-800">
            <span
              className="size-2 animate-pulse rounded-mesa-full bg-mesa-neutral-400"
              aria-hidden
            />
            <span className="text-sm font-medium text-mesa-text-secondary">
              {senhaDemorando
                ? 'Demorando mais que o normal — o pedido segue na fila e será enviado assim que a conexão permitir.'
                : 'Gerando a senha...'}
            </span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 rounded-mesa-balao bg-mesa-success-50 px-4 py-2 text-sm font-semibold text-mesa-success-700 dark:bg-mesa-success-500/15 dark:text-mesa-success-500">
            <Icone nome="check" size={16} />
            Enviado para a cozinha
          </span>
        )}

        {senha.entrega && (
          <ChamarEntregador
            dados={senha.entrega}
            senha={senha.valor}
            aguardandoSenha={aguardandoSenha}
            pedidoId={senha.pedidoId}
          />
        )}

        {senha.comandaMesa && (
          <div className="mt-4 flex w-full max-w-xs flex-col gap-2">
            <Button
              size="xl"
              onClick={() => {
                limparFormulario()
                setSenha(null)
                navigate(`/${barraca.slug}/lancar`, {
                  replace: true,
                  state: { tipoAtendimento: 'mesa', comandaMesa: senha.comandaMesa },
                })
              }}
            >
              Adicionar à Mesa {senha.comandaMesa}
            </Button>
            <Button size="xl" variant="outline" onClick={() => navigate(`/${barraca.slug}/mesas`)}>
              Ver Mesa {senha.comandaMesa}
            </Button>
          </div>
        )}

        <Button
          size="xl"
          variant={senha.comandaMesa ? 'ghost' : 'primary'}
          onClick={() => {
            limparFormulario()
            setSenha(null)
          }}
          className="mt-4 w-full max-w-xs"
        >
          Novo pedido
        </Button>
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="px-6 pt-[calc(env(safe-area-inset-top)+20px)]">
        <CabecalhoPagina
          titulo="Lançar Pedido"
          acoes={
            <>
              <div className="flex flex-col items-end gap-1.5">
                <Badge variant={online ? 'success' : 'warning'} dot>
                  <span className="max-[479px]:sr-only">{online ? 'Online' : 'Offline'}</span>
                </Badge>
                {pendentes > 0 && (
                  <Badge variant="neutral">
                    {pendentes} pendente{pendentes === 1 ? '' : 's'}
                  </Badge>
                )}
              </div>
              <button
                type="button"
                onClick={alternarTema}
                aria-label={escuro ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
                className={classesBotaoIcone()}
              >
                {escuro ? <Icone nome="light_mode" size={20} /> : <Icone nome="dark_mode" size={20} />}
              </button>
            </>
          }
        />
      </div>

      {!online && (
        <p className="mx-6 mt-4 rounded-mesa-md border-l-[3px] border-mesa-orange-500 bg-mesa-orange-50 p-3 text-sm font-medium text-mesa-orange-700 dark:bg-mesa-orange-500/15 dark:text-mesa-orange-400">
          Sem conexão — os pedidos serão enviados quando a rede voltar
        </p>
      )}

      <div className="flex-1 overflow-y-auto px-6 pb-[calc(10rem+env(safe-area-inset-bottom))] pt-5 md:mx-auto md:w-full md:max-w-5xl">
        <Input
          type="search"
          value={buscaItem}
          onChange={(e) => setBuscaItem(e.target.value)}
          onClear={() => setBuscaItem('')}
          placeholder="Buscar item do cardápio"
          aria-label="Buscar item do cardápio"
        />

        <Button
          variant="outline"
          size="md"
          icon={<Icone nome="person" size={16} />}
          disabled={!online || itens.length === 0}
          onClick={() => setRepetindo(true)}
          className="mt-3 w-full"
        >
          {online ? 'Repetir pedido de cliente' : 'Repetir pedido (precisa de internet)'}
        </Button>

        {modosDisponiveis.length > 1 && !(comandaMesaRecebida && tipoEfetivo === 'mesa') && (
          <div className="mt-4">
            <SegmentedControl
              aria-label="Tipo de atendimento"
              items={modosDisponiveis.map((modo) => ({ label: ROTULO_MODO[modo], sublabel: ajudaDoModo(modo, barraca) }))}
              activeIndex={modosDisponiveis.indexOf(tipoEfetivo)}
              onChange={(indice) => selecionarModo(modosDisponiveis[indice])}
            />
          </div>
        )}

        {tipoEfetivo && (
          <p className="mt-2 text-xs text-mesa-text-secondary">{avisoCozinha(tipoEfetivo)}</p>
        )}

        {tipoEfetivo === 'mesa' && (
          <Input
            value={mesa}
            onChange={(e) => {
              setMesa(e.target.value)
              setErroMesaComanda(false)
            }}
            placeholder="Número ou nome da mesa"
            aria-label="Mesa"
            className="mt-3"
            autoFocus={!comandaMesaRecebida}
            readOnly={Boolean(comandaMesaRecebida)}
          />
        )}
        {erroMesaComanda && tipoEfetivo === 'mesa' && (
          <p role="alert" className="mt-2 text-sm font-semibold text-mesa-error-500">
            Informe a mesa para abrir ou adicionar à comanda.
          </p>
        )}

        <div className="mt-6">
          {carregandoItens && (
            <p className="py-8 text-center text-sm text-mesa-text-secondary">
              Carregando cardápio...
            </p>
          )}

          {!carregandoItens && erroItens && (
            <p className="py-8 text-center text-sm text-mesa-error-500">
              Não foi possível carregar o cardápio.
            </p>
          )}

          {!carregandoItens && !erroItens && itens.length === 0 && (
            <div className="flex flex-col items-center gap-3 rounded-mesa-xl border border-dashed border-mesa-border-default py-10 text-center">
              <span className="flex size-14 items-center justify-center rounded-mesa-full bg-mesa-orange-50 text-mesa-orange-700 dark:bg-mesa-orange-500/15 dark:text-mesa-orange-400">
                <Icone nome="restaurant" size={28} />
              </span>
              <div className="px-6">
                <p className="text-base font-semibold text-mesa-text-primary">Seu cardápio está vazio</p>
                <p className="mt-1 text-sm text-mesa-text-secondary">
                  Cadastre os itens que sua barraca vende antes de lançar o primeiro pedido.
                </p>
              </div>
              <Button
                size="md"
                icon={<Icone nome="add" size={16} />}
                onClick={() => navigate(`/${barraca.slug}/ajustes/cardapio`)}
              >
                Cadastrar itens no Cardápio
              </Button>
            </div>
          )}

          {!carregandoItens &&
            !erroItens &&
            itens.length > 0 &&
            !buscaItem.trim() &&
            chipsCategoria.length > 0 && (
            <div
              ref={chipsRef}
              onPointerDown={aoPressionarChips}
              onPointerMove={aoMoverChips}
              onPointerUp={aoSoltarChips}
              onPointerLeave={aoSoltarChips}
              onClickCapture={aoClicarChipsCapturando}
              className="rolagem-sem-barra mb-4 flex cursor-grab gap-2 overflow-x-auto pb-1 active:cursor-grabbing"
            >
              <Chip
                variant={filtroEfetivo === 'todos' ? 'teal' : 'plain'}
                checked={filtroEfetivo === 'todos'}
                onClick={() => setFiltroAtivo('todos')}
                className="shrink-0"
              >
                Todos
              </Chip>
              {chipsCategoria.map((chip) => (
                <Chip
                  key={chip.id}
                  variant={filtroEfetivo === chip.id ? 'teal' : 'plain'}
                  checked={filtroEfetivo === chip.id}
                  onClick={() => setFiltroAtivo(chip.id)}
                  className="shrink-0"
                >
                  {chip.nome} · {chip.quantidade}
                </Chip>
              ))}
            </div>
            )}

          {!carregandoItens && !erroItens && !buscaItem.trim() && nomeSecaoAtiva && itensFiltrados.length > 0 && (
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 font-mesa-sans text-xs font-semibold uppercase tracking-wider text-mesa-text-secondary">
                <span className="size-1.5 shrink-0 rounded-mesa-full bg-current" aria-hidden />
                {nomeSecaoAtiva}
                <span className="text-mesa-text-tertiary">
                  · {itensFiltrados.length} {itensFiltrados.length === 1 ? 'item' : 'itens'}
                </span>
              </h2>
              <Button
                variant="outline"
                size="sm"
                icon={<Icone nome={modoVisualizacao === 'lista' ? 'grid_view' : 'list'} size={16} />}
                onClick={alternarModoVisualizacao}
                className="shrink-0"
                aria-label={
                  modoVisualizacao === 'lista'
                    ? 'Mudar para visualização em grade'
                    : 'Mudar para visualização em lista'
                }
              >
                {modoVisualizacao === 'lista' ? 'View' : 'Tiles'}
              </Button>
            </div>
          )}

          {!carregandoItens && !erroItens && itensFiltrados.length === 0 && itens.length > 0 && (
            <p className="py-8 text-center text-sm text-mesa-text-secondary">
              {buscaItem.trim() ? `Nenhum item encontrado pra "${buscaItem}".` : 'Nenhum item nesta categoria.'}
            </p>
          )}

          {!carregandoItens &&
            !erroItens &&
            gruposExibidos.map((grupo) => (
              <section key={grupo.id} className="mb-6 last:mb-0">
                {grupo.titulo && (
                  <h3 className="mb-3 flex items-center gap-1.5 font-mesa-sans text-sm font-bold text-mesa-text-primary">
                    {grupo.titulo}
                    <span className="text-xs font-medium text-mesa-text-tertiary">· {grupo.itens.length}</span>
                  </h3>
                )}
                {modoVisualizacao === 'lista' ? (
                  <div className="flex flex-col gap-3">
                    {grupo.itens.map((item) => {
                      const indicePopular = idsMaisPedidos.indexOf(item.id)
                      return (
                        <CardItemCardapio
                          key={item.id}
                          item={item}
                          quantidade={quantidadePorItem[item.id] ?? 0}
                          observacao={observacaoPorItem[item.id] ?? ''}
                          posicaoPopular={indicePopular === -1 ? null : indicePopular}
                          comOpcoes={gruposDoItem(item.id).length > 0 || Boolean(item.preco_aberto)}
                          precoCard={precoAPartirDe(item.preco_centavos, gruposDoItem(item.id))}
                          totalCard={totalDoItem(item.id)}
                          onIncrementar={() =>
                            item.preco_aberto
                              ? abrirValorLivre(item)
                              : gruposDoItem(item.id).length > 0
                                ? abrirSeletor(item)
                                : incrementar(item.id)
                          }
                          onDecrementar={() =>
                            item.preco_aberto || gruposDoItem(item.id).length > 0
                              ? decrementarComOpcoes(item.id)
                              : decrementar(item.id)
                          }
                          onAbrirObservacao={() => setItemObservacaoAberta(item)}
                        />
                      )
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-4">
                    {grupo.itens.map((item) => {
                      const indicePopular = idsMaisPedidos.indexOf(item.id)
                      return (
                        <CardItemCardapioGrade
                          key={item.id}
                          item={item}
                          quantidade={quantidadePorItem[item.id] ?? 0}
                          observacao={observacaoPorItem[item.id] ?? ''}
                          posicaoPopular={indicePopular === -1 ? null : indicePopular}
                          comOpcoes={gruposDoItem(item.id).length > 0 || Boolean(item.preco_aberto)}
                          precoCard={precoAPartirDe(item.preco_centavos, gruposDoItem(item.id))}
                          onIncrementar={() =>
                            item.preco_aberto
                              ? abrirValorLivre(item)
                              : gruposDoItem(item.id).length > 0
                                ? abrirSeletor(item)
                                : incrementar(item.id)
                          }
                          onDecrementar={() =>
                            item.preco_aberto || gruposDoItem(item.id).length > 0
                              ? decrementarComOpcoes(item.id)
                              : decrementar(item.id)
                          }
                          onAbrirObservacao={() => setItemObservacaoAberta(item)}
                        />
                      )
                    })}
                  </div>
                )}
              </section>
            ))}
        </div>
      </div>

      {totalItens > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] flex flex-col gap-2 px-4 pb-3 md:inset-x-auto md:left-1/2 md:w-full md:max-w-5xl md:-translate-x-1/2 md:px-6">
          {itensSemPreco > 0 && (
            <p className="text-center text-xs font-medium text-mesa-text-secondary">
              {itensSemPreco === 1 ? '1 item sem preço' : `${itensSemPreco} itens sem preço`}
            </p>
          )}

          <div className="overflow-hidden rounded-mesa-lg bg-mesa-neutral-900 shadow-mesa-3">
            <div className="flex justify-center border-b border-white/10">
              <button
                type="button"
                onClick={limparFormulario}
                className="min-h-11 px-4 text-sm font-medium text-white/70 outline-none transition-colors hover:text-white"
              >
                Limpar pedido
              </button>
            </div>

            <button
              type="button"
              onClick={verNota}
              className="flex w-full items-center justify-between gap-3 py-4 pl-5 pr-2 text-left text-white outline-none transition-transform active:scale-[0.99]"
            >
              <span>
                <span className="block text-sm text-white/80">
                  {totalItens} {totalItens === 1 ? 'item selecionado' : 'itens selecionados'}
                </span>
                <span className="block font-mesa-display text-2xl font-bold leading-tight">
                  {formatarPrecoBR(totalCentavos)}
                </span>
              </span>
              {/* Único elemento mostarda desta tela ("um primário por
                  tela") — tudo o mais nessa barra é tinta/branco. */}
              <span className="flex shrink-0 items-center gap-1.5 rounded-mesa-full bg-mesa-orange-500 px-4 py-2.5 text-sm font-semibold text-mesa-neutral-900 hover:bg-mesa-orange-400">
                Ver nota
                <Icone nome="arrow_forward" size={16} />
              </span>
            </button>
          </div>
        </div>
      )}

      {repetindo && (
        <RepetirPedidoSheet
          barracaId={barraca.id}
          carrinhoVazio={totalItens === 0}
          onRepetir={repetirPedido}
          onClose={() => setRepetindo(false)}
        />
      )}

      {itemValorLivre && (
        <FolhaValorLivre
          key={itemValorLivre.id}
          nomeItem={itemValorLivre.nome}
          onClose={() => setItemValorLivre(null)}
          onConfirmar={(centavos, obs) => confirmarValorLivre(itemValorLivre, centavos, obs)}
        />
      )}

      {itemSeletor && (
        <SeletorOpcoes
          key={itemSeletor.id}
          nomeItem={itemSeletor.nome}
          precoBaseCentavos={itemSeletor.preco_centavos}
          grupos={gruposDoItem(itemSeletor.id)}
          onClose={() => setItemSeletor(null)}
          onConfirmar={(ids, obs) => confirmarOpcoes(itemSeletor, ids, obs)}
        />
      )}

      <BottomSheet
        open={itemObservacaoAberta !== null}
        onClose={() => setItemObservacaoAberta(null)}
        aria-label="Observação do item"
      >
        {itemObservacaoAberta && (
          <ObservacaoItemForm
            item={itemObservacaoAberta}
            quantidade={quantidadePorItem[itemObservacaoAberta.id] ?? 1}
            valorInicial={observacaoPorItem[itemObservacaoAberta.id] ?? ''}
            onSalvar={(texto) => {
              definirObservacaoItem(itemObservacaoAberta.id, texto)
              setItemObservacaoAberta(null)
            }}
          />
        )}
      </BottomSheet>
    </div>
  )
}

function ObservacaoItemForm({
  item,
  quantidade,
  valorInicial,
  onSalvar,
}: {
  item: Item
  quantidade: number
  valorInicial: string
  onSalvar: (texto: string) => void
}) {
  const [porPrato, setPorPrato] = useState(() => quantidade > 1 && ehPorPrato(valorInicial))
  const [textos, setTextos] = useState(() => observacoesDosPratos(valorInicial, quantidade))
  const campos = porPrato ? textos : textos.slice(0, 1)

  return (
    <>
      <h2 className="text-lg font-semibold text-mesa-text-primary">Observação · {item.nome}</h2>
      <p className="mt-1 text-sm text-mesa-text-secondary">
        Só pra esse item — restrição, ponto do prato, etc.
      </p>
      {quantidade > 1 && (
        <div className="mt-3 flex gap-2">
          <Chip checked={!porPrato} onClick={() => setPorPrato(false)}>Igual para todos</Chip>
          <Chip checked={porPrato} onClick={() => setPorPrato(true)}>Uma por prato</Chip>
        </div>
      )}
      <div className="mt-4 flex max-h-[50dvh] flex-col gap-3 overflow-y-auto">
        {campos.map((texto, i) => (
          <div key={i}>
            {porPrato && <p className="mb-1 text-sm font-semibold text-mesa-text-primary">Prato {i + 1}</p>}
            <Textarea
              autoFocus={i === 0}
              value={texto}
              onChange={(e) => setTextos((atual) => atual.map((t, j) => (j === i ? e.target.value : t)))}
              placeholder="Ex.: sem cebola, alergia a amendoim"
              aria-label={porPrato ? `Observação do prato ${i + 1}` : 'Observação do item'}
              rows={porPrato ? 2 : 3}
            />
          </div>
        ))}
      </div>
      <Button
        size="xl"
        onClick={() => onSalvar(porPrato ? juntarObservacoes(textos) : textos[0].replace(/\s*\n\s*/g, ' ').trim())}
        className="mt-4 w-full"
      >
        Salvar
      </Button>
    </>
  )
}
