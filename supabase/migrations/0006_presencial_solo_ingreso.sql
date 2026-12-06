-- Online = entrada con cartón (1 cartón, 2 personas). Presencial (efectivo/POS) = solo ingreso (1 persona), sin cartón.
-- En presencial el RUT es opcional y el ingreso se marca al pagar.
alter table public.compras
  add column tipo_entrada text not null default 'carton' check (tipo_entrada in ('carton','ingreso')),
  alter column alumno_id drop not null;
update public.compras set tipo_entrada = 'ingreso' where medio_pago in ('efectivo','pos');

alter table public.ingresos
  add column compra_id uuid references public.compras(id),
  alter column alumno_id drop not null;
create index ingresos_compra_idx on public.ingresos(compra_id);

insert into public.configuracion (clave, valor, updated_by)
values ('precio_presencial', '15000'::jsonb, 'inicial')
on conflict (clave) do nothing;

create or replace view public.resumen_alumnos with (security_invoker = true) as
select a.id, a.rut, a.nombre, a.curso, a.qr_token, a.created_at,
       coalesce((select sum(c.cantidad) from public.compras c
                  where c.alumno_id = a.id and c.estado = 'pagado' and c.tipo_entrada = 'carton'), 0)::int as pagadas,
       coalesce((select sum(e.cantidad) from public.entregas e
                  where e.alumno_id = a.id), 0)::int as entregadas,
       (select string_agg(distinct c.comprador_email, ', ') from public.compras c
         where c.alumno_id = a.id and c.estado = 'pagado') as emails,
       coalesce((select sum(i.cantidad) from public.ingresos i
                  where i.alumno_id = a.id), 0)::int as ingresados,
       coalesce((select sum(c.cantidad) from public.compras c
                  where c.alumno_id = a.id and c.estado = 'pagado' and c.tipo_entrada = 'ingreso'), 0)::int as presenciales
from public.alumnos a;
revoke all on public.resumen_alumnos from anon, authenticated;

-- Puerta: cartones <= cartones pagados; personas <= cartones × 2 + entradas presenciales
drop function if exists public.registrar_puerta(uuid,int,int,text);
create function public.registrar_puerta(
  p_alumno_id uuid, p_cartones int, p_personas int, p_staff text
) returns table (pagadas int, entregadas int, ingresados int, presenciales int)
language plpgsql security definer set search_path = public as $$
declare
  v_pagadas int; v_entregadas int; v_ingresados int; v_presenciales int;
begin
  perform 1 from alumnos where id = p_alumno_id for update;
  if not found then
    raise exception 'NO_EXISTE' using errcode = 'P0001';
  end if;
  if coalesce(p_cartones, 0) < 0 or coalesce(p_personas, 0) < 0 or coalesce(p_cartones, 0) + coalesce(p_personas, 0) = 0 then
    raise exception 'NADA_QUE_REGISTRAR' using errcode = 'P0001';
  end if;

  select coalesce(sum(cantidad), 0) into v_pagadas from compras
   where alumno_id = p_alumno_id and estado = 'pagado' and tipo_entrada = 'carton';
  select coalesce(sum(cantidad), 0) into v_presenciales from compras
   where alumno_id = p_alumno_id and estado = 'pagado' and tipo_entrada = 'ingreso';
  select coalesce(sum(cantidad), 0) into v_entregadas from entregas where alumno_id = p_alumno_id;
  select coalesce(sum(cantidad), 0) into v_ingresados from ingresos where alumno_id = p_alumno_id;

  if v_entregadas + coalesce(p_cartones, 0) > v_pagadas then
    raise exception 'EXCEDE_CARTONES' using errcode = 'P0001';
  end if;
  if v_ingresados + coalesce(p_personas, 0) > v_pagadas * 2 + v_presenciales then
    raise exception 'EXCEDE_PERSONAS' using errcode = 'P0001';
  end if;

  if p_cartones > 0 then
    insert into entregas (alumno_id, cantidad, staff) values (p_alumno_id, p_cartones, p_staff);
  end if;
  if p_personas > 0 then
    insert into ingresos (alumno_id, cantidad, staff) values (p_alumno_id, p_personas, p_staff);
  end if;

  return query select v_pagadas, v_entregadas + coalesce(p_cartones, 0), v_ingresados + coalesce(p_personas, 0), v_presenciales;
