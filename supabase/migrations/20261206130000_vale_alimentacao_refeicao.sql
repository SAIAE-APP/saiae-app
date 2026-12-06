-- Vale alimentação (VA) e vale refeição (VR) no balcão, opt-in por barraca (metodos_pagamento_ativos).
--  * pedidos_metodo_pagamento_check ganha 'vale_alimentacao' e 'vale_refeicao' (NULL e os 6 valores anteriores seguem válidos).
--  * barracas.taxa_vale_alimentacao_bps / taxa_vale_refeicao_bps (bps, 0 = sem taxa), só para estimar o líquido no relatório.
--  * As funções com lista fixa de método aceitam os dois novos. Corpo de cada uma = versão VIGENTE no repo, só a lista muda:
--    entregador_confirmar (20261006150000), definir_metodo_pagamento (20261010100000), corrigir_metodo_pagamento
--    (20261025100000), fechar_comanda (20261029140000), onboarding_salvar_passo (20261108120000).
--  * Idempotente. Padrão de barraca nova NÃO muda (os vales nunca entram sozinhos em metodos_pagamento_ativos).
-- ORDEM: esta migration -> edge function emitir-nfce (tPag 10/11) -> app.
-- Rollback: recriar o CHECK sem os vales (antes, migrar pedidos vale_*), drop das 2 colunas e reaplicar as funções das migrations citadas.

alter table public.pedidos drop constraint if exists pedidos_metodo_pagamento_check;
alter table public.pedidos
  add constraint pedidos_metodo_pagamento_check
  check (metodo_pagamento in ('dinheiro', 'debito', 'credito', 'pix', 'na_entrega', 'gratis', 'vale_alimentacao', 'vale_refeicao'));

alter table public.barracas
  add column if not exists taxa_vale_alimentacao_bps integer not null default 0,
  add column if not exists taxa_vale_refeicao_bps integer not null default 0;

alter table public.barracas drop constraint if exists barracas_taxa_vale_alimentacao_bps_check;
alter table public.barracas add constraint barracas_taxa_vale_alimentacao_bps_check check (taxa_vale_alimentacao_bps between 0 and 5000);
alter table public.barracas drop constraint if exists barracas_taxa_vale_refeicao_bps_check;
alter table public.barracas add constraint barracas_taxa_vale_refeicao_bps_check check (taxa_vale_refeicao_bps between 0 and 5000);

