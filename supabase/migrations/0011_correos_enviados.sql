-- Idempotencia propia de los correos. Antes la daba solo Resend (cabecera Idempotency-Key);
-- Cloudflare Email Service no la tiene, así que cada envío se "reserva" aquí antes de mandarlo.
-- La clave es la misma de siempre: entrada-<compra>, reenvio-<alumno>-<correo>-<hora>, qr-nuevo-...
create table public.correos_enviados (
  clave        text primary key,
  estado       text not null default 'enviando' check (estado in ('enviando', 'enviado')),
  proveedor    text,                               -- 'cloudflare' | 'resend'
  reservado_at timestamptz not null default now(),
  enviado_at   timestamptz
);
alter table public.correos_enviados enable row level security;
revoke all on public.correos_enviados from anon, authenticated;

-- Devuelve:
--   'reservado' -> este proceso debe enviar el correo (y luego llamar a terminar_correo)
--   'enviado'   -> ya se envió antes: no repetir
--   'en_curso'  -> otro proceso lo está enviando ahora mismo
-- Una reserva que quedó colgada (el proceso murió) se puede retomar tras p_minutos.
create or replace function public.reservar_correo(p_clave text, p_minutos int default 2)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_estado text;
begin
  insert into correos_enviados (clave) values (p_clave)
  on conflict (clave) do update set reservado_at = now()
    where correos_enviados.estado = 'enviando'
      and correos_enviados.reservado_at < now() - make_interval(mins => p_minutos)
  returning estado into v_estado;
  if found then
    return 'reservado';
  end if;
  select estado into v_estado from correos_enviados where clave = p_clave;
  return case when v_estado = 'enviado' then 'enviado' else 'en_curso' end;
end $$;
revoke all on function public.reservar_correo(text, int) from public, anon, authenticated;

-- p_ok = true: queda como enviado. p_ok = false: se libera la reserva para poder reintentar.
create or replace function public.terminar_correo(p_clave text, p_ok boolean, p_proveedor text default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_ok then
    update correos_enviados set estado = 'enviado', enviado_at = now(), proveedor = p_proveedor
     where clave = p_clave;
  else
    delete from correos_enviados where clave = p_clave and estado = 'enviando';
  end if;
end $$;
revoke all on function public.terminar_correo(text, boolean, text) from public, anon, authenticated;
