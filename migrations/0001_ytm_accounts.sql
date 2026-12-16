-- חשבונות האתר, החיבורים שלהם והמערכות השמורות לכל חשבון (מסד yemot-pay)
-- הסיסמאות נשמרות כטקסט גלוי, לפי בקשת בעל המערכת.

CREATE TABLE IF NOT EXISTS ytm_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    failed_logins INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    last_login_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ytm_sessions (
    token TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES ytm_accounts(id) ON DELETE CASCADE,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ytm_sessions_account ON ytm_sessions(account_id);

CREATE TABLE IF NOT EXISTS ytm_systems (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES ytm_accounts(id) ON DELETE CASCADE,
    system_number TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    password TEXT NOT NULL DEFAULT '',
    token TEXT NOT NULL DEFAULT '',
    token_status TEXT NOT NULL DEFAULT 'ok',
    sort_order INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (account_id, system_number)
);
CREATE INDEX IF NOT EXISTS ytm_systems_account ON ytm_systems(account_id);
