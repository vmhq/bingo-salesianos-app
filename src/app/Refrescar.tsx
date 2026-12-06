"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Recarga la página cada `seg` segundos, hasta `max` veces */
export default function Refrescar({ seg = 5, max = 24 }: { seg?: number; max?: number }) {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => {
      if (++n > max) return clearInterval(t);
      router.refresh();
    }, seg * 1000);
    return () => clearInterval(t);
  }, [router, seg, max]);
  return null;
}
