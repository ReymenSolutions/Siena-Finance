-- «Registro automático» of Apple Pay purchases: register every one by itself instead of asking to review the unsure ones.

BEGIN;

ALTER TABLE shortcut_integrations ADD COLUMN auto_register boolean NOT NULL DEFAULT false;

COMMIT;
