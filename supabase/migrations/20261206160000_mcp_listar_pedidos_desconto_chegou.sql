-- mcp_listar_pedidos passa a mostrar o desconto manual do balcão, o motivo e a hora em que o cliente chegou (retirada).
-- Depende de 20261206150000 (colunas). Reverter: recriar a função de 20261206140000.
create or replace function public.mcp_listar_pedidos(
  p_token_id uuid, p_inicio date default null, p_fim date default null,
  p_canal text default null, p_limite int default 50, p_deslocamento int default 0)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  c jsonb;
  v_b uuid;
  v_fuso text;
  v_ini timestamptz;
  v_fim timestamptz;
  v_lim int := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_off int := greatest(coalesce(p_deslocamento, 0), 0);
  v_total bigint;
  v_lista jsonb;
begin
  c := public.mcp_periodo_ctx(p_token_id, p_inicio, p_fim, 93);
  if c ->> 'estado' <> 'ok' then return jsonb_build_object('estado', c ->> 'estado'); end if;
  if p_canal is not null and p_canal not in ('mesa', 'balcao', 'retirada', 'entrega') then
    return jsonb_build_object('estado', 'canal_invalido');
  end if;
  v_b := (c ->> 'barraca_id')::uuid;
  v_fuso := c ->> 'fuso';
  v_ini := (c ->> 'ini_d')::date::timestamp at time zone v_fuso;
  v_fim := ((c ->> 'fim_d')::date + 1)::timestamp at time zone v_fuso;

  select count(*) into v_total from public.pedidos p
   where p.barraca_id = v_b and p.criado_em >= v_ini and p.criado_em < v_fim
     and (p_canal is null or coalesce(p.tipo_atendimento, case when p.viagem then 'retirada' when coalesce(p.mesa, '') <> '' then 'mesa' else 'balcao' end) = p_canal);

  select coalesce(jsonb_agg(x.j order by x.criado_em desc, x.id), '[]'::jsonb) into v_lista
    from (select p.id, p.criado_em, jsonb_build_object(
            'senha', p.senha,
            'canal', coalesce(p.tipo_atendimento, case when p.viagem then 'retirada' when coalesce(p.mesa, '') <> '' then 'mesa' else 'balcao' end),
            'status', p.status,
            'entrada_em', p.criado_em, 'pronto_em', p.pronto_em, 'saiu_entrega_em', p.saiu_entrega_em, 'entregue_em', p.entregue_em,
            'metodo_pagamento', p.metodo_pagamento,
            'cliente_nome', coalesce(p.cliente_nome, p.entrega_nome),
            'cliente_telefone', coalesce(p.cliente_telefone, p.entrega_telefone),
            'bairro', p.entrega_bairro,
            'itens_centavos', its.total,
            'taxa_entrega_centavos', coalesce(p.taxa_entrega_centavos, 0),
            'desconto_cupom_centavos', coalesce(p.desconto_cupom_centavos, 0),
            'desconto_manual_centavos', coalesce(p.desconto_manual_centavos, 0),
            'desconto_manual_motivo', p.desconto_manual_motivo,
            'cliente_chegou_em', p.cliente_chegou_em,
            'total_centavos', its.total - coalesce(p.desconto_cupom_centavos, 0) - coalesce(p.desconto_manual_centavos, 0) + coalesce(p.taxa_entrega_centavos, 0),
            'itens', its.lista) as j
            from public.pedidos p
            cross join lateral (
              select coalesce(sum(i.preco_centavos_unitario::bigint * i.quantidade), 0)::bigint as total,
                     coalesce(jsonb_agg(jsonb_build_object('nome', i.nome_item, 'categoria', ca.nome, 'quantidade', i.quantidade,
                       'preco_unitario_centavos', i.preco_centavos_unitario, 'total_centavos', i.preco_centavos_unitario::bigint * i.quantidade)
                       order by i.id), '[]'::jsonb) as lista
                from public.itens_do_pedido i
                left join public.itens it on it.id = i.item_id
                left join public.categorias ca on ca.id = it.categoria_id
               where i.pedido_id = p.id and not i.removido) its
           where p.barraca_id = v_b and p.criado_em >= v_ini and p.criado_em < v_fim
             and (p_canal is null or coalesce(p.tipo_atendimento, case when p.viagem then 'retirada' when coalesce(p.mesa, '') <> '' then 'mesa' else 'balcao' end) = p_canal)
           order by p.criado_em desc, p.id
           limit v_lim offset v_off) x;

  return jsonb_build_object('estado', 'ok', 'inicio', c -> 'ini_d', 'fim', c -> 'fim_d', 'total_pedidos', v_total,
    'deslocamento', v_off, 'limite', v_lim, 'pedidos', v_lista);
end;
$$;
revoke all on function public.mcp_listar_pedidos(uuid, date, date, text, int, int) from public, anon, authenticated;
revoke all on function public.mcp_listar_pedidos(uuid, date, date, text, int, int) from public, anon, authenticated;
grant execute on function public.mcp_listar_pedidos(uuid, date, date, text, int, int) to service_role;
