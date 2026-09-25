-- Notification center: one row per recipient, reusable by any module (budget
-- alerts first). Isolation is two-fold: the workspace policy every ledger table
-- has, plus a recipient policy so members of a shared workspace only ever see
-- their own notifications.
-- The API sets both per transaction, after authorize() succeeded:
--   SELECT set_config('siena.workspace_id', $1, true), set_config('siena.user_id', $2, true);

BEGIN;

CREATE FUNCTION siena_current_user() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('siena.user_id', true), '')::uuid $$;

CREATE TABLE notifications (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  created_by uuid NOT NULL REFERENCES users (id),
  recipient_user_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('BUDGET_THRESHOLD', 'BUDGET_EXCEEDED', 'RECURRING_DUE', 'PAYMENT_OVERDUE', 'SAVINGS_GOAL',
                                     'LARGE_TRANSACTION', 'INVESTMENT', 'NET_WORTH', 'REMINDER', 'SYSTEM')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  message text NOT NULL CHECK (length(message) <= 1000),
  read_at timestamptz,
  related_entity_type text,
  related_entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}',
  dedupe_key text,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, version integer NOT NULL DEFAULT 1,
  deleted_at timestamptz, origin_device_id uuid,
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, recipient_user_id) REFERENCES workspace_members (workspace_id, user_id)
);
-- "Budget X, period P, 75%" is notified at most once per recipient.
CREATE UNIQUE INDEX notifications_dedupe ON notifications (workspace_id, recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX notifications_inbox ON notifications (workspace_id, recipient_user_id, read_at, created_at DESC);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_isolation ON notifications
  USING (workspace_id = siena_current_workspace())
  WITH CHECK (workspace_id = siena_current_workspace());
-- Reading and marking as read: only your own. Producing: for any member of the
-- current workspace (a budget alert caused by one member reaches all of them).
CREATE POLICY recipient_select ON notifications AS RESTRICTIVE FOR SELECT
  USING (recipient_user_id = siena_current_user());
CREATE POLICY recipient_update ON notifications AS RESTRICTIVE FOR UPDATE
  USING (recipient_user_id = siena_current_user());

GRANT SELECT, INSERT, UPDATE ON notifications TO siena_app;
GRANT EXECUTE ON FUNCTION siena_current_user() TO siena_app;

COMMIT;