end $$;
revoke all on function public.registrar_puerta(uuid,int,int,text) from public, anon, authenticated;

drop function if exists public.registrar_venta_presencial(uuid,text,text,text,int,int,text,text,text,text,text,text,boolean);
create function public.registrar_venta_presencial(
  p_compra_id uuid, p_rut text, p_alumno_nombre text, p_curso text, p_cantidad int, p_precio int,
  p_comprador_nombre text, p_email text, p_telefono text, p_medio text, p_referencia text,
  p_staff text, p_ingresar boolean
) returns table (resultado text, compra_id uuid, alumno_id uuid)
language plpgsql security definer set search_path = public as $$
declare
  v_alumno uuid;
  c compras%rowtype;
begin
  if p_medio not in ('efectivo','pos') then
    raise exception 'MEDIO_INVALIDO' using errcode = 'P0001';
  end if;

  select * into c from compras where id = p_compra_id;
  if found then
    return query select 'duplicado'::text, c.id, c.alumno_id; return;
  end if;

  if nullif(p_rut, '') is not null then
    insert into alumnos (rut, nombre, curso)
    values (p_rut, coalesce(nullif(p_alumno_nombre, ''), 'Sin nombre'), coalesce(nullif(p_curso, ''), '—'))
    on conflict (rut) do update set rut = excluded.rut
    returning id into v_alumno;
    perform 1 from alumnos where id = v_alumno for update;
  end if;

  insert into compras (id, alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, pagado_at,
                       medio_pago, referencia, registrado_por, tipo_entrada)
  values (p_compra_id, v_alumno, p_cantidad, p_precio, p_cantidad * p_precio,
          coalesce(nullif(p_comprador_nombre, ''), 'Venta presencial'),
          nullif(lower(p_email), ''), nullif(p_telefono, ''), 'pagado', now(),
          p_medio, nullif(p_referencia, ''), p_staff, 'ingreso');

  if p_ingresar then
    insert into ingresos (alumno_id, compra_id, cantidad, staff) values (v_alumno, p_compra_id, p_cantidad, p_staff);
  end if;

  return query select 'nuevo'::text, p_compra_id, v_alumno;
end $$;
revoke all on function public.registrar_venta_presencial(uuid,text,text,text,int,int,text,text,text,text,text,text,boolean) from public, anon, authenticated;

drop function if exists public.crear_compra_pos(uuid,text,text,text,int,int,text,text,text,text,boolean);
create function public.crear_compra_pos(
  p_compra_id uuid, p_rut text, p_alumno_nombre text, p_curso text, p_cantidad int, p_precio int,
  p_comprador_nombre text, p_email text, p_telefono text, p_staff text, p_ingresar boolean
) returns table (resultado text, compra_id uuid, estado text, mp_order_id text)
language plpgsql security definer set search_path = public as $$
declare
  c compras%rowtype;
  v_alumno uuid;
begin
  select * into c from compras where id = p_compra_id;
  if found then
    return query select 'existente'::text, c.id, c.estado, c.mp_order_id; return;
  end if;

  if nullif(p_rut, '') is not null then
    insert into alumnos (rut, nombre, curso)
    values (p_rut, coalesce(nullif(p_alumno_nombre, ''), 'Sin nombre'), coalesce(nullif(p_curso, ''), '—'))
    on conflict (rut) do update set rut = excluded.rut
    returning id into v_alumno;
  end if;

  insert into compras (id, alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, medio_pago,
                       registrado_por, entregar_al_pagar, tipo_entrada)
  values (p_compra_id, v_alumno, p_cantidad, p_precio, p_cantidad * p_precio,
          coalesce(nullif(p_comprador_nombre, ''), 'Venta presencial'),
          nullif(lower(p_email), ''), nullif(p_telefono, ''), 'pendiente', 'pos',
          p_staff, p_ingresar, 'ingreso');

  return query select 'nuevo'::text, p_compra_id, 'pendiente'::text, null::text;
