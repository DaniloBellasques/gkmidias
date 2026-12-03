/**
 * Textos institucionais. Só entra aqui informação confirmada ou já publicada pela GK.
 * Textos vindos do site anterior (gk-midias.netlify.app) e dos destaques do Instagram; confirmados pelo Danilo em 02/12/2026.
 */
export const content = {
  // frase do site anterior (confirmada)
  tagline: "Fotografia e produção audiovisual para quem vive o esporte.",
  heroFallbackHeadline: "Cada jogo merece ser lembrado.",
  /** Textos padrão da página inicial (briefing de 02/12/2026). O GK Studio pode trocar cada um. */
  texts: {
    hero_title: "Mais que fotografias. Histórias que o esporte escreve.",
    hero_subtitle: "Transformamos a intensidade de cada partida em registros que eternizam a emoção, a dedicação e a essência de cada atleta.",
    team_title: "Quem está por trás das lentes",
    team_intro: "Cada partida carrega uma história. Nosso objetivo é transformar esses momentos em registros que transmitam emoção, dedicação e a essência de cada atleta.",
    team_quote_author: "Ana Clara",
    portfolio_title: "O jogo visto de perto.",
    services_title: "O que a GK entrega",
    services_intro: "Cobertura, vídeo e design esportivo para atletas, famílias, clubes e campeonatos. O orçamento sai na hora, com o deslocamento incluído.",
    how_title: "Como funciona a contratação",
    how_intro: "Tudo pelo site, com o valor fechado antes do pagamento.",
    footer_tagline: "Fotografia e produção audiovisual esportiva.",
    closing_title: "Sua próxima partida merece ser eternizada.",
    closing_subtitle: "Escolha o serviço, informe o local e receba o orçamento na hora.",
  } as Record<string, string>,
  /** Equipe exibida enquanto o banco não está configurado (mesmos dados da migração 0009). */
  team: [
    { id: "kaique", name: "Kaique", role_label: "Fundador, fotografia e vídeo", bio: "Kaique criou a GK Mídias e trabalha com fotografia esportiva e vídeos de melhores momentos, em jogos de campo e de quadra, com foco em conteúdo que valorize quem está jogando.", instagram: null, photo: "/fotos/kaique-lente.jpg", alt: "Kaique, fundador da GK Mídias, segurando uma lente", photo2: "/fotos/kaique-camera.jpg", alt2: "Kaique segurando uma câmera com lente teleobjetiva", caption2: "Em ação" },
    {
      id: "ana-clara",
      name: "Ana Clara",
      role_label: "Equipe GK Mídias",
      bio: "Integrante da equipe GK Mídias, Ana Clara contribui para transformar momentos esportivos em experiências e registros que carregam a identidade da marca.",
      instagram: null,
      photo: "/fotos/ana-clara-lente.jpg",
      alt: "Ana Clara, da equipe GK Mídias, segurando uma lente",
      photo2: "/fotos/ana-clara-gimbal.jpg",
      alt2: "Ana Clara gravando com o celular no estabilizador",
      caption2: "Em ação",
    },
  ],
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
