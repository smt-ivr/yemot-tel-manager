// API של חשבונות האתר והמערכות השמורות (מסד D1: yemot-pay, טבלאות ytm_*)
//
// ללא הזדהות
//   GET    /api/config                                       -> {googleClientId, registrationOpen}
//   POST   /api/register        {displayName, email, phone, password} -> {needVerify} או {session}
//   POST   /api/login           {login (מייל או טלפון), password}  -> {session}  | 403 code=unverified/blocked
//   POST   /api/google          {credential}  כניסה לחשבון שהמייל שלו זהה למייל ב-Google -> {session}
//   POST   /api/verify          {token}   אימות מייל מהקישור    -> {session}
//   POST   /api/resend-verify   {login, password}
//   POST   /api/forgot          {email}   שליחת קישור איפוס
//   POST   /api/reset           {token, password}               -> {session}
//   POST   /api/key             {key}     כניסה בקישור ישיר     -> {session}
//
// חשבון מחובר (Authorization: Bearer <session>)
//   GET    /api/me                                    -> {account, systems}
//   GET/POST/DELETE /api/login-link   קישור כניסה ישיר לחשבון: מצב / יצירה (מחליף קודם) / ביטול
//   POST   /api/logout | /api/profile {displayName, phone} | /api/email {email} | /api/password {current?, password}
//   PUT    /api/systems                 {number, name?, password?, token?}   (נקרא אחרי התחברות באתר)
//   POST   /api/systems/add             {number, password, name?}  או  {token, name?}
//   DELETE /api/systems/:number
//   POST   /api/systems/:number/(relogin|used|expired|password|name|token|site-login)
//
// מנהל (role=admin)
//   GET    /api/admin/stats | /api/admin/users?q= | /api/admin/users/:id
//   POST   /api/admin/users               {displayName, email, phone, password, role, sendWelcome}
//   PATCH  /api/admin/users/:id           {displayName, email, emailVerified, role, status, password, maxSystems, notes}
//   DELETE /api/admin/users/:id
//   POST   /api/admin/users/:id/(logout-all|send-reset|send-verify|impersonate)
//   DELETE /api/admin/users/:id/systems/:number
//   GET/PUT /api/admin/settings

import { sendMail, verifyMail, resetMail, welcomeMail, validEmail, normalizeEmail, mailConfig } from './mail.js';
import { smtPass } from './smt-pass.js';

const YEMOT_API = 'https://www.call2all.co.il/ym/api';
const SESSION_DAYS = 60;
const MAX_FAILED = 10;
const LOCK_MINUTES = 15;
const DEFAULT_MAX_SYSTEMS = 200;

const SETTINGS = {
    registration_open: '1',   // אפשר לפתוח חשבון חדש מהאתר
    require_verify: '1',      // חשבון חדש צריך אימות מייל לפני כניסה
    mail_from: '',            // ריק = MAIL_FROM של הוורקר
    default_max_systems: String(DEFAULT_MAX_SYSTEMS),
};

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
}
const fail = (message, status = 400, extra) => json({ ok: false, message, ...extra }, status);