end $$;
revoke all on function public.crear_compra_pos(uuid,text,text,text,int,int,text,text,text,text,boolean) from public, anon, authenticated;

create or replace function public.registrar_pago_aprobado(
  p_compra_id uuid, p_payment_id text, p_mp_status text
) returns table (resultado text, compra_id uuid)
language plpgsql security definer set search_path = public as $$
declare
  c compras%rowtype;
  v_nueva uuid;
begin
  select * into c from compras where mp_payment_id = p_payment_id;
  if found then
    return query select 'duplicado'::text, c.id; return;
  end if;

  select * into c from compras where id = p_compra_id for update;
  if not found then
    return query select 'no_existe'::text, null::uuid; return;
  end if;

  if c.estado <> 'pagado' then
    update compras
       set estado = 'pagado', mp_payment_id = p_payment_id, mp_status = p_mp_status,
           pagado_at = now(), updated_at = now()
     where id = c.id;
    if c.entregar_al_pagar then
      if c.alumno_id is not null then
        perform 1 from alumnos where id = c.alumno_id for update;
      end if;
      if c.tipo_entrada = 'ingreso' then
        insert into ingresos (alumno_id, compra_id, cantidad, staff) values (c.alumno_id, c.id, c.cantidad, c.registrado_por);
      elsif c.alumno_id is not null then
        insert into entregas (alumno_id, cantidad, staff) values (c.alumno_id, c.cantidad, c.registrado_por);
      end if;
    end if;
    return query select 'nuevo'::text, c.id; return;
  end if;

  if c.medio_pago <> 'mercadopago' then
    return query select 'duplicado'::text, c.id; return;
  end if;

  insert into compras (alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, mp_preference_id,
                       mp_payment_id, mp_status, pagado_at, origen_id, tipo_entrada)
  values (c.alumno_id, c.cantidad, c.precio_unitario, c.monto, c.comprador_nombre,
          c.comprador_email, c.comprador_telefono, 'pagado', c.mp_preference_id,
          p_payment_id, p_mp_status, now(), c.id, c.tipo_entrada)
  returning id into v_nueva;
  return query select 'extra'::text, v_nueva;
end $$;
revoke all on function public.registrar_pago_aprobado(uuid,text,text) from public, anon, authenticated;

create or replace function public.estadisticas(p_reserva_min int)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'vendidas',     coalesce((select sum(cantidad) from compras where estado = 'pagado' and tipo_entrada = 'carton'), 0),
    'presenciales', coalesce((select sum(cantidad) from compras where estado = 'pagado' and tipo_entrada = 'ingreso'), 0),
    'reservadas',   coalesce((select sum(cantidad) from compras where estado = 'pendiente' and tipo_entrada = 'carton'
                                and created_at > now() - make_interval(mins => p_reserva_min)), 0),
    'recaudado',    coalesce((select sum(monto) from compras where estado = 'pagado'), 0),
    'compras',      (select count(*) from compras where estado = 'pagado'),
    'alumnos',      (select count(distinct alumno_id) from compras where estado = 'pagado' and alumno_id is not null),
    'entregadas',   coalesce((select sum(cantidad) from entregas), 0),
    'ingresados',   coalesce((select sum(cantidad) from ingresos), 0),
    'correos_fallidos', (select count(*) from compras where estado = 'pagado' and tipo_entrada = 'carton'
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
