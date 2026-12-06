-- Endurecimiento de seguridad (migración aditiva):
-- 1) Compras con qr_retenido = true no suman cartones ni ingresos en puerta hasta que el admin las libere.
-- 2) Compras impagas no fijan permanentemente nombre/curso del alumno: prevalecen los de la primera compra pagada.
-- 3) aplicar_regla_correo no auto-autoriza un correo nuevo si el RUT ya tenía compras pagadas (p. ej. presencial sin correo).
-- 4) registrar_pago_aprobado nunca sobrescribe una compra reembolsada y evita errores 23505 ante avisos concurrentes.

alter table public.compras
  add column if not exists alumno_nombre text,
  add column if not exists alumno_curso text;

-- Vista de resumen por alumno: excluye compras retenidas del saldo utilizable en puerta y correos vigentes
create or replace view public.resumen_alumnos with (security_invoker = true) as
select a.id, a.rut, a.nombre, a.curso, a.qr_token, a.created_at,
       coalesce((select sum(c.cantidad) from public.compras c
                  where c.alumno_id = a.id and c.estado = 'pagado'
                    and c.tipo_entrada = 'carton' and not c.qr_retenido), 0)::int as pagadas,
       coalesce((select sum(e.cantidad) from public.entregas e
                  where e.alumno_id = a.id), 0)::int as entregadas,
       (select string_agg(distinct c.comprador_email, ', ') from public.compras c
         where c.alumno_id = a.id and c.estado = 'pagado' and not c.qr_retenido) as emails,
       coalesce((select sum(i.cantidad) from public.ingresos i
                  where i.alumno_id = a.id), 0)::int as ingresados,
       coalesce((select sum(c.cantidad) from public.compras c
                  where c.alumno_id = a.id and c.estado = 'pagado'
                    and c.tipo_entrada = 'ingreso' and not c.qr_retenido), 0)::int as presenciales
from public.alumnos a;
revoke all on public.resumen_alumnos from anon, authenticated;

-- Puerta: solo cuenta compras pagadas y NO retenidas
create or replace function public.registrar_puerta(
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
   where alumno_id = p_alumno_id and estado = 'pagado' and tipo_entrada = 'carton' and not qr_retenido;
  select coalesce(sum(cantidad), 0) into v_presenciales from compras
   where alumno_id = p_alumno_id and estado = 'pagado' and tipo_entrada = 'ingreso' and not qr_retenido;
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

-- Guarda nombre y curso ingresados en la compra para aplicarlos al alumno recién cuando se confirme el primer pago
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
                       comprador_nombre, comprador_email, comprador_telefono,
                       alumno_nombre, alumno_curso)
  values (v_alumno, p_cantidad, p_precio, p_cantidad * p_precio,
          p_comprador_nombre, lower(p_email), nullif(p_telefono, ''),
          p_alumno_nombre, p_curso)
  returning id into v_compra;

  return v_compra;
end $$;
revoke all on function public.crear_compra(text,text,text,int,int,text,text,text,int,int) from public, anon, authenticated;

-- Solo auto-autoriza el correo si es realmente la primera compra pagada del RUT (sin correos ni otras compras pagadas)
create or replace function public.aplicar_regla_correo(p_compra_id uuid)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  c compras%rowtype;
begin
  select * into c from compras where id = p_compra_id;
  if not found or c.alumno_id is null or c.comprador_email is null then
    return false;
  end if;
  perform 1 from alumnos where id = c.alumno_id for update;

  if exists (select 1 from correos_autorizados where alumno_id = c.alumno_id and email = lower(c.comprador_email)) then
    return false;
  end if;

  if not exists (select 1 from correos_autorizados where alumno_id = c.alumno_id)
     and not exists (select 1 from compras x where x.alumno_id = c.alumno_id and x.id <> c.id and x.estado = 'pagado') then
    insert into correos_autorizados (alumno_id, email, origen, agregado_por)
    values (c.alumno_id, lower(c.comprador_email), 'primera_compra', coalesce(c.registrado_por, 'web'));
    return false;
  end if;

  update compras set qr_retenido = true, updated_at = now() where id = c.id;
  return true;
end $$;
revoke all on function public.aplicar_regla_correo(uuid) from public, anon, authenticated;

-- Idempotente ante concurrencia, protege el historial de compras reembolsadas y fija nombre/curso en el primer pago
create or replace function public.registrar_pago_aprobado(
  p_compra_id uuid, p_payment_id text, p_mp_status text
) returns table (resultado text, compra_id uuid)
language plpgsql security definer set search_path = public as $$
declare
  c compras%rowtype;
  v_dup uuid;
  v_nueva uuid;
