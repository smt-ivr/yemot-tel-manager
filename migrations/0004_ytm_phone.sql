-- טלפון לחשבון. הכניסה היא עם מייל או טלפון (עמודת username נשארת פנימית בלבד)
ALTER TABLE ytm_accounts ADD COLUMN phone TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS ytm_accounts_phone ON ytm_accounts(phone);
