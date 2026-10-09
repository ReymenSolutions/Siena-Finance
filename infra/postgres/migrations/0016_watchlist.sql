-- «Acciones a monitorear»: stocks followed with a price to buy or sell at, as a JSON list.

BEGIN;

ALTER TABLE workspace_settings ADD COLUMN watchlist jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
