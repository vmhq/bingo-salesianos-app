"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { normalizarRut } from "@/lib/rut";
import SelectorCurso from "./SelectorCurso";
import Captcha, { reiniciarCaptcha } from "./Captcha";
import CampoRut from "./CampoRut";
import Icono from "./Icono";

export default function Formulario({
  precio, maxPorCompra, reservaMin, captchaSiteKey,
}: {
  precio: number; maxPorCompra: number; reservaMin: number; captchaSiteKey: string;
}) {
  const max = maxPorCompra;
  const [cantidad, setCantidad] = useState(1);
  const [rut, setRut] = useState("");
  const [rutError, setRutError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const formulario = useRef<HTMLFormElement>(null);
  const cajaError = useRef<HTMLDivElement>(null);
  // En móvil, una barra fija con el total aparece mientras el botón principal no está en pantalla:
  // lleva al formulario ("Comprar") y, una vez en él, permite pagar
  const boton = useRef<HTMLButtonElement>(null);
  const [botonVisible, setBotonVisible] = useState(true);
  const [enFormulario, setEnFormulario] = useState(false);

  useEffect(() => {
    const b = boton.current;
    const f = formulario.current;
    if (!b || !f || typeof IntersectionObserver === "undefined") return;
    const ioBoton = new IntersectionObserver(([e]) => setBotonVisible(e.isIntersecting));
    // "En el formulario" = ocupa la mitad superior de la pantalla
    const ioFormulario = new IntersectionObserver(([e]) => setEnFormulario(e.isIntersecting), { rootMargin: "0px 0px -50% 0px" });
    ioBoton.observe(b);
    ioFormulario.observe(f);
    return () => { ioBoton.disconnect(); ioFormulario.disconnect(); };
  }, []);

  // Al volver atrás desde Mercado Pago el navegador puede restaurar la página con el botón aún ocupado
  useEffect(() => {
    const alVolver = (e: PageTransitionEvent) => { if (e.persisted) setEnviando(false); };
    window.addEventListener("pageshow", alVolver);
    return () => window.removeEventListener("pageshow", alVolver);
  }, []);

  // El error general queda junto al botón: si se pagó desde la barra fija, hay que llevarlo a la vista
  useEffect(() => {
    if (error) cajaError.current?.scrollIntoView({ block: "center" });
  }, [error]);

  /** Lleva a la persona al campo con problemas (el navegador lo desplaza a la vista al enfocarlo). */
  function enfocar(id: string) {
    document.getElementById(id)?.focus();
  }

  function validarRut() {
    if (!rut) return;
    setRutError(normalizarRut(rut) ? "" : "RUT no válido. Revisa el dígito verificador.");
  }

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(""); setEmailError("");
    const f = new FormData(e.currentTarget);
    if (!normalizarRut(String(f.get("rut")))) {
      setRutError("RUT no válido. Revisa el dígito verificador.");
      enfocar("rut");
      return;
    }
    if (String(f.get("email")).trim().toLowerCase() !== String(f.get("email2")).trim().toLowerCase()) {
      setEmailError("Los correos no coinciden.");
      enfocar("email2");
      return;
    }
    setEnviando(true);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rut: f.get("rut"),
          alumnoNombre: f.get("alumnoNombre"),
          curso: f.get("curso"),
          compradorNombre: f.get("compradorNombre"),
          email: f.get("email"),
          telefono: f.get("telefono") || "",
          cantidad,
          sitio: f.get("sitio") || undefined,
          captcha: f.get("cf-turnstile-response") || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || "No se pudo iniciar el pago.");
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setEnviando(false);
      reiniciarCaptcha(); // el token del CAPTCHA es de un solo uso
    }
  }

  const total = `$${(cantidad * precio).toLocaleString("es-CL")}`;

  return (
    <form className="card elevada formulario-compra" onSubmit={enviar} ref={formulario}>
      <h2><span className="paso-num" aria-hidden="true">1</span>Datos del alumno</h2>
      <label htmlFor="rut">RUT del alumno</label>
      <CampoRut
        id="rut" name="rut" required value={rut} invalido={!!rutError} descritoPor={rutError ? "rut-error" : undefined}
        onChange={(v) => { setRut(v); if (rutError && normalizarRut(v)) setRutError(""); }}
        onBlur={validarRut}
      />
      {rutError && <div className="error" id="rut-error" role="alert">{rutError}</div>}
      <label htmlFor="alumnoNombre">Nombre completo del alumno</label>
      <input id="alumnoNombre" name="alumnoNombre" required minLength={3} maxLength={100} />
      <label htmlFor="curso">Curso</label>
      <SelectorCurso id="curso" name="curso" required />

      <h2 className="mt-24"><span className="paso-num" aria-hidden="true">2</span>Datos de quien compra</h2>
      <label htmlFor="compradorNombre">Nombre</label>
      <input id="compradorNombre" name="compradorNombre" required minLength={3} maxLength={100} autoComplete="name" />
      <div className="fila">
        <div>
          <label htmlFor="email">Correo (aquí llega el QR)</label>
          <input id="email" name="email" type="email" required autoComplete="email" placeholder="nombre@correo.cl" onChange={() => setEmailError("")} />
        </div>
        <div>
          <label htmlFor="email2">Repite el correo</label>
          <input
            id="email2" name="email2" type="email" required autoComplete="off" onChange={() => setEmailError("")}
            aria-invalid={!!emailError || undefined} aria-describedby={emailError ? "email-error" : undefined}
          />
        </div>
      </div>
      {emailError && <div className="error" id="email-error" role="alert">{emailError}</div>}
      <label htmlFor="telefono">Teléfono <span className="muted">(opcional)</span></label>
      <input id="telefono" name="telefono" type="tel" maxLength={20} autoComplete="tel" placeholder="+56 9 ..." />
      <input className="oculto" name="sitio" tabIndex={-1} autoComplete="off" aria-hidden="true" />

      <div className="cantidad" role="group" aria-labelledby="cantidad-titulo" aria-describedby="cantidad-detalle">
        <div>
          <div id="cantidad-titulo" className="cantidad-titulo">Entradas</div>
          <div id="cantidad-detalle" className="muted chico">
            {cantidad} {cantidad === 1 ? "cartón" : "cartones"} para {cantidad * 2} personas
          </div>
        </div>
        <div className="contador pildora">
          <button type="button" onClick={() => setCantidad((c) => Math.max(1, c - 1))} aria-label="Quitar una entrada">−</button>
          <output aria-live="polite">{cantidad}</output>
          <button type="button" className="mas" onClick={() => setCantidad((c) => Math.min(max, c + 1))} aria-label="Agregar una entrada">+</button>
        </div>
      </div>

      <div className="total">
        <span>Total</span>
        <strong>{total}</strong>
      </div>

      <Captcha siteKey={captchaSiteKey} />

      {error && <div className="error" role="alert" ref={cajaError}>{error}</div>}
      <button className="btn verde" type="submit" disabled={enviando} aria-busy={enviando} ref={boton}>
        {enviando ? (
          "Redirigiendo a Mercado Pago…"
        ) : (
          <>
            Pagar con
            {/* Logo oficial sin editar (incluye su margen de protección), en su versión blanca sobre el botón verde */}
            <img className="logo-mp" src="/mercado-pago/mp-pluma-horizontal.svg" alt="Mercado Pago" width={126} height={51} />
          </>
        )}
      </button>
      <p className="muted chico centro mt-12 mb-0">
        Tienes {reservaMin} minutos para completar el pago. Usamos tus datos solo para gestionar tu entrada.
      </p>
      <p className="muted centro mt-12 mb-0">
        ¿Ya compraste y no te llegó el QR? <Link className="enlace" href="/reenviar">Reenviar mi QR</Link>
      </p>

      <div className="barra-pago" hidden={botonVisible || enviando}>
        <div className="resumen">
          {cantidad} {cantidad === 1 ? "entrada" : "entradas"}
          <strong>{total}</strong>
        </div>
        {enFormulario ? (
          <button type="submit" key="pagar">Pagar<Icono nombre="flecha" /></button>
        ) : (
          <button type="button" key="comprar" onClick={() => formulario.current?.scrollIntoView({ block: "start" })}>
            Comprar<Icono nombre="flecha" />
          </button>
        )}
      </div>
    </form>
  );
}
