// =====================================================================
//  חשבונות ומערכות מרובות
//  - עם חשבון (שם משתמש וסיסמה או Google): המערכות, הסיסמאות והטוקנים
//    נשמרים בשרת (yemot/api), וזמינים מכל מכשיר. טוקן שפג מחודש אוטומטית
//    עם הסיסמה השמורה.
//  - בלי חשבון: המערכות נשמרות בדפדפן בלבד (כמו קודם).
// =====================================================================
(function () {
    'use strict';

    const API = 'api/';                     // יחסי ל-/yemot/
    const SESSION_KEY = 'ytm_session';      // חיבור לחשבון באתר
    const LOCAL_MODE_KEY = 'ytm_local_mode';// המשתמש בחר להמשיך בלי חשבון
    const LAST_SYSTEM_KEY = 'ytm_last_system';
    const LS_KEY = 'ym_accounts';           // מערכות שמורות בדפדפן (מצב בלי חשבון)
    const SS_KEY = 'ym_accounts_session';   // מערכות ללשונית זו בלבד (מצב בלי חשבון)
    const SS_ACTIVE = 'ym_active_token';    // הטוקן הפעיל בלשונית זו
    const SS_ADD_MODE = 'ym_add_mode';

    const store = {
        get(s, k) { try { return s.getItem(k); } catch (e) { return null; } },
        set(s, k, v) { try { s.setItem(k, v); } catch (e) { /* ignore */ } },
        del(s, k) { try { s.removeItem(k); } catch (e) { /* ignore */ } },
    };

    let server = null; // { account, systems } כשמחוברים לחשבון

    function isServer() { return !!server; }
    function session() { return store.get(localStorage, SESSION_KEY); }

    // ---------- קריאות לשרת ----------
    async function api(path, method = 'GET', body) {
        const headers = { 'Content-Type': 'application/json' };
        const s = session();
        if (s) headers.Authorization = 'Bearer ' + s;
        let res, data;
        try {
            res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
            data = await res.json();
        } catch (e) {
            throw new Error('שגיאת תקשורת עם השרת');
        }
        if (res.status === 401 && path !== 'login' && path !== 'google') {
            store.del(localStorage, SESSION_KEY);
            server = null;
        }
        if (!data.ok) throw new Error(data.message || 'שגיאה');
        return data;
    }

    // ---------- רשימת המערכות ----------
    function read(storage, key) {
        try { return JSON.parse(storage.getItem(key) || '[]') || []; } catch (e) { return []; }
    }
    function write(storage, key, list) {
        try { storage.setItem(key, JSON.stringify(list)); } catch (e) { /* ignore */ }
    }

    function fromServer(s) {
        return {
            id: s.number, name: s.name, username: s.number,
            token: s.tokenStatus === 'expired' ? '' : s.token,
            hasPassword: s.hasPassword, persist: true,
        };
    }

    function all() {
        if (server) return server.systems.map(fromServer);
        const persisted = read(localStorage, LS_KEY).map(a => ({ ...a, persist: true }));
        const sess = read(sessionStorage, SS_KEY).map(a => ({ ...a, persist: false }));
        const ids = new Set(persisted.map(a => a.id));
        return [...persisted, ...sess.filter(a => !ids.has(a.id))];
    }

    function saveLocal(list) {
        const strip = ({ persist, ...rest }) => rest;
        write(localStorage, LS_KEY, list.filter(a => a.persist).map(strip));
        write(sessionStorage, SS_KEY, list.filter(a => !a.persist).map(strip));
    }

    function upsertServerCache(sys) {
        const i = server.systems.findIndex(s => s.number === sys.number);
        if (i >= 0) server.systems[i] = sys; else server.systems.push(sys);
    }

    function activeToken() {
        const t = store.get(sessionStorage, SS_ACTIVE);
        if (server) {
            if (t && server.systems.some(s => s.token === t)) return t;
            const last = store.get(localStorage, LAST_SYSTEM_KEY);
            const sys = server.systems.find(s => s.number === last && s.tokenStatus !== 'expired');
            return sys ? sys.token : null;
        }
        return t || store.get(localStorage, 'ym_token');
    }

    function setActive(acc) {
        store.set(sessionStorage, SS_ACTIVE, acc.token);
        if (server) {
            store.set(localStorage, LAST_SYSTEM_KEY, acc.id);
            api('systems/' + encodeURIComponent(acc.id) + '/used', 'POST').catch(() => {});
        } else if (acc.persist) {
            store.set(localStorage, 'ym_token', acc.token);
        }
    }

    function clearActive() {
        store.del(sessionStorage, SS_ACTIVE);
        if (!server) store.del(localStorage, 'ym_token');
    }

    function current() {
        const t = activeToken();
        return t ? (all().find(a => a.token === t) || null) : null;
    }

    // ---------- נקרא מ-logic_auth.js ----------

    // אחרי התחברות מוצלחת למערכת. מחזיר true אם הדף נטען מחדש (ואין להמשיך)
    window.accountsOnLogin = async function (token, userData, rememberMe) {
        const id = String(userData.mainDid || window.lastLoginUsername || token.split(':')[0]);
        const password = window.lastLoginPassword || null;
        window.lastLoginPassword = null;
        const name = userData.name || '';

        if (server) {
            try {
                const r = await api('systems', 'PUT', { number: id, name, token, password: password || undefined });
                upsertServerCache(r.system);
            } catch (e) {
                console.warn('שמירת המערכת בחשבון נכשלה', e);
                upsertServerCache({ number: id, name, token, tokenStatus: 'ok', hasPassword: !!password });
            }
            setActive({ id, token, persist: true });
            // במצב חשבון הטוקנים נשמרים רק בשרת, לא בדפדפן
            store.del(localStorage, 'ym_token');
        } else {
            const list = all();
            const existing = list.find(a => a.id === id);
            const acc = {
                id, token, name,
                username: window.lastLoginUsername || (existing && existing.username) || id,
                persist: !!rememberMe || !!(existing && existing.persist && !window.lastLoginUsername),
                updatedAt: Date.now()
            };
            saveLocal([...list.filter(a => a.id !== id), acc]);
            setActive(acc);
        }

        const adding = store.get(sessionStorage, SS_ADD_MODE) === '1';
        store.del(sessionStorage, SS_ADD_MODE);
        if (adding) { location.reload(); return true; }
        renderSwitcher();
        return false;
    };

    // טוקן לא תקף: אם יש סיסמה שמורה בשרת - מתחברים מחדש אוטומטית. מחזיר טוקן חדש או null
    const reloginTried = new Set();
    window.accountsTryRelogin = async function (token) {
        if (!server || !token || reloginTried.has(token)) return null;
        reloginTried.add(token);
        const sys = server.systems.find(s => s.token === token);
        if (!sys || !sys.hasPassword) return null;
        try {
            const r = await api('systems/' + encodeURIComponent(sys.number) + '/relogin', 'POST');
            upsertServerCache(r.system);
            reloginTried.add(r.system.token);
            store.set(sessionStorage, SS_ACTIVE, r.system.token);
            return r.system.token;
        } catch (e) {
            return null;
        }
    };

    // טוקן לא תקף - המערכת נשארת ברשימה כ"דורשת התחברות"
    let expiredAccount = null;
    window.accountsOnInvalid = function (token) {
        if (!token) return;
        if (server) {
            server.systems.forEach(s => {
                if (s.token === token) {
                    s.tokenStatus = 'expired';
                    expiredAccount = fromServer(s);
                    api('systems/' + encodeURIComponent(s.number) + '/expired', 'POST').catch(() => {});
                }
            });
        } else {
            const list = all();
            list.forEach(a => { if (a.token === token) { a.token = ''; a.needsLogin = true; expiredAccount = a; } });
            saveLocal(list);
        }
        if (store.get(sessionStorage, SS_ACTIVE) === token) store.del(sessionStorage, SS_ACTIVE);
    };

    window.accountsGetActiveToken = activeToken;

    // מסך ההתחברות אחרי שטוקן שמור פג: ממלא את מספר המערכת ומאפשר לחזור למערכות האחרות
    window.accountsAfterInvalidUI = function () {
        if (!expiredAccount) return;
        document.getElementById('username').value = expiredAccount.username || expiredAccount.id;
        if (typeof showStatus === 'function') showStatus('פג תוקף החיבור ל' + (expiredAccount.name || expiredAccount.id) + ' - יש להתחבר מחדש', 'info');
        if (all().some(a => a.token) || server) {
            store.set(sessionStorage, SS_ADD_MODE, '1');
            document.getElementById('login-screen').classList.add('adding-account');
            ensureBackButton();
        }
        setTimeout(() => document.getElementById('password').focus(), 150);
    };

    // כפתור היציאה בכותרת
    window.accountsLogoutCurrent = async function (token) {
        if (server) {
            // יציאה מהחשבון. המערכות והטוקנים נשארים שמורים בשרת
            if (!confirm('להתנתק מהחשבון?\nהמערכות יישארו שמורות בחשבון ויהיו זמינות בכניסה הבאה.')) return;
            try { await api('logout', 'POST'); } catch (e) { /* ignore */ }
            store.del(localStorage, SESSION_KEY);
            store.del(sessionStorage, SS_ACTIVE);
            store.del(localStorage, 'ym_token');
            store.del(localStorage, LAST_SYSTEM_KEY);
            store.del(sessionStorage, 'fm_clipboard');
            location.reload();
            return;
        }
        if (token) fetch(`${API_BASE}/Logout?token=${encodeURIComponent(token)}`).catch(() => {});
        const list = all().filter(a => a.token !== token || !token);
        saveLocal(list);
        clearActive();
        const next = list.find(a => a.token);
        if (next) setActive(next);
        location.reload();
    };

    // ---------- פעולות משתמש ----------

    async function switchTo(id) {
        let acc = all().find(a => a.id === id);
        if (!acc) return;
        if (!acc.token && server && acc.hasPassword) {
            // מנסים לחדש את הטוקן עם הסיסמה השמורה לפני שמבקשים להתחבר
            showSwitching(acc);
            try {
                const r = await api('systems/' + encodeURIComponent(id) + '/relogin', 'POST');
                upsertServerCache(r.system);
                acc = fromServer(r.system);
            } catch (e) {
                hideSwitching();
            }
        }
        if (!acc.token) return addAccount(acc.username);
        if (acc.token === activeToken()) return closeMenu();
        // לוח ההעתקה של סייר הקבצים שייך למערכת הקודמת
        store.del(sessionStorage, 'fm_clipboard');
        setActive(acc);
        showSwitching(acc);
        location.reload();
    }

    async function removeAccount(id) {
        const acc = all().find(a => a.id === id);
        if (!acc) return;
        const isCurrent = acc.token && acc.token === activeToken();
        const label = acc.name ? `${acc.name} (${acc.id})` : acc.id;
        if (!confirm(`להסיר את המערכת ${label} מהרשימה?` + (server ? '\nהמערכת והסיסמה שלה יימחקו מהחשבון.' : '') + (isCurrent ? '\nזו המערכת הפעילה.' : ''))) return;
        if (acc.token) fetch(`${API_BASE}/Logout?token=${encodeURIComponent(acc.token)}`).catch(() => {});
        if (server) {
            try { await api('systems/' + encodeURIComponent(id), 'DELETE'); }
            catch (e) { return alert('ההסרה נכשלה: ' + e.message); }
            server.systems = server.systems.filter(s => s.number !== id);
            if (isCurrent) {
                store.del(sessionStorage, SS_ACTIVE);
                store.del(localStorage, LAST_SYSTEM_KEY);
                const next = all().find(a => a.token);
                if (next) setActive(next);
                location.reload();
                return;
            }
        } else {
            if (isCurrent) return window.accountsLogoutCurrent(acc.token);
            saveLocal(all().filter(a => a.id !== id));
        }
        renderSwitcher();
        openMenu();
    }

    function addAccount(prefillUser) {
        closeMenu();
        store.set(sessionStorage, SS_ADD_MODE, '1');
        document.getElementById('dashboard-screen').style.display = 'none';
        const login = document.getElementById('login-screen');
        login.style.display = 'flex';
        login.classList.add('adding-account');
        document.getElementById('username').value = typeof prefillUser === 'string' ? prefillUser : '';
        document.getElementById('password').value = '';
        document.getElementById('manual-token').value = '';
        // כפתורי ההתחברות נשארים נעולים מההתחברות הקודמת
        if (typeof setLoading === 'function') { setLoading(false, 'login-btn'); setLoading(false, 'token-login-btn'); }
        if (typeof switchTab === 'function') { try { switchTab('user-pass'); } catch (e) { /* ignore */ } }
        if (typeof showStatus === 'function') showStatus(typeof prefillUser === 'string' ? 'פג תוקף החיבור למערכת זו - יש להתחבר מחדש' : 'הוספת מערכת ' + (server ? 'לחשבון' : 'נוספת'), 'info');
        ensureBackButton();
        setTimeout(() => {
            const u = document.getElementById('username');
            (u.value ? document.getElementById('password') : u).focus();
        }, 50);
    }

    function cancelAdd() {
        store.del(sessionStorage, SS_ADD_MODE);
        const login = document.getElementById('login-screen');
        login.classList.remove('adding-account');
        if (current() && current().token && document.getElementById('current-token-display').value) {
            login.style.display = 'none';
            document.getElementById('dashboard-screen').style.display = 'flex';
            return;
        }
        // אין מערכת פעילה (למשל פג תוקף) - עוברים למערכת תקינה אחרת
        const other = all().find(a => a.token);
        if (other) { setActive(other); showSwitching(other); location.reload(); }
        else if (server) showSystemsHint();
    }

    function ensureBackButton() {
        let b = document.getElementById('accBackBtn');
        const hasOther = all().some(a => a.token) || !!document.getElementById('current-token-display').value;
        if (!b) {
            const box = document.querySelector('#login-screen .login-body');
            if (!box) return;
            b = document.createElement('button');
            b.id = 'accBackBtn';
            b.className = 'acc-back-btn';
            b.type = 'button';
            b.onclick = cancelAdd;
            box.appendChild(b);
        }
        b.innerHTML = '<i class="fas fa-arrow-right"></i> ' + (hasOther ? 'חזרה למערכת הנוכחית' : 'ביטול');
        b.style.display = hasOther ? '' : 'none';
    }

    function showSwitching(acc) {
        const splash = document.getElementById('app-splash-screen');
        if (!splash) return;
        const t = splash.querySelector('.splash-text');
        if (t) t.textContent = 'עובר למערכת ' + (acc.name || acc.id) + '...';
        splash.classList.remove('hidden-splash');
    }
    function hideSwitching() {
        const splash = document.getElementById('app-splash-screen');
        if (splash) splash.classList.add('hidden-splash');
    }

    // ---------- תפריט בחירת מערכת בכותרת ----------
    let menuOpen = false;

    function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }

    function renderSwitcher() {
        const row = document.querySelector('#dashboard-screen .user-info-row');
        if (!row) return;
        let wrap = document.getElementById('accSwitcher');
        if (!wrap) {
            wrap = document.createElement('div');
            wrap.id = 'accSwitcher';
            wrap.className = 'acc-switcher';
            row.prepend(wrap);
            document.addEventListener('click', e => { if (menuOpen && !wrap.contains(e.target)) closeMenu(); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
        }
        const cur = current();
        const list = all();
        const title = cur ? (cur.name || cur.id) : 'מערכת';
        const accName = server ? (server.account.displayName || server.account.username) : '';
        wrap.innerHTML = `
            <button class="acc-current" type="button" title="החלפת מערכת">
                <i class="fas fa-building acc-icon"></i>
                <span class="acc-current-text">
                    <span class="acc-current-name">${esc(title)}</span>
                    ${cur && cur.name ? `<span class="acc-current-id">${esc(cur.id)}</span>` : ''}
                </span>
                ${list.length > 1 ? `<span class="acc-count">${list.length}</span>` : ''}
                <i class="fas fa-chevron-down acc-caret"></i>
            </button>
            <div class="acc-menu hidden">
                <div class="acc-menu-head">
                    ${server
                        ? `<i class="fas fa-cloud acc-cloud"></i><span><b>${esc(accName)}</b><small>${server.account.googleEmail ? esc(server.account.googleEmail) : 'המערכות שמורות בחשבון'}</small></span>`
                        : `<i class="fas fa-laptop acc-cloud local"></i><span><b>המערכות שלי</b><small>שמורות בדפדפן זה בלבד</small></span>`}
                </div>
                <div class="acc-list">
                    ${list.map(a => `
                        <div class="acc-row ${cur && a.id === cur.id ? 'active' : ''} ${a.token ? '' : 'expired'}" data-id="${esc(a.id)}">
                            <button class="acc-pick" type="button" data-id="${esc(a.id)}">
                                <i class="fas ${cur && a.id === cur.id ? 'fa-circle-check' : (a.token ? 'fa-circle' : 'fa-circle-exclamation')}"></i>
                                <span class="acc-row-text">
                                    <span class="acc-row-name">${esc(a.name || a.id)}</span>
                                    <span class="acc-row-sub">${esc(a.id)}${a.token ? '' : (a.hasPassword ? ' · יתחבר מחדש אוטומטית' : ' · נדרשת התחברות')}${a.persist ? '' : ' · ללשונית זו בלבד'}</span>
                                </span>
                            </button>
                            <button class="acc-remove" type="button" data-remove="${esc(a.id)}" title="הסר מהרשימה"><i class="fas fa-xmark"></i></button>
                        </div>`).join('') || '<div class="acc-empty">אין עדיין מערכות</div>'}
                </div>
                <button class="acc-add" type="button"><i class="fas fa-plus"></i> הוסף מערכת</button>
                <div class="acc-menu-foot">
                    ${server
                        ? `${server.account.googleEmail ? '' : '<button type="button" class="acc-link" data-act="google"><i class="fab fa-google"></i> קשר חשבון Google</button>'}
                           <button type="button" class="acc-link danger" data-act="signout"><i class="fas fa-right-from-bracket"></i> התנתק מהחשבון</button>`
                        : `<button type="button" class="acc-link" data-act="cloud"><i class="fas fa-cloud-arrow-up"></i> שמירה בחשבון - גישה מכל מכשיר</button>`}
                </div>
            </div>`;

        wrap.querySelector('.acc-current').onclick = e => { e.stopPropagation(); menuOpen ? closeMenu() : openMenu(); };
        wrap.querySelector('.acc-add').onclick = e => { e.stopPropagation(); addAccount(); };
        wrap.querySelectorAll('.acc-pick').forEach(b => b.onclick = e => { e.stopPropagation(); switchTo(b.dataset.id); });
        wrap.querySelectorAll('.acc-remove').forEach(b => b.onclick = e => { e.stopPropagation(); removeAccount(b.dataset.remove); });
        wrap.querySelectorAll('.acc-link').forEach(b => b.onclick = e => {
            e.stopPropagation();
            closeMenu();
            if (b.dataset.act === 'signout') window.accountsLogoutCurrent();
            if (b.dataset.act === 'cloud') { store.del(localStorage, LOCAL_MODE_KEY); store.set(sessionStorage, 'ytm_show_gate', '1'); location.reload(); }
            if (b.dataset.act === 'google') linkGoogle();
        });
    }

    function openMenu() {
        const m = document.querySelector('#accSwitcher .acc-menu');
        if (m) { m.classList.remove('hidden'); menuOpen = true; }
    }
    function closeMenu() {
        const m = document.querySelector('#accSwitcher .acc-menu');
        if (m) m.classList.add('hidden');
        menuOpen = false;
    }

    // החיבור פג תוקף - מנסים לחדש אוטומטית, אחרת מתחברים מחדש לאותה מערכת
    async function reloginCurrent() {
        const cur = current();
        const modal = document.getElementById('session-expired-modal');
        if (modal) modal.style.display = 'none';
        if (!cur) return logout();
        const fresh = await window.accountsTryRelogin(cur.token);
        if (fresh) { location.reload(); return; }
        window.accountsOnInvalid(cur.token);
        clearActive();
        addAccount(cur.username || cur.id);
    }

    // ---------- Google ----------
    let googleClientId = null;
    let gsiLoading = null;

    function loadGsi() {
        if (window.google && google.accounts && google.accounts.id) return Promise.resolve();
        if (!gsiLoading) {
            gsiLoading = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'https://accounts.google.com/gsi/client?hl=he';
                s.async = true;
                s.onload = resolve;
                s.onerror = () => reject(new Error('טעינת Google נכשלה'));
                document.head.appendChild(s);
            });
        }
        return gsiLoading;
    }

    async function renderGoogleButton(el, onCredential) {
        if (!googleClientId) return false;
        try { await loadGsi(); } catch (e) { return false; }
        google.accounts.id.initialize({ client_id: googleClientId, callback: r => onCredential(r.credential), ux_mode: 'popup' });
        el.innerHTML = '';
        google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', locale: 'he', width: Math.min(el.clientWidth || 300, 400) });
        return true;
    }

    function linkGoogle() {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.style.display = 'flex';
        overlay.innerHTML = `<div class="modal-box"><div class="modal-header"><h3><i class="fab fa-google"></i> קישור חשבון Google</h3><button class="modal-close-btn"><i class="fas fa-times"></i></button></div>
            <div class="modal-body"><p>לאחר הקישור ניתן יהיה להיכנס לחשבון גם עם Google.</p><div class="gate-google-btn"></div><p class="gate-msg"></p></div></div>`;
        document.body.appendChild(overlay);
        overlay.querySelector('.modal-close-btn').onclick = () => overlay.remove();
        renderGoogleButton(overlay.querySelector('.gate-google-btn'), async cred => {
            try {
                const r = await api('google/link', 'POST', { credential: cred });
                server.account = r.account;
                overlay.remove();
                renderSwitcher();
            } catch (e) { overlay.querySelector('.gate-msg').textContent = e.message; }
        });
    }

    // ---------- מסך כניסה לחשבון ----------
    function showGate() {
        return new Promise(resolve => {
            const splash = document.getElementById('app-splash-screen');
            if (splash) splash.classList.add('hidden-splash');

            const gate = document.createElement('div');
            gate.id = 'account-screen';
            gate.className = 'login-wrapper';
            gate.innerHTML = `
                <div class="login-box gate-box">
                    <div class="login-header">
                        <h2><i class="fas fa-user-circle"></i> כניסה לחשבון</h2>
                        <div class="gate-sub">כל המערכות שלך במקום אחד, מכל מכשיר</div>
                    </div>
                    <div class="tabs">
                        <button class="tab-link active" data-tab="login" type="button">התחברות</button>
                        <button class="tab-link" data-tab="register" type="button">חשבון חדש</button>
                    </div>
                    <form class="login-body gate-body" autocomplete="on">
                        <div class="status-msg default gate-status"><span>התחבר לחשבון כדי לראות את המערכות שלך</span></div>
                        <div class="input-group gate-only-register" style="display:none">
                            <label>שם להצגה</label>
                            <div class="input-wrapper"><input type="text" class="simple-input" name="displayName" placeholder="לא חובה" autocomplete="name"><i class="fas fa-id-badge icon-right"></i></div>
                        </div>
                        <div class="input-group">
                            <label>שם משתמש</label>
                            <div class="input-wrapper"><input type="text" class="simple-input" name="username" placeholder="שם משתמש או מייל" autocomplete="username" required><i class="fas fa-user icon-right"></i></div>
                        </div>
                        <div class="input-group">
                            <label>סיסמה</label>
                            <div class="input-wrapper"><input type="password" class="simple-input" name="password" placeholder="סיסמה" autocomplete="current-password" required><i class="fas fa-lock icon-right"></i></div>
                        </div>
                        <button class="submit-btn gate-submit" type="submit">
                            <span class="btn-loader" style="display:none;"><i class="fas fa-circle-notch fa-spin"></i></span>
                            <span class="btn-text">התחבר</span>
                        </button>
                        <div class="gate-or"><span>או</span></div>
                        <div class="gate-google-btn"></div>
                        <button type="button" class="gate-skip">המשך בלי חשבון (המערכות יישמרו בדפדפן זה בלבד)</button>
                    </form>
                </div>`;
            document.body.appendChild(gate);
            document.getElementById('login-screen').style.display = 'none';

            let mode = 'login';
            const form = gate.querySelector('form');
            const status = gate.querySelector('.gate-status');
            const btn = gate.querySelector('.gate-submit');
            const say = (text, type = 'default') => { status.className = 'status-msg gate-status ' + type; status.querySelector('span').textContent = text; };
            const busy = on => {
                btn.disabled = on;
                btn.querySelector('.btn-loader').style.display = on ? 'inline-block' : 'none';
                btn.querySelector('.btn-text').style.display = on ? 'none' : 'inline-block';
            };

            gate.querySelectorAll('.tab-link').forEach(t => t.onclick = () => {
                mode = t.dataset.tab;
                gate.querySelectorAll('.tab-link').forEach(x => x.classList.toggle('active', x === t));
                gate.querySelector('.gate-only-register').style.display = mode === 'register' ? '' : 'none';
                btn.querySelector('.btn-text').textContent = mode === 'register' ? 'צור חשבון' : 'התחבר';
                form.password.autocomplete = mode === 'register' ? 'new-password' : 'current-password';
                say(mode === 'register' ? 'בחר שם משתמש וסיסמה לחשבון החדש' : 'התחבר לחשבון כדי לראות את המערכות שלך');
                form.username.focus();
            });

            async function done(r) {
                store.set(localStorage, SESSION_KEY, r.session);
                store.del(localStorage, LOCAL_MODE_KEY);
                say('מחובר! טוען את המערכות...', 'success');
                await loadServer();
                await migrateLocal();
                gate.remove();
                resolve();
            }

            form.onsubmit = async e => {
                e.preventDefault();
                const body = { username: form.username.value.trim(), password: form.password.value };
                if (mode === 'register') body.displayName = form.displayName.value.trim();
                if (!body.username || !body.password) return say('יש למלא שם משתמש וסיסמה', 'error');
                busy(true);
                try { await done(await api(mode, 'POST', body)); }
                catch (err) { say(err.message, 'error'); busy(false); }
            };

            gate.querySelector('.gate-skip').onclick = () => {
                store.set(localStorage, LOCAL_MODE_KEY, '1');
                gate.remove();
                resolve();
            };

            const gBox = gate.querySelector('.gate-google-btn');
            renderGoogleButton(gBox, async cred => {
                say('מתחבר עם Google...', 'info');
                try { await done(await api('google', 'POST', { credential: cred })); }
                catch (err) { say(err.message, 'error'); }
            }).then(ok => { if (!ok) { gBox.remove(); gate.querySelector('.gate-or').remove(); } });

            setTimeout(() => form.username.focus(), 100);
        });
    }

    async function loadServer() {
        const r = await api('me');
        server = { account: r.account, systems: r.systems };
    }

    // מערכות שנשמרו קודם בדפדפן עוברות לחשבון
    async function migrateLocal() {
        const local = [...read(localStorage, LS_KEY), ...read(sessionStorage, SS_KEY)];
        if (!local.length) return;
        for (const a of local) {
            if (server.systems.some(s => s.number === a.id)) continue;
            try {
                const r = await api('systems', 'PUT', { number: a.id, name: a.name || '', token: a.token || '' });
                upsertServerCache(r.system);
            } catch (e) { /* ignore */ }
        }
        store.del(localStorage, LS_KEY);
        store.del(sessionStorage, SS_KEY);
        store.del(localStorage, 'ym_token');
    }

    // במצב "בלי חשבון": קישור במסך ההתחברות של ימות לחזרה לכניסה לחשבון / Google
    function addGateLink() {
        const box = document.querySelector('#login-screen .login-body');
        if (!box || document.getElementById('gateLink')) return;
        const b = document.createElement('button');
        b.id = 'gateLink';
        b.type = 'button';
        b.className = 'gate-skip gate-back-link';
        b.innerHTML = '<i class="fas fa-cloud"></i> כניסה לחשבון או עם Google';
        b.onclick = () => {
            store.del(localStorage, LOCAL_MODE_KEY);
            store.set(sessionStorage, 'ytm_show_gate', '1');
            location.reload();
        };
        box.appendChild(b);
    }

    function showSystemsHint() {
        if (typeof showStatus === 'function') showStatus('הוסף את המערכת הראשונה לחשבון שלך', 'info');
    }

    // נקרא מ-logic_auth.js לפני ההתחברות האוטומטית
    window.accountsInit = async function () {
        try {
            const cfg = await fetch(API + 'config').then(r => r.json());
            googleClientId = cfg.googleClientId || null;
        } catch (e) { /* השרת לא זמין - ממשיכים במצב בדפדפן */ return; }

        // כניסה עם טוקן/סיסמה בכתובת - לא מציגים את מסך החשבון
        const q = new URLSearchParams(location.search);
        const viaUrl = q.get('token') || q.get('username') || q.get('user');

        if (session()) {
            try { await loadServer(); } catch (e) { server = null; }
        }
        if (!server && !viaUrl && (store.get(localStorage, LOCAL_MODE_KEY) !== '1' || store.get(sessionStorage, 'ytm_show_gate') === '1')) {
            store.del(sessionStorage, 'ytm_show_gate');
            await showGate();
        }
        if (!server) { addGateLink(); return; }
        document.body.classList.add('ytm-cloud');

        // המערכת הפעילה פגה? מחדשים עם הסיסמה השמורה לפני הטעינה
        if (!activeToken() && server.systems.length) {
            const last = store.get(localStorage, LAST_SYSTEM_KEY);
            const target = server.systems.find(s => s.number === last) || server.systems[0];
            if (target.tokenStatus === 'expired' && target.hasPassword) {
                try {
                    const r = await api('systems/' + encodeURIComponent(target.number) + '/relogin', 'POST');
                    upsertServerCache(r.system);
                } catch (e) { /* יוצג מסך התחברות */ }
            }
            const ok = server.systems.find(s => s.number === target.number && s.tokenStatus !== 'expired') || server.systems.find(s => s.tokenStatus !== 'expired');
            if (ok) setActive(fromServer(ok));
            else if (target) { expiredAccount = fromServer(target); }
        }
        if (!server.systems.length) {
            setTimeout(showSystemsHint, 300);
        }
    };

    window.accounts = { all, current, switchTo, addAccount, removeAccount, renderSwitcher, reloginCurrent, isServer };
})();
