// API של חשבונות האתר והמערכות השמורות (מסד D1: yemot-pay, טבלאות ytm_*)
//
//   POST   /api/register              {username, password, displayName}  -> {session, account}
//   POST   /api/login                 {username, password}               -> {session, account}
//   GET    /api/config                                                   -> {googleClientId}
//   POST   /api/google                {credential}  כניסה/הרשמה עם Google  -> {session, account}
//   POST   /api/google/link           {credential}  קישור Google לחשבון המחובר
//   POST   /api/google/unlink
//   POST   /api/logout
//   GET    /api/me                                                       -> {account, systems}
//   PUT    /api/systems               {number, name?, password?, token?} -> {system}
//   DELETE /api/systems/:number
//   POST   /api/systems/:number/relogin   התחברות מחדש לימות עם הסיסמה השמורה -> {system}
//   POST   /api/systems/:number/used      סימון המערכת האחרונה שבשימוש
//   POST   /api/systems/add           {number, password, name?}  התחברות לימות ושמירה -> {system}
//   POST   /api/systems/:number/password  {password}  בדיקה מול ימות ועדכון הסיסמה -> {system}
//   POST   /api/systems/:number/name      {name}
//   POST   /api/profile               {displayName}
//
// הזדהות: כותרת Authorization: Bearer <session>

const YEMOT_API = 'https://www.call2all.co.il/ym/api';
const SESSION_DAYS = 60;
const MAX_FAILED = 10;
const LOCK_MINUTES = 15;

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
}
const fail = (message, status = 400) => json({ ok: false, message }, status);

