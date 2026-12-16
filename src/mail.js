// שליחת מיילים דרך Resend, בעיצוב של האתר.
// המפתח נלקח מ-RESEND_API_KEY של הוורקר, ואם אין - מהגדרות שירות האימות (otp_settings) באותו מסד.
// התבנית בנויה מטבלאות וסגנונות פנימיים כדי שתיראה אותו דבר ב-Gmail, Outlook ובטלפון.

const FONT = `system-ui,-apple-system,'Segoe UI',Arial,sans-serif`;
const C = { bg: '#f1f5f9', card: '#ffffff', border: '#e2e8f0', text: '#0f172a', body: '#334155', muted: '#64748b', primary: '#2563eb', dark: '#1e293b', soft: '#eff6ff' };
const LOGO = 'https://smti.uk/yemot/smt.png';

export const validEmail = e => /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(String(e || ''));
export const normalizeEmail = e => String(e || '').trim().toLowerCase();

function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function setting(env, table, key) {
    try {
        const r = await env.DB.prepare(`SELECT value FROM ${table} WHERE key = ?`).bind(key).first();
        return r && r.value ? r.value : '';
    } catch (e) { return ''; }
}

export async function mailConfig(env) {
    const key = env.RESEND_API_KEY || await setting(env, 'ytm_settings', 'resend_api_key') || await setting(env, 'otp_settings', 'resend_api_key');
    const from = await setting(env, 'ytm_settings', 'mail_from') || env.MAIL_FROM || '';
    // כתובת האתר בקישורים שבמיילים. ריק = לפי הכתובת שממנה נשלחה הבקשה
    let siteOverride = await setting(env, 'ytm_settings', 'site_url') || env.SITE_URL || '';
    if (siteOverride && !siteOverride.endsWith('/')) siteOverride += '/';
    return { key, from, siteOverride };
}

export function renderMail({ title, preheader = '', paragraphs = [], details = [], button, note }) {
    const p = t => `<p style="margin:0 0 14px;font-size:16px;line-height:1.7;color:${C.body};white-space:pre-line">${esc(t)}</p>`;
    const rows = details.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 20px;background:${C.soft};border:1px solid #dbeafe;border-radius:12px">
        ${details.map(([k, v, ltr]) => `<tr><td style="padding:11px 16px;font-size:14px;color:${C.muted};white-space:nowrap;width:1%">${esc(k)}</td>
            <td style="padding:11px 16px;font-size:16px;font-weight:700;color:${C.text}"${ltr ? ' dir="ltr" align="right"' : ''}>${esc(v)}</td></tr>`).join('')}
        </table>` : '';
    const cta = button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 10px"><tr>
        <td style="border-radius:8px;background:${C.primary}" bgcolor="${C.primary}">
        <a href="${esc(button.url)}" style="display:inline-block;padding:13px 30px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;font-family:${FONT}">${esc(button.label)}</a></td></tr></table>
        <p style="margin:10px 0 0;font-size:12px;color:${C.muted};line-height:1.6">אם הכפתור לא נפתח, העתיקו את הכתובת:<br><span dir="ltr" style="word-break:break-all;color:${C.primary}">${esc(button.url)}</span></p>` : '';
    const noteBox = note ? `<div style="margin-top:18px;padding:12px 16px;border-radius:10px;background:#f8fafc;border:1px solid ${C.border};font-size:13px;color:${C.muted};line-height:1.6">${esc(note)}</div>` : '';
    return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT}" dir="rtl">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td style="background:${C.dark};border-radius:14px 14px 0 0;padding:20px 26px" bgcolor="${C.dark}">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:42px;height:42px;border-radius:10px;background:#ffffff;text-align:center;vertical-align:middle"><img src="${LOGO}" alt="" width="32" style="width:32px;height:auto;border:0;vertical-align:middle"></td>
        <td style="padding-right:12px;font-family:${FONT}"><div style="font-size:19px;font-weight:800;color:#ffffff">ניהול מערכת טלפונית</div>
          <div style="font-size:13px;color:#93c5fd">כל המערכות שלך במקום אחד, מכל מכשיר</div></td>
      </tr></table></td></tr>
    <tr><td style="background:${C.card};border:1px solid ${C.border};border-top:0;border-radius:0 0 14px 14px;padding:28px" dir="rtl">
      <h1 style="margin:0 0 18px;font-size:22px;line-height:1.4;color:${C.text};font-family:${FONT}">${esc(title)}</h1>
      ${paragraphs.filter(Boolean).map(p).join('')}${rows}${cta}${noteBox}
    </td></tr>
    <tr><td style="padding:18px 8px;text-align:center;font-size:12px;color:${C.muted};line-height:1.8">
      מייל זה נשלח אוטומטית מאתר ניהול המערכת הטלפונית · פותח ע״י שימי טרייטל</td></tr>
  </table>
