export type RegimeTributario = 'simples_nacional' | 'mei'
export type AmbienteFiscal = 'homologacao' | 'producao'
export type LarguraPapel = '58mm' | '80mm'
export type TipoAtendimento = 'mesa' | 'balcao' | 'retirada' | 'entrega'

export type Barraca = {
  id: string
  nome: string
  slug: string
  logo_url: string | null
  modo: 'claro' | 'escuro'
  verde_ate: number
  amarelo_ate: number
  criada_em: string
  metodos_pagamento_ativos: string[]
  taxa_debito_bps: number | null
  taxa_credito_bps: number | null
  /** Taxa do vale alimentação/refeição (opt-in; ausente = cache antigo, vale sem taxa). */
  taxa_vale_alimentacao_bps?: number | null
  taxa_vale_refeicao_bps?: number | null
  fiscal_habilitado: boolean
  fiscal_regime_tributario: RegimeTributario | null
  fiscal_ambiente: AmbienteFiscal
  cnpj: string | null
  impressora_habilitada: boolean
  impressora_endereco: string | null
  impressora_nome: string | null
  impressora_largura_papel: LarguraPapel
  pagamento_online_habilitado: boolean
  /** Provedor do Pix online ('mercadopago' = padrão; cache antigo sem o campo vale Mercado Pago). */
  pagamento_provedor?: string
  /** Validade do QR do Pix em minutos (35..60; ausente = 35). */
  pix_expiracao_minutos?: number
  /** WhatsApp do dono (só dígitos) e liga/desliga do "Pagar na entrega" no cardápio. */
  whatsapp_pedidos?: string | null
  pagar_na_entrega_habilitado?: boolean
  /** "Pagar depois" em Retirada e Entrega (padrão false). Ausente em banco/cache de antes da migration. */
  pagamento_depois_habilitado?: boolean
  /** Comanda aberta na Mesa e taxa de serviço (padrão false/false/1000 = 10%). Ausentes em banco/cache de antes da migration. */
  comanda_aberta_habilitada?: boolean
  taxa_servico_habilitada?: boolean
  taxa_servico_bps?: number
  /** Incluir a taxa de serviço da comanda na NFC-e (padrão false = fora da nota). Ausente antes da migration. */
  nfce_incluir_taxas?: boolean
  /** Estoque: true = bloqueia a venda acima do saldo; false/ausente = só avisa (padrão). */
  estoque_bloqueia?: boolean
  /** Coluna "Saiu para entrega" no kanban (só com Entrega ligada; padrão false). Ausente em banco/cache de antes da migration. */
  saiu_entrega_habilitado?: boolean
  /** false = barraca sem cozinha: pedido nasce entregue e Cozinha/Chamada somem (migration 20261108100000). Ausente = usa cozinha. */
  usa_cozinha?: boolean
  /** Assistente de configuração inicial (migration 20261020100000). Opcionais: banco/cache de antes não têm. */
  categoria_negocio?: string | null
  /** Kit inicial aplicado (migration 20261021110000). Opcional: banco/cache de antes não têm. */
  kit_aplicado?: string | null
  kit_aplicado_em?: string | null
  kit_elegivel?: boolean
  endereco_cep?: string | null
  endereco_rua?: string | null
  endereco_numero?: string | null
  endereco_complemento?: string | null
  endereco_bairro?: string | null
  endereco_cidade?: string | null
  endereco_uf?: string | null
  sem_cnpj?: boolean
  onboarding_etapa?: number
  onboarding_concluido_em?: string | null
  checklist_oculto_ate?: string | null
  /** Cupons por código no cardápio digital (padrão false). Ausente em banco/cache de antes da migration. */
  cupons_habilitado?: boolean
  /** Cashback do cardápio digital (padrão false; a barraca financia). Ausentes em banco/cache de antes da migration. */
  cashback_habilitado?: boolean
  cashback_percentual_bp?: number
  cashback_validade_dias?: number
  cashback_teto_uso_pct?: number
  /** Quando o dono viu o aviso de passivo e do contador; obrigatório para ligar. */
  cashback_termo_aceito_em?: string | null
  /** Atendente IA do WhatsApp (padrão false). Ausentes em banco/cache de antes da migration. */
  ia_habilitada?: boolean
  ia_texto_livre?: string | null
  ia_whatsapp_dono?: string | null
  ia_codigo?: string | null
  /** Preenchido só quando o dono do número responde CONFIRMAR no WhatsApp (rota assinada do CRM). */
  ia_whatsapp_dono_confirmado_em?: string | null
  ia_dono_confirmacao_pedida_em?: string | null
  /** Perfil do cliente final exigido no fechamento (padrão false). */
  perfil_cliente_obrigatorio?: boolean
  /** SAI-010a: a loja usa variações/adicionais no cardápio (padrão false). Ausente em cache antigo. */
  opcoes_habilitado?: boolean
  /** Fuso da barraca (padrão America/Sao_Paulo; só os do Brasil) e interruptor de bloqueio fora do horário. */
  fuso?: string
  bloquear_fora_do_horario?: boolean
  imagem_capa_url: string | null
  /** Item em destaque no topo do cardápio público; NULL = sem destaque. */
  item_destaque_id?: string | null
  mostrar_horario_pedido: boolean
  /** Emitente fiscal e PROCON (cupom da NFC-e). Opcionais: cache local anterior à migration não tem. */
  emitente_razao_social?: string | null
  emitente_inscricao_estadual?: string | null
  emitente_telefone?: string | null
  emitente_endereco?: string | null
  procon_endereco?: string | null
  /** Alíquota aproximada de tributos (Lei 12.741) em pontos-base. */
  tributos_aprox_bps?: number | null
  /** Opcional: cache local de antes da migration não tem o campo — usar `modosAtivos()`. */
  modos_atendimento?: TipoAtendimento[]
  /** Opcionais: cache local de antes da migration não tem os campos — usar `configTaxaEntrega()`. */
  taxa_entrega_habilitada?: boolean
  taxa_entrega_centavos?: number
  taxa_entrega_editavel?: boolean
  /** Aviso "pedido pronto" por WhatsApp: liga/desliga (padrão ligado) e mensagens com {nome} {senha} {barraca}. */
  aviso_pronto_habilitado?: boolean
  msg_pedido_pronto?: string | null
  msg_pedido_pronto_entrega?: string | null
  /** Avisos de status por WhatsApp (config por aviso) e estado da conexão avisado pelo CRM. */
  whatsapp_avisos?: Record<string, { ativo: boolean; texto: string | null }> | null
  whatsapp_status?: 'conectado' | 'desconectado' | 'caiu' | null
  whatsapp_status_em?: string | null
  /** Disparos (fase 3): módulo pago (só a plataforma liga) e avaliação pós-entrega; texto null = padrão. */
  whatsapp_disparos_habilitado?: boolean
  avaliacao_ativa?: boolean
  avaliacao_texto?: string | null
  /** Bairro fora da lista: cobra a taxa padrão ou bloqueia (cache antigo sem o campo = taxa padrão). */
  entrega_bairro_nao_listado?: PoliticaBairroNaoListado
}

