-- Plano Essencial passa a ser equivalente ao Pro (decisão do dono do produto, 2026-12-06): barracas ilimitadas,
-- inclusive no trial (que nasce Essencial). Fiscal continua módulo pago separado (modulos_barraca), sem mudança aqui.
--   * criar_barraca: igual à versão de 20261110100000, mas SEM o limite de 1 barraca para 'essencial'.
--     O limite do 'ponto' (1 ponto de venda) continua como está.
--   * ia_limites_plano: 'essencial' com o mesmo limite do 'pro' (idempotente; sem linha do pro, nada é inserido).
-- Rollback: recriar criar_barraca a partir de 20261110100000 e, se quiser, apagar a linha 'essencial' de ia_limites_plano.

create or replace function public.criar_barraca(p_nome text, p_slug text)
returns public.barracas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text := trim(p_nome);
  v_slug text := trim(p_slug);
  v_barraca public.barracas;
  v_plano text;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;

  select plan into v_plano from public.assinaturas where usuario_id = auth.uid();

  if public.cobranca_ativa() and v_plano = 'ponto' and exists (
    select 1 from public.usuarios_barracas where usuario_id = auth.uid() and papel = 'dono'
  ) then
    raise exception 'Sua assinatura cobre um ponto de venda. Para adicionar outro ponto, fale com o suporte.';
  end if;

  if v_nome = '' then
    raise exception 'Nome da barraca não pode ser vazio';
  end if;

  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception 'Endereço inválido — use só letras minúsculas, números e hífen';
  end if;

  if public.slug_reservado(v_slug) then
    raise exception 'Esse endereço já está em uso';
  end if;

  if exists (select 1 from public.barracas where slug = v_slug) then
    raise exception 'Esse endereço já está em uso';
  end if;

  insert into public.barracas (
    nome, slug, modo, verde_ate, amarelo_ate, metodos_pagamento_ativos
  )
  values (
    v_nome, v_slug, 'claro', 15, 30,
    '["dinheiro", "debito", "credito", "pix"]'::jsonb
  )
  returning * into v_barraca;

  insert into public.usuarios_barracas (usuario_id, barraca_id, papel)
  values (auth.uid(), v_barraca.id, 'dono');

  return v_barraca;
end;
$$;
grant execute on function public.criar_barraca(text, text) to authenticated;

insert into public.ia_limites_plano (plano, conversas_mes)
select 'essencial', l.conversas_mes from public.ia_limites_plano l where l.plano = 'pro'
on conflict (plano) do nothing;
