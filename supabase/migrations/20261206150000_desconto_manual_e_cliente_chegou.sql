-- Desconto manual do operador e "cliente chegou" (retirada). Aditiva: colunas novas com padrão que não muda pedido antigo.
--   pedidos.desconto_manual_centavos  desconto dado no balcão, À PARTE dos itens (como o cupom); nunca sobre a taxa de entrega
--   pedidos.desconto_manual_motivo    texto livre opcional
--   pedidos.cliente_chegou_em         o operador marcou "está aqui" (retirada)
-- O app grava o desconto logo depois do criar_pedido (criar_pedido não mudou); o trigger abaixo impede passar do valor dos
-- itens e zera o desconto manual se o pedido já tem cupom ou cashback (um benefício por pedido). Reverter:
--   drop trigger if exists pedidos_desconto_manual_limitar on public.pedidos;
--   drop function if exists public.pedidos_desconto_manual_limitar();
--   alter table public.pedidos drop column if exists desconto_manual_centavos, drop column if exists desconto_manual_motivo,
--     drop column if exists cliente_chegou_em;
alter table public.pedidos
  add column if not exists desconto_manual_centavos integer not null default 0 check (desconto_manual_centavos >= 0),
  add column if not exists desconto_manual_motivo text check (desconto_manual_motivo is null or char_length(desconto_manual_motivo) <= 120),
  add column if not exists cliente_chegou_em timestamptz;

create or replace function public.pedidos_desconto_manual_limitar()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_itens bigint;
begin
  if new.desconto_manual_centavos is not distinct from old.desconto_manual_centavos then
    return new;
  end if;
  if new.desconto_manual_centavos > 0 and (coalesce(new.desconto_cupom_centavos, 0) > 0 or coalesce(new.cashback_usado_centavos, 0) > 0) then
    new.desconto_manual_centavos := 0;
    return new;
  end if;
  select coalesce(sum(i.preco_centavos_unitario::bigint * i.quantidade), 0) into v_itens
    from public.itens_do_pedido i where i.pedido_id = new.id and not i.removido;
  new.desconto_manual_centavos := least(new.desconto_manual_centavos, v_itens)::integer;
  return new;
end;
$$;

drop trigger if exists pedidos_desconto_manual_limitar on public.pedidos;
create trigger pedidos_desconto_manual_limitar
  before update of desconto_manual_centavos on public.pedidos
  for each row execute function public.pedidos_desconto_manual_limitar();
