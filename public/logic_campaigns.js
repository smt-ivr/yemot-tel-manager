// =====================================================================
//  ניהול קמפיינים מתקדם: תבניות, רשימות תפוצה, הודעות, הפעלה ותזמון,
//  מעקב חי עם השהיה/עצירה/קווים, דוחות וקמפיינים מתוזמנים
// =====================================================================
(function () {
    'use strict';
    const Y = () => window.ytm;
    const view = () => document.getElementById('camp-view');
    const esc = s => Y().esc(s);

    const CONTEXTS = {
        SIMPLE: ['השמעת הודעה', 'fa-volume-high'],
        REPEAT: ['השמעה חוזרת ואישור קבלה', 'fa-repeat'],
        MESSAGE: ['השארת הודעה בהקשה על 1', 'fa-envelope'],
        VOICEMAIL: ['תא קולי (מושבת זמנית)', 'fa-voicemail'],
        BRIDGE: ['ניתוב למענה אנושי', 'fa-headset'],
        OTHER: ['הגדרה מיוחדת', 'fa-gear'],
    };
    const CAMP_STATUS = {
        RUNNING: ['פועל', 'run'], PAUSED: ['מושהה', 'pause'], STOPPING: ['נעצר...', 'stop'],
        STOPPED: ['נעצר', 'stop'], FINISHED: ['הסתיים', 'done'],
    };
    const ENTRY_STATUS = {
        all: 'הכל', done: 'בוצע', accepted: 'אישרו קבלה', failed: 'נכשלו', no_answer: 'אין מענה', busy: 'תפוס',
        amd: 'תא קולי', pending: 'ממתינים', ringing: 'בחיוג', up: 'בשיחה', bridged: 'נותבו', remove_request: 'ביקשו הסרה',
        redial: 'לחיוג חוזר', blocked: 'חסומים', canceled: 'בוטלו', error: 'שגיאה',
    };
    const ENTRY_CLS = { done: 'ok', accepted: 'ok', bridged: 'ok', up: 'run', ringing: 'run', pending: 'wait', redial: 'wait', failed: 'bad', no_answer: 'bad', busy: 'bad', error: 'bad', amd: 'warn', remove_request: 'warn', blocked: 'mute', canceled: 'mute' };

    let st = fresh();
    function fresh() { return { token: null, templates: null, tab: 'tpl', poll: null, entries: null, entFilter: 'all', entQ: '', entSel: new Set(), entLimit: 500 }; }

    const tplName = t => t ? (t.description || (t.customerDefault ? 'קמפיין ברירת מחדל' : 'תבנית ' + t.templateId)) : '';
    const tplById = id => (st.templates || []).find(t => String(t.templateId) === String(id));
    const fmtDur = sec => { sec = Math.round(+sec || 0); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
    const stopPoll = () => { if (st.poll) { clearInterval(st.poll); st.poll = null; } };

    // ---------- קמפיינים אחרונים (בדפדפן) ----------
    const RECENT = 'ytm_campaigns_recent';
    function recentAll() { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch (e) { return []; } }
    function recentAdd(item) {
        try {
            const list = recentAll().filter(x => x.campaignId !== item.campaignId);
            list.unshift({ ...item, time: Date.now() });
            localStorage.setItem(RECENT, JSON.stringify(list.slice(0, 60)));
        } catch (e) { /* ignore */ }
    }
    function recentMine() {
        const ids = new Set((st.templates || []).map(t => String(t.templateId)));
        return recentAll().filter(x => ids.has(String(x.templateId)));
    }

    // ---------- מסגרת ----------
    async function loadTemplates() {
        const r = await Y().call('GetTemplates', {});
        st.templates = (r.templates || []).sort((a, b) => (b.customerDefault - a.customerDefault) || (a.templateId - b.templateId));
        return st.templates;
    }

    function shell(inner) {
        const tabs = [['tpl', 'fa-layer-group', 'תבניות'], ['live', 'fa-tower-broadcast', 'פעילים ומעקב'], ['sched', 'fa-calendar-days', 'מתוזמנים']];
        return `<div class="tz-wrap">
            <div class="tz-head">
                <div class="tz-title"><i class="fas fa-bullhorn cp-icon"></i><div><h3>קמפיינים</h3><small>תבניות, רשימות תפוצה, הפעלה, תזמון ומעקב בזמן אמת</small></div></div>
                <div class="tz-head-actions">
                    <button class="am-btn primary" data-c="tzph" title="צינתוק למספרים שמקלידים, בלי רשימת תפוצה - 0.1 יחידה למספר"><i class="fas fa-bell"></i><span>צינתוק למספרים</span></button>
                    <button class="am-btn primary" data-c="runph" title="קמפיין למספרים שמקלידים, בלי רשימת תפוצה"><i class="fas fa-phone"></i><span>קמפיין למספרים</span></button>
                    <button class="am-btn" data-c="run"><i class="fas fa-play"></i><span>הפעלת קמפיין</span></button>
                    <button class="am-btn" data-c="new"><i class="fas fa-plus"></i><span>תבנית חדשה</span></button>
                    <button class="am-btn" data-c="reload" title="רענון"><i class="fas fa-rotate"></i></button>
                </div>
            </div>
            <div class="cp-tabs">${tabs.map(([k, i, t]) => `<button class="cp-tab ${st.tab === k ? 'active' : ''}" data-tab="${k}"><i class="fas ${i}"></i> ${t}</button>`).join('')}</div>
            <div class="cp-body">${inner}</div>
        </div>`;
    }
    function bindShell() {
        const v = view();
        v.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { st.tab = b.dataset.tab; show(); });
        v.querySelector('[data-c=reload]').onclick = () => { Y().resetCache(); st.templates = null; show(); };
        v.querySelector('[data-c=new]').onclick = createTemplate;
        v.querySelector('[data-c=run]').onclick = () => runDialog(null, 'run');
        v.querySelector('[data-c=tzph]').onclick = () => tzintukDialog(null, true);
        v.querySelector('[data-c=runph]').onclick = () => runDialog(null, 'run', true);
    }

    async function show() {
        stopPoll();
        const v = view();
        if (!st.templates) {
            v.innerHTML = Y().loader('טוען קמפיינים...');
            try { await loadTemplates(); }
            catch (e) {
                v.innerHTML = `<div class="tz-wrap"><div class="tz-empty error"><i class="fas fa-triangle-exclamation"></i><b>לא ניתן לטעון את הקמפיינים</b><span>${esc(e.message)}</span><button class="am-btn" data-c="retry"><i class="fas fa-rotate"></i><span>נסה שוב</span></button></div></div>`;
                v.querySelector('[data-c=retry]').onclick = show;
                return;
            }
        }
        if (st.tab === 'live') return showLive();
        if (st.tab === 'sched') return showSched();
        return showTemplates();
    }

    // =================================================================
    //  תבניות
    // =================================================================
    function showTemplates() {
        const T = st.templates;
        const totals = T.reduce((a, t) => { a.e += +t.entriesCount || 0; a.b += +t.blockedEntriesCount || 0; return a; }, { e: 0, b: 0 });
        const body = `
            <div class="tz-stats">
                <div><b>${T.length}</b><span>תבניות</span></div>
                <div><b>${Y().fmtNum(totals.e)}</b><span>מספרים בכל הרשימות</span></div>
                <div class="ok"><b>${Y().fmtNum(totals.e - totals.b)}</b><span>פעילים</span></div>
                <div class="blk"><b>${Y().fmtNum(totals.b)}</b><span>חסומים</span></div>
            </div>
            <div class="tz-lists">${T.map(card).join('')}</div>`;
        view().innerHTML = shell(body);
        bindShell();
        view().querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
            const t = tplById(b.closest('[data-tid]').dataset.tid);
            ({ tz: () => tzintukDialog(t), run: () => runDialog(t, 'run'), sched: () => runDialog(t, 'schedule'), entries: () => showEntries(t), settings: () => settingsDialog(t), msg: () => messagesDialog(t), del: () => deleteTemplate(t), dup: () => duplicateTemplate(t) })[b.dataset.t]();
        });
    }

    function card(t) {
        const [ctxName, ctxIcon] = CONTEXTS[t.yemotContext] || [t.yemotContext || '', 'fa-gear'];
        const active = (+t.entriesCount || 0) - (+t.blockedEntriesCount || 0);
        const ready = t.messageExists && active > 0;
        return `<div class="tz-card cp-card" data-tid="${esc(t.templateId)}">
            <div class="tz-card-top">
                <div class="cp-card-name">
                    <b>${esc(tplName(t))}</b>
                    <div class="cp-badges">
                        ${t.customerDefault ? '<span class="cp-badge def"><i class="fas fa-star"></i> ברירת מחדל</span>' : ''}
                        <span class="cp-badge"><i class="fas ${ctxIcon}"></i> ${esc(ctxName)}</span>
                        <span class="cp-badge mute" title="מזהה תבנית">#${esc(t.templateId)}</span>
                    </div>
                </div>
                <div class="tz-count"><b>${Y().fmtNum(t.entriesCount)}</b><span>מספרים</span></div>
            </div>
            <div class="tz-split">
                <span class="ok"><i class="fas fa-circle-check"></i> ${Y().fmtNum(active)} פעילים</span>
                <span class="blk ${+t.blockedEntriesCount ? '' : 'zero'}"><i class="fas fa-ban"></i> ${Y().fmtNum(t.blockedEntriesCount)} חסומים</span>
            </div>
            <div class="cp-info">
                <div><i class="fas fa-file-audio"></i> ${t.messageExists ? `הודעה <b>${fmtDur(t.messageDuration)}</b>` : '<span class="cp-miss">אין הודעת קמפיין</span>'}</div>
                <div><i class="fas fa-id-card"></i> זיהוי <b dir="ltr">${esc(t.callerId || '—')}</b></div>
                <div><i class="fas fa-coins"></i> ${esc(t.unitsPerMessage)} יח' להודעה · משוער <b>${Y().fmtNum(Math.ceil(active * (+t.unitsPerMessage || 0)))}</b></div>
                <div><i class="fas fa-sliders"></i> ${esc(t.maxActiveChannels)} קווים · ${t.redialPolicy === 'NONE' ? 'ללא חיוג חוזר' : (+t.maxDialAttempts || 1) + ' נסיונות'}</div>
                ${t.yemotContext === 'BRIDGE' ? `<div><i class="fas fa-headset"></i> ניתוב ל-<b dir="ltr">${esc(t.bridgeTo || '—')}</b></div>` : ''}
            </div>
            ${!ready ? `<div class="cp-warn"><i class="fas fa-triangle-exclamation"></i> ${!t.messageExists ? 'יש להעלות הודעת קמפיין לפני הפעלה' : 'רשימת התפוצה ריקה'}</div>` : ''}
            <div class="tz-card-actions">
                <button class="am-btn primary" data-t="run"><i class="fas fa-play"></i><span>הפעלה</span></button>
                <button class="am-btn" data-t="tz" title="צינתוק לרשימת התפוצה - 0.1 יחידה למספר"><i class="fas fa-bell"></i><span>צינתוק</span></button>
                <button class="am-btn" data-t="sched"><i class="fas fa-clock"></i><span>תזמון</span></button>
                <button class="am-btn" data-t="entries"><i class="fas fa-address-book"></i><span>רשימת תפוצה</span></button>
            </div>
            <div class="tz-card-actions">
                <button class="am-btn" data-t="msg"><i class="fas fa-microphone"></i><span>הודעות</span></button>
                <button class="am-btn" data-t="settings"><i class="fas fa-gear"></i><span>הגדרות</span></button>
                <button class="am-btn" data-t="dup" title="שכפול התבנית"><i class="fas fa-clone"></i></button>
                ${t.customerDefault ? '' : '<button class="am-btn danger" data-t="del" title="מחיקת התבנית"><i class="fas fa-trash"></i></button>'}
            </div>
        </div>`;
    }

    async function createTemplate() {
        const r = await Y().dialog({ title: 'תבנית קמפיין חדשה', icon: 'fa-plus', okText: 'יצירה', fields: [{ id: 'name', label: 'שם הקמפיין', placeholder: 'לדוגמה: הודעה לתלמידים' }], message: 'ההגדרות יועתקו מקמפיין ברירת המחדל, ואפשר לשנות אותן אחר כך.' });
        if (!r || !r.name.trim()) return;
        try {
            const res = await Y().call('CreateTemplate', { description: r.name.trim() });
            Y().toast('התבנית נוצרה');
            await loadTemplates();
            show();
            const t = tplById(res.templateId);
            if (t) settingsDialog(t);
        } catch (e) { Y().toast(e.message, 'error'); }
    }

    const EDITABLE = ['callerId', 'incomingPolicy', 'maxActiveChannels', 'maxBridgedChannels', 'originateTimeout', 'vmDetect', 'filterEnabled', 'maxDialAttempts', 'redialWait', 'redialPolicy', 'yemotContext', 'bridgeTo', 'playPrivateMsg', 'removeRequest'];
    function toParam(k, v) { return typeof v === 'boolean' ? (v ? 1 : 0) : v; }

    async function duplicateTemplate(t) {
        const r = await Y().dialog({ title: 'שכפול תבנית', icon: 'fa-clone', okText: 'שכפול', fields: [{ id: 'name', label: 'שם התבנית החדשה', value: tplName(t) + ' - עותק' }, { id: 'entries', type: 'checkbox', label: 'להעתיק גם את רשימת התפוצה', value: true }], message: 'ההגדרות יועתקו. ההודעות המוקלטות לא מועתקות.' });
        if (!r || !r.name.trim()) return;
        try {
            const res = await Y().call('CreateTemplate', { description: r.name.trim() });
            const params = { templateId: res.templateId };
            EDITABLE.forEach(k => { if (t[k] !== null && t[k] !== undefined && !(k === 'yemotContext' && t[k] === 'OTHER')) params[k] = toParam(k, t[k]); });
            await Y().call('UpdateTemplate', params);
            if (r.entries && +t.entriesCount) {
                const ent = (await Y().call('GetTemplateEntries', { templateId: t.templateId })).entries || [];
                await uploadEntries(res.templateId, ent.filter(e => !e.blocked), false);
                await uploadEntries(res.templateId, ent.filter(e => e.blocked), true);
            }
            Y().toast('התבנית שוכפלה');
            await loadTemplates();
            show();
        } catch (e) { Y().toast(e.message, 'error'); }
    }
    // העלאת רשומות קיימות לתבנית (מפריד טאב כדי לשמור על פסיקים בשמות)
    async function uploadEntries(templateId, list, blocked) {
        if (!list.length) return;
        const clean = s => String(s == null ? '' : s).replace(/[\t\r\n]+/g, ' ');
        const data = list.map(e => [e.phone, clean(e.name), clean(e.moreinfo)].join('\t')).join('\n');
        return Y().call('UploadPhoneList', { templateId, data, delimiter: 'TAB', nameColumns: 1, updateType: 'UPDATE', blocked: blocked ? 1 : 0 });
    }

    async function deleteTemplate(t) {
        const r = await Y().dialog({ title: 'מחיקת תבנית', icon: 'fa-trash', danger: true, okText: 'מחק לצמיתות', message: `התבנית "${tplName(t)}" תימחק יחד עם רשימת התפוצה שלה (${t.entriesCount} מספרים). להמשך הקלידו את שם התבנית:`, fields: [{ id: 'c', label: 'שם התבנית', placeholder: tplName(t) }] });
        if (!r) return;
        if (r.c.trim() !== tplName(t)) return Y().toast('השם שהוקלד לא תואם, התבנית לא נמחקה', 'error');
        try { await Y().call('DeleteTemplate', { templateId: t.templateId }); Y().toast('התבנית נמחקה'); await loadTemplates(); show(); }
        catch (e) { Y().toast(e.message, 'error'); }
    }

    async function settingsDialog(t) {
        const cids = await Y().callerOptions('');
        const cidOpts = cids.filter(o => o[0]);
        if (t.callerId && !cidOpts.some(o => o[0] === t.callerId)) cidOpts.unshift([t.callerId, t.callerId + ' (נוכחי)']);
        const ctxOpts = Object.entries(CONTEXTS).filter(([k]) => k !== 'OTHER' || t.yemotContext === 'OTHER').map(([k, [n]]) => [k, n]);
        const fields = [
            { id: 'description', label: 'שם הקמפיין', value: t.description || '' },
            { id: 'yemotContext', type: 'select', label: 'סוג הקמפיין', options: ctxOpts, value: t.yemotContext },
            { id: 'bridgeTo', label: 'מספר לניתוב השיחות', ltr: true, value: t.bridgeTo || '', showIf: { field: 'yemotContext', eq: 'BRIDGE' }, hint: 'לשם יועברו מי שהקישו 1' },
            { id: 'maxBridgedChannels', label: 'מקסימום שיחות מנותבות בו-זמנית (0 = ללא הגבלה)', ltr: true, value: String(t.maxBridgedChannels ?? 0), showIf: { field: 'yemotContext', eq: 'BRIDGE' } },
            cidOpts.length ? { id: 'callerId', type: 'select', label: 'זיהוי יוצא', options: cidOpts, value: t.callerId || '' } : { id: 'callerId', label: 'זיהוי יוצא', ltr: true, value: t.callerId || '' },
            { id: 'maxActiveChannels', label: 'מקסימום קווים מחייגים בו-זמנית', ltr: true, value: String(t.maxActiveChannels ?? '') },
            { id: 'originateTimeout', label: 'זמן צלצול מקסימלי (שניות)', ltr: true, value: String(t.originateTimeout ?? '') },
            { id: 'redialPolicy', type: 'select', label: 'חיוג חוזר', options: [['NONE', 'ללא חיוג חוזר'], ['CONGESTIONS', 'כשהקו לא זמין'], ['FAILED', 'כשאין מענה']], value: t.redialPolicy },
            { id: 'maxDialAttempts', label: 'מספר נסיונות חיוג לכל מספר', ltr: true, value: String(t.maxDialAttempts ?? 1), showIf: { field: 'redialPolicy', not: 'NONE' } },
            { id: 'redialWait', label: 'המתנה בין נסיונות (שניות)', ltr: true, value: String(t.redialWait ?? 60), showIf: { field: 'redialPolicy', not: 'NONE' } },
            { id: 'removeRequest', type: 'select', label: 'הסרה מהרשימה בהקשה על 9', options: [['SILENT', 'הסרה בלי הודעה'], ['WITH_MESSAGE', 'הסרה עם הודעת אישור']], value: t.removeRequest || 'SILENT' },
            ...(t.customerDefault ? [{ id: 'incomingPolicy', type: 'select', label: 'מי יכול להתקשר למערכת (שיחות נכנסות)', options: [['OPEN', 'כולם'], ['BLACKLIST', 'כולם חוץ מהחסומים ברשימה'], ['WHITELIST', 'רק המספרים הפעילים ברשימה'], ['BLOCKED', 'אף אחד']], value: t.incomingPolicy || 'OPEN' }] : []),
            { id: 'vmDetect', type: 'checkbox', label: 'זיהוי תא קולי (לא להשמיע למשיבון)', value: t.vmDetect },
            { id: 'playPrivateMsg', type: 'checkbox', label: 'מצב הודעה פרטית לכל מספר', value: t.playPrivateMsg },
            { id: 'filterEnabled', type: 'checkbox', label: 'קמפיין ממספרים אישיים', value: t.filterEnabled },
            ...(t.customerDefault ? [] : [{ id: 'customerDefault', type: 'checkbox', label: 'להגדיר כקמפיין ברירת המחדל', value: false }]),
        ];
        const r = await Y().dialog({ title: 'הגדרות: ' + tplName(t), icon: 'fa-gear', okText: 'שמירה', wide: true, fields });
        if (!r) return;
        const params = { templateId: t.templateId };
        const nums = ['maxActiveChannels', 'maxBridgedChannels', 'originateTimeout', 'maxDialAttempts', 'redialWait'];
        for (const [k, v] of Object.entries(r)) {
            if (k === 'customerDefault') { if (v) params.customerDefault = 1; continue; }
            if (nums.includes(k) && v !== '' && !/^\d+(\.\d+)?$/.test(String(v).trim())) return Y().toast('ערך לא תקין בשדה מספרי', 'error');
            const old = t[k];
            const nv = typeof v === 'boolean' ? v : String(v).trim();
            if (typeof v === 'boolean' ? !!old !== v : String(old ?? '') !== nv) {
                if (k === 'yemotContext' && nv === 'OTHER') continue;
                params[k] = toParam(k, nv);
            }
        }
        if (Object.keys(params).length === 1) return Y().toast('לא בוצעו שינויים', 'info');
        try { await Y().call('UpdateTemplate', params); Y().toast('ההגדרות נשמרו'); await loadTemplates(); show(); }
        catch (e) { Y().toast(e.message, 'error'); }
    }

    // ---------- הודעות קמפיין ----------
    function messagesDialog(t) {
        const id = t.templateId;
        const rows = [
            { key: 'main', path: `tpl:${id}`, title: 'הודעת הקמפיין', desc: 'ההודעה שמושמעת למי שעונה', exists: t.messageExists, dur: t.messageDuration },
            { key: 'more', path: `tpl:${id}:MoreInfo`, title: 'הודעה אחרי הקשה על 1', desc: t.yemotContext === 'BRIDGE' ? 'מושמעת לפני הניתוב למענה אנושי' : 'מושמעת למי שמקיש 1', exists: t.moreinfoExists, dur: t.moreinfoDuration },
        ];
        const m = Y().modal({
            title: 'הודעות: ' + tplName(t), icon: 'fa-microphone', cls: 'cp-msg',
            body: rows.map(r => `<div class="cp-msg-row" data-k="${r.key}">
                    <div class="cp-msg-info"><b>${r.title}</b><small>${r.desc}</small>
                        <span class="cp-msg-st ${r.exists ? 'ok' : ''}">${r.exists ? `<i class="fas fa-circle-check"></i> קיימת · ${fmtDur(r.dur)}` : '<i class="fas fa-circle-xmark"></i> לא קיימת'}</span></div>
                    <div class="cp-msg-act">
                        ${r.exists ? `<button class="am-btn" data-a="play"><i class="fas fa-play"></i><span>השמעה</span></button>` : ''}
                        <label class="am-btn primary"><i class="fas fa-upload"></i><span>${r.exists ? 'החלפה' : 'העלאה'}</span><input type="file" accept="audio/*,.wav,.mp3,.ogg,.m4a" hidden data-a="up"></label>
                        ${r.exists ? `<button class="am-btn danger" data-a="del" title="מחיקה"><i class="fas fa-trash"></i></button>` : ''}
                    </div>
                    <audio controls hidden></audio>
                </div>`).join('') + `
                <div class="cp-msg-row col">
                    <div class="cp-msg-info"><b>טקסט לסמס / הקראה</b><small>בקמפיין משולב סמס - נשלח כסמס למספרים ניידים רגילים</small></div>
                    <textarea class="fm-textarea" data-tts rows="3" placeholder="טוען..."></textarea>
                    <div class="cp-msg-act"><button class="am-btn" data-a="tts"><i class="fas fa-floppy-disk"></i><span>שמירת הטקסט</span></button></div>
                </div>
                <div class="tz-note"><i class="fas fa-circle-info"></i> קבצי שמע מומרים אוטומטית לפורמט הנדרש. אפשר להעלות wav, mp3 ועוד.</div>`,
            footer: '<button class="fm-btn-secondary" data-x>סגירה</button>',
        });
        let changed = false;
        const closeOrig = m.close;
        m.el.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { closeOrig(); if (changed) loadTemplates().then(show); });
        rows.forEach(r => {
            const row = m.$(`[data-k=${r.key}]`);
            const play = row.querySelector('[data-a=play]');
            if (play) play.onclick = () => Y().busy(play, async () => {
                const res = await fetch(`${Y().API()}DownloadFile?token=${encodeURIComponent(Y().TOKEN())}&path=${encodeURIComponent(r.path)}`);
                const blob = await res.blob();
                if (!res.ok || /json/.test(blob.type)) throw new Error('לא ניתן להוריד את הקובץ');
                const a = row.querySelector('audio');
                a.src = URL.createObjectURL(blob); a.hidden = false; a.play().catch(() => {});
            });
            row.querySelector('[data-a=up]').onchange = async e => {
                const f = e.target.files[0];
                if (!f) return;
                const lbl = e.target.closest('label');
                lbl.classList.add('busy');
                try {
                    await Y().call('UploadFile', { path: r.path, convertAudio: 1 }, { file: { name: 'upload', file: f } });
                    changed = true;
                    row.querySelector('.cp-msg-st').className = 'cp-msg-st ok';
                    row.querySelector('.cp-msg-st').innerHTML = '<i class="fas fa-circle-check"></i> הועלתה כעת';
                    Y().toast('ההודעה הועלתה');
                } catch (err) { Y().toast(err.message, 'error'); }
                lbl.classList.remove('busy');
            };
            const del = row.querySelector('[data-a=del]');
            if (del) del.onclick = async () => {
                if (!await Y().confirm(`למחוק את "${r.title}"?`, 'מחיקה', true)) return;
                Y().busy(del, async () => {
                    await Y().call('FileAction', { action: 'delete', what0: r.path });
                    changed = true;
                    row.querySelector('.cp-msg-st').className = 'cp-msg-st';
                    row.querySelector('.cp-msg-st').innerHTML = '<i class="fas fa-circle-xmark"></i> נמחקה';
                    del.remove(); if (play) play.remove();
                    Y().toast('ההודעה נמחקה');
                });
            };
        });
        const ta = m.$('[data-tts]');
        Y().call('GetTextFile', { what: `tpl:${id}:tts` }, { raw: true }).then(r => { ta.value = r.contents || ''; ta.placeholder = 'טקסט ההודעה...'; }).catch(() => { ta.placeholder = 'טקסט ההודעה...'; });
        const save = m.$('[data-a=tts]');
        save.onclick = () => Y().busy(save, async () => { await Y().call('UploadTextFile', { what: `tpl:${id}:tts`, contents: ta.value }); Y().toast('הטקסט נשמר'); });
    }

    // =================================================================
    //  רשימת תפוצה
    // =================================================================
    async function showEntries(t, keep) {
        stopPoll();
        const v = view();
        if (!keep) { st.entFilter = 'all'; st.entQ = ''; st.entSel = new Set(); st.entLimit = 500; }
        v.innerHTML = Y().loader('טוען את רשימת התפוצה...');
        try { st.entries = (await Y().call('GetTemplateEntries', { templateId: t.templateId })).entries || []; }
        catch (e) { Y().toast(e.message, 'error'); return show(); }
        st.entT = t;
        renderEntries();
    }

    function filteredEntries() {
        const q = st.entQ.replace(/-/g, '').toLowerCase();
        return st.entries.filter(e => (st.entFilter === 'all' || (st.entFilter === 'blocked') === !!e.blocked)
            && (!q || [e.phone, e.name, e.moreinfo].some(x => String(x || '').toLowerCase().replace(/-/g, '').includes(q))));
    }

    function renderEntries() {
        const t = st.entT, E = st.entries;
        const blocked = E.filter(e => e.blocked).length;
        const list = filteredEntries();
        const shown = list.slice(0, st.entLimit);
        const v = view();
        v.innerHTML = `<div class="tz-wrap">
            <div class="tz-head">
                <div class="tz-title"><button class="tz-back" data-e="back" title="חזרה"><i class="fas fa-arrow-right"></i></button><div><h3>רשימת תפוצה: ${esc(tplName(t))}</h3><small>${Y().fmtNum(E.length)} מספרים · ${Y().fmtNum(E.length - blocked)} פעילים · ${Y().fmtNum(blocked)} חסומים</small></div></div>
                <div class="tz-head-actions">
                    <button class="am-btn primary" data-e="add"><i class="fas fa-user-plus"></i><span>הוספת מספר</span></button>
                    <button class="am-btn" data-e="import"><i class="fas fa-file-import"></i><span>ייבוא רשימה</span></button>
                    <button class="am-btn" data-e="csv"><i class="fas fa-file-csv"></i><span>ייצוא</span></button>
                    <button class="am-btn" data-e="run"><i class="fas fa-play"></i><span>הפעלה</span></button>
                    <button class="am-btn" data-e="tz"><i class="fas fa-bell"></i><span>צינתוק</span></button>
                    <button class="am-btn danger" data-e="clear" ${E.length ? '' : 'disabled'}><i class="fas fa-eraser"></i><span>ריקון</span></button>
                </div>
            </div>
            <div class="tz-toolbar">
                <div class="tz-chips">
                    <button class="tz-chip ${st.entFilter === 'all' ? 'active' : ''}" data-f="all">הכל <b>${E.length}</b></button>
                    <button class="tz-chip ${st.entFilter === 'active' ? 'active' : ''}" data-f="active">פעילים <b>${E.length - blocked}</b></button>
                    <button class="tz-chip ${st.entFilter === 'blocked' ? 'active' : ''}" data-f="blocked">חסומים <b>${blocked}</b></button>
                </div>
                <div class="tz-search"><i class="fas fa-magnifying-glass"></i><input class="simple-input" data-e="q" placeholder="חיפוש מספר, שם או מידע" value="${esc(st.entQ)}"></div>
            </div>
            <div class="cp-bulk" ${st.entSel.size ? '' : 'hidden'}>
                <b data-e="selc">${st.entSel.size} מסומנים</b>
                <button class="am-btn" data-bulk="block"><i class="fas fa-ban"></i><span>חסימה</span></button>
                <button class="am-btn" data-bulk="unblock"><i class="fas fa-unlock"></i><span>ביטול חסימה</span></button>
                <button class="am-btn danger" data-bulk="delete"><i class="fas fa-trash"></i><span>מחיקה</span></button>
                <button class="am-btn" data-bulk="none">ניקוי בחירה</button>
            </div>
            ${E.length ? `<div class="tz-table-wrap"><table class="tz-table">
                <thead><tr><th class="nm-cb"><input type="checkbox" data-e="all"></th><th>#</th><th>טלפון</th><th>שם</th><th>מידע נוסף</th><th>מצב</th><th></th></tr></thead>
                <tbody>${shown.map((e, i) => `<tr class="${e.blocked ? 'is-blocked' : ''}" data-row="${esc(e.rowid)}">
                    <td class="nm-cb"><input type="checkbox" data-sel="${esc(e.rowid)}" ${st.entSel.has(String(e.rowid)) ? 'checked' : ''}></td>
                    <td class="tz-num">${i + 1}</td>
                    <td dir="ltr" class="tz-phone">${esc(e.phone)}</td>
                    <td class="tz-name">${e.name ? esc(e.name) : '<span class="muted">—</span>'}</td>
                    <td class="cp-more">${e.moreinfo ? esc(e.moreinfo) : '<span class="tz-muted">—</span>'}</td>
                    <td>${e.blocked ? '<span class="cp-st bad"><i class="fas fa-ban"></i> חסום</span>' : '<span class="cp-st ok"><i class="fas fa-circle-check"></i> פעיל</span>'}</td>
                    <td class="nm-row-act">
                        <button class="tz-icon" data-r="edit" title="עריכה"><i class="fas fa-pen"></i></button>
                        <button class="tz-icon" data-r="toggle" title="${e.blocked ? 'ביטול חסימה' : 'חסימה'}"><i class="fas ${e.blocked ? 'fa-unlock' : 'fa-ban'}"></i></button>
                        <button class="tz-icon" data-r="del" title="מחיקה"><i class="fas fa-trash"></i></button>
                    </td></tr>`).join('')}</tbody></table></div>
                ${list.length > shown.length ? `<button class="am-btn cp-more-btn" data-e="more">הצג עוד (${Y().fmtNum(list.length - shown.length)} נוספים)</button>` : ''}
                ${!list.length ? '<div class="tz-empty small"><i class="fas fa-filter"></i><b>אין תוצאות</b></div>' : ''}`
            : `<div class="tz-empty"><i class="fas fa-address-book"></i><b>רשימת התפוצה ריקה</b><span>הוסיפו מספרים אחד-אחד, או ייבאו רשימה מקובץ CSV/אקסל או מהדבקה.</span></div>`}
        </div>`;
        bindEntries(shown);
    }

    function bindEntries(shown) {
        const v = view(), t = st.entT;
        const on = (s, fn) => v.querySelectorAll(s).forEach(fn);
        v.querySelector('[data-e=back]').onclick = () => { st.tab = 'tpl'; loadTemplates().then(show, show); };
        v.querySelector('[data-e=add]').onclick = () => entryDialog(null);
        v.querySelector('[data-e=import]').onclick = importDialog;
        v.querySelector('[data-e=run]').onclick = () => runDialog(t, 'run');
        v.querySelector('[data-e=tz]').onclick = () => tzintukDialog(t);
        v.querySelector('[data-e=csv]').onclick = () => Y().download(`campaign-${t.templateId}.csv`, [['טלפון', 'שם', 'מידע נוסף', 'מצב'], ...filteredEntries().map(e => [e.phone, e.name || '', e.moreinfo || '', e.blocked ? 'חסום' : 'פעיל'])]);
        v.querySelector('[data-e=clear]').onclick = async () => {
            const r = await Y().dialog({ title: 'ריקון רשימת התפוצה', icon: 'fa-eraser', danger: true, okText: 'מחק את כל המספרים', message: `כל ${st.entries.length} המספרים יימחקו מהרשימה. להמשך הקלידו "מחק":`, fields: [{ id: 'c', label: 'אישור', placeholder: 'מחק' }] });
            if (!r) return;
            if (r.c.trim() !== 'מחק') return Y().toast('האישור לא תואם', 'error');
            try { await Y().call('ClearTemplateEntries', { templateId: t.templateId }); Y().toast('הרשימה רוקנה'); showEntries(t); } catch (e) { Y().toast(e.message, 'error'); }
        };
        const more = v.querySelector('[data-e=more]');
        if (more) more.onclick = () => { st.entLimit += 1000; renderEntries(); };
        on('[data-f]', b => b.onclick = () => { st.entFilter = b.dataset.f; st.entLimit = 500; renderEntries(); });
        const q = v.querySelector('[data-e=q]');
        let qt;
        q.oninput = () => { clearTimeout(qt); qt = setTimeout(() => { st.entQ = q.value.trim(); st.entLimit = 500; renderEntries(); const n = view().querySelector('[data-e=q]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
        const updSel = () => { const b = v.querySelector('.cp-bulk'); b.hidden = !st.entSel.size; v.querySelector('[data-e=selc]').textContent = st.entSel.size + ' מסומנים'; };
        on('[data-sel]', c => c.onchange = () => { c.checked ? st.entSel.add(c.dataset.sel) : st.entSel.delete(c.dataset.sel); updSel(); });
        const all = v.querySelector('[data-e=all]');
        if (all) all.onchange = () => { filteredEntries().forEach(e => all.checked ? st.entSel.add(String(e.rowid)) : st.entSel.delete(String(e.rowid))); on('[data-sel]', c => c.checked = all.checked); updSel(); };
        on('[data-bulk]', b => b.onclick = async () => {
            const action = b.dataset.bulk;
            if (action === 'none') { st.entSel = new Set(); return renderEntries(); }
            const ids = Array.from(st.entSel);
            if (action === 'delete' && !await Y().confirm(`למחוק ${ids.length} מספרים מהרשימה?`, 'מחיקה', true)) return;
            await Y().busy(b, async () => {
                for (let i = 0; i < ids.length; i += 300) await Y().call('UpdateTemplateEntries', { templateId: t.templateId, rowids: ids.slice(i, i + 300).join('-'), action });
                Y().toast({ block: 'המספרים נחסמו', unblock: 'החסימה בוטלה', delete: 'המספרים נמחקו' }[action]);
                st.entSel = new Set();
                await showEntries(t, true);
            });
        });
        on('[data-r]', b => b.onclick = async () => {
            const e = st.entries.find(x => String(x.rowid) === b.closest('tr').dataset.row);
            const act = b.dataset.r;
            if (act === 'edit') return entryDialog(e);
            if (act === 'del' && !await Y().confirm(`למחוק את ${e.phone} מהרשימה?`, 'מחיקה', true)) return;
            await Y().busy(b, async () => {
                if (act === 'del') { await Y().call('UpdateTemplateEntries', { templateId: t.templateId, rowids: e.rowid, action: 'delete' }); st.entries = st.entries.filter(x => x !== e); }
                else { await Y().call('UpdateTemplateEntry', { templateId: t.templateId, rowid: e.rowid, blocked: e.blocked ? 0 : 1 }); e.blocked = !e.blocked; }
                renderEntries();
            });
        });
    }

    async function entryDialog(e) {
        const t = st.entT;
        const r = await Y().dialog({
            title: e ? 'עריכת ' + e.phone : 'הוספת מספר לרשימה', icon: e ? 'fa-pen' : 'fa-user-plus', okText: 'שמירה',
            fields: [
                { id: 'phone', label: 'מספר טלפון', ltr: true, value: e ? e.phone : '', placeholder: '0501234567' },
                { id: 'name', label: 'שם', value: e ? e.name || '' : '' },
                { id: 'moreinfo', label: 'מידע נוסף', value: e ? e.moreinfo || '' : '', hint: 'בהקראה ממוחשבת (TTS) זה הטקסט האישי שיוקרא' },
                { id: 'blocked', type: 'checkbox', label: 'חסום (לא יקבל שיחות)', value: e ? e.blocked : false },
            ],
        });
        if (!r) return;
        const phone = r.phone.replace(/[^\d+*]/g, '');
        if (!phone) return Y().toast('יש להזין מספר טלפון', 'error');
        try {
            await Y().call('UpdateTemplateEntry', { templateId: t.templateId, rowid: e ? e.rowid : undefined, phone, name: r.name.trim(), moreinfo: r.moreinfo.trim(), blocked: r.blocked ? 1 : 0 });
            Y().toast(e ? 'עודכן' : 'המספר נוסף');
            showEntries(t, true);
        } catch (err) { Y().toast(err.message, 'error'); }
    }

    function importDialog() {
        const t = st.entT;
        const m = Y().modal({
            title: 'ייבוא רשימה ל: ' + tplName(t), icon: 'fa-file-import', cls: 'tz-send',
            body: `<div class="am-seg tz-seg"><button type="button" class="active" data-src="paste"><i class="fas fa-paste"></i> הדבקה</button><button type="button" data-src="file"><i class="fas fa-file-csv"></i> קובץ</button></div>
                <div data-p="paste"><label class="tz-lbl">מספרים<small>מספר בכל שורה. אפשר להוסיף אחרי פסיק שם ומידע נוסף: 0501234567,ישראל ישראלי,כיתה ג</small><textarea class="fm-textarea" rows="8" dir="ltr" data-text placeholder="0501234567,שם"></textarea></label></div>
                <div data-p="file" hidden><label class="tz-lbl">קובץ CSV או טקסט<small>אקסל: שמרו בשם ← CSV (UTF-8)</small><input type="file" class="fm-input" accept=".csv,.txt,.tsv" data-file></label></div>
                <div class="tz-grid">
                    <label class="tz-lbl">סוג העדכון<select class="fm-input" data-type><option value="UPDATE">הוספה ועדכון (משאיר את הקיימים)</option><option value="NEW">החלפת כל הרשימה</option><option value="REMOVE">הסרת המספרים האלה מהרשימה</option></select></label>
                    <label class="tz-lbl">מפריד עמודות<select class="fm-input" data-delim><option value=",">פסיק ,</option><option value="TAB">טאב (העתקה מאקסל)</option><option value=";">נקודה-פסיק ;</option></select></label>
                    <label class="tz-lbl">עמודות "שם"<select class="fm-input" data-names><option value="1">עמודה אחת (השאר - מידע נוסף)</option><option value="2">שתי עמודות (פרטי ומשפחה)</option><option value="0">ללא שם</option></select></label>
                    <label class="tz-lbl">קידומת למספרים בני 7 ספרות<select class="fm-input" data-prefix><option value="">ללא</option>${['02', '03', '04', '08', '09', '077', '072', '073'].map(p => `<option>${p}</option>`).join('')}</select></label>
                </div>
                <label class="tz-check"><input type="checkbox" data-blocked> לסמן את כל המספרים שמיובאים כחסומים</label>
                <div class="tz-result" hidden></div>`,
            footer: '<button class="fm-btn-secondary" data-x>סגירה</button><button class="fm-btn-primary" data-go><i class="fas fa-upload"></i> ייבוא</button>',
        });
        let src = 'paste';
        m.$$('[data-src]').forEach(b => b.onclick = () => { src = b.dataset.src; m.$$('[data-src]').forEach(x => x.classList.toggle('active', x === b)); m.$$('[data-p]').forEach(p => p.hidden = p.dataset.p !== src); });
        // הדבקה מאקסל מגיעה עם טאבים - בוחרים מפריד אוטומטית
        m.$('[data-text]').addEventListener('input', () => { if (/\t/.test(m.$('[data-text]').value)) m.$('[data-delim]').value = 'TAB'; });
        m.$('[data-go]').onclick = () => Y().busy(m.$('[data-go]'), async () => {
            let data;
            if (src === 'paste') data = m.$('[data-text]').value;
            else { const f = m.$('[data-file]').files[0]; if (!f) throw new Error('יש לבחור קובץ'); data = await f.text(); if (/\t/.test(data.split('\n')[0])) m.$('[data-delim]').value = 'TAB'; }
            data = data.replace(/^\ufeff/, '').trim();
            if (!data) throw new Error('אין נתונים לייבוא');
            const type = m.$('[data-type]').value;
            if (type === 'NEW' && !await Y().confirm('כל המספרים הקיימים ברשימה יוחלפו ברשימה החדשה. להמשיך?', 'החלף', true)) return;
            const r = await Y().call('UploadPhoneList', { templateId: t.templateId, data, delimiter: m.$('[data-delim]').value, nameColumns: m.$('[data-names]').value, defaultPrefix: m.$('[data-prefix]').value, updateType: type, blocked: m.$('[data-blocked]').checked ? 1 : 0 });
            const rej = r.rejectedRecords || [];
            const res = m.$('.tz-result');
            res.hidden = false;
            res.className = 'tz-result ok';
            res.innerHTML = `<div class="tz-result-head"><i class="fas fa-circle-check"></i> הייבוא הושלם</div>
                <div class="tz-result-grid"><div><b>${r.totalParsed ?? '—'}</b><span>נקראו</span></div><div><b>${r.totalInserted ?? 0}</b><span>נוספו</span></div><div><b>${r.totalUpdated ?? 0}</b><span>עודכנו</span></div><div><b>${r.totalRemoved ?? 0}</b><span>הוסרו</span></div><div><b>${rej.length}</b><span>נדחו</span></div></div>
                ${rej.length ? `<details open><summary>שורות שנדחו</summary><div class="tz-errs">${rej.slice(0, 200).map(x => `<span dir="ltr">${esc(x.phone || '')}</span><span>שורה ${esc(x.originalRowNumber)} · ${x.errorState === 'DUPLICATE' ? 'כפול' : (x.errorState === 'INVALID' ? 'מספר לא חוקי' : esc(x.errorState))}</span>`).join('')}</div></details>` : ''}`;
            showEntries(t, true);
        });
    }

    // =================================================================
    //  הפעלה ותזמון
    // =================================================================
    function parsePhones(text) {
        const out = {};
        let rich = false;
        String(text || '').split(/\r?\n/).forEach(line => {
            line = line.trim();
            if (!line) return;
            const parts = line.split(/\t|,/).map(s => s.trim());
            if (parts.length === 1) { line.split(/[\s:;]+/).forEach(p => { p = p.replace(/[^\d+*]/g, ''); if (p) out[p] = out[p] || {}; }); return; }
            const p = parts[0].replace(/[^\d+*]/g, '');
            if (!p) return;
            const o = {};
            if (parts[1]) { o.name = parts[1]; rich = true; }
            if (parts[2]) { o.text = parts.slice(2).join(', '); rich = true; }
            out[p] = o;
        });
        const phones = Object.keys(out);
        return { phones, value: rich ? JSON.stringify(out) : phones.join(':') };
    }
    function toYemotTime(v) { return v ? v.replace('T', ' ') + (v.length === 16 ? ':00' : '') : ''; }

    // ---------- קמפיין צינתוק (RunTzintuk) - 0.1 יחידה לכל מספר ----------
    async function tzintukDialog(t, phonesOnly) {
        if (!t) t = st.templates.find(x => x.customerDefault) || st.templates[0];
        if (!t && !phonesOnly) return Y().toast('אין תבניות קמפיין במערכת', 'error');
        if (!t) t = { templateId: 0, entriesCount: 0, blockedEntriesCount: 0 };
        const cidOpts = await Y().callerOptions();
        const m = Y().modal({
            title: phonesOnly ? 'צינתוק למספרים' : 'קמפיין צינתוק', icon: 'fa-bell', cls: 'tz-send' + (phonesOnly ? ' cp-phonly' : ''),
            body: `<label class="tz-lbl cp-listonly">רשימת תפוצה של קמפיין<select class="fm-input" data-tpl>${st.templates.map(x => `<option value="${x.templateId}" ${x === t ? 'selected' : ''}>${esc(tplName(x))} (${x.entriesCount - x.blockedEntriesCount} פעילים)</option>`).join('')}</select></label>
                <div class="tz-target cp-listonly">
                    <label class="tz-radio"><input type="radio" name="ttrg" value="active" checked><span><b>פעילים בלבד</b><small data-s-active></small></span></label>
                    <label class="tz-radio"><input type="radio" name="ttrg" value="all"><span><b>כולם, כולל החסומים</b><small data-s-all></small></span></label>
                    <label class="tz-radio"><input type="radio" name="ttrg" value="blocked"><span><b>חסומים בלבד</b><small data-s-blocked></small></span></label>
                    <label class="tz-radio"><input type="radio" name="ttrg" value="phones"><span><b>למספרים שאקליד</b><small>לא משנה את רשימת התפוצה</small></span></label>
                </div>
                <div data-phones hidden><label class="tz-lbl">מספרי טלפון<small>מספר בכל שורה, או מופרדים ברווח / פסיק. אפשר להדביק רשימה</small><textarea class="fm-textarea" rows="5" dir="ltr" data-ph placeholder="0501234567&#10;0521234567"></textarea></label></div>
                ${window.ytmTzSched.html()}
                <label class="tz-lbl">זיהוי יוצא<select class="fm-input" data-cid>${cidOpts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}<option value="RAND">זיהוי אקראי (רק למספר אחד)</option></select></label>
                <details class="tz-adv"><summary>אפשרויות מתקדמות</summary>
                    <label class="tz-lbl">משך הצינתוק בשניות (1-16, לא חובה)<input class="fm-input" dir="ltr" inputmode="decimal" data-timeout placeholder="ברירת מחדל"></label>
                    <label class="tz-check"><input type="checkbox" data-answer> מי שעונה לצינתוק שומע מידע ויכול להקיש 1 למעבר למערכת</label>
                    <label class="tz-lbl" data-goto-wrap hidden>שלוחה למעבר בהקשת 1 (לא חובה)<input class="fm-input" dir="ltr" data-goto placeholder="/1"></label>
                </details>
                <div class="cp-est" data-est></div>
                <div class="tz-result" hidden></div>`,
            footer: `<button class="fm-btn-secondary" data-x>סגירה</button><button class="fm-btn-primary" data-go><i class="fas fa-bell"></i> שלח צינתוק</button>`,
        });
        const cache = {};
        if (phonesOnly) { m.$('input[name=ttrg][value=phones]').checked = true; setTimeout(() => m.$('[data-ph]').focus(), 50); }
        const cur = () => tplById(m.$('[data-tpl]').value) || t;
        const trg = () => m.el.querySelector('input[name=ttrg]:checked').value;
        const typed = () => [...new Set(m.$('[data-ph]').value.split(/[\s,;:]+/).map(x => x.replace(/[^\d+]/g, '')).filter(x => x.length >= 9))];
        const entriesOf = async x => cache[x.templateId] || (cache[x.templateId] = (await Y().call('GetTemplateEntries', { templateId: x.templateId })).entries || []);
        const count = x => ({ active: x.entriesCount - x.blockedEntriesCount, all: +x.entriesCount || 0, blocked: +x.blockedEntriesCount || 0 });
        const est = () => {
            const x = cur(), c = count(x), k = trg();
            m.$('[data-s-active]').textContent = `${c.active} מספרים`;
            m.$('[data-s-all]').textContent = `${c.all} מספרים`;
            m.$('[data-s-blocked]').textContent = `${c.blocked} מספרים`;
            m.$('[data-phones]').hidden = k !== 'phones';
            const n = k === 'phones' ? typed().length : c[k];
            m.$('[data-est]').innerHTML = `<div><i class="fas fa-bell"></i> <b>${n}</b> צינתוקים</div><div><i class="fas fa-coins"></i> עלות משוערת <b>${(n * 0.1).toFixed(1)}</b> יחידות</div>${!n ? '<div class="cp-miss"><i class="fas fa-triangle-exclamation"></i> אין מספרים לשליחה</div>' : ''}`;
        };
        m.$('[data-tpl]').onchange = est;
        m.$$('input[name=ttrg]').forEach(r => r.onchange = est);
        m.$('[data-ph]').oninput = est;
        m.$('[data-answer]').onchange = () => { m.$('[data-goto-wrap]').hidden = !m.$('[data-answer]').checked; };
        est();
        const go = m.$('[data-go]');
        // תזמון דרך מערכת המשימות של ימות: לרשימת התפוצה של הקמפיין, לפעילים בלבד
        const sched = window.ytmTzSched.bind(m.el, () => schedSync());
        const schedSync = () => {
            go.innerHTML = sched.on ? '<i class="fas fa-clock"></i> תזמן צינתוק' : '<i class="fas fa-bell"></i> שלח צינתוק';
            if (!sched.on) return;
            if (trg() !== 'active') sched.note('<i class="fas fa-triangle-exclamation"></i> ימות מאפשרים לתזמן צינתוק רק לרשימה, לפעילים בלבד. בחרו "פעילים בלבד", או שלחו עכשיו.', true);
            else sched.note(`<i class="fas fa-circle-info"></i> תיווצר משימה מתוזמנת בימות: בכל מועד יישלח צינתוק לפעילים ברשימה של "${esc(tplName(cur()))}" (0.1 יחידה למספר). משך הצינתוק ומעבר בהקשה לא חלים על צינתוק מתוזמן.`);
        };
        m.el.addEventListener('change', () => { if (sched.on) schedSync(); });
        go.onclick = () => Y().busy(go, async () => {
            if (sched.on) {
                const x = cur();
                if (trg() !== 'active') throw new Error('ימות מאפשרים לתזמן צינתוק רק לרשימה, לפעילים בלבד');
                const cid = m.$('[data-cid]').value;
                if (cid === 'RAND') throw new Error('אי אפשר לתזמן צינתוק מזיהוי אקראי');
                const when = sched.read();
                const n = count(x).active;
                if (!await Y().confirm(`לתזמן צינתוק לרשימה של "${tplName(x)}" ${when.label}?\nבכל מועד: ${n} פעילים, כ-${(n * 0.1).toFixed(1)} יחידות.`, 'תזמן', false, 'אישור תזמון')) return;
                const r = await window.ytmTzSched.create([{ typeList: 'tpl', toList: String(x.templateId), name: 'קמפיין ' + tplName(x) }], sched, cid);
                const res = m.$('.tz-result');
                res.hidden = false; res.className = 'tz-result ok';
                res.innerHTML = `<div class="tz-result-head"><i class="fas fa-circle-check"></i> הצינתוק תוזמן ${esc(r.label)}</div><div>אפשר לראות ולמחוק בלשונית "מתוזמנים".</div>`;
                return;
            }
            const x = cur(), k = trg(), params = {};
            const cid = m.$('[data-cid]').value;
            if (cid) params.callerId = cid;
            const to = m.$('[data-timeout]').value.trim();
            if (to) {
                const v = parseFloat(to);
                if (!(v > 0 && v <= 16)) throw new Error('משך הצינתוק חייב להיות בין 1 ל-16 שניות');
                params.TzintukTimeOut = v;
            }
            if (m.$('[data-answer]').checked) {
                params.sayInfoOnAnswer = 'true';
                const g = m.$('[data-goto]').value.trim();
                if (g) params.onAnswerTransferToFolder = g;
            }
            let n, desc;
            if (k === 'active') {
                n = count(x).active;
                params.phones = 'tpl:' + x.templateId;
                desc = `לרשימת התפוצה של "${tplName(x)}" (${n} פעילים)`;
            } else if (k === 'phones') {
                const ph = typed();
                n = ph.length; params.phones = ph.join(':');
                desc = n === 1 ? `למספר ${ph[0]}` : `ל-${n} מספרים`;
            } else {
                const ph = (await entriesOf(x)).filter(e => k === 'all' || e.blocked).map(e => e.phone);
                n = ph.length; params.phones = ph.join(':');
                desc = `ל-${n} מספרים ${k === 'blocked' ? 'החסומים' : '(כולל החסומים)'} ברשימה של "${tplName(x)}"`;
            }
            if (!n) throw new Error('אין מספרים לשליחה');
            if (cid === 'RAND' && n > 1) throw new Error('זיהוי אקראי אפשרי רק בשליחה למספר אחד');
            if (!await Y().confirm(`לשלוח צינתוק ${desc}? עלות משוערת: ${(n * 0.1).toFixed(1)} יחידות.`, 'שלח צינתוק', false, 'אישור שליחה')) return;
            const res = m.$('.tz-result');
            try {
                const r = await Y().call('RunTzintuk', params);
                const errs = r.errors && typeof r.errors === 'object' ? Object.entries(r.errors) : [];
                res.hidden = false; res.className = 'tz-result ok';
                res.innerHTML = `<div class="tz-result-head"><i class="fas fa-circle-check"></i> הצינתוק נשלח!</div>
                    ${r.verifyCode ? `<div class="tz-rand"><i class="fas fa-shuffle"></i><div><span>הזיהוי האקראי מסתיים ב-</span><b class="tz-rand-code" dir="ltr">${esc(r.verifyCode)}</b></div></div>` : ''}
                    <div class="tz-result-grid"><div><b>${Y().fmtNum(+r.callsCount || 0)}</b><span>שיחות</span></div><div><b>${esc(r.biling != null ? r.biling : 0)}</b><span>יחידות</span></div></div>
                    ${errs.length ? `<details><summary>${errs.length} מספרים לא נשלחו</summary><div class="tz-errs">${errs.map(([p, why]) => `<span dir="ltr">${esc(p)}</span><span>${esc(({ blocked: 'חסום', double: 'כפול', notValid: 'לא תקין' })[why] || why)}</span>`).join('')}</div></details>` : ''}`;
                go.innerHTML = '<i class="fas fa-bell"></i> שלח שוב';
            } catch (e) {
                res.hidden = false; res.className = 'tz-result error';
                res.innerHTML = `<i class="fas fa-triangle-exclamation"></i> השליחה נכשלה: ${esc(e.message)}`;
            }
        });
    }

    async function runDialog(t, mode, phonesOnly) {
        if (!t) t = st.templates.find(x => x.customerDefault) || st.templates[0];
        if (!t) return Y().toast('אין תבניות קמפיין במערכת', 'error');
        const sched = mode === 'schedule';
        const cidOpts = await Y().callerOptions('הזיהוי שמוגדר בתבנית');
        const now = new Date(Date.now() + 3600e3 - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
        const m = Y().modal({
            title: sched ? 'תזמון קמפיין' : phonesOnly ? 'קמפיין למספרים' : 'הפעלת קמפיין', icon: sched ? 'fa-clock' : phonesOnly ? 'fa-phone' : 'fa-play', cls: 'tz-send' + (phonesOnly ? ' cp-phonly' : ''),
            body: `<label class="tz-lbl">${phonesOnly ? 'איזו הודעה להשמיע (ההגדרות וההודעה נלקחות מהתבנית; רשימת התפוצה שלה לא בשימוש)' : 'תבנית'}<select class="fm-input" data-tpl>${st.templates.map(x => `<option value="${x.templateId}" ${x === t ? 'selected' : ''}>${esc(tplName(x))} (${x.entriesCount - x.blockedEntriesCount} פעילים)</option>`).join('')}</select></label>
                ${sched ? `<label class="tz-lbl">מועד ההפעלה<input type="datetime-local" class="fm-input" data-time value="${now}"><small>הקמפיין יחייג לרשימת התפוצה של התבנית במועד שנבחר</small></label>` : `
                <div class="tz-target cp-listonly">
                    <label class="tz-radio"><input type="radio" name="trg" value="tpl" checked><span><b>לרשימת התפוצה של התבנית</b><small data-tplsum></small></span></label>
                    <label class="tz-radio"><input type="radio" name="trg" value="phones"><span><b>למספרים שאקליד</b><small>לא משנה את רשימת התפוצה</small></span></label>
                </div>
                <div data-phones hidden><label class="tz-lbl">מספרים<small>מספר בכל שורה (או מופרדים ברווח). לטקסט אישי בהקראה: מספר,שם,טקסט</small><textarea class="fm-textarea" rows="5" dir="ltr" data-ph></textarea></label></div>
                <label class="tz-lbl">זיהוי יוצא<select class="fm-input" data-cid>${cidOpts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select></label>
                <details class="tz-adv"><summary>אפשרויות מתקדמות</summary>
                    <label class="tz-check"><input type="checkbox" data-tts> הקראה ממוחשבת של טקסט אישי אחרי ההודעה (מהשדה "מידע נוסף")</label>
                    <label class="tz-check"><input type="checkbox" data-sms> קמפיין משולב סמס (נייד רגיל יקבל סמס, כשר - שיחה)</label>
                </details>`}
                <div class="cp-est" data-est></div>
                <div class="tz-result" hidden></div>`,
            footer: `<button class="fm-btn-secondary" data-x>ביטול</button><button class="fm-btn-primary" data-go><i class="fas ${sched ? 'fa-clock' : 'fa-play'}"></i> ${sched ? 'תזמון' : 'הפעלה'}</button>`,
        });
        if (phonesOnly) { m.$('input[name=trg][value=phones]').checked = true; m.$('[data-phones]').hidden = false; setTimeout(() => m.$('[data-ph]').focus(), 50); }
        const cur = () => tplById(m.$('[data-tpl]').value);
        const trg = () => sched ? 'tpl' : m.el.querySelector('input[name=trg]:checked').value;
        const est = () => {
            const x = cur();
            const active = x.entriesCount - x.blockedEntriesCount;
            const n = trg() === 'tpl' ? active : parsePhones(m.$('[data-ph]').value).phones.length;
            const s = m.$('[data-tplsum]');
            if (s) s.textContent = `${active} מספרים פעילים${x.blockedEntriesCount ? ` (${x.blockedEntriesCount} חסומים לא יקבלו)` : ''}`;
            const noMsg = !x.messageExists && !(m.$('[data-sms]') || {}).checked;
            m.$('[data-est]').innerHTML = `<div><i class="fas fa-phone"></i> <b>${n}</b> שיחות</div><div><i class="fas fa-coins"></i> עלות משוערת <b>${Math.ceil(n * (+x.unitsPerMessage || 0) * 10) / 10}</b> יחידות</div><div><i class="fas fa-${CONTEXTS[x.yemotContext] ? CONTEXTS[x.yemotContext][1].slice(3) : 'gear'}"></i> ${esc((CONTEXTS[x.yemotContext] || [x.yemotContext])[0])}</div>
                ${noMsg ? '<div class="cp-miss"><i class="fas fa-triangle-exclamation"></i> לתבנית אין הודעת קמפיין - ההפעלה תיכשל</div>' : ''}
                ${!n ? '<div class="cp-miss"><i class="fas fa-triangle-exclamation"></i> אין מספרים לחיוג</div>' : ''}`;
        };
        m.$('[data-tpl]').onchange = est;
        m.$$('input[name=trg]').forEach(r => r.onchange = () => { m.$('[data-phones]').hidden = trg() !== 'phones'; est(); });
        if (m.$('[data-ph]')) m.$('[data-ph]').oninput = est;
        if (m.$('[data-sms]')) m.$('[data-sms]').onchange = est;
        est();
        const go = m.$('[data-go]');
        go.onclick = () => Y().busy(go, async () => {
            const x = cur();
            if (sched) {
                const time = toYemotTime(m.$('[data-time]').value);
                if (!time) throw new Error('יש לבחור מועד');
                if (new Date(m.$('[data-time]').value) < Date.now()) throw new Error('המועד שנבחר כבר עבר');
                const r = await Y().call('ScheduleCampaign', { templateId: x.templateId, time });
                m.close();
                Y().toast(`הקמפיין תוזמן ל-${r.schedTime || time}`);
                st.tab = 'sched'; show();
                return;
            }
            const params = { templateId: x.templateId, callerId: m.$('[data-cid]').value };
            let n = x.entriesCount - x.blockedEntriesCount;
            if (trg() === 'phones') {
                const p = parsePhones(m.$('[data-ph]').value);
                if (!p.phones.length) throw new Error('יש להזין לפחות מספר אחד');
                params.phones = p.value; n = p.phones.length;
            }
            if (m.$('[data-tts]').checked) params.ttsMode = 1;
            if (m.$('[data-sms]').checked) params.withSMS = 1;
            if (!await Y().confirm(`להפעיל עכשיו את "${tplName(x)}" ל-${n} מספרים? עלות משוערת: ${Math.ceil(n * (+x.unitsPerMessage || 0) * 10) / 10} יחידות.`, 'הפעל עכשיו', false, 'אישור הפעלה')) return;
            const r = await Y().call('RunCampaign', params);
            recentAdd({ campaignId: r.campaignId, templateId: x.templateId, name: tplName(x), count: r.pending ?? n });
            m.close();
            Y().toast(`הקמפיין הופעל · ${r.pending ?? n} מספרים לחיוג · משוער ${r.estimatedPrice ?? '?'} יח'`);
            showStatus(r.campaignId);
        });
    }

    // =================================================================
    //  פעילים ומעקב
    // =================================================================
    async function showLive() {
        view().innerHTML = shell(Y().loader('בודק קמפיינים פעילים...'));
        bindShell();
        let active = [];
        try { active = (await Y().call('GetActiveCampaigns', {})).campaigns || []; } catch (e) { Y().toast(e.message, 'error'); }
        if (st.tab !== 'live' || !view().querySelector('.cp-body')) return;
        const recent = recentMine();
        view().querySelector('.cp-body').innerHTML = `
            <div class="cp-track"><i class="fas fa-magnifying-glass"></i><input class="fm-input" dir="ltr" data-l="id" placeholder="מזהה קמפיין למעקב (campaignId)"><button class="am-btn primary" data-l="go"><span>מעקב</span></button></div>
            <h4 class="cp-h"><i class="fas fa-tower-broadcast"></i> פועלים כעת <span class="am-count">${active.length}</span></h4>
            ${active.length ? `<div class="tz-lists">${active.map(liveCard).join('')}</div>` : '<div class="tz-empty small"><i class="fas fa-moon"></i><b>אין קמפיינים פעילים כרגע</b></div>'}
            <h4 class="cp-h"><i class="fas fa-clock-rotate-left"></i> הופעלו מהאתר <span class="am-count">${recent.length}</span></h4>
            ${recent.length ? `<div class="tz-table-wrap"><table class="tz-table"><thead><tr><th>מתי</th><th>תבנית</th><th>מספרים</th><th>מזהה</th><th></th></tr></thead><tbody>
                ${recent.map(x => `<tr><td>${new Date(x.time).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${esc(tplName(tplById(x.templateId)) || x.name)}</td><td>${esc(x.count ?? '')}</td><td dir="ltr" class="cp-cid">${esc(x.campaignId)}</td><td class="nm-row-act"><button class="am-btn" data-open="${esc(x.campaignId)}"><i class="fas fa-chart-simple"></i><span>מעקב ודוח</span></button></td></tr>`).join('')}
            </tbody></table></div>` : '<div class="tz-note"><i class="fas fa-circle-info"></i> קמפיינים שתפעילו מכאן יופיעו ברשימה הזו לצפייה בדוח המלא. קמפיינים מתוזמנים שבוצעו מופיעים בלשונית "מתוזמנים".</div>'}`;
        const v = view();
        v.querySelectorAll('[data-open]').forEach(b => b.onclick = () => showStatus(b.dataset.open));
        const goId = () => { const id = v.querySelector('[data-l=id]').value.trim(); if (id) showStatus(id); };
        v.querySelector('[data-l=go]').onclick = goId;
        v.querySelector('[data-l=id]').onkeydown = e => { if (e.key === 'Enter') goId(); };
        if (active.length) st.poll = setInterval(() => { if (!document.hidden && isShown() && st.tab === 'live' && view().querySelector('.cp-track')) showLive(); else if (!isShown()) stopPoll(); }, 8000);
    }
    const isShown = () => { const v = view(); return v && v.style.display !== 'none'; };

    function liveCard(c) {
        const t = tplById(c.templateId);
        const [sn, scls] = CAMP_STATUS[c.campaignStatus] || [c.campaignStatus || 'פועל', 'run'];
        const total = +c.totalEntries || 0, fin = (+c.doneEntries || 0) + (+c.failedEntries || 0);
        const pct = total ? Math.round(fin / total * 100) : 0;
        return `<div class="tz-card cp-card"><div class="tz-card-top"><div class="cp-card-name"><b>${esc(tplName(t) || ('תבנית ' + (c.templateId || '')))}</b><div class="cp-badges"><span class="cp-badge st-${scls}">${esc(sn)}</span></div></div><div class="tz-count"><b>${pct}%</b><span>הושלם</span></div></div>
            <div class="cp-prog"><i style="width:${pct}%"></i></div>
            <div class="cp-info"><div><i class="fas fa-phone"></i> ${Y().fmtNum(c.activeEntries)} בשיחה · ${Y().fmtNum(c.pendingEntries)} ממתינים</div><div dir="ltr" class="cp-cid">${esc(c.campaignId)}</div></div>
            <div class="tz-card-actions"><button class="am-btn primary" data-open="${esc(c.campaignId)}"><i class="fas fa-chart-simple"></i><span>מעקב ושליטה</span></button></div></div>`;
    }

    // ---------- מסך מעקב קמפיין ----------
    let stView = null;
    async function showStatus(campaignId) {
        stopPoll();
        stView = { id: campaignId, filter: null, entries: null, data: null };
        view().innerHTML = Y().loader('טוען את מצב הקמפיין...');
        await refreshStatus(true);
    }
    async function refreshStatus(first) {
        const sv = stView;
        if (!sv) return;
        let r;
        try { r = await Y().call('GetCampaignStatus', { campaignId: sv.id }); }
        catch (e) {
            if (first) { Y().toast(e.message, 'error'); st.tab = 'live'; return show(); }
            return;
        }
        if (stView !== sv) return;
        sv.data = r.campaign || r;
        renderStatus();
        const running = ['RUNNING', 'PAUSED', 'STOPPING'].includes(sv.data.campaignStatus);
        stopPoll();
        if (running) st.poll = setInterval(() => { if (!isShown() || stView !== sv || !view().querySelector('.cp-status')) return stopPoll(); if (!document.hidden) refreshStatus(false).then(() => { if (sv.filter) loadStatusEntries(sv.filter, true); }); }, 4000);
    }

    function renderStatus() {
        const sv = stView, c = sv.data;
        const t = tplById(c.templateId);
        const [sn, scls] = CAMP_STATUS[c.campaignStatus] || [c.campaignStatus || '', 'run'];
        const total = +c.totalEntries || 0, done = +c.doneEntries || 0, failed = +c.failedEntries || 0, blocked = +c.blockedEntries || 0;
        const pct = total ? Math.round((done + failed) / Math.max(1, total - blocked) * 100) : 0;
        const live = ['RUNNING', 'PAUSED'].includes(c.campaignStatus);
        const box = (n, l, cls = '') => `<div class="${cls}"><b>${Y().fmtNum(n)}</b><span>${l}</span></div>`;
        const scrollY = (view().querySelector('.cp-status') || {}).scrollTop;
        view().innerHTML = `<div class="tz-wrap cp-status">
            <div class="tz-head">
                <div class="tz-title"><button class="tz-back" data-s="back" title="חזרה"><i class="fas fa-arrow-right"></i></button><div><h3>${esc(tplName(t) || 'קמפיין')} <span class="cp-badge st-${scls}">${c.campaignStatus === 'RUNNING' ? '<i class="fas fa-circle cp-pulse"></i> ' : ''}${esc(sn)}</span></h3><small dir="ltr" class="cp-cid">${esc(sv.id)}</small></div></div>
                <div class="tz-head-actions">
                    ${live ? `<button class="am-btn" data-s="pause"><i class="fas ${c.paused || c.campaignStatus === 'PAUSED' ? 'fa-play' : 'fa-pause'}"></i><span>${c.paused || c.campaignStatus === 'PAUSED' ? 'המשך' : 'השהיה'}</span></button>
                    <button class="am-btn danger" data-s="stop"><i class="fas fa-stop"></i><span>עצירה</span></button>` : ''}
                    <button class="am-btn" data-s="report"><i class="fas fa-file-arrow-down"></i><span>דוח מלא</span></button>
                    <button class="am-btn" data-s="refresh" title="רענון"><i class="fas fa-rotate"></i></button>
                </div>
            </div>
            <div class="cp-progress"><div class="cp-prog big"><i style="width:${Math.min(100, pct)}%"></i></div><b>${pct}%</b></div>
            <div class="tz-stats cp-grid">
                ${box(total, 'סה"כ ברשימה')}${box(c.pendingEntries, 'ממתינים')}${box(c.activeEntries, 'בשיחה כעת', 'run')}${box(done, 'הושלמו', 'ok')}${box(failed, 'נכשלו', 'blk')}${box(c.redialEntries, 'לחיוג חוזר')}${box(blocked, 'חסומים')}
                ${+c.bridgedEntries || +c.totalBridged ? box(c.totalBridged || c.bridgedEntries, 'נותבו') : ''}
                ${box(c.totalDialed, 'סה"כ חיוגים')}${+c.totalIncoming ? box(c.totalIncoming, 'שיחות נכנסות') : ''}
                <div><b>${fmtDur(c.runTime)}</b><span>זמן ריצה</span></div><div><b>${Y().fmtNum(Math.round((+c.currentPrice || 0) * 10) / 10)}</b><span>יחידות עד כה</span></div>
            </div>
            ${live ? `<div class="cp-ctrl">
                <label>קווים מחייגים<input class="fm-input" dir="ltr" data-s="ch" value="${esc(c.maxActiveChannels ?? '')}"><button class="am-btn" data-s="setch">עדכון</button></label>
                ${t && t.yemotContext === 'BRIDGE' ? `<label>שיחות מנותבות<input class="fm-input" dir="ltr" data-s="bch" value="${esc(c.maxBridgedChannels ?? '')}"><button class="am-btn" data-s="setbch">עדכון</button></label>` : ''}
                <button class="am-btn" data-num="add"><i class="fas fa-user-plus"></i><span>הוספת מספרים</span></button>
                <button class="am-btn" data-num="block"><i class="fas fa-ban"></i><span>חסימת מספרים</span></button>
                <button class="am-btn" data-num="hangup"><i class="fas fa-phone-slash"></i><span>ניתוק שיחות</span></button>
            </div>` : ''}
            <div class="cp-info cp-meta"><div><i class="fas fa-id-card"></i> זיהוי <b dir="ltr">${esc(c.callerId || '—')}</b></div><div><i class="fas fa-user"></i> הופעל ע"י <b dir="ltr">${esc(c.who || '—')}</b></div><div><i class="fas fa-repeat"></i> ${c.redialPolicy === 'NONE' ? 'ללא חיוג חוזר' : `עד ${esc(c.maxDialAttempts)} נסיונות, ${esc(c.redialWait)} שנ' ביניהם`}</div></div>
            <h4 class="cp-h"><i class="fas fa-list"></i> פירוט המספרים</h4>
            <div class="tz-chips">${Object.entries(ENTRY_STATUS).map(([k, l]) => `<button class="tz-chip ${sv.filter === k ? 'active' : ''}" data-ef="${k}">${l}</button>`).join('')}</div>
            <div data-s="entries">${sv.filter ? (sv.entries ? entriesTable(sv.entries) : Y().loader('טוען...')) : '<div class="tz-note"><i class="fas fa-circle-info"></i> בחרו סטטוס כדי לראות את המספרים. בזמן ריצה התצוגה מתעדכנת אוטומטית.</div>'}</div>
        </div>`;
        if (scrollY) view().querySelector('.cp-status').scrollTop = scrollY;
        bindStatus();
    }

    function entriesTable(list) {
        if (!list.length) return '<div class="tz-empty small"><i class="fas fa-inbox"></i><b>אין מספרים בסטטוס הזה</b></div>';
        return `<div class="tz-toolbar"><span class="tz-total">${Y().fmtNum(list.length)} מספרים</span><button class="am-btn" data-s="ecsv"><i class="fas fa-file-csv"></i><span>ייצוא</span></button></div>
            <div class="tz-table-wrap"><table class="tz-table"><thead><tr><th>טלפון</th><th>שם</th><th>סטטוס</th><th>משך</th><th>שעה</th><th>נסיונות</th></tr></thead><tbody>
            ${list.slice(0, 2000).map(e => `<tr><td dir="ltr" class="tz-phone">${esc(e.phone)}</td><td>${esc(e.name || '')}</td><td><span class="cp-st ${ENTRY_CLS[String(e.entryStatus || '').toLowerCase()] || ''}">${esc(ENTRY_STATUS[String(e.entryStatus || '').toLowerCase()] || e.entryStatus || '')}</span></td><td>${e.duration ? fmtDur(e.duration / 1000) : ''}</td><td>${esc(String(e.startTime || '').replace('T', ' ').slice(0, 19))}</td><td>${(e.redials || []).length + (e.startTime ? 1 : 0) || ''}</td></tr>`).join('')}
            </tbody></table></div>`;
    }

    async function loadStatusEntries(filter, silent) {
        const sv = stView;
        sv.filter = filter;
        if (!silent) { sv.entries = null; renderStatus(); }
        try {
            const r = await Y().call('GetCampaignStatus', { campaignId: sv.id, entries: filter, range: '1:5000' });
            if (stView !== sv || sv.filter !== filter) return;
            sv.entries = r.entries || (r.campaign && r.campaign.entries) || [];
            const box = view().querySelector('[data-s=entries]');
            if (box) { box.innerHTML = entriesTable(sv.entries); bindEntriesCsv(); }
        } catch (e) { if (!silent) Y().toast(e.message, 'error'); }
    }
    function bindEntriesCsv() {
        const b = view().querySelector('[data-s=ecsv]');
        if (b) b.onclick = () => Y().download(`campaign-${stView.filter}.csv`, [['טלפון', 'שם', 'מידע נוסף', 'סטטוס', 'משך (שניות)', 'שעה', 'נסיונות חוזרים'], ...stView.entries.map(e => [e.phone, e.name || '', e.moreinfo || '', ENTRY_STATUS[String(e.entryStatus || '').toLowerCase()] || e.entryStatus, e.duration ? Math.round(e.duration / 1000) : '', e.startTime || '', (e.redials || []).length])]);
    }

    function bindStatus() {
        const v = view(), sv = stView;
        const q = s => v.querySelector(`[data-s=${s}]`);
        const action = (a, value) => Y().call('CampaignAction', { campaignId: sv.id, action: a, value });
        q('back').onclick = () => { stopPoll(); stView = null; st.tab = 'live'; show(); };
        q('refresh').onclick = () => Y().busy(q('refresh'), () => refreshStatus(false));
        q('report').onclick = () => Y().busy(q('report'), async () => {
            const res = await fetch(`${Y().API()}DownloadCampaignReport?token=${encodeURIComponent(Y().TOKEN())}&campaignId=${encodeURIComponent(sv.id)}`);
            const blob = await res.blob();
            if (!res.ok || /json/.test(blob.type)) {
                let msg = 'הדוח לא זמין';
                try { const j = JSON.parse(await blob.text()); msg = j.message || msg; } catch (e) { /* ignore */ }
                throw new Error(msg);
            }
            const cd = res.headers.get('content-disposition') || '';
            const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)/i);
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = m ? decodeURIComponent(m[1]) : `campaign-report-${sv.id}.${/csv/.test(blob.type) ? 'csv' : (/sheet|excel/.test(blob.type) ? 'xlsx' : 'html')}`;
            document.body.appendChild(a); a.click(); a.remove();
        });
        if (q('pause')) q('pause').onclick = () => Y().busy(q('pause'), async () => {
            const paused = sv.data.paused || sv.data.campaignStatus === 'PAUSED';
            await action('setPaused', paused ? 0 : 1);
            Y().toast(paused ? 'הקמפיין ממשיך' : 'הקמפיין הושהה');
            await refreshStatus(false);
        });
        if (q('stop')) q('stop').onclick = async () => {
            if (!await Y().confirm('לעצור את הקמפיין מיד? מספרים שעוד לא חויגו לא יקבלו שיחה.', 'עצור קמפיין', true)) return;
            Y().busy(q('stop'), async () => { await action('stop'); Y().toast('הקמפיין נעצר'); await refreshStatus(false); });
        };
        const setNum = (btn, inp, a, label) => { if (q(btn)) q(btn).onclick = () => Y().busy(q(btn), async () => { const n = q(inp).value.trim(); if (!/^\d+$/.test(n)) throw new Error('יש להזין מספר'); await action(a, n); Y().toast(label + ' עודכן ל-' + n); }); };
        setNum('setch', 'ch', 'setMaxActiveChannels', 'מספר הקווים');
        setNum('setbch', 'bch', 'setMaxBridgedChannels', 'מספר השיחות המנותבות');
        v.querySelectorAll('[data-num]').forEach(b => b.onclick = async () => {
            const a = b.dataset.num;
            const titles = { add: ['הוספת מספרים לקמפיין', 'יחויגו כחלק מהקמפיין הפעיל'], block: ['חסימת מספרים בקמפיין', 'לא יחויגו יותר בקמפיין הזה'], hangup: ['ניתוק שיחות', 'שיחות פעילות למספרים האלה ינותקו מיד'] };
            const r = await Y().dialog({ title: titles[a][0], icon: 'fa-list', okText: 'ביצוע', message: titles[a][1], fields: [{ id: 'p', type: 'textarea', label: 'מספרים (בכל שורה מספר, אפשר מספר,שם)', ltr: true }] });
            if (!r) return;
            const p = parsePhones(r.p);
            if (!p.phones.length) return Y().toast('לא הוזנו מספרים', 'error');
            try {
                const res = await action(a, a === 'add' ? p.value : p.phones.join(':'));
                const data = res.data || [];
                const cnt = {}; data.forEach(d => { cnt[d.action] = (cnt[d.action] || 0) + 1; });
                const L = { add: 'נוספו', addblocked: 'נוספו כחסומים', block: 'נחסמו', unblock: 'שוחררו', hangup: 'נותקו', failed: 'סומנו כנכשלו' };
                Y().toast(Object.keys(cnt).length ? Object.entries(cnt).map(([k, n]) => `${n} ${L[k] || k}`).join(' · ') : 'בוצע');
                refreshStatus(false);
            } catch (e) { Y().toast(e.message, 'error'); }
        });
        v.querySelectorAll('[data-ef]').forEach(b => b.onclick = () => loadStatusEntries(b.dataset.ef));
        bindEntriesCsv();
    }

    // =================================================================
    //  מתוזמנים
    // =================================================================
    let schedType = 'PENDING';
    async function showSched() {
        const types = [['PENDING', 'ממתינים לביצוע'], ['SUCCESSFUL', 'בוצעו'], ['FAILED', 'נכשלו']];
        view().innerHTML = shell(`<div class="tz-toolbar"><div class="tz-chips">${types.map(([k, l]) => `<button class="tz-chip ${schedType === k ? 'active' : ''}" data-st="${k}">${l}</button>`).join('')}</div>
            <button class="am-btn primary" data-sc="new"><i class="fas fa-clock"></i><span>תזמון חדש</span></button></div><div data-sc="list">${Y().loader('טוען...')}</div>`);
        bindShell();
        const v = view();
        v.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { schedType = b.dataset.st; showSched(); });
        v.querySelector('[data-sc=new]').onclick = () => runDialog(null, 'schedule');
        let list = [];
        try { list = (await Y().call('GetScheduledCampaigns', { type: schedType, order: schedType === 'PENDING' ? 'asc' : 'desc', limit: 200 })).scheduledCampaigns || []; }
        catch (e) { const l = v.querySelector('[data-sc=list]'); if (l) l.innerHTML = `<div class="tz-empty small error"><i class="fas fa-triangle-exclamation"></i><b>${esc(e.message)}</b></div>`; return; }
        const box = v.querySelector('[data-sc=list]');
        if (!box || st.tab !== 'sched') return;
        const fmt = s => String(s || '').replace('T', ' ').slice(0, 16);
        box.innerHTML = list.length ? `<div class="tz-table-wrap"><table class="tz-table"><thead><tr><th>מועד הפעלה</th><th>תבנית</th><th>נוצר</th><th>מצב</th><th></th></tr></thead><tbody>
            ${list.map(s => `<tr><td><b>${esc(fmt(s.startTime))}</b></td><td>${esc(s.templateDescription || tplName(tplById(s.templateId)) || s.templateId)}</td><td>${esc(fmt(s.createTime))}</td>
                <td>${s.pending ? '<span class="cp-st wait"><i class="fas fa-hourglass-half"></i> ממתין</span>' : (s.error ? `<span class="cp-st bad" title="${esc(s.errorMsg || '')}"><i class="fas fa-circle-xmark"></i> נכשל${s.errorMsg ? ': ' + esc(s.errorMsg) : ''}</span>` : '<span class="cp-st ok"><i class="fas fa-circle-check"></i> בוצע</span>')}</td>
                <td class="nm-row-act">${s.pending ? `<button class="am-btn danger" data-del="${esc(s.schedId)}"><i class="fas fa-trash"></i><span>ביטול</span></button>` : ''}${s.campaignId ? `<button class="am-btn" data-open="${esc(s.campaignId)}"><i class="fas fa-chart-simple"></i><span>דוח</span></button>` : ''}</td></tr>`).join('')}
            </tbody></table></div>` : `<div class="tz-empty small"><i class="fas fa-calendar-xmark"></i><b>${schedType === 'PENDING' ? 'אין קמפיינים מתוזמנים' : 'אין קמפיינים להצגה'}</b></div>`;
        box.querySelectorAll('[data-open]').forEach(b => b.onclick = () => showStatus(b.dataset.open));
        if (schedType === 'PENDING') {
            const tz = document.createElement('div');
            tz.className = 'tzs-camp';
            tz.innerHTML = '<h4 class="tzs-title"><i class="fas fa-bell"></i> צינתוקים מתוזמנים</h4><div data-tzs-list></div>';
            box.appendChild(tz);
            window.ytmTzSched.manage(tz.querySelector('[data-tzs-list]'), { onlyTzintuk: true });
        }
        box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
            if (!await Y().confirm('לבטל את הקמפיין המתוזמן?', 'ביטול התזמון', true)) return;
            Y().busy(b, async () => { await Y().call('DeleteScheduledCampaign', { schedId: b.dataset.del }); Y().toast('התזמון בוטל'); showSched(); });
        });
    }

    window.ytmCampaignsShow = function () {
        const tok = Y().TOKEN();
        if (!tok) { view().innerHTML = Y().loader('ממתין לחיבור למערכת...'); setTimeout(() => { if (Y().TOKEN()) window.ytmCampaignsShow(); }, 800); return; }
        if (st.token !== tok) { stopPoll(); st = fresh(); st.token = tok; stView = null; show(); return; }
        // חזרה ללשונית: חידוש המעקב החי אם היה פתוח
        if (stView && view().querySelector('.cp-status')) refreshStatus(false);
        else if (st.tab === 'live' && view().querySelector('.cp-track')) showLive();
    };
})();
