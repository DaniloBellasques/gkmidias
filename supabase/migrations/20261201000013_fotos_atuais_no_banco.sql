-- GK Mídias — fotos atuais do site passam a existir no banco (02/12/2026). Só acrescenta.
-- Antes: a primeira foto enviada pelo GK Studio para o portfólio (ou para a abertura) tirava do site,
-- de uma vez, todas as fotos que estavam lá. Agora as fotos atuais aparecem no Studio, onde o Kaique
-- mantém, tira ou acrescenta. Os arquivos continuam na pasta /fotos do site.
-- Autorização de imagem das fotos do portfólio confirmada pelo Danilo em 02/12/2026.

-- portfólio (só se o Studio ainda não tiver nenhuma foto no portfólio)
do $$
begin
  if exists (select 1 from public.media_assets where in_portfolio) then return; end if;
  insert into public.media_assets (kind, storage_path, width, height, alt, caption, sport, event_label, featured, sort, is_public, in_portfolio)
  select 'photo', v.p, v.w, v.h, v.alt, v.caption, v.sport, v.ev, v.featured, v.sort, true, true from (values
  ('/fotos/arte-palmeiras-vasco.jpg', 1080, 1950, 'Flyer do jogo Palmeiras x Vasco pela Copinha 2026, 27/11 às 18h no Canindé, com atleta do Palmeiras', 'Flyer de jogo: Palmeiras x Vasco', 'Artes', 'Copinha 2026', true, 1),
  ('/fotos/jogo-goleiro.jpg', 448, 599, 'Goleiro de futsal em posição de defesa, de uniforme vermelho, diante da rede', 'Matchday no futsal', 'Futsal', null, true, 2),
  ('/fotos/jogo-beach-tennis.jpg', 448, 599, 'Atleta de beach tennis no momento do saque, na areia', 'Beach tennis na areia', 'Beach tennis', null, true, 3),
  ('/fotos/arte-santos-sao-paulo.jpg', 1080, 1950, 'Flyer do jogo Santos x São Paulo, 29/11 às 18h30 no Ginásio Jabaquara, com atleta de uniforme do São Paulo', 'Flyer de jogo: Santos x São Paulo', 'Artes', 'Santos x São Paulo', true, 4),
  ('/fotos/jogo-futsal.jpg', 448, 599, 'Jogador de futsal conduzindo a bola em quadra', 'Condução e drible', 'Futsal', null, false, 5),
  ('/fotos/jogo-premiacao.jpg', 448, 461, 'Atletas reunidos na premiação de um campeonato', 'Premiação de campeonato', 'Eventos', null, false, 6),
  ('/fotos/arte-parceria.jpg', 597, 599, 'Arte de anúncio de parceria entre a GK Mídias e uma liga', 'Arte de parceria', 'Artes', null, false, 7),
  ('/fotos/ig-foto-futsal-quadra.jpg', 480, 640, 'Antes do lance', 'Antes do lance', 'Futsal', null, true, 8),
  ('/fotos/ig-arte-pedro-brandao.jpg', 518, 640, 'Arte de atleta: Pedro Brandão', 'Arte de atleta: Pedro Brandão', 'Artes', null, true, 9),
  ('/fotos/ig-foto-equipe-banco.jpg', 480, 640, 'Equipe na arquibancada', 'Equipe na arquibancada', 'Futsal', null, true, 10),
  ('/fotos/ig-arte-bienvenido.jpg', 512, 640, 'Arte de anúncio: Bienvenido', 'Arte de anúncio: Bienvenido', 'Artes', null, true, 11),
  ('/fotos/ig-foto-beira-do-campo.jpg', 480, 640, 'À beira do campo', 'À beira do campo', 'Futebol', null, true, 12),
  ('/fotos/ig-arte-boas-vindas-puma.jpg', 518, 640, 'Arte de boas-vindas: Puma', 'Arte de boas-vindas: Puma', 'Artes', null, false, 13),
  ('/fotos/ig-arte-elenco.jpg', 512, 640, 'Arte de elenco', 'Arte de elenco', 'Artes', null, false, 14)
  ) as v (p, w, h, alt, caption, sport, ev, featured, sort)
  on conflict (storage_path) do update set in_portfolio = true, is_public = true;
end $$;

-- abertura (só se o Studio ainda não tiver nenhuma foto de abertura)
do $$
begin
  if exists (select 1 from public.hero_slides) then return; end if;
  insert into public.media_assets (kind, storage_path, width, height, alt, is_public)
  select 'photo', v.p, v.w, v.h, v.alt, true from (values
  ('/fotos/kaique-camera.jpg', 1706, 2560, 'Kaique, fundador da GK Mídias', 'Atrás de cada lance.', 0.5, 0.3, 1),
  ('/fotos/ana-clara-gimbal.jpg', 1707, 2560, 'Ana Clara, equipe GK Mídias', 'Do aquecimento à comemoração.', 0.5, 0.3, 2),
  ('/fotos/kaique-medalhas.jpg', 1706, 2560, 'Kaique, fundador da GK Mídias', 'Mais de 200 jogos cobertos.', 0.5, 0.28, 3)
  ) as v (p, w, h, alt, headline, fx, fy, sort)
  on conflict (storage_path) do nothing;
  insert into public.hero_slides (media_id, headline, subline, focal_x, focal_y, sort)
  select m.id, v.headline, v.alt, v.fx, v.fy, v.sort from (values
  ('/fotos/kaique-camera.jpg', 1706, 2560, 'Kaique, fundador da GK Mídias', 'Atrás de cada lance.', 0.5, 0.3, 1),
  ('/fotos/ana-clara-gimbal.jpg', 1707, 2560, 'Ana Clara, equipe GK Mídias', 'Do aquecimento à comemoração.', 0.5, 0.3, 2),
  ('/fotos/kaique-medalhas.jpg', 1706, 2560, 'Kaique, fundador da GK Mídias', 'Mais de 200 jogos cobertos.', 0.5, 0.28, 3)
  ) as v (p, w, h, alt, headline, fx, fy, sort)
  join public.media_assets m on m.storage_path = v.p;
end $$;
