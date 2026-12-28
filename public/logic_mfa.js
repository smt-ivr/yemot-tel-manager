// =====================================================================
//  אימות דו-שלבי של ימות - בתוך האתר
//  משתמש בשירות MFASession של ה-API: getMFAMethods -> sendMFA -> validMFA.
//  אפשר עדיין לבחור לאמת באתר של ימות המשיח (הקישור בתחתית החלון).
//  מחליף את handleMfaRequired מ-logic_auth.js.
// =====================================================================
(function () {
    'use strict';

    const YM = 'https://www.call2all.co.il/ym/api/';

    async function mfa(token, params) {
        try {
            const res = await fetch(YM + 'MFASession', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ token, ...params }).toString(),
            });
            return await res.json();
        } catch (e) {
            return { responseStatus: 'EXCEPTION', message: 'אין תקשורת עם ימות' };
        }
    }

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const SEND_LABEL = { SMS: ['fa-comment-sms', 'שלח מסרון'], CALL: ['fa-phone', 'שיחה קולית'], EMAIL: ['fa-envelope', 'שלח מייל'] };
    function typeLabel(t) {
        t = String(t || '').toUpperCase();
        if (t === 'EMAIL') return ['fa-envelope', 'מייל'];
        if (t === 'PHONE' || t === 'PHONE_NUMBER') return ['fa-mobile-screen', 'טלפון'];
        return ['fa-key', 'אחר'];
    }

    let state = null; // { token, onDone, onCancel, label, poll, method, hard }

    // באימות קשיח לא מספיק isPass (שעובר גם באימות רגיל / זכור אותי) - צריך isPassInThisSession
    const passed = r => r && r.responseStatus === 'OK' && (state && state.hard ? r.isPassInThisSession === true : r.isPass === true);

    function modal() { return document.getElementById('mfa-modal'); }
    function body() { return modal().querySelector('.modal-body'); }

    function close() {
        if (state && state.poll) clearInterval(state.poll);
        state = null;
        modal().style.display = 'none';
    }

    // ביטול (סגירה או "מערכת אחרת") - לא נוגע במערכות האחרות
    function cancel(other) {
        const s = state;
        close();
        if (s && s.onCancel) s.onCancel(!!other);
    }

    function canPickOther() {
        return !!(window.accounts && window.accounts.isServer && window.accounts.isServer() && window.accounts.all().length > 1);
    }

    function done(token, check) {
        const s = state;
        close();
        if (s && s.onDone) s.onDone(token, check);
    }

    function yemotLink(token) {
        return `https://call2all.co.il/ym/mfa.php?mode=SSO&ymapitoken=${encodeURIComponent(token)}&callback=https://call2all.co.il`;
    }

    function shell(inner) {
        const t = state.token;
        body().innerHTML = `
            <div class="ym-mfa">
                ${state.label ? `<div class="ym-mfa-sys"><i class="fas fa-building"></i> ${esc(state.label)}</div>` : ''}
                <div class="ym-mfa-msg" hidden></div>
                <div class="ym-mfa-main">${inner}</div>
                <div class="ym-mfa-alt">
                    <a href="${esc(yemotLink(t))}" target="_blank" rel="noopener"><i class="fas fa-arrow-up-right-from-square"></i> או אימות באתר של ימות המשיח</a>
                    <span class="ym-mfa-wait"><i class="fas fa-spinner fa-spin"></i> אחרי אימות שם, האתר ימשיך לבד</span>
                </div>
                ${canPickOther() ? '<button type="button" class="ym-mfa-other"><i class="fas fa-building"></i> בחירת מערכת אחרת</button>' : ''}
            </div>`;
        const o = body().querySelector('.ym-mfa-other');
        if (o) o.onclick = () => cancel(true);
    }

    function say(text, type) {
        const m = body().querySelector('.ym-mfa-msg');
        if (!m) return;
        m.hidden = !text;
        m.className = 'ym-mfa-msg ' + (type || 'error');
        m.textContent = text || '';
    }

    async function loadMethods() {
        shell('<div class="ym-mfa-loading"><i class="fas fa-circle-notch fa-spin"></i> טוען את שיטות האימות...</div>');
        const r = await mfa(state.token, { action: 'getMFAMethods' });
        if (!state) return;
        if (passed(r)) return done(state.token, r);
        const list = (r.mfaMethods || []).filter(m => m.STATUS === 'ACTIVE' && m.TYPE !== 'PASSKEY' && (m.SEND_TYPE || []).some(t => SEND_LABEL[t]));
        if (r.responseStatus !== 'OK' || !list.length) {
            shell(`<p class="ym-mfa-intro">${r.responseStatus !== 'OK' ? 'לא ניתן לטעון את שיטות האימות' + (r.message ? ' (' + esc(r.message) + ')' : '') : 'לא נמצאו שיטות אימות שאפשר להשתמש בהן כאן'}.</p>
                <p class="ym-mfa-intro">אפשר לאמת באתר של ימות המשיח:</p>
                <div class="mfa-link-container"><a class="mfa-btn" href="${esc(yemotLink(state.token))}" target="_blank" rel="noopener">אימות באתר ימות</a></div>`);
            return;
        }
        shell(`<p class="ym-mfa-intro">${state.hard ? 'הטוקן מאומת באימות רגיל בלבד. לאימות קשיח בחר לאן לשלוח קוד אימות:' : 'המערכת מוגנת באימות דו-שלבי. בחר לאן לשלוח קוד אימות:'}</p>
            <div class="ym-mfa-methods">
            ${list.map((m, i) => {
                const [icon, label] = typeLabel(m.TYPE);
                return `<div class="ym-mfa-method">
                    <div class="ym-mfa-method-head"><i class="fas ${icon}"></i><span>${label}</span><b dir="ltr">${esc(m.VALUE || '')}</b></div>
                    ${m.NOTE ? `<div class="ym-mfa-note">${esc(m.NOTE)}</div>` : ''}
                    <div class="ym-mfa-sends">${(m.SEND_TYPE || []).filter(t => SEND_LABEL[t]).map(t =>
                        `<button type="button" class="ym-mfa-send" data-i="${i}" data-t="${t}"><i class="fas ${SEND_LABEL[t][0]}"></i> ${SEND_LABEL[t][1]}</button>`).join('')}</div>
                </div>`;
            }).join('')}
            </div>`);
        body().querySelectorAll('.ym-mfa-send').forEach(b => b.onclick = () => send(list[b.dataset.i], b.dataset.t, b));
    }

    async function send(method, sendType, btn) {
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> שולח...'; }
        const r = await mfa(state.token, { action: 'sendMFA', mfaId: method.ID, mfaSendType: sendType, lang: 'HE' });
        if (!state) return;
        if (r.responseStatus !== 'OK') {
            if (btn) { btn.disabled = false; btn.innerHTML = `<i class="fas ${SEND_LABEL[sendType][0]}"></i> ${SEND_LABEL[sendType][1]}`; }
            return say('שליחת הקוד נכשלה: ' + (r.message || r.responseStatus));
        }
        state.method = method;
        const where = sendType === 'CALL' ? 'בשיחה קולית ל-' : (sendType === 'EMAIL' ? 'במייל ל-' : 'במסרון ל-');
        shell(`<p class="ym-mfa-intro">הקוד נשלח ${where}<b dir="ltr">${esc(method.VALUE || '')}</b></p>
            <form class="ym-mfa-code" autocomplete="one-time-code">
                <input class="simple-input" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="קוד אימות" required>
                <label class="ym-mfa-remember"><input type="checkbox" name="remember" checked> זכור את המכשיר הזה ל-30 יום</label>
                <button class="submit-btn" type="submit">אמת</button>
                <div class="ym-mfa-links">
                    <button type="button" class="ym-mfa-linkbtn" data-resend><i class="fas fa-rotate"></i> שלח שוב</button>
                    <button type="button" class="ym-mfa-linkbtn" data-back><i class="fas fa-arrow-right"></i> שיטה אחרת</button>
                </div>
            </form>`);
        const f = body().querySelector('.ym-mfa-code');
        setTimeout(() => f.code.focus(), 50);
        f.querySelector('[data-back]').onclick = loadMethods;
        f.querySelector('[data-resend]').onclick = () => send(method, sendType, null);
        f.onsubmit = e => { e.preventDefault(); valid(f); };
        // מילוי אוטומטי של קוד מהמסרון בטלפונים שתומכים
        if (sendType === 'SMS' && 'OTPCredential' in window) {
            navigator.credentials.get({ otp: { transport: ['sms'] } }).then(o => {
                if (o && o.code && f.isConnected) { f.code.value = o.code; valid(f); }
            }).catch(() => {});
        }
    }

    async function valid(f) {
        const code = f.code.value.trim();
        if (!code) return say('יש להקיש את הקוד');
        const btn = f.querySelector('[type=submit]');
        btn.disabled = true;
        say('');
        const r = await mfa(state.token, {
            action: 'validMFA', mfaCode: code,
            mfaRememberMe: f.remember.checked ? 1 : 0,
            mfaRememberNote: 'ניהול מערכת טלפונית (smti.uk)',
        });
        if (!state) return;
        btn.disabled = false;
        if (r.responseStatus === 'OK' && r.mfa_valid_status === 'VALID') {
            say('האימות הצליח!', 'success');
            const check = await mfa(state.token, { action: 'isPass' });
            return done(state.token, check.responseStatus === 'OK' ? check : { passReason: 'MFA_PASSED', isPassInThisSession: true });
        }
        if (r.responseStatus === 'OK' && r.mfa_valid_status === 'UNVALID') {
            f.code.value = '';
            f.code.focus();
            return say(`הקוד שגוי. נשארו ${r.mfa_valid_left} ניסיונות`);
        }
        if (r.responseStatus === 'OK' && r.mfa_valid_status === 'OVERTRY') {
            await loadMethods();
            return say('יותר מדי ניסיונות שגויים. יש לשלוח קוד חדש');
        }
        say('האימות נכשל: ' + (r.message || r.responseStatus));
    }

    // פתיחת חלון האימות. onDone(token, check) נקרא אחרי אימות מוצלח (כאן או באתר ימות)
    function open(token, onDone, onCancel, label, hard) {
        if (state && state.poll) clearInterval(state.poll);
        state = { token, onDone, onCancel, label, hard: !!hard };
        modal().style.display = 'flex';
        const x = modal().querySelector('.modal-close-btn');
        if (x) x.onclick = () => cancel(false);
        const h = modal().querySelector('.modal-header h3');
        if (h) h.innerHTML = hard ? '<i class="fas fa-lock"></i> אימות קשיח' : '<i class="fas fa-shield-alt"></i> אימות דו-שלבי';
        loadMethods();
        // אם מאמתים באתר של ימות (או במכשיר אחר) - ממשיכים לבד
        state.poll = setInterval(async () => {
            if (!state || state.token !== token) return;
            const c = await mfa(token, { action: 'isPass' });
            if (!state || state.token !== token) return;
            if (passed(c)) done(token, c);
        }, 3000);
    }

    // מחליף את הפונקציות מ-logic_auth.js
    window.handleMfaRequired = function (token, rememberMe, hard) {
        if (typeof setLoading === 'function') { setLoading(false, 'login-btn'); setLoading(false, 'token-login-btn'); }
        if (typeof showStatus === 'function') showStatus('נדרש אימות דו-שלבי', 'info');
        const acc = window.accounts && window.accounts.all().find(a => a.token === token);
        open(token, (t, check) => finalizeLogin(t, check, rememberMe), () => {
            // אימות קשיח מתוך המערכת: סגירה פשוט משאירה את המצב כמו שהוא
            if (hard) return;
            // בחשבון: חוזרים לבחירת מערכת במקום להיתקע
            if (window.accounts && window.accounts.isServer && window.accounts.isServer() && window.accounts.pickSystem) window.accounts.pickSystem();
        }, acc ? (acc.name ? acc.name + ' · ' + acc.id : acc.id) : '', hard);
    };
    window.closeMfaModal = close;

    // לטוקן חדש (למשל אחרי חידוש אוטומטי): מוודא שעבר אימות, ואם לא - מבקש אימות. מחזיר true/false
    // מחזיר 'ok' (עבר אימות), 'cancel' (המשתמש ביטל), 'other' (ביקש מערכת אחרת), או 'error' (הטוקן לא תקין)
    window.ytmMfaGate = async function (token, label) {
        let c = await mfa(token, { action: 'isPass' });
        if (c.responseStatus === 'OK' && c.isPass === true) return 'ok';
        if (c.responseStatus !== 'OK') return 'error';
        await mfa(token, { action: 'try' });
        c = await mfa(token, { action: 'isPass' });
        if (c.responseStatus === 'OK' && c.isPass === true) return 'ok';
        if (c.responseStatus !== 'OK') return 'error';
        return new Promise(resolve => open(token, () => resolve('ok'), other => resolve(other ? 'other' : 'cancel'), label));
    };
    window.ytmEnsureMfa = async function (token) {
        return (await window.ytmMfaGate(token)) === 'ok';
    };
})();
