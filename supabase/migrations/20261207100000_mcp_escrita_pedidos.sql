-- Gestão por IA (MCP), escrita de pedidos e clientes: marcar "cliente chegou", dar desconto manual, definir a forma de
-- pagamento de um pedido "na entrega" e salvar cadastro de cliente. Mesmo fluxo de proposta das outras ações.
-- Depende de 20261206150000 (desconto manual e cliente chegou) e das migrations do MCP.
-- ORDEM DE DEPLOY: esta migration -> edge function mcp-saiae -> app.
--
-- Cada ação é descrita por _mcp_acao(): valida, escreve o RESUMO em português (o que o dono aprova) e, na aplicação,
-- só grava se o resumo recalculado for IGUAL ao aprovado (qualquer mudança no pedido ou no cadastro invalida).
--
-- Rollback: delete from public.mcp_propostas where tipo in ('chegou','desconto','pagamento','cliente');
--   drop function public.mcp_acao_criar(uuid, text, jsonb); drop function public.mcp_acao_aplicar(uuid, uuid, text);
--   drop function public._mcp_acao(uuid, text, jsonb, uuid, text); drop function public._mcp_reais(bigint);
--   e recrie a constraint, _mcp_ferramenta_do_tipo e mcp_proposta_listar pela migration 20261129100000.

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
  or (tipo in ('chegou', 'desconto', 'pagamento', 'cliente') and item_id is null and preco_de is null and preco_para is null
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
  end;
$$;

create or replace function public._mcp_reais(p_centavos bigint)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select 'R$ ' || replace(to_char(p_centavos / 100.0, 'FM999999990.00'), '.', ',');
$$;

-- p_esperado null = só prévia (devolve {estado, resumo, dados} sem gravar). p_esperado preenchido = grava, mas só se o
-- resumo de agora for igual a ele. O pedido é identificado pela senha + dia (a senha reinicia todo dia).
create or replace function public._mcp_acao(p_barraca uuid, p_tipo text, p_dados jsonb, p_usuario uuid, p_esperado text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fuso text := public._mcp_fuso(p_barraca);
  v_dia date;
  v_senha integer;
  v_n integer;
  v_p public.pedidos%rowtype;
  v_titulo text;
  v_resumo text;
  v_dados jsonb;
  v_chegou boolean;
  v_centavos bigint;
  v_itens bigint;
  v_motivo text;
  v_metodo text;
  v_c public.clientes_finais%rowtype;
  v_existe boolean;
  v_tel text;
  v_campo text;
  v_novo text;
  v_antigo text;
  v_mudancas text[] := '{}';
  v_valores jsonb := '{}';
begin
  if p_tipo in ('chegou', 'desconto', 'pagamento') then
    if jsonb_typeof(p_dados -> 'senha') is distinct from 'number' or (p_dados ->> 'senha') !~ '^[0-9]{1,6}$' then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
    v_senha := (p_dados ->> 'senha')::integer;
    v_dia := case when coalesce(jsonb_typeof(p_dados -> 'data'), 'null') = 'null' then (now() at time zone v_fuso)::date
                  else public._mcp_data_valida(p_dados ->> 'data') end;
    if v_dia is null then
      return jsonb_build_object('estado', 'data_invalida');
    end if;
    select count(*) into v_n from public.pedidos p
     where p.barraca_id = p_barraca and p.senha = v_senha and (p.criado_em at time zone v_fuso)::date = v_dia;
    if v_n = 0 then
      return jsonb_build_object('estado', 'pedido_nao_encontrado');
    end if;
    if v_n > 1 then
      return jsonb_build_object('estado', 'pedido_ambiguo');
    end if;
    select * into v_p from public.pedidos p
     where p.barraca_id = p_barraca and p.senha = v_senha and (p.criado_em at time zone v_fuso)::date = v_dia
     for update;
    if v_p.status::text = 'cancelado' then
      return jsonb_build_object('estado', 'pedido_cancelado');
    end if;
    v_titulo := 'Pedido ' || v_senha || ' de ' || to_char(v_dia, 'DD/MM')
      || coalesce(' (' || nullif(btrim(coalesce(v_p.cliente_nome, v_p.entrega_nome)), '') || ')', '');
    v_dados := jsonb_build_object('senha', v_senha, 'data', v_dia);
  end if;

  if p_tipo = 'chegou' then
    if jsonb_typeof(p_dados -> 'chegou') is distinct from 'boolean' then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
    v_chegou := (p_dados ->> 'chegou')::boolean;
    if coalesce(v_p.tipo_atendimento, case when v_p.viagem then 'retirada' else 'balcao' end) <> 'retirada' then
      return jsonb_build_object('estado', 'nao_e_retirada');
    end if;
    if v_p.status::text = 'entregue' then
      return jsonb_build_object('estado', 'pedido_entregue');
    end if;
    if (v_p.cliente_chegou_em is not null) = v_chegou then
      return jsonb_build_object('estado', 'sem_mudanca');
    end if;
    v_resumo := v_titulo || case when v_chegou then ': marcar que o cliente CHEGOU' else ': desmarcar "cliente chegou"' end;
    v_dados := v_dados || jsonb_build_object('chegou', v_chegou);

  elsif p_tipo = 'desconto' then
    if jsonb_typeof(p_dados -> 'centavos') is distinct from 'number' or (p_dados ->> 'centavos') !~ '^[0-9]{1,8}$'
       or coalesce(jsonb_typeof(p_dados -> 'motivo'), 'null') not in ('string', 'null') then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
    v_centavos := (p_dados ->> 'centavos')::bigint;
    v_motivo := case when v_centavos > 0 then nullif(left(btrim(coalesce(p_dados ->> 'motivo', '')), 120), '') end;
    if v_p.comanda_id is not null then
      return jsonb_build_object('estado', 'pedido_de_comanda');
    end if;
    if v_p.nfce_chave is not null or (v_p.nfce_status is not null and v_p.nfce_status not in ('erro', 'erro_autorizacao')) then
      return jsonb_build_object('estado', 'nfce_emitida');
    end if;
    if v_p.metodo_pagamento = 'gratis' or exists (select 1 from public.pagamentos_pendentes pp where pp.pedido_id = v_p.id) then
      return jsonb_build_object('estado', 'pago_online');
    end if;
    if coalesce(v_p.desconto_cupom_centavos, 0) > 0 or coalesce(v_p.cashback_usado_centavos, 0) > 0 then
      return jsonb_build_object('estado', 'tem_beneficio');
    end if;
    select coalesce(sum(i.preco_centavos_unitario::bigint * i.quantidade), 0) into v_itens
      from public.itens_do_pedido i where i.pedido_id = v_p.id and not i.removido;
    if v_centavos > v_itens then
      return jsonb_build_object('estado', 'maior_que_itens', 'itens_centavos', v_itens);
    end if;
    if v_centavos = v_p.desconto_manual_centavos and v_motivo is not distinct from v_p.desconto_manual_motivo then
      return jsonb_build_object('estado', 'sem_mudanca');
    end if;
    v_resumo := v_titulo || ': desconto de ' || public._mcp_reais(v_p.desconto_manual_centavos) || ' para '
      || public._mcp_reais(v_centavos) || ' (itens ' || public._mcp_reais(v_itens) || ')' || coalesce('. Motivo: ' || v_motivo, '');
    v_dados := v_dados || jsonb_build_object('centavos', v_centavos, 'motivo', v_motivo);

  elsif p_tipo = 'pagamento' then
    v_metodo := p_dados ->> 'metodo';
    if v_metodo is null or v_metodo not in ('dinheiro', 'debito', 'credito', 'pix', 'vale_alimentacao', 'vale_refeicao') then
      return jsonb_build_object('estado', 'metodo_invalido');
    end if;
    -- Rodada de comanda aberta também é 'na_entrega': quem define o método dela é o fechamento da comanda.
    if v_p.comanda_id is not null then
      return jsonb_build_object('estado', 'pedido_de_comanda');
    end if;
    if v_p.metodo_pagamento is distinct from 'na_entrega' then
      return jsonb_build_object('estado', 'ja_definido', 'metodo', v_p.metodo_pagamento);
    end if;
    v_resumo := v_titulo || ': definir pagamento como ' || case v_metodo
      when 'dinheiro' then 'Dinheiro' when 'debito' then 'Débito' when 'credito' then 'Crédito' when 'pix' then 'Pix'
      when 'vale_alimentacao' then 'Vale alimentação' else 'Vale refeição' end;
    v_dados := v_dados || jsonb_build_object('metodo', v_metodo);

  elsif p_tipo = 'cliente' then
    v_tel := regexp_replace(coalesce(p_dados ->> 'telefone', ''), '\D', '', 'g');
    if length(v_tel) in (12, 13) and left(v_tel, 2) = '55' then
      v_tel := substr(v_tel, 3); -- mesma regra do trigger de clientes_finais
    end if;
    if v_tel !~ '^[0-9]{8,15}$' then
      return jsonb_build_object('estado', 'telefone_invalido');
    end if;
    select * into v_c from public.clientes_finais where barraca_id = p_barraca and telefone = v_tel for update;
    v_existe := found;
    foreach v_campo in array array['nome', 'rua', 'numero', 'bairro', 'referencia'] loop
      if coalesce(jsonb_typeof(p_dados -> v_campo), 'null') not in ('string', 'null') then
        return jsonb_build_object('estado', 'dados_invalidos');
      end if;
      v_novo := nullif(left(btrim(coalesce(p_dados ->> v_campo, '')), 120), '');
      continue when v_novo is null; -- campo omitido nunca apaga o que já existe
      v_antigo := to_jsonb(v_c) ->> v_campo;
      continue when v_existe and v_antigo is not distinct from v_novo;
      v_valores := v_valores || jsonb_build_object(v_campo, v_novo);
      v_mudancas := v_mudancas || (v_campo || case when v_existe then ' "' || coalesce(v_antigo, '') || '" → "' || v_novo || '"' else ' "' || v_novo || '"' end);
    end loop;
    if not v_existe and not (v_valores ? 'nome') then
      return jsonb_build_object('estado', 'nome_obrigatorio');
    end if;
    if cardinality(v_mudancas) = 0 then
      return jsonb_build_object('estado', 'sem_mudanca');
    end if;
    v_resumo := case when v_existe then 'Atualizar o cliente ' else 'Cadastrar o cliente ' end || v_tel || ': ' || array_to_string(v_mudancas, ', ');
    v_dados := v_valores || jsonb_build_object('telefone', v_tel);

  else
    return jsonb_build_object('estado', 'tipo_invalido');
  end if;

  if p_esperado is not null then
    if v_resumo <> p_esperado then
      return jsonb_build_object('estado', 'item_mudou');
    end if;
    if p_tipo = 'chegou' then
      update public.pedidos set cliente_chegou_em = case when v_chegou then now() end where id = v_p.id;
    elsif p_tipo = 'desconto' then
      update public.pedidos set desconto_manual_centavos = v_centavos::integer, desconto_manual_motivo = v_motivo where id = v_p.id;
    elsif p_tipo = 'pagamento' then
      update public.pedidos set metodo_pagamento = v_metodo, metodo_definido_em = now(), metodo_definido_por = p_usuario where id = v_p.id;
    elsif v_existe then
      update public.clientes_finais set
        nome = coalesce(v_valores ->> 'nome', nome), rua = coalesce(v_valores ->> 'rua', rua),
        numero = coalesce(v_valores ->> 'numero', numero), bairro = coalesce(v_valores ->> 'bairro', bairro),
        referencia = coalesce(v_valores ->> 'referencia', referencia)
      where id = v_c.id;
    else
      -- Sem consentimento de marketing nem LGPD: quem consente é o próprio cliente, a IA não inventa.
      insert into public.clientes_finais (barraca_id, telefone, nome, rua, numero, bairro, referencia, origem)
      values (p_barraca, v_tel, v_valores ->> 'nome', coalesce(v_valores ->> 'rua', ''), coalesce(v_valores ->> 'numero', ''),
              coalesce(v_valores ->> 'bairro', ''), v_valores ->> 'referencia', 'ia');
    end if;
  end if;
  return jsonb_build_object('estado', 'ok', 'resumo', v_resumo, 'dados', v_dados);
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
  if p_tipo is null or p_tipo not in ('chegou', 'desconto', 'pagamento', 'cliente') or jsonb_typeof(p_dados) is distinct from 'object' then
    return jsonb_build_object('estado', 'tipo_invalido');
  end if;
  v_r := public._mcp_acao(v_t.barraca_id, p_tipo, p_dados, v_t.criado_por, null);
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
  if p_tipo_esperado is distinct from v_p.tipo or v_p.tipo not in ('chegou', 'desconto', 'pagamento', 'cliente') then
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
  v_r := public._mcp_acao(v_p.barraca_id, v_p.tipo, v_p.payload -> 'dados', v_p.decidido_por, v_resumo);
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

-- Igual à de 20261129100000, só com item_nome caindo no resumo: app antigo (sem a tela nova) mostra pelo menos o texto.
create or replace function public.mcp_proposta_listar(p_barraca_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.usuarios_barracas
    where barraca_id = p_barraca_id and usuario_id = auth.uid() and papel = 'dono'
  ) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'tipo', p.tipo, 'item_nome', coalesce(i.nome, p.payload ->> 'resumo'), 'preco_de', p.preco_de, 'preco_para', p.preco_para,
      'payload', case when p.tipo = 'cardapio' then public._mcp_cardapio_resumo(p.barraca_id, p.payload)
                      else p.payload - 'foto_antiga_url' end,
      'foto_atual_url', case when p.tipo = 'foto' then i.foto_url end,
      'estoque_atual', i.estoque_qtd,
      'token_nome', t.nome, 'criado_em', p.criado_em, 'expira_em', p.expira_em
    ) order by p.criado_em desc)
    from public.mcp_propostas p
    left join public.itens i on i.id = p.item_id
    join public.mcp_tokens t on t.id = p.token_id
    where p.barraca_id = p_barraca_id and p.estado = 'pendente' and p.expira_em >= now()
  ), '[]'::jsonb);
end;
$$;

revoke all on function public._mcp_ferramenta_do_tipo(text) from public, anon, authenticated;
revoke all on function public._mcp_reais(bigint) from public, anon, authenticated;
revoke all on function public._mcp_acao(uuid, text, jsonb, uuid, text) from public, anon, authenticated;
revoke all on function public.mcp_acao_criar(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.mcp_acao_aplicar(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.mcp_proposta_listar(uuid) from public, anon;
grant execute on function public.mcp_acao_criar(uuid, text, jsonb) to service_role;
grant execute on function public.mcp_acao_aplicar(uuid, uuid, text) to service_role;
grant execute on function public.mcp_proposta_listar(uuid) to authenticated;
