-- Corrige mcp_resumo_vendas: a coluna de itens_do_pedido é nome_item (não nome); o resumo diário falhava em produção.
create or replace function public.mcp_resumo_vendas(p_token_id uuid, p_data date default null)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_t public.mcp_tokens%rowtype;
  v_fuso text;
  v_hoje date;
  v_data date;
  v_ini timestamptz;
  v_fim timestamptz;
  v_ped record;
  v_itens bigint;
  v_top jsonb;
begin
  select t.* into v_t from public.mcp_tokens t
  where t.id = p_token_id and t.revogado_em is null
    and exists (select 1 from public.usuarios_barracas ub
                where ub.barraca_id = t.barraca_id and ub.usuario_id = t.criado_por and ub.papel = 'dono');
  if not found then
    return jsonb_build_object('estado', 'token_invalido');
  end if;
  select coalesce(b.fuso, 'America/Sao_Paulo') into v_fuso from public.barracas b where b.id = v_t.barraca_id;
  v_hoje := (now() at time zone v_fuso)::date;
  v_data := coalesce(p_data, v_hoje);
  if v_data > v_hoje or v_data < v_hoje - 366 then
    return jsonb_build_object('estado', 'data_invalida');
  end if;
  v_ini := v_data::timestamp at time zone v_fuso;
  v_fim := (v_data + 1)::timestamp at time zone v_fuso;

  select count(*) as pedidos,
         coalesce(sum(coalesce(p.taxa_entrega_centavos, 0)), 0) as taxa,
         coalesce(sum(coalesce(p.desconto_cupom_centavos, 0)), 0) as desconto
    into v_ped
    from public.pedidos p
   where p.barraca_id = v_t.barraca_id and p.status <> 'cancelado' and p.criado_em >= v_ini and p.criado_em < v_fim;

  select coalesce(sum(i.preco_centavos_unitario::bigint * i.quantidade), 0) into v_itens
    from public.itens_do_pedido i
    join public.pedidos p on p.id = i.pedido_id
   where p.barraca_id = v_t.barraca_id and p.status <> 'cancelado' and not i.removido
     and p.criado_em >= v_ini and p.criado_em < v_fim;

  select coalesce(jsonb_agg(jsonb_build_object('nome', x.nome, 'quantidade', x.qtd) order by x.qtd desc, x.nome), '[]'::jsonb) into v_top
    from (select i.nome_item as nome, sum(i.quantidade)::int as qtd
            from public.itens_do_pedido i
            join public.pedidos p on p.id = i.pedido_id
           where p.barraca_id = v_t.barraca_id and p.status <> 'cancelado' and not i.removido
             and p.criado_em >= v_ini and p.criado_em < v_fim
           group by i.nome_item order by sum(i.quantidade) desc, i.nome_item limit 5) x;

  return jsonb_build_object(
    'estado', 'ok', 'data', v_data, 'pedidos', v_ped.pedidos,
    'itens_centavos', v_itens, 'taxa_entrega_centavos', v_ped.taxa, 'desconto_cupom_centavos', v_ped.desconto,
    'ticket_medio_itens_centavos', case when v_ped.pedidos > 0 then (v_itens / v_ped.pedidos) else 0 end,
    'mais_vendidos', v_top);
end;
$$;
