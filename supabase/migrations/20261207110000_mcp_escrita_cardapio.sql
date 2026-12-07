-- Gestão por IA (MCP), escrita do cardápio: editar item (nome, descrição, categoria, ativo, popular), criar item e
-- criar/renomear categoria. Nunca apaga; preço, esgotado, estoque e foto continuam nas ferramentas próprias.
-- Depende de 20261207100000. ORDEM DE DEPLOY: esta migration -> edge function mcp-saiae -> app.
-- Rollback: delete from public.mcp_propostas where tipo in ('item_editar','item_criar','categoria');
--   recrie a constraint, _mcp_ferramenta_do_tipo, mcp_acao_criar e mcp_acao_aplicar pela 20261207100000;
--   drop function public._mcp_acao_despachar(uuid, text, jsonb, uuid, text); drop function public._mcp_acao_cardapio(uuid, text, jsonb, text);

alter table public.mcp_propostas drop constraint if exists mcp_propostas_tipo_check;
alter table public.mcp_propostas add constraint mcp_propostas_tipo_check check ((
  (tipo = 'preco' and item_id is not null and preco_de >= 0 and preco_para between 1 and 10000000)
  or (tipo = 'esgotado' and item_id is not null and preco_de is null and preco_para is null
      and jsonb_typeof(payload -> 'de') = 'boolean' and jsonb_typeof(payload -> 'para') = 'boolean'
      and jsonb_typeof(payload -> 'de_auto') = 'boolean')
  or (tipo = 'estoque' and item_id is not null and preco_de is null and preco_para is null
      and jsonb_typeof(payload -> 'delta') = 'number' and jsonb_typeof(payload -> 'controla') = 'boolean')
  or (tipo = 'cupom' and item_id is null and preco_de is null and preco_para is null
      and jsonb_typeof(payload -> 'codigo') = 'string' and jsonb_typeof(payload -> 'tipo_desconto') = 'string'
      and jsonb_typeof(payload -> 'valor') = 'number')
  or (tipo = 'foto' and item_id is not null and preco_de is null and preco_para is null
      and jsonb_typeof(payload -> 'pendente') = 'string' and jsonb_typeof(payload -> 'destino') = 'string'
      and jsonb_typeof(payload -> 'destino_url') = 'string')
  or (tipo = 'cardapio' and item_id is null and preco_de is null and preco_para is null
      and jsonb_typeof(payload -> 'itens') = 'array')
  or (tipo in ('chegou', 'desconto', 'pagamento', 'cliente', 'item_editar', 'item_criar', 'categoria') and item_id is null and preco_de is null and preco_para is null
      and jsonb_typeof(payload -> 'dados') = 'object' and jsonb_typeof(payload -> 'resumo') = 'string')
) is true);

