-- טוקן קבוע נשמר בנפרד מהטוקן הפעיל: בחידוש חיבור מנסים קודם את הטוקן הקבוע ורק אחר כך את הסיסמה
ALTER TABLE ytm_systems ADD COLUMN perm_token TEXT NOT NULL DEFAULT '';
UPDATE ytm_systems SET perm_token = token WHERE auth_type = 'permanent' AND token != '';
