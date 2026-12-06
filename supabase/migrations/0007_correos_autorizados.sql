-- Protección del QR compartido por RUT.
-- El correo de la PRIMERA compra pagada de un RUT queda como "autorizado". Las compras siguientes
-- de ese RUT solo reciben el QR si usan un correo autorizado; si no, el pago se registra igual
-- (el dinero ya se cobró) pero el QR queda RETENIDO hasta que el admin lo revise en /admin.

create table public.correos_autorizados (
  alumno_id   uuid not null references public.alumnos(id) on delete cascade,
  email       text not null check (email = lower(email)),
  origen      text not null check (origen in ('primera_compra', 'admin', 'migracion')),
  agregado_por text,
  created_at  timestamptz not null default now(),
  primary key (alumno_id, email)
);
alter table public.correos_autorizados enable row level security;
revoke all on public.correos_autorizados from anon, authenticated;

alter table public.compras add column qr_retenido boolean not null default false;
create index compras_retenidas_idx on public.compras(qr_retenido) where qr_retenido;

-- Datos existentes: se autorizan todos los correos que ya tienen compras pagadas
-- (no se puede saber cuál era el "legítimo"; el admin puede quitar los que sobren).
insert into public.correos_autorizados (alumno_id, email, origen, agregado_por)
select distinct alumno_id, lower(comprador_email), 'migracion', 'migracion'
  from public.compras
 where estado = 'pagado' and alumno_id is not null and comprador_email is not null
on conflict do nothing;

-- Aplica la regla a una compra recién pagada. Bloquea la fila del alumno para que dos pagos
-- simultáneos con correos distintos no queden ambos como "primer" correo.
create or replace function public.aplicar_regla_correo(p_compra_id uuid)
returns boolean  -- true = QR retenido
language plpgsql security definer set search_path = public as $$
declare
  c compras%rowtype;
begin
  select * into c from compras where id = p_compra_id;
  if not found or c.alumno_id is null or c.comprador_email is null then
    return false;
  end if;
  perform 1 from alumnos where id = c.alumno_id for update;

  if not exists (select 1 from correos_autorizados where alumno_id = c.alumno_id) then
    insert into correos_autorizados (alumno_id, email, origen, agregado_por)
    values (c.alumno_id, lower(c.comprador_email), 'primera_compra', coalesce(c.registrado_por, 'web'));
    return false;
  end if;

  if exists (select 1 from correos_autorizados where alumno_id = c.alumno_id and email = lower(c.comprador_email)) then
    return false;
  end if;

  update compras set qr_retenido = true, updated_at = now() where id = c.id;
  return true;
end $$;
revoke all on function public.aplicar_regla_correo(uuid) from public, anon, authenticated;

-- Igual que en 0006, más la regla del correo en los dos caminos que dejan una compra pagada.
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
    perform aplicar_regla_correo(c.id);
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
  perform aplicar_regla_correo(v_nueva);
  return query select 'extra'::text, v_nueva;
end $$;
revoke all on function public.registrar_pago_aprobado(uuid,text,text) from public, anon, authenticated;

-- Igual que en 0006, más la regla del correo.
create or replace function public.registrar_venta_presencial(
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

  perform aplicar_regla_correo(p_compra_id);
  return query select 'nuevo'::text, p_compra_id, v_alumno;
end $$;
revoke all on function public.registrar_venta_presencial(uuid,text,text,text,int,int,text,text,text,text,text,text,boolean) from public, anon, authenticated;

-- Estadísticas: los QR retenidos no cuentan como "correo fallido" y se informan aparte.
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
                           and comprador_email is not null and email_enviado_at is null and not qr_retenido),
    'retenidas',    (select count(*) from compras where estado = 'pagado' and qr_retenido),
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
