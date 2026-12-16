-- IsThereAnyDeal: id del gioco su ITAD e quando si è aggiornato lo storico per stagione.
ALTER TABLE giochi ADD COLUMN itad_id TEXT;
ALTER TABLE giochi ADD COLUMN stagioni_preso TEXT;   -- AAAA-MM-GG dell'ultimo calcolo di "stagioni"
