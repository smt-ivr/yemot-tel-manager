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
        if (!data.ok) { const err = new Error(data.message || 'שגיאה'); err.data = data; throw err; }
        return data;
    }

    // ---------- רשימת המערכות ----------
    function read(storage, key) {
        try { return JSON.parse(storage.getItem(key) || '[]') || []; } catch (e) { return []; }
    }
    function write(storage, key, list) {
        try { storage.setItem(key, JSON.stringify(list)); } catch (e) { /* ignore */ }
    }

    // אפשר לחדש חיבור לבד: יש טוקן קבוע (נבדק ראשון) או סיסמה שמורה
    const canRenew = s => !!(s && (s.hasPassword || s.hasPermToken || s.canRenew));

    function fromServer(s) {
        return {
            id: s.number, name: s.name, username: s.number,
            token: s.tokenStatus === 'expired' ? '' : s.token,
            hasPassword: s.hasPassword, canRenew: canRenew(s), persist: true,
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
        if (window.ytmRouteSetSystem) window.ytmRouteSetSystem(acc.id);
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
        // לכניסה לאתר ימות במצב דפדפן (נשמר ללשונית זו בלבד)
        if (password && !server) store.set(sessionStorage, 'ytm_site_pw_' + id, password);
        const name = userData.name || '';

        if (server) {
            try {
                // שם שהמשתמש קבע בניהול החשבון לא נדרס בשם מימות
                const known = server.systems.find(s => s.number === id);
                const r = await api('systems', 'PUT', { number: id, name: known && known.name ? undefined : name, token, password: password || undefined });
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
    const reloginAt = new Map(); // מונע לולאה: ניסיון אחד לכל מערכת בדקה
    window.accountsTryRelogin = async function (token) {
        if (!server || !token) return null;
        const sys = server.systems.find(s => s.token === token);
        if (!sys || !canRenew(sys)) return null;
        const last = reloginAt.get(sys.number) || 0;
        if (Date.now() - last < 60000) return null;
        reloginAt.set(sys.number, Date.now());
        try {
            const r = await api('systems/' + encodeURIComponent(sys.number) + '/relogin', 'POST');
            upsertServerCache(r.system);
            store.set(sessionStorage, SS_ACTIVE, r.system.token);
            return r.system.token;
        } catch (e) {
            return null;
        }
    };

    // החיבור פג באמצע העבודה: מחליפים את הטוקן בכל הדף בלי טעינה מחדש
    function applyToken(fresh) {
        store.set(sessionStorage, SS_ACTIVE, fresh);
        try { currentUserToken = fresh; } catch (e) { /* ignore */ } // eslint-disable-line no-undef
        window.isSessionExpired = false;
        const modal = document.getElementById('session-expired-modal');
        if (modal) modal.style.display = 'none';
        const disp = document.getElementById('current-token-display');
        if (disp) disp.value = fresh;
        if (typeof FM_CONFIG !== 'undefined') {
            FM_CONFIG.token = fresh;
            if (typeof loadDirectory === 'function') loadDirectory(FM_CONFIG.currentPath || '/');
        }
        if (typeof startPolling === 'function') startPolling();
        renderSwitcher();
    }

    window.accountsAutoRelogin = async function (token) {
        const fresh = await window.accountsTryRelogin(token);
        if (!fresh) return null;
        // טוקן חדש של מערכת עם אימות דו-שלבי צריך לעבור אימות
        if (window.ytmEnsureMfa && !(await window.ytmEnsureMfa(fresh))) return null;
        applyToken(fresh);
        if (window.fmToast) window.fmToast('החיבור למערכת חודש אוטומטית', 'info');
        return fresh;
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
            // מנהל שצופה בחשבון של משתמש - חוזרים לחשבון המנהל
            if (store.get(localStorage, ADMIN_BACK_KEY)) return stopImpersonate();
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

    // כניסה למערכת בחשבון: חידוש חיבור אם צריך, ואימות דו-שלבי לפני שעוזבים את המערכת הנוכחית.
    // מחזיר 'ok' (המשך טעינה), 'reload', 'cancel' או 'other'
    async function enterSystem(id, initial) {
        let sys = server.systems.find(s => s.number === id);
        if (!sys) return 'cancel';
        const label = sys.name ? sys.name + ' · ' + id : id;
        if (sys.tokenStatus === 'expired' || !sys.token) {
            if (!canRenew(sys)) { closePicker(); addAccount(id); return 'cancel'; }
            try {
                const r = await api('systems/' + encodeURIComponent(id) + '/relogin', 'POST');
                upsertServerCache(r.system);
                sys = r.system;
            } catch (e) {
                pickerMsg('החיבור למערכת ' + label + ' נכשל: ' + e.message + '. אפשר לעדכן סיסמה או טוקן בניהול החשבון');
                return 'cancel';
            }
        }
        if (!initial && sys.token === activeToken() && dashboardShown()) { closePicker(); closeMenu(); return 'cancel'; }
        const gate = window.ytmMfaGate ? await window.ytmMfaGate(sys.token, label) : 'ok';
        if (gate === 'other' && !document.getElementById('system-picker')) pickSystem();
        if (gate === 'cancel' || gate === 'other') return gate;
        if (gate === 'error' && canRenew(sys)) {
            // טוקן שנפסל אצל ימות - מנסים פעם אחת לחדש עם הסיסמה
            try {
                const r = await api('systems/' + encodeURIComponent(id) + '/relogin', 'POST');
                upsertServerCache(r.system);
                sys = r.system;
                const g2 = window.ytmMfaGate ? await window.ytmMfaGate(sys.token, label) : 'ok';
                if (g2 === 'other' && !document.getElementById('system-picker')) pickSystem();
                if (g2 === 'cancel' || g2 === 'other') return g2;
            } catch (e) { /* ימשיך למסך ההתחברות של המערכת */ }
        }
        store.del(sessionStorage, 'fm_clipboard');
        setActive(fromServer(sys));
        if (initial) { showSwitching(fromServer(sys)); closePicker(); return 'ok'; }
        showSwitching(fromServer(sys));
        location.reload();
        return 'reload';
    }

    function dashboardShown() {
        const d = document.getElementById('dashboard-screen'), t = document.getElementById('current-token-display');
        return !!(d && t && t.value && d.style.display !== 'none');
    }

    // ---------- מסך בחירת מערכת ----------
    let pickerResolve = null;
    function closePicker() {
        const el = document.getElementById('system-picker');
        if (el) el.remove();
        document.body.classList.remove('ytm-picking');
        if (pickerResolve) { const r = pickerResolve; pickerResolve = null; r(); }
    }
    function pickerMsg(text, type) {
        const m = document.querySelector('#system-picker .sp-msg');
        if (!m) { if (text) alert(text); return; }
        m.hidden = !text;
        m.className = 'sp-msg ' + (type || 'error');
        m.textContent = text || '';
    }
    // initial: בתחילת הטעינה, לפני שנכנסים למערכת (מחזיר Promise שמתממש אחרי הבחירה)
    function pickSystem(opts) {
        opts = opts || {};
        if (!server) return Promise.resolve();
        closeMenu();
        const old = document.getElementById('system-picker');
        if (old) old.remove();
        const splash = document.getElementById('app-splash-screen');
        if (splash) splash.classList.add('hidden-splash');
        const cur = opts.initial ? null : current();
        const hasDash = !opts.initial && dashboardShown();
        const a = server.account;
        const el = document.createElement('div');
        el.id = 'system-picker';
        el.className = 'login-wrapper';
        const status = s => s.tokenStatus === 'expired'
            ? (canRenew(s) ? '<span class="sp-st warn">יתחבר מחדש אוטומטית</span>' : '<span class="sp-st bad">נדרשת התחברות</span>')
            : (s.authType === 'permanent' ? '<span class="sp-st ok">טוקן קבוע</span>' : '<span class="sp-st ok">מחובר</span>');
        const last = store.get(localStorage, LAST_SYSTEM_KEY);
        el.innerHTML = `
            <div class="login-box gate-box sp-box">
                <div class="login-header"><h2><i class="fas fa-building"></i> בחירת מערכת</h2><div class="gate-sub">${esc(a.displayName || a.email || '')}</div></div>
                <div class="login-body sp-body">
                    <div class="sp-msg" hidden></div>
                    ${server.systems.length > 3 ? `<div class="sys-search"><i class="fas fa-magnifying-glass"></i><input type="search" class="simple-input" placeholder="חיפוש לפי שם או מספר..." autocomplete="off"><span class="sys-count"></span></div>` : ''}
                    <div class="sp-list">
                        ${server.systems.map(s => `
                            <button type="button" class="sp-item ${cur && cur.id === s.number ? 'current' : ''} ${!cur && s.number === last ? 'last' : ''}" data-n="${esc(s.number)}" data-q="${esc(searchKey(s.name, s.number))}">
                                <i class="fas ${cur && cur.id === s.number ? 'fa-circle-check' : 'fa-phone-volume'} sp-ic"></i>
                                <span class="sp-text"><b>${esc(s.name || s.number)}</b><small dir="ltr">${esc(s.number)}</small></span>
                                ${cur && cur.id === s.number ? '<span class="sp-st cur">פעילה כעת</span>' : status(s)}
                                <i class="fas fa-chevron-left sp-go"></i>
                            </button>`).join('') || '<div class="acc-empty">אין עדיין מערכות בחשבון</div>'}
                    </div>
                    <div class="sp-actions">
                        <button type="button" class="am-btn" data-sp="add"><i class="fas fa-plus"></i><span>הוסף מערכת</span></button>
                        <button type="button" class="am-btn" data-sp="vault"><i class="fas fa-table-list"></i><span>המערכות והסיסמאות</span></button>
                        <button type="button" class="am-btn" data-sp="manage"><i class="fas fa-gear"></i><span>ניהול חשבון</span></button>
                        ${a.role === 'admin' ? '<button type="button" class="am-btn" data-sp="admin"><i class="fas fa-users-gear"></i><span>ניהול משתמשים</span></button>' : ''}
                    </div>
                    <div class="gate-links">
                        ${hasDash ? '<button type="button" class="gate-link" data-sp="back"><i class="fas fa-arrow-right"></i> חזרה למערכת הנוכחית</button>' : ''}
                        <button type="button" class="gate-link" data-sp="out">יציאה מהחשבון</button>
                    </div>
                </div>
            </div>`;
        document.body.appendChild(el);
        document.body.classList.add('ytm-picking');
        bindSearch(el.querySelector('.sys-search'), el.querySelectorAll('.sp-item'), el.querySelector('.sp-list'));
        let busy = false;
        el.querySelectorAll('.sp-item').forEach(b => b.onclick = async () => {
            if (busy) return;
            busy = true;
            pickerMsg('');
            el.querySelectorAll('.sp-item').forEach(x => x.classList.toggle('loading', x === b));
            const ic = b.querySelector('.sp-ic'), icOld = ic.className;
            ic.className = 'fas fa-circle-notch fa-spin sp-ic';
            try {
                const r = await enterSystem(b.dataset.n, !!opts.initial);
                if (r === 'cancel' && document.getElementById('system-picker')) pickerMsg('האימות בוטל. אפשר לבחור מערכת אחרת', 'info');
            } finally {
                busy = false;
                if (b.isConnected) { ic.className = icOld; b.classList.remove('loading'); }
            }
        });
        el.querySelectorAll('[data-sp]').forEach(b => b.onclick = () => {
            const act = b.dataset.sp;
            if (act === 'back') return closePicker();
            if (act === 'out') return window.accountsLogoutCurrent();
            if (act === 'manage') return openManager();
            if (act === 'vault') return openVault();
            if (act === 'admin') return openAdmin();
            if (act === 'add') {
                if (opts.initial) { store.set(sessionStorage, 'ytm_pick_add', '1'); closePicker(); return; }
                closePicker(); return addAccount();
            }
        });
        if (opts.initial) return new Promise(r => { pickerResolve = r; });
        return Promise.resolve();
    }

    async function switchTo(id) {
        let acc = all().find(a => a.id === id);
        if (!acc) return;
        if (server) { closeMenu(); return enterSystem(id, false); }
        if (!acc.token && server && canRenew(acc)) {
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
        if (server) { if (server.systems.length) pickSystem(); else showSystemsHint(); return; }
        const other = all().find(a => a.token);
        if (other) { setActive(other); showSwitching(other); location.reload(); }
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
            const accName = server ? (server.account.displayName || server.account.email || '') : '';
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
                        ? `<i class="fas fa-cloud acc-cloud"></i><span><b>${esc(accName)}</b><small>${server.account.email ? esc(server.account.email) : 'המערכות שמורות בחשבון'}</small></span>`
                        : `<i class="fas fa-laptop acc-cloud local"></i><span><b>המערכות שלי</b><small>שמורות בדפדפן זה בלבד</small></span>`}
                </div>
                ${list.length > 4 ? `<div class="sys-search acc-search"><i class="fas fa-magnifying-glass"></i><input type="search" class="simple-input" placeholder="חיפוש מערכת..." autocomplete="off"><span class="sys-count"></span></div>` : ''}
                <div class="acc-list">
                    ${list.map(a => `
                        <div class="acc-row ${cur && a.id === cur.id ? 'active' : ''} ${a.token ? '' : 'expired'}" data-id="${esc(a.id)}" data-q="${esc(searchKey(a.name, a.id))}">
                            <button class="acc-pick" type="button" data-id="${esc(a.id)}">
                                <i class="fas ${cur && a.id === cur.id ? 'fa-circle-check' : (a.token ? 'fa-circle' : 'fa-circle-exclamation')}"></i>
                                <span class="acc-row-text">
                                    <span class="acc-row-name">${esc(a.name || a.id)}</span>
                                    <span class="acc-row-sub">${esc(a.id)}${a.token ? '' : (canRenew(a) ? ' · יתחבר מחדש אוטומטית' : ' · נדרשת התחברות')}${a.persist ? '' : ' · ללשונית זו בלבד'}</span>
                                </span>
                            </button>
                            <button class="acc-remove" type="button" data-remove="${esc(a.id)}" title="הסר מהרשימה"><i class="fas fa-xmark"></i></button>
                        </div>`).join('') || '<div class="acc-empty">אין עדיין מערכות</div>'}
                </div>
                ${cur ? `<button class="acc-add acc-site" type="button"><i class="fas fa-arrow-up-right-from-square"></i> כניסה לאתר ימות - ${esc(cur.name || cur.id)}</button>` : ''}
                <button class="acc-add" type="button"><i class="fas fa-plus"></i> הוסף מערכת</button>
                <div class="acc-menu-foot">
                    ${server
                        ? `<button type="button" class="acc-link" data-act="vault"><i class="fas fa-table-list"></i> המערכות והסיסמאות שלי</button>${server.account.role === 'admin' ? '<button type="button" class="acc-link" data-act="admin"><i class="fas fa-users-gear"></i> ניהול משתמשים</button>' : ''}<button type="button" class="acc-link" data-act="manage"><i class="fas fa-gear"></i> ניהול חשבון ומערכות${missingPw() ? `<span class="acc-warn-badge" title="מערכות בלי סיסמה שמורה">${missingPw()}</span>` : ''}</button>
                           <button type="button" class="acc-link danger" data-act="signout"><i class="fas fa-right-from-bracket"></i> התנתק מהחשבון</button>`
                        : `<button type="button" class="acc-link" data-act="cloud"><i class="fas fa-cloud-arrow-up"></i> שמירה בחשבון - גישה מכל מכשיר</button>`}
                </div>
            </div>`;

        wrap.querySelector('.acc-current').onclick = e => { e.stopPropagation(); menuOpen ? closeMenu() : openMenu(); };
        const accSearch = wrap.querySelector('.acc-search');
        if (accSearch) accSearch.onclick = e => e.stopPropagation();
        bindSearch(accSearch, wrap.querySelectorAll('.acc-row'), wrap.querySelector('.acc-list'));
        wrap.querySelector('.acc-add:not(.acc-site)').onclick = e => { e.stopPropagation(); addAccount(); };
        const site = wrap.querySelector('.acc-site');
        if (site) site.onclick = e => { e.stopPropagation(); closeMenu(); window.ytmOpenYemotSite(); };
        wrap.querySelectorAll('.acc-pick').forEach(b => b.onclick = e => { e.stopPropagation(); switchTo(b.dataset.id); });
        wrap.querySelectorAll('.acc-remove').forEach(b => b.onclick = e => { e.stopPropagation(); removeAccount(b.dataset.remove); });
        wrap.querySelectorAll('.acc-link').forEach(b => b.onclick = e => {
            e.stopPropagation();
            closeMenu();
            if (b.dataset.act === 'signout') window.accountsLogoutCurrent();
            if (b.dataset.act === 'cloud') { store.del(localStorage, LOCAL_MODE_KEY); store.set(sessionStorage, 'ytm_show_gate', '1'); location.reload(); }
            if (b.dataset.act === 'manage') openManager();
            if (b.dataset.act === 'vault') openVault();
            if (b.dataset.act === 'admin') openAdmin();
        });
    }

    // ---------- חיפוש מערכות (שם, מספר, גם בלי מקפים ובלי אפס בהתחלה) ----------
    function searchKey(name, number) {
        const n = String(number || '');
        return [name || '', n, n.replace(/\D/g, ''), n.replace(/^0+/, '')].join(' ').toLowerCase();
    }
    function matchQuery(key, q) {
        q = String(q || '').trim().toLowerCase();
        if (!q) return true;
        return q.split(/\s+/).every(w => key.includes(w) || (/\d/.test(w) && key.includes(w.replace(/\D/g, '').replace(/^0+/, ''))));
    }
    function bindSearch(box, items, list) {
        if (!box) return;
        const input = box.querySelector('input'), count = box.querySelector('.sys-count');
        let empty = null;
        const run = () => {
            let shown = 0;
            items.forEach(it => { const ok = matchQuery(it.dataset.q || '', input.value); it.hidden = !ok; if (ok) shown++; });
            count.textContent = input.value.trim() ? shown + '/' + items.length : '';
            if (!shown && !empty && list) { empty = document.createElement('div'); empty.className = 'acc-empty'; empty.textContent = 'לא נמצאו מערכות'; list.appendChild(empty); }
            if (shown && empty) { empty.remove(); empty = null; }
        };
        input.addEventListener('input', run);
        input.addEventListener('keydown', e => {
            e.stopPropagation();
            if (e.key === 'Enter') { const first = [...items].find(i => !i.hidden); const b = first && (first.matches('button') ? first : first.querySelector('.acc-pick')); if (b) b.click(); }
            if (e.key === 'Escape' && input.value) { e.preventDefault(); input.value = ''; run(); }
        });
        if (window.matchMedia('(pointer:fine)').matches) setTimeout(() => input.focus(), 30);
    }

    function missingPw() { return server ? server.systems.filter(s => !s.hasPassword && s.authType !== 'permanent').length : 0; }

    function authTag(s) {
        // טוקן קבוע וסיסמה מוצגים בנפרד. בחידוש חיבור: קודם הטוקן הקבוע, אחר כך הסיסמה
        const perm = s.hasPermToken
            ? `<span class="am-tag ok" title="נשמר בנפרד ולא נדרס בהתחברות עם סיסמה"><i class="fas fa-infinity"></i> טוקן קבוע</span>`
            : '<span class="am-tag muted"><i class="fas fa-infinity"></i> אין טוקן קבוע</span>';
        const pw = s.hasPassword ? '<span class="am-tag ok"><i class="fas fa-key"></i> סיסמה שמורה</span>' : '<span class="am-tag muted"><i class="fas fa-key"></i> אין סיסמה</span>';
        const warn = !s.hasPermToken && !s.hasPassword ? '<span class="am-tag warn">טוקן זמני בלבד</span>' : '';
        return perm + pw + warn;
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

    // ---------- מסך כניסה לחשבון ----------
    let registrationOpen = true;

    // opts.mode: login | register | forgot | reset ; opts.resetToken ; opts.notice
    function showGate(opts = {}) {
        return new Promise(resolve => {
            const splash = document.getElementById('app-splash-screen');
            if (splash) splash.classList.add('hidden-splash');

            const gate = document.createElement('div');
            gate.id = 'account-screen';
            gate.className = 'login-wrapper';
            gate.innerHTML = `
                <div class="login-box gate-box">
                    <div class="login-header">
                        <h2><i class="fas fa-user-circle"></i> <span class="gate-title">כניסה לחשבון</span></h2>
                        <div class="gate-sub">כל המערכות שלך במקום אחד, מכל מכשיר</div>
                    </div>
                    <div class="tabs gate-tabs">
                        <button class="tab-link active" data-tab="login" type="button">התחברות</button>
                        ${registrationOpen ? '<button class="tab-link" data-tab="register" type="button">חשבון חדש</button>' : ''}
                    </div>
                    <form class="login-body gate-body" autocomplete="on" novalidate>
                        <div class="status-msg default gate-status"><span>התחבר לחשבון כדי לראות את המערכות שלך</span></div>
                        <div class="gate-extra"></div>
                        <div class="input-group" data-show="register">
                            <label>שם מלא</label>
                            <div class="input-wrapper"><input type="text" class="simple-input" name="displayName" placeholder="השם שלך" autocomplete="name"><i class="fas fa-id-badge icon-right"></i></div>
                        </div>
                        <div class="input-group" data-show="login forgot">
                            <label>מייל או טלפון</label>
                            <div class="input-wrapper"><input type="text" class="simple-input" name="username" placeholder="מייל או מספר טלפון" autocomplete="username" dir="auto"><i class="fas fa-user icon-right"></i></div>
                        </div>
                        <div class="input-group" data-show="register">
                            <label>מייל</label>
                            <div class="input-wrapper"><input type="email" class="simple-input" name="email" placeholder="name@example.com" autocomplete="email" dir="ltr"><i class="fas fa-envelope icon-right"></i></div>
                        </div>
                        <div class="input-group" data-show="register">
                            <label>טלפון</label>
                            <div class="input-wrapper"><input type="tel" class="simple-input" name="phone" placeholder="05X-XXXXXXX" autocomplete="tel" dir="ltr" inputmode="tel"><i class="fas fa-phone icon-right"></i></div>
                        </div>
                        <div class="input-group" data-show="login register reset">
                            <label class="gate-pass-label">סיסמה</label>
                            <div class="input-wrapper"><input type="password" class="simple-input" name="password" placeholder="סיסמה" autocomplete="current-password"><i class="fas fa-lock icon-right"></i></div>
                        </div>
                        <div class="input-group" data-show="reset">
                            <label>אימות סיסמה</label>
                            <div class="input-wrapper"><input type="password" class="simple-input" name="password2" placeholder="הקלד שוב את הסיסמה" autocomplete="new-password"><i class="fas fa-lock icon-right"></i></div>
                        </div>
                        <button class="submit-btn gate-submit" type="submit">
                            <span class="btn-loader" style="display:none;"><i class="fas fa-circle-notch fa-spin"></i></span>
                            <span class="btn-text">התחבר</span>
                        </button>
                        <div class="gate-links">
                            <button type="button" class="gate-link" data-go="forgot" data-show="login">שכחתי סיסמה</button>
                            <button type="button" class="gate-link" data-go="login" data-show="forgot reset">חזרה להתחברות</button>
                        </div>
                        <div data-show="login register">
                            <div class="gate-or"><span>או</span></div>
                            <div class="gate-google-btn"></div>
                            <button type="button" class="gate-skip">המשך בלי חשבון (המערכות יישמרו בדפדפן זה בלבד)</button>
                        </div>
                    </form>
                </div>`;
            document.body.appendChild(gate);
            document.getElementById('login-screen').style.display = 'none';

            let mode = 'login';
            const form = gate.querySelector('form');
            const status = gate.querySelector('.gate-status');
            const extra = gate.querySelector('.gate-extra');
            const btn = gate.querySelector('.gate-submit');
            const say = (text, type = 'default') => { status.className = 'status-msg gate-status ' + type; status.querySelector('span').textContent = text; };
            const busy = on => {
                btn.disabled = on;
                btn.querySelector('.btn-loader').style.display = on ? 'inline-block' : 'none';
                btn.querySelector('.btn-text').style.display = on ? 'none' : 'inline-block';
            };

            const TEXT = {
                login: ['כניסה לחשבון', 'התחבר', 'התחבר לחשבון כדי לראות את המערכות שלך'],
                register: ['חשבון חדש', 'צור חשבון', 'כל השדות חובה. נשלח מייל לאימות הכתובת'],
                forgot: ['שכחתי סיסמה', 'שלח קישור לאיפוס', 'הזן את המייל או הטלפון של החשבון, ונשלח למייל קישור לבחירת סיסמה חדשה'],
                reset: ['בחירת סיסמה חדשה', 'שמור והתחבר', 'בחר סיסמה חדשה לחשבון'],
            };

            function setMode(m, msg) {
                mode = m;
                extra.innerHTML = '';
                gate.querySelector('.gate-title').textContent = TEXT[m][0];
                btn.querySelector('.btn-text').textContent = TEXT[m][1];
                say(msg || TEXT[m][2], msg ? 'info' : 'default');
                gate.querySelector('.gate-tabs').style.display = (m === 'login' || m === 'register') ? '' : 'none';
                gate.querySelectorAll('.tab-link').forEach(x => x.classList.toggle('active', x.dataset.tab === m));
                gate.querySelectorAll('[data-show]').forEach(el => { el.style.display = el.dataset.show.split(' ').includes(m) ? '' : 'none'; });
                gate.querySelector('.gate-pass-label').textContent = m === 'reset' ? 'סיסמה חדשה' : 'סיסמה';
                form.password.autocomplete = m === 'login' ? 'current-password' : 'new-password';
                busy(false);
                setTimeout(() => { const f = m === 'reset' ? form.password : (m === 'register' ? form.displayName : form.username); f.focus(); }, 60);
            }

            gate.querySelectorAll('.tab-link').forEach(t => t.onclick = () => setMode(t.dataset.tab));
            gate.querySelectorAll('[data-go]').forEach(b => b.onclick = () => setMode(b.dataset.go));

            async function done(r) {
                store.set(localStorage, SESSION_KEY, r.session);
                store.del(localStorage, LOCAL_MODE_KEY);
                say('מחובר! טוען את המערכות...', 'success');
                await loadServer();
                await migrateLocal();
                gate.remove();
                resolve();
            }

            function resendBox(username, password, email) {
                extra.innerHTML = `<div class="gate-verify"><i class="fas fa-envelope-open-text"></i>
                    <div><b>בדוק את תיבת המייל</b><span>שלחנו קישור לאימות אל <span dir="ltr">${esc(email || '')}</span>. אחרי הלחיצה עליו תיכנס לחשבון.</span>
                    <button type="button" class="gate-link gate-resend"><i class="fas fa-rotate"></i> שלח שוב</button></div></div>`;
                extra.querySelector('.gate-resend').onclick = async e => {
                    e.target.disabled = true;
                    try {
                        const r = await api('resend-verify', 'POST', { login: username, password });
                        say(r.already ? 'המייל כבר אומת - אפשר להתחבר' : 'נשלח מייל אימות חדש', 'success');
                    } catch (err) { say(err.message, 'error'); }
                    e.target.disabled = false;
                };
            }

            form.onsubmit = async e => {
                e.preventDefault();
                const username = form.username.value.trim();
                const password = form.password.value;
                const email = form.email.value.trim();
                const phone = form.phone.value.trim();
                const displayName = form.displayName.value.trim();
                if (mode === 'login' && (!username || !password)) return say('יש למלא מייל או טלפון, וסיסמה', 'error');
                if (mode === 'register' && (displayName.length < 2 || !email || !phone || !password)) return say('יש למלא שם, מייל, טלפון וסיסמה', 'error');
                if (mode === 'forgot' && !username) return say('יש להזין מייל או טלפון', 'error');
                if (mode === 'reset') {
                    if (password.length < 4) return say('הסיסמה צריכה להכיל לפחות 4 תווים', 'error');
                    if (password !== form.password2.value) return say('הסיסמאות אינן זהות', 'error');
                }
                busy(true);
                try {
                    if (mode === 'login') return await done(await api('login', 'POST', { login: username, password }));
                    if (mode === 'register') {
                        const r = await api('register', 'POST', { displayName, email, phone, password });
                        if (r.session) return await done(r);
                        setMode('login', r.mailError ? 'החשבון נוצר, אבל שליחת מייל האימות נכשלה: ' + r.mailError : 'החשבון נוצר! נשאר רק לאמת את המייל');
                        form.username.value = email; form.password.value = password;
                        resendBox(email, password, r.email);
                        return;
                    }
                    if (mode === 'forgot') {
                        await api('forgot', 'POST', { email: username });
                        say('אם קיים חשבון עם הפרטים האלה, נשלח אליו מייל עם קישור לאיפוס. הקישור תקף לשעה.', 'success');
                        busy(false);
                        return;
                    }
                    if (mode === 'reset') {
                        const r = await api('reset', 'POST', { token: opts.resetToken, password });
                        return await done(r);
                    }
                } catch (err) {
                    busy(false);
                    say(err.message, 'error');
                    if (err.data && err.data.code === 'unverified') resendBox(username, password, err.data.email);
                }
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

            setMode(opts.mode || 'login', opts.notice);
            if (opts.notice && opts.noticeType) say(opts.notice, opts.noticeType);
        });
    }

    // קישורים מהמייל: ?verify=... או ?reset=...
    async function handleMailLink() {
        const q = new URLSearchParams(location.search);
        const verify = q.get('verify'), reset = q.get('reset'), key = q.get('key');
        if (!verify && !reset && !key) return null;
        q.delete('verify'); q.delete('reset'); q.delete('key');
        const rest = q.toString();
        history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
        if (reset) return { mode: 'reset', resetToken: reset };
        if (key) {
            try {
                const r = await api('key', 'POST', { key });
                store.set(localStorage, SESSION_KEY, r.session);
                store.del(localStorage, LOCAL_MODE_KEY);
                return null;
            } catch (e) {
                return { mode: 'login', notice: e.message, noticeType: 'error' };
            }
        }
        try {
            const r = await api('verify', 'POST', { token: verify });
            if (r.session) {
                store.set(localStorage, SESSION_KEY, r.session);
                store.del(localStorage, LOCAL_MODE_KEY);
                setTimeout(() => window.fmToast && window.fmToast('המייל אומת בהצלחה. ברוך הבא!', 'ok'), 1500);
                return null;
            }
            return { mode: 'login', notice: 'המייל אומת. אפשר להתחבר', noticeType: 'success' };
        } catch (e) {
            return { mode: 'login', notice: e.message, noticeType: 'error' };
        }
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

    // מצב בלי חשבון: מערכת מהכתובת שקיימת ברשימה
    function applyRouteSystem() {
        const route = window.ytmRoute;
        if (!route) return;
        const acc = all().find(a => a.id === route.system && a.token);
        const cur = current();
        if (acc && (!cur || cur.id !== acc.id)) setActive(acc);
    }

    // הגיעו בלחיצה מהאזור האישי של SMT (smti.uk/my): מחליפים אישור חתום בחיבור רגיל. לא הצליח? נשארים במסך הכניסה הרגיל
    async function smtEnter(project, exchange) {
      if (location.hash !== '#smt') return;
      history.replaceState(null, '', location.pathname + location.search);
      try {
        const r = await fetch('/my/api/pass', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: project }), signal: AbortSignal.timeout(8000) });
        const { pass } = await r.json();
        if (pass) await exchange(pass);
      } catch (e) { /* מסך הכניסה הרגיל */ }
    }

    // נקרא מ-logic_auth.js לפני ההתחברות האוטומטית
    window.accountsInit = async function () {
        try {
            const cfg = await fetch(API + 'config').then(r => r.json());
            googleClientId = cfg.googleClientId || null;
            registrationOpen = cfg.registrationOpen !== false;
        } catch (e) { /* השרת לא זמין - ממשיכים במצב בדפדפן */ return; }

        await smtEnter('yemot', async credential => {
            const r = await api('google', 'POST', { credential });
            store.set(localStorage, SESSION_KEY, r.session);
            store.del(localStorage, LOCAL_MODE_KEY);
            store.del(localStorage, ADMIN_BACK_KEY);
        });
        const linkGate = await handleMailLink();

        // כניסה עם טוקן/סיסמה בכתובת - לא מציגים את מסך החשבון
        const q = new URLSearchParams(location.search);
        const viaUrl = q.get('token') || q.get('username') || q.get('user');

        if (session() && !(linkGate && linkGate.mode === 'reset')) {
            try { await loadServer(); } catch (e) { server = null; }
        }
        if (linkGate) {
            await showGate(linkGate);
        } else if (!server && !viaUrl && (store.get(localStorage, LOCAL_MODE_KEY) !== '1' || store.get(sessionStorage, 'ytm_show_gate') === '1')) {
            store.del(sessionStorage, 'ytm_show_gate');
            await showGate();
        }
        if (!server) { addGateLink(); applyRouteSystem(); return; }
        document.body.classList.add('ytm-cloud');
        impersonationBar();
        if (!store.get(localStorage, ADMIN_BACK_KEY)) await completeProfile();

        // מערכת מהכתובת (#/<מספר>/...) - נכנסים אליה. אחרת, כשיש כמה מערכות - בוחרים
        const route = window.ytmRoute;
        const routed = route && server.systems.some(s => s.number === route.system);
        // "תמיד לבחור מערכת": בכניסה חדשה לאתר (לא ברענון של אותה לשונית) מציגים את מסך הבחירה
        const askFirst = server.account.startMode === 'ask' && server.systems.length > 0 && !store.get(sessionStorage, SS_ACTIVE);
        if (askFirst || (!routed && server.systems.length > 1)) {
            await pickSystem({ initial: true });
            if (store.get(sessionStorage, 'ytm_pick_add') === '1') { store.del(sessionStorage, 'ytm_pick_add'); addAccount(); }
            return;
        }
        if (routed) {
            const cur = current();
            if (!cur || cur.id !== route.system) {
                store.del(sessionStorage, SS_ACTIVE);
                store.set(localStorage, LAST_SYSTEM_KEY, route.system);
            }
        }

        // המערכת הפעילה פגה? מחדשים עם הסיסמה השמורה לפני הטעינה
        if (!activeToken() && server.systems.length) {
            const last = store.get(localStorage, LAST_SYSTEM_KEY);
            const target = server.systems.find(s => s.number === last) || server.systems[0];
            if (target.tokenStatus === 'expired' && canRenew(target)) {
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

    // ---------- ניהול משתמשים (logic_admin.js) ----------
    function openAdmin() { if (window.ytmOpenAdmin) window.ytmOpenAdmin(); }

    // מנהל שנכנס לחשבון של משתמש אחר
    const ADMIN_BACK_KEY = 'ytm_admin_session';
    function impersonate(sessionToken, label) {
        if (!store.get(localStorage, ADMIN_BACK_KEY)) {
            store.set(localStorage, ADMIN_BACK_KEY, session());
            store.set(localStorage, 'ytm_admin_hash', location.hash || '');
        }
        store.set(localStorage, SESSION_KEY, sessionToken);
        store.set(localStorage, 'ytm_admin_as', label || '');
        store.del(sessionStorage, SS_ACTIVE);
        store.del(localStorage, LAST_SYSTEM_KEY);
        store.del(sessionStorage, 'fm_clipboard');
        location.href = location.pathname;
    }
    function stopImpersonate() {
        const back = store.get(localStorage, ADMIN_BACK_KEY);
        const s = session();
        if (s && s !== back) api('logout', 'POST').catch(() => {});
        if (back) store.set(localStorage, SESSION_KEY, back);
        store.del(localStorage, ADMIN_BACK_KEY);
        store.del(localStorage, 'ytm_admin_as');
        store.del(sessionStorage, SS_ACTIVE);
        store.del(localStorage, LAST_SYSTEM_KEY);
        // חוזרים למערכת שהמנהל היה בה לפני
        const hash = store.get(localStorage, 'ytm_admin_hash') || '';
        store.del(localStorage, 'ytm_admin_hash');
        setTimeout(() => { history.replaceState(null, '', location.pathname + hash); location.reload(); }, 150);
    }
    function impersonationBar() {
        if (!server || !store.get(localStorage, ADMIN_BACK_KEY)) return;
        const bar = document.createElement('div');
        bar.className = 'ytm-imp-bar';
        bar.innerHTML = `<i class="fas fa-user-secret"></i> <span>אתה מחובר כמשתמש <b></b></span> <button type="button"><i class="fas fa-arrow-right"></i> חזרה לחשבון המנהל</button>`;
        bar.querySelector('b').textContent = server.account.displayName || server.account.email || '';
        bar.querySelector('button').onclick = stopImpersonate;
        document.body.appendChild(bar);
        document.body.classList.add('ytm-imp');
    }

    // חשבון בלי שם או טלפון (למשל שנפתח עם Google) - משלימים לפני הכניסה
    function completeProfile() {
        const a = server.account;
        if (a.displayName && a.displayName.length >= 2 && a.phone) return Promise.resolve();
        return new Promise(resolve => {
            const splash = document.getElementById('app-splash-screen');
            if (splash) splash.classList.add('hidden-splash');
            const gate = document.createElement('div');
            gate.id = 'account-screen';
            gate.className = 'login-wrapper';
            gate.innerHTML = `
                <div class="login-box gate-box">
                    <div class="login-header"><h2><i class="fas fa-user-pen"></i> השלמת פרטים</h2><div class="gate-sub">${esc(a.email || '')}</div></div>
                    <form class="login-body gate-body" novalidate>
                        <div class="status-msg default gate-status"><span>כדי להמשיך, יש להשלים שם וטלפון לחשבון</span></div>
                        <div class="input-group"><label>שם מלא</label><div class="input-wrapper"><input type="text" class="simple-input" name="displayName" value="${esc(a.displayName || '')}" autocomplete="name"><i class="fas fa-id-badge icon-right"></i></div></div>
                        <div class="input-group"><label>טלפון</label><div class="input-wrapper"><input type="tel" class="simple-input" name="phone" value="${esc(a.phone || '')}" placeholder="05X-XXXXXXX" dir="ltr" autocomplete="tel" inputmode="tel"><i class="fas fa-phone icon-right"></i></div></div>
                        <button class="submit-btn gate-submit" type="submit"><span class="btn-text">המשך</span></button>
                        <div class="gate-links"><button type="button" class="gate-link" data-out>יציאה מהחשבון</button></div>
                    </form>
                </div>`;
            document.body.appendChild(gate);
            document.getElementById('login-screen').style.display = 'none';
            const form = gate.querySelector('form');
            const say = (t, type) => { const st = gate.querySelector('.gate-status'); st.className = 'status-msg gate-status ' + (type || 'error'); st.querySelector('span').textContent = t; };
            gate.querySelector('[data-out]').onclick = async () => {
                try { await api('logout', 'POST'); } catch (e) { /* ignore */ }
                store.del(localStorage, SESSION_KEY);
                location.reload();
            };
            form.onsubmit = async e => {
                e.preventDefault();
                const btn = form.querySelector('.gate-submit');
                btn.disabled = true;
                try {
                    const r = await api('profile', 'POST', { displayName: form.displayName.value.trim(), phone: form.phone.value.trim() });
                    server.account = r.account;
                    gate.remove();
                    resolve();
                } catch (err) { say(err.message); btn.disabled = false; }
            };
            setTimeout(() => (a.displayName ? form.phone : form.displayName).focus(), 80);
        });
    }

    // ---------- ניהול חשבון ----------
    function openManager() {
        if (!server) return;
        let ov = document.getElementById('accManager');
        if (ov) ov.remove();
        ov = document.createElement('div');
        ov.id = 'accManager';
        ov.className = 'modal-overlay acc-manager';
        ov.style.display = 'flex';
        document.body.appendChild(ov);
        const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); renderSwitcher(); };
        const onKey = e => { if (e.key === 'Escape' && !ov.querySelector('.am-editing')) close(); };
        document.addEventListener('keydown', onKey);
        // החלון נסגר רק בכפתור X (לא בלחיצה על הרקע)

        function msg(text, type) {
            const m = ov.querySelector('.am-msg');
            m.className = 'am-msg ' + (type || '');
            m.textContent = text || '';
        }
        async function act(btn, fn) {
            const old = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i>';
            try { await fn(); }
            catch (e) { msg(e.message, 'error'); }
            finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
        }

        function render() {
            const a = server.account;
            const cur = current();
            const missing = missingPw();
            ov.innerHTML = `
            <div class="modal-box am-box" role="dialog" aria-label="ניהול חשבון">
                <div class="modal-header">
                    <h3><i class="fas fa-user-gear"></i> ניהול חשבון</h3>
                    <button class="modal-close-btn am-close" type="button" title="סגור"><i class="fas fa-times"></i></button>
                </div>
                <div class="modal-body am-body">
                    <div class="am-msg"></div>

                    <section class="am-section">
                        <div class="am-section-head"><h4><i class="fas fa-building"></i> המערכות שלי <span class="am-count">${server.systems.length}</span></h4></div>
                        <div class="am-row am-top-actions">
                            <button type="button" class="am-btn primary am-vault-open"><i class="fas fa-table-list"></i><span>המערכות והסיסמאות - תצוגה וחיפוש</span></button>
                            ${server.account.role === 'admin' ? '<button type="button" class="am-btn am-admin-open"><i class="fas fa-users-gear"></i><span>ניהול משתמשים (מנהל)</span></button>' : ''}
                        </div>
                        ${missing ? `<div class="am-alert"><i class="fas fa-triangle-exclamation"></i><span>ל-${missing} מערכות אין סיסמה שמורה או טוקן קבוע, ולכן כשהחיבור שלהן פג אי אפשר לחדש אותו אוטומטית. הוסף להן סיסמה או טוקן קבוע כאן למטה.</span></div>` : ''}
                        <div class="am-systems">
                            ${server.systems.map(s => `
                            <div class="am-sys ${s.hasPassword || s.authType === 'permanent' ? '' : 'nopw'} ${cur && cur.id === s.number ? 'active' : ''}" data-n="${esc(s.number)}">
                                <div class="am-sys-main">
                                    <div class="am-sys-name">${esc(s.name || s.number)} ${cur && cur.id === s.number ? '<span class="am-tag cur">פעילה</span>' : ''}</div>
                                    <div class="am-sys-sub">
                                        <span class="am-num">${esc(s.number)}</span>
                                        <span class="am-tag ${s.tokenStatus === 'expired' ? 'bad' : 'ok'}">${s.tokenStatus === 'expired' ? 'החיבור פג' : 'מחוברת'}</span>
                                        ${authTag(s)}
                                    </div>
                                </div>
                                <div class="am-sys-actions">
                                    ${cur && cur.id === s.number ? '' : `<button type="button" class="am-btn" data-a="switch" title="עבור למערכת"><i class="fas fa-right-to-bracket"></i><span>כניסה</span></button>`}
                                    <button type="button" class="am-btn" data-a="perm" title="${s.hasPermToken ? 'החלפת הטוקן הקבוע' : 'הוספת טוקן קבוע - לא נדרס בהתחברות עם סיסמה'}"><i class="fas fa-infinity"></i><span>${s.hasPermToken ? 'החלף טוקן קבוע' : 'טוקן קבוע'}</span></button>
                                    ${s.hasPermToken ? '<button type="button" class="am-btn danger" data-a="perm-del" title="מחיקת הטוקן הקבוע"><i class="fas fa-infinity"></i><span>מחק טוקן קבוע</span></button>' : ''}
                                    <button type="button" class="am-btn" data-a="token" title="טוקן זמני - מחליף רק את החיבור הנוכחי"><i class="fas fa-ticket"></i><span>טוקן זמני</span></button>
                                    <button type="button" class="am-btn ${s.hasPassword || s.authType === 'permanent' ? '' : 'primary'}" data-a="password" title="${s.hasPassword ? 'עדכון סיסמה' : 'הוספת סיסמה'}"><i class="fas fa-key"></i><span>${s.hasPassword ? 'סיסמה' : 'הוסף סיסמה'}</span></button>
                                    ${canRenew(s) ? `<button type="button" class="am-btn" data-a="relogin" title="חידוש החיבור עכשיו"><i class="fas fa-rotate"></i><span>חדש חיבור</span></button>` : ''}
                                    <button type="button" class="am-btn" data-a="rename" title="שינוי שם"><i class="fas fa-pen"></i><span>שם</span></button>
                                    <button type="button" class="am-btn danger" data-a="delete" title="הסרה מהחשבון"><i class="fas fa-trash"></i></button>
                                </div>
                                ${s.permToken ? `<div class="am-perm"><i class="fas fa-infinity"></i><span>טוקן קבוע:</span><code dir="ltr">${esc(s.permToken)}</code><button type="button" class="am-btn" data-a="perm-copy" title="העתקת הטוקן"><i class="fas fa-copy"></i><span>העתק</span></button></div>` : ''}
                                <form class="am-inline" hidden></form>
                            </div>`).join('') || '<div class="acc-empty">אין עדיין מערכות בחשבון</div>'}
                        </div>
                        <form class="am-add" autocomplete="off">
                            <div class="am-add-title"><i class="fas fa-plus"></i> הוספת מערכת</div>
                            <div class="am-seg">
                                <button type="button" class="active" data-kind="password">מספר וסיסמה</button>
                                <button type="button" data-kind="token">טוקן קבוע או זמני</button>
                            </div>
                            <div class="am-add-row">
                                <input class="simple-input" name="number" inputmode="numeric" placeholder="מספר מערכת" data-kind="password">
                                <input class="simple-input" name="password" type="password" placeholder="סיסמה" autocomplete="new-password" data-kind="password">
                                <input class="simple-input" name="token" placeholder="טוקן" dir="ltr" autocomplete="off" data-kind="token" hidden>
                                <input class="simple-input" name="name" placeholder="שם (לא חובה)">
                                <button class="submit-btn am-add-btn" type="submit"><i class="fas fa-plus"></i> הוסף</button>
                            </div>
                            <div class="am-hint" data-kind="password">הסיסמה נבדקת מול ימות ונשמרת בחשבון, כדי לחדש את החיבור אוטומטית כשהוא פג.</div>
                            <div class="am-hint" data-kind="token" hidden>טוקן קבוע (מפתח גישה מ״אבטחה > ניהול מפתחות גישה״ באתר ימות) לא מתנתק. טוקן זמני עובד עד שהוא פג. סוג הטוקן מזוהה אוטומטית.</div>
                        </form>
                    </section>

                    <section class="am-section">
                        <div class="am-section-head"><h4><i class="fas fa-door-open"></i> בכניסה לאתר</h4></div>
                        <div class="am-choice am-start">
                            <label><input type="radio" name="startMode" value="ask" ${a.startMode === 'ask' ? 'checked' : ''}><span><b>תמיד לבחור מערכת</b><small>בכל כניסה לאתר מוצג מסך בחירת המערכת</small></span></label>
                            <label><input type="radio" name="startMode" value="last" ${a.startMode !== 'ask' ? 'checked' : ''}><span><b>להיכנס למערכת האחרונה</b><small>נכנסים ישר למערכת שעבדו בה בפעם הקודמת</small></span></label>
                        </div>
                        <div class="am-hint">רענון הדף תמיד נשאר באותה מערכת ובאותו מקום.</div>
                    </section>

                    <section class="am-section">
                        <div class="am-section-head"><h4><i class="fas fa-id-card"></i> פרטי החשבון</h4></div>
                        <form class="am-field am-email"><label>מייל ${a.email ? (a.emailVerified ? '<span class="am-tag ok">מאומת</span>' : '<span class="am-tag warn">לא מאומת</span>') : ''}</label>
                            <div class="am-row"><input class="simple-input" type="email" name="email" dir="ltr" value="${esc(a.email || '')}" placeholder="name@example.com"><button class="am-btn" type="submit"><i class="fas fa-paper-plane"></i><span>${a.email && !a.emailVerified ? 'שלח אימות' : 'עדכן'}</span></button></div>
                            <div class="am-hint">המייל משמש לאיפוס סיסמה. כתובת חדשה מתעדכנת אחרי לחיצה על הקישור שנשלח אליה.</div>
                        </form>
                        <form class="am-field am-profile"><label>שם וטלפון</label>
                            <div class="am-row"><input class="simple-input" name="displayName" value="${esc(a.displayName || '')}" placeholder="שם מלא" required>
                            <input class="simple-input" name="phone" type="tel" dir="ltr" value="${esc(a.phone || '')}" placeholder="טלפון" required>
                            <button class="am-btn" type="submit"><i class="fas fa-check"></i><span>שמור</span></button></div>
                        </form>
                        <div class="am-field"><label>כניסה עם Google</label>
                            <div class="am-value ${a.email ? '' : 'muted'}"><i class="fab fa-google"></i> ${a.email ? `זמינה עם חשבון Google של <span dir="ltr">${esc(a.email)}</span>` : 'יש להגדיר מייל לחשבון'}</div>
                            <div class="am-hint">הכניסה עם Google עובדת לפי המייל של החשבון בלבד.</div>
                        </div>
                        <form class="am-field am-pass"><label>${a.hasPassword ? 'שינוי סיסמת החשבון' : 'הגדרת סיסמה לחשבון'}</label>
                            ${a.hasPassword ? '' : '<div class="am-hint">כרגע נכנסים לחשבון רק עם Google. סיסמה מאפשרת להיכנס גם עם המייל או הטלפון.</div>'}
                            <div class="am-row">
                                ${a.hasPassword ? '<input class="simple-input" type="password" name="current" placeholder="סיסמה נוכחית" autocomplete="current-password" required>' : ''}
                                <input class="simple-input" type="password" name="password" placeholder="סיסמה חדשה" autocomplete="new-password" minlength="4" required>
                                <button class="am-btn" type="submit"><i class="fas fa-check"></i><span>שמור</span></button>
                            </div>
                        </form>
                        <div class="am-field am-link"><label>קישור כניסה ישיר</label>
                            <div class="am-hint">קישור שנכנס לחשבון מיד בלי סיסמה. מי שמחזיק בו נכנס לחשבון, לכן שמרו אותו בפרטיות. יצירת קישור חדש מבטלת את הקודם.</div>
                            <div class="am-row am-link-out" hidden><input class="simple-input" dir="ltr" readonly></div>
                            <div class="am-row">
                                <button type="button" class="am-btn" data-acc="link-new"><i class="fas fa-link"></i><span>צור קישור חדש</span></button>
                                <button type="button" class="am-btn" data-acc="link-copy" hidden><i class="fas fa-copy"></i><span>העתק</span></button>
                                <button type="button" class="am-btn danger" data-acc="link-del" hidden><i class="fas fa-ban"></i><span>בטל קישור</span></button>
                            </div>
                        </div>
                        <div class="am-foot">
                            <button type="button" class="am-btn danger" data-acc="signout"><i class="fas fa-right-from-bracket"></i><span>התנתק מהחשבון</span></button>
                        </div>
                    </section>
                </div>
            </div>`;
            bind();
        }

        function sysRow(btn) { return btn.closest('.am-sys'); }

        function inlineForm(row, kind) {
            ov.querySelectorAll('.am-inline').forEach(f => { f.hidden = true; f.innerHTML = ''; f.classList.remove('am-editing'); });
            const n = row.dataset.n;
            const s = server.systems.find(x => x.number === n);
            const f = row.querySelector('.am-inline');
            f.hidden = false;
            f.classList.add('am-editing');
            f.innerHTML = kind === 'token' || kind === 'perm'
                ? `<input class="simple-input" name="v" dir="ltr" placeholder="${kind === 'perm' ? 'טוקן קבוע' : 'טוקן זמני'} למערכת ${esc(n)}" autocomplete="off" required>
                   <button class="am-btn primary" type="submit"><i class="fas fa-check"></i><span>שמור</span></button>
                   <button class="am-btn" type="button" data-cancel><span>ביטול</span></button>`
                : kind === 'password'
                ? `<input class="simple-input" type="password" name="v" placeholder="סיסמת המערכת ${esc(n)}" autocomplete="new-password" required>
                   <button class="am-btn primary" type="submit"><i class="fas fa-check"></i><span>שמור</span></button>
                   <button class="am-btn" type="button" data-cancel><span>ביטול</span></button>`
                : `<input class="simple-input" name="v" value="${esc(s.name || '')}" placeholder="שם המערכת">
                   <button class="am-btn primary" type="submit"><i class="fas fa-check"></i><span>שמור</span></button>
                   <button class="am-btn" type="button" data-cancel><span>ביטול</span></button>`;
            f.querySelector('[data-cancel]').onclick = () => { f.hidden = true; f.innerHTML = ''; f.classList.remove('am-editing'); };
            f.onsubmit = e => {
                e.preventDefault();
                const v = f.v.value;
                act(f.querySelector('[type=submit]'), async () => {
                    const body = kind === 'password' ? { password: v } : (kind === 'token' || kind === 'perm') ? { token: v } : { name: v };
                    const r = await api('systems/' + encodeURIComponent(n) + '/' + ({ rename: 'name', perm: 'perm-token' }[kind] || kind), 'POST', body);
                    upsertServerCache(r.system);
                    afterTokenChange(r.system);
                    render();
                    msg(kind === 'password' ? 'הסיסמה נבדקה מול ימות ונשמרה'
                        : kind === 'perm' ? 'הטוקן הקבוע נשמר בנפרד - התחברות עם סיסמה לא תדרוס אותו'
                        : kind === 'token' ? (r.tokenKind === 'permanent' ? 'זה התגלה כטוקן קבוע ונשמר כטוקן הקבוע של המערכת' : 'נשמר טוקן זמני (הטוקן הקבוע, אם יש, לא השתנה)')
                        : 'השם עודכן', 'success');
                });
            };
            setTimeout(() => f.v.focus(), 30);
        }

        // אם הטוקן של המערכת המוצגת התחדש - מעדכנים את הדף
        function afterTokenChange(sys) {
            const disp = document.getElementById('current-token-display');
            if (!disp || store.get(localStorage, LAST_SYSTEM_KEY) !== sys.number || disp.value === sys.token) return;
            if (!disp.value || document.getElementById('dashboard-screen').style.display === 'none') {
                setActive(fromServer(sys));
                location.reload();
                return;
            }
            applyToken(sys.token);
        }

        function bind() {
            ov.querySelector('.am-close').onclick = close;
            ov.querySelectorAll('.am-sys [data-a]').forEach(b => b.onclick = () => {
                const row = sysRow(b);
                const n = row.dataset.n;
                const a = b.dataset.a;
                if (a === 'password' || a === 'rename' || a === 'token' || a === 'perm') return inlineForm(row, a);
                if (a === 'perm-copy') {
                    const t = row.querySelector('.am-perm code').textContent;
                    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => msg('הטוקן הועתק', 'success'), () => {
                        const r = document.createRange(); r.selectNodeContents(row.querySelector('.am-perm code'));
                        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); msg('הטוקן מסומן - העתק אותו', 'success');
                    });
                    return;
                }
                if (a === 'perm-del') {
                    if (!confirm('למחוק את הטוקן הקבוע של המערכת ' + n + '? אחרי המחיקה החיבור יתחדש רק עם הסיסמה השמורה.')) return;
                    return act(b, async () => {
                        const r = await api('systems/' + encodeURIComponent(n) + '/perm-token', 'DELETE');
                        upsertServerCache(r.system);
                        afterTokenChange(r.system);
                        render();
                        msg('הטוקן הקבוע נמחק', 'success');
                    });
                }
                if (a === 'switch') { close(); return switchTo(n); }
                if (a === 'delete') {
                    const s = server.systems.find(x => x.number === n);
                    if (!confirm(`להסיר את המערכת ${s.name ? s.name + ' (' + n + ')' : n} מהחשבון?\nהסיסמה והטוקן שלה יימחקו.`)) return;
                    return act(b, async () => {
                        await api('systems/' + encodeURIComponent(n), 'DELETE');
                        const wasCur = current() && current().id === n;
                        server.systems = server.systems.filter(x => x.number !== n);
                        if (wasCur) {
                            store.del(sessionStorage, SS_ACTIVE);
                            store.del(localStorage, LAST_SYSTEM_KEY);
                            const next = all().find(x => x.token);
                            if (next) setActive(next);
                            location.reload();
                            return;
                        }
                        render();
                        msg('המערכת הוסרה', 'success');
                    });
                }
                if (a === 'relogin') {
                    return act(b, async () => {
                        reloginAt.delete(n);
                        const r = await api('systems/' + encodeURIComponent(n) + '/relogin', 'POST');
                        upsertServerCache(r.system);
                        afterTokenChange(r.system);
                        render();
                        msg(r.via === 'token' ? 'החיבור חודש עם הטוקן הקבוע' : (r.system.hasPermToken ? 'הטוקן הקבוע לא עבד - החיבור חודש עם הסיסמה השמורה' : 'החיבור חודש עם הסיסמה השמורה'), 'success');
                    });
                }
            });

            const add = ov.querySelector('.am-add');
            let addKind = 'password';
            add.querySelectorAll('.am-seg button').forEach(b => b.onclick = () => {
                addKind = b.dataset.kind;
                add.querySelectorAll('.am-seg button').forEach(x => x.classList.toggle('active', x === b));
                add.querySelectorAll('[data-kind]:not(button)').forEach(el => { el.hidden = el.dataset.kind !== addKind; });
                (addKind === 'token' ? add.token : add.number).focus();
            });
            add.onsubmit = e => {
                e.preventDefault();
                const body = addKind === 'token'
                    ? { token: add.token.value.trim(), name: add.name.value.trim() }
                    : { number: add.number.value.trim(), password: add.password.value, name: add.name.value.trim() };
                if (addKind === 'token' ? !body.token : (!body.number || !body.password)) return msg(addKind === 'token' ? 'יש להזין טוקן' : 'יש למלא מספר מערכת וסיסמה', 'error');
                act(add.querySelector('.am-add-btn'), async () => {
                    const r = await api('systems/add', 'POST', body);
                    const isNew = !server.systems.some(x => x.number === r.system.number);
                    upsertServerCache(r.system);
                    // אין מערכת פעילה - נכנסים ישר למערכת שנוספה
                    if (!document.getElementById('current-token-display').value) {
                        setActive(fromServer(r.system));
                        location.reload();
                        return;
                    }
                    render();
                    msg((isNew ? 'המערכת נוספה לחשבון' : 'פרטי המערכת עודכנו') + (r.tokenKind ? (r.tokenKind === 'permanent' ? ' (טוקן קבוע)' : ' (טוקן זמני)') : ''), 'success');
                });
            };

            const prof = ov.querySelector('.am-profile');
            prof.onsubmit = e => {
                e.preventDefault();
                act(prof.querySelector('button'), async () => {
                    const r = await api('profile', 'POST', { displayName: prof.displayName.value.trim(), phone: prof.phone.value.trim() });
                    server.account = r.account;
                    render();
                    msg('הפרטים עודכנו', 'success');
                });
            };

            const em = ov.querySelector('.am-email');
            em.onsubmit = e => {
                e.preventDefault();
                act(em.querySelector('button'), async () => {
                    const r = await api('email', 'POST', { email: em.email.value.trim() });
                    msg('נשלח מייל אימות אל ' + r.pending + '. הכתובת תתעדכן אחרי הלחיצה על הקישור', 'success');
                });
            };
            const adm = ov.querySelector('.am-admin-open');
            if (adm) adm.onclick = () => { close(); openAdmin(); };
            ov.querySelector('.am-vault-open').onclick = () => { close(); openVault(); };
            ov.querySelectorAll('.am-start input').forEach(r => r.onchange = async () => {
                try {
                    const res = await api('profile', 'POST', { startMode: r.value });
                    server.account = res.account;
                    msg(r.value === 'ask' ? 'מעכשיו בכל כניסה לאתר תוצג בחירת מערכת' : 'מעכשיו בכניסה לאתר נכנסים למערכת האחרונה', 'success');
                } catch (e) { msg(e.message, 'error'); render(); }
            });

            const pass = ov.querySelector('.am-pass');
            pass.onsubmit = e => {
                e.preventDefault();
                act(pass.querySelector('button'), async () => {
                    await api('password', 'POST', { password: pass.password.value, current: pass.current ? pass.current.value : undefined });
                    server.account.hasPassword = true;
                    render();
                    msg('סיסמת החשבון נשמרה', 'success');
                });
            };

            ov.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => {
                const a = b.dataset.acc;
                if (a === 'signout') { return window.accountsLogoutCurrent(); }
                const out = ov.querySelector('.am-link-out');
                const inp = out.querySelector('input');
                if (a === 'link-new') {
                    if (linkActive && !confirm('ליצור קישור חדש? הקישור הקודם יפסיק לעבוד.')) return;
                    return act(b, async () => {
                        const r = await api('login-link', 'POST');
                        inp.value = r.url; out.hidden = false; linkActive = true; linkUi();
                        inp.select();
                        try { await navigator.clipboard.writeText(r.url); msg('הקישור נוצר והועתק', 'success'); }
                        catch (e) { msg('הקישור נוצר', 'success'); }
                    });
                }
                if (a === 'link-copy') {
                    inp.select();
                    return navigator.clipboard.writeText(inp.value).then(() => msg('הועתק', 'success'), () => document.execCommand('copy'));
                }
                if (a === 'link-del') {
                    if (!confirm('לבטל את קישור הכניסה הישיר?')) return;
                    return act(b, async () => {
                        await api('login-link', 'DELETE');
                        inp.value = ''; out.hidden = true; linkActive = false; linkUi();
                        msg('הקישור בוטל', 'success');
                    });
                }
            });
            linkUi();
        }

        let linkActive = false;
        function linkUi() {
            const del = ov.querySelector('[data-acc="link-del"]');
            if (!del) return;
            del.hidden = !linkActive;
            const inp = ov.querySelector('.am-link-out input');
            ov.querySelector('[data-acc="link-copy"]').hidden = !(inp && inp.value);
            ov.querySelector('[data-acc="link-new"] span').textContent = linkActive ? 'צור קישור חדש' : 'צור קישור';
        }
        api('login-link').then(r => { linkActive = !!r.active; linkUi(); }).catch(() => {});

        render();
        if (missingPw()) setTimeout(() => { const f = ov.querySelector('.am-sys.nopw'); if (f) f.scrollIntoView({ block: 'nearest' }); }, 50);
    }

    // ---------- כניסה לאתר הניהול של ימות (login.php) בלי להקליד מספר וסיסמה ----------
    window.ytmOpenYemotSite = async function (id) {
        const acc = id ? all().find(a => a.id === id) : current();
        const toast = (m, t) => window.fmToast ? window.fmToast(m, t) : alert(m);
        if (!acc) return toast('לא נבחרה מערכת', 'error');
        if (server) {
            const sys = server.systems.find(x => x.number === acc.id);
            if (sys && !sys.hasPassword) return askSitePassword(acc);
        }
        // פותחים חלון מיד (לפני הבקשה לשרת) כדי שהדפדפן לא יחסום אותו
        const name = 'ym_site_' + Date.now();
        const w = window.open('', name);
        if (w) {
            try {
                w.document.write('<!doctype html><meta charset="utf-8"><title>מתחבר לימות...</title><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;color:#475569;direction:rtl">מתחבר לאתר ימות המשיח...</body>');
            } catch (e) { /* ignore */ }
        }
        let password = null;
        try {
            if (server) password = (await api('systems/' + encodeURIComponent(acc.id) + '/site-login', 'POST')).password;
            else password = store.get(sessionStorage, 'ytm_site_pw_' + acc.id);
        } catch (e) {
            if (w) w.close();
            if (e.data && e.data.code === 'no_password') return askSitePassword(acc);
            return toast('לא ניתן להיכנס: ' + e.message, 'error');
        }
        if (!password) {
            if (w) w.close();
            return toast('הסיסמה של המערכת לא ידועה. התחברו עם מספר וסיסמה, או שמרו את המערכת בחשבון', 'error');
        }
        const form = document.createElement('form');
        form.method = 'post';
        form.action = 'https://www.call2all.co.il/ym/login.php';
        form.target = w ? name : '_blank';
        form.style.display = 'none';
        [['user', acc.id], ['password', password]].forEach(([k, v]) => {
            const i = document.createElement('input');
            i.type = 'hidden'; i.name = k; i.value = v;
            form.appendChild(i);
        });
        document.body.appendChild(form);
        form.submit();
        form.remove();
    };

    // אין סיסמה שמורה: חלון קטן - שומרים סיסמה ונכנסים, או סוגרים
    function askSitePassword(acc) {
        const old = document.getElementById('sitePwDlg');
        if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = 'sitePwDlg';
        ov.className = 'modal-overlay acc-manager';
        ov.style.display = 'flex';
        ov.innerHTML = `
            <form class="modal-box am-box sitepw-box" role="dialog" aria-label="שמירת סיסמה">
                <div class="modal-header">
                    <h3><i class="fas fa-key"></i> כניסה לאתר ימות</h3>
                    <button class="modal-close-btn" type="button" data-x title="סגור"><i class="fas fa-times"></i></button>
                </div>
                <div class="modal-body am-body">
                    <div class="sitepw-sys"><b>${esc(acc.name || acc.id)}</b> <span class="am-num">${esc(acc.id)}</span></div>
                    <div class="am-hint" style="margin:0">לא שמורה סיסמה למערכת הזו. הזן את סיסמת המערכת - היא תישמר בחשבון, ומעכשיו הכניסה לאתר ימות תהיה בלחיצה אחת.</div>
                    <input class="simple-input" name="pw" type="text" dir="ltr" placeholder="סיסמת המערכת" autocomplete="off" required>
                    <div class="am-msg"></div>
                    <div class="am-row sitepw-actions">
                        <button class="am-btn primary" type="submit"><i class="fas fa-floppy-disk"></i><span>שמור והיכנס לאתר ימות</span></button>
                        <button class="am-btn" type="button" data-x><span>סגור</span></button>
                    </div>
                </div>
            </form>`;
        document.body.appendChild(ov);
        const f = ov.querySelector('form'), m = ov.querySelector('.am-msg');
        const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
        const onKey = e => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        ov.querySelectorAll('[data-x]').forEach(b => b.onclick = close);
        setTimeout(() => f.pw.focus(), 30);
        f.onsubmit = async e => {
            e.preventDefault();
            const btn = f.querySelector('[type=submit]'), oldHtml = btn.innerHTML;
            btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i><span>בודק מול ימות...</span>';
            m.className = 'am-msg'; m.textContent = '';
            try {
                const r = await api('systems/' + encodeURIComponent(acc.id) + '/password', 'POST', { password: f.pw.value.trim() });
                upsertServerCache(r.system);
                close();
                window.ytmOpenYemotSite(acc.id);
            } catch (err) {
                m.className = 'am-msg error'; m.textContent = err.message;
                btn.disabled = false; btn.innerHTML = oldHtml;
            }
        };
    }

    // ---------- המערכות והסיסמאות שלי: כל הפרטים מול העיניים, עם חיפוש וסינון ----------
    async function openVault() {
        if (!server) return;
        closeMenu();
        const old = document.getElementById('vaultDlg');
        if (old) old.remove();
        const ov = document.createElement('div');
        ov.id = 'vaultDlg';
        ov.className = 'modal-overlay acc-manager vault';
        ov.style.display = 'flex';
        ov.innerHTML = `
            <div class="modal-box am-box vault-box" role="dialog" aria-label="המערכות והסיסמאות">
                <div class="modal-header">
                    <h3><i class="fas fa-table-list"></i> המערכות והסיסמאות שלי</h3>
                    <button class="modal-close-btn" type="button" data-x title="סגור"><i class="fas fa-times"></i></button>
                </div>
                <div class="vault-bar">
                    <div class="sys-search"><i class="fas fa-magnifying-glass"></i><input type="search" class="simple-input" placeholder="חיפוש: שם, מספר מערכת, סיסמה... (אפשר כמה מילים)" autocomplete="off"></div>
                    <div class="vault-filters">
                        <button type="button" class="vf on" data-f="all">הכל</button>
                        <button type="button" class="vf" data-f="pw">עם סיסמה</button>
                        <button type="button" class="vf" data-f="nopw">בלי סיסמה</button>
                        <button type="button" class="vf" data-f="perm">עם טוקן קבוע</button>
                        <button type="button" class="vf" data-f="expired">נדרשת התחברות</button>
                    </div>
                    <div class="vault-tools">
                        <span class="vault-count"></span>
                        <label class="vault-reveal"><input type="checkbox" checked> הצג סיסמאות</label>
                        <button type="button" class="am-btn" data-v="copy"><i class="fas fa-copy"></i><span>העתק</span></button>
                        <button type="button" class="am-btn" data-v="csv"><i class="fas fa-file-csv"></i><span>ייצוא לאקסל</span></button>
                    </div>
                </div>
                <div class="modal-body vault-body"><div class="vault-loading"><i class="fas fa-circle-notch fa-spin"></i> טוען...</div></div>
            </div>`;
        document.body.appendChild(ov);
        const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
        const onKey = e => { if (e.key === 'Escape' && document.activeElement !== input) close(); };
        document.addEventListener('keydown', onKey);
        ov.querySelectorAll('[data-x]').forEach(b => b.onclick = close);
        const body = ov.querySelector('.vault-body'), input = ov.querySelector('.vault-bar input[type=search]');
        const count = ov.querySelector('.vault-count'), reveal = ov.querySelector('.vault-reveal input');
        const toast = (t, k) => window.fmToast ? window.fmToast(t, k) : null;
        let rows = [], filter = 'all';
        try { rows = (await api('systems/secrets')).systems; }
        catch (e) { body.innerHTML = `<div class="acc-empty">לא ניתן לטעון: ${esc(e.message)}</div>`; return; }
        const curId = (current() || {}).id;
        const fmtDate = d => { if (!d) return '—'; const x = new Date(d.replace(' ', 'T') + 'Z'); return isNaN(x) ? d : x.toLocaleDateString('he-IL') + ' ' + x.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); };
        const passF = { all: () => true, pw: r => !!r.password, nopw: r => !r.password, perm: r => !!r.permToken, expired: r => r.tokenStatus === 'expired' };
        const keyOf = r => searchKey(r.name, r.number) + ' ' + String(r.password || '').toLowerCase();
        const visible = () => rows.filter(r => passF[filter](r) && matchQuery(keyOf(r), input.value));
        const copyBtn = (val, title) => val ? `<button type="button" class="vault-copy" data-copy="${esc(val)}" title="${title}"><i class="fas fa-copy"></i></button>` : '';
        function draw() {
            const list = visible();
            count.textContent = list.length === rows.length ? `${rows.length} מערכות` : `מציג ${list.length} מתוך ${rows.length}`;
            const hide = !reveal.checked;
            body.innerHTML = list.length ? `
                <table class="vault-table">
                    <thead><tr><th>שם</th><th>מספר מערכת</th><th>סיסמה</th><th>טוקן קבוע</th><th>מצב</th><th>שימוש אחרון</th><th></th></tr></thead>
                    <tbody>${list.map(r => `
                        <tr class="${r.number === curId ? 'cur' : ''}">
                            <td data-label="שם"><b>${esc(r.name || '—')}</b>${r.number === curId ? ' <span class="am-tag cur">פעילה</span>' : ''}</td>
                            <td data-label="מספר"><span class="vault-val" dir="ltr">${esc(r.number)}</span>${copyBtn(r.number, 'העתק מספר')}</td>
                            <td data-label="סיסמה">${r.password ? `<span class="vault-val pw ${hide ? 'masked' : ''}" dir="ltr">${hide ? '••••••' : esc(r.password)}</span>${copyBtn(r.password, 'העתק סיסמה')}` : '<span class="am-tag warn">אין סיסמה</span>'}</td>
                            <td data-label="טוקן קבוע">${r.permToken ? `<span class="vault-val tok" dir="ltr" title="${hide ? '' : esc(r.permToken)}">${hide ? '••••' + esc(r.permToken.slice(-4)) : esc(r.permToken.slice(0, 6)) + '…' + esc(r.permToken.slice(-6))}</span>${copyBtn(r.permToken, 'העתק טוקן קבוע')}` : '<span class="vault-none">—</span>'}</td>
                            <td data-label="מצב">${r.tokenStatus === 'expired' ? (r.password || r.permToken ? '<span class="am-tag warn">יתחבר מחדש</span>' : '<span class="am-tag bad">נדרשת התחברות</span>') : '<span class="am-tag ok">מחובר</span>'}</td>
                            <td data-label="שימוש אחרון" class="vault-date">${fmtDate(r.lastUsedAt)}</td>
                            <td class="vault-acts">
                                ${r.number !== curId ? `<button type="button" class="am-btn" data-go="${esc(r.number)}" title="מעבר למערכת"><i class="fas fa-right-to-bracket"></i><span>כניסה</span></button>` : ''}
                                <button type="button" class="am-btn" data-site="${esc(r.number)}" title="כניסה לאתר ימות"><i class="fas fa-arrow-up-right-from-square"></i><span>אתר ימות</span></button>
                            </td>
                        </tr>`).join('')}
                    </tbody>
                </table>` : '<div class="acc-empty">לא נמצאו מערכות</div>';
            body.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => copyText(b.dataset.copy, b));
            body.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { close(); switchTo(b.dataset.go); });
            body.querySelectorAll('[data-site]').forEach(b => b.onclick = () => window.ytmOpenYemotSite(b.dataset.site));
        }
        async function copyText(t, btn) {
            try { await navigator.clipboard.writeText(t); }
            catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
            if (btn) { btn.classList.add('done'); btn.innerHTML = '<i class="fas fa-check"></i>'; setTimeout(() => { if (btn.isConnected) { btn.classList.remove('done'); btn.innerHTML = '<i class="fas fa-copy"></i>'; } }, 1200); }
            else toast('הועתק', 'success');
        }
        input.addEventListener('input', draw);
        reveal.onchange = draw;
        ov.querySelectorAll('.vf').forEach(b => b.onclick = () => { filter = b.dataset.f; ov.querySelectorAll('.vf').forEach(x => x.classList.toggle('on', x === b)); draw(); });
        ov.querySelector('[data-v="copy"]').onclick = () => {
            const list = visible();
            copyText(list.map(r => [r.name || '', r.number, r.password || '', r.permToken || ''].join('\t')).join('\n'));
            toast(`הועתקו ${list.length} מערכות (שם, מספר, סיסמה, טוקן קבוע)`, 'success');
        };
        ov.querySelector('[data-v="csv"]').onclick = () => {
            const q = v => '"' + String(v || '').replace(/"/g, '""') + '"';
            const csv = '\ufeff' + [['שם', 'מספר מערכת', 'סיסמה', 'טוקן קבוע', 'מצב', 'שימוש אחרון'].map(q).join(',')]
                .concat(visible().map(r => [r.name, r.number, r.password, r.permToken, r.tokenStatus === 'expired' ? 'פג' : 'מחובר', r.lastUsedAt].map(q).join(','))).join('\r\n');
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            a.download = 'systems.csv';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        };
        draw();
        if (window.matchMedia('(pointer:fine)').matches) input.focus();
    }

    window.accountsApi = api;
    window.accountsImpersonate = impersonate;
    window.accountsMe = () => server && server.account;
    window.accounts = { openManager, openVault, openAdmin, all, current, switchTo, addAccount, removeAccount, renderSwitcher, reloginCurrent, isServer, pickSystem };
})();
