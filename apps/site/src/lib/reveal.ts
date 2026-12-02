import { useEffect } from "react";

/**
 * Revela elementos marcados com .reveal-mask, .reveal-up ou .chalk uma única vez,
 * quando entram na tela. Sem IntersectionObserver ou com movimento reduzido, tudo já aparece.
 */
export function useReveals(deps: unknown[] = []) {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(".reveal-mask:not(.is-in), .reveal-up:not(.is-in), .chalk:not(.is-in)"));
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !("IntersectionObserver" in window)) {
      els.forEach((e) => e.classList.add("is-in"));
      return;
    }
    // um elemento 100% recortado (máscara fechada) não gera interseção: observa-se o pai
    const targetOf = new Map<Element, HTMLElement[]>();
    for (const e of els) {
      const watch = e.classList.contains("reveal-mask") && e.parentElement ? e.parentElement : e;
      targetOf.set(watch, [...(targetOf.get(watch) ?? []), e]);
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            targetOf.get(en.target)?.forEach((t) => t.classList.add("is-in"));
            io.unobserve(en.target);
          }
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
    );
    targetOf.forEach((_, w) => io.observe(w));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Parallax moderado: desloca o alvo em até `max` px conforme a rolagem, só transform. */
export function useParallax(ref: React.RefObject<HTMLElement | null>, max = 60) {
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.parentElement!.getBoundingClientRect();
      const p = Math.min(1, Math.max(-1, (r.top + r.height / 2 - innerHeight / 2) / innerHeight));
      el.style.transform = `translate3d(0, ${(-p * max).toFixed(1)}px, 0)`;
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    return () => {
      removeEventListener("scroll", on);
      removeEventListener("resize", on);
      cancelAnimationFrame(raf);
    };
  }, [ref, max]);
}
