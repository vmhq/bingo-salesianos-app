-- Login: límite de intentos fallidos y "versión" de sesión para poder cerrar todas las sesiones.

-- 1) Intentos de login. Cada intento se registra ANTES de revisar la contraseña (como fallido);
--    si resulta correcto, se borran los fallos de esa IP. El chequeo y el registro van juntos
--    bajo un candado, así que enviar muchos intentos en paralelo no salta el límite.
create table public.intentos_login (
  id         bigserial primary key,
  ip         text not null,
  created_at timestamptz not null default now()
);
create index intentos_login_ip_idx on public.intentos_login(ip, created_at);
create index intentos_login_fecha_idx on public.intentos_login(created_at);
alter table public.intentos_login enable row level security;
revoke all on public.intentos_login from anon, authenticated;
revoke all on sequence public.intentos_login_id_seq from anon, authenticated;

-- Devuelve 'ok' (y registra el intento) o 'bloqueado_ip' / 'bloqueado_global' (sin registrar,
-- para que el bloqueo venza solo al pasar la ventana).
create or replace function public.intento_login(
  p_ip text, p_max_ip int default 10, p_max_global int default 100, p_ventana_min int default 15
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_desde timestamptz := now() - make_interval(mins => p_ventana_min);
begin
  perform pg_advisory_xact_lock(7001701);
  -- limpieza de registros viejos
  delete from intentos_login where created_at < now() - interval '2 days';

  if (select count(*) from intentos_login where ip = p_ip and created_at > v_desde) >= p_max_ip then
    return 'bloqueado_ip';
  end if;
  if (select count(*) from intentos_login where created_at > v_desde) >= p_max_global then
    return 'bloqueado_global';
  end if;
  insert into intentos_login (ip) values (p_ip);
  return 'ok';
end $$;
revoke all on function public.intento_login(text,int,int,int) from public, anon, authenticated;

create or replace function public.login_exitoso(p_ip text) returns void
language sql security definer set search_path = public as $$
  delete from intentos_login where ip = p_ip;
$$;
revoke all on function public.login_exitoso(text) from public, anon, authenticated;

-- 2) Versión de sesión: las cookies llevan esta versión; al subirla, todas las sesiones
--    anteriores dejan de servir.
insert into public.configuracion (clave, valor, updated_by)
values ('sesion_version', '1'::jsonb, 'inicial')
on conflict (clave) do nothing;

create or replace function public.cerrar_todas_las_sesiones(p_quien text) returns int
language plpgsql security definer set search_path = public as $$
declare
  v int;
begin
  update configuracion
     set valor = to_jsonb(coalesce(valor::text::int, 0) + 1), updated_at = now(), updated_by = p_quien
   where clave = 'sesion_version'
  returning valor::text::int into v;
  if v is null then
    insert into configuracion (clave, valor, updated_by) values ('sesion_version', '2'::jsonb, p_quien);
    v := 2;
  end if;
  return v;
end $$;
revoke all on function public.cerrar_todas_las_sesiones(text) from public, anon, authenticated;