/** Cliente final da barraca (cadastro pra pedidos de entrega). */
export type PoliticaBairroNaoListado = 'taxa_padrao' | 'bloquear'

export type TaxaEntregaBairro = {
  id: string
  barraca_id: string
  /** Como o dono digitou. */
  bairro: string
  /** Minúsculo, sem acento (gerado por trigger). */
  bairro_normalizado: string
  valor_centavos: number
  ativo: boolean
  criado_em: string
}

export type ClienteFinal = {
  id: string
  barraca_id: string
  nome: string
  /** Só dígitos (DDD + número). */
  telefone: string
  /** Null em perfil criado só por telefone (sem endereço ainda). */
  rua: string | null
  numero: string | null
  bairro: string | null
  referencia: string | null
  /** Perfil do cliente final: ausentes em banco/cache de antes da migration. */
  telefone_confirmado_em?: string | null
  consentimento_marketing_em?: string | null
  criado_em: string
  atualizado_em: string
}

export type HorarioFuncionamento = {
  id: string
  barraca_id: string
  dia_semana: number
  aberto: boolean
  hora_abertura: string | null
  hora_fechamento: string | null
}

export type Item = {
  id: string
  barraca_id: string
  nome: string
  ativo: boolean
  ordem: number
  preco_centavos: number
  categoria_id: string | null
  foto_url: string | null
  descricao: string | null
  ncm: string | null
  cfop: string | null
  unidade_comercial: string | null
  esgotado: boolean
  popular: boolean
  /** Saldo do estoque; NULL = não controla estoque. Opcional: cache/linha antiga não tem. */
  estoque_qtd?: number | null
  /** true quando o `esgotado` foi ligado pelo sistema (saldo <= 0), não pelo dono. */
  estoque_esgotado_auto?: boolean
  /** "Preço aberto" (valor livre): o operador digita o valor na venda. Opcional: banco/cache de antes da migration não têm. */
  preco_aberto?: boolean
}

