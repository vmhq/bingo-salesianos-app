-- Límite genérico de peticiones por clave (p. ej. "checkout:<ip>"), contra bots y abuso.
-- El chequeo y el registro son atómicos (candado por clave), así que las ráfagas en paralelo no lo saltan.
create table public.limite_peticiones (
  id         bigserial primary key,
  clave      text not null,
  created_at timestamptz not null default now()
);
create index limite_peticiones_clave_idx on public.limite_peticiones(clave, created_at);
create index limite_peticiones_fecha_idx on public.limite_peticiones(created_at);
alter table public.limite_peticiones enable row level security;
revoke all on public.limite_peticiones from anon, authenticated;
revoke all on sequence public.limite_peticiones_id_seq from anon, authenticated;

-- true = se permite (y se registra); false = superó p_max en los últimos p_ventana_min minutos.
create or replace function public.permitir_peticion(p_clave text, p_max int, p_ventana_min int)
returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('limite:' || p_clave));
  if (select count(*) from limite_peticiones
       where clave = p_clave and created_at > now() - make_interval(mins => p_ventana_min)) >= p_max then
    return false;
  end if;
  insert into limite_peticiones (clave) values (p_clave);
  -- limpieza ocasional (~1 de cada 50 llamadas)
  if random() < 0.02 then
    delete from limite_peticiones where created_at < now() - interval '2 days';
  end if;
  return true;
end $$;
revoke all on function public.permitir_peticion(text,int,int) from public, anon, authenticated;
