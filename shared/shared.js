// 五個工具共用的小工具（一般 script，掛在 window.MSShared；Node 下用 module.exports）。
// 引用：<script src="/monster-strike-toolbox/shared/shared.js"></script>
(function (root) {
    'use strict';

    // =====================================================
    // Firestore 路徑（回傳陣列，用法：doc(db, ...PATHS.sharedEvents)）
    // =====================================================
    const DEFAULT_APP_ID = 'default-app-id';   // 各工具在沒有 __app_id 時的預設值

    const PATHS = {
        DEFAULT_APP_ID,
        SHARED_COLLECTION: 'shared',
        ADMINS_COLLECTION: 'admins',

        // shared/events：活動清單（所有人可讀、管理員可寫）— gacha、gacha-data
        sharedEvents: ['shared', 'events'],
        // shared/roster：管理員對角色名冊的修改（爬蟲每天寫回 characters.json）— gacha-data
        sharedRoster: ['shared', 'roster'],
        // shared/characters：角色名稱修正（所有人可讀、管理員可寫）— gacha、fruit、gacha-data
        sharedCharacters: ['shared', 'characters'],

        // admins/{uid}：文件存在即為管理員 — gacha、gacha-data
        admin: (uid) => ['admins', uid],

        // artifacts/{appId}/users/{uid}/{collection}/{docId}：使用者個人資料的共同前綴
        userDoc: (appId, uid, collection, docId) =>
            ['artifacts', appId || DEFAULT_APP_ID, 'users', uid, collection, docId],

        // data/gacha_records：抽卡紀錄 — gacha（讀寫）、fruit 與 gacha-data「我的角色」（改角色名時一起改，其他只讀）
        gachaRecords: (appId, uid) => PATHS.userDoc(appId, uid, 'data', 'gacha_records'),

        // fruit_data/fruit_assign[_{slot}]：果實分配存檔，slot 為 'default' 時沒有後綴 — fruit
        fruitSave: (appId, uid, slot) =>
            PATHS.userDoc(appId, uid, 'fruit_data', !slot || slot === 'default' ? 'fruit_assign' : `fruit_assign_${slot}`),
        // fruit_data/fruit_slots：果實分配的存檔清單（各裝置共用）— fruit
        fruitSlotList: (appId, uid) => PATHS.userDoc(appId, uid, 'fruit_data', 'fruit_slots'),

        // bond_data/bond_tracker：羈絆追蹤 — bond
        bondTracker: (appId, uid) => PATHS.userDoc(appId, uid, 'bond_data', 'bond_tracker'),

        ownedAccounts: (appId, uid) => PATHS.userDoc(appId, uid, 'owned_data', 'owned_accounts'),
        ownedUnits: (appId, uid, accountId) => PATHS.userDoc(appId, uid, 'owned_data', `owned_units_${accountId}`),
    };

    // =====================================================
    // waitFor：輪詢直到 check() 為真或逾時
    // 先立刻檢查一次（已就緒就不等）；check 丟錯視為還沒好。
    // =====================================================
    function waitFor(check, { interval = 100, timeout = 5000 } = {}) {
        const safeCheck = () => { try { return !!check(); } catch (e) { return false; } };
        return new Promise((resolve) => {
            const deadline = Date.now() + timeout;
            const tick = () => {
                if (safeCheck()) return resolve(true);
                if (Date.now() >= deadline) return resolve(false);
                setTimeout(tick, interval);
            };
            tick();
        });
    }

    // =====================================================
    // 懸浮工具箱選單
    // =====================================================
    const TOOLS_URL = '/monster-strike-toolbox/tools.js';
    const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
    }

    // 只收有名稱、且網址為 https 的項目
    function filterValidTools(tools) {
        return (Array.isArray(tools) ? tools : []).filter((t) => t && typeof t.name === 'string' && t.name
            && typeof t.url === 'string' && /^https:\/\//.test(t.url));
    }

    // 附屬工具（有 parent 且主工具在清單裡）排到主工具正後方並標記 __sub；
    // parent 不存在就維持原位、當一般項目。回傳新陣列，不改動原資料
    function orderSubTools(valid) {
        const ids = new Set(valid.map((t) => t.id));
        const isSub = (t) => !!t.parent && t.parent !== t.id && ids.has(t.parent);
        const out = [];
        valid.forEach((t) => {
            if (isSub(t)) return;
            out.push(t);
            valid.filter((s) => isSub(s) && s.parent === t.id).forEach((s) => out.push(Object.assign({}, s, { __sub: true })));
        });
        return out;
    }

    // 純函式：依工具清單產生連結 HTML（不含 .toolbox-home）。
    // options.toolId       現行工具 id
    // options.itemClass    連結 class，預設 'toolbox-item'
    // options.currentLabel 現行工具名稱後綴，預設 ' (現行)'
    // options.fallbackTool 清單裡沒有現行工具時補在最後的 { id, name, url, emoji }
    // 回傳 { html, hasCurrent }：hasCurrent 表示 html 裡已含現行工具
    function buildToolboxMenuHtml(tools, options = {}) {
        const itemClass = options.itemClass || 'toolbox-item';
        const currentLabel = options.currentLabel !== undefined
            ? options.currentLabel : ' (現行)';
        const valid = orderSubTools(filterValidTools(tools));
        let hasCurrent = valid.some((t) => t.id === options.toolId);
        if (valid.length && !hasCurrent && options.fallbackTool) {
            valid.push(options.fallbackTool);
            hasCurrent = true;
        }

        const html = valid.map((t) => {
            const active = t.id === options.toolId;
            const subClass = t.__sub ? ' toolbox-sub' : '';
            const emoji = typeof t.emoji === 'string' && t.emoji ? t.emoji + ' ' : '';
            const icon = options.useIcons && /^bi-[a-z0-9-]+$/.test(t.icon) ? `<i class="bi ${t.icon}" aria-hidden="true"></i> ` : '';
            const label = (icon || escapeHtml(emoji)) + escapeHtml(t.name + (active ? currentLabel : ''));
            return `<a href="${escapeHtml(t.url)}" class="${itemClass}${subClass}${active ? ' active' : ''}">${label}</a>`;
        }).join('');
        return { html, hasCurrent };
    }

    // 重建選單內容：保留 .toolbox-home；清單沒有現行工具又沒給 fallbackTool 時，
    // 保留原本 HTML 裡的現行項目（.active）補在最後。回傳是否有重建。
    function renderToolboxMenu(list, tools, options = {}) {
        if (!list) return false;
        const opts = Object.assign({}, options);
        opts.useIcons = !!list.closest?.('.ms-compact');
        const { html, hasCurrent } = buildToolboxMenuHtml(tools, opts);
        if (!html) return false;
        const home = list.querySelector('.toolbox-home');
        const keepActive = !hasCurrent ? list.querySelector('.active') : null;
        const themeSwitch = list.querySelector('.ms-theme-switch');   // 外觀切換留在最下面
        list.innerHTML = (home ? home.outerHTML : '') + html + (keepActive ? keepActive.outerHTML : '')
            + (themeSwitch ? themeSwitch.outerHTML : '');
        if (themeSwitch && root && root.MSShared) root.MSShared.applyTheme(root.MSShared.getThemePref());
        return true;
    }

    // 動態載入工具箱的 tools.js（window.MS_TOOLS）後重建選單，不擋住頁面啟動。
    // 讀不到或格式不對就保留 HTML 裡寫死的連結並 console.warn。
    // options 另有：toolsUrl（預設 TOOLS_URL）、listSelector
    function loadToolboxMenu(toolId, options = {}) {
        const doc = root && root.document;
        if (!doc) return;
        const script = doc.createElement('script');
        script.src = options.toolsUrl || TOOLS_URL;
        script.async = true;
        script.onload = () => {
            const list = doc.querySelector(options.listSelector || '.toolbox-items-list');
            if (!renderToolboxMenu(list, root.MS_TOOLS, Object.assign({}, options, { toolId }))) {
                console.warn('[TOOLBOX] 工具清單格式不對或找不到選單，使用內建連結');
            }
        };
        script.onerror = () => console.warn('[TOOLBOX] 讀不到工具箱的 tools.js，使用內建連結');
        doc.head.appendChild(script);
    }

    // =====================================================
    // 懸浮工具箱開關：點按鈕開／關、點選單外或按 Esc 關閉，按鈕帶 aria-expanded。
    // 綁過的外框會標 data-toolbox-bound，各工具 HTML 的備援看到就不再重綁。
    // 載入時自動執行一次；回傳是否有綁定。
    // =====================================================
    const FLOAT_WRAPPER = '.ms-float .toolbox-menu-wrapper';
    const FLOAT_BUTTON = '.toolbox-main-btn';
    const FLOAT_LIST = '.toolbox-items-list';

    function initToolboxFloat(doc) {
        doc = doc || (root && root.document);
        if (!doc || !doc.querySelector) return false;
        const wrap = doc.querySelector(FLOAT_WRAPPER);
        if (!wrap || wrap.getAttribute('data-toolbox-bound')) return false;
        const btn = wrap.querySelector(FLOAT_BUTTON);
        const list = wrap.querySelector(FLOAT_LIST);
        if (!btn || !list) return false;
        wrap.setAttribute('data-toolbox-bound', 'shared');
        if (!list.id) list.id = 'ms-toolbox-list';
        btn.setAttribute('aria-haspopup', 'true');
        btn.setAttribute('aria-controls', list.id);
        const isOpen = () => wrap.classList.contains('is-open');
        const setOpen = (open) => {
            wrap.classList.toggle('is-open', open);
            btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        };
        setOpen(isOpen());
        btn.addEventListener('click', () => setOpen(!isOpen()));
        // 用 pointerdown：iPhone 點沒有按鈕的空白處不一定會觸發 click
        doc.addEventListener('pointerdown', (e) => {
            if (isOpen() && !wrap.contains(e.target)) setOpen(false);
        });
        doc.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && isOpen()) { setOpen(false); btn.focus(); }
        });
        return true;
    }

    // =====================================================
    // 外觀：深色／淺色／跟隨系統（5 個工具共用，存在 localStorage 'ms.shared.theme'）
    // 值為純字串 'light'／'dark'；跟隨系統就刪掉這個 key。
    // 套用方式：html[data-theme="light"|"dark"]，跟隨系統就移除屬性（theme.css 自己看系統設定）。
    // 為了開頁不閃，各工具 <head> 在 theme.css 前有一行內聯碼先套用；這裡負責切換按鈕。
    // =====================================================
    const THEME_KEY = 'ms.shared.theme';
    const THEME_OPTIONS = [
        { value: 'light', icon: 'bi-sun', label: '淺色', title: '淺色' },
        { value: 'dark', icon: 'bi-moon', label: '深色', title: '深色' },
        { value: 'system', icon: 'bi-circle-half', label: '系統', title: '跟隨系統' },
    ];

    function normalizeTheme(value) {
        return value === 'light' || value === 'dark' ? value : 'system';
    }

    function getThemePref(storage) {
        try { return normalizeTheme((storage || root.localStorage).getItem(THEME_KEY)); } catch (e) { return 'system'; }
    }

    function applyTheme(pref, doc) {
        doc = doc || (root && root.document);
        if (!doc) return;
        const value = normalizeTheme(pref);
        if (value === 'system') doc.documentElement.removeAttribute('data-theme');
        else doc.documentElement.setAttribute('data-theme', value);
        doc.querySelectorAll('.ms-theme-switch [data-theme-value]').forEach((b) => {
            b.setAttribute('aria-pressed', b.getAttribute('data-theme-value') === value ? 'true' : 'false');
        });
    }

    function setThemePref(pref, storage, doc) {
        const value = normalizeTheme(pref);
        try {
            const s = storage || root.localStorage;
            if (value === 'system') s.removeItem(THEME_KEY); else s.setItem(THEME_KEY, value);
        } catch (e) { /* 無痕或停用儲存：只套用這一頁 */ }
        applyTheme(value, doc);
        return value;
    }

    // 外觀切換按鈕組的 HTML（放在懸浮工具箱選單最下面）
    function buildThemeSwitchHtml() {
        return '<div class="ms-theme-switch" role="group" aria-label="外觀">'
            + THEME_OPTIONS.map((o) => `<button type="button" data-theme-value="${o.value}" title="${o.title}" aria-pressed="false"><i class="bi ${o.icon}" aria-hidden="true"></i> ${o.label}</button>`).join('')
            + '</div>';
    }

    // 在懸浮工具箱選單補上外觀切換（已有就不重複），並套用目前設定。回傳是否有放上去。
    function initThemeSwitch(doc) {
        doc = doc || (root && root.document);
        if (!doc || !doc.querySelector) return false;
        const list = doc.querySelector('.ms-float .toolbox-items-list');
        if (!list) return false;
        if (!list.querySelector('.ms-theme-switch')) list.insertAdjacentHTML('beforeend', buildThemeSwitchHtml());
        if (!list.getAttribute('data-theme-bound')) {
            list.setAttribute('data-theme-bound', '1');
            list.addEventListener('click', (e) => {
                const b = e.target && e.target.closest && e.target.closest('.ms-theme-switch [data-theme-value]');
                if (b) setThemePref(b.getAttribute('data-theme-value'));
            });
        }
        applyTheme(getThemePref());
        return true;
    }

    // =====================================================
    // 公用資料（活動清單、名稱修正、名冊修改）：一般人讀 gacha-data 每天發布三次的檔案，沒變就不重新下載，
    // 不用每次開頁都吃 Firestore 的流量。管理員改完要立刻看到，所以在確認過是管理員的裝置上直接讀雲端。
    // 會改到使用者紀錄的（抽卡、果實的角色改名）不能用這個，要直接讀雲端：檔案可能還留著已取消的修正。
    // 其中一邊讀不到就改讀另一邊；兩邊都讀不到才拋錯。文件不存在時回傳 null。
    // =====================================================
    const SHARED_FILE_URL = '/monster-strike-gacha-data/live/';
    const LIVE_KEY = 'ms.shared.liveShared';
    function readsLiveShared(win = root) {
        try { return win.localStorage.getItem(LIVE_KEY) === '1'; } catch (e) { return false; }
    }
    // 確認管理員身分後呼叫；剛變成「直接讀雲端」時回傳 true，這一頁先前讀的可能是檔案，要重讀
    function setLiveShared(admin, win = root) {
        const before = readsLiveShared(win);
        try { admin ? win.localStorage.setItem(LIVE_KEY, '1') : win.localStorage.removeItem(LIVE_KEY); } catch (e) { return false; }
        return !before && readsLiveShared(win);
    }
    // name：events／characters／roster；readCloud()：從 Firestore 讀同一份，回傳文件內容或 null
    async function loadSharedDoc(name, readCloud, { live = readsLiveShared(), fetchFile = (url) => fetch(url, { cache: 'no-cache' }) } = {}) {
        const readFile = async () => {
            const res = await fetchFile(`${SHARED_FILE_URL}${name}.json`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
        };
        const [first, second] = live ? [readCloud, readFile] : [readFile, readCloud];
        try { return await first(); } catch (error) {
            console.warn(`[SHARED] ${name} 改讀${live ? '發布的檔案' : '雲端'}`, error);
            return second();
        }
    }

    // =====================================================
    // 登入與登出：五個工具共用同一套做法與說法。
    // sdk：{ auth, GoogleAuthProvider, signInWithPopup, signOut }（Firebase 的函式，呼叫端傳入）
    // 成功或使用者自己關掉視窗回傳 null；失敗回傳給使用者看的說明，由呼叫端決定怎麼顯示。
    // =====================================================
    function loginErrorMessage(error) {
        switch (error && error.code) {
            case 'auth/popup-closed-by-user':
            case 'auth/cancelled-popup-request':
                return null;   // 使用者自己關掉視窗
            case 'auth/popup-blocked':
                return '登入視窗被瀏覽器擋下了，請允許此網站開啟彈出視窗後再試一次。';
            case 'auth/network-request-failed':
                return '登入失敗：網路連不上，請確認網路後再試一次。';
            default:
                return `登入失敗，請稍後再試。（錯誤代碼：${(error && error.code) || 'unknown'}）`;
        }
    }

    async function signInWithGoogle({ auth, GoogleAuthProvider, signInWithPopup }) {
        try {
            const provider = new GoogleAuthProvider();
            provider.setCustomParameters?.({ prompt: 'select_account' });   // 有多個 Google 帳號時一定讓使用者選
            await signInWithPopup(auth, provider);
            return null;
        } catch (error) {
            console.error('登入失敗', error);
            return loginErrorMessage(error);
        }
    }

    async function signOutOfGoogle({ auth, signOut }) {
        try {
            await signOut(auth);
            return null;
        } catch (error) {
            console.error('登出失敗', error);
            return `登出失敗，請稍後再試，資料沒有更動。（錯誤代碼：${(error && error.code) || 'unknown'}）`;
        }
    }

    // =====================================================
    // 登入服務晚到：頁面逾時後已照「離線」開好，之後才載入完成時呼叫。
    // 這一頁還沒操作過 → 自動重新整理一次，走平常的登入流程；
    // 操作過，或 5 分鐘內才重新整理過 → 不動畫面，只呼叫 onBlocked 讓工具提示使用者自己重新整理。
    // 不在背景直接接回雲端：使用者可能正在編輯，中途換掉資料會弄丟修改。
    // =====================================================
    const LATE_RELOAD_KEY = 'ms.shared.lateReload';
    const LATE_RELOAD_GAP_MS = 5 * 60 * 1000;
    const LATE_TEXT = '登入服務已連上，重新整理頁面就會載入雲端資料';
    let pageTouched = false;

    let lateMode = false;   // 這一頁已放棄等登入服務、改用本機資料：之後登入成功畫面也不會自己換
    async function recoverLateLogin(check, onBlocked, { timeout = 120000, win = root, touched = () => pageTouched } = {}) {
        lateMode = true;
        if (!(await waitFor(check, { interval: 500, timeout }))) return 'timeout';
        let recent = true;   // 儲存被停用時記不住有沒有重新整理過：不自動重新整理，避免一直重來
        try {
            recent = Date.now() - Number(win.sessionStorage.getItem(LATE_RELOAD_KEY) || 0) < LATE_RELOAD_GAP_MS;
            if (!recent && !touched()) win.sessionStorage.setItem(LATE_RELOAD_KEY, String(Date.now()));
        } catch (e) { recent = true; }
        if (recent || touched()) { onBlocked(LATE_TEXT); return 'blocked'; }
        win.location.reload();
        return 'reload';
    }

    // =====================================================
    // 登入按鈕：登入服務還沒載入也能按，先說明在等，好了接著登入；一直沒載入就說明怎麼辦。
    // sdk()：回傳 { auth, GoogleAuthProvider, signInWithPopup }，還沒載入時 auth 是空的。
    // 登入成功後由各頁自己的 onAuthStateChanged 換畫面；已改用本機資料的頁面沒有在聽，重新整理走平常流程。
    // saved()：這台裝置存得下修改嗎？存不下就不自動重新整理，否則還沒存的會不見。
    // =====================================================
    const LOGIN_TEXT = {
        waiting: '登入服務載入中，請稍候…',
        again: '登入服務好了，請再按一次登入。',
        unavailable: '登入服務沒有回應，請確認網路後重新整理頁面再登入。',
        unsaved: '已登入，但這台裝置存不下修改。請先下載備份，再重新整理頁面載入雲端資料。',
    };
    function bindLogin({ button, sdk, onWaiting, onError, saved = () => true, timeout = 35000, silence = 10000,
        reload = () => root.location.reload(), late = () => lateMode, canPopup = () => !!root.navigator.userActivation?.isActive }) {
        let waiting = false;
        const ready = () => { const s = sdk(); return !!(s && s.auth && s.GoogleAuthProvider && s.signInWithPopup); };
        const showCloud = () => { if (late()) { if (saved()) reload(); else onError(LOGIN_TEXT.unsaved); } };
        // 等到可以開登入視窗回傳 true；離按下太久瀏覽器會擋視窗，改請使用者再按一次
        async function waitUntilReady() {
            onWaiting(LOGIN_TEXT.waiting);
            if (!(await waitFor(ready, { interval: 100, timeout }))) { onError(LOGIN_TEXT.unavailable); return false; }
            // 等第一次回報，才知道是不是本來就登入；服務載入了卻不回報時不一直等
            const { auth } = sdk();
            await Promise.race([auth.authStateReady?.(), new Promise((resolve) => setTimeout(resolve, silence))]);
            if (auth.currentUser) { showCloud(); return false; }
            if (!canPopup()) { onWaiting(LOGIN_TEXT.again); return false; }
            return true;
        }
        async function login() {
            if (waiting) return;
            if (!ready()) {
                waiting = true;
                try { if (!(await waitUntilReady())) return; } finally { waiting = false; }
            }
            const { auth, GoogleAuthProvider, signInWithPopup } = sdk();
            let done = false;   // 使用者自己關掉視窗也不算錯誤，所以另外記有沒有真的登入
            const failed = await signInWithGoogle({ auth, GoogleAuthProvider,
                signInWithPopup: async (...args) => { const result = await signInWithPopup(...args); done = true; return result; } });
            if (failed) onError(failed);
            else if (done) showCloud();
        }
        button.addEventListener('click', login);
        return login;
    }

    // =====================================================
    // 先用後登入：這台有登入前的資料、雲端也有資料時問要怎麼處理。一定要選一個，按 Esc 不會關掉。
    // local／cloud：{ count: '12 筆紀錄', note: '最近 2026-12-20' }；first／second：{ value, label, note }
    // 回傳選到的 value；登入狀態變了、被 cancelLocalDataAsk 收掉時回傳 null (什麼都不要做)。備份由呼叫端在選完後下載
    // =====================================================
    let cancelAsk = null;
    const cancelLocalDataAsk = () => cancelAsk?.();
    function askLocalData({ local, cloud, first, second, footnote = '' }, doc = root.document) {
        const el = (tag, className, text) => {
            const node = doc.createElement(tag);
            if (className) node.className = className;
            if (text) node.textContent = text;
            return node;
        };
        const dialog = el('dialog', 'ms-login-ask');
        dialog.setAttribute('aria-labelledby', 'ms-login-ask-title');
        const title = el('h2', '', '這台裝置有登入前的資料');
        title.id = 'ms-login-ask-title';
        const sides = el('div', 'ms-login-ask-sides');
        [['這台裝置', local], ['雲端', cloud]].forEach(([name, side]) => {
            const box = el('div', 'ms-login-ask-side');
            box.append(el('span', 'ms-login-ask-name', name), el('strong', '', side.count));
            if (side.note) box.append(el('span', 'ms-login-ask-name', side.note));
            sides.append(box);
        });
        dialog.append(title, el('p', '', '你登入的帳號在雲端也有資料，要怎麼處理？'), sides);
        cancelLocalDataAsk();
        return new Promise((resolve) => {
            let picked = null, cancelled = false;
            const cancel = cancelAsk = () => { cancelled = true; dialog.close(); };
            [first, second].forEach((choice, index) => {
                const button = el('button', 'ms-btn ms-login-ask-choice' + (index ? '' : ' ms-btn-primary'));
                button.type = 'button';
                button.append(el('strong', '', choice.label), el('span', '', choice.note));
                button.addEventListener('click', () => { picked = choice.value; dialog.close(); });
                dialog.append(button);
            });
            dialog.append(el('p', 'ms-login-ask-foot', '不管選哪個，都會先下載備份檔。' + footnote));
            dialog.addEventListener('cancel', (event) => event.preventDefault());
            // 瀏覽器連按兩次 Esc 會硬關：沒選就再打開
            dialog.addEventListener('close', () => {
                if (picked === null && !cancelled) return dialog.showModal();
                if (cancelAsk === cancel) cancelAsk = null;
                dialog.remove();
                resolve(picked);
            });
            doc.body.append(dialog);
            dialog.showModal();
        });
    }

    if (root && root.document) {
        ['click', 'input', 'keydown'].forEach((type) => root.addEventListener(type, () => { pageTouched = true; }, { capture: true, once: true }));
        const boot = () => { initToolboxFloat(); initThemeSwitch(); };
        if (root.document.readyState === 'loading') {
            root.document.addEventListener('DOMContentLoaded', boot);
        } else {
            boot();
        }
        // 別的分頁改了外觀，這一頁跟著換
        root.addEventListener('storage', (e) => { if (e.key === THEME_KEY) applyTheme(e.newValue); });
    }

    const api = {
        PATHS, waitFor, readsLiveShared, setLiveShared, loadSharedDoc, recoverLateLogin, loginErrorMessage, signInWithGoogle, signOutOfGoogle, bindLogin, askLocalData, cancelLocalDataAsk, TOOLS_URL, escapeHtml,
        filterValidTools, buildToolboxMenuHtml, renderToolboxMenu, loadToolboxMenu,
        initToolboxFloat,
        THEME_KEY, normalizeTheme, getThemePref, applyTheme, setThemePref, buildThemeSwitchHtml, initThemeSwitch,
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.MSShared = api;
})(typeof window !== 'undefined' ? window : undefined);