begin
  select id into v_dup from compras where mp_payment_id = p_payment_id;
  if found then
    return query select 'duplicado'::text, v_dup; return;
  end if;

  select * into c from compras where id = p_compra_id for update;
  if not found then
    return query select 'no_existe'::text, null::uuid; return;
  end if;

  -- Re-chequeo tras el bloqueo: dos avisos simultáneos del mismo pago devuelven 'duplicado' sin error 23505
  select id into v_dup from compras where mp_payment_id = p_payment_id;
  if found then
    return query select 'duplicado'::text, v_dup; return;
  end if;

  if c.estado in ('pendiente', 'expirado', 'rechazado') then
    if c.alumno_id is not null then
      perform 1 from alumnos where id = c.alumno_id for update;
      if nullif(c.alumno_nombre, '') is not null and nullif(c.alumno_curso, '') is not null
         and not exists (select 1 from compras x where x.alumno_id = c.alumno_id and x.id <> c.id and x.estado = 'pagado') then
        update alumnos set nombre = c.alumno_nombre, curso = c.alumno_curso where id = c.alumno_id;
      end if;
    end if;

    update compras
       set estado = 'pagado', mp_payment_id = p_payment_id, mp_status = p_mp_status,
           pagado_at = now(), updated_at = now()
     where id = c.id;
    if c.entregar_al_pagar then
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

  -- La compra ya estaba 'pagado' o 'reembolsado': un pago aprobado nuevo en el mismo link se registra como compra extra
  insert into compras (alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, mp_preference_id,
                       mp_payment_id, mp_status, pagado_at, origen_id, tipo_entrada,
                       alumno_nombre, alumno_curso)
  values (c.alumno_id, c.cantidad, c.precio_unitario, c.monto, c.comprador_nombre,
          c.comprador_email, c.comprador_telefono, 'pagado', c.mp_preference_id,
          p_payment_id, p_mp_status, now(), c.id, c.tipo_entrada,
          c.alumno_nombre, c.alumno_curso)
  returning id into v_nueva;
  perform aplicar_regla_correo(v_nueva);
  return query select 'extra'::text, v_nueva;
end $$;
revoke all on function public.registrar_pago_aprobado(uuid,text,text) from public, anon, authenticated;

-- Venta presencial: también prevalecen nombre/curso reales si el alumno solo tenía compras impagas previas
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
    if nullif(p_alumno_nombre, '') is not null and nullif(p_curso, '') is not null
       and not exists (select 1 from compras x where x.alumno_id = v_alumno and x.estado = 'pagado') then
      update alumnos set nombre = p_alumno_nombre, curso = p_curso where id = v_alumno;
    end if;
  end if;

  insert into compras (id, alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, pagado_at,
                       medio_pago, referencia, registrado_por, tipo_entrada,
                       alumno_nombre, alumno_curso)
  values (p_compra_id, v_alumno, p_cantidad, p_precio, p_cantidad * p_precio,
          coalesce(nullif(p_comprador_nombre, ''), 'Venta presencial'),
          nullif(lower(p_email), ''), nullif(p_telefono, ''), 'pagado', now(),
          p_medio, nullif(p_referencia, ''), p_staff, 'ingreso',
          nullif(p_alumno_nombre, ''), nullif(p_curso, ''));

  if p_ingresar then
    insert into ingresos (alumno_id, compra_id, cantidad, staff) values (v_alumno, p_compra_id, p_cantidad, p_staff);
  end if;

  perform aplicar_regla_correo(p_compra_id);
  return query select 'nuevo'::text, p_compra_id, v_alumno;
end $$;
revoke all on function public.registrar_venta_presencial(uuid,text,text,text,int,int,text,text,text,text,text,text,boolean) from public, anon, authenticated;

-- Compra POS pendiente: guarda también nombre/curso para aplicarlos al alumno al confirmarse el primer pago
create or replace function public.crear_compra_pos(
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
                       registrado_por, entregar_al_pagar, tipo_entrada,
                       alumno_nombre, alumno_curso)
  values (p_compra_id, v_alumno, p_cantidad, p_precio, p_cantidad * p_precio,
          coalesce(nullif(p_comprador_nombre, ''), 'Venta presencial'),
          nullif(lower(p_email), ''), nullif(p_telefono, ''), 'pendiente', 'pos',
          p_staff, p_ingresar, 'ingreso',
          nullif(p_alumno_nombre, ''), nullif(p_curso, ''));

  return query select 'nuevo'::text, p_compra_id, 'pendiente'::text, null::text;
end $$;
revoke all on function public.crear_compra_pos(uuid,text,text,text,int,int,text,text,text,text,boolean) from public, anon, authenticated;
