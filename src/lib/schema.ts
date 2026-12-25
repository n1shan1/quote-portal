/** The tables are the same in SQLite and Postgres. The rules that need triggers are written once for each. */
export type Schema = { tables: string; fileRules: string; postgresRules: string };

/*
 * The rules that must hold whatever the code above does live here, in the database:
 * a sent version can't be changed, an acceptance can't be edited, a quote has one
 * open version, one acceptance and one deposit that counts.
 */
const TABLES = /* sql */ `
CREATE TABLE IF NOT EXISTS workspace (
  id TEXT PRIMARY KEY,
  owner_hash TEXT NOT NULL UNIQUE,
  visitor TEXT NOT NULL,
  created_at TEXT NOT NULL,
  ends_at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS workspace_visitor ON workspace (visitor, created_at);

CREATE TABLE IF NOT EXISTS customer (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspace ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS customer_workspace ON customer (workspace_id);

CREATE TABLE IF NOT EXISTS quote (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspace ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES customer ON DELETE CASCADE,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  star INTEGER NOT NULL DEFAULT 0 CHECK (star IN (0, 1)),
  created_at TEXT NOT NULL,
  closed_at TEXT,
  UNIQUE (workspace_id, number)
) STRICT;
CREATE INDEX IF NOT EXISTS quote_customer ON quote (customer_id);

CREATE TABLE IF NOT EXISTS version (
  id TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL REFERENCES quote ON DELETE CASCADE,
  number INTEGER NOT NULL CHECK (number > 0),
  state TEXT NOT NULL CHECK (state IN ('draft', 'sent', 'replaced', 'accepted')),
  scope TEXT NOT NULL,
  exclusions TEXT NOT NULL,
  deposit_percent INTEGER NOT NULL CHECK (deposit_percent BETWEEN 5 AND 100),
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  UNIQUE (quote_id, number)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS one_draft ON version (quote_id) WHERE state = 'draft';
CREATE UNIQUE INDEX IF NOT EXISTS one_open ON version (quote_id) WHERE state IN ('sent', 'accepted');

CREATE TABLE IF NOT EXISTS line (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES version ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  detail TEXT NOT NULL,
  unit TEXT NOT NULL,
  hundredths INTEGER NOT NULL CHECK (hundredths BETWEEN 1 AND 10000000),
  unit_cents INTEGER NOT NULL CHECK (unit_cents BETWEEN 0 AND 10000000),
  optional INTEGER NOT NULL CHECK (optional IN (0, 1)),
  UNIQUE (version_id, position)
) STRICT;

CREATE TABLE IF NOT EXISTS choice (
  version_id TEXT NOT NULL REFERENCES version ON DELETE CASCADE,
  line_id TEXT NOT NULL REFERENCES line ON DELETE CASCADE,
  PRIMARY KEY (version_id, line_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS choice_line ON choice (line_id);

CREATE TABLE IF NOT EXISTS link (
  id TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL REFERENCES quote ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  stopped_at TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS link_quote ON link (quote_id);

CREATE TABLE IF NOT EXISTS acceptance (
  id TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL UNIQUE REFERENCES quote ON DELETE CASCADE,
  version_id TEXT NOT NULL UNIQUE REFERENCES version ON DELETE CASCADE,
  name TEXT NOT NULL,
  consent TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  total_cents INTEGER NOT NULL CHECK (total_cents > 0),
  deposit_cents INTEGER NOT NULL CHECK (deposit_cents > 0 AND deposit_cents <= total_cents),
  record TEXT NOT NULL,
  fingerprint TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS payment (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  quote_id TEXT NOT NULL REFERENCES quote ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'processing', 'paid', 'failed', 'expired')),
  extra INTEGER NOT NULL DEFAULT 0 CHECK (extra IN (0, 1)),
  provider TEXT NOT NULL CHECK (provider IN ('simulated', 'stripe')),
  session_id TEXT UNIQUE,
  session_url TEXT,
  session_ends_at TEXT,
  charge_ref TEXT UNIQUE,
  failure TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS payment_quote ON payment (quote_id);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_payment ON payment (quote_id) WHERE status IN ('open', 'processing');
CREATE UNIQUE INDEX IF NOT EXISTS one_deposit ON payment (quote_id) WHERE status = 'paid' AND extra = 0;

CREATE TABLE IF NOT EXISTS refund (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payment (id) ON DELETE CASCADE,
  provider_id TEXT UNIQUE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
  created_at TEXT NOT NULL,
  settled_at TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS refund_payment ON refund (payment_id);

CREATE TABLE IF NOT EXISTS payment_event (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  outcome TEXT NOT NULL,
  received_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS job (
  quote_id TEXT PRIMARY KEY REFERENCES quote ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('ready', 'scheduled', 'cancelled')),
  starts_on TEXT,
  created_at TEXT NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS message (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  quote_id TEXT NOT NULL REFERENCES quote ON DELETE CASCADE,
  sender TEXT NOT NULL CHECK (sender IN ('customer', 'owner')),
  kind TEXT NOT NULL CHECK (kind IN ('question', 'change', 'answer')),
  body TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS message_quote ON message (quote_id, at);

CREATE TABLE IF NOT EXISTS outbox (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  quote_id TEXT NOT NULL REFERENCES quote ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('quote', 'reminder', 'answer', 'receipt', 'refund')),
  body TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS outbox_quote ON outbox (quote_id, at);

CREATE TABLE IF NOT EXISTS activity (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL REFERENCES workspace ON DELETE CASCADE,
  quote_id TEXT NOT NULL REFERENCES quote ON DELETE CASCADE,
  kind TEXT NOT NULL,
  actor TEXT NOT NULL CHECK (actor IN ('customer', 'owner', 'payments')),
  detail TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS activity_quote ON activity (quote_id, seq);
CREATE INDEX IF NOT EXISTS activity_workspace ON activity (workspace_id, seq);
`;

