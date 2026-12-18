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
            state.lists = (r.lists || []).map(l => ({ name: String(l.listName), subscribers: +l.subscribers || 0 }));
            state.loaded = true;
            renderLists();
        } catch (e) {
            v.innerHTML = `<div class="tz-wrap">${header()}<div class="tz-empty error"><i class="fas fa-triangle-exclamation"></i><b>לא ניתן לטעון את הרשימות</b><span>${esc(e.message)}</span><button class="am-btn" data-tz="reload"><i class="fas fa-rotate"></i><span>נסה שוב</span></button></div></div>`;
            bindCommon();
        }
    }

    function loader(t) { return `<div class="tz-loading"><i class="fas fa-circle-notch fa-spin"></i> ${esc(t)}</div>`; }

    function header(extra) {
        return `<div class="tz-head">
            <div class="tz-title"><i class="fas fa-bell"></i><div><h3>צינתוקים חינמיים</h3><small>שליחת צינתוק לרשימה שהמאזינים נרשמו אליה - ללא עלות יחידות</small></div></div>
            <div class="tz-head-actions">${extra || ''}
                <button class="am-btn primary" data-tz="send"><i class="fas fa-paper-plane"></i><span>שליחת צינתוק</span></button>
                <button class="am-btn" data-tz="setup"><i class="fas fa-wand-magic-sparkles"></i><span>הקמת שלוחה</span></button>
                <button class="am-btn" data-tz="reload" title="רענון"><i class="fas fa-rotate"></i></button>
            </div>
        </div>`;
    }

    function renderLists() {
        const v = view();
        const lists = state.lists || [];
        const total = lists.reduce((a, l) => a + l.subscribers, 0);
        v.innerHTML = `<div class="tz-wrap">
            ${header()}
            ${lists.length ? `
            <div class="tz-stats">
                <div><b>${lists.length}</b><span>רשימות</span></div>
                <div><b>${total.toLocaleString('he-IL')}</b><span>רשומים בסך הכל</span></div>
            </div>
            <div class="tz-lists">
                ${lists.map(l => `
                <div class="tz-card" data-list="${esc(l.name)}">
                    <div class="tz-card-top">
                        <div class="tz-card-name"><i class="fas fa-list-ul"></i><b>${esc(l.name)}</b></div>
                        <div class="tz-count"><b>${l.subscribers.toLocaleString('he-IL')}</b><span>רשומים</span></div>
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
        const rows = (r.enteres || []).map(e => ({ phone: String(e.phone || ''), name: e.name || state.names.map[String(e.phone)] || '' }));
        v.innerHTML = `<div class="tz-wrap">
            ${subHeader('רשומים לרשימה', 'fa-users', `
                <button class="am-btn" data-m="copy" title="העתקת המספרים"><i class="fas fa-copy"></i><span>העתק</span></button>
                <button class="am-btn" data-m="csv" title="ייצוא לאקסל"><i class="fas fa-file-csv"></i><span>ייצוא</span></button>`)}
            <div class="tz-toolbar">
                <div class="tz-search"><i class="fas fa-magnifying-glass"></i><input class="simple-input" placeholder="חיפוש לפי מספר או שם" data-m="q"></div>
                <span class="tz-total">${(+r.countSubscribers || rows.length).toLocaleString('he-IL')} רשומים</span>
            </div>
            ${rows.length ? `<div class="tz-table-wrap"><table class="tz-table">
                <thead><tr><th>#</th><th>טלפון</th><th>שם</th><th></th></tr></thead>
                <tbody>${rows.map((x, i) => `<tr data-p="${esc(x.phone)}" data-s="${esc((x.phone + ' ' + x.name).toLowerCase())}">
                    <td class="tz-num">${i + 1}</td><td dir="ltr" class="tz-phone">${esc(fmtPhone(x.phone))}</td>
                    <td class="tz-name">${x.name ? esc(x.name) : '<span class="muted">—</span>'}</td>
                    <td class="tz-row-act"><button class="tz-icon" data-m="name" title="עריכת שם"><i class="fas fa-pen"></i></button></td></tr>`).join('')}
                </tbody></table></div>` : '<div class="tz-empty"><i class="fas fa-user-slash"></i><b>הרשימה ריקה</b></div>'}
            <div class="tz-note"><i class="fas fa-circle-info"></i> השמות נשמרים בקובץ PhonesName.ini בשלוחה הראשית ומוצגים גם באתר של ימות.</div>
        </div>`;
        bindCommon();
        const q = v.querySelector('[data-m=q]');
        if (q) q.oninput = () => {
            const t = q.value.trim().toLowerCase().replace(/-/g, '');
            v.querySelectorAll('.tz-table tbody tr').forEach(tr => { tr.style.display = !t || tr.dataset.s.replace(/-/g, '').includes(t) ? '' : 'none'; });
        };
        const copy = v.querySelector('[data-m=copy]');
        if (copy) copy.onclick = () => navigator.clipboard.writeText(rows.map(x => x.phone).join('\n')).then(() => toast('הועתקו ' + rows.length + ' מספרים'), () => toast('ההעתקה נכשלה', 'error'));
        const csv = v.querySelector('[data-m=csv]');
        if (csv) csv.onclick = () => download(`tzintuk-${list}.csv`, [['טלפון', 'שם'], ...rows.map(x => [x.phone, x.name])]);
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

    // ---------- שליחת צינתוק ----------
    async function sendDialog(preselected) {
        if (!state.lists) { try { const r = await tzm('getlists'); state.lists = (r.lists || []).map(l => ({ name: String(l.listName), subscribers: +l.subscribers || 0 })); } catch (e) { state.lists = []; } }
        const lists = state.lists;
        const ov = document.createElement('div');
        ov.className = 'fm-modal fm-dialog tz-send';
        ov.innerHTML = `
            <div class="fm-modal-content fm-dialog-box wide">
                <div class="fm-modal-header"><h3><i class="fas fa-paper-plane"></i> שליחת צינתוק</h3><button class="close-modal-btn" data-x><i class="fas fa-times"></i></button></div>
                <div class="fm-modal-body">
                    <div class="am-seg tz-seg">
                        <button type="button" class="active" data-mode="lists"><i class="fas fa-list-ul"></i> לרשימות (חינם)</button>
                        <button type="button" data-mode="phones"><i class="fas fa-keyboard"></i> למספרים (0.1 יחידה למספר)</button>
                    </div>
                    <div class="tz-pane" data-pane="lists">
                        ${lists.length ? `
                        <div class="tz-pick-head"><span>בחרו רשימות (עד 50). מספר שרשום בכמה רשימות יקבל צינתוק אחד.</span><button type="button" class="gate-link" data-all>בחר הכל</button></div>
                        <div class="tz-pick">${lists.map(l => `<label class="tz-pick-item"><input type="checkbox" value="${esc(l.name)}" ${preselected.includes(l.name) ? 'checked' : ''}><span>${esc(l.name)}</span><small>${l.subscribers.toLocaleString('he-IL')}</small></label>`).join('')}</div>
                        <div class="tz-sum" data-sum></div>` : '<div class="tz-empty small"><span>אין רשימות צינתוקים במערכת. אפשר לשלוח למספרים, או להקים שלוחת הרשמה.</span></div>'}
                    </div>
                    <div class="tz-pane" data-pane="phones" hidden>
                        <label class="tz-lbl">מספרי טלפון (מופרדים בשורה, פסיק או רווח):</label>
                        <textarea class="fm-textarea" dir="ltr" data-phones rows="4" placeholder="0501234567&#10;0527654321"></textarea>
                        <div class="tz-sum warn" data-psum></div>
                    </div>
                    <details class="tz-adv">
                        <summary><i class="fas fa-sliders"></i> אפשרויות</summary>
                        <div class="tz-grid">
                            <label class="tz-lbl">זיהוי יוצא<input class="fm-input" dir="auto" data-caller placeholder="ברירת מחדל: המספר הראשי"><small>מספר משנה של המערכת או זיהוי מאושר. RAND - זיהוי אקראי (למספר אחד בלבד)</small></label>
                            <label class="tz-lbl">משך הצינתוק בשניות<input class="fm-input" type="number" min="1" max="16" step="0.5" data-timeout placeholder="9"><small>ברירת מחדל 9, מקסימום 16</small></label>
                        </div>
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
        const phonesList = () => Array.from(new Set(($('[data-phones]').value || '').split(/[\s,;:]+/).map(p => p.replace(/[^\d+*]/g, '')).filter(Boolean)));
        function summary() {
            const sum = $('[data-sum]');
            if (sum) {
                const sel = checked();
                const n = lists.filter(l => sel.includes(l.name)).reduce((a, l) => a + l.subscribers, 0);
                sum.innerHTML = sel.length ? `<i class="fas fa-circle-check"></i> ${sel.length} רשימות · עד ${n.toLocaleString('he-IL')} מספרים · <b>ללא עלות</b>` : 'לא נבחרו רשימות';
            }
            const ps = $('[data-psum]');
            const n = phonesList().length;
            ps.innerHTML = n ? `<i class="fas fa-coins"></i> ${n} מספרים · עלות משוערת ${(n * 0.1).toFixed(1)} יחידות` : '';
        }
        ov.querySelectorAll('.tz-pick input').forEach(i => i.onchange = summary);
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

        $('[data-go]').onclick = async () => {
            const params = {};
            const caller = $('[data-caller]').value.trim();
            const to = $('[data-timeout]').value.trim();
            if (caller) params.callerId = caller;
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
            let asJson = false, desc;
            if (mode === 'lists') {
                const sel = checked();
                if (!sel.length) return toast('יש לבחור לפחות רשימה אחת', 'error');
                if (sel.length > 50) return toast('אפשר לשלוח לעד 50 רשימות בבת אחת', 'error');
                if (caller.toUpperCase() === 'RAND') return toast('זיהוי אקראי אפשרי רק בשליחה למספר אחד', 'error');
                if (sel.some(n => n.includes(','))) { asJson = true; params.phones = 'tzl:'; params.tzintukLists = sel; }
                else params.phones = 'tzl:' + sel.join(',');
                desc = sel.length === 1 ? `לרשימה "${sel[0]}"` : `ל-${sel.length} רשימות`;
            } else {
                const ph = phonesList();
                if (!ph.length) return toast('יש להזין מספרי טלפון', 'error');
                if (caller.toUpperCase() === 'RAND' && ph.length > 1) return toast('זיהוי אקראי אפשרי רק בשליחה למספר אחד', 'error');
                params.phones = ph.join(':');
                desc = `ל-${ph.length} מספרים (כ-${(ph.length * 0.1).toFixed(1)} יחידות)`;
            }
            if (!(await confirmDlg(`לשלוח צינתוק ${desc}?`, 'שלח', false, 'אישור שליחה'))) return;
            const btn = $('[data-go]');
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> שולח...';
            const res = $('.tz-result');
            try {
                const r = await call('RunTzintuk', params, asJson);
                const errs = r.errors && typeof r.errors === 'object' ? (Array.isArray(r.errors) ? r.errors : Object.entries(r.errors).map(([phone, reason]) => ({ phone, reason }))) : [];
                const REASON = { blocked: 'חסום', double: 'כפול', notValid: 'לא תקין' };
                res.hidden = false;
                res.className = 'tz-result ok';
                res.innerHTML = `<div class="tz-result-head"><i class="fas fa-circle-check"></i> הצינתוק נשלח!</div>
                    <div class="tz-result-grid">
                        <div><b>${(+r.callsCount || 0).toLocaleString('he-IL')}</b><span>שיחות</span></div>
                        <div><b>${r.biling != null ? esc(r.biling) : 0}</b><span>יחידות</span></div>
                        ${r.verifyCode ? `<div><b dir="ltr">${esc(r.verifyCode)}</b><span>4 ספרות אחרונות של הזיהוי</span></div>` : ''}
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
