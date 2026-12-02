/**
 * Textos institucionais. Só entra aqui informação confirmada ou já publicada pela GK.
 * Itens marcados CONFIRMAR vieram do site atual (gk-midias.netlify.app) e precisam do ok do Kaique.
 */
export const content = {
  // CONFIRMAR: frase do site atual
  tagline: "Fotografia e produção audiovisual para quem vive o esporte.",
  heroFallbackHeadline: "Cada jogo merece ser lembrado.",
  about: {
    title: "Quem está atrás da câmera",
    // CONFIRMAR: modalidades citadas no site atual
    body: [
      "A GK Mídias fotografa e filma jogos de futebol, futsal e beach tennis para atletas, famílias, clubes e campeonatos.",
      "À frente estão Kaique e Ana Clara, que cobrem o jogo do aquecimento à comemoração e entregam o material editado.",
    ],
    // da bio do Instagram @gk.midias
    gamesCovered: "+200",
    // nomes dos destaques do Instagram — CONFIRMAR se podem ser citados como clientes/coberturas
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
