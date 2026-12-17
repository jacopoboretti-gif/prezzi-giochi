-- Classifica voto/prezzo: voto Metacritic (Metascore) dei giochi seguiti, per le card.
-- Per Switch è il Metascore della versione PC (dal gemello Steam). La classifica intera sta in meta ('classifica').
ALTER TABLE giochi ADD COLUMN voto INTEGER;
ALTER TABLE giochi ADD COLUMN voto_preso TEXT;   -- AAAA-MM-GG dell'ultima lettura del voto
