-- Precio editable desde /admin y venta sin tope de entradas
create table public.configuracion (
  clave       text primary key,
  valor       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);
alter table public.configuracion enable row level security;
revoke all on public.configuracion from anon, authenticated;

insert into public.configuracion (clave, valor, updated_by) values ('precio_entrada', '1000'::jsonb, 'inicial');

-- p_max <= 0 significa "sin tope"
create or replace function public.crear_compra(
  p_rut text, p_alumno_nombre text, p_curso text, p_cantidad int, p_precio int,
  p_comprador_nombre text, p_email text, p_telefono text,
  p_max int, p_reserva_min int
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_ocupadas int;
  v_alumno uuid;
  v_compra uuid;
begin
  if p_max > 0 then
    perform pg_advisory_xact_lock(7001700);
    select coalesce(sum(cantidad), 0) into v_ocupadas
      from compras
     where estado = 'pagado'
        or (estado = 'pendiente' and created_at > now() - make_interval(mins => p_reserva_min));
    if v_ocupadas + p_cantidad > p_max then
      raise exception 'AGOTADO' using errcode = 'P0001';
    end if;
  end if;

  insert into alumnos (rut, nombre, curso)
  values (p_rut, p_alumno_nombre, p_curso)
  on conflict (rut) do update set rut = excluded.rut
  returning id into v_alumno;

  insert into compras (alumno_id, cantidad, precio_unitario, monto,
                       comprador_nombre, comprador_email, comprador_telefono)
  values (v_alumno, p_cantidad, p_precio, p_cantidad * p_precio,
          p_comprador_nombre, lower(p_email), nullif(p_telefono, ''))
  returning id into v_compra;

  return v_compra;
end $$;
revoke all on function public.crear_compra(text,text,text,int,int,text,text,text,int,int) from public, anon, authenticated;
