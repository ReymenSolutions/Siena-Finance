-- Apple Pay: the Wallet card name (e.g. «Nu Mastercard Gold», never a card
-- number) picks the account its purchases go to.

BEGIN;

ALTER TABLE shortcut_integrations ADD COLUMN card_accounts jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE transaction_imports ADD COLUMN card_name text CHECK (card_name IS NULL OR length(card_name) <= 80);

COMMIT;
