-- Cobro automático en Mercado Pago Point (Smart 2) vía API Orders
alter table public.compras
  add column mp_order_id text unique,
  add column entregar_al_pagar boolean not null default false;

-- Crea una compra POS pendiente (idempotente por id generado en el formulario)
create or replace function public.crear_compra_pos(
  p_compra_id uuid, p_rut text, p_alumno_nombre text, p_curso text, p_cantidad int, p_precio int,
  p_comprador_nombre text, p_email text, p_telefono text, p_staff text, p_entregar boolean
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

  insert into alumnos (rut, nombre, curso)
  values (p_rut, p_alumno_nombre, p_curso)
  on conflict (rut) do update set rut = excluded.rut
  returning id into v_alumno;

  insert into compras (id, alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, medio_pago,
                       registrado_por, entregar_al_pagar)
  values (p_compra_id, v_alumno, p_cantidad, p_precio, p_cantidad * p_precio, p_comprador_nombre,
          nullif(lower(p_email), ''), nullif(p_telefono, ''), 'pendiente', 'pos',
          p_staff, p_entregar);

  return query select 'nuevo'::text, p_compra_id, 'pendiente'::text, null::text;
end $$;
revoke all on function public.crear_compra_pos(uuid,text,text,text,int,int,text,text,text,text,boolean) from public, anon, authenticated;

-- Registro idempotente de pago aprobado (Mercado Pago online o Point).
-- Si la compra pide entrega al pagar, los cartones se marcan entregados en la misma transacción.
-- Una compra POS nunca genera compras "extra".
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
      perform 1 from alumnos where id = c.alumno_id for update;
      insert into entregas (alumno_id, cantidad, staff) values (c.alumno_id, c.cantidad, c.registrado_por);
    end if;
    return query select 'nuevo'::text, c.id; return;
  end if;

  if c.medio_pago <> 'mercadopago' then
    return query select 'duplicado'::text, c.id; return;
  end if;

  insert into compras (alumno_id, cantidad, precio_unitario, monto, comprador_nombre,
                       comprador_email, comprador_telefono, estado, mp_preference_id,
                       mp_payment_id, mp_status, pagado_at, origen_id)
  values (c.alumno_id, c.cantidad, c.precio_unitario, c.monto, c.comprador_nombre,
          c.comprador_email, c.comprador_telefono, 'pagado', c.mp_preference_id,
          p_payment_id, p_mp_status, now(), c.id)
  returning id into v_nueva;
  return query select 'extra'::text, v_nueva;
end $$;
revoke all on function public.registrar_pago_aprobado(uuid,text,text) from public, anon, authenticated;
