// =====================================================================
//  תזמון צינתוקים - דרך מערכת המשימות של ימות (CreateTask, taskType=RunTzintuk)
//  ימות מתזמנים צינתוק לרשימה בלבד: רשימת צינתוקים (tzl) או רשימת קמפיין (tpl),
//  לפעילים ברשימה. לכל לקוח עד 10 משימות פעילות.
//  - html()/bind(): בורר "עכשיו / בתזמון" עם כל אפשרויות הזמן
//  - create(): יצירת המשימות
//  - manage(): רשימת הצינתוקים המתוזמנים, יומן הרצות ומחיקה
// =====================================================================
(function () {
    'use strict';

    const API = () => (typeof FM_CONFIG !== 'undefined' && FM_CONFIG.apiBase) || 'https://www.call2all.co.il/ym/api/';
    const TOKEN = () => (typeof FM_CONFIG !== 'undefined' && FM_CONFIG.token) || (typeof currentUserToken !== 'undefined' ? currentUserToken : '');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const toast = (m, t) => window.fmToast ? window.fmToast(m, t) : alert(m);
    const MAX_ACTIVE = 10;
    const DAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
    const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

    async function call(method, params) {
        const body = new URLSearchParams();
        body.append('token', TOKEN());
        Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') body.append(k, v); });
        const res = await fetch(API() + method, { method: 'POST', body });
        const data = await res.json().catch(() => ({ responseStatus: 'ERROR', message: 'תשובה לא תקינה מהשרת' }));
        if (window.checkSessionError && window.checkSessionError(data)) throw new Error('החיבור למערכת פג');
        if (data.responseStatus !== 'OK') throw new Error(data.message || 'שגיאה לא ידועה');
        return data;
    }

    const pad = n => String(n).padStart(2, '0');
    function defaults() {
        const d = new Date(Date.now() + 3600e3);
        d.setMinutes(0, 0, 0);
        return { dt: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`, time: `${pad(d.getHours())}:00` };
    }

    // ---------- בורר הזמן ----------
    function html() {
        const d = defaults();
        return `
        <div class="tzs" data-tzs>
            <div class="am-seg tzs-when">
                <button type="button" class="active" data-when="now"><i class="fas fa-bolt"></i> שליחה עכשיו</button>
                <button type="button" data-when="sched"><i class="fas fa-clock"></i> תזמון</button>
            </div>
            <div class="tzs-box" data-tzs-box hidden>
                <div class="tzs-kinds">
                    <label class="tz-radio"><input type="radio" name="tzsk" value="once" checked><span><b>פעם אחת</b><small>בתאריך ושעה</small></span></label>
                    <label class="tz-radio"><input type="radio" name="tzsk" value="daily"><span><b>כל יום</b><small>באותה שעה</small></span></label>
                    <label class="tz-radio"><input type="radio" name="tzsk" value="weekly"><span><b>ימים בשבוע</b><small>בימים שתבחרו</small></span></label>
                    <label class="tz-radio"><input type="radio" name="tzsk" value="monthly"><span><b>כל חודש</b><small>ביום מסוים בחודש</small></span></label>
                </div>
                <div class="tzs-row">
                    <label class="tz-lbl" data-k="once">תאריך ושעה<input type="datetime-local" class="fm-input" data-dt value="${d.dt}"></label>
                    <label class="tz-lbl" data-k="monthly" hidden>יום בחודש<input type="number" min="1" max="31" class="fm-input" data-mday value="1"></label>
                    <label class="tz-lbl" data-k="daily weekly monthly" hidden>שעה<input type="time" class="fm-input" data-time value="${d.time}"></label>
                </div>
                <div class="tzs-days" data-k="weekly" hidden>${DAYS.map((n, i) => `<label class="tzs-day"><input type="checkbox" value="${i}" ${i < 5 ? 'checked' : ''}><span title="יום ${DAY_NAMES[i]}">${n}</span></label>`).join('')}</div>
                <label class="tz-check"><input type="checkbox" data-kodesh checked> לא לשלוח בשבתות ובחגים</label>
                <details class="tz-adv tzs-more"><summary><i class="fas fa-sliders"></i> עוד אפשרויות תזמון</summary>
                    <label class="tz-lbl">שם המשימה (לא חובה)<input class="fm-input" data-desc maxlength="80" placeholder="ייווצר אוטומטית"></label>
                    <label class="tz-check"><input type="checkbox" data-mail-err checked> מייל אליי אם השליחה נכשלה</label>
                    <label class="tz-check"><input type="checkbox" data-mail-end> מייל אליי בכל שליחה מוצלחת</label>
                </details>
                <div class="tzs-note" data-tzs-note></div>
            </div>
        </div>`;
    }

    // מחזיר אובייקט לשליטה בבורר. onChange נקרא כשעוברים בין עכשיו לתזמון
    function bind(root, onChange) {
        const el = root.querySelector('[data-tzs]');
        const $ = s => el.querySelector(s);
        let on = false;
        const kind = () => el.querySelector('input[name=tzsk]:checked').value;
        const syncKind = () => {
            const k = kind();
            el.querySelectorAll('[data-k]').forEach(x => x.hidden = !x.dataset.k.split(' ').includes(k));
        };
        el.querySelectorAll('[data-when]').forEach(b => b.onclick = () => {
            on = b.dataset.when === 'sched';
            el.querySelectorAll('[data-when]').forEach(x => x.classList.toggle('active', x === b));
            $('[data-tzs-box]').hidden = !on;
            if (onChange) onChange(on);
        });
        el.querySelectorAll('input[name=tzsk]').forEach(r => r.onchange = syncKind);
        syncKind();
        return {
            get on() { return on; },
            note(htmlText, warn) { const n = $('[data-tzs-note]'); n.innerHTML = htmlText || ''; n.className = 'tzs-note' + (warn ? ' warn' : ''); },
            // פרמטרי הזמן ל-CreateTask + תיאור קריא
            read() {
                const k = kind();
                const p = {
                    checkIsKodesh: $('[data-kodesh]').checked ? 1 : 0,
                    mailInError: $('[data-mail-err]').checked ? 1 : 0,
                    mailInEnd: $('[data-mail-end]').checked ? 1 : 0,
                };
                const kodesh = p.checkIsKodesh ? ' (לא בשבתות וחגים)' : '';
                const hm = v => { const m = /^(\d{1,2}):(\d{2})/.exec(v || ''); if (!m) throw new Error('יש לבחור שעה'); return [+m[1], +m[2]]; };
                let label;
                if (k === 'once') {
                    const v = $('[data-dt]').value;
                    const d = new Date(v);
                    if (!v || isNaN(d)) throw new Error('יש לבחור תאריך ושעה');
                    if (d.getTime() < Date.now() + 60e3) throw new Error('המועד שנבחר כבר עבר');
                    Object.assign(p, { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes(), ifAnyDay: 1 });
                    label = `ב-${d.toLocaleDateString('he-IL')} בשעה ${pad(d.getHours())}:${pad(d.getMinutes())}`;
                } else {
                    const [h, mi] = hm($('[data-time]').value);
                    Object.assign(p, { hour: h, minute: mi });
                    if (k === 'daily') { p.ifAnyDay = 1; label = `כל יום בשעה ${pad(h)}:${pad(mi)}`; }
                    if (k === 'weekly') {
                        const sel = [...el.querySelectorAll('.tzs-days input:checked')].map(x => +x.value);
                        if (!sel.length) throw new Error('יש לבחור לפחות יום אחד בשבוע');
                        const days = {}; for (let i = 0; i < 7; i++) days[i] = sel.includes(i) ? 1 : 0;
                        p.ifAnyDay = 0; p.days = JSON.stringify(days);
                        label = `בימים ${sel.map(i => DAYS[i]).join(' ')} בשעה ${pad(h)}:${pad(mi)}`;
                    }
                    if (k === 'monthly') {
                        const md = parseInt($('[data-mday]').value, 10);
                        if (!(md >= 1 && md <= 31)) throw new Error('יום בחודש חייב להיות בין 1 ל-31');
                        p.day = md; p.ifAnyDay = 1;
                        label = `כל חודש ב-${md} לחודש בשעה ${pad(h)}:${pad(mi)}`;
                    }
                }
                return { params: p, label: label + kodesh, desc: $('[data-desc]').value.trim() };
            },
        };
    }

    async function activeCount() {
        const r = await call('GetTasks', { limit: 200 });
        return (r.tasks || []).filter(t => +t.active === 1).length;
    }

    // targets: [{ typeList: 'tzl'|'tpl', toList, name }]
    async function create(targets, sched, callerId) {
        const s = sched.read();
        let used = 0;
        try { used = await activeCount(); } catch (e) { /* ימות יחזירו שגיאה אם חרגנו */ }
        if (used + targets.length > MAX_ACTIVE) {
            throw new Error(`בימות אפשר עד ${MAX_ACTIVE} משימות מתוזמנות פעילות. כרגע יש ${used}, וצריך עוד ${targets.length}. אפשר למחוק משימות ישנות ב"צינתוקים מתוזמנים"`);
        }
        const made = [];
        for (const t of targets) {
            const params = {
                taskType: 'RunTzintuk', active: 1, typeList: t.typeList, toList: t.toList,
                description: (s.desc ? s.desc + (targets.length > 1 ? ' - ' + t.name : '') : `צינתוק ל${t.name}`).slice(0, 100),
                ...s.params,
            };
            if (callerId) params.callerId = callerId;
            const r = await call('CreateTask', params);
            made.push(r.jobId || r.id);
        }
        return { count: made.length, label: s.label, ids: made };
    }

    // ---------- הצינתוקים המתוזמנים ----------
    const fmt = v => String(v || '').replace('T', ' ').slice(0, 16);
    const TYPES = { RunTzintuk: ['fa-bell', 'צינתוק'], SendSMS: ['fa-comment-sms', 'סמס'], MoveOnFile: ['fa-right-left', 'העברת קובץ'] };

    function whenText(d) {
        if (!d) return '';
        const hm = d.hour != null && d.hour !== '' ? `${pad(+d.hour)}:${pad(+d.minute || 0)}` : '';
        if (d.year) return `${pad(+d.day)}/${pad(+d.month)}/${d.year} ${hm}`;
        if (d.day) return `כל חודש ב-${d.day} · ${hm}`;
        const dw = String(d.days_of_week || '').split(',').filter(x => x !== '');
        if (dw.length && dw.length < 7) return `ימים ${dw.map(i => DAYS[+i] || i).join(' ')} · ${hm}`;
        return `כל יום · ${hm}`;
    }
    function targetText(a) {
        if (!a) return '';
        try { if (typeof a === 'string') a = JSON.parse(a); } catch (e) { return ''; }
        const list = a.toList || a.list || a.listName || '';
        const type = a.typeList || a.type || '';
        if (!list) return '';
        return (type === 'tpl' ? 'רשימת קמפיין ' : 'רשימת צינתוקים ') + list;
    }

    async function manage(box, opts) {
        opts = opts || {};
        box.innerHTML = '<div class="tz-empty small"><i class="fas fa-circle-notch fa-spin"></i><span>טוען משימות מתוזמנות...</span></div>';
        let tasks;
        try { tasks = (await call('GetTasks', { limit: 200 })).tasks || []; }
        catch (e) { box.innerHTML = `<div class="tz-empty small error"><i class="fas fa-triangle-exclamation"></i><b>${esc(e.message)}</b></div>`; return; }
        if (opts.onlyTzintuk) tasks = tasks.filter(t => t.type === 'RunTzintuk');
        const details = {};
        await Promise.all(tasks.slice(0, 30).map(async t => {
            try { details[t.id] = await call('GetTasksData', { TaskId: t.id }); } catch (e) { /* מציגים בלי הפרטים */ }
        }));
        const active = tasks.filter(t => +t.active === 1).length;
        box.innerHTML = `
            <div class="tzs-head"><span><i class="fas fa-list-check"></i> ${tasks.length ? `${tasks.length} משימות · ${active} פעילות מתוך ${MAX_ACTIVE} האפשריות בימות` : ''}</span></div>
            ${tasks.length ? `<div class="tz-table-wrap"><table class="tz-table tzs-table"><thead><tr><th>משימה</th><th>למי</th><th>מתי</th><th>הפעלה הבאה</th><th>מצב</th><th></th></tr></thead><tbody>
            ${tasks.map(t => {
                const d = details[t.id] || {}, ty = TYPES[t.type] || ['fa-gear', t.type];
                return `<tr>
                    <td><i class="fas ${ty[0]} tzs-ic"></i> <b>${esc(t.description || ty[1])}</b>${t.type !== 'RunTzintuk' ? ` <small class="tz-muted">(${esc(ty[1])})</small>` : ''}</td>
                    <td>${esc(targetText(d.action_data))}</td>
                    <td>${esc(whenText(d))}${+d.checkIsKodesh === 1 ? ' <span class="am-tag" title="לא רץ בשבתות וחגים">לא בשבת</span>' : ''}</td>
                    <td dir="ltr" class="tzs-next">${esc(fmt(t.nextRun)) || '—'}</td>
                    <td>${+t.active === 1 ? '<span class="cp-st ok"><i class="fas fa-circle-check"></i> פעילה</span>' : '<span class="cp-st wait"><i class="fas fa-pause"></i> לא פעילה</span>'}${t.status ? ` <small class="tz-muted">${esc(t.status)}</small>` : ''}</td>
                    <td class="nm-row-act"><button class="am-btn" data-log="${esc(t.id)}"><i class="fas fa-clock-rotate-left"></i><span>יומן</span></button><button class="am-btn danger" data-del="${esc(t.id)}"><i class="fas fa-trash"></i><span>מחיקה</span></button></td>
                </tr>`;
            }).join('')}</tbody></table></div>` : `<div class="tz-empty small"><i class="fas fa-calendar-xmark"></i><b>אין צינתוקים מתוזמנים</b><span>אפשר לתזמן בחלון שליחת הצינתוק - "תזמון"</span></div>`}`;
        box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
            if (!await window.fmConfirm('למחוק את המשימה המתוזמנת? הצינתוק לא יישלח במועדים הבאים.', 'מחק', true, 'מחיקת תזמון')) return;
            b.disabled = true;
            try { await call('DeleteTask', { TaskId: b.dataset.del }); toast('התזמון נמחק'); manage(box, opts); }
            catch (e) { toast(e.message, 'error'); b.disabled = false; }
        });
        box.querySelectorAll('[data-log]').forEach(b => b.onclick = () => showLogs(b.dataset.log, b.closest('tr').querySelector('b').textContent));
    }

    async function showLogs(id, name) {
        const ov = document.createElement('div');
        ov.className = 'fm-modal fm-dialog';
        ov.innerHTML = `<div class="fm-modal-content fm-dialog-box"><div class="fm-modal-header"><h3><i class="fas fa-clock-rotate-left"></i> יומן הרצות - ${esc(name)}</h3><button class="close-modal-btn" data-x><i class="fas fa-times"></i></button></div>
            <div class="fm-modal-body" data-b><div class="tz-empty small"><i class="fas fa-circle-notch fa-spin"></i></div></div></div>`;
        document.body.appendChild(ov);
        ov.querySelector('[data-x]').onclick = () => ov.remove();
        const b = ov.querySelector('[data-b]');
        try {
            const logs = (await call('GetTasksLogs', { TaskId: id })).logs || [];
            b.innerHTML = logs.length ? `<table class="tz-table"><thead><tr><th>מועד</th><th>תוצאה</th></tr></thead><tbody>${logs.map(l => `<tr><td dir="ltr">${esc(fmt(l.ts))}</td><td>${+l.succeeded === 1 ? '<span class="cp-st ok"><i class="fas fa-circle-check"></i> הצליח</span>' : `<span class="cp-st bad"><i class="fas fa-circle-xmark"></i> נכשל${l.error_message ? ': ' + esc(l.error_message) : ''}</span>`}</td></tr>`).join('')}</tbody></table>` : '<div class="tz-empty small"><span>המשימה עוד לא רצה</span></div>';
        } catch (e) { b.innerHTML = `<div class="tz-empty small error"><b>${esc(e.message)}</b></div>`; }
    }

    function manageDialog() {
        const ov = document.createElement('div');
        ov.className = 'fm-modal fm-dialog';
        ov.innerHTML = `<div class="fm-modal-content fm-dialog-box wide tzs-dlg"><div class="fm-modal-header"><h3><i class="fas fa-clock"></i> צינתוקים מתוזמנים</h3><button class="close-modal-btn" data-x><i class="fas fa-times"></i></button></div>
            <div class="fm-modal-body" data-b></div></div>`;
        document.body.appendChild(ov);
        ov.querySelector('[data-x]').onclick = () => ov.remove();
        manage(ov.querySelector('[data-b]'), { onlyTzintuk: false });
    }

    window.ytmTzSched = { html, bind, create, manage, manageDialog };
})();
