// =====================================================================
//  ניהול מספרי גישה: המספר הראשי, מספרים משניים וניתוב שלהם,
//  זיהויים יוצאים מאושרים ותוקפם, ובדיקת זיהוי לשיחות ולסמס
// =====================================================================
(function () {
    'use strict';
    const Y = () => window.ytm;
    let st = { data: null, token: null, titles: {}, sel: new Set(), q: '' };
    const view = () => document.getElementById('num-view');

    // ---------- ניתוב ----------
    function parseUsage(u) {
        u = String(u || '');
        if (!u || u === 'goto:/' || u === 'goto://') return { kind: 'goto', path: '/', editable: true };
        if (u.startsWith('goto:')) { let p = u.slice(5).replace(/\/+/g, '/'); if (!p.startsWith('/')) p = '/' + p; return { kind: 'goto', path: p.length > 1 ? p.replace(/\/$/, '') : '/', editable: true }; }
        if (u.startsWith('sip:')) return { kind: 'sip', account: u.slice(4), editable: true };
        return { kind: 'other', raw: u, editable: false };
    }
    function usageLabel(p) {
        if (p.kind === 'goto') return p.path === '/' ? '<i class="fas fa-house"></i> השלוחה הראשית' : `<i class="fas fa-folder-tree"></i> שלוחה <b dir="ltr">${Y().esc(p.path)}</b>`;
        if (p.kind === 'sip') return `<i class="fas fa-headset"></i> חשבון SIP <b dir="ltr">${Y().esc(p.account)}</b>`;
        return `<i class="fas fa-lock"></i> <span dir="ltr">${Y().esc(p.raw)}</span>`;
    }

    async function load() {
        const v = view();
        v.innerHTML = Y().loader('טוען את מספרי המערכת...');
        try {
            const [d, cids] = await Promise.all([Y().call('GetCustomerData', {}), Y().callerIds()]);
            st.data = d;
            st.cids = cids;
            st.token = Y().TOKEN();
            st.sel = new Set();
            render();
            resolveTitles();
        } catch (e) {
            v.innerHTML = `<div class="tz-wrap"><div class="tz-empty error"><i class="fas fa-triangle-exclamation"></i><b>לא ניתן לטעון את המספרים</b><span>${Y().esc(e.message)}</span><button class="am-btn" data-n="reload"><i class="fas fa-rotate"></i><span>נסה שוב</span></button></div></div>`;
            v.querySelector('[data-n=reload]').onclick = load;
        }
    }

    // שמות השלוחות שאליהן המספרים מנותבים
    async function resolveTitles() {
        const paths = Array.from(new Set((st.data.secondary_dids || []).map(d => parseUsage(d.usage)).filter(p => p.kind === 'goto' && p.path !== '/').map(p => p.path)));
        await Promise.all(paths.map(async p => {
            if (st.titles[p] !== undefined) return;
            try {
                const r = await Y().call('GetIVR2Dir', { path: 'ivr2:' + p, filesLimit: 0 }, { raw: true });
                const ini = r.extIni || {};
                st.titles[p] = r.responseStatus === 'OK' ? { title: ini.title || '', type: ini.type || '', exists: true } : { exists: false };
            } catch (e) { st.titles[p] = { exists: null }; }
        }));
        view().querySelectorAll('[data-title-for]').forEach(el => el.innerHTML = titleHtml(el.dataset.titleFor));
    }
    function titleHtml(p) {
        const t = st.titles[p];
        if (!t) return '<span class="tz-muted">...</span>';
        if (t.exists === false) return '<span class="nm-warn"><i class="fas fa-triangle-exclamation"></i> השלוחה לא קיימת</span>';
        if (!t.title && !t.type) return '';
        const types = window.EXT_TYPES ? Object.fromEntries(window.EXT_TYPES) : {};
        return `<span class="nm-ext">${Y().esc(t.title || '')}${t.type ? ` <small>${Y().esc(types[t.type] || t.type)}</small>` : ''}</span>`;
    }

    function daysLeft(exp) {
        if (!exp) return null;
        const d = new Date(String(exp).trim().replace(/[+ ](?=\d{2}:\d{2})/, 'T'));
        if (isNaN(d)) return null;
        return Math.ceil((d - Date.now()) / 86400000);
    }

    function render() {
        const { esc, fmtNum } = Y();
        const d = st.data;
        const dids = d.secondary_dids || [];
        const cids = d.callerIds || [];
        const main = d.mainDid || d.main_did || '';
        const sms = st.cids && st.cids.sms;
        const v = view();
        const q = st.q.replace(/-/g, '');
        v.innerHTML = `<div class="tz-wrap">
            <div class="tz-head">
                <div class="tz-title"><i class="fas fa-phone-volume nm-icon"></i><div><h3>מספרי גישה</h3><small>המספרים שמחייגים אליהם למערכת, הניתוב שלהם, והזיהויים היוצאים המאושרים</small></div></div>
                <div class="tz-head-actions">
                    <button class="am-btn" data-n="check"><i class="fas fa-user-check"></i><span>בדיקת זיהוי</span></button>
                    <button class="am-btn" data-n="csv"><i class="fas fa-file-csv"></i><span>ייצוא</span></button>
                    <button class="am-btn" data-n="reload" title="רענון"><i class="fas fa-rotate"></i></button>
                </div>
            </div>
            <div class="tz-stats">
                <div><b dir="ltr">${esc(main)}</b><span>המספר הראשי</span></div>
                <div><b>${fmtNum(dids.length)}</b><span>מספרים משניים</span></div>
                <div><b>${fmtNum(cids.length)}</b><span>זיהויים מיוחדים מאושרים</span></div>
                <div><b>${sms && sms.smsId ? esc(sms.smsId) : '—'}</b><span>זיהוי לסמס${sms && sms.smsId ? ' (נעול)' : ''}</span></div>
            </div>

            <section class="nm-sec">
                <div class="nm-sec-head"><h4><i class="fas fa-star"></i> המספר הראשי</h4></div>
                <div class="nm-main">
                    <div><b dir="ltr" class="nm-big">${esc(main)}</b><span>שיחה למספר הזה נכנסת לשלוחה הראשית של המערכת</span></div>
                    <div class="nm-row-act">
                        <button class="am-btn" data-copy="${esc(main)}"><i class="fas fa-copy"></i><span>העתק</span></button>
                        <button class="am-btn" data-open="/"><i class="fas fa-folder-open"></i><span>לשלוחה הראשית</span></button>
                    </div>
                </div>
            </section>

            <section class="nm-sec">
                <div class="nm-sec-head">
                    <h4><i class="fas fa-list-ol"></i> מספרים משניים <span class="am-count">${dids.length}</span></h4>
                    ${dids.length ? `<div class="nm-tools">
                        <div class="tz-search"><i class="fas fa-magnifying-glass"></i><input class="simple-input" data-n="q" placeholder="חיפוש מספר או שלוחה" value="${esc(st.q)}"></div>
                        <button class="am-btn primary" data-n="bulk" ${st.sel.size ? '' : 'disabled'}><i class="fas fa-route"></i><span>ניתוב המסומנים${st.sel.size ? ' (' + st.sel.size + ')' : ''}</span></button>
                    </div>` : ''}
                </div>
                ${dids.length ? `<div class="tz-table-wrap"><table class="tz-table nm-table">
                    <thead><tr><th class="nm-cb"><input type="checkbox" data-n="all"></th><th>מספר</th><th>ניתוב</th><th>שלוחת היעד</th><th></th></tr></thead>
                    <tbody>${dids.map(x => {
                        const p = parseUsage(x.usage);
                        const hay = (x.did + ' ' + (p.path || p.account || p.raw || '') + ' ' + ((st.titles[p.path] || {}).title || '')).replace(/-/g, '');
                        return `<tr data-id="${esc(x.id)}" style="${q && !hay.includes(q) ? 'display:none' : ''}">
                        <td class="nm-cb">${p.editable ? `<input type="checkbox" data-sel="${esc(x.id)}" ${st.sel.has(String(x.id)) ? 'checked' : ''}>` : ''}</td>
                        <td dir="ltr" class="tz-phone nm-did">${esc(x.did)}</td>
                        <td><span class="nm-usage ${p.kind}">${usageLabel(p)}</span></td>
                        <td>${p.kind === 'goto' && p.path !== '/' ? `<span data-title-for="${esc(p.path)}">${titleHtml(p.path)}</span>` : (p.kind === 'other' ? '<span class="tz-muted">ניתוב מיוחד - לשינוי פנו לשירות הלקוחות</span>' : '')}</td>
                        <td class="nm-row-act">
                            ${p.editable ? `<button class="am-btn" data-edit="${esc(x.id)}"><i class="fas fa-route"></i><span>שינוי ניתוב</span></button>` : ''}
                            ${p.kind === 'goto' ? `<button class="tz-icon" data-open="${esc(p.path)}" title="פתח את השלוחה"><i class="fas fa-folder-open"></i></button>` : ''}
                            <button class="tz-icon" data-copy="${esc(x.did)}" title="העתק מספר"><i class="fas fa-copy"></i></button>
                        </td></tr>`; }).join('')}
                    </tbody></table></div>` : `<div class="tz-empty small"><i class="fas fa-phone-slash"></i><b>אין מספרים משניים במערכת</b><span>מספר משני הוא מספר נוסף שמחייגים אליו ונכנסים ישר לשלוחה מסוימת. להוספת מספרים פנו למי שממנו רכשתם את המערכת.</span></div>`}
            </section>

            <section class="nm-sec">
                <div class="nm-sec-head"><h4><i class="fas fa-id-card"></i> זיהויים יוצאים מאושרים</h4></div>
                <div class="nm-cids">
                    <div class="nm-cid main"><b dir="ltr">${esc(main)}</b><small>המספר הראשי · תמיד מאושר</small></div>
                    ${dids.map(x => `<div class="nm-cid"><b dir="ltr">${esc(x.did)}</b><small>מספר משני</small></div>`).join('')}
                    ${cids.map(c => {
                        const n = c.callerId || c.callerid || c;
                        const dl = daysLeft(c.expiryDate);
                        const cls = dl == null ? '' : (dl < 0 ? 'bad' : (dl <= 30 ? 'warn' : 'ok'));
                        const txt = dl == null ? 'זיהוי מיוחד' : (dl < 0 ? 'פג תוקף' : (dl === 0 ? 'פג היום' : `בתוקף עוד ${dl} ימים`));
                        return `<div class="nm-cid ${cls}"><b dir="ltr">${esc(n)}</b><small>${txt}${c.expiryDate ? ' · ' + esc(String(c.expiryDate).slice(0, 10)) : ''}</small></div>`;
                    }).join('')}
                </div>
                <div class="tz-note"><i class="fas fa-circle-info"></i> אלה המספרים שאפשר להציג כזיהוי בשיחות יוצאות (קמפיינים, צינתוקים, העברות). ${sms && sms.smsId ? `סמסים יוצאים רק עם הזיהוי <b dir="ltr">${esc(sms.smsId)}</b>.` : (sms && sms.allowText ? 'מותר זיהוי טקסט בסמס.' : '')} לאישור זיהוי נוסף פנו לשירות הלקוחות.</div>
            </section>
        </div>`;
        bind();
    }

    function bind() {
        const v = view();
        const on = (s, fn) => v.querySelectorAll(s).forEach(fn);
        v.querySelector('[data-n=reload]').onclick = () => { Y().resetCache(); st.titles = {}; load(); };
        v.querySelector('[data-n=check]').onclick = checkDialog;
        v.querySelector('[data-n=csv]').onclick = () => Y().download('numbers.csv', [['מספר', 'סוג', 'ניתוב'],
            [st.data.mainDid || '', 'ראשי', 'השלוחה הראשית'],
            ...(st.data.secondary_dids || []).map(x => { const p = parseUsage(x.usage); return [x.did, 'משני', p.kind === 'goto' ? 'שלוחה ' + p.path : (p.kind === 'sip' ? 'SIP ' + p.account : p.raw)]; }),
            ...(st.data.callerIds || []).map(c => [c.callerId || c, 'זיהוי מאושר', c.expiryDate || ''])]);
        on('[data-copy]', b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy).then(() => Y().toast('הועתק'), () => {}));
        on('[data-open]', b => b.onclick = () => { if (window.switchDashboardTab) window.switchDashboardTab('fm'); if (window.loadDirectory) window.loadDirectory(b.dataset.open); });
        on('[data-edit]', b => b.onclick = () => routeDialog([b.dataset.edit]));
        on('[data-sel]', c => c.onchange = () => { c.checked ? st.sel.add(c.dataset.sel) : st.sel.delete(c.dataset.sel); updateBulk(); });
        const all = v.querySelector('[data-n=all]');
        if (all) all.onchange = () => { on('[data-sel]', c => { if (c.closest('tr').style.display !== 'none') { c.checked = all.checked; all.checked ? st.sel.add(c.dataset.sel) : st.sel.delete(c.dataset.sel); } }); updateBulk(); };
        const bulk = v.querySelector('[data-n=bulk]');
        if (bulk) bulk.onclick = () => routeDialog(Array.from(st.sel));
        const q = v.querySelector('[data-n=q]');
        if (q) q.oninput = () => {
            st.q = q.value.trim();
            const t = st.q.replace(/-/g, '');
            on('.nm-table tbody tr', tr => { tr.style.display = !t || tr.textContent.replace(/-/g, '').includes(t) ? '' : 'none'; });
        };
    }
    function updateBulk() {
        const b = view().querySelector('[data-n=bulk]');
        if (!b) return;
        b.disabled = !st.sel.size;
        b.querySelector('span').textContent = 'ניתוב המסומנים' + (st.sel.size ? ' (' + st.sel.size + ')' : '');
    }

    // ---------- חלון שינוי ניתוב ----------
    let extCache = null, sipCache = null;
    async function routeDialog(ids) {
        const { esc } = Y();
        const dids = (st.data.secondary_dids || []).filter(x => ids.includes(String(x.id)));
        if (!dids.length) return;
        const cur = parseUsage(dids[0].usage);
        const m = Y().modal({
            title: dids.length === 1 ? 'ניתוב המספר ' + dids[0].did : `ניתוב ${dids.length} מספרים`, icon: 'fa-route',
            body: `
                ${dids.length > 1 ? `<div class="nm-chips">${dids.map(x => `<span dir="ltr">${esc(x.did)}</span>`).join('')}</div>` : ''}
                <label class="tz-radio"><input type="radio" name="rk" value="main" ${cur.kind === 'goto' && cur.path === '/' ? 'checked' : ''}><span><b>השלוחה הראשית</b><small>כמו חיוג למספר הראשי</small></span></label>
                <label class="tz-radio"><input type="radio" name="rk" value="goto" ${cur.kind === 'goto' && cur.path !== '/' ? 'checked' : ''}><span><b>שלוחה מסוימת</b><small>המחייג נכנס ישר לשלוחה שתבחרו</small></span></label>
                <div class="nm-sub" data-p="goto">
                    <input class="fm-input" dir="ltr" data-rpath placeholder="/1/2" value="${cur.kind === 'goto' && cur.path !== '/' ? esc(cur.path) : ''}">
                    <div class="nm-exts" data-exts>${Y().loader('טוען שלוחות...')}</div>
                </div>
                <label class="tz-radio"><input type="radio" name="rk" value="sip" ${cur.kind === 'sip' ? 'checked' : ''}><span><b>חשבון SIP</b><small>השיחה מצלצלת בטלפון משרדי או באפליקציה</small></span></label>
                <div class="nm-sub" data-p="sip">
                    <select class="fm-input" data-sip><option value="">טוען חשבונות...</option></select>
                    <input class="fm-input" dir="ltr" data-sipn placeholder="או מספר חשבון" value="${cur.kind === 'sip' ? esc(cur.account) : ''}">
                </div>`,
            footer: `<button class="fm-btn-secondary" data-x>ביטול</button><button class="fm-btn-primary" data-save><i class="fas fa-check"></i> שמור ניתוב</button>`,
        });
        const kind = () => (m.el.querySelector('input[name=rk]:checked') || {}).value;
        const sync = () => m.$$('[data-p]').forEach(x => x.hidden = x.dataset.p !== kind());
        m.$$('input[name=rk]').forEach(r => r.onchange = sync);
        if (!kind()) m.el.querySelector('input[name=rk][value=main]').checked = true;
        sync();

        // רשימת שלוחות לבחירה מהירה (שתי רמות)
        (async () => {
            if (!extCache || extCache.token !== Y().TOKEN()) {
                const list = [];
                try {
                    const r = await Y().call('GetIVR2Dir', { path: 'ivr2:/', filesLimit: 0 });
                    const top = (r.dirs || []).filter(x => x.fileType === 'DIR' || x.extType !== undefined);
                    top.forEach(x => list.push({ path: '/' + x.name, title: x.extTitle || '', depth: 0 }));
                    await Promise.all(top.slice(0, 30).map(async x => {
                        try {
                            const s = await Y().call('GetIVR2Dir', { path: 'ivr2:/' + x.name, filesLimit: 0 });
                            (s.dirs || []).forEach(y => list.push({ path: '/' + x.name + '/' + y.name, title: y.extTitle || '', depth: 1 }));
                        } catch (e) { /* ignore */ }
                    }));
                } catch (e) { /* ignore */ }
                list.sort((a, b) => a.path.localeCompare(b.path, 'he', { numeric: true }));
                extCache = { token: Y().TOKEN(), list };
            }
            const box = m.$('[data-exts]');
            if (!box) return;
            box.innerHTML = extCache.list.length ? extCache.list.map(x => `<button type="button" class="nm-ext-pick d${x.depth}" data-pick="${esc(x.path)}"><b dir="ltr">${esc(x.path)}</b><span>${esc(x.title)}</span></button>`).join('') : '<span class="tz-muted">לא נמצאו שלוחות</span>';
            box.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { m.$('[data-rpath]').value = b.dataset.pick; box.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); });
        })();
        // חשבונות SIP
        (async () => {
            if (!sipCache || sipCache.token !== Y().TOKEN()) {
                let accounts = [];
                try { accounts = (await Y().call('GetSipAccountsInCustomer', {})).accounts || []; } catch (e) { /* ignore */ }
                sipCache = { token: Y().TOKEN(), accounts };
            }
            const sel = m.$('[data-sip]');
            if (!sel) return;
            sel.innerHTML = '<option value="">בחרו חשבון...</option>' + sipCache.accounts.map(a => `<option value="${esc(a.accountNumber)}">חשבון ${esc(a.accountNumber)}${a.customerExtension ? ' · שלוחה ' + esc(a.customerExtension) : ''}${a.extensionNote ? ' · ' + esc(a.extensionNote) : ''}</option>`).join('');
            if (cur.kind === 'sip') sel.value = cur.account;
            sel.onchange = () => { if (sel.value) m.$('[data-sipn]').value = sel.value; };
        })();

        m.$('[data-save]').onclick = () => Y().busy(m.$('[data-save]'), async () => {
            let usage;
            const k = kind();
            if (k === 'main') usage = 'goto://';
            else if (k === 'goto') {
                let p = m.$('[data-rpath]').value.trim().replace(/^ivr2:/, '');
                if (!p || p === '/') usage = 'goto://';
                else {
                    if (!p.startsWith('/')) p = '/' + p;
                    p = p.replace(/\/+/g, '/').replace(/\/$/, '');
                    if (!/^\/[A-Za-z0-9א-ת/]+$/.test(p)) throw new Error('נתיב שלוחה יכול להכיל אותיות, ספרות ולוכסנים בלבד');
                    usage = 'goto:' + p;
                }
            } else {
                const a = m.$('[data-sipn]').value.trim();
                if (!/^\d+$/.test(a)) throw new Error('יש לבחור חשבון SIP');
                usage = 'sip:' + a;
            }
            const failed = [];
            for (const x of dids) {
                try {
                    const r = await Y().call('SetSecondaryDidUsageDescription', { secondaryDidId: x.id, newUsage: usage }, { raw: true });
                    if (r.responseStatus !== 'OK' || r.status === false) throw new Error(r.message || 'השינוי נכשל');
                    x.usage = usage;
                } catch (e) { failed.push(x.did + ': ' + e.message); }
            }
            m.close();
            st.sel = new Set();
            render();
            resolveTitles();
            if (failed.length) Y().toast('חלק מהמספרים לא עודכנו: ' + failed.join(', '), 'error');
            else Y().toast(dids.length === 1 ? 'הניתוב עודכן' : `הניתוב של ${dids.length} מספרים עודכן`);
        });
    }

    // ---------- בדיקת זיהוי ----------
    function checkDialog() {
        const m = Y().modal({
            title: 'בדיקה אם זיהוי מאושר', icon: 'fa-user-check', wide: false,
            body: `<label class="tz-lbl">מספר או זיהוי לבדיקה<input class="fm-input" dir="ltr" data-c placeholder="0771234567"></label>
                <div class="am-seg tz-seg"><button type="button" class="active" data-t="call"><i class="fas fa-phone"></i> לשיחות</button><button type="button" data-t="sms"><i class="fas fa-comment-sms"></i> לסמס</button></div>
                <div class="tz-result" hidden></div>`,
            footer: `<button class="fm-btn-secondary" data-x>סגירה</button><button class="fm-btn-primary" data-go><i class="fas fa-magnifying-glass"></i> בדוק</button>`,
        });
        let type = 'call';
        m.$$('[data-t]').forEach(b => b.onclick = () => { type = b.dataset.t; m.$$('[data-t]').forEach(x => x.classList.toggle('active', x === b)); });
        setTimeout(() => m.$('[data-c]').focus(), 30);
        const REASON = { INVALID_CALLER: 'הזיהוי לא תקין', SMS_ID: 'הסמסים במערכת נעולים לזיהוי אחד', INCLUDE: 'נמצא ברשימת המספרים המורשים' };
        const go = () => Y().busy(m.$('[data-go]'), async () => {
            const c = m.$('[data-c]').value.trim();
            if (!c) throw new Error('יש להזין מספר');
            const r = await Y().call('IsCallerIDApproved', { callerId: c, serviceType: type });
            const res = m.$('.tz-result');
            res.hidden = false;
            res.className = 'tz-result ' + (r.isApproved ? 'ok' : 'error');
            res.innerHTML = `<div class="tz-result-head"><i class="fas ${r.isApproved ? 'fa-circle-check' : 'fa-circle-xmark'}"></i> ${r.isApproved ? 'הזיהוי מאושר' : 'הזיהוי אינו מאושר'} ${type === 'sms' ? 'לסמס' : 'לשיחות'}</div>
                ${r.parsedCallerId ? `<div>מספר מנורמל: <b dir="ltr">${Y().esc(r.parsedCallerId)}</b></div>` : ''}
                ${r.reason ? `<div>${Y().esc(REASON[r.reason] || r.reason)}</div>` : ''}`;
        });
        m.$('[data-go]').onclick = go;
        m.$('[data-c]').onkeydown = e => { if (e.key === 'Enter') go(); };
    }

    window.ytmNumbersShow = function () {
        const tok = Y().TOKEN();
        if (!tok) { view().innerHTML = Y().loader('ממתין לחיבור למערכת...'); setTimeout(() => { if (Y().TOKEN()) window.ytmNumbersShow(); }, 800); return; }
        if (st.data && st.token === tok) return;
        st = { data: null, token: null, titles: {}, sel: new Set(), q: '' };
        extCache = null; sipCache = null;
        load();
    };
})();