const FILE_RULES = /* sql */ `
-- A version is open for changes only while it is a draft.
CREATE TRIGGER IF NOT EXISTS version_locked BEFORE UPDATE OF quote_id, number, scope, exclusions, deposit_percent, ends_at, created_at ON version
  WHEN old.state <> 'draft' BEGIN SELECT RAISE(ABORT, 'locked: this version was sent'); END;
CREATE TRIGGER IF NOT EXISTS version_steps BEFORE UPDATE OF state ON version
  WHEN NOT ((old.state = 'draft' AND new.state = 'sent') OR (old.state = 'sent' AND new.state IN ('replaced', 'accepted')))
  BEGIN SELECT RAISE(ABORT, 'locked: this version is finished'); END;
CREATE TRIGGER IF NOT EXISTS line_added BEFORE INSERT ON line
  WHEN (SELECT state FROM version WHERE id = new.version_id) <> 'draft' BEGIN SELECT RAISE(ABORT, 'locked: this version was sent'); END;
CREATE TRIGGER IF NOT EXISTS line_changed BEFORE UPDATE ON line
  WHEN (SELECT state FROM version WHERE id = old.version_id) <> 'draft' BEGIN SELECT RAISE(ABORT, 'locked: this version was sent'); END;
-- While a whole workspace is deleted, its version is already gone and the lookup finds nothing.
CREATE TRIGGER IF NOT EXISTS line_removed BEFORE DELETE ON line
  WHEN (SELECT state FROM version WHERE id = old.version_id) <> 'draft' BEGIN SELECT RAISE(ABORT, 'locked: this version was sent'); END;
CREATE TRIGGER IF NOT EXISTS choice_added BEFORE INSERT ON choice
  WHEN (SELECT state FROM version WHERE id = new.version_id) <> 'sent' BEGIN SELECT RAISE(ABORT, 'locked: this version takes no choices'); END;
CREATE TRIGGER IF NOT EXISTS choice_removed BEFORE DELETE ON choice
  WHEN (SELECT state FROM version WHERE id = old.version_id) <> 'sent' BEGIN SELECT RAISE(ABORT, 'locked: this version takes no choices'); END;
CREATE TRIGGER IF NOT EXISTS acceptance_locked BEFORE UPDATE ON acceptance BEGIN SELECT RAISE(ABORT, 'locked: an acceptance never changes'); END;
CREATE TRIGGER IF NOT EXISTS acceptance_kept BEFORE DELETE ON acceptance
  WHEN EXISTS (SELECT 1 FROM version WHERE id = old.version_id) AND EXISTS (SELECT 1 FROM quote WHERE id = old.quote_id)
  BEGIN SELECT RAISE(ABORT, 'locked: an acceptance is never deleted'); END;
`;

const POSTGRES_RULES = /* sql */ `
CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'locked: %', TG_ARGV[0]; END $$;

-- A version is open for changes only while it is a draft.
CREATE TRIGGER version_locked BEFORE UPDATE OF quote_id, number, scope, exclusions, deposit_percent, ends_at, created_at ON version
  FOR EACH ROW WHEN (old.state <> 'draft') EXECUTE FUNCTION refuse('this version was sent');
CREATE TRIGGER version_steps BEFORE UPDATE OF state ON version
  FOR EACH ROW WHEN (NOT ((old.state = 'draft' AND new.state = 'sent') OR (old.state = 'sent' AND new.state IN ('replaced', 'accepted'))))
  EXECUTE FUNCTION refuse('this version is finished');

-- While a whole workspace is deleted, its version is already gone and the lookup finds nothing.
CREATE FUNCTION needs_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE one record;
BEGIN
  IF TG_OP = 'INSERT' THEN one := new; ELSE one := old; END IF;
  IF (SELECT state FROM version WHERE id = one.version_id) <> TG_ARGV[0] THEN RAISE EXCEPTION 'locked: %', TG_ARGV[1]; END IF;
  IF TG_OP = 'DELETE' THEN RETURN old; END IF;
  RETURN new;
END $$;
CREATE TRIGGER line_locked BEFORE INSERT OR UPDATE OR DELETE ON line FOR EACH ROW EXECUTE FUNCTION needs_state('draft', 'this version was sent');
CREATE TRIGGER choice_locked BEFORE INSERT OR DELETE ON choice FOR EACH ROW EXECUTE FUNCTION needs_state('sent', 'this version takes no choices');

CREATE TRIGGER acceptance_locked BEFORE UPDATE ON acceptance FOR EACH ROW EXECUTE FUNCTION refuse('an acceptance never changes');
CREATE FUNCTION keep_acceptance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM version WHERE id = old.version_id) AND EXISTS (SELECT 1 FROM quote WHERE id = old.quote_id) THEN RAISE EXCEPTION 'locked: an acceptance is never deleted'; END IF;
  RETURN old;
END $$;
CREATE TRIGGER acceptance_kept BEFORE DELETE ON acceptance FOR EACH ROW EXECUTE FUNCTION keep_acceptance();
`;

export const SCHEMA: Schema = { tables: TABLES, fileRules: FILE_RULES, postgresRules: POSTGRES_RULES };
