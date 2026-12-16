-- התחברות עם Google (Google Identity Services, אימות ה-ID token מול tokeninfo)
ALTER TABLE ytm_accounts ADD COLUMN google_sub TEXT;
ALTER TABLE ytm_accounts ADD COLUMN google_email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS ytm_accounts_google_sub ON ytm_accounts(google_sub);
