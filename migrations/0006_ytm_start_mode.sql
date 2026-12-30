-- מה קורה בכניסה לאתר: 'last' - נכנסים למערכת האחרונה, 'ask' - תמיד בוחרים מערכת
ALTER TABLE ytm_accounts ADD COLUMN start_mode TEXT NOT NULL DEFAULT 'last';
