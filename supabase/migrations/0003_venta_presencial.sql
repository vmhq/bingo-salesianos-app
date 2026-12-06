-- Ventas presenciales (efectivo y POS físico) registradas desde /admin
alter table public.compras
  add column medio_pago text not null default 'mercadopago'
    check (medio_pago in ('mercadopago','efectivo','pos')),
  add column referencia text,
  add column registrado_por text,
  alter column comprador_email drop not null;

create index compras_medio_idx on public.compras(medio_pago, pagado_at);

-- Registra una venta presencial ya pagada (efectivo o POS) y, si se pide, entrega los cartones.
-- p_compra_id lo genera el formulario: si se envía dos veces (doble clic), no se duplica.
create or replace function public.registrar_venta_presencial(
  p_compra_id uuid, p_rut text, p_alumno_nombre text, p_curso text, p_cantidad int, p_precio int,
  p_comprador_nombre text, p_email text, p_telefono text, p_medio text, p_referencia text,
  p_staff text, p_entregar boolean
) returns table (resultado text, compra_id uuid, alumno_id uuid, pagadas int, entregadas int)
language plpgsql security definer set search_path = public as $$
declare
  v_alumno uuid;
  v_existe uuid;
begin
  if p_medio not in ('efectivo','pos') then
    raise exception 'MEDIO_INVALIDO' using errcode = 'P0001';
  end if;

  select id, compras.alumno_id into v_existe, v_alumno from compras where id = p_compra_id;
  if v_existe is not null then
    return query
      select 'duplicado'::text, v_existe, v_alumno,
             coalesce((select sum(c.cantidad) from compras c where c.alumno_id = v_alumno and c.estado = 'pagado'), 0)::int,
             coalesce((select sum(e.cantidad) from entregas e where e.alumno_id = v_alumno), 0)::int;
    return;
  end if;

  insert into alumnos (rut, nombre, curso)
  values (p_rut, p_alumno_nombre, p_curso)
  on conflict (rut) do update set rut = excluded.rut
  returning id into v_alumno;

  perform 1 from alumnos where id = v_alumno for update;

  insert into compras (id, alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, pagado_at,
                       medio_pago, referencia, registrado_por)
  values (p_compra_id, v_alumno, p_cantidad, p_precio, p_cantidad * p_precio, p_comprador_nombre,
          nullif(lower(p_email), ''), nullif(p_telefono, ''), 'pagado', now(),
          p_medio, nullif(p_referencia, ''), p_staff);

  if p_entregar then
    insert into entregas (alumno_id, cantidad, staff) values (v_alumno, p_cantidad, p_staff);
  end if;

  return query
    select 'nuevo'::text, p_compra_id, v_alumno,
           coalesce((select sum(c.cantidad) from compras c where c.alumno_id = v_alumno and c.estado = 'pagado'), 0)::int,
           coalesce((select sum(e.cantidad) from entregas e where e.alumno_id = v_alumno), 0)::int;
end $$;
revoke all on function public.registrar_venta_presencial(uuid,text,text,text,int,int,text,text,text,text,text,text,boolean) from public, anon, authenticated;

-- Estadísticas con desglose por medio de pago y caja del día (hora de Chile)
create or replace function public.estadisticas(p_reserva_min int)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'vendidas',     coalesce((select sum(cantidad) from compras where estado = 'pagado'), 0),
    'reservadas',   coalesce((select sum(cantidad) from compras where estado = 'pendiente'
                                and created_at > now() - make_interval(mins => p_reserva_min)), 0),
    'recaudado',    coalesce((select sum(monto) from compras where estado = 'pagado'), 0),
    'compras',      (select count(*) from compras where estado = 'pagado'),
    'alumnos',      (select count(distinct alumno_id) from compras where estado = 'pagado'),
    'entregadas',   coalesce((select sum(cantidad) from entregas), 0),
    'correos_fallidos', (select count(*) from compras where estado = 'pagado'
                           and comprador_email is not null and email_enviado_at is null),
    'pendientes',   (select count(*) from compras where estado = 'pendiente'),
    'reembolsadas', (select count(*) from compras where estado = 'reembolsado'),
    'por_medio',    coalesce((select json_object_agg(medio_pago, json_build_object('entradas', e, 'monto', m))
                                from (select medio_pago, sum(cantidad) e, sum(monto) m from compras
                                       where estado = 'pagado' group by medio_pago) t), '{}'::json),
    'hoy_por_medio', coalesce((select json_object_agg(medio_pago, json_build_object('entradas', e, 'monto', m, 'ventas', n))
                                from (select medio_pago, sum(cantidad) e, sum(monto) m, count(*) n from compras
                                       where estado = 'pagado'
                                         and (pagado_at at time zone 'America/Santiago')::date
                                             = (now() at time zone 'America/Santiago')::date
                                       group by medio_pago) t), '{}'::json)
  );
$$;
revoke all on function public.estadisticas(int) from public, anon, authenticated;
