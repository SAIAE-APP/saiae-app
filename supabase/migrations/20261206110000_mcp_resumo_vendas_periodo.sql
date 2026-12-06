-- Gestão por IA (MCP): resumo de vendas de um PERÍODO (mês, semana etc.), no fuso da barraca. Só leitura, só service_role.
-- Mesmas regras de mcp_resumo_vendas: pedido cancelado fora, item removido fora, taxa de entrega e desconto de cupom
-- À PARTE do valor dos itens. Até 366 dias por consulta, sem datas futuras. Reverter:
--   drop function if exists public.mcp_resumo_vendas_periodo(uuid, date, date);
create or replace function public.mcp_resumo_vendas_periodo(p_token_id uuid, p_inicio date default null, p_fim date default null)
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
  v_ini_d date;
  v_fim_d date;
  v_ini timestamptz;
  v_fim timestamptz;
  v_pedidos bigint;
  v_itens bigint;
  v_taxa bigint;
  v_desconto bigint;
  v_dias jsonb;
  v_metodos jsonb;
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
  -- Sem datas: o mês corrente até hoje.
  v_fim_d := coalesce(p_fim, v_hoje);
  v_ini_d := coalesce(p_inicio, date_trunc('month', v_fim_d)::date);
  if v_fim_d > v_hoje or v_ini_d > v_fim_d or v_fim_d - v_ini_d > 365 then
    return jsonb_build_object('estado', 'periodo_invalido');
  end if;
  v_ini := v_ini_d::timestamp at time zone v_fuso;
  v_fim := (v_fim_d + 1)::timestamp at time zone v_fuso;

  with ped as (
    select p.id, (p.criado_em at time zone v_fuso)::date as dia, coalesce(p.metodo_pagamento, 'sem_metodo') as metodo,
           coalesce(p.taxa_entrega_centavos, 0) as taxa, coalesce(p.desconto_cupom_centavos, 0) as desconto,
           coalesce((select sum(i.preco_centavos_unitario::bigint * i.quantidade) from public.itens_do_pedido i
                      where i.pedido_id = p.id and not i.removido), 0) as itens
      from public.pedidos p
     where p.barraca_id = v_t.barraca_id and p.status <> 'cancelado' and p.criado_em >= v_ini and p.criado_em < v_fim)
  select count(*), coalesce(sum(itens), 0), coalesce(sum(taxa), 0), coalesce(sum(desconto), 0),
         coalesce((select jsonb_agg(jsonb_build_object('data', d.dia, 'pedidos', d.n, 'itens_centavos', d.v) order by d.dia)
                     from (select dia, count(*) as n, sum(itens) as v from ped group by dia) d), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('metodo', m.metodo, 'pedidos', m.n, 'itens_centavos', m.v) order by m.v desc, m.metodo)
                     from (select metodo, count(*) as n, sum(itens) as v from ped group by metodo) m), '[]'::jsonb)
    into v_pedidos, v_itens, v_taxa, v_desconto, v_dias, v_metodos
    from ped;

  select coalesce(jsonb_agg(jsonb_build_object('nome', x.nome, 'quantidade', x.qtd) order by x.qtd desc, x.nome), '[]'::jsonb) into v_top
    from (select i.nome_item as nome, sum(i.quantidade)::int as qtd
            from public.itens_do_pedido i
            join public.pedidos p on p.id = i.pedido_id
           where p.barraca_id = v_t.barraca_id and p.status <> 'cancelado' and not i.removido
             and p.criado_em >= v_ini and p.criado_em < v_fim
           group by i.nome_item order by sum(i.quantidade) desc, i.nome_item limit 10) x;

  return jsonb_build_object(
    'estado', 'ok', 'inicio', v_ini_d, 'fim', v_fim_d, 'pedidos', v_pedidos,
    'itens_centavos', v_itens, 'taxa_entrega_centavos', v_taxa, 'desconto_cupom_centavos', v_desconto,
    'ticket_medio_itens_centavos', case when v_pedidos > 0 then (v_itens / v_pedidos) else 0 end,
    'por_dia', v_dias, 'por_metodo_pagamento', v_metodos, 'mais_vendidos', v_top);
end;
$$;

revoke all on function public.mcp_resumo_vendas_periodo(uuid, date, date) from public, anon, authenticated;
grant execute on function public.mcp_resumo_vendas_periodo(uuid, date, date) to service_role;