function randomToken() {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

function sqlDate(d) { return d.toISOString().replace('T', ' ').slice(0, 19); }
const parseSql = s => Date.parse(String(s).replace(' ', 'T') + 'Z');

async function readBody(request) {
    try { return await request.json(); } catch (e) { return {}; }
}

function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function pass(v) { return typeof v === 'string' ? v.slice(0, 200) : ''; }

function siteUrl(request) {
    const u = new URL(request.url);
    return u.origin + (u.pathname.startsWith('/yemot/') ? '/yemot/' : '/');
}

async function getSettings(env) {
    const out = { ...SETTINGS };
    try {
        const { results } = await env.DB.prepare('SELECT key, value FROM ytm_settings').all();
        for (const r of results) if (r.key in SETTINGS) out[r.key] = r.value;
    } catch (e) { /* ignore */ }
    return out;
}

function publicAccount(a) {
    return {
        id: a.id, displayName: a.display_name, phone: a.phone || null,
        email: a.email || null, emailVerified: !!a.email_verified,
        googleEmail: a.google_email || null, hasPassword: !!a.password,
        role: a.role || 'user', status: a.status || 'active',
        startMode: a.start_mode === 'ask' ? 'ask' : 'last',
    };
}

function publicSystem(s) {
    return {
        number: s.system_number,
        name: s.name,
        token: s.token,
        tokenStatus: s.token_status,
        hasPassword: !!s.password,
        hasPermToken: !!s.perm_token,
        permTokenTail: s.perm_token ? String(s.perm_token).slice(-4) : null,
        permToken: s.perm_token || '',
        authType: s.perm_token ? 'permanent' : (s.auth_type === 'permanent' ? 'temp' : (s.auth_type || (s.password ? 'password' : 'temp'))),
        lastUsedAt: s.last_used_at,
    };
}

// אימות ID token של Google (כמו בפרויקטים otp ו-asifa)
async function verifyGoogle(env, credential) {
    if (!env.GOOGLE_CLIENT_ID) return { error: 'הכניסה עם Google אינה זמינה' };
    if (!credential || typeof credential !== 'string' || credential.length > 4096) return { error: 'חסר אסימון Google' };
    const fromSmt = await smtPass(credential, 'yemot', env.GOOGLE_CLIENT_ID);
    if (fromSmt) return { smt: true, sub: null, email: fromSmt.email.toLowerCase(), name: fromSmt.name };
    const res = await fetch(`${env.GOOGLE_TOKENINFO || 'https://oauth2.googleapis.com/tokeninfo'}?id_token=${encodeURIComponent(credential)}`);
    const g = res.ok ? await res.json().catch(() => null) : null;
    if (!g || !g.sub || !g.email || g.aud !== env.GOOGLE_CLIENT_ID || String(g.email_verified) !== 'true' || Number(g.exp) * 1000 < Date.now()) {
        return { error: 'האימות מול Google נכשל. נסו שוב' };
    }
    return { sub: String(g.sub), email: String(g.email).toLowerCase(), name: g.name || '' };
}

async function createSession(env, accountId, request) {
    const token = randomToken();
    const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
    await env.DB.prepare('INSERT INTO ytm_sessions (token, account_id, user_agent, expires_at) VALUES (?, ?, ?, ?)')
        .bind(token, accountId, (request.headers.get('User-Agent') || '').slice(0, 300), sqlDate(expires)).run();
    return token;
}

async function authenticate(request, env) {
    const h = request.headers.get('Authorization') || '';
    const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    if (!token) return null;
    const row = await env.DB.prepare(
        `SELECT a.*, s.token AS session_token, s.last_seen_at AS session_seen FROM ytm_sessions s
         JOIN ytm_accounts a ON a.id = s.account_id
         WHERE s.token = ? AND s.expires_at > datetime('now')`
    ).bind(token).first();
    if (!row || row.status === 'blocked') return null;
    // הארכת תוקף החיבור (פעם בשעה לכל היותר)
    if (!row.session_seen || Date.now() - parseSql(row.session_seen) > 3600000) {
        const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
        await env.DB.prepare(`UPDATE ytm_sessions SET last_seen_at = datetime('now'), expires_at = ? WHERE token = ?`)
            .bind(sqlDate(expires), token).run();
    }
    return row;
}

async function listSystems(env, accountId) {
    const { results } = await env.DB.prepare(
        'SELECT * FROM ytm_systems WHERE account_id = ? ORDER BY sort_order, id'
    ).bind(accountId).all();
    return results.map(publicSystem);
}

// ---------- ימות ----------
const yemotBase = env => env.YEMOT_API || YEMOT_API;

async function yemotCall(env, method, params) {
    try {
        const res = await fetch(`${yemotBase(env)}/${method}?${new URLSearchParams(params)}`);
        return await res.json();
    } catch (e) { return { responseStatus: 'EXCEPTION', message: 'אין תקשורת עם ימות' }; }
}

async function yemotLogin(env, number, password) {
    const data = await yemotCall(env, 'Login', { username: number, password });
    if (data.responseStatus === 'OK' && data.token) return { token: data.token };
    return { error: data.message || 'ההתחברות לימות נכשלה' };
}

async function yemotSystemName(env, token) {
    const d = await yemotCall(env, 'GetCustomerData', { token });
    return d.responseStatus === 'OK' ? String(d.name || '').slice(0, 120) : '';
}

// האם הטוקן עדיין עובד בימות
async function tokenAlive(env, token) {
    try { return (await yemotCall(env, 'GetCustomerData', { token })).responseStatus === 'OK'; } catch (e) { return false; }
}

const isPermanentReason = r => r === 'IS_CUSTOMER_AUTH_TOKEN' || r === 'SPECIAL_VALID_TOKEN';

// בדיקת טוקן: למי הוא שייך, ואם הוא טוקן קבוע (מפתח גישה קבוע) או זמני
async function yemotInspectToken(env, token) {
    const d = await yemotCall(env, 'GetCustomerData', { token });
    if (d.responseStatus !== 'OK') return { error: d.message === 'session is inactive' ? 'הטוקן לא בתוקף' : (d.message || 'הטוקן לא תקין') };
    const m = await yemotCall(env, 'MFASession', { token, action: 'isPass' });
    return {
        number: String(d.mainDid || d.username || String(token).split(':')[0]).slice(0, 30),
        name: String(d.name || '').slice(0, 120),
        authType: isPermanentReason(m.passReason) ? 'permanent' : 'temp',
    };
}

// ---------- מיילים ----------
async function issueEmailToken(env, accountId, kind, email, hours) {
    const recent = await env.DB.prepare(
        `SELECT COUNT(*) AS c FROM ytm_email_tokens WHERE account_id = ? AND kind = ? AND created_at > datetime('now', '-1 hour')`
    ).bind(accountId, kind).first();
    if (recent.c >= 5) return { error: 'נשלחו יותר מדי מיילים. נסו שוב בעוד שעה' };
    const token = randomToken();
    await env.DB.prepare('INSERT INTO ytm_email_tokens (token, account_id, kind, email, expires_at) VALUES (?, ?, ?, ?, ?)')
        .bind(token, accountId, kind, email, sqlDate(new Date(Date.now() + hours * 3600000))).run();
    return { token };
}

async function useEmailToken(env, token, kind) {
    if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return null;
    const row = await env.DB.prepare(
        `SELECT * FROM ytm_email_tokens WHERE token = ? AND kind = ? AND used_at IS NULL AND expires_at > datetime('now')`
    ).bind(token, kind).first();
    if (!row) return null;
    await env.DB.prepare(`UPDATE ytm_email_tokens SET used_at = datetime('now') WHERE token = ?`).bind(token).run();
    return row;
}

async function siteFor(env, request) {
    const cfg = await mailConfig(env);
    return cfg.siteOverride || siteUrl(request);
}

async function sendVerify(env, request, acc, email) {
    const t = await issueEmailToken(env, acc.id, 'verify', email, 48);
    if (t.error) return t;
    return sendMail(env, verifyMail(await siteFor(env, request), { name: acc.display_name, email, token: t.token }));
}

async function sendReset(env, request, acc) {
    const t = await issueEmailToken(env, acc.id, 'reset', acc.email, 1);
    if (t.error) return t;
    return sendMail(env, resetMail(await siteFor(env, request), { name: acc.display_name, email: acc.email, token: t.token }));
}

async function emailTaken(env, email, exceptId = 0) {
    return !!(await env.DB.prepare('SELECT id FROM ytm_accounts WHERE email = ? COLLATE NOCASE AND id != ?').bind(email, exceptId).first());
}

// טלפון: ספרות בלבד, +972 הופך ל-0. מספר ישראלי של 9-10 ספרות
export function normalizePhone(v) {
    let d = String(v || '').replace(/[^\d+]/g, '');
    if (d.startsWith('+972')) d = '0' + d.slice(4);
    else if (d.startsWith('972') && d.length >= 11) d = '0' + d.slice(3);
    d = d.replace(/\D/g, '');
    return /^0\d{8,9}$/.test(d) ? d : null;
}

async function phoneTaken(env, phone, exceptId = 0) {
    return !!(await env.DB.prepare('SELECT id FROM ytm_accounts WHERE phone = ? AND id != ?').bind(phone, exceptId).first());
}

// מציאת חשבון לפי מייל או טלפון (וחשבונות ישנים בלי מייל - לפי שם המשתמש הפנימי)
async function findAccount(env, login) {
    login = String(login || '').trim();
    if (!login) return null;
    if (login.includes('@')) return env.DB.prepare('SELECT * FROM ytm_accounts WHERE email = ? COLLATE NOCASE').bind(login).first();
    const phone = normalizePhone(login);
    if (phone) {
        const a = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE phone = ?').bind(phone).first();
        if (a) return a;
    }
    return env.DB.prepare('SELECT * FROM ytm_accounts WHERE username = ? AND email IS NULL').bind(login).first();
}

// שם משתמש פנימי ייחודי (לא מוצג ולא משמש לכניסה)
async function internalUsername(env, base) {
    const taken = await env.DB.prepare('SELECT id FROM ytm_accounts WHERE username = ?').bind(base).first();
    return taken ? base + '#' + randomToken().slice(0, 6) : base;
}

function validName(n) { return n.length >= 2 ? null : 'יש להזין שם (לפחות 2 תווים)'; }

async function maxSystemsFor(env, acc) {
    if (acc.max_systems != null) return acc.max_systems;
    const s = await getSettings(env);
    return Number(s.default_max_systems) || DEFAULT_MAX_SYSTEMS;
}

async function upsertSystem(env, acc, { number, name, password, token, authType, permToken }) {
    const count = await env.DB.prepare('SELECT COUNT(*) AS c FROM ytm_systems WHERE account_id = ?').bind(acc.id).first();
    const exists = await env.DB.prepare('SELECT id FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(acc.id, number).first();
    if (!exists && count.c >= await maxSystemsFor(env, acc)) return { error: 'הגעת למספר המערכות המרבי בחשבון' };
    await env.DB.prepare(
        `INSERT INTO ytm_systems (account_id, system_number, name, password, token, token_status, auth_type, sort_order, last_used_at, perm_token)
         VALUES (?1, ?2, COALESCE(?3, ''), COALESCE(?4, ''), COALESCE(?5, ''), 'ok', COALESCE(?6, 'temp'), ?7, datetime('now'), COALESCE(?8, ''))
         ON CONFLICT (account_id, system_number) DO UPDATE SET
            name = CASE WHEN ?3 IS NOT NULL AND ?3 != '' THEN ?3 ELSE name END,
            password = COALESCE(NULLIF(?4, ''), password),
            token = COALESCE(?5, token),
            token_status = CASE WHEN ?5 IS NOT NULL AND ?5 != '' THEN 'ok' ELSE token_status END,
            auth_type = COALESCE(?6, auth_type),
            perm_token = COALESCE(NULLIF(?8, ''), perm_token),
            updated_at = datetime('now')`
    ).bind(acc.id, number, name, password, token, authType, count.c, permToken || null).run();
    return { row: await env.DB.prepare('SELECT * FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(acc.id, number).first() };
}

// =====================================================================
export async function handleApi(request, env, path) {
    if (!env.DB) return fail('מסד הנתונים לא מחובר', 500);
    const method = request.method;

    // ---------- ללא הזדהות ----------
    if (path === '/api/config' && method === 'GET') {
        const s = await getSettings(env);
        return json({ ok: true, googleClientId: env.GOOGLE_CLIENT_ID || null, registrationOpen: s.registration_open === '1' });
    }

    if (path === '/api/google' && method === 'POST') {
        const g = await verifyGoogle(env, (await readBody(request)).credential);
        if (g.error) return fail(g.error, 401);
        // הכניסה עם Google לפי המייל של החשבון בלבד
        let acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE email = ? COLLATE NOCASE').bind(g.email).first();
        if (!acc) {
            if (g.smt) return fail('אין חשבון עם המייל ' + g.email, 403);
            const s = await getSettings(env);
            if (s.registration_open !== '1') return fail('אין חשבון עם המייל ' + g.email + ', ופתיחת חשבונות חדשים סגורה כרגע', 403);
            const username = await internalUsername(env, g.email);
            const r = await env.DB.prepare(
                `INSERT INTO ytm_accounts (username, password, display_name, google_sub, google_email, email, email_verified) VALUES (?, '', ?, ?, ?, ?, 1)`
            ).bind(username, g.name.slice(0, 80), g.sub, g.email, g.email).run();
            acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE id = ?').bind(r.meta.last_row_id).first();
        }
        if (acc.status === 'blocked') return fail('החשבון חסום. לפרטים פנו למנהל האתר', 403, { code: 'blocked' });
        // Google אימת את הכתובת
        await env.DB.prepare(`UPDATE ytm_accounts SET google_email = COALESCE(?, google_email), google_sub = COALESCE(?, google_sub), email_verified = 1, failed_logins = 0, last_login_at = datetime('now') WHERE id = ?`)
            .bind(g.smt ? null : g.email, g.sub, acc.id).run();
        const session = await createSession(env, acc.id, request);
        return json({ ok: true, session, account: publicAccount({ ...acc, google_email: g.smt ? acc.google_email : g.email }) });
    }

    if (path === '/api/register' && method === 'POST') {
        const s = await getSettings(env);
        if (s.registration_open !== '1') return fail('פתיחת חשבונות חדשים סגורה כרגע', 403);
        const b = await readBody(request);
        const email = normalizeEmail(b.email).slice(0, 200);
        const phone = normalizePhone(b.phone);
        const password = pass(b.password);
        const displayName = str(b.displayName, 80);
        const badName = validName(displayName);
        if (badName) return fail(badName);
        if (!validEmail(email)) return fail('יש להזין כתובת מייל תקינה');
        if (!phone) return fail('יש להזין מספר טלפון תקין');
        if (password.length < 4) return fail('הסיסמה צריכה להכיל לפחות 4 תווים');
        if (await emailTaken(env, email)) return fail('כבר קיים חשבון עם המייל הזה. אפשר להתחבר או לאפס סיסמה', 409);
        if (await phoneTaken(env, phone)) return fail('כבר קיים חשבון עם מספר הטלפון הזה. אפשר להתחבר או לאפס סיסמה', 409);
        const username = await internalUsername(env, email);
        const needVerify = s.require_verify === '1';
        const r = await env.DB.prepare(
            `INSERT INTO ytm_accounts (username, password, display_name, email, phone, email_verified, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ${needVerify ? 'NULL' : "datetime('now')"})`
        ).bind(username, password, displayName, email, phone, needVerify ? 0 : 1).run();
        const acc = { id: r.meta.last_row_id, username, display_name: displayName, email, phone, email_verified: needVerify ? 0 : 1, password };
        if (needVerify) {
            const m = await sendVerify(env, request, acc, email);
            return json({ ok: true, needVerify: true, email, mailError: m.error || null });
        }
        const session = await createSession(env, acc.id, request);
        return json({ ok: true, session, account: publicAccount(acc) });
    }

    if (path === '/api/login' && method === 'POST') {
        const b = await readBody(request);
        const password = typeof b.password === 'string' ? b.password : '';
        const acc = await findAccount(env, str(b.login || b.username, 200));
        if (!acc) return fail('מייל/טלפון או סיסמה שגויים', 401);
        if (acc.locked_until && parseSql(acc.locked_until) > Date.now()) {
            return fail(`החשבון ננעל זמנית בגלל ניסיונות כושלים. נסה שוב בעוד ${LOCK_MINUTES} דקות`, 429);
        }
        if (!acc.password || acc.password !== password) {
            const failed = acc.failed_logins + 1;
            const lock = failed >= MAX_FAILED ? sqlDate(new Date(Date.now() + LOCK_MINUTES * 60000)) : null;
            await env.DB.prepare('UPDATE ytm_accounts SET failed_logins = ?, locked_until = ? WHERE id = ?')
                .bind(lock ? 0 : failed, lock, acc.id).run();
            return fail('מייל/טלפון או סיסמה שגויים', 401);
        }
        if (acc.status === 'blocked') return fail('החשבון חסום. לפרטים פנו למנהל האתר', 403, { code: 'blocked' });
        if (acc.email && !acc.email_verified && (await getSettings(env)).require_verify === '1') {
            return fail('יש לאמת את כתובת המייל לפני הכניסה. חפשו את המייל ששלחנו ל-' + acc.email, 403, { code: 'unverified', email: acc.email });
        }
        await env.DB.prepare(`UPDATE ytm_accounts SET failed_logins = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`)
            .bind(acc.id).run();
        const session = await createSession(env, acc.id, request);
        return json({ ok: true, session, account: publicAccount(acc) });
    }

    if (path === '/api/resend-verify' && method === 'POST') {
        const b = await readBody(request);
        const acc = await findAccount(env, str(b.login || b.username, 200));
        if (!acc || !acc.password || acc.password !== b.password) return fail('מייל/טלפון או סיסמה שגויים', 401);
        if (!acc.email) return fail('לחשבון אין כתובת מייל');
        if (acc.email_verified) return json({ ok: true, already: true });
        const m = await sendVerify(env, request, acc, acc.email);
        if (m.error) return fail(m.error, 502);
        return json({ ok: true, email: acc.email });
    }

    if (path === '/api/verify' && method === 'POST') {
        const t = await useEmailToken(env, (await readBody(request)).token, 'verify');
        if (!t) return fail('הקישור לא תקף או שכבר נעשה בו שימוש', 410);
        const acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE id = ?').bind(t.account_id).first();
        if (!acc) return fail('החשבון לא נמצא', 404);
        if (await emailTaken(env, t.email, acc.id)) return fail('כתובת המייל כבר שייכת לחשבון אחר', 409);
        await env.DB.prepare(`UPDATE ytm_accounts SET email = ?, email_verified = 1, last_login_at = datetime('now') WHERE id = ?`).bind(t.email, acc.id).run();
        if (acc.status === 'blocked') return json({ ok: true, verified: true });
        const session = await createSession(env, acc.id, request);
        return json({ ok: true, verified: true, session, email: t.email });
    }

    if (path === '/api/forgot' && method === 'POST') {
        const q = str((await readBody(request)).email, 200);
        if (!q) return fail('יש להזין מייל או טלפון');
        const acc = await findAccount(env, q);
        // תמיד אותה תשובה, כדי לא לחשוף אילו כתובות רשומות
        if (acc && acc.email && acc.status !== 'blocked') await sendReset(env, request, acc);
        return json({ ok: true });
    }

    if (path === '/api/reset' && method === 'POST') {
        const b = await readBody(request);
        const password = pass(b.password);
        if (password.length < 4) return fail('הסיסמה צריכה להכיל לפחות 4 תווים');
        const t = await useEmailToken(env, b.token, 'reset');
        if (!t) return fail('הקישור לא תקף, פג תוקפו או שכבר נעשה בו שימוש. בקשו קישור חדש', 410);
        const acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE id = ?').bind(t.account_id).first();
        if (!acc || acc.status === 'blocked') return fail('החשבון לא זמין', 403);
        // מי שקיבל את המייל הוכיח שהכתובת שלו
        await env.DB.prepare(`UPDATE ytm_accounts SET password = ?, email_verified = CASE WHEN email = ? COLLATE NOCASE THEN 1 ELSE email_verified END,
            failed_logins = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`)
            .bind(password, t.email, acc.id).run();
        await env.DB.prepare('DELETE FROM ytm_sessions WHERE account_id = ?').bind(acc.id).run();
        const session = await createSession(env, acc.id, request);
        return json({ ok: true, session });
    }

    // כניסה בקישור ישיר (?key=). הקישור נשאר תקף עד שמבטלים או יוצרים חדש
    if (path === '/api/key' && method === 'POST') {
        const key = (await readBody(request)).key;
        if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return fail('הקישור לא תקין', 410);
        const t = await env.DB.prepare(
            `SELECT * FROM ytm_email_tokens WHERE token = ? AND kind = 'link' AND used_at IS NULL AND expires_at > datetime('now')`
        ).bind(key).first();
        if (!t) return fail('קישור הכניסה בוטל או שפג תוקפו', 410);
        const acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE id = ?').bind(t.account_id).first();
        if (!acc) return fail('החשבון לא נמצא', 404);
        if (acc.status === 'blocked') return fail('החשבון חסום. לפרטים פנו למנהל האתר', 403, { code: 'blocked' });
        await env.DB.prepare(`UPDATE ytm_accounts SET last_login_at = datetime('now') WHERE id = ?`).bind(acc.id).run();
        const session = await createSession(env, acc.id, request);
        return json({ ok: true, session });
    }

    // ---------- דורש הזדהות ----------
    const acc = await authenticate(request, env);
    if (!acc) return fail('יש להתחבר לחשבון', 401);

    if (path.startsWith('/api/admin/')) {
        if (acc.role !== 'admin') return fail('אין הרשאת מנהל', 403);
        return handleAdmin(request, env, path, method, acc);
    }

    if (path === '/api/logout' && method === 'POST') {
        await env.DB.prepare('DELETE FROM ytm_sessions WHERE token = ?').bind(acc.session_token).run();
        return json({ ok: true });
    }

    if (path === '/api/login-link') {
        const active = () => env.DB.prepare(
            `SELECT created_at FROM ytm_email_tokens WHERE account_id = ? AND kind = 'link' AND used_at IS NULL AND expires_at > datetime('now') ORDER BY created_at DESC LIMIT 1`
        ).bind(acc.id).first();
        if (method === 'GET') {
            const a = await active();
            return json({ ok: true, active: !!a, createdAt: a ? a.created_at : null });
        }
        // קישור אחד פעיל: יצירה מבטלת את הקודם
        await env.DB.prepare(`UPDATE ytm_email_tokens SET used_at = datetime('now') WHERE account_id = ? AND kind = 'link' AND used_at IS NULL`).bind(acc.id).run();
        if (method === 'DELETE') return json({ ok: true });
        if (method === 'POST') {
            const key = randomToken();
            await env.DB.prepare('INSERT INTO ytm_email_tokens (token, account_id, kind, email, expires_at) VALUES (?, ?, ?, ?, ?)')
                .bind(key, acc.id, 'link', acc.email || '', sqlDate(new Date(Date.now() + 5 * 365 * 86400000))).run();
            return json({ ok: true, url: `${await siteFor(env, request)}?key=${key}` });
        }
    }

    // כל המערכות עם הסיסמאות והטוקנים הקבועים - למסך "המערכות והסיסמאות שלי"
    if (path === '/api/systems/secrets' && method === 'GET') {
        const { results } = await env.DB.prepare(
            'SELECT * FROM ytm_systems WHERE account_id = ? ORDER BY sort_order, id'
        ).bind(acc.id).all();
        return json({ ok: true, systems: results.map(r => ({ ...publicSystem(r), password: r.password || '', permToken: r.perm_token || '', lastUsedAt: r.last_used_at, createdAt: r.created_at })) });
    }

    if (path === '/api/me' && method === 'GET') {
        return json({ ok: true, account: publicAccount(acc), systems: await listSystems(env, acc.id) });
    }

    if (path === '/api/password' && method === 'POST') {
        const b = await readBody(request);
        const password = pass(b.password);
        if (password.length < 4) return fail('הסיסמה צריכה להכיל לפחות 4 תווים');
        if (acc.password && b.current !== acc.password) return fail('הסיסמה הנוכחית שגויה', 403);
        await env.DB.prepare('UPDATE ytm_accounts SET password = ? WHERE id = ?').bind(password, acc.id).run();
        return json({ ok: true });
    }

    if (path === '/api/profile' && method === 'POST') {
        const b = await readBody(request);
        const displayName = b.displayName === undefined ? acc.display_name : str(b.displayName, 80);
        const badName = validName(displayName);
        if (badName) return fail(badName);
        let phone = acc.phone;
        if (b.phone !== undefined) {
            phone = normalizePhone(b.phone);
            if (!phone) return fail('יש להזין מספר טלפון תקין');
            if (await phoneTaken(env, phone, acc.id)) return fail('מספר הטלפון כבר רשום בחשבון אחר', 409);
        }
        const startMode = b.startMode === undefined ? (acc.start_mode || 'last') : (b.startMode === 'ask' ? 'ask' : 'last');
        await env.DB.prepare('UPDATE ytm_accounts SET display_name = ?, phone = ?, start_mode = ? WHERE id = ?').bind(displayName, phone, startMode, acc.id).run();
        return json({ ok: true, account: publicAccount({ ...acc, display_name: displayName, phone, start_mode: startMode }) });
    }

    // שינוי מייל: הכתובת מתעדכנת רק אחרי לחיצה על הקישור שנשלח אליה
    if (path === '/api/email' && method === 'POST') {
        const email = normalizeEmail((await readBody(request)).email).slice(0, 200);
        if (!validEmail(email)) return fail('כתובת המייל אינה תקינה');
        if (await emailTaken(env, email, acc.id)) return fail('כתובת המייל כבר שייכת לחשבון אחר', 409);
        const m = await sendVerify(env, request, acc, email);
        if (m.error) return fail(m.error, 502);
        return json({ ok: true, pending: email });
    }

    // אחרי התחברות למערכת באתר (מספר וסיסמה או טוקן)
    if (path === '/api/systems' && method === 'PUT') {
        const b = await readBody(request);
        const number = str(b.number, 30);
        if (!number) return fail('חסר מספר מערכת');
        const password = typeof b.password === 'string' && b.password ? pass(b.password) : null;
        const token = typeof b.token === 'string' ? b.token.trim().slice(0, 500) : null;
        let authType = password ? 'password' : null;
        if (!password && token) {
            const known = await env.DB.prepare('SELECT password, perm_token FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(acc.id, number).first();
            if (!known || known.perm_token !== token) {
                const mfa = await yemotCall(env, 'MFASession', { token, action: 'isPass' });
                const perm = isPermanentReason(mfa.passReason);
                authType = perm ? 'permanent' : (known && known.password ? null : 'temp');
            }
        }
        const r = await upsertSystem(env, acc, { number, name: b.name === undefined ? null : str(b.name, 120), password, token, authType, permToken: authType === 'permanent' ? token : null });
        if (r.error) return fail(r.error);
        return json({ ok: true, system: publicSystem(r.row) });
    }

    // הוספת מערכת מניהול החשבון: מספר וסיסמה (נבדקים מול ימות) או טוקן קבוע/זמני
    if (path === '/api/systems/add' && method === 'POST') {
        const b = await readBody(request);
        let name = str(b.name, 120);
        if (typeof b.token === 'string' && b.token.trim()) {
            const token = b.token.trim().slice(0, 500);
            const info = await yemotInspectToken(env, token);
            if (info.error) return fail('הטוקן לא התקבל בימות: ' + info.error, 422);
            const r = await upsertSystem(env, acc, { number: info.number, name: name || info.name, password: null, token, authType: info.authType, permToken: info.authType === 'permanent' ? token : null });
            if (r.error) return fail(r.error);
            return json({ ok: true, system: publicSystem(r.row), tokenKind: info.authType });
        }
        const number = str(b.number, 30);
        const password = pass(b.password);
        if (!number || !password) return fail('יש למלא מספר מערכת וסיסמה');
        const login = await yemotLogin(env, number, password);
        if (login.error) return fail('ההתחברות למערכת נכשלה: ' + login.error, 422);
        if (!name) name = await yemotSystemName(env, login.token);
        const prev = await env.DB.prepare('SELECT perm_token FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(acc.id, number).first();
        const keepPerm = prev && prev.perm_token && await tokenAlive(env, prev.perm_token);
        const r = await upsertSystem(env, acc, { number, name, password, token: keepPerm ? prev.perm_token : login.token, authType: 'password' });
        if (r.error) return fail(r.error);
        return json({ ok: true, system: publicSystem(r.row) });
    }

    const m = path.match(/^\/api\/systems\/([^/]+)(?:\/(relogin|used|expired|password|name|token|perm-token|site-login))?$/);
    if (m) {
        const number = decodeURIComponent(m[1]);
        const action = m[2];
        const row = await env.DB.prepare('SELECT * FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(acc.id, number).first();
        if (!row) return fail('המערכת לא נמצאה בחשבון', 404);

        if (!action && method === 'DELETE') {
            await env.DB.prepare('DELETE FROM ytm_systems WHERE id = ?').bind(row.id).run();
            return json({ ok: true });
        }
        // פרטים לכניסה לאתר הניהול של ימות (login.php) בלי להקליד
        if (action === 'site-login' && method === 'POST') {
            if (!row.password) return fail('לא נשמרה סיסמה למערכת זו. אפשר להוסיף אותה בניהול החשבון', 409, { code: 'no_password' });
            return json({ ok: true, user: row.system_number, password: row.password });
        }
        if (action === 'used' && method === 'POST') {
            await env.DB.prepare(`UPDATE ytm_systems SET last_used_at = datetime('now') WHERE id = ?`).bind(row.id).run();
            return json({ ok: true });
        }
        if (action === 'expired' && method === 'POST') {
            await env.DB.prepare(`UPDATE ytm_systems SET token_status = 'expired', updated_at = datetime('now') WHERE id = ?`).bind(row.id).run();
            return json({ ok: true });
        }
        if (action === 'name' && method === 'POST') {
            const name = str((await readBody(request)).name, 120);
            await env.DB.prepare(`UPDATE ytm_systems SET name = ?, updated_at = datetime('now') WHERE id = ?`).bind(name, row.id).run();
            return json({ ok: true, system: publicSystem({ ...row, name }) });
        }
        if (action === 'password' && method === 'POST') {
            const password = pass((await readBody(request)).password);
            if (!password) return fail('יש להזין סיסמה');
            const r = await yemotLogin(env, row.system_number, password);
            if (r.error) return fail('הסיסמה לא התקבלה בימות: ' + r.error, 422);
            // יש טוקן קבוע תקין? הוא נשאר הטוקן הפעיל, והסיסמה נשמרת לגיבוי
            const token = row.perm_token && await tokenAlive(env, row.perm_token) ? row.perm_token : r.token;
            await env.DB.prepare(`UPDATE ytm_systems SET password = ?, token = ?, token_status = 'ok', auth_type = 'password', updated_at = datetime('now') WHERE id = ?`)
                .bind(password, token, row.id).run();
            return json({ ok: true, system: publicSystem({ ...row, password, token, token_status: 'ok', auth_type: 'password' }) });
        }
        // טוקן קבוע: נשמר בשדה משלו. משתנה רק כשהמשתמש מזין טוקן קבוע חדש או מוחק אותו במפורש
        if (action === 'perm-token' && method === 'POST') {
            const token = str((await readBody(request)).token, 500);
            if (!token) return fail('יש להזין טוקן קבוע');
            const info = await yemotInspectToken(env, token);
            if (info.error) return fail('הטוקן לא התקבל בימות: ' + info.error, 422);
            if (info.number !== row.system_number) return fail(`הטוקן שייך למערכת ${info.number} ולא ל-${row.system_number}`, 422);
            if (info.authType !== 'permanent') return fail('זה טוקן זמני ולא טוקן קבוע. טוקן קבוע יוצרים באתר הניהול של ימות (מפתחות API)', 422, { code: 'not_permanent' });
            await env.DB.prepare(`UPDATE ytm_systems SET perm_token = ?, token = ?, token_status = 'ok', auth_type = 'permanent', updated_at = datetime('now') WHERE id = ?`)
                .bind(token, token, row.id).run();
            return json({ ok: true, system: publicSystem({ ...row, perm_token: token, token, token_status: 'ok', auth_type: 'permanent' }) });
        }
        if (action === 'perm-token' && method === 'DELETE') {
            let token = row.token, status = row.token_status;
            if (row.perm_token && row.token === row.perm_token) {
                // הטוקן הפעיל היה הטוקן הקבוע - עוברים לסיסמה אם יש
                const r = row.password ? await yemotLogin(env, row.system_number, row.password) : { error: 'no password' };
                if (r.error) { token = ''; status = 'expired'; } else { token = r.token; status = 'ok'; }
            }
            await env.DB.prepare(`UPDATE ytm_systems SET perm_token = '', token = ?, token_status = ?, auth_type = ?, updated_at = datetime('now') WHERE id = ?`)
                .bind(token, status, row.password ? 'password' : 'temp', row.id).run();
            return json({ ok: true, system: publicSystem({ ...row, perm_token: '', token, token_status: status }) });
        }
        if (action === 'token' && method === 'POST') {
            const token = str((await readBody(request)).token, 500);
            if (!token) return fail('יש להזין טוקן');
            const info = await yemotInspectToken(env, token);
            if (info.error) return fail('הטוקן לא התקבל בימות: ' + info.error, 422);
            if (info.number !== row.system_number) return fail(`הטוקן שייך למערכת ${info.number} ולא ל-${row.system_number}`, 422);
            // טוקן קבוע הופך לדרך החיבור; טוקן זמני רק מחליף את הנוכחי (הסיסמה נשארת לחידוש)
            const perm = info.authType === 'permanent';
            const authType = perm ? 'permanent' : (row.password ? 'password' : 'temp');
            const permToken = perm ? token : row.perm_token;
            await env.DB.prepare(`UPDATE ytm_systems SET token = ?, token_status = 'ok', auth_type = ?, perm_token = ?, updated_at = datetime('now') WHERE id = ?`)
                .bind(token, authType, permToken || '', row.id).run();
            return json({ ok: true, system: publicSystem({ ...row, token, token_status: 'ok', auth_type: authType, perm_token: permToken }), tokenKind: info.authType });
        }
        // חידוש חיבור: קודם הטוקן הקבוע, ואם הוא לא עובד - הסיסמה השמורה
        if (action === 'relogin' && method === 'POST') {
            if (!row.password && !row.perm_token) return fail(row.auth_type === 'permanent' ? 'הטוקן הקבוע של המערכת לא בתוקף. יש להזין טוקן חדש או סיסמה' : 'לא נשמרה סיסמה או טוקן קבוע למערכת זו', 409);
            if (row.perm_token && await tokenAlive(env, row.perm_token)) {
                await env.DB.prepare(`UPDATE ytm_systems SET token = ?, token_status = 'ok', updated_at = datetime('now') WHERE id = ?`).bind(row.perm_token, row.id).run();
                return json({ ok: true, via: 'token', system: publicSystem({ ...row, token: row.perm_token, token_status: 'ok' }) });
            }
            if (!row.password) {
                await env.DB.prepare(`UPDATE ytm_systems SET token_status = 'expired', updated_at = datetime('now') WHERE id = ?`).bind(row.id).run();
                return fail('הטוקן הקבוע של המערכת לא בתוקף ולא נשמרה סיסמה. יש להזין טוקן חדש או סיסמה', 409);
            }
            const r = await yemotLogin(env, row.system_number, row.password);
            if (r.error) {
                await env.DB.prepare(`UPDATE ytm_systems SET token_status = 'expired', updated_at = datetime('now') WHERE id = ?`).bind(row.id).run();
                return fail('ההתחברות מחדש לימות נכשלה' + (row.perm_token ? ' (גם הטוקן הקבוע וגם הסיסמה)' : '') + ': ' + r.error, 502);
            }
            await env.DB.prepare(`UPDATE ytm_systems SET token = ?, token_status = 'ok', updated_at = datetime('now') WHERE id = ?`)
                .bind(r.token, row.id).run();
            return json({ ok: true, via: 'password', system: publicSystem({ ...row, token: r.token, token_status: 'ok' }) });
        }
    }

    return fail('נתיב לא קיים', 404);
}

// =====================================================================
//  ניהול משתמשים (מנהל בלבד)
// =====================================================================
function adminAccount(a) {
    return {
        ...publicAccount(a),
        notes: a.notes || '',
        maxSystems: a.max_systems,
        lastLoginAt: a.last_login_at, createdAt: a.created_at,
        lockedUntil: a.locked_until && parseSql(a.locked_until) > Date.now() ? a.locked_until : null,
        systemsCount: a.systems_count, sessionsCount: a.sessions_count,
    };
}

const ADMIN_SELECT = `SELECT a.*,
    (SELECT COUNT(*) FROM ytm_systems s WHERE s.account_id = a.id) AS systems_count,
    (SELECT COUNT(*) FROM ytm_sessions x WHERE x.account_id = a.id AND x.expires_at > datetime('now')) AS sessions_count
    FROM ytm_accounts a`;

async function handleAdmin(request, env, path, method, me) {
    if (path === '/api/admin/stats' && method === 'GET') {
        const one = sql => env.DB.prepare(sql).first().then(r => r.c);
        return json({
            ok: true,
            stats: {
                users: await one('SELECT COUNT(*) AS c FROM ytm_accounts'),
                blocked: await one(`SELECT COUNT(*) AS c FROM ytm_accounts WHERE status = 'blocked'`),
                unverified: await one('SELECT COUNT(*) AS c FROM ytm_accounts WHERE email IS NOT NULL AND email_verified = 0'),
                systems: await one('SELECT COUNT(*) AS c FROM ytm_systems'),
                activeWeek: await one(`SELECT COUNT(*) AS c FROM ytm_accounts WHERE last_login_at > datetime('now', '-7 days')`),
            },
        });
    }

    if (path === '/api/admin/settings') {
        if (method === 'GET') {
            const cfg = await mailConfig(env);
            return json({ ok: true, settings: await getSettings(env), mail: { ready: !!(cfg.key && cfg.from), from: cfg.from } });
        }
        if (method === 'PUT') {
            const b = await readBody(request);
            for (const k of Object.keys(SETTINGS)) {
                if (b[k] === undefined) continue;
                const v = String(b[k]).slice(0, 200);
                await env.DB.prepare('INSERT INTO ytm_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v).run();
            }
            return json({ ok: true, settings: await getSettings(env) });
        }
    }

    if (path === '/api/admin/users' && method === 'GET') {
        const q = (new URL(request.url).searchParams.get('q') || '').trim().replace(/[%_]/g, '');
        const like = '%' + q + '%';
        const { results } = await env.DB.prepare(
            `${ADMIN_SELECT} WHERE ?1 = '%%' OR a.phone LIKE ?1 OR a.email LIKE ?1 OR a.display_name LIKE ?1 OR a.google_email LIKE ?1
             OR EXISTS (SELECT 1 FROM ytm_systems s WHERE s.account_id = a.id AND (s.system_number LIKE ?1 OR s.name LIKE ?1))
             ORDER BY a.id DESC LIMIT 500`
        ).bind(like).all();
        return json({ ok: true, users: results.map(adminAccount) });
    }

    if (path === '/api/admin/users' && method === 'POST') {
        const b = await readBody(request);
        const email = normalizeEmail(b.email).slice(0, 200);
        const phone = b.phone ? normalizePhone(b.phone) : null;
        const password = pass(b.password);
        const displayName = str(b.displayName, 80);
        const badName = validName(displayName);
        if (badName) return fail(badName);
        if (!validEmail(email)) return fail('יש להזין כתובת מייל תקינה');
        if (b.phone && !phone) return fail('מספר הטלפון אינו תקין');
        if (password.length < 4) return fail('הסיסמה צריכה להכיל לפחות 4 תווים');
        if (await emailTaken(env, email)) return fail('כתובת המייל כבר שייכת לחשבון אחר', 409);
        if (phone && await phoneTaken(env, phone)) return fail('מספר הטלפון כבר רשום בחשבון אחר', 409);
        const role = b.role === 'admin' ? 'admin' : 'user';
        const r = await env.DB.prepare(
            `INSERT INTO ytm_accounts (username, password, display_name, email, phone, email_verified, role) VALUES (?, ?, ?, ?, ?, 1, ?)`
        ).bind(await internalUsername(env, email), password, displayName, email, phone, role).run();
        let mailError = null;
        if (email && b.sendWelcome) {
            const mres = await sendMail(env, welcomeMail(await siteFor(env, request), { name: displayName, email, phone, password }));
            mailError = mres.error || null;
        }
        const row = await env.DB.prepare(`${ADMIN_SELECT} WHERE a.id = ?`).bind(r.meta.last_row_id).first();
        return json({ ok: true, user: adminAccount(row), mailError });
    }

    const m = path.match(/^\/api\/admin\/users\/(\d+)(?:\/(logout-all|send-reset|send-verify|impersonate|systems)(?:\/([^/]+))?)?$/);
    if (!m) return fail('נתיב לא קיים', 404);
    const id = Number(m[1]);
    const action = m[2];
    const user = await env.DB.prepare(`${ADMIN_SELECT} WHERE a.id = ?`).bind(id).first();
    if (!user) return fail('המשתמש לא נמצא', 404);
    const isMe = id === me.id;

    if (!action && method === 'GET') {
        const { results } = await env.DB.prepare(`SELECT * FROM ytm_sessions WHERE account_id = ? AND expires_at > datetime('now') ORDER BY last_seen_at DESC LIMIT 20`).bind(id).all();
        return json({
            ok: true, user: adminAccount(user),
            systems: (await listSystems(env, id)).map(({ token, ...s }) => s),
            sessions: results.map(s => ({ userAgent: s.user_agent, createdAt: s.created_at, lastSeenAt: s.last_seen_at })),
        });
    }

    if (!action && method === 'PATCH') {
        const b = await readBody(request);
        const sets = [], vals = [];
        const set = (col, v) => { sets.push(col + ' = ?'); vals.push(v); };
        if (b.displayName !== undefined) {
            const badName = validName(str(b.displayName, 80));
            if (badName) return fail(badName);
            set('display_name', str(b.displayName, 80));
        }
        if (b.notes !== undefined) set('notes', str(b.notes, 2000));
        if (b.phone !== undefined) {
            const phone = b.phone ? normalizePhone(b.phone) : null;
            if (b.phone && !phone) return fail('מספר הטלפון אינו תקין');
            if (phone && await phoneTaken(env, phone, id)) return fail('מספר הטלפון כבר רשום בחשבון אחר', 409);
            set('phone', phone);
        }
        if (b.email !== undefined) {
            const email = normalizeEmail(b.email).slice(0, 200);
            if (!validEmail(email)) return fail('כתובת המייל אינה תקינה');
            if (await emailTaken(env, email, id)) return fail('כתובת המייל כבר שייכת לחשבון אחר', 409);
            set('email', email);
        }
        if (b.emailVerified !== undefined) set('email_verified', b.emailVerified ? 1 : 0);
        if (b.password !== undefined && b.password !== '') {
            const p = pass(b.password);
            if (p.length < 4) return fail('הסיסמה צריכה להכיל לפחות 4 תווים');
            set('password', p);
        }
        if (b.role !== undefined) {
            if (isMe && b.role !== 'admin') return fail('אי אפשר להסיר את הרשאת המנהל מעצמך');
            set('role', b.role === 'admin' ? 'admin' : 'user');
        }
        if (b.status !== undefined) {
            if (isMe && b.status === 'blocked') return fail('אי אפשר לחסום את עצמך');
            set('status', b.status === 'blocked' ? 'blocked' : 'active');
        }
        if (b.maxSystems !== undefined) set('max_systems', b.maxSystems === null || b.maxSystems === '' ? null : Math.max(0, Math.min(10000, parseInt(b.maxSystems, 10) || 0)));
        if (b.unlock) { set('locked_until', null); set('failed_logins', 0); }
        if (sets.length) await env.DB.prepare(`UPDATE ytm_accounts SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, id).run();
        if (b.status === 'blocked') await env.DB.prepare('DELETE FROM ytm_sessions WHERE account_id = ?').bind(id).run();
        const row = await env.DB.prepare(`${ADMIN_SELECT} WHERE a.id = ?`).bind(id).first();
        return json({ ok: true, user: adminAccount(row) });
    }

    if (!action && method === 'DELETE') {
        if (isMe) return fail('אי אפשר למחוק את החשבון שלך מכאן');
        await env.DB.batch([
            env.DB.prepare('DELETE FROM ytm_sessions WHERE account_id = ?').bind(id),
            env.DB.prepare('DELETE FROM ytm_systems WHERE account_id = ?').bind(id),
            env.DB.prepare('DELETE FROM ytm_email_tokens WHERE account_id = ?').bind(id),
            env.DB.prepare('DELETE FROM ytm_accounts WHERE id = ?').bind(id),
        ]);
        return json({ ok: true });
    }

    if (action === 'logout-all' && method === 'POST') {
        await env.DB.prepare('DELETE FROM ytm_sessions WHERE account_id = ? AND token != ?').bind(id, me.session_token).run();
        return json({ ok: true });
    }
    if (action === 'send-reset' && method === 'POST') {
        if (!user.email) return fail('למשתמש אין כתובת מייל');
        const r = await sendReset(env, request, user);
        return r.error ? fail(r.error, 502) : json({ ok: true, email: user.email });
    }
    if (action === 'send-verify' && method === 'POST') {
        if (!user.email) return fail('למשתמש אין כתובת מייל');
        const r = await sendVerify(env, request, user, user.email);
        return r.error ? fail(r.error, 502) : json({ ok: true, email: user.email });
    }
    if (action === 'impersonate' && method === 'POST') {
        if (user.status === 'blocked') return fail('המשתמש חסום');
        const session = await createSession(env, id, request);
        return json({ ok: true, session });
    }
    if (action === 'systems' && m[3] && method === 'DELETE') {
        await env.DB.prepare('DELETE FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(id, decodeURIComponent(m[3])).run();
        return json({ ok: true });
    }
    return fail('נתיב לא קיים', 404);
}
