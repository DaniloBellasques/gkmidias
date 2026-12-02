/**
 * Textos institucionais. Só entra aqui informação confirmada ou já publicada pela GK.
 * Textos vindos do site anterior (gk-midias.netlify.app) e dos destaques do Instagram; confirmados pelo Danilo em 02/12/2026.
 */
export const content = {
  // frase do site anterior (confirmada)
  tagline: "Fotografia e produção audiovisual para quem vive o esporte.",
  heroFallbackHeadline: "Cada jogo merece ser lembrado.",
  about: {
    title: "Quem está atrás da câmera",
    // modalidades citadas no site anterior (confirmadas)
    body: [
      "A GK Mídias fotografa e filma jogos de futebol, futsal e beach tennis para atletas, famílias, clubes e campeonatos.",
      "À frente estão Kaique e Ana Clara, que cobrem o jogo do aquecimento à comemoração e entregam o material editado.",
    ],
    // da bio do Instagram @gk.midias
    gamesCovered: "+200",
    // destaques do Instagram: citação confirmada em 02/12/2026
    highlights: ["Copinha", "Palmeiras", "Água Santa", "São Caetano", "Audax"],
  },
  /** Fallback do hero quando ainda não há fotos cadastradas no painel. */
  previewSlides: [
    { id: "p1", headline: "Cada jogo merece ser lembrado.", placeholder: "Hero 1 — foto horizontal de lance (mín. 2400 px)" },
    { id: "p2", headline: "Do aquecimento à comemoração.", placeholder: "Hero 2 — comemoração de gol" },
    { id: "p3", headline: "Seu time, registrado de verdade.", placeholder: "Hero 3 — foto da equipe reunida" },
    { id: "p4", headline: "Fotos e vídeo no mesmo jogo.", placeholder: "Hero 4 — bastidor com câmera" },
  ],
};
