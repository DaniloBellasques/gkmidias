import { mediaUrl, type MediaAsset } from "../lib/api";
import { imageSources } from "../lib/images";
import "./MediaFrame.css";

type SlotArt = "box" | "circle" | "corner" | "arc" | "goal" | "line";

interface Props {
  media?: MediaAsset | null;
  /** descrição da foto oficial que deve ocupar este espaço */
  slot?: string;
  art?: SlotArt;
  ratio?: string;
  className?: string;
  focalX?: number;
  focalY?: number;
  eager?: boolean;
  videoAutoplay?: boolean;
  /** foto em P&B que ganha cor no foco (portfólio) */
  mono?: boolean;
  /** largura em que a foto aparece, para o navegador escolher a versão certa */
  sizes?: string;
}

/** Fragmentos das linhas de cal usados como arte das molduras (mesmas medidas do campo oficial). */
function SlotArtSvg({ art }: { art: SlotArt }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.4, vectorEffect: "non-scaling-stroke" as const };
  return (
    <svg className="slot-art" viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {art === "box" && (
        <g {...common}>
          <path d="M400 30H235V230H400" />
          <path d="M400 85H345V175H400" />
          <path d="M235 84A91.5 91.5 0 0 0 235 176" />
          <circle cx="290" cy="130" r="2.5" fill="currentColor" />
        </g>
      )}
      {art === "circle" && (
        <g {...common}>
          <path d="M200 -10V270" />
          <circle cx="200" cy="130" r="92" />
          <circle cx="200" cy="130" r="2.5" fill="currentColor" />
        </g>
      )}
      {art === "corner" && (
        <g {...common}>
          <path d="M0 40H400M40 0V260" />
          <path d="M60 40A20 20 0 0 1 40 60" />
        </g>
      )}
      {art === "arc" && (
        <g {...common}>
          <path d="M-20 250A260 260 0 0 1 420 250" />
        </g>
      )}
      {art === "goal" && (
        <g {...common}>
          <path d="M120 230V70H280V230" />
          <path d="M120 70L150 40H250L280 70M150 40V200M250 40V200" opacity=".6" />
          <path d="M0 230H400" />
        </g>
      )}
      {art === "line" && (
        <g {...common}>
          <path d="M0 190H400" />
          <path d="M310 190A70 70 0 0 1 380 120" />
        </g>
      )}
    </svg>
  );
}

/** Foto/vídeo da GK. Sem material, uma moldura editorial diz qual foto oficial entra aqui. */
export function MediaFrame({ media, slot, art = "line", ratio, className = "", focalX, focalY, eager, videoAutoplay, mono, sizes = "(max-width: 768px) 100vw, 50vw" }: Props) {
  focalX ??= media?.focal_x ?? 0.5;
  focalY ??= media?.focal_y ?? 0.5;
  const style = { aspectRatio: ratio, objectPosition: `${focalX * 100}% ${focalY * 100}%` };
  const cls = `mf ${mono ? "mf-mono" : ""} ${className}`;
  if (media?.kind === "photo") {
    const src = imageSources(media);
    const img = (
      <img
        className={cls}
        src={src.src}
        srcSet={src.jpg}
        sizes={src.jpg ? sizes : undefined}
        alt={media.alt}
        width={src.width}
        height={src.height}
        loading={eager ? "eager" : "lazy"}
        fetchPriority={eager ? "high" : undefined}
        decoding={eager ? "sync" : "async"}
        style={style}
        // falha de rede ou arquivo removido: esconde o ícone de imagem quebrada e deixa o fundo da moldura
        onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
      />
    );
    if (!src.avif && !src.webp) return img;
    return (
      <picture className="mf-pic">
        {src.avif && <source type="image/avif" srcSet={src.avif} sizes={sizes} />}
        {src.webp && <source type="image/webp" srcSet={src.webp} sizes={sizes} />}
        {img}
      </picture>
    );
  }
  if (media?.kind === "video") {
    return (
      <video
        className={cls}
        src={mediaUrl(media.storage_path)}
        poster={mediaUrl(media.poster_path)}
        muted
        playsInline
        loop
        autoPlay={videoAutoplay}
        preload="metadata"
        aria-label={media.alt}
        style={style}
      />
    );
  }
  return (
    <div className={`mf mf-slot ${className}`} style={{ aspectRatio: ratio }} role="img" aria-label={`Espaço reservado: ${slot ?? "foto oficial da GK"}`}>
      <SlotArtSvg art={art} />
      <span className="slot-label">
        <span className="slot-dot" aria-hidden="true" />
        Foto oficial GK
        {slot && <em>{slot}</em>}
      </span>
    </div>
  );
}
