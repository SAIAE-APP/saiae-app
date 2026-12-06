-- Gestão por IA (MCP): relatórios operacionais SÓ DE LEITURA, só service_role, no fuso da barraca.
--   mcp_listar_pedidos        detalhe de cada pedido (horários, pagamento, itens, taxa, cupom, status)
--   mcp_relatorio_operacional por canal, categoria, hora, bairro e clientes novos x recorrentes
--   mcp_vendas_produtos_dia   produtos vendidos e quantidade por dia (filtro opcional por categoria, ex.: PF)
-- Mesmas regras de mcp_resumo_vendas_periodo: item removido fora, taxa de entrega e desconto de cupom À PARTE dos itens.
-- Reverter:
--   drop function if exists public.mcp_listar_pedidos(uuid, date, date, text, int, int);
--   drop function if exists public.mcp_relatorio_operacional(uuid, date, date);
--   drop function if exists public.mcp_vendas_produtos_dia(uuid, date, date, text);
--   drop function if exists public.mcp_periodo_ctx(uuid, date, date, int);

-- Interna: valida a chave (dono vigente) e o período. Devolve {estado} ou {estado:'ok', barraca_id, fuso, ini_d, fim_d}.
create or replace function public.mcp_periodo_ctx(p_token_id uuid, p_inicio date, p_fim date, p_max_dias int default 366)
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
  v_fim_d date;
  v_ini_d date;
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
  v_fim_d := coalesce(p_fim, v_hoje);
  v_ini_d := coalesce(p_inicio, date_trunc('month', v_fim_d)::date);
  if v_fim_d > v_hoje or v_ini_d > v_fim_d or v_fim_d - v_ini_d >= p_max_dias then
    return jsonb_build_object('estado', 'periodo_invalido');
  end if;
  return jsonb_build_object('estado', 'ok', 'barraca_id', v_t.barraca_id, 'fuso', v_fuso, 'ini_d', v_ini_d, 'fim_d', v_fim_d);
end;
$$;
revoke all on function public.mcp_periodo_ctx(uuid, date, date, int) from public, anon, authenticated, service_role;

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
            'total_centavos', its.total - coalesce(p.desconto_cupom_centavos, 0) + coalesce(p.taxa_entrega_centavos, 0),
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
grant execute on function public.mcp_listar_pedidos(uuid, date, date, text, int, int) to service_role;

