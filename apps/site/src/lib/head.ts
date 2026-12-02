import { useEffect } from "react";

/**
 * Título, descrição e prévia de compartilhamento por página.
 * No navegador, atualiza a aba; na pré-renderização (Etapa 4) o mesmo conteúdo vai para o HTML.
 */
export interface HeadData {
  title: string;
  description?: string;
  image?: string;
  path?: string;
  jsonLd?: Record<string, unknown>;
}

export const SITE_NAME = "GK Mídias";
export const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined)?.replace(/\/$/, "") ?? "";

function setMeta(attr: "name" | "property", key: string, value: string | undefined) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!value) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = value;
}

export function abs(url: string | undefined) {
  if (!url) return undefined;
  if (/^https?:\/\//.test(url)) return url;
  return `${SITE_URL || location.origin}${url.startsWith("/") ? "" : "/"}${url}`;
}

export function useHead(h: HeadData | null) {
  useEffect(() => {
    if (!h) return;
    const title = h.title === SITE_NAME ? h.title : `${h.title} | ${SITE_NAME}`;
    document.title = title;
    setMeta("name", "description", h.description);
    setMeta("property", "og:title", title);
    setMeta("property", "og:description", h.description);
    setMeta("property", "og:image", abs(h.image));
    setMeta("property", "og:url", abs(h.path ?? location.pathname));
    setMeta("property", "og:type", "website");
    setMeta("name", "twitter:card", h.image ? "summary_large_image" : "summary");
    let ld = document.getElementById("ld-json");
    if (h.jsonLd) {
      if (!ld) {
        ld = document.createElement("script");
        ld.id = "ld-json";
        ld.setAttribute("type", "application/ld+json");
        document.head.appendChild(ld);
      }
      ld.textContent = JSON.stringify(h.jsonLd);
    } else ld?.remove();
  }, [h?.title, h?.description, h?.image, h?.path, h?.jsonLd]); // eslint-disable-line react-hooks/exhaustive-deps
}