export type MotivoMovimentoEstoque = 'venda' | 'cancelamento' | 'remocao' | 'ajuste'

export type MovimentoEstoque = {
  id: string
  barraca_id: string
  item_id: string
  item_pedido_id: string | null
  pedido_id: string | null
  delta: number
  motivo: MotivoMovimentoEstoque
  saldo_apos: number | null
  observacao: string | null
  criado_em: string
}

export type BannerCardapio = {
  id: string
  barraca_id: string
  imagem_url: string
  titulo: string | null
  cta_texto: string | null
  ordem: number
  ativo: boolean
  criado_em: string
}

export type Categoria = {
  id: string
  barraca_id: string
  nome: string
  ordem: number
  criada_em: string
}

export type CustoDiario = {
  id: string
  barraca_id: string
  data: string
  valor_centavos: number
}

export type StatusCaixa = 'aberto' | 'fechado'

export type Caixa = {
  id: string
  barraca_id: string
  data: string
  status: StatusCaixa
  valor_abertura_centavos: number
  observacao_abertura: string | null
  aberto_em: string
  valor_fechamento_centavos: number | null
  valor_esperado_centavos: number | null
  diferenca_centavos: number | null
  observacao_fechamento: string | null
  fechado_em: string | null
  criado_em: string
}

export type TipoMovimentoCaixa = 'sangria' | 'suprimento'

export type MovimentoCaixa = {
  id: string
  barraca_id: string
  caixa_id: string
  tipo: TipoMovimentoCaixa
  valor_centavos: number
  motivo: string | null
  criado_em: string
}

export type StatusPedido = 'a_fazer' | 'pronto' | 'saiu_entrega' | 'entregue' | 'cancelado'

export type Pedido = {
  id: string
  barraca_id: string
  senha: number
  data_operacao: string
  mesa: string | null
  /** "Não consome no local": Retirada OU Entrega. */
  viagem: boolean
  /** NULL em pedido antigo / cardápio digital — derivar com `tipoDoPedido()`. */
  tipo_atendimento: TipoAtendimento | null
  /** Dados de entrega (só em pedido de Entrega) e taxa cobrada, em centavos. */
  /** Nome do cliente, opcional em qualquer modo (criar_pedido v7). */
  cliente_nome?: string | null
  /** WhatsApp opcional (só dígitos) só pra avisar "pedido pronto" (criar_pedido v8). */
  cliente_telefone?: string | null
  cliente_avisado_em?: string | null
  entrega_nome?: string | null
  entrega_telefone?: string | null
  entrega_rua?: string | null
  entrega_numero?: string | null
  entrega_bairro?: string | null
  entrega_referencia?: string | null
  taxa_entrega_centavos?: number
  /** Taxa Sai aê (marketplace): > 0 só em pedido pago online pelo OAuth do Mercado Pago. Ausente em banco de antes. */
  taxa_plataforma_centavos?: number
  /** Pago online pelo OAuth do vendedor, com ou sem taxa (cliente pode recusar a taxa). Ausente em banco de antes. */
  pago_online_oauth?: boolean
  /** Link do entregador (/e/:token): só pedido de Entrega novo; NULL nos antigos. */
  entrega_token?: string | null
  /** Cupom (v2): cópia do código e do desconto na hora da venda; o desconto fica À PARTE dos itens. */
  cupom_id?: string | null
  cupom_codigo?: string | null
  desconto_cupom_centavos?: number
  /** Desconto dado pelo operador no balcão (migration 20261206150000), À PARTE dos itens; motivo opcional. */
  desconto_manual_centavos?: number
  desconto_manual_motivo?: string | null
  /** O operador marcou "está aqui" (retirada): o cliente chegou à loja. */
  cliente_chegou_em?: string | null
  /** Cashback (cópia na hora da venda): saldo usado como desconto nos itens e saldo gerado pelo pedido. À PARTE dos itens. */
  cashback_usado_centavos?: number
  cashback_gerado_centavos?: number
  entrega_confirmada_em?: string | null
  cliente_final_id?: string | null
  observacao: string | null
  status: StatusPedido
  criado_em: string
  pronto_em: string | null
  /** Quando o pedido de Entrega saiu com o motoboy (coluna "Saiu para entrega"). Opcional: banco/cache de antes não têm. */
  saiu_entrega_em?: string | null
  entregue_em: string | null
  client_uuid: string | null
  motivo_cancelamento: string | null
  cancelado_em: string | null
  metodo_pagamento: string | null
  comanda_impressa_em: string | null
  nfce_status: string | null
  nfce_chave: string | null
  nfce_numero: string | null
  nfce_mensagem: string | null
  nfce_emitida_em: string | null
  nfce_serie: string | null
  nfce_protocolo: string | null
  nfce_qrcode_url: string | null
  /** Ambiente em que a nota foi emitida; NULL em nota anterior à migration — usar `ambienteDaNota`. */
  nfce_ambiente?: AmbienteFiscal | null
  nfce_cpf_consumidor?: string | null
  nfce_tributos_centavos?: number | null
  /** Parte da taxa de serviço da comanda que foi na nota autorizada (NULL = nenhuma). */
  nfce_taxa_servico_centavos?: number | null
  /** Comanda aberta da Mesa (preenchida pelo trigger no banco). Ausente em banco/cache de antes da migration. */
  comanda_id?: string | null
}

