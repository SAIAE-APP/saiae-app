-- Gestão por IA (MCP): modo direto por chave. ADITIVA. Depende de 20261127100000, …110000, …128100000 e …129100000.
--
-- Hoje a IA PROPÕE, o dono aprova no app e a IA aplica numa 2ª chamada. Com `mcp_tokens.modo_direto = true` a chave
-- aplica na hora: a edge function cria a proposta, chama `mcp_proposta_aprovar_direto` e aplica, tudo na mesma
-- requisição. A confirmação passa a ser da IA, no chat (a descrição das ferramentas manda ela mostrar a mudança e
-- esperar o "sim"); o servidor NÃO impõe essa pergunta. Desligado (padrão), nada muda.
-- Continuam valendo: token ativo + criador ainda dono, validação de cada tipo, limite de 60/min e 2000/dia, um item por
-- chamada, auditoria (a aprovação direta fica registrada com texto próprio) e a revogação da chave.
--
-- Rollback:
--   drop function if exists public.mcp_proposta_aprovar_direto(uuid, uuid);
--   drop function if exists public.mcp_token_modo(uuid, boolean);
--   (recriar mcp_token_listar e mcp_token_validar de 20261127100000 e) alter table public.mcp_tokens drop column modo_direto;

alter table public.mcp_tokens add column if not exists modo_direto boolean not null default false;

-- Dono liga ou desliga o modo direto de UMA chave. Só o dono, logado.
create or replace function public.mcp_token_modo(p_token_id uuid, p_direto boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_barraca uuid;
begin
  if auth.uid() is null then
    return jsonb_build_object('estado', 'nao_autenticado');
  end if;
  if p_direto is null then
    return jsonb_build_object('estado', 'dados_invalidos');
  end if;
  select barraca_id into v_barraca from public.mcp_tokens where id = p_token_id and revogado_em is null;
  if v_barraca is null or not exists (
    select 1 from public.usuarios_barracas
    where barraca_id = v_barraca and usuario_id = auth.uid() and papel = 'dono'
  ) then
    return jsonb_build_object('estado', 'sem_acesso');
  end if;
  update public.mcp_tokens set modo_direto = p_direto where id = p_token_id;
  insert into public.mcp_auditoria (barraca_id, token_id, ferramenta, argumentos, resultado)
  values (v_barraca, p_token_id, 'modo_direto', jsonb_build_object('direto', p_direto),
          case when p_direto then 'dono ligou o modo direto' else 'dono desligou o modo direto' end);
  return jsonb_build_object('estado', 'ok', 'modo_direto', p_direto);
end;
$$;

create or replace function public.mcp_token_listar(p_barraca_id uuid)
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
      'id', t.id, 'nome', t.nome, 'prefixo', t.prefixo,
      'criado_em', t.criado_em, 'ultimo_uso_em', t.ultimo_uso_em, 'revogado_em', t.revogado_em,
      'modo_direto', t.modo_direto
    ) order by t.criado_em desc)
    from public.mcp_tokens t where t.barraca_id = p_barraca_id
  ), '[]'::jsonb);
end;
$$;

-- Só a edge function (service role). Igual à anterior, mais o modo da chave.
create or replace function public.mcp_token_validar(p_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token public.mcp_tokens%rowtype;
begin
  select t.* into v_token
  from public.mcp_tokens t
  where t.token_hash = p_hash and t.revogado_em is null
    and exists (
      select 1 from public.usuarios_barracas ub
      where ub.barraca_id = t.barraca_id and ub.usuario_id = t.criado_por and ub.papel = 'dono'
    );
  if not found then
    return null;
  end if;
  if v_token.ultimo_uso_em is null or v_token.ultimo_uso_em < now() - interval '1 minute' then
    update public.mcp_tokens set ultimo_uso_em = now() where id = v_token.id;
  end if;
  return jsonb_build_object('barraca_id', v_token.barraca_id, 'token_id', v_token.id, 'direto', v_token.modo_direto);
end;
$$;

-- Só a edge function (service role). Aprova a proposta PENDENTE da própria chave, em nome do dono que a criou, se e só
-- se a chave está em modo direto. A aplicação continua sendo `mcp_proposta_aplicar` (valida tudo de novo).
create or replace function public.mcp_proposta_aprovar_direto(p_token_id uuid, p_proposta_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_p public.mcp_propostas%rowtype;
  v_t public.mcp_tokens%rowtype;
begin
  select * into v_p from public.mcp_propostas where id = p_proposta_id and token_id = p_token_id for update;
  if not found then
    return jsonb_build_object('estado', 'nao_encontrada');
  end if;
  -- FOR SHARE: revogar a chave ou tirar o dono espera esta transação (e vice-versa), como em mcp_proposta_aplicar.
  select t.* into v_t
  from public.mcp_tokens t
  join public.usuarios_barracas ub
    on ub.barraca_id = t.barraca_id and ub.usuario_id = t.criado_por and ub.papel = 'dono'
  where t.id = p_token_id and t.revogado_em is null and t.barraca_id = v_p.barraca_id
  for share of t, ub;
  if not found then
    return jsonb_build_object('estado', 'token_invalido');
  end if;
  if not v_t.modo_direto then
    return jsonb_build_object('estado', 'modo_desligado');
  end if;
  if v_p.estado = 'aprovada' then
    return jsonb_build_object('estado', 'ok');
  end if;
  if v_p.estado <> 'pendente' then
    return jsonb_build_object('estado', v_p.estado);
  end if;
  if v_p.expira_em < clock_timestamp() then
    update public.mcp_propostas set estado = 'expirada' where id = v_p.id;
    return jsonb_build_object('estado', 'expirada');
  end if;
  update public.mcp_propostas
    set estado = 'aprovada', decidido_em = now(), decidido_por = v_t.criado_por
    where id = v_p.id;
  insert into public.mcp_auditoria (barraca_id, token_id, ferramenta, argumentos, resultado)
  values (v_p.barraca_id, v_p.token_id, public._mcp_ferramenta_do_tipo(v_p.tipo), jsonb_build_object('proposta_id', v_p.id),
          'aprovada direto (chave em modo direto)');
  return jsonb_build_object('estado', 'ok');
end;
$$;

revoke all on function public.mcp_token_modo(uuid, boolean) from public, anon;
revoke all on function public.mcp_token_listar(uuid) from public, anon;
revoke all on function public.mcp_token_validar(text) from public, anon, authenticated;
revoke all on function public.mcp_proposta_aprovar_direto(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mcp_token_modo(uuid, boolean) to authenticated;
grant execute on function public.mcp_token_listar(uuid) to authenticated;
grant execute on function public.mcp_token_validar(text) to service_role;
grant execute on function public.mcp_proposta_aprovar_direto(uuid, uuid) to service_role;
