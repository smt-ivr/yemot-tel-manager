// =====================================================================
//  כלים משותפים ללשוניות הניהול (מספרי גישה, קמפיינים)
// =====================================================================
(function () {
    'use strict';

    const API = () => (typeof FM_CONFIG !== 'undefined' && FM_CONFIG.apiBase) || 'https://www.call2all.co.il/ym/api/';
    const TOKEN = () => (typeof FM_CONFIG !== 'undefined' && FM_CONFIG.token) || (typeof currentUserToken !== 'undefined' ? currentUserToken : '');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // קריאה ל-API של ימות. opts.json - גוף JSON; opts.file - {name, file}; opts.raw - מחזיר גם תשובה לא OK
    async function call(method, params, opts) {
        opts = opts || {};
        let res;
        if (opts.json) {
            res = await fetch(API() + method, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN(), ...params }) });
        } else {
            const body = opts.file ? new FormData() : new URLSearchParams();
            body.append('token', TOKEN());
            Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') body.append(k, typeof v === 'boolean' ? (v ? 1 : 0) : v); });
            if (opts.file) body.append(opts.file.name, opts.file.file, opts.file.file.name);
            res = await fetch(API() + method, { method: 'POST', body });
        }
        const data = await res.json().catch(() => ({ responseStatus: 'ERROR', message: 'תשובה לא תקינה מהשרת' }));
        if (window.checkSessionError && window.checkSessionError(data)) throw new Error('החיבור למערכת פג');
        if (opts.raw) return data;
        if (data.responseStatus !== 'OK') {
            const e = new Error(errorText(data));
            e.data = data;
            throw e;
        }
        return data;
    }

    // הודעות שגיאה מוכרות בעברית
    const CODES = {
        100: 'התבנית לא קיימת', 101: 'הקמפיין לא מוגדר כראוי (רשימה ריקה או חסרה הודעה)', 102: 'אין מספרי טלפון תקינים',
        103: 'אין מספיק יחידות במערכת', 104: 'לא ניתן להפעיל קמפיין בשבת או ביום טוב', 105: 'שגיאה כללית בהפעלת הקמפיין',
        106: 'הקמפיין לא נמצא', 120: 'הזיהוי היוצא אינו מורשה למערכת',
    };
    function errorText(d) {
        if (d.messageCode && CODES[d.messageCode]) return CODES[d.messageCode];
        return d.message || d.exceptionMessage || 'שגיאה לא ידועה';
    }

    const localNum = n => { n = String(n || '').trim(); return n.startsWith('+972') ? '0' + n.slice(4) : n; };

    // זיהויים מאושרים, עם מטמון לטוקן
    let cidCache = null;
    async function callerIds() {
        if (cidCache && cidCache.token === TOKEN()) return cidCache.v;
        const v = { main: '', list: [], sms: null };
        try {
            const r = await call('GetApprovedCallerIDs', {});
            const c = r.call || {};
            v.main = localNum(c.mainDid);
            const seen = new Set([v.main]);
            const add = (n, label) => { n = localNum(n); if (n && !seen.has(n)) { seen.add(n); v.list.push({ n, label }); } };
            (c.secondaryDids || []).forEach(n => add(n, 'מספר משני'));
            (c.callerIds || []).forEach(n => add(n, 'זיהוי מאושר'));
            v.sms = r.sms || null;
        } catch (e) { /* אין הרשאה - יישאר שדה חופשי */ }
        cidCache = { token: TOKEN(), v };
        return v;
    }

    // אפשרויות לתיבת בחירה של זיהוי יוצא
    async function callerOptions(defaultLabel) {
        const c = await callerIds();
        return [['', defaultLabel || ('ברירת מחדל' + (c.main ? ' (' + c.main + ')' : ''))], ...(c.main ? [[c.main, c.main + ' - המספר הראשי']] : []), ...c.list.map(x => [x.n, x.n + ' - ' + x.label])];
    }

    function download(file, rows) {
        const csv = '\ufeff' + rows.map(r => r.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        a.download = file;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    // חלון כללי עם תוכן חופשי. מחזיר {el, close}
    function modal({ title, icon = 'fa-pen', body = '', footer = '', wide = true, cls = '' }) {
        const ov = document.createElement('div');
        ov.className = 'fm-modal fm-dialog ' + cls;
        ov.innerHTML = `<div class="fm-modal-content fm-dialog-box ${wide ? 'wide' : ''}">
            <div class="fm-modal-header"><h3><i class="fas ${icon}"></i> <span></span></h3><button class="close-modal-btn" data-x><i class="fas fa-times"></i></button></div>
            <div class="fm-modal-body ym-mbody">${body}</div>
            ${footer ? `<div class="fm-modal-footer">${footer}</div>` : ''}</div>`;
        ov.querySelector('h3 span').textContent = title;
        document.body.appendChild(ov);
        const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
        function onKey(e) { if (e.key === 'Escape' && document.body.lastElementChild === ov) { e.stopPropagation(); close(); } }
        document.addEventListener('keydown', onKey, true);
        ov.querySelectorAll('[data-x]').forEach(b => b.onclick = close);
        return { el: ov, close, $: s => ov.querySelector(s), $$: s => ov.querySelectorAll(s) };
    }

    const loader = t => `<div class="tz-loading"><i class="fas fa-circle-notch fa-spin"></i> ${esc(t)}</div>`;
    const fmtNum = n => (+n || 0).toLocaleString('he-IL');
    const toast = (m, t) => window.fmToast ? window.fmToast(m, t) : alert(m);

    // כפתור במצב טעינה
    async function busy(btn, fn) {
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i>' + (btn.textContent.trim() ? ' ' + esc(btn.textContent.trim()) : '');
        try { return await fn(); }
        catch (e) { toast(e.message, 'error'); return undefined; }
        finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
    }

    // טבלאות במובייל: כל תא מקבל את שם העמודה (data-l) כדי להציג את השורה ככרטיס
    function labelTables(root) {
        (root || document).querySelectorAll('table.tz-table, table.ymgr-table').forEach(t => {
            const heads = Array.from(t.querySelectorAll('thead th')).map(th => th.textContent.trim());
            t.classList.toggle('rt-cards', heads.length >= 4);
            if (heads.length < 4) return;
            t.querySelectorAll('tbody tr').forEach(tr => {
                if (tr.dataset.rtl === '1') return;
                const cells = tr.children;
                if (cells.length === 1 && cells[0].colSpan > 1) { tr.classList.add('rt-msg'); return; }
                Array.from(cells).forEach((td, i) => { if (!td.hasAttribute('data-l')) td.setAttribute('data-l', heads[i] || ''); });
                tr.dataset.rtl = '1';
            });
        });
    }
    let rtPending = false;
    new MutationObserver(() => {
        if (rtPending) return;
        rtPending = true;
        requestAnimationFrame(() => {
            rtPending = false;
            labelTables();
            const d = document.getElementById('dashboard-screen');
            if (document.body) document.body.classList.toggle('in-dash', !!d && d.style.display !== 'none' && d.offsetParent !== null);
            hdrClip();
        });
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });

    // פס פרטי המערכת בכותרת: החץ "הצג הכל" מופיע רק כשהפרטים לא נכנסים בשורה
    function hdrClip() {
        const w = document.querySelector('.header-rows-wrapper');
        if (!w || !document.body || document.body.classList.contains('hdr-open')) return;
        document.body.classList.toggle('hdr-clip', w.scrollWidth > w.clientWidth + 2);
    }
    window.addEventListener('resize', () => requestAnimationFrame(hdrClip));

    window.ytm = {
        API, TOKEN, esc, call, localNum, callerIds, callerOptions, download, modal, loader, fmtNum, toast, busy,
        dialog: o => window.fmDialog(o),
        confirm: (m, ok, danger, title) => window.fmConfirm(m, ok, danger, title),
        resetCache() { cidCache = null; },
    };
})();