export type StatusComanda = 'aberta' | 'fechada'

/** Comanda aberta na Mesa: agrupa as rodadas (pedidos) até o fechamento. */
export type Comanda = {
  id: string
  barraca_id: string
  /** Como foi digitada no primeiro lançamento. */
  mesa: string
  /** `normalizar_mesa`: "Mesa 05" -> "5". */
  mesa_normalizada: string
  status: StatusComanda
  aberta_em: string
  fechada_em: string | null
  fechada_por: string | null
  metodo_pagamento: string | null
  taxa_servico_bps: number | null
  taxa_servico_centavos: number
}

export type ItemDoPedido = {
  id: string
  pedido_id: string
  barraca_id: string
  item_id: string | null
  nome_item: string
  quantidade: number
  removido: boolean
  removido_em: string | null
  motivo_remocao: string | null
  entregue: boolean
  entregue_em: string | null
  entrega_direta: boolean
  preco_centavos_unitario: number
  observacao: string | null
  /** SAI-010a: foto das opções escolhidas ([] em item simples; ausente em cache/consulta antiga). */
  opcoes?: { grupo_nome?: string; tipo?: 'variacao' | 'adicional'; nome: string; preco_centavos?: number }[]
}

export type PedidoComItens = Pedido & { itens_do_pedido: ItemDoPedido[] }

export type StatusAssinatura = 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired'
/** 'ponto' = plano único vendido hoje (Sai aê, 1 ponto de venda); essencial/pro só em assinantes antigos. */
export type PlanoAssinatura = 'essencial' | 'pro' | 'ponto'
export type CicloAssinatura = 'mensal' | 'anual'

/** Linha crua de assinaturas — retorno de minha_assinatura() (RPC), pra
 * tela "Minha assinatura". Plan/cycle podem ser null no expired "de
 * nascença" (quem já tinha usado o trial com esse e-mail antes). */
export type Assinatura = {
  usuario_id: string
  status: StatusAssinatura
  plan: PlanoAssinatura | null
  cycle: CicloAssinatura | null
  trial_ends_at: string | null
  current_period_end: string | null
  grace_until: string | null
  kirvano_customer_email: string | null
  kirvano_sale_id: string | null
  kirvano_offer_id: string | null
  stripe_customer_id: string | null
  stripe_subscription_id: string | null
  canceled_at: string | null
  updated_at: string
}

/** Retorno de assinatura_da_barraca(slug) — status da assinatura do DONO
 * da barraca, não do usuário logado (que pode ser um funcionário). */
export type AssinaturaBarraca = {
  status: StatusAssinatura | null
  plano: PlanoAssinatura | null
  ciclo: CicloAssinatura | null
  tem_acesso: boolean
  dias_restantes_trial: number | null
  trial_ends_at: string | null
  current_period_end: string | null
  eh_dono: boolean
  /** `app_config.cobranca_ativa`. false = cobrança desligada (estado neutro active/pro).
   * Ausente em servidor/cache antigo: vale como ativa (`cobrancaAtiva`, src/lib/cobranca.ts). */
  cobranca_ativa?: boolean
  /** Conta bloqueada pelo admin (tem_acesso=false). Ausente em cache antigo: vale como não bloqueada. */
  bloqueada?: boolean
}

export type OfertaPublica = {
  plano: PlanoAssinatura
  ciclo: CicloAssinatura
  checkout_url: string
}
