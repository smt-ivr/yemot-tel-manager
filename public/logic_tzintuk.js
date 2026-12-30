// =====================================================================
//  ניהול צינתוקים חינמיים (מודול type=tzintuk של ימות)
//  - רשימות הצינתוקים וכמות הרשומים (TzintukimListManagement getlists)
//  - רשומים לרשימה עם שמות מ-PhonesName.ini, עריכת שמות, ייצוא
//  - יומן פעולות (getLogList), איפוס רשימה (resetList)
//  - הפעלת צינתוק חינמי לרשימות (RunTzintuk עם tzl:) או בתשלום למספרים
//  - הקמת שלוחות הרשמה / ניהול עם כל ההגדרות של המודול
// =====================================================================
(function () {
    'use strict';

    const API = () => (typeof FM_CONFIG !== 'undefined' && FM_CONFIG.apiBase) || 'https://www.call2all.co.il/ym/api/';
    const TOKEN = () => (typeof FM_CONFIG !== 'undefined' && FM_CONFIG.token) || (typeof currentUserToken !== 'undefined' ? currentUserToken : '');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const toast = (m, t) => window.fmToast ? window.fmToast(m, t) : alert(m);
    const dialog = o => window.fmDialog(o);
    const confirmDlg = (m, ok, danger, title) => window.fmConfirm(m, ok, danger, title);

    async function call(method, params, asJson) {
        let res;
        if (asJson) {
            res = await fetch(API() + method, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN(), ...params }) });
        } else {
            const body = new URLSearchParams();
            body.append('token', TOKEN());
            Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') body.append(k, v); });
            res = await fetch(API() + method, { method: 'POST', body });
        }
        const data = await res.json().catch(() => ({ responseStatus: 'ERROR', message: 'תשובה לא תקינה מהשרת' }));
        if (window.checkSessionError && window.checkSessionError(data)) throw new Error('החיבור למערכת פג');
        if (data.responseStatus !== 'OK') throw new Error(data.message || 'שגיאה לא ידועה');
        return data;
    }
    const tzm = (action, list) => call('TzintukimListManagement', { action, TzintukimList: list });

    const OPS = {
        AddToListTzintuk: ['fa-user-plus', 'הצטרפות לרשימה', 'add'],
        RunTzintuk: ['fa-bell', 'הפעלת צינתוק', 'run'],
        RemovingToListTzintuk: ['fa-user-minus', 'הסרה מהרשימה', 'remove'],
        AdminRemovingToListTzintuk: ['fa-user-xmark', 'מנהל הסיר מספר', 'remove'],
        ResetToListTzintuk: ['fa-eraser', 'איפוס הרשימה', 'reset'],
    };
    const opInfo = t => OPS[t] || ['fa-circle-info', t || '', 'other'];
    const fmtPhone = p => String(p || '');

    let state = { lists: null, view: 'lists', list: null, loaded: false, names: null };
    function view() { return document.getElementById('tz-view'); }

    // ---------- מסך ראשי: הרשימות ----------
    async function loadLists() {
        const v = view();
        v.innerHTML = loader('טוען את רשימות הצינתוקים...');
        try {
            const r = await tzm('getlists');
            state.lists = (r.lists || []).map(mapList);
            state.loaded = true;
            renderLists();
        } catch (e) {
            v.innerHTML = `<div class="tz-wrap">${header()}<div class="tz-empty error"><i class="fas fa-triangle-exclamation"></i><b>לא ניתן לטעון את הרשימות</b><span>${esc(e.message)}</span><button class="am-btn" data-tz="reload"><i class="fas fa-rotate"></i><span>נסה שוב</span></button></div></div>`;
            bindCommon();
        }
    }

    function mapList(l) {
        const subscribers = +l.subscribers || 0;
        const blocked = +l.blocked || 0;
        return { name: String(l.listName), subscribers, blocked, active: l.active != null ? +l.active || 0 : subscribers - blocked };
    }

    function loader(t) { return `<div class="tz-loading"><i class="fas fa-circle-notch fa-spin"></i> ${esc(t)}</div>`; }

    function header(extra) {
        return `<div class="tz-head">
            <div class="tz-title"><i class="fas fa-bell"></i><div><h3>צינתוקים חינמיים</h3><small>שליחת צינתוק לרשימה שהמאזינים נרשמו אליה - ללא עלות יחידות</small></div></div>
            <div class="tz-head-actions">${extra || ''}
                <button class="am-btn primary" data-tz="send"><i class="fas fa-paper-plane"></i><span>שליחת צינתוק</span></button>
                <button class="am-btn" data-tz="sched"><i class="fas fa-clock"></i><span>מתוזמנים</span></button>
                <button class="am-btn" data-tz="setup"><i class="fas fa-wand-magic-sparkles"></i><span>הקמת שלוחה</span></button>
                <button class="am-btn" data-tz="reload" title="רענון"><i class="fas fa-rotate"></i></button>
            </div>
        </div>`;
    }

    function renderLists() {
        const v = view();
        const lists = state.lists || [];
        const total = lists.reduce((a, l) => a + l.subscribers, 0);
        const totalBlocked = lists.reduce((a, l) => a + l.blocked, 0);
        v.innerHTML = `<div class="tz-wrap">
            ${header()}
            ${lists.length ? `
            <div class="tz-stats">
                <div><b>${lists.length}</b><span>רשימות</span></div>
                <div><b>${total.toLocaleString('he-IL')}</b><span>רשומים בסך הכל</span></div>
                <div class="ok"><b>${(total - totalBlocked).toLocaleString('he-IL')}</b><span>פעילים</span></div>
                <div class="blk"><b>${totalBlocked.toLocaleString('he-IL')}</b><span>חסומים</span></div>
            </div>
            <div class="tz-lists">
                ${lists.map(l => `
                <div class="tz-card" data-list="${esc(l.name)}">
                    <div class="tz-card-top">
                        <div class="tz-card-name"><i class="fas fa-list-ul"></i><b>${esc(l.name)}</b></div>
                        <div class="tz-count"><b>${l.subscribers.toLocaleString('he-IL')}</b><span>רשומים</span></div>
                    </div>
                    <div class="tz-split">
                        <span class="ok"><i class="fas fa-circle-check"></i> ${l.active.toLocaleString('he-IL')} פעילים</span>
                        <span class="blk ${l.blocked ? '' : 'zero'}"><i class="fas fa-ban"></i> ${l.blocked.toLocaleString('he-IL')} חסומים</span>
                    </div>
                    <div class="tz-card-actions">
                        <button class="am-btn primary" data-a="send"><i class="fas fa-paper-plane"></i><span>שלח צינתוק</span></button>
                        <button class="am-btn" data-a="members"><i class="fas fa-users"></i><span>רשומים</span></button>
                        <button class="am-btn" data-a="log"><i class="fas fa-clock-rotate-left"></i><span>יומן</span></button>
                        <button class="am-btn danger" data-a="reset" title="איפוס הרשימה"><i class="fas fa-eraser"></i></button>
                    </div>
                </div>`).join('')}
            </div>` : `
            <div class="tz-empty">
                <i class="fas fa-bell-slash"></i>
                <b>אין עדיין רשימות צינתוקים במערכת</b>
                <span>רשימה נוצרת כשמאזין נרשם בשלוחה מסוג "צינתוקים והתראות". אפשר להקים כאן שלוחת הרשמה ושלוחת ניהול בכמה לחיצות.</span>
                <button class="am-btn primary" data-tz="setup"><i class="fas fa-wand-magic-sparkles"></i><span>הקמת שלוחת צינתוקים</span></button>
            </div>`}
            <div class="tz-note"><i class="fas fa-circle-info"></i> שליחה לרשימות חינמית. שליחה למספרים שהוקלדו ידנית עולה 0.1 יחידה לכל מספר. הסרת מספר בודד מהרשימה אפשרית מהטלפון בשלוחת הניהול (מקש 2), וחסימה במקש 6.</div>
        </div>`;
        bindCommon();
        v.querySelectorAll('.tz-card [data-a]').forEach(b => b.onclick = () => {
            const name = b.closest('.tz-card').dataset.list;
            const a = b.dataset.a;
            if (a === 'send') return sendDialog([name]);
            if (a === 'members') return showMembers(name);
            if (a === 'log') return showLog(name);
            if (a === 'reset') return resetList(name);
        });
    }

    function bindCommon() {
        view().querySelectorAll('[data-tz]').forEach(b => b.onclick = () => {
            const a = b.dataset.tz;
            if (a === 'reload') return state.view === 'lists' ? loadLists() : (state.view === 'members' ? showMembers(state.list) : showLog(state.list));
            if (a === 'send') return sendDialog(state.view === 'lists' ? [] : [state.list]);
            if (a === 'setup') return setupDialog();
            if (a === 'sched') return window.ytmTzSched.manageDialog();
            if (a === 'back') { state.view = 'lists'; return state.loaded ? renderLists() : loadLists(); }
        });
    }

    function subHeader(title, icon, extra) {
        return `<div class="tz-head">
            <div class="tz-title"><button class="tz-back" data-tz="back" title="חזרה לרשימות"><i class="fas fa-arrow-right"></i></button>
                <i class="fas ${icon}"></i><div><h3>${title}</h3><small>רשימה: ${esc(state.list)}</small></div></div>
            <div class="tz-head-actions">${extra || ''}
                <button class="am-btn primary" data-tz="send"><i class="fas fa-paper-plane"></i><span>שלח צינתוק</span></button>
                <button class="am-btn" data-tz="reload" title="רענון"><i class="fas fa-rotate"></i></button>
            </div>
        </div>`;
    }

    // ---------- שמות מ-PhonesName.ini ----------
    const NAMES_FILE = 'ivr2:/PhonesName.ini';
    async function loadNames() {
        try {
            const r = await fetch(`${API()}GetTextFile?token=${encodeURIComponent(TOKEN())}&what=${encodeURIComponent(NAMES_FILE)}`).then(x => x.json());
            const map = {};
            const lines = String(r.contents || '').split(/\r?\n/);
            lines.forEach(l => { const i = l.indexOf('='); if (i > 0) map[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
            state.names = { map, lines: r.responseStatus === 'OK' ? lines : [] };
        } catch (e) { state.names = { map: {}, lines: [] }; }
        return state.names;
    }
    async function saveName(phone, name) {
        const n = await loadNames();
        const out = [];
        let found = false;
        n.lines.forEach(l => {
            const i = l.indexOf('=');
            if (i > 0 && l.slice(0, i).trim() === phone) { found = true; if (name) out.push(phone + '=' + name); }
            else if (l.trim() !== '') out.push(l);
        });
        if (!found && name) out.push(phone + '=' + name);
        await call('UploadTextFile', { what: NAMES_FILE, contents: out.join('\n') });
    }

    // ---------- רשומים ----------
    async function showMembers(list) {
        state.view = 'members';
        state.list = list;
        const v = view();
        v.innerHTML = `<div class="tz-wrap">${subHeader('רשומים לרשימה', 'fa-users')}${loader('טוען רשומים...')}</div>`;
        bindCommon();
        let r;
        try { [r] = await Promise.all([tzm('getlistEnteres', list), loadNames()]); }
        catch (e) { v.querySelector('.tz-loading').outerHTML = `<div class="tz-empty error"><i class="fas fa-triangle-exclamation"></i><span>${esc(e.message)}</span></div>`; return; }
        if (state.view !== 'members' || state.list !== list) return;
        const blockedSet = new Set((Array.isArray(r.blocked) ? r.blocked : []).map(x => String(x.phone || x)));
        const rows = (r.enteres || []).map(e => ({ phone: String(e.phone || ''), name: e.name || state.names.map[String(e.phone)] || '', blocked: e.active === false || blockedSet.has(String(e.phone)) }));
        blockedSet.forEach(p => { if (!rows.some(x => x.phone === p)) rows.push({ phone: p, name: state.names.map[p] || '', blocked: true }); });
        const nBlocked = rows.filter(x => x.blocked).length;
        v.innerHTML = `<div class="tz-wrap">
            ${subHeader('רשומים לרשימה', 'fa-users', `
                <button class="am-btn" data-m="copy" title="העתקת המספרים"><i class="fas fa-copy"></i><span>העתק</span></button>
                <button class="am-btn" data-m="csv" title="ייצוא לאקסל"><i class="fas fa-file-csv"></i><span>ייצוא</span></button>`)}
            <div class="tz-toolbar">
                <div class="tz-search"><i class="fas fa-magnifying-glass"></i><input class="simple-input" placeholder="חיפוש לפי מספר או שם" data-m="q"></div>
                <div class="tz-chips">
                    <button class="tz-chip active" data-st="">הכל <b>${rows.length.toLocaleString('he-IL')}</b></button>
                    <button class="tz-chip" data-st="active"><i class="fas fa-circle-check"></i> פעילים <b>${(rows.length - nBlocked).toLocaleString('he-IL')}</b></button>
                    <button class="tz-chip" data-st="blocked"><i class="fas fa-ban"></i> חסומים <b>${nBlocked.toLocaleString('he-IL')}</b></button>
                </div>
            </div>
            ${rows.length ? `<div class="tz-table-wrap"><table class="tz-table">
                <thead><tr><th>#</th><th>טלפון</th><th>שם</th><th>מצב</th><th></th></tr></thead>
                <tbody>${rows.map((x, i) => `<tr data-p="${esc(x.phone)}" data-st="${x.blocked ? 'blocked' : 'active'}" data-s="${esc((x.phone + ' ' + x.name).toLowerCase())}" class="${x.blocked ? 'is-blocked' : ''}">
                    <td class="tz-num">${i + 1}</td><td dir="ltr" class="tz-phone">${esc(fmtPhone(x.phone))}</td>
                    <td class="tz-name">${x.name ? esc(x.name) : '<span class="muted">—</span>'}</td>
                    <td>${x.blocked ? '<span class="tz-op remove"><i class="fas fa-ban"></i> חסום</span>' : '<span class="tz-op add"><i class="fas fa-circle-check"></i> פעיל</span>'}</td>
                    <td class="tz-row-act"><button class="tz-icon" data-m="name" title="עריכת שם"><i class="fas fa-pen"></i></button></td></tr>`).join('')}
                </tbody></table></div>` : '<div class="tz-empty"><i class="fas fa-user-slash"></i><b>הרשימה ריקה</b></div>'}
            <div class="tz-note"><i class="fas fa-circle-info"></i> השמות נשמרים בקובץ PhonesName.ini בשלוחה הראשית ומוצגים גם באתר של ימות.</div>
        </div>`;
        bindCommon();
        const q = v.querySelector('[data-m=q]');
        let st = '';
        const applyF = () => {
            const t = q ? q.value.trim().toLowerCase().replace(/-/g, '') : '';
            v.querySelectorAll('.tz-table tbody tr').forEach(tr => { tr.style.display = (!t || tr.dataset.s.replace(/-/g, '').includes(t)) && (!st || tr.dataset.st === st) ? '' : 'none'; });
        };
        if (q) q.oninput = applyF;
        v.querySelectorAll('[data-st]').forEach(c => { if (c.tagName !== 'BUTTON') return; c.onclick = () => { v.querySelectorAll('button[data-st]').forEach(x => x.classList.toggle('active', x === c)); st = c.dataset.st; applyF(); }; });
        const copy = v.querySelector('[data-m=copy]');
        const shown = () => rows.filter(x => !st || (st === 'blocked') === x.blocked);
        if (copy) copy.onclick = () => { const l = shown(); navigator.clipboard.writeText(l.map(x => x.phone).join('\n')).then(() => toast('הועתקו ' + l.length + ' מספרים'), () => toast('ההעתקה נכשלה', 'error')); };
        const csv = v.querySelector('[data-m=csv]');
        if (csv) csv.onclick = () => download(`tzintuk-${list}.csv`, [['טלפון', 'שם', 'מצב'], ...shown().map(x => [x.phone, x.name, x.blocked ? 'חסום' : 'פעיל'])]);
        v.querySelectorAll('[data-m=name]').forEach(b => b.onclick = async () => {
            const tr = b.closest('tr');
            const phone = tr.dataset.p;
            const cur = rows.find(x => x.phone === phone);
            const res = await dialog({ title: 'שם למספר ' + phone, icon: 'fa-id-badge', okText: 'שמור', fields: [{ id: 'name', label: 'שם (ריק למחיקה):', value: cur.name }] });
            if (!res) return;
            const name = res.name.replace(/[\r\n=]/g, ' ').trim();
            try {
                await saveName(phone, name);
                cur.name = name;
                tr.querySelector('.tz-name').innerHTML = name ? esc(name) : '<span class="muted">—</span>';
                tr.dataset.s = (phone + ' ' + name).toLowerCase();
                toast('השם נשמר');
            } catch (e) { toast('השמירה נכשלה: ' + e.message, 'error'); }
        });
    }

    function download(file, rows) {
        const csv = '\ufeff' + rows.map(r => r.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        a.download = file;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    // ---------- יומן ----------
    async function showLog(list) {
        state.view = 'log';
        state.list = list;
        const v = view();
        v.innerHTML = `<div class="tz-wrap">${subHeader('יומן פעולות', 'fa-clock-rotate-left')}${loader('טוען את היומן...')}</div>`;
        bindCommon();
        let r;
        try { r = await tzm('getLogList', list); }
        catch (e) { v.querySelector('.tz-loading').outerHTML = `<div class="tz-empty error"><i class="fas fa-triangle-exclamation"></i><span>${esc(e.message)}</span></div>`; return; }
        if (state.view !== 'log' || state.list !== list) return;
        const ev = (r.events || []).slice().reverse();
        const counts = {};
        ev.forEach(e => { const k = opInfo(e.TypeOperation)[2]; counts[k] = (counts[k] || 0) + 1; });
        v.innerHTML = `<div class="tz-wrap">
            ${subHeader('יומן פעולות', 'fa-clock-rotate-left', `<button class="am-btn" data-l="csv"><i class="fas fa-file-csv"></i><span>ייצוא</span></button>`)}
            <div class="tz-toolbar">
                <div class="tz-chips">
                    <button class="tz-chip active" data-f="">הכל <b>${ev.length}</b></button>
                    <button class="tz-chip" data-f="run"><i class="fas fa-bell"></i> צינתוקים <b>${counts.run || 0}</b></button>
                    <button class="tz-chip" data-f="add"><i class="fas fa-user-plus"></i> הצטרפויות <b>${counts.add || 0}</b></button>
                    <button class="tz-chip" data-f="remove"><i class="fas fa-user-minus"></i> הסרות <b>${counts.remove || 0}</b></button>
                    <button class="tz-chip" data-f="reset"><i class="fas fa-eraser"></i> איפוסים <b>${counts.reset || 0}</b></button>
                </div>
                <div class="tz-search"><i class="fas fa-magnifying-glass"></i><input class="simple-input" placeholder="חיפוש מספר" data-l="q"></div>
            </div>
            ${ev.length ? `<div class="tz-table-wrap"><table class="tz-table">
                <thead><tr><th>תאריך</th><th>שעה</th><th>פעולה</th><th>מבצע הפעולה</th><th>על מספר</th><th>שלוחה</th><th>למערכת</th></tr></thead>
                <tbody>${ev.map(e => { const [ic, label, k] = opInfo(e.TypeOperation); return `<tr data-k="${k}" data-s="${esc(String(e.Phone || '') + ' ' + String(e.PhoneAction || ''))}">
                    <td dir="ltr">${esc(e.Date)}</td><td dir="ltr">${esc(e.Time)}</td>
                    <td><span class="tz-op ${k}"><i class="fas ${ic}"></i> ${esc(label)}</span></td>
                    <td dir="ltr" class="tz-phone">${esc(e.Phone)}</td><td dir="ltr" class="tz-phone">${esc(e.PhoneAction || '')}</td>
                    <td dir="ltr">${esc(e.Folder || '')}</td><td dir="ltr">${esc(e.CustomerDID || '')}</td></tr>`; }).join('')}
                </tbody></table></div>` : '<div class="tz-empty"><i class="fas fa-inbox"></i><b>אין פעולות ביומן</b></div>'}
        </div>`;
        bindCommon();
        let f = '', q = '';
        const apply = () => v.querySelectorAll('.tz-table tbody tr').forEach(tr => {
            tr.style.display = (!f || tr.dataset.k === f) && (!q || tr.dataset.s.replace(/-/g, '').includes(q)) ? '' : 'none';
        });
        v.querySelectorAll('.tz-chip').forEach(c => c.onclick = () => {
            v.querySelectorAll('.tz-chip').forEach(x => x.classList.toggle('active', x === c));
            f = c.dataset.f; apply();
        });
        const qi = v.querySelector('[data-l=q]');
        if (qi) qi.oninput = () => { q = qi.value.trim().replace(/-/g, ''); apply(); };
        v.querySelector('[data-l=csv]').onclick = () => download(`tzintuk-log-${list}.csv`,
            [['תאריך', 'שעה', 'פעולה', 'מבצע הפעולה', 'על מספר', 'שלוחה', 'מערכת'], ...ev.map(e => [e.Date, e.Time, opInfo(e.TypeOperation)[1], e.Phone, e.PhoneAction || '', e.Folder || '', e.CustomerDID || ''])]);
    }

    // ---------- איפוס ----------
    async function resetList(name) {
        const l = (state.lists || []).find(x => x.name === name);
        const r = await dialog({
            title: 'איפוס רשימת צינתוקים', icon: 'fa-triangle-exclamation', okText: 'אפס את הרשימה', danger: true,
            message: `כל ${l ? l.subscribers.toLocaleString('he-IL') + ' ' : ''}הרשומים לרשימה "${name}" יימחקו, ואי אפשר לשחזר אותם. המאזינים יצטרכו להירשם מחדש.`,
            fields: [{ id: 'confirm', label: `לאישור, הקלידו את שם הרשימה (${name}):`, ltr: true }],
        });
        if (!r) return;
        if (r.confirm.trim() !== name) return toast('שם הרשימה לא תואם - האיפוס בוטל', 'error');
        try {
            await tzm('resetList', name);
            toast('הרשימה אופסה');
            state.view = 'lists';
            loadLists();
        } catch (e) { toast('האיפוס נכשל: ' + e.message, 'error'); }
    }

    // ---------- זיהויים מאושרים ----------
    const localNum = n => { n = String(n || '').trim(); return n.startsWith('+972') ? '0' + n.slice(4) : n; };
    let callerCache = null;
    async function approvedCallerIds() {
        if (callerCache && callerCache.token === TOKEN()) return callerCache.ids;
        let ids = [];
        try {
            const r = await call('GetApprovedCallerIDs', {});
            const c = r.call || {};
            const main = localNum(c.mainDid);
            const seen = new Set();
            const add = (n, label) => { n = localNum(n); if (n && !seen.has(n)) { seen.add(n); ids.push({ n, label }); } };
            if (main) { seen.add(main); ids.main = main; }
            (c.secondaryDids || []).forEach(n => add(n, 'מספר משני'));
            (c.callerIds || []).forEach(n => add(n, 'זיהוי מאושר'));
        } catch (e) { /* אין הרשאה או שגיאה - נשאר שדה חופשי */ }
        callerCache = { token: TOKEN(), ids };
        return ids;
    }

    // מספרי הרשימות לפי מצב (פעילים / חסומים), עם מטמון לחלון הנוכחי
    async function listPhones(names, which) {
        const out = new Set();
        for (const n of names) {
            if (!state.entries) state.entries = {};
            if (!state.entries[n]) {
                const r = await tzm('getlistEnteres', n);
                const ph = x => String(x.phone || x);
                const blocked = Array.isArray(r.blocked) ? r.blocked.map(ph) : (r.enteres || []).filter(e => e.active === false).map(ph);
                const active = Array.isArray(r.active) ? r.active.map(ph) : (r.enteres || []).filter(e => e.active !== false).map(ph);
                state.entries[n] = { active, blocked };
            }
            const e = state.entries[n];
            if (which !== 'blocked') e.active.forEach(p => out.add(p));
            if (which !== 'active') e.blocked.forEach(p => out.add(p));
        }
        return Array.from(out);
    }

    // ---------- שליחת צינתוק ----------
    async function sendDialog(preselected) {
        if (!state.lists) { try { const r = await tzm('getlists'); state.lists = (r.lists || []).map(mapList); } catch (e) { state.lists = []; } }
        state.entries = {};
        const lists = state.lists;
        const ov = document.createElement('div');
        ov.className = 'fm-modal fm-dialog tz-send';
        ov.innerHTML = `
            <div class="fm-modal-content fm-dialog-box wide">
                <div class="fm-modal-header"><h3><i class="fas fa-paper-plane"></i> שליחת צינתוק</h3><button class="close-modal-btn" data-x><i class="fas fa-times"></i></button></div>
                <div class="fm-modal-body">
                    <div class="am-seg tz-seg">
                        <button type="button" class="active" data-mode="lists"><i class="fas fa-list-ul"></i> לרשימות צינתוקים</button>
                        <button type="button" data-mode="phones"><i class="fas fa-keyboard"></i> למספרים (0.1 יחידה למספר)</button>
                    </div>
                    <div class="tz-pane" data-pane="lists">
                        ${lists.length ? `
                        <div class="tz-pick-head"><span>בחרו רשימות (עד 50). מספר שרשום בכמה רשימות יקבל צינתוק אחד.</span><button type="button" class="gate-link" data-all>בחר הכל</button></div>
                        <div class="tz-pick">${lists.map(l => `<label class="tz-pick-item"><input type="checkbox" value="${esc(l.name)}" ${preselected.includes(l.name) ? 'checked' : ''}><span>${esc(l.name)}</span><small title="פעילים">${l.active.toLocaleString('he-IL')}</small>${l.blocked ? `<small class="blk" title="חסומים"><i class="fas fa-ban"></i> ${l.blocked.toLocaleString('he-IL')}</small>` : ''}</label>`).join('')}</div>
                        <div class="tz-target">
                            <span class="tz-lbl">למי לשלוח:</span>
                            <label class="tz-radio"><input type="radio" name="tzt" value="active" checked><span><b>פעילים בלבד</b><small>חינם - הצינתוק החינמי של הרשימה</small></span></label>
                            <label class="tz-radio"><input type="radio" name="tzt" value="all"><span><b>כולם, כולל החסומים</b><small>בעלות 0.1 יחידה למספר</small></span></label>
                            <label class="tz-radio"><input type="radio" name="tzt" value="blocked"><span><b>חסומים בלבד</b><small>בעלות 0.1 יחידה למספר</small></span></label>
                        </div>
                        <div class="tz-sum" data-sum></div>` : '<div class="tz-empty small"><span>אין רשימות צינתוקים במערכת. אפשר לשלוח למספרים, או להקים שלוחת הרשמה.</span></div>'}
                    </div>
                    <div class="tz-pane" data-pane="phones" hidden>
                        <label class="tz-lbl">מספרי טלפון (מופרדים בשורה, פסיק או רווח):</label>
                        <textarea class="fm-textarea" dir="ltr" data-phones rows="4" placeholder="0501234567&#10;0527654321"></textarea>
                        <div class="tz-sum warn" data-psum></div>
                    </div>
                    ${window.ytmTzSched.html()}
                    <div class="tz-caller">
                        <label class="tz-lbl">זיהוי יוצא <b class="tz-req">— חובה לבחור. מי שיחזיר צלצול יגיע למספר הזה</b></label>
                        <div class="tz-caller-opts" data-callers><span class="tz-muted"><i class="fas fa-circle-notch fa-spin"></i> טוען זיהויים מאושרים...</span></div>
                        <input class="fm-input" dir="ltr" data-caller-other placeholder="מספר זיהוי מאושר" hidden>
                        <small class="tz-hint" data-rand-hint hidden><i class="fas fa-shuffle"></i> זיהוי אקראי: הצינתוק יוצא ממספר אקראי, ואחרי השליחה יוצגו 4 הספרות האחרונות שלו. אפשר לשלוח כך למספר אחד בלבד.</small>
                    </div>
                    <details class="tz-adv">
                        <summary><i class="fas fa-sliders"></i> אפשרויות נוספות</summary>
                        <label class="tz-lbl">משך הצינתוק בשניות<input class="fm-input" type="number" min="1" max="16" step="0.5" data-timeout placeholder="9"><small>ברירת מחדל 9, מקסימום 16</small></label>
                        <label class="tz-check"><input type="checkbox" data-answer> אפשר למקבל לענות ולהקיש 1 למעבר למערכת</label>
                        <label class="tz-lbl" data-goto-wrap hidden>שלוחה למעבר בהקשה על 1 (לא חובה)<input class="fm-input" dir="ltr" data-goto placeholder="לדוגמה: /2/8"><small>בלי שלוחה - הניתוב כמו בחיוג ישיר למספר שממנו יצא הצינתוק</small></label>
                    </details>
                    <div class="tz-result" hidden></div>
                </div>
                <div class="fm-modal-footer">
                    <button class="fm-btn-secondary" data-x>סגירה</button>
                    <button class="fm-btn-primary" data-go><i class="fas fa-paper-plane"></i> שלח צינתוק</button>
                </div>
            </div>`;
        document.body.appendChild(ov);
        let mode = 'lists';
        const $ = s => ov.querySelector(s);
        const close = () => ov.remove();
        ov.querySelectorAll('[data-x]').forEach(b => b.onclick = close);
        ov.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
        const checked = () => Array.from(ov.querySelectorAll('.tz-pick input:checked')).map(i => i.value);
        const target = () => { const r = ov.querySelector('input[name=tzt]:checked'); return r ? r.value : 'active'; };
        const phonesList = () => Array.from(new Set(($('[data-phones]').value || '').split(/[\s,;:]+/).map(p => p.replace(/[^\d+*]/g, '')).filter(Boolean)));
        // תזמון דרך מערכת המשימות של ימות: לרשימות צינתוקים, לפעילים בלבד
        const sched = window.ytmTzSched.bind(ov, () => schedSync());
        const schedOk = () => mode === 'lists' && target() === 'active';
        function schedSync() {
            const btn = $('[data-go]');
            btn.innerHTML = sched.on ? '<i class="fas fa-clock"></i> תזמן צינתוק' : '<i class="fas fa-paper-plane"></i> שלח צינתוק';
            if (!sched.on) return;
            const n = checked().length;
            if (!schedOk()) sched.note('<i class="fas fa-triangle-exclamation"></i> ימות מאפשרים לתזמן צינתוק רק לרשימת צינתוקים, לפעילים בלבד. בחרו "לרשימות צינתוקים" ו"פעילים בלבד", או שלחו עכשיו.', true);
            else sched.note(`<i class="fas fa-circle-info"></i> ${n > 1 ? `ייווצרו ${n} משימות מתוזמנות בימות, אחת לכל רשימה.` : 'תיווצר משימה מתוזמנת בימות.'} הצינתוק יישלח חינם לפעילים ברשימה בכל מועד. משך הצינתוק ומעבר בהקשה (באפשרויות הנוספות) לא חלים על צינתוק מתוזמן.`);
        }
        ov.addEventListener('change', () => { if (sched.on) schedSync(); });
        ov.addEventListener('click', e => { if (e.target.closest('[data-mode]') && sched.on) setTimeout(schedSync, 0); });

        // זיהויים מאושרים
        approvedCallerIds().then(ids => {
            const box = $('[data-callers]');
            if (!box) return;
            box.innerHTML = [
                `<label class="tz-cid"><input type="radio" name="cid" value="${ids.main ? esc(ids.main) : '__main'}"><span ${ids.main ? 'dir="ltr"' : ''}>${ids.main ? esc(ids.main) : 'המספר הראשי'}</span><small>המספר הראשי</small></label>`,
                ...ids.map(x => `<label class="tz-cid"><input type="radio" name="cid" value="${esc(x.n)}"><span dir="ltr">${esc(x.n)}</span><small>${esc(x.label)}</small></label>`),
                `<label class="tz-cid rand"><input type="radio" name="cid" value="RAND"><span><i class="fas fa-shuffle"></i> אקראי</span><small>למספר אחד</small></label>`,
                `<label class="tz-cid"><input type="radio" name="cid" value="__other"><span>אחר...</span></label>`,
            ].join('');
            box.querySelectorAll('input[name=cid]').forEach(r => r.onchange = () => {
                $('[data-caller-other]').hidden = r.value !== '__other' || !r.checked;
                $('[data-rand-hint]').hidden = r.value !== 'RAND' || !r.checked;
                if (r.value === '__other' && r.checked) $('[data-caller-other]').focus();
                if (r.value === 'RAND' && r.checked && mode === 'lists') ov.querySelector('[data-mode=phones]').click();
            });
        });
        const callerVal = () => {
            const r = ov.querySelector('input[name=cid]:checked');
            if (!r) return '';
            return r.value === '__other' ? $('[data-caller-other]').value.trim() : r.value;
        };

        let sumSeq = 0;
        async function summary() {
            const sum = $('[data-sum]');
            if (sum) {
                const sel = checked();
                const t = target();
                const seq = ++sumSeq;
                if (!sel.length) sum.innerHTML = 'לא נבחרו רשימות';
                else if (t === 'active') {
                    const n = lists.filter(l => sel.includes(l.name)).reduce((a, l) => a + l.active, 0);
                    sum.className = 'tz-sum';
                    sum.innerHTML = `<i class="fas fa-circle-check"></i> ${sel.length} רשימות · עד ${n.toLocaleString('he-IL')} מספרים פעילים · <b>ללא עלות</b>`;
                } else {
                    sum.className = 'tz-sum warn';
                    sum.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> סופר מספרים...';
                    try {
                        const ph = await listPhones(sel, t);
                        if (seq !== sumSeq) return;
                        sum.innerHTML = ph.length
                            ? `<i class="fas fa-coins"></i> ${ph.length.toLocaleString('he-IL')} מספרים${t === 'blocked' ? ' חסומים' : ' (כולל חסומים)'} · עלות משוערת <b>${(ph.length * 0.1).toFixed(1)} יחידות</b>`
                            : `<i class="fas fa-circle-info"></i> אין ${t === 'blocked' ? 'מספרים חסומים' : 'מספרים'} ברשימות שנבחרו`;
                    } catch (e) { if (seq === sumSeq) sum.innerHTML = 'לא ניתן לטעון את המספרים: ' + esc(e.message); }
                }
            }
            const ps = $('[data-psum]');
            const n = phonesList().length;
            ps.innerHTML = n ? `<i class="fas fa-coins"></i> ${n} מספרים · עלות משוערת ${(n * 0.1).toFixed(1)} יחידות` : '';
        }
        ov.querySelectorAll('.tz-pick input, input[name=tzt]').forEach(i => i.onchange = summary);
        const all = $('[data-all]');
        if (all) all.onclick = () => { const boxes = ov.querySelectorAll('.tz-pick input'); const on = Array.from(boxes).some(b => !b.checked); boxes.forEach(b => b.checked = on); summary(); };
        $('[data-phones]').oninput = summary;
        $('[data-answer]').onchange = () => { $('[data-goto-wrap]').hidden = !$('[data-answer]').checked; };
        ov.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
            mode = b.dataset.mode;
            ov.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('active', x === b));
            ov.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== mode);
            if (mode === 'phones') setTimeout(() => $('[data-phones]').focus(), 30);
        });
        summary();

        async function scheduleNow() {
            if (!schedOk()) return toast('ימות מאפשרים לתזמן צינתוק רק לרשימת צינתוקים, לפעילים בלבד', 'error');
            const sel = checked();
            if (!sel.length) return toast('יש לבחור לפחות רשימה אחת', 'error');
            if (!ov.querySelector('input[name=cid]:checked')) return toast('יש לבחור מאיזה זיהוי לשלוח — מי שיחזיר צלצול יגיע למספר הזה', 'error');
            const caller = callerVal();
            if (ov.querySelector('input[name=cid][value=__other]:checked') && !caller) return toast('יש להזין מספר זיהוי', 'error');
            if (caller.toUpperCase() === 'RAND') return toast('אי אפשר לתזמן צינתוק מזיהוי אקראי', 'error');
            let when;
            try { when = sched.read(); } catch (e) { return toast(e.message, 'error'); }
            const listTxt = sel.length === 1 ? `לרשימה "${sel[0]}"` : `ל-${sel.length} רשימות (${sel.join(', ')})`;
            if (!(await confirmDlg(`לתזמן צינתוק ${listTxt} ${when.label}?\nהצינתוק יישלח לפעילים ברשימה, ללא עלות.`, 'תזמן', false, 'אישור תזמון'))) return;
            const btn = $('[data-go]');
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> מתזמן...';
            const res = $('.tz-result');
            try {
                const r = await window.ytmTzSched.create(sel.map(n => ({ typeList: 'tzl', toList: n, name: `רשימה ${n}` })), sched, caller && caller !== '__main' ? caller : '');
                res.hidden = false; res.className = 'tz-result ok';
                res.innerHTML = `<div class="tz-result-head"><i class="fas fa-circle-check"></i> הצינתוק תוזמן ${esc(r.label)}</div>
                    <div>${r.count > 1 ? `נוצרו ${r.count} משימות` : 'נוצרה משימה'} במערכת המשימות של ימות. אפשר לראות ולמחוק ב"מתוזמנים".</div>
                    <button type="button" class="am-btn" data-open-sched><i class="fas fa-clock"></i><span>לצינתוקים המתוזמנים</span></button>`;
                res.querySelector('[data-open-sched]').onclick = () => { close(); window.ytmTzSched.manageDialog(); };
            } catch (e) {
                res.hidden = false; res.className = 'tz-result error';
                res.innerHTML = `<i class="fas fa-triangle-exclamation"></i> התזמון נכשל: ${esc(e.message)}`;
            } finally { btn.disabled = false; btn.innerHTML = '<i class="fas fa-clock"></i> תזמן צינתוק'; }
        }

        $('[data-go]').onclick = async () => {
            if (sched.on) return scheduleNow();
            const params = {};
            const caller = callerVal();
            const isRand = caller.toUpperCase() === 'RAND';
            const to = $('[data-timeout]').value.trim();
            if (!ov.querySelector('input[name=cid]:checked')) return toast('יש לבחור מאיזה זיהוי לשלוח — מי שיחזיר צלצול יגיע למספר הזה', 'error');
            if (ov.querySelector('input[name=cid][value=__other]:checked') && !caller) return toast('יש להזין מספר זיהוי', 'error');
            if (caller && caller !== '__main') params.callerId = isRand ? 'RAND' : caller;
            if (to) {
                const t = parseFloat(to);
                if (!(t > 0 && t <= 16)) return toast('משך הצינתוק חייב להיות בין 1 ל-16 שניות', 'error');
                params.TzintukTimeOut = t;
            }
            if ($('[data-answer]').checked) {
                params.sayInfoOnAnswer = 'true';
                const g = $('[data-goto]').value.trim();
                if (g) params.onAnswerTransferToFolder = g;
            }
            let asJson = false, desc, sentTo = null;
            if (mode === 'lists') {
                const sel = checked();
                const t = target();
                if (!sel.length) return toast('יש לבחור לפחות רשימה אחת', 'error');
                if (sel.length > 50) return toast('אפשר לשלוח לעד 50 רשימות בבת אחת', 'error');
                if (t === 'active') {
                    if (isRand) return toast('זיהוי אקראי אפשרי רק בשליחה למספר אחד', 'error');
                    if (sel.some(n => n.includes(','))) { asJson = true; params.phones = 'tzl:'; params.tzintukLists = sel; }
                    else params.phones = 'tzl:' + sel.join(',');
                    desc = (sel.length === 1 ? `לרשימה "${sel[0]}"` : `ל-${sel.length} רשימות`) + ' (פעילים בלבד, ללא עלות)';
                } else {
                    let ph;
                    try { ph = await listPhones(sel, t); } catch (e) { return toast('לא ניתן לטעון את המספרים: ' + e.message, 'error'); }
                    if (!ph.length) return toast(t === 'blocked' ? 'אין מספרים חסומים ברשימות שנבחרו' : 'אין מספרים ברשימות שנבחרו', 'error');
                    if (isRand && ph.length > 1) return toast('זיהוי אקראי אפשרי רק בשליחה למספר אחד', 'error');
                    params.phones = ph.join(':');
                    sentTo = ph;
                    desc = `ל-${ph.length} מספרים ${t === 'blocked' ? 'החסומים' : '(כולל החסומים)'} ב${sel.length === 1 ? `רשימה "${sel[0]}"` : `-${sel.length} רשימות`} - בעלות של כ-${(ph.length * 0.1).toFixed(1)} יחידות`;
                }
            } else {
                const ph = phonesList();
                if (!ph.length) return toast('יש להזין מספרי טלפון', 'error');
                const bad = ph.filter(x => x.replace(/\D/g, '').length < 9);
                if (bad.length) return toast(`מספר לא תקין (חסרות ספרות): ${bad.slice(0, 5).join(', ')}. מספר טלפון צריך להכיל לפחות 9 ספרות`, 'error');
                if (isRand && ph.length > 1) return toast('זיהוי אקראי אפשרי רק בשליחה למספר אחד', 'error');
                params.phones = ph.join(':');
                sentTo = ph;
                desc = (ph.length === 1 ? `למספר ${ph[0]}` : `ל-${ph.length} מספרים`) + ` (כ-${(ph.length * 0.1).toFixed(1)} יחידות)`;
            }
            if (isRand) desc += ' מזיהוי אקראי';
            else if (caller && caller !== '__main') desc += ' מהזיהוי ' + caller;
            else desc += ' מהמספר הראשי';
            if (!(await confirmDlg(`לשלוח צינתוק ${desc}?`, 'שלח', false, 'אישור שליחה'))) return;
            const btn = $('[data-go]');
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> שולח...';
            const res = $('.tz-result');
            try {
                const r = await call('RunTzintuk', params, asJson);
                const errs = r.errors && typeof r.errors === 'object' ? (Array.isArray(r.errors) ? r.errors : Object.entries(r.errors).map(([phone, reason]) => ({ phone, reason }))) : [];
                const REASON = { blocked: 'חסום', double: 'כפול', notValid: 'לא תקין' };
                const usedCaller = r.callerId && r.callerId !== 'RAND' ? localNum(r.callerId) : '';
                res.hidden = false;
                res.className = 'tz-result ok';
                res.innerHTML = `<div class="tz-result-head"><i class="fas fa-circle-check"></i> הצינתוק נשלח!</div>
                    ${r.verifyCode ? `<div class="tz-rand"><i class="fas fa-shuffle"></i><div>
                        <span>נשלח ${sentTo && sentTo.length === 1 ? `למספר <b dir="ltr">${esc(sentTo[0])}</b> ` : ''}מזיהוי אקראי שמסתיים ב-</span>
                        <b class="tz-rand-code" dir="ltr">${esc(r.verifyCode)}</b>
                        <small>זה המספר שיופיע על הצג אצל המקבל (4 הספרות האחרונות)</small></div></div>` : ''}
                    <div class="tz-result-grid">
                        <div><b>${(+r.callsCount || 0).toLocaleString('he-IL')}</b><span>שיחות</span></div>
                        <div><b>${r.biling != null ? esc(r.biling) : 0}</b><span>יחידות</span></div>
                        ${usedCaller ? `<div><b dir="ltr">${esc(usedCaller)}</b><span>זיהוי יוצא</span></div>` : ''}
                    </div>
                    ${errs.length ? `<details><summary>${errs.length} מספרים לא נשלחו</summary><div class="tz-errs">${errs.map(e => {
                        const phone = e.phone || e.number || (typeof e === 'string' ? e : JSON.stringify(e));
                        const reason = e.reason || e.error || e.status || '';
                        return `<span dir="ltr">${esc(phone)}</span><span>${esc(REASON[reason] || reason)}</span>`;
                    }).join('')}</div></details>` : ''}`;
                btn.innerHTML = '<i class="fas fa-paper-plane"></i> שלח שוב';
            } catch (e) {
                res.hidden = false;
                res.className = 'tz-result error';
                res.innerHTML = `<i class="fas fa-triangle-exclamation"></i> השליחה נכשלה: ${esc(e.message)}`;
                btn.innerHTML = '<i class="fas fa-paper-plane"></i> שלח צינתוק';
            } finally { btn.disabled = false; }
        };
    }

    // ---------- הקמת שלוחה ----------
    const ADMIN_KEYS = [['noop', 'ריק'], ['run_tzintuk', 'הפעלת צינתוק'], ['removing_phone', 'מחיקת מספר'], ['reset_list', 'איפוס הרשימה'],
        ['say_amount_members', 'השמעת כמות הנרשמים'], ['invitation_join', 'הזמנת מספר להצטרף'], ['blocking_phone', 'חסימת מספר']];
    const ADMIN_DEFAULT = ['noop', 'run_tzintuk', 'removing_phone', 'reset_list', 'say_amount_members', 'invitation_join', 'blocking_phone', 'noop', 'noop', 'noop'];

    async function setupDialog() {
        const lists = (state.lists || []).map(l => [l.name, l.name]);
        const base = { id: 'list', label: 'שם הרשימה (אותיות או ספרות; לא ניתן לשנות אחרי שנרשמו אליה):', ltr: true, value: lists.length ? lists[0][0] : '1', hint: lists.length ? 'רשימות קיימות: ' + lists.map(l => l[0]).join(', ') : '' };
        const r = await dialog({
            title: 'הקמת שלוחת צינתוקים', icon: 'fa-wand-magic-sparkles', okText: 'צור שלוחה', wide: true,
            fields: [
                { id: 'kind', label: 'סוג השלוחה:', type: 'select', value: 'join', options: [
                    ['join', 'שלוחת הרשמה - מאזינים מצטרפים / מוסרים / משתיקים'],
                    ['remove', 'שלוחת הסרה בלבד (ללא תפריט)'],
                    ['run', 'שלוחת מנהל - הפעלת צינתוק מיד בכניסה'],
                    ['admin', 'שלוחת מנהל - תפריט ניהול מלא'],
                    ['count', 'שלוחה שמשמיעה רק את כמות הרשומים'],
                ] },
                { id: 'path', label: 'נתיב השלוחה (תיווצר אם אינה קיימת):', ltr: true, value: '/' },
                { id: 'title', label: 'כותרת לשלוחה (title):', value: 'צינתוקים' },
                base,
                { id: 'block', label: 'במקום הסרה - חסימה (המספר נשאר ברשימה אבל לא מקבל צינתוקים)', type: 'checkbox', showIf: { field: 'kind', in: ['join', 'remove'] } },
                { id: 'limited', label: 'הגבלת זמן מקסימלית להצטרפות זמנית (לא חובה):', ltr: true, hint: 'מספר ויחידה: m דקות, h שעות, d ימים, M חודשים. לדוגמה 1-M', showIf: { field: 'kind', eq: 'join' } },
                { id: 'yourId', label: 'מספר זיהוי לצינתוק (לא חובה):', ltr: true, hint: 'מספר משני של המערכת או מספר מאושר. ברירת מחדל: המספר הראשי', showIf: { field: 'kind', in: ['run', 'admin'] } },
                { id: 'noAnswer', label: 'לא לאפשר למקבלי הצינתוק לענות ולהקיש 1 למעבר למערכת', type: 'checkbox', showIf: { field: 'kind', in: ['run', 'admin'] } },
                { id: 'gotoOnAnswer', label: 'שלוחה למעבר כשמקבל הצינתוק עונה ומקיש 1 (לא חובה):', ltr: true, hint: 'השלוחה חייבת להתקיים ולהיות מוגדרת, אחרת הצינתוק לא יישלח', showIf: { field: 'kind', in: ['run', 'admin'] } },
                ...Array.from({ length: 10 }, (_, i) => ({ id: 'k' + i, label: `מקש ${i}:`, type: 'select', value: ADMIN_DEFAULT[i], options: ADMIN_KEYS, showIf: { field: 'kind', eq: 'admin' } })),
                { id: 'invCaller', label: 'זיהוי בשיחת הזמנה למוזמן:', type: 'select', value: '', options: [['', 'הטלפון של המזמין (ברירת מחדל)'], ['customer_did', 'המספר הראשי של המערכת'], ['real_did', 'המספר שאליו חייג המזמין']], showIf: { field: 'kind', eq: 'admin' } },
                { id: 'invDid', label: 'מספר שהמוזמן ישמע ממנו את הצינתוק אחרי האישור (לא חובה):', ltr: true, showIf: { field: 'kind', eq: 'admin' } },
                { id: 'end', label: 'בסיום השלוחה (לא חובה):', ltr: true, hint: 'שלוחה למעבר, לדוגמה /2/8. ברירת מחדל: חזרה שלב אחורה' },
                { id: 'extra', label: 'הגדרות נוספות ל-ext.ini (לא חובה, שורה לכל הגדרה):', type: 'textarea', ltr: true },
            ],
        });
        if (!r) return;
        const list = r.list.trim();
        if (!list) return toast('יש להזין שם רשימה', 'error');
        let path = r.path.trim().replace(/^ivr2:/, '');
        if (!path.startsWith('/')) path = '/' + path;
        path = path.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
        if (path === '/') return toast('יש לבחור שלוחה ולא את השלוחה הראשית', 'error');
        if (!/^\/[\d/]+$/.test(path)) return toast('נתיב שלוחה יכול להכיל ספרות ולוכסנים בלבד', 'error');

        const ini = ['type=tzintuk'];
        if (r.title.trim()) ini.push('title=' + r.title.trim());
        ini.push('list_tzintuk=' + list);
        if (r.kind === 'remove') ini.push('tzintuk_type=removing_to_list');
        if ((r.kind === 'join' || r.kind === 'remove') && r.block) ini.push('tzintuk_block_instead_of_remove=yes');
        if (r.kind === 'join' && r.limited.trim()) {
            if (!/^\d+-[mhdM]$/.test(r.limited.trim())) return toast('הגבלת הזמן צריכה להיות בצורה 1-M (m/h/d/M)', 'error');
            ini.push('accumulation_to_tzintuk_limited_time=' + r.limited.trim());
        }
        if (r.kind === 'run' || r.kind === 'admin' || r.kind === 'count') ini.push('tzintuk_admin=yes');
        if (r.kind === 'run') ini.push('run_tzintuk_automat=yes');
        if (r.kind === 'count') ini.push('say_members_only=yes');
        if (r.kind === 'run' || r.kind === 'admin') {
            if (r.yourId.trim()) ini.push('tzintuk_your_id=' + r.yourId.trim());
            if (r.noAnswer) ini.push('tzintuk_say_system_info_on_answer=no');
            if (r.gotoOnAnswer.trim()) ini.push('tzintuk_on_answer_goto=' + r.gotoOnAnswer.trim());
        }
        if (r.kind === 'admin') {
            for (let i = 0; i < 10; i++) if (r['k' + i] !== ADMIN_DEFAULT[i]) ini.push(`tzintuk_admin_menu_options_${i}=${r['k' + i]}`);
            if (r.invCaller) ini.push('tzintuk_invitation_join_to_list_caller_id=' + r.invCaller);
            if (r.invDid.trim()) ini.push('tzintuk_invitation_join_to_list_say_did_number=' + r.invDid.trim());
        }
        if (r.end.trim()) ini.push('tzintuk_end=' + r.end.trim());
        const extra = (r.extra || '').trim();
        if (extra) ini.push(extra);

        const what = 'ivr2:' + path + '/ext.ini';
        try {
            const ex = await fetch(`${API()}GetTextFile?token=${encodeURIComponent(TOKEN())}&what=${encodeURIComponent(what)}`).then(x => x.json()).catch(() => ({}));
            if (ex.responseStatus === 'OK' && String(ex.contents || '').trim()) {
                if (!(await confirmDlg(`בשלוחה ${path} כבר יש הגדרות:\n\n${String(ex.contents).slice(0, 300)}\n\nלהחליף אותן?`, 'החלף', true))) return;
            }
            await call('UpdateExtension', { path: 'ivr2:' + path });
            await call('UploadTextFile', { what, contents: ini.join('\n') });
        } catch (e) { return toast('יצירת השלוחה נכשלה: ' + e.message, 'error'); }

        const done = document.createElement('div');
        done.className = 'fm-modal fm-dialog';
        done.innerHTML = `<div class="fm-modal-content fm-dialog-box wide">
            <div class="fm-modal-header"><h3><i class="fas fa-circle-check"></i> השלוחה ${esc(path)} מוכנה</h3><button class="close-modal-btn" data-x><i class="fas fa-times"></i></button></div>
            <div class="fm-modal-body"><p class="tz-done-p">נשמרו ההגדרות הבאות:</p><pre class="tz-ini" dir="ltr">${esc(ini.join('\n'))}</pre>
            ${r.kind === 'admin' || r.kind === 'run' || r.kind === 'count' ? '<p class="tz-done-p"><i class="fas fa-lock"></i> מומלץ להגביל את הכניסה לשלוחת המנהל בסיסמה או לפי מספר מזוהה (הגדרות הרשאות כניסה).</p>' : ''}</div>
            <div class="fm-modal-footer"><button class="fm-btn-secondary" data-open>פתח בסייר הקבצים</button><button class="fm-btn-primary" data-x>סגירה</button></div></div>`;
        document.body.appendChild(done);
        done.querySelectorAll('[data-x]').forEach(b => b.onclick = () => done.remove());
        done.querySelector('[data-open]').onclick = () => { done.remove(); if (window.switchDashboardTab) window.switchDashboardTab('fm'); if (window.loadDirectory) window.loadDirectory(path); };
        toast('השלוחה ' + path + ' נוצרה');
    }

    // נקרא כשנכנסים ללשונית
    let lastToken = null;
    window.ytmTzintukShow = function () {
        const tok = TOKEN();
        if (!tok) { view().innerHTML = loader('ממתין לחיבור למערכת...'); setTimeout(() => { if (TOKEN()) window.ytmTzintukShow(); }, 800); return; }
        if (state.loaded && lastToken === tok && state.view === 'lists') return renderLists();
        if (state.loaded && lastToken === tok) return;
        lastToken = tok;
        state = { lists: null, view: 'lists', list: null, loaded: false, names: null };
        loadLists();
    };
})();