</td></tr></table></body></html>`;
}

function textVersion(m) {
    return [m.title, ...(m.paragraphs || []), ...(m.details || []).map(([k, v]) => `${k}: ${v}`),
        m.button ? `${m.button.label}: ${m.button.url}` : '', m.note || ''].filter(Boolean).join('\n\n');
}

export async function sendMail(env, m) {
    const cfg = await mailConfig(env);
    if (!cfg.key || !cfg.from) return { error: 'שליחת מיילים לא הוגדרה' };
    const to = normalizeEmail(m.to);
    if (!validEmail(to)) return { error: 'כתובת המייל אינה תקינה' };
    const res = await fetch((env.RESEND_API || 'https://api.resend.com') + '/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.from, to: [to], subject: m.subject, html: renderMail(m), text: textVersion(m) }),
    });
    if (!res.ok) {
        let reason = '';
        try { reason = (await res.json()).message || ''; } catch (e) { /* ignore */ }
        console.error('[mail]', res.status, reason);
        return { error: 'שליחת המייל נכשלה' + (reason ? ': ' + reason : '') };
    }
    return { sent: true };
}

// ---------- תבניות ----------
export function verifyMail(site, { name, email, token }) {
    return {
        to: email,
        subject: 'אימות כתובת המייל - ניהול מערכת טלפונית',
        title: 'אימות כתובת המייל',
        preheader: 'לחצו כדי לאמת את המייל ולהפעיל את החשבון',
        paragraphs: [`שלום${name ? ' ' + name : ''},`, 'כדי להשלים את פתיחת החשבון, לחצו על הכפתור לאימות כתובת המייל.'],
        details: [['מייל', email, true]],
        button: { label: 'אימות המייל', url: `${site}?verify=${token}` },
        note: 'הקישור תקף ל-48 שעות. אם לא פתחתם חשבון, אפשר להתעלם מהמייל.',
    };
}

export function resetMail(site, { name, email, token }) {
    return {
        to: email,
        subject: 'איפוס סיסמה - ניהול מערכת טלפונית',
        title: 'איפוס הסיסמה לחשבון',
        preheader: 'קישור לבחירת סיסמה חדשה',
        paragraphs: [`שלום${name ? ' ' + name : ''},`, 'התקבלה בקשה לאיפוס הסיסמה לחשבון שלך. לחצו על הכפתור כדי לבחור סיסמה חדשה.'],
        details: [['מייל', email, true]],
        button: { label: 'בחירת סיסמה חדשה', url: `${site}?reset=${token}` },
        note: 'הקישור תקף לשעה אחת. אם לא ביקשתם איפוס, אפשר להתעלם מהמייל - הסיסמה לא תשתנה.',
    };
}

export function welcomeMail(site, { name, email, phone, password }) {
    const details = [['מייל', email, true]];
    if (phone) details.push(['טלפון', phone, true]);
    if (password) details.push(['סיסמה', password, true]);
    details.push(['כתובת האתר', site.replace(/^https?:\/\//, ''), true]);
    return {
        to: email,
        subject: 'נפתח לך חשבון - ניהול מערכת טלפונית',
        title: 'נפתח לך חשבון באתר',
        preheader: 'פרטי הכניסה לחשבון החדש',
        paragraphs: [`שלום${name ? ' ' + name : ''},`, 'נפתח עבורך חשבון באתר ניהול המערכת הטלפונית. נכנסים עם המייל או הטלפון והסיסמה:'],
        details,
        button: { label: 'כניסה לאתר', url: site },
        note: `אפשר להיכנס גם בלחיצה על "המשך עם Google" עם החשבון ${email}.`,
    };
}
