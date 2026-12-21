// =====================================================================
//  כתובת שמשקפת את המקום באתר, כדי שרענון (או שליחת קישור) יחזיר לאותו מקום
//    #/<מספר מערכת>/files/<נתיב התיקייה>    סייר הקבצים
//    #/<מספר מערכת>/conf                    חדר ועידה
//    #/<מספר מערכת>/tzintuk                 צינתוקים
//    #/<מספר מערכת>/numbers                 מספרי גישה
//    #/<מספר מערכת>/campaigns               קמפיינים
//  כפתורי "אחורה" ו"קדימה" בדפדפן עוברים בין התיקיות.
// =====================================================================
(function () {
    'use strict';

    function parse(hash) {
        const parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map(p => {
            try { return decodeURIComponent(p); } catch (e) { return p; }
        });
        if (!parts.length) return null;
        const r = { system: parts[0], tab: 'fm', path: '/' };
        if (parts[1] === 'conf') r.tab = 'conf';
        else if (parts[1] === 'tzintuk') r.tab = 'tz';
        else if (parts[1] === 'numbers') r.tab = 'num';
        else if (parts[1] === 'campaigns') r.tab = 'camp';
        else if (parts[1] === 'files') r.path = '/' + parts.slice(2).join('/');
        return r;
    }

    function build(system, tab, path) {
        if (!system) return '';
        const enc = s => encodeURIComponent(s).replace(/%40/g, '@');
        if (tab === 'conf') return `#/${enc(system)}/conf`;
        if (tab === 'tz') return `#/${enc(system)}/tzintuk`;
        if (tab === 'num') return `#/${enc(system)}/numbers`;
        if (tab === 'camp') return `#/${enc(system)}/campaigns`;
        const segs = String(path || '/').split('/').filter(Boolean).map(enc);
        return `#/${enc(system)}/files${segs.length ? '/' + segs.join('/') : ''}`;
    }

    // המקום המבוקש בטעינת הדף
    window.ytmRoute = parse(location.hash);

    let currentTab = 'fm';
    let restoring = false;

    function currentSystem() {
        const c = window.accounts && window.accounts.current && window.accounts.current();
        return c ? c.id : null;
    }

    function write(push) {
        const sys = currentSystem();
        if (!sys) return;
        const path = (typeof FM_CONFIG !== 'undefined' && FM_CONFIG.currentPath) || '/';
        const h = build(sys, currentTab, path);
        if (h === location.hash) return;
        const url = location.pathname + location.search + h;
        if (push && !restoring) history.pushState(null, '', url); else history.replaceState(null, '', url);
    }

    // נקרא מ-logic_accounts.js כשעוברים מערכת (לפני טעינה מחדש)
    window.ytmRouteSetSystem = function (system) {
        const r = parse(location.hash);
        const same = r && r.system === system;
        history.replaceState(null, '', location.pathname + location.search + build(system, same ? r.tab : 'fm', same ? r.path : '/'));
        window.ytmRoute = parse(location.hash);
    };

    // סייר הקבצים: נכנסים לתיקייה מהכתובת במקום לשורש
    const origInit = window.initFileManager;
    if (origInit) {
        window.initFileManager = async function (token) {
            const r = window.ytmRoute;
            const sys = currentSystem();
            if (r && (!sys || r.system === sys) && (r.path !== '/' || r.tab !== 'fm')) {
                if (!token) return;
                FM_CONFIG.token = token;
                if (typeof loadTranslationsFile === 'function') await loadTranslationsFile();
                restoring = true;
                loadDirectory(r.path);
                restoring = false;
                if (r.tab !== 'fm' && window.switchDashboardTab) window.switchDashboardTab(r.tab);
                return;
            }
            return origInit(token);
        };
    }

    const origLoad = window.loadDirectory;
    if (origLoad) {
        window.loadDirectory = function (path) {
            const before = typeof FM_CONFIG !== 'undefined' ? FM_CONFIG.currentPath : null;
            const r = origLoad.apply(this, arguments);
            write(before !== path);
            return r;
        };
    }

    const origTab = window.switchDashboardTab;
    if (origTab) {
        window.switchDashboardTab = function (tab) {
            currentTab = ['conf', 'tz', 'num', 'camp'].includes(tab) ? tab : 'fm';
            const r = origTab.apply(this, arguments);
            write(true);
            return r;
        };
    }

    window.addEventListener('popstate', () => {
        const r = parse(location.hash);
        if (!r) return;
        const sys = currentSystem();
        if (sys && r.system !== sys) { location.reload(); return; }
        restoring = true;
        if (r.tab !== 'fm') {
            if (currentTab !== r.tab && window.switchDashboardTab) window.switchDashboardTab(r.tab);
        } else {
            if (currentTab !== 'fm' && window.switchDashboardTab) window.switchDashboardTab('fm');
            if (typeof FM_CONFIG !== 'undefined' && FM_CONFIG.token && FM_CONFIG.currentPath !== r.path) loadDirectory(r.path);
        }
        restoring = false;
    });

    window.addEventListener('hashchange', () => {
        // קישור שהודבק ידנית למערכת אחרת
        const r = parse(location.hash);
        const sys = currentSystem();
        if (r && sys && r.system !== sys) location.reload();
    });
})();
