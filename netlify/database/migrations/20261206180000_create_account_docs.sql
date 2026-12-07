-- One row per account (plus one for the session-signing secret).
-- "version" makes every write conditional, so parallel requests can't overwrite each other.
CREATE TABLE account_docs (
  key TEXT PRIMARY KEY,
  doc JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
