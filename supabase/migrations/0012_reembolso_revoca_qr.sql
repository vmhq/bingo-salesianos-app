-- Un reembolso debe dejar sin efecto el QR que recibió el comprador.
-- Como hay un solo QR por alumno, se reemplaza el código; quien conserve entradas recibe el nuevo.
-- p_nuevo_token lo genera el servidor (como al regenerar el QR desde /admin).
create or replace function public.registrar_reembolso(
  p_payment_id text, p_mp_status text, p_nuevo_token text
) returns table (resultado text, alumno_afectado uuid, qr_cambiado boolean)
language plpgsql security definer set search_path = public as $$
declare
  c compras%rowtype;
  v_cambia boolean;
begin
  select * into c from compras where mp_payment_id = p_payment_id for update;
  if not found then
    return query select 'no_existe'::text, null::uuid, false; return;
  end if;
  -- Idempotente: los avisos repetidos de Mercado Pago no vuelven a cambiar el QR
  if c.estado <> 'pagado' then
    return query select 'ya_registrado'::text, c.alumno_id, false; return;
  end if;

  update compras
     set estado = 'reembolsado', mp_status = p_mp_status, updated_at = now()
   where id = c.id;

  if c.alumno_id is null then
    return query select 'reembolsado'::text, null::uuid, false; return;
  end if;
  perform 1 from alumnos a where a.id = c.alumno_id for update;

  -- Sin otra compra pagada, ese correo deja de estar autorizado (no recibiría el QR nuevo)
  if c.comprador_email is not null and not exists (
    select 1 from compras x
     where x.alumno_id = c.alumno_id and x.id <> c.id and x.estado = 'pagado'
       and lower(x.comprador_email) = lower(c.comprador_email)
  ) then
    delete from correos_autorizados a
     where a.alumno_id = c.alumno_id and a.email = lower(c.comprador_email);
  end if;

  -- Una compra retenida a la que nunca se le envió el QR no conoce el código: no se le cambia a la familia
  v_cambia := not c.qr_retenido or c.email_enviado_at is not null;
  if v_cambia then
    update alumnos a set qr_token = p_nuevo_token where a.id = c.alumno_id;
  end if;

  return query select 'reembolsado'::text, c.alumno_id, v_cambia;
end $$;
revoke all on function public.registrar_reembolso(text,text,text) from public, anon, authenticated;
