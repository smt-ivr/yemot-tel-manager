-- מייל, אימות מייל ואיפוס סיסמה, הרשאות מנהל, חסימה וסוג החיבור של כל מערכת
ALTER TABLE ytm_accounts ADD COLUMN email TEXT;
ALTER TABLE ytm_accounts ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ytm_accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'user';
ALTER TABLE ytm_accounts ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE ytm_accounts ADD COLUMN max_systems INTEGER;
ALTER TABLE ytm_accounts ADD COLUMN notes TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS ytm_accounts_email ON ytm_accounts(email COLLATE NOCASE);

-- password = מספר וסיסמה, permanent = טוקן קבוע, temp = טוקן זמני
ALTER TABLE ytm_systems ADD COLUMN auth_type TEXT NOT NULL DEFAULT 'password';

CREATE TABLE IF NOT EXISTS ytm_email_tokens (
    token TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES ytm_accounts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    email TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    used_at TEXT
);
CREATE INDEX IF NOT EXISTS ytm_email_tokens_account ON ytm_email_tokens(account_id);

CREATE TABLE IF NOT EXISTS ytm_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
);

-- חשבונות קיימים עם Google: המייל כבר מאומת
UPDATE ytm_accounts SET email = lower(google_email), email_verified = 1 WHERE google_email IS NOT NULL AND email IS NULL;
-- מערכות שנשמרו בלי סיסמה חוברו עם טוקן
UPDATE ytm_systems SET auth_type = 'temp' WHERE password = '';