create or replace function public.entregador_confirmar(p_token text, p_metodo text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pedido public.pedidos%rowtype;
begin
  if p_token is null or length(p_token) < 32 then
    return jsonb_build_object('estado', 'invalido');
  end if;
  if public._entregador_bloqueado() then
    return jsonb_build_object('estado', 'bloqueado');
  end if;
  if p_metodo is not null and p_metodo not in ('dinheiro', 'debito', 'credito', 'pix', 'vale_alimentacao', 'vale_refeicao') then
    return jsonb_build_object('estado', 'metodo_invalido');
  end if;

  select * into v_pedido from public.pedidos where entrega_token = p_token for update;
  if not found then
    perform public._entregador_registrar_falha();
    return jsonb_build_object('estado', 'invalido');
  end if;

  if v_pedido.entrega_confirmada_em is not null or v_pedido.status = 'entregue' then
    return jsonb_build_object('estado', 'ja_confirmado', 'senha', v_pedido.senha);
  end if;
  if v_pedido.status = 'cancelado' then
    return jsonb_build_object('estado', 'cancelado');
  end if;
  if v_pedido.criado_em < now() - interval '24 hours' then
    return jsonb_build_object('estado', 'expirado');
  end if;

  -- "Pagar na entrega": o método real é obrigatório e vem do entregador.
  -- Qualquer outro método já está definido e NÃO muda.
  if v_pedido.metodo_pagamento = 'na_entrega' and p_metodo is null then
    return jsonb_build_object('estado', 'metodo_obrigatorio');
  end if;

  update public.pedidos
     set metodo_pagamento = case when metodo_pagamento = 'na_entrega' then p_metodo else metodo_pagamento end,
         status = 'entregue',
         pronto_em = coalesce(pronto_em, now()),
         entregue_em = now(),
         entrega_confirmada_em = now()
   where id = v_pedido.id;

  return jsonb_build_object('estado', 'confirmado', 'senha', v_pedido.senha);
end;
$$;

revoke all on function public.entregador_confirmar(text, text) from public;
grant execute on function public.entregador_confirmar(text, text) to anon, authenticated;

create or replace function public.definir_metodo_pagamento(p_pedido_id uuid, p_metodo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pedido public.pedidos%rowtype;
begin
  if auth.uid() is null then
    return jsonb_build_object('estado', 'nao_autenticado');
  end if;
  if p_metodo is null or p_metodo not in ('dinheiro', 'debito', 'credito', 'pix', 'vale_alimentacao', 'vale_refeicao') then
    return jsonb_build_object('estado', 'metodo_invalido');
  end if;

  select * into v_pedido from public.pedidos where id = p_pedido_id for update;

  -- Mesma resposta para "não existe" e "sem acesso": não revela pedido de outra barraca.
  if not found or not public.usuario_tem_acesso_barraca(v_pedido.barraca_id) then
    return jsonb_build_object('estado', 'sem_acesso');
  end if;

  -- Idempotente: repetir o mesmo método (duplo toque, retry) não é erro.
  if v_pedido.metodo_pagamento = p_metodo then
    return jsonb_build_object('estado', 'ok', 'metodo', p_metodo);
  end if;

  if v_pedido.status = 'cancelado' then
    return jsonb_build_object('estado', 'cancelado');
  end if;

  -- Nunca sobrescreve um método já definido (inclusive o escolhido pelo entregador).
  if v_pedido.metodo_pagamento is distinct from 'na_entrega' then
    return jsonb_build_object('estado', 'ja_definido', 'metodo', v_pedido.metodo_pagamento);
  end if;

  update public.pedidos
     set metodo_pagamento = p_metodo,
         metodo_definido_em = now(),
         metodo_definido_por = auth.uid()
   where id = v_pedido.id;

  return jsonb_build_object('estado', 'ok', 'metodo', p_metodo);
end;
$$;

revoke all on function public.definir_metodo_pagamento(uuid, text) from public, anon;
grant execute on function public.definir_metodo_pagamento(uuid, text) to authenticated;

create or replace function public.corrigir_metodo_pagamento(p_pedido_id uuid, p_metodo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_pedido public.pedidos%rowtype;
begin
  if auth.uid() is null then
    return jsonb_build_object('estado', 'nao_autenticado');
  end if;
  if p_metodo is null or p_metodo not in ('dinheiro', 'debito', 'credito', 'pix', 'vale_alimentacao', 'vale_refeicao') then
    return jsonb_build_object('estado', 'metodo_invalido');
  end if;

  select * into v_pedido from public.pedidos where id = p_pedido_id for update;

  -- Mesma resposta para "não existe", "sem acesso" e "não é o dono": não revela pedido de outra barraca.
  if not found
     or not public.usuario_tem_acesso_barraca(v_pedido.barraca_id)
     or not exists (
       select 1 from public.usuarios_barracas ub
        where ub.usuario_id = auth.uid() and ub.barraca_id = v_pedido.barraca_id and ub.papel = 'dono'
     ) then
    return jsonb_build_object('estado', 'sem_acesso');
  end if;

  if v_pedido.metodo_pagamento = p_metodo then
    return jsonb_build_object('estado', 'ok', 'metodo', p_metodo);
  end if;

  if v_pedido.status = 'cancelado' then
    return jsonb_build_object('estado', 'cancelado');
  end if;

  if v_pedido.metodo_pagamento = 'gratis' then
    return jsonb_build_object('estado', 'nao_corrigivel');
  end if;

  if v_pedido.nfce_chave is not null
     or (v_pedido.nfce_status is not null and v_pedido.nfce_status not in ('erro', 'erro_autorizacao')) then
    return jsonb_build_object('estado', 'nfce_emitida', 'metodo', v_pedido.metodo_pagamento);
  end if;

  update public.pedidos
     set metodo_pagamento = p_metodo,
         metodo_definido_em = coalesce(metodo_definido_em, now()),
         metodo_definido_por = coalesce(metodo_definido_por, auth.uid()),
         metodo_corrigido_em = now(),
         metodo_corrigido_por = auth.uid()
   where id = v_pedido.id;

  insert into public.pedidos_metodo_historico (pedido_id, barraca_id, metodo_antes, metodo_depois, por)
  values (v_pedido.id, v_pedido.barraca_id, v_pedido.metodo_pagamento, p_metodo, auth.uid());

  return jsonb_build_object('estado', 'ok', 'metodo', p_metodo);
end;
$$;

revoke all on function public.corrigir_metodo_pagamento(uuid, text) from public, anon;
grant execute on function public.corrigir_metodo_pagamento(uuid, text) to authenticated;

create or replace function public.fechar_comanda(p_comanda_id uuid, p_metodo text, p_cobrar_taxa_servico boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_comanda public.comandas%rowtype;
  v_subtotal bigint;
  v_bps integer := 0;
  v_taxa bigint := 0;
begin
  if auth.uid() is null then
    return jsonb_build_object('estado', 'nao_autenticado');
  end if;
  if p_metodo is not null and p_metodo not in ('dinheiro', 'debito', 'credito', 'pix', 'vale_alimentacao', 'vale_refeicao') then
    return jsonb_build_object('estado', 'metodo_invalido');
  end if;

  -- ORDEM DAS TRAVAS: comanda primeiro, pedidos depois (ver 20261029110000_fechar_comanda.sql).
  select * into v_comanda from public.comandas where id = p_comanda_id for update;

  if not found or not public.usuario_tem_acesso_barraca(v_comanda.barraca_id) then
    return jsonb_build_object('estado', 'sem_acesso');
  end if;

  -- Soma dos itens não removidos das rodadas não canceladas (mesma regra de subtotalDaComanda).
  select coalesce(sum(i.quantidade::bigint * i.preco_centavos_unitario), 0) into v_subtotal
    from public.pedidos p
    join public.itens_do_pedido i on i.pedido_id = p.id and not coalesce(i.removido, false)
   where p.comanda_id = v_comanda.id and p.status::text <> 'cancelado';

  if v_comanda.status = 'fechada' then
    -- Fechada vazia (sem cobrança): qualquer reenvio é ok.
    if v_comanda.metodo_pagamento is null then
      return jsonb_build_object('estado', 'ok', 'metodo', null, 'subtotal_centavos', 0,
        'taxa_servico_centavos', 0, 'total_centavos', 0);
    end if;
    if v_comanda.metodo_pagamento = p_metodo then
      return jsonb_build_object('estado', 'ok', 'metodo', p_metodo, 'subtotal_centavos', v_subtotal,
        'taxa_servico_centavos', v_comanda.taxa_servico_centavos,
        'total_centavos', v_subtotal + v_comanda.taxa_servico_centavos);
    end if;
    return jsonb_build_object('estado', 'ja_fechada', 'metodo', v_comanda.metodo_pagamento);
  end if;

  if not exists (select 1 from public.pedidos p where p.comanda_id = v_comanda.id and p.status::text <> 'cancelado') then
    update public.comandas
       set status = 'fechada',
           fechada_em = now(),
           fechada_por = auth.uid(),
           metodo_pagamento = null,
           taxa_servico_bps = 0,
           taxa_servico_centavos = 0
     where id = v_comanda.id;
    return jsonb_build_object('estado', 'ok', 'metodo', null, 'subtotal_centavos', 0,
      'taxa_servico_centavos', 0, 'total_centavos', 0);
  end if;

  if p_metodo is null then
    return jsonb_build_object('estado', 'metodo_invalido');
  end if;

  if coalesce(p_cobrar_taxa_servico, false) then
    select case when b.taxa_servico_habilitada then b.taxa_servico_bps else 0 end into v_bps
      from public.barracas b where b.id = v_comanda.barraca_id;
    v_bps := coalesce(v_bps, 0);
    if v_bps > 0 and v_subtotal > 0 then
      v_taxa := (v_subtotal * v_bps + 5000) / 10000; -- inteiros positivos: divisão = floor
    end if;
  end if;

  update public.pedidos
     set metodo_pagamento = p_metodo,
         metodo_definido_em = now(),
         metodo_definido_por = auth.uid()
   where comanda_id = v_comanda.id
     and status::text <> 'cancelado'
     and metodo_pagamento = 'na_entrega';

  update public.comandas
     set status = 'fechada',
         fechada_em = now(),
         fechada_por = auth.uid(),
         metodo_pagamento = p_metodo,
         taxa_servico_bps = v_bps,
         taxa_servico_centavos = v_taxa
   where id = v_comanda.id;

  return jsonb_build_object('estado', 'ok', 'metodo', p_metodo, 'subtotal_centavos', v_subtotal,
    'taxa_servico_centavos', v_taxa, 'total_centavos', v_subtotal + v_taxa);
end;
$$;

revoke all on function public.fechar_comanda(uuid, text, boolean) from public, anon;
grant execute on function public.fechar_comanda(uuid, text, boolean) to authenticated;

create or replace function public.onboarding_salvar_passo(p_barraca_id uuid, p_etapa integer, p_dados jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  d jsonb := coalesce(p_dados, '{}'::jsonb);
  v_lista text[];
  v_item jsonb;
  v_dia integer;
  v_aberto boolean;
  v_abre time;
  v_fecha time;
  v_algum_aberto boolean := false;
  v_concluido timestamptz;
  v_comanda boolean;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;
  if not exists (
    select 1 from public.usuarios_barracas where usuario_id = auth.uid() and barraca_id = p_barraca_id and papel = 'dono'
  ) then
    raise exception 'sem acesso a esta barraca';
  end if;
  if exists (select 1 from public.barracas where id = p_barraca_id and arquivada_em is not null) then
    raise exception 'sem acesso a esta barraca'; -- barraca arquivada
  end if;
  if p_etapa is null or p_etapa not between 3 and 10 then
    raise exception 'etapa_invalida';
  end if;
  if jsonb_typeof(d) <> 'object' then
    raise exception 'dados_invalidos';
  end if;

  if p_etapa = 3 then
    -- A barraca acabou de nascer: leva a categoria escolhida no passo 2 (que ficou no usuário).
    update public.barracas b
       set categoria_negocio = coalesce(b.categoria_negocio, (select p.categoria_negocio from public.perfis_usuario p where p.usuario_id = auth.uid()))
     where b.id = p_barraca_id;

  elsif p_etapa = 4 then
    if d ? 'cnpj' and d->>'cnpj' is not null and d->>'cnpj' !~ '^[0-9]{14}$' then
      raise exception 'cnpj_invalido';
    end if;
    update public.barracas set
      cnpj = case when d ? 'cnpj' then nullif(d->>'cnpj', '') else cnpj end,
      sem_cnpj = case when d ? 'sem_cnpj' then coalesce((d->>'sem_cnpj')::boolean, false) else sem_cnpj end,
      emitente_razao_social = case when d ? 'razao_social' then nullif(left(btrim(d->>'razao_social'), 120), '') else emitente_razao_social end
    where id = p_barraca_id;

  elsif p_etapa = 5 then
    update public.barracas set
      endereco_cep = case when d ? 'cep' then nullif(regexp_replace(coalesce(d->>'cep', ''), '\D', '', 'g'), '') else endereco_cep end,
      endereco_rua = case when d ? 'rua' then nullif(left(btrim(d->>'rua'), 120), '') else endereco_rua end,
      endereco_numero = case when d ? 'numero' then nullif(left(btrim(d->>'numero'), 20), '') else endereco_numero end,
      endereco_complemento = case when d ? 'complemento' then nullif(left(btrim(d->>'complemento'), 80), '') else endereco_complemento end,
      endereco_bairro = case when d ? 'bairro' then nullif(left(btrim(d->>'bairro'), 80), '') else endereco_bairro end,
      endereco_cidade = case when d ? 'cidade' then nullif(left(btrim(d->>'cidade'), 80), '') else endereco_cidade end,
      endereco_uf = case when d ? 'uf' then nullif(upper(btrim(d->>'uf')), '') else endereco_uf end
    where id = p_barraca_id;

  elsif p_etapa = 6 then
    if coalesce(jsonb_typeof(d->'horarios'), '') <> 'array' or jsonb_array_length(d->'horarios') not between 1 and 7 then
      raise exception 'horarios_invalidos';
    end if;
    for v_item in select * from jsonb_array_elements(d->'horarios') loop
      v_dia := (v_item->>'dia')::integer;
      v_aberto := coalesce((v_item->>'aberto')::boolean, false);
      if v_dia is null or v_dia not between 0 and 6 then
        raise exception 'horarios_invalidos';
      end if;
      if v_aberto then
        v_abre := (v_item->>'abre')::time;
        v_fecha := (v_item->>'fecha')::time;
        if v_abre is null or v_fecha is null then
          raise exception 'horarios_invalidos';
        end if;
        v_algum_aberto := true;
      else
        v_abre := null;
        v_fecha := null;
      end if;
      insert into public.horarios_funcionamento (barraca_id, dia_semana, aberto, hora_abertura, hora_fechamento)
      values (p_barraca_id, v_dia, v_aberto, v_abre, v_fecha)
      on conflict (barraca_id, dia_semana) do update
        set aberto = excluded.aberto, hora_abertura = excluded.hora_abertura, hora_fechamento = excluded.hora_fechamento;
    end loop;
    -- Obrigatório: ao menos um dia aberto no conjunto final (não só neste envio).
    if not exists (select 1 from public.horarios_funcionamento where barraca_id = p_barraca_id and aberto) then
      raise exception 'horario_vazio';
    end if;

  elsif p_etapa = 7 then
    if coalesce(jsonb_typeof(d->'metodos'), '') <> 'array' then
      raise exception 'metodos_invalidos';
    end if;
    select coalesce(array_agg(distinct x), '{}') into v_lista from jsonb_array_elements_text(d->'metodos') x;
    if cardinality(v_lista) < 1 or not (v_lista <@ array['dinheiro', 'debito', 'credito', 'pix', 'vale_alimentacao', 'vale_refeicao']::text[]) then
      raise exception 'metodos_invalidos';
    end if;
    update public.barracas set metodos_pagamento_ativos = to_jsonb(v_lista) where id = p_barraca_id;

  elsif p_etapa = 8 then
    if coalesce(jsonb_typeof(d->'modos'), '') <> 'array' then
      raise exception 'modos_invalidos';
    end if;
    select coalesce(array_agg(distinct x), '{}') into v_lista from jsonb_array_elements_text(d->'modos') x;
    if cardinality(v_lista) < 1 or not (v_lista <@ array['mesa', 'balcao', 'retirada', 'entrega']::text[]) then
      raise exception 'modos_invalidos';
    end if;
    update public.barracas set modos_atendimento = v_lista where id = p_barraca_id;
    -- Comanda aberta: só com a chave presente (sem resposta nada muda). Sem Mesa nunca liga; taxa só com comanda.
    if d ? 'comanda_aberta_habilitada' then
      v_comanda := coalesce((d->>'comanda_aberta_habilitada')::boolean, false) and 'mesa' = any(v_lista);
      update public.barracas set
        comanda_aberta_habilitada = v_comanda,
        taxa_servico_habilitada = case when d ? 'taxa_servico_habilitada'
          then coalesce((d->>'taxa_servico_habilitada')::boolean, false) and v_comanda
          else taxa_servico_habilitada end
      where id = p_barraca_id;
    end if;

  elsif p_etapa = 9 then
    update public.barracas set
      taxa_entrega_habilitada = case when d ? 'habilitada' then coalesce((d->>'habilitada')::boolean, false) else taxa_entrega_habilitada end,
      taxa_entrega_centavos = case when d ? 'centavos' then least(greatest(coalesce((d->>'centavos')::integer, 0), 0), 99999999) else taxa_entrega_centavos end
    where id = p_barraca_id;

  elsif p_etapa = 10 then
    -- Conclui só se os 4 obrigatórios estão de fato preenchidos (conferido no banco, não no cliente).
    if not exists (select 1 from public.horarios_funcionamento where barraca_id = p_barraca_id and aberto)
       or not exists (select 1 from public.barracas where id = p_barraca_id and jsonb_array_length(coalesce(metodos_pagamento_ativos, '[]'::jsonb)) >= 1 and cardinality(modos_atendimento) >= 1) then
      raise exception 'obrigatorios_pendentes';
    end if;
    update public.barracas set onboarding_concluido_em = coalesce(onboarding_concluido_em, now()) where id = p_barraca_id;
  end if;

  update public.barracas set onboarding_etapa = greatest(onboarding_etapa, p_etapa::smallint) where id = p_barraca_id;
  select onboarding_concluido_em into v_concluido from public.barracas where id = p_barraca_id;
  return jsonb_build_object('etapa', p_etapa, 'concluido', v_concluido is not null);
end;
$$;
