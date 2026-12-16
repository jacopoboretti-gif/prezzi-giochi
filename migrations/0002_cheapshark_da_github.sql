-- I dati CheapShark arrivano da GitHub Actions (CheapShark non accetta richieste dai Worker).
ALTER TABLE giochi ADD COLUMN pc TEXT;        -- JSON {migliore, minimo} dell'ultimo passaggio
ALTER TABLE giochi ADD COLUMN avvisato TEXT;  -- JSON {stato, prezzo} all'ultimo giro con avvisi
