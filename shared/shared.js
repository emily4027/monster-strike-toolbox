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
    // 固定頂列（.page-bar-fixed）：捲動後加 is-stuck（外觀在 theme.css）；
    // 捲到下面時按「怎麼用」，說明在頁面上方看不到，所以帶過去（已經展開的不收起來）。
    // data-account-source="選單 id"：原本的帳號選單捲出上緣後，在列上顯示目前帳號（initBarAccount）。
    // =====================================================
    function initFixedBar(doc) {
        doc = doc || (root && root.document);
        const bar = doc && doc.querySelector && doc.querySelector('.page-bar-fixed');
        if (!bar) return false;
        if (root.IntersectionObserver) {
            const top = doc.createElement('div');   // 頁面最頂端的記號：看不到它就是捲下去了
            top.setAttribute('aria-hidden', 'true');
            top.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:4px;pointer-events:none';
            doc.body.prepend(top);
            new root.IntersectionObserver(([entry]) => bar.classList.toggle('is-stuck', !entry.isIntersecting)).observe(top);
        }

        const howto = doc.getElementById('howto');
        const toggle = doc.getElementById('howto-toggle');
        if (howto && toggle) {
            const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
            const isAbove = () => howto.getBoundingClientRect().top < 0;
            bar.addEventListener('click', (e) => {
                if (!toggle.contains(e.target) || !isOpen() || !isAbove()) return;
                e.stopPropagation();
                howto.scrollIntoView({ block: 'start' });
            }, true);
            bar.addEventListener('click', (e) => {
                if (toggle.contains(e.target) && isOpen() && isAbove()) howto.scrollIntoView({ block: 'start' });
            });
        }
        const source = doc.getElementById(bar.getAttribute('data-account-source') || '');
        if (source) initBarAccount({ source }, doc);
        return true;
    }

    // 頂列的帳號小選單。原本的選擇器還看得到時不出現；捲出畫面上方才出現，操作它等於操作原本的。
    // source  原本的選擇器（內容一變就重讀）
    // scope   選填：這個帳號管到的區塊，整塊捲過去後就收起來
    // read()  選填：回傳 { names, index, disabled }；choose(index) 選填：切換。沒給就當 source 是 <select>
    // 以第幾個選項對應，不用 value：帳號可能剛好取名叫 all。停用或還沒有帳號時不出現。
    function initBarAccount({ source, scope, read, choose }, doc) {
        doc = doc || (root && root.document);
        const bar = doc && doc.querySelector('.page-bar-fixed');
        if (!bar || !source || !root.IntersectionObserver || bar.querySelector('.wb-account')) return false;
        read = read || (() => ({ names: Array.from(source.options, (o) => o.text), index: source.selectedIndex, disabled: source.disabled }));
        choose = choose || ((index) => {
            source.selectedIndex = index;
            source.dispatchEvent(new root.Event('change', { bubbles: true }));
        });

        const box = doc.createElement('div');
        box.className = 'wb-account';
        box.hidden = true;
        box.innerHTML = '<span class="wb-account-label" aria-hidden="true"><i class="bi bi-person" aria-hidden="true"></i> 帳號</span>'
            + '<span class="wb-account-name" aria-hidden="true"></span><select aria-label="切換帳號"></select>';
        const name = box.querySelector('.wb-account-name');
        const select = box.querySelector('select');
        bar.querySelector('.page-tools').after(box);

        let shown = '', usable = false;
        const passed = new Map();
        const show = () => {
            // 沒顯示的選擇器（例如編輯模式藏起來）也算「看不到」，但不是捲過去
            const rendered = source.getClientRects().length > 0;
            const visible = !!(usable && passed.get(source) && rendered && !(scope && passed.get(scope)));
            if (visible !== box.hidden) return;
            // 要收起來的控制項還有焦點時，交給看得見的對應控制項，鍵盤操作才不會從頭來過
            const nameMode = bar.querySelector('.name-mode-group');
            const inNameMode = !!nameMode && nameMode.contains(doc.activeElement);
            const inBox = doc.activeElement === select;
            box.hidden = !visible;
            if (visible && inNameMode && !nameMode.getClientRects().length) select.focus({ preventScroll: true });
            if (!visible && inBox) {
                const own = source.options ? source : source.querySelector('[aria-pressed="true"]');
                const usableOwn = own && !own.disabled && rendered && !passed.get(source);
                (usableOwn ? own : bar.querySelector('.toolbox-main-btn')).focus({ preventScroll: true });
            }
        };
        const sync = () => {
            const { names, index, disabled } = read();
            const key = JSON.stringify(names);
            if (key !== shown) {   // 沒變就不重建，免得把打開中的選單關掉
                shown = key;
                select.replaceChildren(...names.map((text, i) => {
                    const option = doc.createElement('option');
                    option.value = String(i);
                    option.textContent = text;
                    return option;
                }));
            }
            select.selectedIndex = index;
            name.textContent = select.title = names[index] || '';
            usable = !disabled && !!names[index];
            show();
        };
        select.addEventListener('change', () => {
            choose(select.selectedIndex);
            sync();   // 沒切成就回到目前的帳號
            if (!box.hidden && doc.activeElement !== select) select.focus({ preventScroll: true });
        });
        source.addEventListener('change', sync);
        new root.MutationObserver(sync).observe(source, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'aria-pressed'] });

        // 只看有沒有越過固定列下緣：下方範圍放到極大，從很下面直接跳過去也會通知
        let watcher = null, height = -1;
        const watch = () => {
            if (bar.offsetHeight === height) return show();
            height = bar.offsetHeight;
            if (watcher) watcher.disconnect();
            watcher = new root.IntersectionObserver((entries) => {
                entries.forEach((entry) => passed.set(entry.target, !entry.isIntersecting));
                show();
            }, { rootMargin: `-${height}px 0px 1000000px 0px` });
            watcher.observe(source);
            if (scope) watcher.observe(scope);
        };
        if (root.ResizeObserver) {   // 列高變了、選擇器被藏起來或放回來
            const sizes = new root.ResizeObserver(watch);
            sizes.observe(bar);
            sizes.observe(source);
        } else {
            watch();
            root.addEventListener('resize', watch);
        }
        sync();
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

    // =====================================================
    // 登出後不把帳號的資料留在這台電腦（未登入時自己記的沒有主人，不動）。
    // 還沒存到雲端的不能不見：收進 parked，畫面看不到；同一個帳號登入、載入雲端後由工具併回去 (readParked／dropParked)。
    // 每次載入帳號資料都有一個編號 (line)，收起來時帶著走：別的頁還登入著、繼續改時，靠它接著改同一份 (parkedSlot)，
    // 上傳成功就拿掉，不會留下舊的一份，下次登入又蓋掉新的。
    // =====================================================
    const ACCOUNT_DATA = {
        gacha: { name: '抽卡統計', data: 'gachaRecords', owner: 'ms.gacha.last_uid', unsynced: 'ms.gacha.unsynced', emptied: 'ms.gacha.emptied',
            edit: 'ms.gacha.signed_edit', base: 'ms.gacha.sync_base.', stamp: 'ms.gacha.sync_stamp.', parked: 'ms.gacha.parked.', line: 'ms.gacha.line', done: 'ms.gacha.lines_done',
            sent: 'ms.gacha.sent.', others: ['ms.gacha.sent.', 'gacha_sync_base_v1_'], migrated: 'ms.gacha.migrated' },
        bond: { name: '羈絆場次', data: 'bond_tracker_data_v1', owner: 'bond_last_uid_v1', unsynced: 'bond_unsynced_v1', emptied: 'bond_emptied_v1',
            edit: 'bond_signed_edit_v1', base: 'bond_sync_base_v1_', stamp: 'bond_sync_stamp_v1_', parked: 'bond_parked_v1_', line: 'bond_line_v1', done: 'bond_lines_done_v1', others: [] },
    };
    const FRUIT_DRAFT = 'ms.fruit.cloud_draft_';   // 果實的草稿本來就綁帳號、畫面看不到，下次登入自動補存
    const ACCOUNT_CACHES = ['ms_toolbox_', 'gacha_user_cache_', 'gacha_cloud_data_', 'bond_user_cache_', 'fruit_user_cache_', 'fruit_data_cache_', 'fruit_slot_list_cache_', 'fruit_names_cache_'];
    const parseJson = (text) => { try { return JSON.parse(text); } catch (e) { return null; } };
    const storageKeys = (storage) => Array.from({ length: storage.length }, (_, i) => storage.key(i));
    // 登入著、還沒載入到雲端時改的：{ uid 誰改的, before 改之前這台電腦自己的資料, line }
    const signedEdit = (tool, storage) => { const edit = parseJson(storage.getItem(tool.edit)); return edit && typeof edit.uid === 'string' ? edit : null; };

    // 這台電腦上，這個帳號還有哪些工具的修改沒存到雲端
    function unsyncedTools(storage, uid) {
        const found = [];
        try {
            for (const tool of Object.values(ACCOUNT_DATA)) {
                const mine = storage.getItem(tool.owner) === uid || signedEdit(tool, storage)?.uid === uid;
                if ((mine && storage.getItem(tool.unsynced) === '1') || storage.getItem(tool.parked + uid) !== null) found.push(tool.name);
            }
            if (storageKeys(storage).some((key) => key.startsWith(FRUIT_DRAFT) && parseJson(storage.getItem(key))?.uid === uid)) found.push('果實分配');
        } catch (error) { console.warn('無法檢查未上傳的修改', error); }
        return found;
    }

    const newLine = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

    // 收起來的資料：每個帳號一個清單，每份 { line, data, base, before, stamp, sent, emptied, unsynced } 都是原字串。
    // io：{ get, set, remove }，鍵用 ACCOUNT_DATA 裡的全名
    function parkedSlot(id, io) {
        const tool = ACCOUNT_DATA[id];
        const read = (uid) => {
            const list = parseJson(io.get(tool.parked + uid));
            return Array.isArray(list) ? list.filter((item) => item && typeof item.data === 'string') : [];
        };
        const save = (uid, list) => (list.length ? io.set(tool.parked + uid, JSON.stringify(list)) : io.remove(tool.parked + uid));
        const doneLines = () => { const list = parseJson(io.get(tool.done)); return Array.isArray(list) ? list : []; };
        // 這些編號的資料都處理好了 (上傳或併回)：還拿著舊內容的分頁看到就不會再拿來上傳
        const finish = (lines) => {
            if (!lines.some(Boolean)) return;
            try { io.set(tool.done, JSON.stringify([...new Set([...doneLines(), ...lines.filter(Boolean)])].slice(-50)), { silent: true }); }
            catch (error) { /* 空間滿：只是少記一筆 */ }
        };
        return {
            read, finish, newLine,
            finished: (line) => doneLines().includes(line),
            find: (uid, line) => (line && read(uid).find((item) => item.line === line)) || null,
            put(uid, line, fields) {
                const list = read(uid);
                const old = list.find((item) => item.line === line);
                // born：同一批拿掉後又重新建的算另一份，分頁才知道不是自己看過的那份
                const next = { born: newLine(), ...old, ...fields, line };
                // 補存時後面的為準：內容有變才移到最後
                return save(uid, old && old.data === next.data ? list.map((item) => (item === old ? next : item)) : [...list.filter((item) => item !== old), next]);
            },
            drop(uid, line) { save(uid, read(uid).filter((item) => item.line !== line)); finish([line]); },
            dropAll(uid) { finish(read(uid).map((item) => item.line)); io.remove(tool.parked + uid); },
        };
    }
    // 舊版頁面留下的，雲端在那之後又更新過：可能就是那個頁面自己上傳的，再併進去會把舊的蓋回來
    const parkedOutdated = (item, stamp) => !!item.legacy && !!stamp && stamp.updatedAt > item.at;
    const slotIn = (id, storage) => parkedSlot(id, { get: (key) => storage.getItem(key), set: (key, value) => storage.setItem(key, value), remove: (key) => storage.removeItem(key) });

    // 把一個工具裡屬於帳號的資料清掉，回傳有沒有收起還沒上傳的修改。收不起來 (空間滿) 就 throw，什麼都不清
    function leaveAccountData(id, storage = root.localStorage) {
        const tool = ACCOUNT_DATA[id];
        if (tool.migrated && storage.getItem(tool.migrated) === null) return false;   // 還是舊鍵名：打開該工具搬移時再處理
        const owner = storage.getItem(tool.owner);
        const edit = owner ? null : signedEdit(tool, storage);
        const uid = owner || edit?.uid;
        const data = storage.getItem(tool.data);
        const parked = !!uid && data !== null && (!!edit || storage.getItem(tool.unsynced) === '1');
        const slot = slotIn(id, storage);
        const line = owner ? storage.getItem(tool.line) : edit?.line;
        if (parked) {
            const get = (key) => (key ? storage.getItem(key) : null);
            slot.put(uid, line && !slot.find(uid, line) ? line : newLine(), {
                data, base: get(tool.base + uid), before: edit?.before ?? null, stamp: get(tool.stamp + uid),
                sent: get(tool.sent && tool.sent + uid), emptied: get(tool.emptied), unsynced: '1',
                // 沒有編號＝更新前就開著的舊版頁面存的：它可能還開著、自己會上傳，但不會來拿掉這一份 (見 parkedOutdated)
                ...(line ? {} : { legacy: true, at: Date.now() }),
            });
        } else if (uid) slot.finish([line]);
        if (uid) {
            // 先拿掉主人：別的分頁看到就不會再把資料寫回來
            [tool.owner, tool.edit, tool.emptied, tool.line].forEach((key) => storage.removeItem(key));
            if (edit?.before) storage.setItem(tool.data, edit.before);
            else [tool.data, tool.unsynced].forEach((key) => storage.removeItem(key));
        }
        const copies = [tool.base, tool.stamp, ...tool.others];
        storageKeys(storage).filter((key) => copies.some((prefix) => key.startsWith(prefix))).forEach((key) => storage.removeItem(key));
        return parked;
    }

    const readParked = (id, uid, storage = root.localStorage) => slotIn(id, storage).read(uid);
    const dropParked = (id, uid, storage = root.localStorage) => slotIn(id, storage).dropAll(uid);

    // 已經沒有人登入：清掉各工具留下的帳號資料。own：呼叫的工具自己的由它處理 (可能要先下載備份)
    function clearSignedOutData(own, win = root) {
        for (const id of Object.keys(ACCOUNT_DATA)) {
            if (id === own) continue;
            try { leaveAccountData(id, win.localStorage); } catch (error) { console.warn('登出後沒清乾淨', id, error); }
        }
        try {
            storageKeys(win.sessionStorage).filter((key) => ACCOUNT_CACHES.some((prefix) => key.startsWith(prefix))).forEach((key) => win.sessionStorage.removeItem(key));
        } catch (error) { console.warn('登出後沒清掉快取', error); }
    }

    // 登出前的說明：別的工具還有修改沒存到雲端 (要打開那個工具才能補傳)。都存好了回傳 ''
    function unsyncedNote(uid, own, win = root) {
        const mine = ACCOUNT_DATA[own]?.name || (own === 'fruit' ? '果實分配' : '');
        const names = uid && win ? unsyncedTools(win.localStorage, uid).filter((name) => name !== mine) : [];
        return names.length ? `「${names.join('、')}」還有修改沒存到雲端。\n\n` +
            '按「確定」：登出。這些修改會收在這台電腦（畫面看不到），下次用同一個帳號登入、打開該工具時自動補存。\n' +
            '按「取消」：不登出。可以先打開該工具，等它顯示已同步再登出。' : '';
    }

    // =====================================================
    // 載入備份前的共用檢查：首頁還原、抽卡、果實、羈絆都用同一份。
    // 上限都比真實用量大很多，只擋會讓頁面停住、或雲端存不進去的檔案；超過就整份不載入，不會只載一半。
    // =====================================================
    const LIMITS = {
        text: 2000, fieldBytes: 1500, note: 20000, depth: 20, records: 50000,
        accounts: 500, units: 10000, id: 1400, number: 1000000,   // id 和 owned.js 的 CLOUD_ID_MAX 相同；升級存檔產生的帳號編號會有好幾百字
        saves: 200, characters: 5000, cells: 20, options: 3000000,
        bondAccounts: 100, members: 2000, bonds: 50, history: 10000,
    };
    const byteLength = (text) => text.length + (text.match(/[^\x00-\x7f]/g) || []).length * 2;
    const listOf = (value) => (Array.isArray(value) ? value : []);
    const valuesOf = (value) => (value && typeof value === 'object' ? Object.values(value) : []);
    const over = (count, limit, what) => (count > limit ? `${what}太多（${count.toLocaleString()}，上限 ${limit.toLocaleString()}）` : '');
    const firstProblem = (rows, check) => { for (const row of rows) { const problem = check(row); if (problem) return problem; } return ''; };

    // 雲端存不進去的內容：文字太長、清單裡直接放清單、空白或 __ 開頭又結尾的欄位名稱
    function contentProblem(value, key = '', depth = 0) {
        if (typeof value === 'string') return value.length > (key === 'notes' || key === 'note' ? LIMITS.note : LIMITS.text) ? '有一段文字太長' : '';
        if (!value || typeof value !== 'object') return '';
        if (depth > LIMITS.depth) return '內容的層數太多';
        if (Array.isArray(value)) return firstProblem(value, (item) => (Array.isArray(item) ? '有雲端存不了的內容' : contentProblem(item, key, depth + 1)));
        return firstProblem(Object.entries(value), ([name, item]) => (!name || /^__.*__$/.test(name) || byteLength(name) > LIMITS.fieldBytes
            ? '有雲端存不了的名稱' : contentProblem(item, name, depth + 1)));
    }

    const ownedProblem = ({ accounts, units }) => {
        const longId = (row) => String(row?.id ?? '').length > LIMITS.id;
        const rows = Object.values(units || {});
        return over(listOf(accounts).length, LIMITS.accounts, '持有帳號')
            || firstProblem(rows, (list) => over(listOf(list).length, LIMITS.units, '一個帳號的角色'))
            || (listOf(accounts).some(longId) || rows.some((list) => listOf(list).some(longId)) ? '帳號或角色的編號不正常' : '');
    };
    // 帳號的順序、角色是第幾隻：以前存壞的數字會跟著備份出來，匯入時換成可用的值，不整份拒絕 (讀取時 owned.js 也會修)
    const badNumber = (value) => typeof value === 'number' && !(Number.isSafeInteger(value) && Math.abs(value) <= LIMITS.number);
    const repairOwnedAccounts = (rows) => (Array.isArray(rows) ? rows.map((row) => (badNumber(row?.order) ? { ...row, order: LIMITS.number } : row)) : rows);
    const repairOwnedUnits = (rows) => (Array.isArray(rows) ? rows.map((row) => (badNumber(row?.from?.k)
        ? { ...row, from: { ...row.from, k: Number.MAX_SAFE_INTEGER } } : row)) : rows);
    // 每個角色的下拉選單都列出全部果實：角色數 × 果實名稱總長就是頁面要畫的量
    function fruitProblem(save) {
        const characters = [save.units, save.storageUnits, save.characters, save.storageCharacters].reduce((sum, rows) => sum + listOf(rows).length, 0);
        const cells = ['unitFruits', 'storageUnitFruits', 'unitObtained', 'fruitAssignments', 'storageAssignments', 'fruitObtained'].map((field) => valuesOf(save[field]));
        const tooMany = over(characters, LIMITS.characters, '角色')
            || firstProblem(cells, (rows) => over(rows.length, LIMITS.characters * 2, '角色的果實分配'))
            || firstProblem(cells.flat(), (row) => over(listOf(row).length, LIMITS.cells, '一個角色的果實格'));
        if (tooMany) return tooMany;
        // 分類裡重複的名稱在選單裡也各佔一列，照實際筆數算
        const options = valuesOf(save.fruitCategories).flat();
        const assigned = new Set(cells.flat().flatMap(listOf).filter((name) => typeof name === 'string'));
        options.forEach((name) => assigned.delete(name));
        const names = [...options, ...assigned];
        const length = names.reduce((sum, name) => sum + 20 + (typeof name === 'string' ? name : JSON.stringify(name) || '').length, 0);
        return Math.max(characters, 1) * length > LIMITS.options ? `果實種類太多（${characters.toLocaleString()} 個角色、${names.length.toLocaleString()} 種果實）` : '';
    }
    const bondProblem = ({ accounts, roster }) => over(listOf(accounts).length, LIMITS.bondAccounts, '帳號')
        || over(listOf(roster).reduce((sum, row) => sum + Math.max(1, listOf(row?.members).length), 0), LIMITS.members, '隊友')
        || firstProblem(listOf(accounts), (row) => over(listOf(row?.bonds).length, LIMITS.bonds, '一個帳號的隊友'))
        || over(listOf(accounts).reduce((sum, row) => sum + listOf(row?.history).length, 0), LIMITS.history, '羈絆的歷史紀錄');

    // kind：gacha（紀錄陣列）、owned（{ accounts, units }）、fruit（一個存檔）、bond。回傳白話原因，沒問題回傳 ''
    // sizeProblem 只看數量（開頁時也用）；importProblem 另外檢查內容（載入備份時用）
    function sizeProblem(kind, data) {
        if (kind === 'gacha') return over(listOf(data).length, LIMITS.records, '紀錄');
        if (!data || typeof data !== 'object') return '';
        if (kind === 'owned') return ownedProblem(data);
        if (kind === 'fruit') return fruitProblem(data);
        return kind === 'bond' ? bondProblem(data) : '';
    }
    function importProblem(kind, data) {
        const snapshot = kind === 'fruit' && data?.ownedSnapshot;
        return sizeProblem(kind, data) || (snapshot && sizeProblem('owned', { accounts: [snapshot.account], units: [snapshot.units] })) || contentProblem(data);
    }

    const SIGN_OUT_WAIT_MS = 15000;
    const NOT_SIGNED_OUT = '還沒登出：登入服務沒有回應，你的帳號仍是登入狀態。請稍後再按一次「登出」，或重新整理頁面後再試。';
    // 一直沒回應就回傳 false (還沒登出)；之後才登出成功的，由各頁收到登入狀態改變時清理
    function signOutInTime(auth, signOut) {
        let timer;
        return Promise.race([
            Promise.resolve(signOut(auth)).then(() => true),
            new Promise((resolve) => { timer = setTimeout(() => resolve(false), SIGN_OUT_WAIT_MS); }),
        ]).finally(() => clearTimeout(timer));
    }
    // own：在哪個工具裡按的登出 (它自己的修改已經處理過)；asked：呼叫端已經問過
    async function signOutOfGoogle({ auth, signOut, own, asked = false }) {
        const uid = auth?.currentUser?.uid;
        try {
            const note = asked ? '' : unsyncedNote(uid, own);
            if (note && !root.confirm(note)) return '已取消，沒有登出。';
            if (!(await signOutInTime(auth, signOut))) return NOT_SIGNED_OUT;
            // 很久才完成、期間已換成別人登入：留下的是那個人的資料，不清
            const now = auth?.currentUser?.uid;
            if (root && (!now || now === uid)) clearSignedOutData(own);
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
        const boot = () => { initToolboxFloat(); initThemeSwitch(); initFixedBar(); };
        if (root.document.readyState === 'loading') {
            root.document.addEventListener('DOMContentLoaded', boot);
        } else {
            boot();
        }
        // 別的分頁改了外觀，這一頁跟著換
        root.addEventListener('storage', (e) => { if (e.key === THEME_KEY) applyTheme(e.newValue); });
    }

    const api = {
        PATHS, waitFor, readsLiveShared, setLiveShared, loadSharedDoc, recoverLateLogin, loginErrorMessage, signInWithGoogle, signOutOfGoogle, signOutInTime, NOT_SIGNED_OUT, unsyncedTools, unsyncedNote, leaveAccountData, parkedSlot, parkedOutdated, readParked, dropParked, clearSignedOutData, LIMITS, contentProblem, sizeProblem, importProblem, repairOwnedAccounts, repairOwnedUnits, bindLogin, askLocalData, cancelLocalDataAsk, TOOLS_URL, escapeHtml,
        filterValidTools, buildToolboxMenuHtml, renderToolboxMenu, loadToolboxMenu,
        initToolboxFloat, initFixedBar, initBarAccount,
        THEME_KEY, normalizeTheme, getThemePref, applyTheme, setThemePref, buildThemeSwitchHtml, initThemeSwitch,
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.MSShared = api;
})(typeof window !== 'undefined' ? window : undefined);