create or replace function public.mcp_relatorio_operacional(p_token_id uuid, p_inicio date default null, p_fim date default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c jsonb;
  v_b uuid;
  v_fuso text;
  v_ini timestamptz;
  v_fim timestamptz;
  v_canal jsonb;
  v_hora jsonb;
  v_bairro jsonb;
  v_cat jsonb;
  v_novos bigint;
  v_recorrentes bigint;
  v_sem_tel bigint;
begin
  c := public.mcp_periodo_ctx(p_token_id, p_inicio, p_fim, 366);
  if c ->> 'estado' <> 'ok' then return jsonb_build_object('estado', c ->> 'estado'); end if;
  v_b := (c ->> 'barraca_id')::uuid;
  v_fuso := c ->> 'fuso';
  v_ini := (c ->> 'ini_d')::date::timestamp at time zone v_fuso;
  v_fim := ((c ->> 'fim_d')::date + 1)::timestamp at time zone v_fuso;

  create temporary table if not exists mcp_ped_tmp (
    canal text, hora int, bairro text, tel text, itens bigint, taxa bigint) on commit drop;
  truncate mcp_ped_tmp;
  insert into mcp_ped_tmp
    select coalesce(p.tipo_atendimento, case when p.viagem then 'retirada' when coalesce(p.mesa, '') <> '' then 'mesa' else 'balcao' end),
           extract(hour from p.criado_em at time zone v_fuso)::int,
           nullif(btrim(p.entrega_bairro), ''),
           nullif(coalesce(p.cliente_telefone, p.entrega_telefone), ''),
           coalesce((select sum(i.preco_centavos_unitario::bigint * i.quantidade) from public.itens_do_pedido i
                      where i.pedido_id = p.id and not i.removido), 0),
           coalesce(p.taxa_entrega_centavos, 0)
      from public.pedidos p
     where p.barraca_id = v_b and p.status <> 'cancelado' and p.criado_em >= v_ini and p.criado_em < v_fim;

  select coalesce(jsonb_agg(jsonb_build_object('canal', canal, 'pedidos', n, 'itens_centavos', v, 'taxa_entrega_centavos', t) order by v desc, canal), '[]'::jsonb)
    into v_canal from (select canal, count(*) n, sum(itens) v, sum(taxa) t from mcp_ped_tmp group by canal) q;
  select coalesce(jsonb_agg(jsonb_build_object('hora', hora, 'pedidos', n, 'itens_centavos', v) order by hora), '[]'::jsonb)
    into v_hora from (select hora, count(*) n, sum(itens) v from mcp_ped_tmp group by hora) q;
  select coalesce(jsonb_agg(jsonb_build_object('bairro', bairro, 'pedidos', n, 'itens_centavos', v, 'taxa_entrega_centavos', t) order by n desc, bairro), '[]'::jsonb)
    into v_bairro from (select bairro, count(*) n, sum(itens) v, sum(taxa) t from mcp_ped_tmp where canal = 'entrega' and bairro is not null group by bairro) q;

  select coalesce(jsonb_agg(jsonb_build_object('categoria', cat, 'quantidade', q, 'itens_centavos', v) order by v desc, cat), '[]'::jsonb)
    into v_cat
    from (select coalesce(ca.nome, 'Sem categoria') as cat, sum(i.quantidade)::bigint as q, sum(i.preco_centavos_unitario::bigint * i.quantidade) as v
            from public.itens_do_pedido i
            join public.pedidos p on p.id = i.pedido_id
            left join public.itens it on it.id = i.item_id
            left join public.categorias ca on ca.id = it.categoria_id
           where p.barraca_id = v_b and p.status <> 'cancelado' and not i.removido and p.criado_em >= v_ini and p.criado_em < v_fim
           group by coalesce(ca.nome, 'Sem categoria')) q;

  -- Cliente é identificado pelo telefone. Recorrente = já tinha pedido (não cancelado) antes do período.
  select count(*) filter (where not antigo), count(*) filter (where antigo) into v_novos, v_recorrentes
    from (select t.tel, exists (select 1 from public.pedidos p2
                                 where p2.barraca_id = v_b and p2.status <> 'cancelado' and p2.criado_em < v_ini
                                   and (p2.cliente_telefone = t.tel or p2.entrega_telefone = t.tel)) as antigo
            from (select distinct tel from mcp_ped_tmp where tel is not null) t) z;
  select count(*) into v_sem_tel from mcp_ped_tmp where tel is null;

  return jsonb_build_object('estado', 'ok', 'inicio', c -> 'ini_d', 'fim', c -> 'fim_d',
    'por_canal', v_canal, 'por_categoria', v_cat, 'por_hora', v_hora, 'por_bairro_entrega', v_bairro,
    'clientes', jsonb_build_object('novos', v_novos, 'recorrentes', v_recorrentes, 'pedidos_sem_telefone', v_sem_tel));
end;
$$;
revoke all on function public.mcp_relatorio_operacional(uuid, date, date) from public, anon, authenticated;
grant execute on function public.mcp_relatorio_operacional(uuid, date, date) to service_role;

create or replace function public.mcp_vendas_produtos_dia(p_token_id uuid, p_inicio date default null, p_fim date default null, p_categoria text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c jsonb;
  v_b uuid;
  v_fuso text;
  v_ini timestamptz;
  v_fim timestamptz;
  v_linhas jsonb;
  v_n bigint;
begin
  c := public.mcp_periodo_ctx(p_token_id, p_inicio, p_fim, 62);
  if c ->> 'estado' <> 'ok' then return jsonb_build_object('estado', c ->> 'estado'); end if;
  v_b := (c ->> 'barraca_id')::uuid;
  v_fuso := c ->> 'fuso';
  v_ini := (c ->> 'ini_d')::date::timestamp at time zone v_fuso;
  v_fim := ((c ->> 'fim_d')::date + 1)::timestamp at time zone v_fuso;

  create temporary table if not exists mcp_prod_tmp (dia date, produto text, categoria text, qtd bigint, valor bigint) on commit drop;
  truncate mcp_prod_tmp;
  insert into mcp_prod_tmp
    select (p.criado_em at time zone v_fuso)::date, i.nome_item, coalesce(ca.nome, 'Sem categoria'),
           sum(i.quantidade)::bigint, sum(i.preco_centavos_unitario::bigint * i.quantidade)
      from public.itens_do_pedido i
      join public.pedidos p on p.id = i.pedido_id
      left join public.itens it on it.id = i.item_id
      left join public.categorias ca on ca.id = it.categoria_id
     where p.barraca_id = v_b and p.status <> 'cancelado' and not i.removido and p.criado_em >= v_ini and p.criado_em < v_fim
       and (p_categoria is null or lower(coalesce(ca.nome, 'Sem categoria')) = lower(btrim(p_categoria)))
     group by 1, 2, 3;
  select count(*) into v_n from mcp_prod_tmp;
  select coalesce(jsonb_agg(jsonb_build_object('data', dia, 'produto', produto, 'categoria', categoria, 'quantidade', qtd, 'itens_centavos', valor)
                            order by dia, qtd desc, produto), '[]'::jsonb)
    into v_linhas from (select * from mcp_prod_tmp order by dia, qtd desc, produto limit 2000) q;

  return jsonb_build_object('estado', 'ok', 'inicio', c -> 'ini_d', 'fim', c -> 'fim_d', 'truncado', v_n > 2000, 'linhas', v_linhas);
end;
$$;
revoke all on function public.mcp_vendas_produtos_dia(uuid, date, date, text) from public, anon, authenticated;
grant execute on function public.mcp_vendas_produtos_dia(uuid, date, date, text) to service_role;
