import "./Chalk.css";

/**
 * Linhas de cal: o elemento gráfico próprio da GK.
 * Fragmentos do campo (medidas oficiais) usados como fios editoriais;
 * traçam-se uma vez ao entrar na tela.
 */
type Variant = "touchline" | "halfway" | "center" | "box" | "corner";

export function Chalk({ variant, className = "" }: { variant: Variant; className?: string }) {
  return (
    <svg className={`chalk chalk-${variant} ${className}`} aria-hidden="true" preserveAspectRatio="none" {...dims[variant]}>
      {paths[variant].map((d, i) => (
        <path key={i} d={d} pathLength={1} style={{ ["--i" as string]: i }} />
      ))}
    </svg>
  );
}

const dims: Record<Variant, { viewBox: string }> = {
  touchline: { viewBox: "0 0 1200 40" },
  halfway: { viewBox: "0 0 1200 220" },
  center: { viewBox: "0 0 400 400" },
  box: { viewBox: "0 0 330 420" },
  corner: { viewBox: "0 0 120 120" },
};

const paths: Record<Variant, string[]> = {
  // linha lateral com a marca de 9,15 m saindo do escanteio
  touchline: ["M0 20H1200", "M1110 20A90 90 0 0 0 1200 -70"],
  // linha do meio com meio círculo central
  halfway: ["M0 200H1200", "M508 200A92 92 0 0 1 692 200", "M600 197v6"],
  center: ["M200 0V400", "M200 108A92 92 0 1 1 199.9 108", "M200 197v6"],
  // grande área + pequena área + meia-lua
  box: ["M330 10H165V410H330", "M330 120H275V300H330", "M165 155A91.5 91.5 0 0 0 165 265"],
  corner: ["M0 110H120", "M10 0V120", "M10 90A20 20 0 0 1 30 110"],
};
