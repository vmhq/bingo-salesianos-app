-- Ingresos de personas (2 por entrada), independientes de la entrega de cartones.
-- Permite reutilizar el QR para acompañantes que llegan después.
create table public.ingresos (
  id          bigserial primary key,
  alumno_id   uuid not null references public.alumnos(id),
  cantidad    int not null check (cantidad > 0),
  staff       text,
  created_at  timestamptz not null default now()
);
create index ingresos_alumno_idx on public.ingresos(alumno_id);
alter table public.ingresos enable row level security;
revoke all on public.ingresos from anon, authenticated;

create or replace view public.resumen_alumnos with (security_invoker = true) as
select a.id, a.rut, a.nombre, a.curso, a.qr_token, a.created_at,
       coalesce((select sum(c.cantidad) from public.compras c
                  where c.alumno_id = a.id and c.estado = 'pagado'), 0)::int as pagadas,
       coalesce((select sum(e.cantidad) from public.entregas e
                  where e.alumno_id = a.id), 0)::int as entregadas,
       (select string_agg(distinct c.comprador_email, ', ') from public.compras c
         where c.alumno_id = a.id and c.estado = 'pagado') as emails,
       coalesce((select sum(i.cantidad) from public.ingresos i
                  where i.alumno_id = a.id), 0)::int as ingresados
from public.alumnos a;
revoke all on public.resumen_alumnos from anon, authenticated;

-- Registro en la puerta: entrega de cartones y/o ingreso de personas, en una sola transacción.
-- Límites: cartones <= entradas pagadas; personas <= entradas pagadas × 2.
create or replace function public.registrar_puerta(
  p_alumno_id uuid, p_cartones int, p_personas int, p_staff text
) returns table (pagadas int, entregadas int, ingresados int)
language plpgsql security definer set search_path = public as $$
declare
  v_pagadas int;
  v_entregadas int;
  v_ingresados int;
begin
  perform 1 from alumnos where id = p_alumno_id for update;
  if not found then
    raise exception 'NO_EXISTE' using errcode = 'P0001';
  end if;
  if coalesce(p_cartones, 0) < 0 or coalesce(p_personas, 0) < 0 or coalesce(p_cartones, 0) + coalesce(p_personas, 0) = 0 then
    raise exception 'NADA_QUE_REGISTRAR' using errcode = 'P0001';
  end if;

  select coalesce(sum(cantidad), 0) into v_pagadas from compras where alumno_id = p_alumno_id and estado = 'pagado';
  select coalesce(sum(cantidad), 0) into v_entregadas from entregas where alumno_id = p_alumno_id;
  select coalesce(sum(cantidad), 0) into v_ingresados from ingresos where alumno_id = p_alumno_id;

  if v_entregadas + coalesce(p_cartones, 0) > v_pagadas then
    raise exception 'EXCEDE_CARTONES' using errcode = 'P0001';
  end if;
  if v_ingresados + coalesce(p_personas, 0) > v_pagadas * 2 then
    raise exception 'EXCEDE_PERSONAS' using errcode = 'P0001';
  end if;

  if p_cartones > 0 then
    insert into entregas (alumno_id, cantidad, staff) values (p_alumno_id, p_cartones, p_staff);
  end if;
  if p_personas > 0 then
    insert into ingresos (alumno_id, cantidad, staff) values (p_alumno_id, p_personas, p_staff);
  end if;

  return query select v_pagadas, v_entregadas + coalesce(p_cartones, 0), v_ingresados + coalesce(p_personas, 0);
end $$;
revoke all on function public.registrar_puerta(uuid,int,int,text) from public, anon, authenticated;

-- Estadísticas: se agrega "ingresados"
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
    'ingresados',   coalesce((select sum(cantidad) from ingresos), 0),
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
