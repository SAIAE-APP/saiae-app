-- Gestão por IA (MCP), configurações da loja: taxa de entrega (padrão e por bairro), horário de funcionamento, modos de
-- atendimento e ligar/pausar cupom, mais a leitura mcp_configuracoes. Nunca apaga.
-- DECISÃO do dono do produto (2026-12-07): a IA pode ligar cupom (antes só o dono, no app).
-- Depende de 20261207110000. ORDEM DE DEPLOY: esta migration -> edge function mcp-saiae.
-- Rollback: delete from public.mcp_propostas where tipo in ('taxa_entrega', 'taxa_bairro', 'horario', 'modos', 'cupom_ligar');
--   recrie a constraint, _mcp_ferramenta_do_tipo, _mcp_acao_despachar, mcp_acao_criar e mcp_acao_aplicar pela 20261207110000;
--   drop function public._mcp_acao_config(uuid, text, jsonb, text); drop function public.mcp_configuracoes(uuid);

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
  or (tipo in ('chegou', 'desconto', 'pagamento', 'cliente', 'item_editar', 'item_criar', 'categoria', 'taxa_entrega', 'taxa_bairro', 'horario', 'modos', 'cupom_ligar') and item_id is null and preco_de is null and preco_para is null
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
    when 'taxa_entrega' then 'configurar_taxa_entrega' when 'taxa_bairro' then 'salvar_taxa_bairro' when 'horario' then 'definir_horario'
    when 'modos' then 'definir_modos_atendimento' when 'cupom_ligar' then 'ligar_cupom'
  end;
$$;

-- Mesmo contrato de _mcp_acao: p_esperado null = prévia; preenchido = grava só se o resumo de agora for igual.
create or replace function public._mcp_acao_config(p_barraca uuid, p_tipo text, p_dados jsonb, p_esperado text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_dias constant text[] := array['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  c_modos constant text[] := array['mesa', 'balcao', 'retirada', 'entrega'];
  v_b public.barracas%rowtype;
  v_t public.taxas_entrega_bairro%rowtype;
  v_c public.cupons%rowtype;
  v_h public.horarios_funcionamento%rowtype;
  v_campo text;
  v_hab boolean;
  v_edit boolean;
  v_ativo boolean;
  v_aberto boolean;
  v_valor integer;
  v_regra text;
  v_nome text;
  v_ab time;
  v_fe time;
  v_dia integer;
  v_dias integer[];
  v_modos text[];
  v_antes text;
  v_depois text;
  v_mudancas text[] := '{}';
  v_resumo text;
  v_dados jsonb := '{}';
begin
  foreach v_campo in array array['habilitada', 'editavel', 'ativo', 'aberto'] loop
    if coalesce(jsonb_typeof(p_dados -> v_campo), 'null') not in ('boolean', 'null') then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
  end loop;
  if coalesce(jsonb_typeof(p_dados -> 'valor_centavos'), 'null') <> 'null' then
    if jsonb_typeof(p_dados -> 'valor_centavos') <> 'number' or (p_dados ->> 'valor_centavos') !~ '^[0-9]{1,8}$' then
      return jsonb_build_object('estado', 'valor_invalido');
    end if;
    v_valor := (p_dados ->> 'valor_centavos')::integer;
  end if;
  v_hab := (p_dados ->> 'habilitada')::boolean;
  v_edit := (p_dados ->> 'editavel')::boolean;
  v_ativo := (p_dados ->> 'ativo')::boolean;
  v_aberto := (p_dados ->> 'aberto')::boolean;
  -- Trava a barraca: serializa mudanças de configuração feitas pela IA.
  select * into v_b from public.barracas where id = p_barraca for update;

  if p_tipo = 'taxa_entrega' then
    v_regra := p_dados ->> 'bairro_nao_listado';
    if v_regra is not null and v_regra not in ('taxa_padrao', 'bloquear') then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
    if v_hab is not null and v_hab <> v_b.taxa_entrega_habilitada then
      v_mudancas := v_mudancas || (case when v_hab then 'LIGAR a taxa de entrega' else 'DESLIGAR a taxa de entrega' end);
      v_dados := v_dados || jsonb_build_object('habilitada', v_hab);
    end if;
    if v_valor is not null and v_valor <> v_b.taxa_entrega_centavos then
      v_mudancas := v_mudancas || ('valor padrão de ' || public._mcp_reais(v_b.taxa_entrega_centavos) || ' para ' || public._mcp_reais(v_valor));
      v_dados := v_dados || jsonb_build_object('valor_centavos', v_valor);
    end if;
    if v_edit is not null and v_edit <> v_b.taxa_entrega_editavel then
      v_mudancas := v_mudancas || (case when v_edit then 'permitir mudar a taxa no pedido' else 'travar a taxa no pedido' end);
      v_dados := v_dados || jsonb_build_object('editavel', v_edit);
    end if;
    if v_regra is not null and v_regra <> v_b.entrega_bairro_nao_listado then
      v_mudancas := v_mudancas || (case when v_regra = 'bloquear' then 'NÃO entregar em bairro fora da lista' else 'cobrar a taxa padrão em bairro fora da lista' end);
      v_dados := v_dados || jsonb_build_object('bairro_nao_listado', v_regra);
    end if;
    if cardinality(v_mudancas) = 0 then
      return jsonb_build_object('estado', 'sem_mudanca');
    end if;
    v_resumo := 'Taxa de entrega: ' || array_to_string(v_mudancas, '; ');
    if p_esperado is not null and v_resumo = p_esperado then
      update public.barracas set
        taxa_entrega_habilitada = coalesce(v_hab, taxa_entrega_habilitada),
        taxa_entrega_centavos = coalesce(v_valor, taxa_entrega_centavos),
        taxa_entrega_editavel = coalesce(v_edit, taxa_entrega_editavel),
        entrega_bairro_nao_listado = coalesce(v_regra, entrega_bairro_nao_listado)
      where id = p_barraca;
    end if;

  elsif p_tipo = 'taxa_bairro' then
    v_nome := btrim(coalesce(p_dados ->> 'bairro', ''));
    if public.normalizar_bairro(v_nome) = '' or char_length(v_nome) > 80 then
      return jsonb_build_object('estado', 'bairro_invalido');
    end if;
    select * into v_t from public.taxas_entrega_bairro
     where barraca_id = p_barraca and bairro_normalizado = public.normalizar_bairro(v_nome) for update;
    if v_t.id is null then
      if v_valor is null then
        return jsonb_build_object('estado', 'valor_obrigatorio');
      end if;
      v_resumo := 'Cadastrar o bairro "' || v_nome || '" com taxa de ' || public._mcp_reais(v_valor)
        || (case when v_ativo is false then ' (desativado)' else '' end);
    else
      v_nome := v_t.bairro;
      if v_valor is not null and v_valor <> v_t.valor_centavos then
        v_mudancas := v_mudancas || ('taxa de ' || public._mcp_reais(v_t.valor_centavos) || ' para ' || public._mcp_reais(v_valor));
      end if;
      if v_ativo is not null and v_ativo <> v_t.ativo then
        v_mudancas := v_mudancas || (case when v_ativo then 'ativar' else 'desativar' end);
      end if;
      if cardinality(v_mudancas) = 0 then
        return jsonb_build_object('estado', 'sem_mudanca');
      end if;
      v_resumo := 'Bairro "' || v_nome || '": ' || array_to_string(v_mudancas, '; ');
    end if;
    v_dados := jsonb_build_object('bairro', v_nome, 'valor_centavos', v_valor, 'ativo', v_ativo);
    if p_esperado is not null and v_resumo = p_esperado then
      if v_t.id is null then
        insert into public.taxas_entrega_bairro (barraca_id, bairro, bairro_normalizado, valor_centavos, ativo)
        values (p_barraca, v_nome, public.normalizar_bairro(v_nome), v_valor, coalesce(v_ativo, true));
      else
        update public.taxas_entrega_bairro set valor_centavos = coalesce(v_valor, valor_centavos), ativo = coalesce(v_ativo, ativo) where id = v_t.id;
      end if;
    end if;

  elsif p_tipo = 'horario' then
    if jsonb_typeof(p_dados -> 'dias') is distinct from 'array' or v_aberto is null then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
    if jsonb_array_length(p_dados -> 'dias') not between 1 and 7
       or exists (select 1 from jsonb_array_elements(p_dados -> 'dias') e where jsonb_typeof(e) <> 'number' or (e #>> '{}') !~ '^[0-6]$') then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
    select array_agg(distinct e::integer order by e::integer) into v_dias from jsonb_array_elements_text(p_dados -> 'dias') e;
    if v_aberto then
      if coalesce(p_dados ->> 'abertura', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         or coalesce(p_dados ->> 'fechamento', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        return jsonb_build_object('estado', 'hora_invalida');
      end if;
      v_ab := (p_dados ->> 'abertura')::time;
      v_fe := (p_dados ->> 'fechamento')::time;
    end if;
    v_depois := (case when v_aberto then to_char(v_ab, 'HH24:MI') || ' às ' || to_char(v_fe, 'HH24:MI') else 'fechado' end);
    foreach v_dia in array v_dias loop
      v_h := null;
      select * into v_h from public.horarios_funcionamento where barraca_id = p_barraca and dia_semana = v_dia;
      v_antes := (case when v_h.aberto then coalesce(to_char(v_h.hora_abertura, 'HH24:MI'), '?') || ' às ' || coalesce(to_char(v_h.hora_fechamento, 'HH24:MI'), '?') else 'fechado' end);
      if v_antes <> v_depois then
        v_mudancas := v_mudancas || (c_dias[v_dia + 1] || ' de ' || v_antes || ' para ' || v_depois);
      end if;
    end loop;
    if cardinality(v_mudancas) = 0 then
      return jsonb_build_object('estado', 'sem_mudanca');
    end if;
    v_resumo := 'Horário: ' || array_to_string(v_mudancas, '; ');
    v_dados := jsonb_build_object('dias', to_jsonb(v_dias), 'aberto', v_aberto, 'abertura', p_dados -> 'abertura', 'fechamento', p_dados -> 'fechamento');
    if p_esperado is not null and v_resumo = p_esperado then
      insert into public.horarios_funcionamento (barraca_id, dia_semana, aberto, hora_abertura, hora_fechamento)
      select p_barraca, d, v_aberto, v_ab, v_fe from unnest(v_dias) d
      on conflict (barraca_id, dia_semana) do update
        set aberto = excluded.aberto, hora_abertura = excluded.hora_abertura, hora_fechamento = excluded.hora_fechamento;
    end if;

  elsif p_tipo = 'modos' then
    if jsonb_typeof(p_dados -> 'modos') is distinct from 'array' then
      return jsonb_build_object('estado', 'modos_invalidos');
    end if;
    if exists (select 1 from jsonb_array_elements(p_dados -> 'modos') e where jsonb_typeof(e) <> 'string' or not (e #>> '{}') = any (c_modos)) then
      return jsonb_build_object('estado', 'modos_invalidos');
    end if;
    select coalesce(array_agg(m order by o), '{}') into v_modos
      from unnest(c_modos) with ordinality as t(m, o) where (p_dados -> 'modos') ? m;
    if cardinality(v_modos) = 0 then
      return jsonb_build_object('estado', 'modos_invalidos');
    end if;
    if v_modos <@ v_b.modos_atendimento and v_b.modos_atendimento <@ v_modos then
      return jsonb_build_object('estado', 'sem_mudanca');
    end if;
    v_resumo := 'Modos de atendimento: de "' || array_to_string(v_b.modos_atendimento, ', ') || '" para "' || array_to_string(v_modos, ', ') || '"';
    v_dados := jsonb_build_object('modos', to_jsonb(v_modos));
    if p_esperado is not null and v_resumo = p_esperado then
      update public.barracas set modos_atendimento = v_modos where id = p_barraca;
    end if;

  elsif p_tipo = 'cupom_ligar' then
    if v_ativo is null then
      return jsonb_build_object('estado', 'dados_invalidos');
    end if;
    select * into v_c from public.cupons where barraca_id = p_barraca and codigo = upper(btrim(coalesce(p_dados ->> 'codigo', ''))) for update;
    if v_c.id is null then
      return jsonb_build_object('estado', 'cupom_nao_encontrado');
    end if;
    if v_c.ativo = v_ativo then
      return jsonb_build_object('estado', 'sem_mudanca');
    end if;
    if v_ativo and v_c.fim_em is not null and v_c.fim_em < now() then
      return jsonb_build_object('estado', 'cupom_vencido');
    end if;
    -- O resumo mostra o desconto: o dono aprova sabendo o que passa a valer.
    v_resumo := (case when v_ativo then 'LIGAR' else 'PAUSAR' end) || ' o cupom ' || v_c.codigo || ' ('
      || (case when v_c.tipo = 'percentual' then v_c.valor || '%' else public._mcp_reais(v_c.valor) end) || ' de desconto)'
      || (case when v_ativo and not v_b.cupons_habilitado then '. Atenção: os cupons estão desligados na barraca' else '' end);
    v_dados := jsonb_build_object('codigo', v_c.codigo, 'ativo', v_ativo);
    if p_esperado is not null and v_resumo = p_esperado then
      update public.cupons set ativo = v_ativo where id = v_c.id;
    end if;
  else
    return jsonb_build_object('estado', 'tipo_invalido');
  end if;

  if p_esperado is not null and v_resumo <> p_esperado then
    return jsonb_build_object('estado', 'item_mudou');
  end if;
  return jsonb_build_object('estado', 'ok', 'resumo', v_resumo, 'dados', v_dados);
end;
$$;

-- Leitura das configurações que as ferramentas acima mudam.
create or replace function public.mcp_configuracoes(p_token_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_b public.barracas%rowtype;
begin
  select b.* into v_b from public.mcp_tokens t join public.barracas b on b.id = t.barraca_id
  where t.id = p_token_id and t.revogado_em is null
    and exists (select 1 from public.usuarios_barracas ub where ub.barraca_id = t.barraca_id and ub.usuario_id = t.criado_por and ub.papel = 'dono');
  if not found then
    return jsonb_build_object('estado', 'token_invalido');
  end if;
  return jsonb_build_object('estado', 'ok',
    'modos_atendimento', to_jsonb(v_b.modos_atendimento),
    'taxa_entrega', jsonb_build_object('habilitada', v_b.taxa_entrega_habilitada, 'valor_centavos', v_b.taxa_entrega_centavos,
      'editavel_no_pedido', v_b.taxa_entrega_editavel, 'bairro_nao_listado', v_b.entrega_bairro_nao_listado),
    'bairros', coalesce((select jsonb_agg(jsonb_build_object('bairro', x.bairro, 'valor_centavos', x.valor_centavos, 'ativo', x.ativo) order by x.bairro)
      from public.taxas_entrega_bairro x where x.barraca_id = v_b.id), '[]'::jsonb),
    'horarios', coalesce((select jsonb_agg(jsonb_build_object('dia', h.dia_semana, 'aberto', h.aberto,
        'abertura', to_char(h.hora_abertura, 'HH24:MI'), 'fechamento', to_char(h.hora_fechamento, 'HH24:MI')) order by h.dia_semana)
      from public.horarios_funcionamento h where h.barraca_id = v_b.id), '[]'::jsonb),
    'cupons_ligados_na_barraca', v_b.cupons_habilitado,
    'cupons', coalesce((select jsonb_agg(jsonb_build_object('codigo', k.codigo, 'tipo', k.tipo, 'valor', k.valor, 'ativo', k.ativo, 'fim_em', k.fim_em,
        'limite_usos', k.limite_usos, 'pedido_minimo_centavos', k.pedido_minimo_centavos) order by k.codigo)
      from public.cupons k where k.barraca_id = v_b.id), '[]'::jsonb));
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
  if p_tipo in ('taxa_entrega', 'taxa_bairro', 'horario', 'modos', 'cupom_ligar') then
    return public._mcp_acao_config(p_barraca, p_tipo, p_dados, p_esperado);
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
  if p_tipo is null or p_tipo not in ('chegou', 'desconto', 'pagamento', 'cliente', 'item_editar', 'item_criar', 'categoria', 'taxa_entrega', 'taxa_bairro', 'horario', 'modos', 'cupom_ligar') or jsonb_typeof(p_dados) is distinct from 'object' then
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
  if p_tipo_esperado is distinct from v_p.tipo or v_p.tipo not in ('chegou', 'desconto', 'pagamento', 'cliente', 'item_editar', 'item_criar', 'categoria', 'taxa_entrega', 'taxa_bairro', 'horario', 'modos', 'cupom_ligar') then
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
revoke all on function public._mcp_acao_config(uuid, text, jsonb, text) from public, anon, authenticated;
revoke all on function public._mcp_acao_despachar(uuid, text, jsonb, uuid, text) from public, anon, authenticated;
revoke all on function public.mcp_configuracoes(uuid) from public, anon, authenticated;
revoke all on function public.mcp_acao_criar(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.mcp_acao_aplicar(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.mcp_configuracoes(uuid) to service_role;
grant execute on function public.mcp_acao_criar(uuid, text, jsonb) to service_role;
grant execute on function public.mcp_acao_aplicar(uuid, uuid, text) to service_role;
