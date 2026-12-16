// =====================================================================
//  ניהול משתמשים - למנהלי האתר בלבד (role=admin)
//  רשימת משתמשים, חיפוש, פתיחת משתמש, עריכה, חסימה, איפוס סיסמה,
//  כניסה לחשבון של משתמש, מחיקה, והגדרות כלליות של האתר.
// =====================================================================
(function () {
    'use strict';

    const api = (...a) => window.accountsApi(...a);
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    function when(s) {
        if (!s) return '—';
        const d = new Date(String(s).replace(' ', 'T') + 'Z');
        if (isNaN(d)) return esc(s);
        return d.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    }

    function device(ua) {
        ua = String(ua || '');
        const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'מכשיר';
        const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
        return br ? `${br} · ${os}` : os;
    }

    window.ytmOpenAdmin = function () {
        let ov = document.getElementById('admPanel');
        if (ov) ov.remove();
        ov = document.createElement('div');
        ov.id = 'admPanel';
        ov.className = 'modal-overlay acc-manager adm';
        ov.style.display = 'flex';
        ov.innerHTML = `
        <div class="modal-box am-box adm-box" role="dialog" aria-label="ניהול משתמשים">
            <div class="modal-header">
                <h3><i class="fas fa-users-gear"></i> ניהול משתמשים</h3>
                <button class="modal-close-btn adm-close" type="button" title="סגור"><i class="fas fa-times"></i></button>
            </div>
            <div class="adm-tabs">
                <button type="button" class="active" data-v="users"><i class="fas fa-users"></i> משתמשים</button>
                <button type="button" data-v="new"><i class="fas fa-user-plus"></i> משתמש חדש</button>
                <button type="button" data-v="settings"><i class="fas fa-sliders"></i> הגדרות</button>
            </div>
            <div class="modal-body am-body adm-body">
                <div class="am-msg"></div>
                <div class="adm-view"></div>
            </div>
        </div>`;
        document.body.appendChild(ov);

        const view = ov.querySelector('.adm-view');
        const onKey = e => { if (e.key === 'Escape') close(); };
        function close() { ov.remove(); document.removeEventListener('keydown', onKey); }
        document.addEventListener('keydown', onKey);
        ov.querySelector('.adm-close').onclick = close;
        ov.addEventListener('click', e => { if (e.target === ov) close(); });

        function msg(text, type) {
            const m = ov.querySelector('.am-msg');
            m.className = 'am-msg ' + (type || '');
            m.textContent = text || '';
            if (text) ov.querySelector('.adm-body').scrollTop = 0;
        }
        async function act(btn, fn) {
            const old = btn ? btn.innerHTML : '';
            if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i>'; }
            try { await fn(); }
            catch (e) { msg(e.message, 'error'); }
            finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
        }
        function tab(v) {
            ov.querySelectorAll('.adm-tabs button').forEach(b => b.classList.toggle('active', b.dataset.v === v));
            msg('');
            if (v === 'users') return users();
            if (v === 'new') return newUser();
            if (v === 'settings') return settings();
        }
        ov.querySelectorAll('.adm-tabs button').forEach(b => b.onclick = () => tab(b.dataset.v));

        // ---------- רשימת משתמשים ----------
        let q = '';
        async function users() {
            view.innerHTML = `
                <div class="adm-stats"></div>
                <div class="adm-search"><i class="fas fa-search"></i><input class="simple-input" placeholder="חיפוש לפי שם, מייל, שם משתמש או מספר מערכת" value="${esc(q)}"></div>
                <div class="adm-list"><div class="ym-mfa-loading"><i class="fas fa-circle-notch fa-spin"></i> טוען...</div></div>`;
            const input = view.querySelector('.adm-search input');
            let t;
            input.oninput = () => { clearTimeout(t); t = setTimeout(() => { q = input.value; list(); }, 250); };
            api('admin/stats').then(r => {
                const s = r.stats;
                view.querySelector('.adm-stats').innerHTML = [
                    ['fa-users', 'משתמשים', s.users], ['fa-building', 'מערכות', s.systems],
                    ['fa-clock', 'פעילים השבוע', s.activeWeek], ['fa-envelope', 'לא אימתו מייל', s.unverified], ['fa-ban', 'חסומים', s.blocked],
                ].map(([i, l, n]) => `<div class="adm-stat"><i class="fas ${i}"></i><b>${n}</b><span>${l}</span></div>`).join('');
            }).catch(() => {});
            list();
        }

        async function list() {
            const box = view.querySelector('.adm-list');
            if (!box) return;
            try {
                const r = await api('admin/users?q=' + encodeURIComponent(q));
                if (!box.isConnected) return;
                box.innerHTML = r.users.map(u => `
                    <button type="button" class="adm-user ${u.status === 'blocked' ? 'blocked' : ''}" data-id="${u.id}">
                        <span class="adm-avatar">${esc((u.displayName || u.username).trim().charAt(0) || '?')}</span>
                        <span class="adm-user-main">
                            <span class="adm-user-name">${esc(u.displayName || u.username)}
                                ${u.role === 'admin' ? '<span class="am-tag cur">מנהל</span>' : ''}
                                ${u.status === 'blocked' ? '<span class="am-tag bad">חסום</span>' : ''}
                                ${u.email && !u.emailVerified ? '<span class="am-tag warn">מייל לא מאומת</span>' : ''}
                                ${u.lockedUntil ? '<span class="am-tag bad">נעול זמנית</span>' : ''}
                            </span>
                            <span class="adm-user-sub" dir="auto">${esc(u.email || u.username)}${u.googleEmail ? ' · <i class="fab fa-google" title="נכנס עם Google"></i>' : ''}</span>
                        </span>
                        <span class="adm-user-meta"><span><i class="fas fa-building"></i> ${u.systemsCount}</span><span>${when(u.lastLoginAt)}</span></span>
                    </button>`).join('') || '<div class="acc-empty">לא נמצאו משתמשים</div>';
                box.querySelectorAll('.adm-user').forEach(b => b.onclick = () => user(Number(b.dataset.id)));
            } catch (e) { box.innerHTML = ''; msg(e.message, 'error'); }
        }

        // ---------- משתמש בודד ----------
        async function user(id) {
            view.innerHTML = '<div class="ym-mfa-loading"><i class="fas fa-circle-notch fa-spin"></i> טוען...</div>';
            let r;
            try { r = await api('admin/users/' + id); } catch (e) { return msg(e.message, 'error'); }
            const u = r.user;
            const me = window.accountsMe() || {};
            const isMe = me.id === u.id;
            view.innerHTML = `
                <button type="button" class="gate-link adm-back"><i class="fas fa-arrow-right"></i> לכל המשתמשים</button>
                <div class="adm-user-head">
                    <span class="adm-avatar big">${esc((u.displayName || u.username).trim().charAt(0) || '?')}</span>
                    <div><h4>${esc(u.displayName || u.username)} ${isMe ? '<span class="am-tag cur">זה אתה</span>' : ''}</h4>
                    <div class="am-hint">נוצר ${when(u.createdAt)} · כניסה אחרונה ${when(u.lastLoginAt)} · ${u.sessionsCount} מכשירים מחוברים</div></div>
                </div>
                <div class="adm-actions">
                    ${isMe ? '' : `<button type="button" class="am-btn primary" data-x="impersonate"><i class="fas fa-user-secret"></i><span>כניסה לחשבון</span></button>`}
                    ${isMe ? '' : (u.status === 'blocked'
                        ? '<button type="button" class="am-btn" data-x="unblock"><i class="fas fa-lock-open"></i><span>ביטול חסימה</span></button>'
                        : '<button type="button" class="am-btn danger" data-x="block"><i class="fas fa-ban"></i><span>חסימה</span></button>')}
                    ${u.email ? '<button type="button" class="am-btn" data-x="send-reset"><i class="fas fa-envelope"></i><span>שלח מייל איפוס סיסמה</span></button>' : ''}
                    ${u.email && !u.emailVerified ? '<button type="button" class="am-btn" data-x="send-verify"><i class="fas fa-envelope-circle-check"></i><span>שלח מייל אימות</span></button>' : ''}
                    ${u.lockedUntil ? '<button type="button" class="am-btn" data-x="unlock"><i class="fas fa-unlock"></i><span>שחרור נעילה</span></button>' : ''}
                    <button type="button" class="am-btn" data-x="logout-all"><i class="fas fa-right-from-bracket"></i><span>ניתוק מכל המכשירים</span></button>
                    ${isMe ? '' : '<button type="button" class="am-btn danger" data-x="delete"><i class="fas fa-trash"></i><span>מחיקת משתמש</span></button>'}
                </div>

                <form class="am-section adm-edit" autocomplete="off">
                    <div class="am-section-head"><h4><i class="fas fa-pen"></i> פרטי המשתמש</h4></div>
                    <div class="adm-grid">
                        <label>שם להצגה<input class="simple-input" name="displayName" value="${esc(u.displayName || '')}"></label>
                        <label>שם משתמש<input class="simple-input" name="username" value="${esc(u.username)}" dir="auto"></label>
                        <label>מייל<input class="simple-input" name="email" type="email" dir="ltr" value="${esc(u.email || '')}"></label>
                        <label>סיסמה חדשה<input class="simple-input" name="password" type="text" placeholder="ריק = ללא שינוי" autocomplete="off"></label>
                        <label>הרשאה<select class="simple-input" name="role" ${isMe ? 'disabled' : ''}><option value="user">משתמש</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>מנהל</option></select></label>
                        <label>מקסימום מערכות<input class="simple-input" name="maxSystems" type="number" min="0" placeholder="ברירת מחדל" value="${u.maxSystems == null ? '' : u.maxSystems}"></label>
                        <label class="adm-check"><input type="checkbox" name="emailVerified" ${u.emailVerified ? 'checked' : ''}> המייל מאומת</label>
                        <label class="adm-check"><span class="muted"><i class="fab fa-google"></i> כניסה עם Google לפי המייל של החשבון</span></label>
                        <label class="adm-wide">הערות פנימיות<textarea class="simple-input" name="notes" rows="2">${esc(u.notes || '')}</textarea></label>
                    </div>
                    <button class="submit-btn adm-save" type="submit"><i class="fas fa-check"></i> שמירה</button>
                </form>

                <div class="am-section">
                    <div class="am-section-head"><h4><i class="fas fa-building"></i> מערכות <span class="am-count">${r.systems.length}</span></h4></div>
                    <div class="am-systems">${r.systems.map(s => `
                        <div class="am-sys" data-n="${esc(s.number)}">
                            <div class="am-sys-main">
                                <div class="am-sys-name">${esc(s.name || s.number)}</div>
                                <div class="am-sys-sub"><span class="am-num">${esc(s.number)}</span>
                                    <span class="am-tag ${s.tokenStatus === 'expired' ? 'bad' : 'ok'}">${s.tokenStatus === 'expired' ? 'החיבור פג' : 'מחוברת'}</span>
                                    <span class="am-tag ${s.authType === 'permanent' || s.hasPassword ? 'ok' : 'warn'}">${s.authType === 'permanent' ? 'טוקן קבוע' : s.hasPassword ? 'סיסמה שמורה' : 'טוקן זמני'}</span>
                                    <span class="am-hint">שימוש אחרון ${when(s.lastUsedAt)}</span></div>
                            </div>
                            <div class="am-sys-actions"><button type="button" class="am-btn danger" data-del="${esc(s.number)}"><i class="fas fa-trash"></i></button></div>
                        </div>`).join('') || '<div class="acc-empty">אין מערכות</div>'}
                    </div>
                    ${isMe ? '' : '<div class="am-hint">להוספה ועריכה של מערכות, היכנס לחשבון של המשתמש.</div>'}
                </div>

                <div class="am-section">
                    <div class="am-section-head"><h4><i class="fas fa-laptop"></i> מכשירים מחוברים</h4></div>
                    ${r.sessions.map(s => `<div class="adm-session"><span>${esc(device(s.userAgent))}</span><span class="am-hint">פעיל ${when(s.lastSeenAt)}</span></div>`).join('') || '<div class="acc-empty">אין מכשירים מחוברים</div>'}
                </div>`;

            view.querySelector('.adm-back').onclick = () => tab('users');
            const f = view.querySelector('.adm-edit');
            f.onsubmit = e => {
                e.preventDefault();
                const body = {
                    displayName: f.displayName.value, username: f.username.value, email: f.email.value,
                    emailVerified: f.emailVerified.checked, maxSystems: f.maxSystems.value, notes: f.notes.value,
                };
                if (!isMe) body.role = f.role.value;
                if (f.password.value) body.password = f.password.value;
                act(f.querySelector('.adm-save'), async () => {
                    await api('admin/users/' + id, 'PATCH', body);
                    await user(id);
                    msg('הפרטים נשמרו', 'success');
                });
            };
            view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
                if (!confirm('למחוק את המערכת ' + b.dataset.del + ' מהחשבון של המשתמש?')) return;
                act(b, async () => {
                    await api('admin/users/' + id + '/systems/' + encodeURIComponent(b.dataset.del), 'DELETE');
                    await user(id);
                    msg('המערכת נמחקה', 'success');
                });
            });
            view.querySelectorAll('[data-x]').forEach(b => b.onclick = () => {
                const x = b.dataset.x;
                const name = u.displayName || u.username;
                act(b, async () => {
                    if (x === 'impersonate') {
                        const s = await api('admin/users/' + id + '/impersonate', 'POST');
                        return window.accountsImpersonate(s.session, name);
                    }
                    if (x === 'block' || x === 'unblock') {
                        if (x === 'block' && !confirm(`לחסום את ${name}?\nהמשתמש ינותק מכל המכשירים ולא יוכל להיכנס.`)) return;
                        await api('admin/users/' + id, 'PATCH', { status: x === 'block' ? 'blocked' : 'active' });
                        await user(id);
                        return msg(x === 'block' ? 'המשתמש נחסם' : 'החסימה בוטלה', 'success');
                    }
                    if (x === 'unlock') {
                        await api('admin/users/' + id, 'PATCH', { unlock: true });
                        await user(id);
                        return msg('הנעילה שוחררה', 'success');
                    }
                    if (x === 'delete') {
                        if (!confirm(`למחוק לצמיתות את ${name}?\nכל המערכות, הסיסמאות והחיבורים שלו יימחקו.`)) return;
                        await api('admin/users/' + id, 'DELETE');
                        await users();
                        return msg('המשתמש נמחק', 'success');
                    }
                    const r2 = await api('admin/users/' + id + '/' + x, 'POST');
                    if (x === 'logout-all') { await user(id); return msg('המשתמש נותק מכל המכשירים', 'success'); }
                    msg('המייל נשלח אל ' + r2.email, 'success');
                });
            });
        }

        // ---------- משתמש חדש ----------
        function newUser() {
            const pw = Math.random().toString(36).slice(2, 6) + Math.floor(1000 + Math.random() * 9000);
            view.innerHTML = `
                <form class="am-section adm-new" autocomplete="off">
                    <div class="am-section-head"><h4><i class="fas fa-user-plus"></i> פתיחת משתמש חדש</h4></div>
                    <div class="adm-grid">
                        <label>שם להצגה<input class="simple-input" name="displayName"></label>
                        <label>שם משתמש<input class="simple-input" name="username" required dir="auto"></label>
                        <label>מייל<input class="simple-input" name="email" type="email" dir="ltr"></label>
                        <label>סיסמה<input class="simple-input" name="password" value="${pw}" required></label>
                        <label>הרשאה<select class="simple-input" name="role"><option value="user">משתמש</option><option value="admin">מנהל</option></select></label>
                        <label class="adm-check"><input type="checkbox" name="sendWelcome" checked> לשלוח למשתמש מייל עם פרטי הכניסה</label>
                    </div>
                    <div class="am-hint">משתמש שנפתח כאן לא צריך לאמת את המייל.</div>
                    <button class="submit-btn adm-save" type="submit"><i class="fas fa-plus"></i> פתיחת המשתמש</button>
                </form>`;
            const f = view.querySelector('.adm-new');
            f.email.oninput = () => { if (!f.username.dataset.touched) f.username.value = f.email.value.trim(); };
            f.username.oninput = () => { f.username.dataset.touched = '1'; };
            f.onsubmit = e => {
                e.preventDefault();
                act(f.querySelector('.adm-save'), async () => {
                    const r = await api('admin/users', 'POST', {
                        displayName: f.displayName.value.trim(), username: f.username.value.trim(), email: f.email.value.trim(),
                        password: f.password.value, role: f.role.value, sendWelcome: f.sendWelcome.checked && !!f.email.value.trim(),
                    });
                    ov.querySelectorAll('.adm-tabs button').forEach(b => b.classList.toggle('active', b.dataset.v === 'users'));
                    await user(r.user.id);
                    msg('המשתמש נפתח' + (r.mailError ? ', אבל שליחת המייל נכשלה: ' + r.mailError : (f.sendWelcome.checked && f.email.value ? ' ונשלח אליו מייל עם פרטי הכניסה' : '')), r.mailError ? 'error' : 'success');
                });
            };
            setTimeout(() => f.displayName.focus(), 50);
        }

        // ---------- הגדרות ----------
        async function settings() {
            view.innerHTML = '<div class="ym-mfa-loading"><i class="fas fa-circle-notch fa-spin"></i> טוען...</div>';
            let r;
            try { r = await api('admin/settings'); } catch (e) { return msg(e.message, 'error'); }
            const s = r.settings;
            view.innerHTML = `
                <form class="am-section adm-settings">
                    <div class="am-section-head"><h4><i class="fas fa-sliders"></i> הגדרות האתר</h4></div>
                    <label class="adm-check"><input type="checkbox" name="registration_open" ${s.registration_open === '1' ? 'checked' : ''}> אפשר לפתוח חשבון חדש מהאתר (כולל עם Google)</label>
                    <label class="adm-check"><input type="checkbox" name="require_verify" ${s.require_verify === '1' ? 'checked' : ''}> חשבון חדש צריך לאמת מייל לפני הכניסה</label>
                    <div class="adm-grid">
                        <label>מספר מערכות מרבי לחשבון (ברירת מחדל)<input class="simple-input" type="number" min="0" name="default_max_systems" value="${esc(s.default_max_systems)}"></label>
                        <label>שולח המיילים<input class="simple-input" name="mail_from" dir="auto" value="${esc(s.mail_from)}" placeholder="${esc(r.mail.from || '')}"></label>
                    </div>
                    <div class="am-hint">${r.mail.ready ? '<i class="fas fa-circle-check" style="color:#16a34a"></i> שליחת מיילים פעילה' : '<i class="fas fa-triangle-exclamation" style="color:#d97706"></i> שליחת מיילים לא מוגדרת'} · השולח צריך להיות בדומיין smti.uk</div>
                    <button class="submit-btn adm-save" type="submit"><i class="fas fa-check"></i> שמירה</button>
                </form>`;
            const f = view.querySelector('.adm-settings');
            f.onsubmit = e => {
                e.preventDefault();
                act(f.querySelector('.adm-save'), async () => {
                    await api('admin/settings', 'PUT', {
                        registration_open: f.registration_open.checked ? '1' : '0',
                        require_verify: f.require_verify.checked ? '1' : '0',
                        default_max_systems: f.default_max_systems.value || '200',
                        mail_from: f.mail_from.value.trim(),
                    });
                    msg('ההגדרות נשמרו', 'success');
                });
            };
        }

        users();
    };
})();