function randomToken() {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

function sqlDate(d) { return d.toISOString().replace('T', ' ').slice(0, 19); }

async function readBody(request) {
    try { return await request.json(); } catch (e) { return {}; }
}

function str(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }

function publicAccount(a) {
    return { id: a.id, username: a.username, displayName: a.display_name, googleEmail: a.google_email || null, hasPassword: !!a.password };
}

// אימות ID token של Google (כמו בפרויקטים otp ו-asifa)
async function verifyGoogle(env, credential) {
    if (!env.GOOGLE_CLIENT_ID) return { error: 'הכניסה עם Google אינה זמינה' };
    if (!credential || typeof credential !== 'string' || credential.length > 4096) return { error: 'חסר אסימון Google' };
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    const g = res.ok ? await res.json().catch(() => null) : null;
    if (!g || !g.sub || !g.email || g.aud !== env.GOOGLE_CLIENT_ID || String(g.email_verified) !== 'true' || Number(g.exp) * 1000 < Date.now()) {
        return { error: 'האימות מול Google נכשל. נסו שוב' };
    }
    return { sub: String(g.sub), email: String(g.email).toLowerCase(), name: g.name || '' };
}

function publicSystem(s) {
    return {
        number: s.system_number,
        name: s.name,
        token: s.token,
        tokenStatus: s.token_status,
        hasPassword: !!s.password,
        lastUsedAt: s.last_used_at,
    };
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
    if (!row) return null;
    // הארכת תוקף החיבור (פעם בשעה לכל היותר)
    if (!row.session_seen || Date.now() - Date.parse(row.session_seen.replace(' ', 'T') + 'Z') > 3600000) {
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

async function yemotLogin(env, number, password) {
    const url = `${env.YEMOT_API || YEMOT_API}/Login?username=${encodeURIComponent(number)}&password=${encodeURIComponent(password)}`;
    const res = await fetch(url);
    const data = await res.json().catch(() => ({}));
    if (data.responseStatus === 'OK' && data.token) return { token: data.token };
    return { error: data.message || 'ההתחברות לימות נכשלה' };
}

async function yemotSystemName(env, token) {
    try {
        const res = await fetch(`${env.YEMOT_API || YEMOT_API}/GetCustomerData?token=${encodeURIComponent(token)}`);
        const d = await res.json();
        return d.responseStatus === 'OK' ? String(d.name || '').slice(0, 120) : '';
    } catch (e) { return ''; }
}

export async function handleApi(request, env, path) {
    if (!env.DB) return fail('מסד הנתונים לא מחובר', 500);
    const method = request.method;

    // ---------- ללא הזדהות ----------
    if (path === '/api/config' && method === 'GET') {
        return json({ ok: true, googleClientId: env.GOOGLE_CLIENT_ID || null });
    }

    if (path === '/api/google' && method === 'POST') {
        const g = await verifyGoogle(env, (await readBody(request)).credential);
        if (g.error) return fail(g.error, 401);
        let acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE google_sub = ?').bind(g.sub).first();
        if (!acc) {
            // חשבון קיים עם שם משתמש זהה למייל - מקשרים אליו; אחרת נפתח חשבון חדש
            acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE username = ? AND google_sub IS NULL').bind(g.email).first();
            if (acc) {
                await env.DB.prepare('UPDATE ytm_accounts SET google_sub = ?, google_email = ? WHERE id = ?').bind(g.sub, g.email, acc.id).run();
            } else {
                const taken = await env.DB.prepare('SELECT id FROM ytm_accounts WHERE username = ?').bind(g.email).first();
                const username = taken ? g.email + '#' + g.sub.slice(-6) : g.email;
                const r = await env.DB.prepare(
                    `INSERT INTO ytm_accounts (username, password, display_name, google_sub, google_email) VALUES (?, '', ?, ?, ?)`
                ).bind(username, g.name.slice(0, 80), g.sub, g.email).run();
                acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE id = ?').bind(r.meta.last_row_id).first();
            }
        }
        await env.DB.prepare(`UPDATE ytm_accounts SET google_email = ?, failed_logins = 0, last_login_at = datetime('now') WHERE id = ?`)
            .bind(g.email, acc.id).run();
        const session = await createSession(env, acc.id, request);
        return json({ ok: true, session, account: publicAccount({ ...acc, google_email: g.email }) });
    }
    if (path === '/api/register' && method === 'POST') {
        const b = await readBody(request);
        const username = str(b.username, 60);
        const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
        const displayName = str(b.displayName, 80);
        if (username.length < 3) return fail('שם המשתמש צריך להכיל לפחות 3 תווים');
        if (!/^[\p{L}\p{N}._@-]+$/u.test(username)) return fail('שם המשתמש יכול להכיל אותיות, ספרות ו- . _ @ - בלבד');
        if (password.length < 4) return fail('הסיסמה צריכה להכיל לפחות 4 תווים');
        const exists = await env.DB.prepare('SELECT id FROM ytm_accounts WHERE username = ?').bind(username).first();
        if (exists) return fail('שם המשתמש כבר תפוס', 409);
        const r = await env.DB.prepare(
            `INSERT INTO ytm_accounts (username, password, display_name, last_login_at) VALUES (?, ?, ?, datetime('now'))`
        ).bind(username, password, displayName).run();
        const id = r.meta.last_row_id;
        const session = await createSession(env, id, request);
        return json({ ok: true, session, account: { id, username, displayName } });
    }

    if (path === '/api/login' && method === 'POST') {
        const b = await readBody(request);
        const username = str(b.username, 60);
        const password = typeof b.password === 'string' ? b.password : '';
        const acc = await env.DB.prepare('SELECT * FROM ytm_accounts WHERE username = ?').bind(username).first();
        if (!acc) return fail('שם משתמש או סיסמה שגויים', 401);
        if (acc.locked_until && Date.parse(acc.locked_until.replace(' ', 'T') + 'Z') > Date.now()) {
            return fail(`החשבון ננעל זמנית בגלל ניסיונות כושלים. נסה שוב בעוד ${LOCK_MINUTES} דקות`, 429);
        }
        if (!acc.password || acc.password !== password) {
            const failed = acc.failed_logins + 1;
            const lock = failed >= MAX_FAILED ? sqlDate(new Date(Date.now() + LOCK_MINUTES * 60000)) : null;
            await env.DB.prepare('UPDATE ytm_accounts SET failed_logins = ?, locked_until = ? WHERE id = ?')
                .bind(lock ? 0 : failed, lock, acc.id).run();
            return fail('שם משתמש או סיסמה שגויים', 401);
        }
        await env.DB.prepare(`UPDATE ytm_accounts SET failed_logins = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?`)
            .bind(acc.id).run();
        const session = await createSession(env, acc.id, request);
        return json({ ok: true, session, account: publicAccount(acc) });
    }

    // ---------- דורש הזדהות ----------
    const acc = await authenticate(request, env);
    if (!acc) return fail('יש להתחבר לחשבון', 401);

    if (path === '/api/logout' && method === 'POST') {
        await env.DB.prepare('DELETE FROM ytm_sessions WHERE token = ?').bind(acc.session_token).run();
        return json({ ok: true });
    }

    if (path === '/api/google/link' && method === 'POST') {
        const g = await verifyGoogle(env, (await readBody(request)).credential);
        if (g.error) return fail(g.error, 401);
        const other = await env.DB.prepare('SELECT id FROM ytm_accounts WHERE google_sub = ? AND id != ?').bind(g.sub, acc.id).first();
        if (other) return fail('חשבון Google זה כבר מקושר לחשבון אחר', 409);
        await env.DB.prepare('UPDATE ytm_accounts SET google_sub = ?, google_email = ? WHERE id = ?').bind(g.sub, g.email, acc.id).run();
        return json({ ok: true, account: publicAccount({ ...acc, google_email: g.email }) });
    }

    if (path === '/api/google/unlink' && method === 'POST') {
        if (!acc.password) return fail('יש להגדיר סיסמה לפני ניתוק Google, אחרת לא תהיה דרך להיכנס לחשבון', 409);
        await env.DB.prepare('UPDATE ytm_accounts SET google_sub = NULL, google_email = NULL WHERE id = ?').bind(acc.id).run();
        return json({ ok: true });
    }

    if (path === '/api/password' && method === 'POST') {
        const b = await readBody(request);
        const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
        if (password.length < 4) return fail('הסיסמה צריכה להכיל לפחות 4 תווים');
        if (acc.password && b.current !== acc.password) return fail('הסיסמה הנוכחית שגויה', 403);
        await env.DB.prepare('UPDATE ytm_accounts SET password = ? WHERE id = ?').bind(password, acc.id).run();
        return json({ ok: true });
    }

    if (path === '/api/me' && method === 'GET') {
        return json({ ok: true, account: publicAccount(acc), systems: await listSystems(env, acc.id) });
    }

    if (path === '/api/profile' && method === 'POST') {
        const displayName = str((await readBody(request)).displayName, 80);
        await env.DB.prepare('UPDATE ytm_accounts SET display_name = ? WHERE id = ?').bind(displayName, acc.id).run();
        return json({ ok: true, account: publicAccount({ ...acc, display_name: displayName }) });
    }

    // הוספת מערכת מתוך ניהול החשבון: מתחברים לימות עם הסיסמה, ושומרים סיסמה + טוקן
    if (path === '/api/systems/add' && method === 'POST') {
        const b = await readBody(request);
        const number = str(b.number, 30);
        const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
        if (!number || !password) return fail('יש למלא מספר מערכת וסיסמה');
        const count = await env.DB.prepare('SELECT COUNT(*) AS c FROM ytm_systems WHERE account_id = ?').bind(acc.id).first();
        if (count.c >= 200) return fail('הגעת למספר המערכות המרבי בחשבון');
        const r = await yemotLogin(env, number, password);
        if (r.error) return fail('ההתחברות למערכת נכשלה: ' + r.error, 422);
        let name = str(b.name, 120);
        if (!name) name = await yemotSystemName(env, r.token);
        await env.DB.prepare(
            `INSERT INTO ytm_systems (account_id, system_number, name, password, token, token_status, sort_order)
             VALUES (?1, ?2, ?3, ?4, ?5, 'ok', ?6)
             ON CONFLICT (account_id, system_number) DO UPDATE SET
                name = CASE WHEN ?3 != '' THEN ?3 ELSE name END,
                password = ?4, token = ?5, token_status = 'ok', updated_at = datetime('now')`
        ).bind(acc.id, number, name, password, r.token, count.c).run();
        const row = await env.DB.prepare('SELECT * FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(acc.id, number).first();
        return json({ ok: true, system: publicSystem(row) });
    }

    if (path === '/api/systems' && method === 'PUT') {
        const b = await readBody(request);
        const number = str(b.number, 30);
        if (!number) return fail('חסר מספר מערכת');
        const name = b.name === undefined ? null : str(b.name, 120);
        const password = typeof b.password === 'string' ? b.password.slice(0, 200) : null;
        const token = typeof b.token === 'string' ? b.token.slice(0, 500) : null;
        const count = await env.DB.prepare('SELECT COUNT(*) AS c FROM ytm_systems WHERE account_id = ?').bind(acc.id).first();
        if (count.c >= 200) return fail('הגעת למספר המערכות המרבי בחשבון');
        await env.DB.prepare(
            `INSERT INTO ytm_systems (account_id, system_number, name, password, token, sort_order, last_used_at)
             VALUES (?1, ?2, COALESCE(?3, ''), COALESCE(?4, ''), COALESCE(?5, ''), ?6, datetime('now'))
             ON CONFLICT (account_id, system_number) DO UPDATE SET
                name = COALESCE(?3, name),
                password = COALESCE(NULLIF(?4, ''), password),
                token = COALESCE(?5, token),
                token_status = CASE WHEN ?5 IS NOT NULL AND ?5 != '' THEN 'ok' ELSE token_status END,
                updated_at = datetime('now')`
        ).bind(acc.id, number, name, password, token, count.c).run();
        const row = await env.DB.prepare('SELECT * FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(acc.id, number).first();
        return json({ ok: true, system: publicSystem(row) });
    }

    const m = path.match(/^\/api\/systems\/([^/]+)(?:\/(relogin|used|expired|password|name))?$/);
    if (m) {
        const number = decodeURIComponent(m[1]);
        const action = m[2];
        const row = await env.DB.prepare('SELECT * FROM ytm_systems WHERE account_id = ? AND system_number = ?').bind(acc.id, number).first();
        if (!row) return fail('המערכת לא נמצאה בחשבון', 404);

        if (!action && method === 'DELETE') {
            await env.DB.prepare('DELETE FROM ytm_systems WHERE id = ?').bind(row.id).run();
            return json({ ok: true });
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
            const password = (await readBody(request)).password;
            if (typeof password !== 'string' || !password) return fail('יש להזין סיסמה');
            const r = await yemotLogin(env, row.system_number, password.slice(0, 200));
            if (r.error) return fail('הסיסמה לא התקבלה בימות: ' + r.error, 422);
            await env.DB.prepare(`UPDATE ytm_systems SET password = ?, token = ?, token_status = 'ok', updated_at = datetime('now') WHERE id = ?`)
                .bind(password.slice(0, 200), r.token, row.id).run();
            return json({ ok: true, system: publicSystem({ ...row, password, token: r.token, token_status: 'ok' }) });
        }
        if (action === 'relogin' && method === 'POST') {
            if (!row.password) return fail('לא נשמרה סיסמה למערכת זו', 409);
            const r = await yemotLogin(env, row.system_number, row.password);
            if (r.error) {
                await env.DB.prepare(`UPDATE ytm_systems SET token_status = 'expired', updated_at = datetime('now') WHERE id = ?`).bind(row.id).run();
                return fail('ההתחברות מחדש לימות נכשלה: ' + r.error, 502);
            }
            await env.DB.prepare(`UPDATE ytm_systems SET token = ?, token_status = 'ok', updated_at = datetime('now') WHERE id = ?`)
                .bind(r.token, row.id).run();
            return json({ ok: true, system: publicSystem({ ...row, token: r.token, token_status: 'ok' }) });
        }
    }

    return fail('נתיב לא קיים', 404);
}
