-- Bingo Salesianos: esquema inicial
-- Todas las tablas tienen RLS activado y SIN políticas: solo el servidor
-- (con la clave secreta / service_role) puede leer y escribir.

create extension if not exists pgcrypto;

-- Un alumno = un RUT = un código QR (cubre todas sus entradas pagadas)
create table public.alumnos (
  id          uuid primary key default gen_random_uuid(),
  rut         text not null unique,              -- normalizado: 12345678-K
  nombre      text not null,
  curso       text not null,
  qr_token    text not null unique default encode(gen_random_bytes(16), 'hex'),
  created_at  timestamptz not null default now()
);

-- Cada intento de compra (1 preferencia de Mercado Pago)
create table public.compras (
  id                  uuid primary key default gen_random_uuid(),
  alumno_id           uuid not null references public.alumnos(id),
  cantidad            int  not null check (cantidad between 1 and 50),
  precio_unitario     int  not null check (precio_unitario > 0),
  monto               int  not null check (monto > 0),
  comprador_nombre    text not null,
  comprador_email     text not null,
  comprador_telefono  text,
  estado              text not null default 'pendiente'
                      check (estado in ('pendiente','pagado','rechazado','expirado','reembolsado')),
  mp_preference_id    text,
  mp_payment_id       text unique,
  mp_status           text,
  pagado_at           timestamptz,
  email_enviado_at    timestamptz,
  email_error         text,
  origen_id           uuid references public.compras(id), -- si es un pago duplicado de la misma preferencia
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index compras_alumno_idx on public.compras(alumno_id);
create index compras_estado_idx on public.compras(estado, created_at);
create index compras_origen_idx on public.compras(origen_id);

-- Registro de cartones entregados en la puerta
create table public.entregas (
  id          bigserial primary key,
  alumno_id   uuid not null references public.alumnos(id),
  cantidad    int not null check (cantidad > 0),
  staff       text,
  created_at  timestamptz not null default now()
);
create index entregas_alumno_idx on public.entregas(alumno_id);

-- Bitácora de notificaciones de Mercado Pago (para auditoría y depuración)
create table public.eventos_pago (
  id           bigserial primary key,
  recibido_at  timestamptz not null default now(),
  origen       text not null,          -- webhook | retorno | conciliacion
  payment_id   text,
  resultado    text,
  detalle      jsonb
);

alter table public.alumnos      enable row level security;
alter table public.compras      enable row level security;
alter table public.entregas     enable row level security;
alter table public.eventos_pago enable row level security;

-- Resumen por alumno
create view public.resumen_alumnos with (security_invoker = true) as
select a.id, a.rut, a.nombre, a.curso, a.qr_token, a.created_at,
       coalesce((select sum(c.cantidad) from public.compras c
                  where c.alumno_id = a.id and c.estado = 'pagado'), 0)::int as pagadas,
       coalesce((select sum(e.cantidad) from public.entregas e
                  where e.alumno_id = a.id), 0)::int as entregadas,
       (select string_agg(distinct c.comprador_email, ', ') from public.compras c
         where c.alumno_id = a.id and c.estado = 'pagado') as emails
from public.alumnos a;

-- Crea una compra pendiente respetando el cupo máximo (atómico).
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
  perform pg_advisory_xact_lock(7001700);

  select coalesce(sum(cantidad), 0) into v_ocupadas
    from compras
   where estado = 'pagado'
      or (estado = 'pendiente' and created_at > now() - make_interval(mins => p_reserva_min));

  if v_ocupadas + p_cantidad > p_max then
    raise exception 'AGOTADO' using errcode = 'P0001';
  end if;

  insert into alumnos (rut, nombre, curso)
  values (p_rut, p_alumno_nombre, p_curso)
  on conflict (rut) do update set rut = excluded.rut   -- conserva nombre/curso originales
  returning id into v_alumno;

  insert into compras (alumno_id, cantidad, precio_unitario, monto,
                       comprador_nombre, comprador_email, comprador_telefono)
  values (v_alumno, p_cantidad, p_precio, p_cantidad * p_precio,
          p_comprador_nombre, lower(p_email), nullif(p_telefono, ''))
  returning id into v_compra;

  return v_compra;
end $$;

-- Registra un pago aprobado de forma idempotente.
-- Devuelve: 'nuevo' | 'duplicado' | 'extra' (mismo link pagado dos veces) | 'no_existe'
create or replace function public.registrar_pago_aprobado(
  p_compra_id uuid, p_payment_id text, p_mp_status text
) returns table (resultado text, compra_id uuid)
language plpgsql security definer set search_path = public as $$
declare
  c compras%rowtype;
  v_nueva uuid;
begin
  -- ¿Este pago ya se registró en cualquier compra?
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
    return query select 'nuevo'::text, c.id; return;
  end if;

  -- La misma preferencia se pagó otra vez: se cuenta como una compra adicional.
  insert into compras (alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, mp_preference_id,
                       mp_payment_id, mp_status, pagado_at, origen_id)
  values (c.alumno_id, c.cantidad, c.precio_unitario, c.monto, c.comprador_nombre,
          c.comprador_email, c.comprador_telefono, 'pagado', c.mp_preference_id,
          p_payment_id, p_mp_status, now(), c.id)
  returning id into v_nueva;
  return query select 'extra'::text, v_nueva;
end $$;

-- Entrega cartones en la puerta sin superar lo pagado (atómico, bloquea al alumno).
create or replace function public.registrar_entrega(
  p_alumno_id uuid, p_cantidad int, p_staff text
) returns table (pagadas int, entregadas int)
language plpgsql security definer set search_path = public as $$
declare
  v_pagadas int;
  v_entregadas int;
begin
  perform 1 from alumnos where id = p_alumno_id for update;
  if not found then
    raise exception 'NO_EXISTE' using errcode = 'P0001';
  end if;

  select coalesce(sum(cantidad), 0) into v_pagadas
    from compras where alumno_id = p_alumno_id and estado = 'pagado';
  select coalesce(sum(cantidad), 0) into v_entregadas
    from entregas where alumno_id = p_alumno_id;

  if p_cantidad < 1 or v_entregadas + p_cantidad > v_pagadas then
    raise exception 'EXCEDE' using errcode = 'P0001';
  end if;

  insert into entregas (alumno_id, cantidad, staff) values (p_alumno_id, p_cantidad, p_staff);
  return query select v_pagadas, v_entregadas + p_cantidad;
end $$;

-- Nadie fuera del servidor puede ejecutar estas funciones
revoke all on function public.crear_compra(text,text,text,int,int,text,text,text,int,int) from public, anon, authenticated;
revoke all on function public.registrar_pago_aprobado(uuid,text,text) from public, anon, authenticated;
revoke all on function public.registrar_entrega(uuid,int,text) from public, anon, authenticated;
revoke all on public.resumen_alumnos from anon, authenticated;

-- Estadísticas para el panel y la portada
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
    'correos_fallidos', (select count(*) from compras where estado = 'pagado' and email_enviado_at is null),
    'pendientes',   (select count(*) from compras where estado = 'pendiente'),
    'reembolsadas', (select count(*) from compras where estado = 'reembolsado')
  );
$$;
revoke all on function public.estadisticas(int) from public, anon, authenticated;
revoke all on public.alumnos, public.compras, public.entregas, public.eventos_pago from anon, authenticated;