create or replace function public._mcp_ferramenta_do_tipo(p_tipo text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p_tipo
    when 'preco' then 'alterar_preco_item' when 'esgotado' then 'marcar_esgotado' when 'estoque' then 'ajustar_estoque'
    when 'cupom' then 'criar_cupom' when 'foto' then 'definir_foto_item' when 'cardapio' then 'importar_cardapio_de_foto'
    when 'chegou' then 'marcar_cliente_chegou' when 'desconto' then 'aplicar_desconto_pedido'
    when 'pagamento' then 'definir_pagamento_pedido' when 'cliente' then 'salvar_cliente'
    when 'item_editar' then 'editar_item' when 'item_criar' then 'criar_item' when 'categoria' then 'salvar_categoria'
  end;
$$;

-- Mesmo contrato de _mcp_acao: p_esperado null = prévia; preenchido = grava só se o resumo de agora for igual.
create or replace function public._mcp_acao_cardapio(p_barraca uuid, p_tipo text, p_dados jsonb, p_esperado text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.itens%rowtype;
  v_campo text;
  v_nome text;
  v_desc text;
  v_cat_nome text;
  v_cat_id uuid;
  v_cat_atual public.categorias%rowtype;
  v_ativo boolean;
  v_popular boolean;
  v_preco bigint;
  v_mudancas text[] := '{}';
  v_resumo text;
  v_dados jsonb := '{}';
begin
  -- Mesma trava da importação de cardápio: duas aplicações não criam o mesmo nome.
  perform pg_advisory_xact_lock(hashtextextended('mcp_cardapio:' || p_barraca::text, 0));
  foreach v_campo in array array['nome', 'descricao', 'categoria', 'categoria_atual', 'item_id'] loop
    if coalesce(jsonb_typeof(p_dados -> v_campo), 'null') not in ('string', 'null') then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
  end loop;
  foreach v_campo in array array['ativo', 'popular'] loop
    if coalesce(jsonb_typeof(p_dados -> v_campo), 'null') not in ('boolean', 'null') then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
  end loop;
  v_nome := nullif(btrim(coalesce(p_dados ->> 'nome', '')), '');
  v_desc := btrim(p_dados ->> 'descricao');          -- null = não mexe; '' = apaga a descrição
  v_cat_nome := btrim(p_dados ->> 'categoria');      -- null = não mexe; '' = sem categoria
  v_ativo := (p_dados ->> 'ativo')::boolean;
  v_popular := (p_dados ->> 'popular')::boolean;
  if char_length(coalesce(v_nome, '')) > (case when p_tipo = 'categoria' then 60 else 80 end) or char_length(coalesce(v_desc, '')) > 300 then
    return jsonb_build_object('estado', 'texto_longo');
  end if;

  if p_tipo = 'categoria' then
    if v_nome is null then
      return jsonb_build_object('estado', 'nome_obrigatorio');
    end if;
    if nullif(btrim(coalesce(p_dados ->> 'categoria_atual', '')), '') is not null then
      select * into v_cat_atual from public.categorias c
       where c.barraca_id = p_barraca and public._mcp_chave_nome(c.nome) = public._mcp_chave_nome(p_dados ->> 'categoria_atual')
       order by c.ordem, c.id limit 1 for update;
      if not found then
        return jsonb_build_object('estado', 'categoria_nao_encontrada');
      end if;
      if v_cat_atual.nome = v_nome then
        return jsonb_build_object('estado', 'sem_mudanca');
      end if;
    end if;
    if exists (select 1 from public.categorias c where c.barraca_id = p_barraca and c.id is distinct from v_cat_atual.id
                 and public._mcp_chave_nome(c.nome) = public._mcp_chave_nome(v_nome)) then
      return jsonb_build_object('estado', 'categoria_existe');
    end if;
    v_resumo := case when v_cat_atual.id is null then 'Criar a categoria "' || v_nome || '"'
                     else 'Renomear a categoria "' || v_cat_atual.nome || '" para "' || v_nome || '"' end;
    v_dados := jsonb_build_object('nome', v_nome, 'categoria_atual', v_cat_atual.nome);
    if p_esperado is not null and v_resumo = p_esperado then
      if v_cat_atual.id is null then
        insert into public.categorias (barraca_id, nome, ordem)
        select p_barraca, v_nome, coalesce(max(ordem), 0) + 1 from public.categorias where barraca_id = p_barraca;
      else
        update public.categorias set nome = v_nome where id = v_cat_atual.id;
      end if;
    end if;
  else
    if nullif(v_cat_nome, '') is not null then
      select c.id, c.nome into v_cat_id, v_cat_nome from public.categorias c
       where c.barraca_id = p_barraca and public._mcp_chave_nome(c.nome) = public._mcp_chave_nome(v_cat_nome)
       order by c.ordem, c.id limit 1;
      if v_cat_id is null then
        return jsonb_build_object('estado', 'categoria_nao_encontrada');
      end if;
    end if;

    if p_tipo = 'item_editar' then
      if coalesce(p_dados ->> 'item_id', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
        return jsonb_build_object('estado', 'item_nao_encontrado');
      end if;
      select * into v_item from public.itens where id = (p_dados ->> 'item_id')::uuid and barraca_id = p_barraca for update;
      if not found then
        return jsonb_build_object('estado', 'item_nao_encontrado');
      end if;
      v_dados := jsonb_build_object('item_id', v_item.id);
      if v_nome is not null and v_nome <> v_item.nome then
        v_mudancas := v_mudancas || ('nome para "' || v_nome || '"');
        v_dados := v_dados || jsonb_build_object('nome', v_nome);
      end if;
      if v_desc is not null and v_desc <> coalesce(v_item.descricao, '') then
        v_mudancas := v_mudancas || ('descrição de "' || coalesce(v_item.descricao, '') || '" para "' || v_desc || '"');
        v_dados := v_dados || jsonb_build_object('descricao', v_desc);
      end if;
      if v_cat_nome is not null and v_cat_id is distinct from v_item.categoria_id then
        v_mudancas := v_mudancas || ('categoria de "' || coalesce((select nome from public.categorias where id = v_item.categoria_id), 'sem categoria')
          || '" para "' || coalesce(nullif(v_cat_nome, ''), 'sem categoria') || '"');
        v_dados := v_dados || jsonb_build_object('categoria', v_cat_nome);
      end if;
      if v_ativo is not null and v_ativo is distinct from coalesce(v_item.ativo, false) then
        -- Item sem preço (exemplo de kit) ativado seria vendido de graça.
        if v_ativo and v_item.preco_centavos = 0 and not v_item.preco_aberto then
          return jsonb_build_object('estado', 'sem_preco');
        end if;
        v_mudancas := v_mudancas || (case when v_ativo then 'ATIVAR (volta a vender)' else 'DESATIVAR (sai do cardápio)' end);
        v_dados := v_dados || jsonb_build_object('ativo', v_ativo);
      end if;
      if v_popular is not null and v_popular <> v_item.popular then
        v_mudancas := v_mudancas || (case when v_popular then 'marcar como popular' else 'tirar de populares' end);
        v_dados := v_dados || jsonb_build_object('popular', v_popular);
      end if;
      if cardinality(v_mudancas) = 0 then
        return jsonb_build_object('estado', 'sem_mudanca');
      end if;
      v_resumo := 'Item "' || v_item.nome || '": ' || array_to_string(v_mudancas, '; ');
      if p_esperado is not null and v_resumo = p_esperado then
        update public.itens set
          nome = coalesce(v_dados ->> 'nome', nome),
          descricao = case when v_dados ? 'descricao' then nullif(v_dados ->> 'descricao', '') else descricao end,
          categoria_id = case when v_dados ? 'categoria' then v_cat_id else categoria_id end,
          ativo = coalesce((v_dados ->> 'ativo')::boolean, ativo),
          popular = coalesce((v_dados ->> 'popular')::boolean, popular)
        where id = v_item.id;
      end if;
    elsif p_tipo = 'item_criar' then
      if v_nome is null then
        return jsonb_build_object('estado', 'nome_obrigatorio');
      end if;
      if jsonb_typeof(p_dados -> 'preco_centavos') is distinct from 'number' or (p_dados ->> 'preco_centavos') !~ '^[0-9]{1,8}$'
         or (p_dados ->> 'preco_centavos')::bigint not between 1 and 10000000 then
        return jsonb_build_object('estado', 'preco_invalido');
      end if;
      v_preco := (p_dados ->> 'preco_centavos')::bigint;
      if exists (select 1 from public.itens i where i.barraca_id = p_barraca and i.categoria_id is not distinct from v_cat_id
                   and public._mcp_chave_nome(i.nome) = public._mcp_chave_nome(v_nome)) then
        return jsonb_build_object('estado', 'item_existe');
      end if;
      v_resumo := 'Criar o item "' || v_nome || '" por ' || public._mcp_reais(v_preco) || ' em "'
        || coalesce(nullif(v_cat_nome, ''), 'sem categoria') || '"' || coalesce('. Descrição: "' || nullif(v_desc, '') || '"', '')
        || case when v_popular then '. Popular' else '' end;
      v_dados := jsonb_build_object('nome', v_nome, 'preco_centavos', v_preco, 'categoria', v_cat_nome, 'descricao', v_desc, 'popular', v_popular);
      if p_esperado is not null and v_resumo = p_esperado then
        insert into public.itens (barraca_id, nome, preco_centavos, categoria_id, descricao, popular, ativo, ordem)
        select p_barraca, v_nome, v_preco::integer, v_cat_id, nullif(v_desc, ''), coalesce(v_popular, false), true, coalesce(max(ordem), 0) + 1
          from public.itens where barraca_id = p_barraca;
      end if;
    else
      return jsonb_build_object('estado', 'tipo_invalido');
    end if;
  end if;

  if p_esperado is not null and v_resumo <> p_esperado then
    return jsonb_build_object('estado', 'item_mudou');
  end if;
  return jsonb_build_object('estado', 'ok', 'resumo', v_resumo, 'dados', v_dados);
end;
$$;

create or replace function public._mcp_acao_despachar(p_barraca uuid, p_tipo text, p_dados jsonb, p_usuario uuid, p_esperado text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_tipo in ('item_editar', 'item_criar', 'categoria') then
    return public._mcp_acao_cardapio(p_barraca, p_tipo, p_dados, p_esperado);
  end if;
  return public._mcp_acao(p_barraca, p_tipo, p_dados, p_usuario, p_esperado);
end;
$$;

create or replace function public.mcp_acao_criar(p_token_id uuid, p_tipo text, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_t public.mcp_tokens%rowtype;
  v_r jsonb;
  v_id uuid;
begin
  select t.* into v_t from public.mcp_tokens t
  where t.id = p_token_id and t.revogado_em is null
    and exists (select 1 from public.usuarios_barracas ub
                where ub.barraca_id = t.barraca_id and ub.usuario_id = t.criado_por and ub.papel = 'dono');
  if not found then
    return jsonb_build_object('estado', 'token_invalido');
  end if;
  if p_tipo is null or p_tipo not in ('chegou', 'desconto', 'pagamento', 'cliente', 'item_editar', 'item_criar', 'categoria') or jsonb_typeof(p_dados) is distinct from 'object' then
    return jsonb_build_object('estado', 'tipo_invalido');
  end if;
  v_r := public._mcp_acao_despachar(v_t.barraca_id, p_tipo, p_dados, v_t.criado_por, null);
  if v_r ->> 'estado' <> 'ok' then
    return v_r;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('mcp_proposta:' || v_t.barraca_id::text, 0));
  update public.mcp_propostas set estado = 'expirada'
    where barraca_id = v_t.barraca_id and estado in ('pendente', 'aprovada') and expira_em < now();
  if (select count(*) from public.mcp_propostas where barraca_id = v_t.barraca_id and estado = 'pendente') >= 10 then
    return jsonb_build_object('estado', 'muitas_pendentes');
  end if;
  insert into public.mcp_propostas (barraca_id, token_id, tipo, payload)
  values (v_t.barraca_id, v_t.id, p_tipo, jsonb_build_object('dados', v_r -> 'dados', 'resumo', v_r -> 'resumo'))
  returning id into v_id;
  -- A auditoria não guarda os dados (podem ter nome, telefone e endereço de cliente).
  insert into public.mcp_auditoria (barraca_id, token_id, ferramenta, argumentos, resultado)
  values (v_t.barraca_id, v_t.id, public._mcp_ferramenta_do_tipo(p_tipo), jsonb_build_object('proposta_id', v_id), 'proposta criada');
  return jsonb_build_object('estado', 'ok', 'proposta_id', v_id, 'resumo', v_r -> 'resumo');
end;
$$;

create or replace function public.mcp_acao_aplicar(p_token_id uuid, p_proposta_id uuid, p_tipo_esperado text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_p public.mcp_propostas%rowtype;
  v_r jsonb;
  v_resumo text;
begin
  select * into v_p from public.mcp_propostas where id = p_proposta_id and token_id = p_token_id for update;
  if not found then
    return jsonb_build_object('estado', 'nao_encontrada');
  end if;
  perform 1
  from public.mcp_tokens t
  join public.usuarios_barracas ub on ub.barraca_id = t.barraca_id and ub.usuario_id = t.criado_por and ub.papel = 'dono'
  where t.id = p_token_id and t.revogado_em is null and t.barraca_id = v_p.barraca_id
  for share of t, ub;
  if not found then
    return jsonb_build_object('estado', 'token_invalido');
  end if;
  if p_tipo_esperado is distinct from v_p.tipo or v_p.tipo not in ('chegou', 'desconto', 'pagamento', 'cliente', 'item_editar', 'item_criar', 'categoria') then
    return jsonb_build_object('estado', 'tipo_incorreto');
  end if;
  if v_p.estado = 'aplicada' then
    return jsonb_build_object('estado', 'ja_aplicada');
  end if;
  if v_p.estado = 'pendente' then
    return jsonb_build_object('estado', 'aguardando_aprovacao');
  end if;
  if v_p.estado <> 'aprovada' then
    return jsonb_build_object('estado', v_p.estado);
  end if;
  if v_p.expira_em < clock_timestamp() then
    update public.mcp_propostas set estado = 'expirada' where id = v_p.id;
    return jsonb_build_object('estado', 'expirada');
  end if;
  v_resumo := v_p.payload ->> 'resumo';
  v_r := public._mcp_acao_despachar(v_p.barraca_id, v_p.tipo, v_p.payload -> 'dados', v_p.decidido_por, v_resumo);
  if v_r ->> 'estado' <> 'ok' then
    -- O pedido ou cadastro mudou desde a aprovação (virou cancelado, ganhou nota, já está como pedido...).
    return jsonb_build_object('estado', 'item_mudou');
  end if;
  -- Dados de cliente não ficam guardados na proposta depois de aplicada.
  update public.mcp_propostas
     set estado = 'aplicada', aplicado_em = now(),
         payload = case when tipo = 'cliente' then jsonb_build_object('dados', '{}'::jsonb, 'resumo', 'Cadastro de cliente') else payload end
   where id = v_p.id;
  insert into public.mcp_auditoria (barraca_id, token_id, ferramenta, argumentos, resultado)
  values (v_p.barraca_id, p_token_id, public._mcp_ferramenta_do_tipo(v_p.tipo), jsonb_build_object('proposta_id', v_p.id), 'ok');
  return jsonb_build_object('estado', 'ok', 'tipo', v_p.tipo, 'resumo', v_resumo);
end;
$$;

revoke all on function public._mcp_ferramenta_do_tipo(text) from public, anon, authenticated;
revoke all on function public._mcp_acao_cardapio(uuid, text, jsonb, text) from public, anon, authenticated;
revoke all on function public._mcp_acao_despachar(uuid, text, jsonb, uuid, text) from public, anon, authenticated;
revoke all on function public.mcp_acao_criar(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.mcp_acao_aplicar(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mcp_acao_criar(uuid, text, jsonb) to service_role;
grant execute on function public.mcp_acao_aplicar(uuid, uuid, text) to service_role;
