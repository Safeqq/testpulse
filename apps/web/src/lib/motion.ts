import { useLayoutEffect, useRef, type CSSProperties, type PointerEvent, type RefObject } from "react";
import { useMediaQuery } from "./useMediaQuery";

/** Apakah pengguna meminta gerak dikurangi (pengaturan sistem). */
export function useReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}

/**
 * Urutan elemen untuk animasi berurutan di index.css (`--i`). React mengisi properti ini lewat CSSOM
 * (`style.setProperty`), bukan atribut `style`, sehingga lolos CSP `style-src 'self'`.
 */
export function stepStyle(index: number): CSSProperties {
  return { "--i": index } as CSSProperties;
}

/**
 * Memunculkan setiap `[data-reveal]` di dalam elemen yang diberi ref ini saat pertama kali masuk layar. Penyembunyian awal bergantung pada
 * `data-motion`, yang hanya dipasang di sini: tanpa IntersectionObserver atau dengan gerak dikurangi, semua isi langsung tampil.
 */
export function useReveal<T extends HTMLElement>(): RefObject<T | null> {
  const root = useRef<T>(null);
  const reduced = useReducedMotion();
  // Layout effect: penanda terpasang sebelum lukisan pertama, jadi isi tidak berkedip tampil lalu hilang.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || reduced || typeof IntersectionObserver === "undefined") return;
    el.dataset.motion = "";
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.revealed = "";
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.15 },
    );
    for (const target of el.querySelectorAll("[data-reveal]:not([data-revealed])")) observer.observe(target);
    return () => {
      observer.disconnect();
      delete el.dataset.motion;
    };
  }, [reduced]);
  return root;
}

/** Mengisi posisi kursor untuk utilitas CSS `spotlight` pada elemen yang memasangnya. */
export function trackSpotlight(event: PointerEvent<HTMLElement>): void {
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--mx", `${event.clientX - box.left}px`);
  event.currentTarget.style.setProperty("--my", `${event.clientY - box.top}px`);
}
