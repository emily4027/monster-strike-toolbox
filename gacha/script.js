document.addEventListener('DOMContentLoaded', () => {

    // =====================================================
    // 檔案結構
    //   1. 設定與常數
    //   2. DOM 快取與狀態
    //   3. 工具函式 (跳脫、資料驗證、日期/名稱處理、活動資料整理)
    //   4. 雲端狀態、登入與管理員判斷 (Firebase)
    //   5. 存檔 / 讀取 (LocalStorage + 雲端)
    //   6. 角色字串格式化與活動清單 (events.json / Firestore)
    //   7. 渲染 (表格、統計、各種下拉選單)
    //   8. 表單模式 (新增 / 編輯 / 帳號)
    //   9. 事件綁定 (含管理員功能)
    //  10. 啟動
    //
    //  活動清單的資料來源：
    //    - events.json：靜態備援 / 初始資料
    //    - Firestore shared/events：管理員維護的正式清單 (有資料時優先使用)
    //  管理員判斷：Firestore 存在 admins/{登入者 uid} 文件即為管理員。
    //  真正的寫入權限由 Firestore 規則把關，前端判斷只用來顯示 / 隱藏按鈕。
    // =====================================================


    // 瀏覽器快取到不同版本的檔案也不啟動，避免用錯的邏輯存檔
    if (!window.MSSync?.withTimeout || !window.GachaSync?.sentEntry || !window.GachaSync.trustedSent || !window.GachaStorage?.sentPrefix) {
        document.getElementById('cloudStatus').style.display = 'flex';
        document.getElementById('cloudStatusText').textContent = '網頁沒有載入完整，請重新整理';
        return;
    }

    // 純函式放在 sync.js、notes.js (有自動化測試，見 tests/)
    const { cloudStampOf, sameStamp, sameRecord, sameRecordSet, sentEntry, isOwnWrite, mergeRecords, resolveCloudLoad, newDuplicateSlots, duplicateSlotsText, resolveCloudWrite, adoptLocalRecords, conflictText, trustedSent, createTabState } = window.GachaSync;
    const { getCleanNotes, formatCharacterString, joinSpacedNames, countCharacters, rankCharacters, renameCharacters,
        recordedCharactersOf, characterCounts, adjustCharacterCount } = window.GachaNotes;
    const { createStore, storagePrefix, syncStampPrefix } = window.GachaStorage;
    const { rememberDelete, canUndo } = window.GachaUndoDelete || {};   // undo-delete.js 沒載入時不提供復原
    const { createNameDisplay } = window.GachaDisplay || {};   // display.js 沒載入時 (舊快取) 不換名

    // =====================================================
    // 1. 設定與常數
    // =====================================================
    const USER_CACHE_KEY = 'gacha_user_cache_v1';        // sessionStorage：登入者資訊
    const OLD_DATA_CACHE_PREFIX = 'gacha_cloud_data_';   // sessionStorage：舊版的雲端資料快取 (已停用，只用來清除)
    const LOCAL_RECORDS_KEY = 'gachaRecords';            // localStorage：本機紀錄
    const LAST_UID_KEY = 'last_uid';                    // 本機紀錄最後一次對應的雲端帳號
    const COL_WIDTHS_KEY = 'table_col_widths';          // 歷史紀錄表格的欄寬

    // Firestore 路徑
    const SHARED_COLLECTION = 'shared';                  // shared/events：所有人可讀、管理員可寫
    const EVENTS_DOC_ID = 'events';
    const CHARACTER_FIXES_DOC_ID = 'characters';         // shared/characters：角色圖鑑的名稱修正 (只讀)
    const ADMINS_COLLECTION = 'admins';                  // admins/{uid}：存在即為管理員

    // 懸浮工具箱：選單重建交給共用檔 shared.js，讀不到時保留 index.html 裡寫死的連結
    const THIS_TOOL_ID = 'gacha';

    // 角色圖鑑的卡池 (活動 → 可以抽到的角色)，同網域；index.html 也從這裡載入 pools.js
    const CHARACTER_POOLS_URL = '/monster-strike-gacha-data/pools.json';
    const CHARACTER_ROSTER_URL = '/monster-strike-gacha-data/characters.json';   // 角色名冊 (名稱顯示用)

    const HISTORY_FIRST_ROWS = 30;                       // 手機的歷史紀錄先列幾筆，按「顯示更多」加倍

    const CLOUD_SAVE_DELAY_MS = 300;
    const LOGOUT_WAIT_MS = 15000;     // 登出前最多等這麼久讓修改傳完
    const CLOUD_RECHECK_MS = 30000;   // 回到分頁時，隔這麼久才再看一次雲端
    const TOAST_DURATION_MS = 3000;
    const TOAST_LONG_MS = 8000;                          // 需要使用者處理的長訊息
    const FIREBASE_WAIT_RETRIES = 50;                    // 每次間隔 100ms

    // 帳號在下拉選單與統計中的優先順序
    const PREFERRED_ACCOUNT_ORDER = ['羽入', '梨花', '沙都子'];

    // 月份選單顯示合作活動名稱時，包含這些字樣的名稱不會被「×」截斷
    const TRUNCATION_EXCEPTIONS = ['SPY×FAMILY'];
    const COLLAB_NAME_MAX_LENGTH = 25;

    const TOAST_COLORS = { error: '#ad283d', info: '#3544a5', success: '#146443' };


    // =====================================================
    // 2. DOM 快取與狀態
    // =====================================================
    const $ = (id) => document.getElementById(id);

    const form = $('gacha-form');
    const gachaFieldset = $('gacha-fieldset');
    const modeToggleBtn = $('mode-toggle-btn');
    const tableBody = $('history-table-body');
    const toastMessage = $('toast-message');
    const tagSelect = $('tag-select');
    const eventSelect = $('event-select');
    const eventInputGroup = $('event-input-group');
    const eventInput = $('event-input');
    const cancelNewEvent = $('cancel-new-event');
    const editEventBtn = $('edit-event-btn');
    const accountSelect = $('account-select');
    const accountInputGroup = $('account-input-group');
    const accountInput = $('account-input');
    const cancelNewAccount = $('cancel-new-account');
    const editAccountBtn = $('edit-account-btn');
    const accountSelectGroup = accountSelect.closest('.input-group');
    const dateInput = $('date');
    const pullsInput = $('pulls');
    const pullsAddBtn = $('pulls-add-btn');
    const notesInput = $('notes');
    const submitBtnText = $('submit-btn-text');
    const cancelEditBtn = $('cancel-edit-btn');
    const accountFilter = $('account-filter');
    const dateFilter = $('date-filter');
    const historyTableTitle = $('history-table-title');
    const saveResult = $('record-save-result');
    const historyMoreBtn = $('history-more');
    const narrowScreen = window.matchMedia('(max-width: 767.98px)');   // 和 style.css 的手機版面同一個寬度

    // 資料管理按鈕
    const clearButton = $('clear-data');
    const exportButton = $('export-data');
    const importButton = $('import-data');
    const importFileInput = $('import-file-input');

    // 管理員功能
    const exportAllEventsBtn = $('export-all-events-btn');
    const importEventsFileBtn = $('import-events-file-btn');
    const importEventsFileInput = $('import-events-file-input');
    const saveEventMasterBtn = $('save-event-master-btn');
    const eventEndDateInput = $('event-end-date');
    const deleteEventMasterBtn = $('delete-event-master-btn');
    const adminBadge = $('admin-badge');

    // Firebase 登入
    const loginBtn = $('google-login-btn');
    const logoutBtn = $('logout-btn');
    const userInfoDiv = $('user-info');
    const userDisplayNameSpan = $('user-display-name');
    const userAvatarImg = $('user-avatar');

    // 雲端狀態
    const cloudStatus = $('cloudStatus');
    const cloudStatusText = $('cloudStatusText');
    const statusDot = document.querySelector('.status-dot');

    // 狀態
    let records = [];
    let masterEvents = [];
    let characterNameFixes = null;   // 角色圖鑑的名稱修正 (shared/characters)，讀到後才套用
    let globalEditMode = false;
    let editMode = false;
    let editEventName = null;
    let editingRecordId = null;   // 目前載入的單筆紀錄
    let editingFromTable = false;   // 從歷史紀錄按「修改」進來：改帳號下拉選單＝把這一筆搬過去
    let editingAccountOriginal = null;   // 編輯模式下修改帳號名稱時，原本的帳號
    let isAddingNewAccount = false;
    let isAddingNewEvent = false;
    let formBaseline = {};
    const discardDialog = $('discard-dialog');

    let currentUser = null;
    let isAdmin = false;
    const cancelledEdits = new Map();
    let carried = null;           // 新增後留在表單的 { date, tag }，只給同一個活動用
    let lastDelete = null;        // 剛刪除、還可以復原的那一筆 (見 undoDelete)
    let historyLimit = HISTORY_FIRST_ROWS;
    const CANCEL_EDIT_CONFLICT = '這筆紀錄已再次變更，請手動確認抽卡紀錄與持有清單。';
    let userInitiatedLogout = false;   // 在這個分頁按登出鈕：登出完成後才顯示「已登出」提示
    let lastDirtyRetrySig = null;      // 雲端存檔後仍有差異時只補存一次，避免無限重試
    let toastTimer = null;
    let dateFilterDirty = true;   // 紀錄或活動清單有變動時，日期篩選才需要重建
    // 雲端活動清單是否已讀到 (或確認雲端還沒有清單)；讀到之前不開放管理員寫入
    let masterEventsReady = false;
    // 上次讀到的雲端活動清單 updatedAt (毫秒)。存檔時不一樣 = 爬蟲或其他管理員剛改過，不覆蓋
    let knownEventsStamp = null;


    // =====================================================
    // 3. 工具函式
    // =====================================================
    // 只比對目前可編輯的值，保留空字串與 0 抽的差異。載入既有紀錄與儲存後各有自己的基準。
    function hasUnsavedInput(baseline, current) {
        return !!current.badInput || Object.keys(baseline).some((key) => current[key] !== baseline[key]);
    }

    function filterRecords(records, account, date, tags) {
        return records.filter((record) => (account === null || record.account === account)
            && (date === 'all' || record.date.startsWith(date))
            && (!tags.length || tags.includes(record.tag)));
    }

    function saveFeedback(localSaved, cloud) {
        const cloudText = {
            loading: '雲端載入中，尚未同步', saving: '雲端同步中', synced: '雲端已同步',
            failed: '雲端同步失敗', pending: '雲端尚未同步', offline: '未登入雲端'
        }[cloud];
        const localText = localSaved ? '本機已存' : '本機未存，請下載備份';
        return {
            text: localText + ' · ' + cloudText,
            error: !localSaved || cloud === 'failed' || cloud === 'pending'
        };
    }

    // 跳脫 HTML 特殊字元 (帳號、活動、角色名稱可能含 < > " 等字元)
    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    // 角色名稱顯示 (display.js)：只換畫面文字，紀錄、輸入框、匯出、統計都用原名
    const nameDisplay = createNameDisplay ? createNameDisplay(window.CharacterPools, escapeHtml) : null;
    const characterKey = (name) => nameDisplay?.characterKey?.(name) ?? name;
    const nameHtml = (name, withTitle) => (nameDisplay ? nameDisplay.nameHtml(name, withTitle) : escapeHtml(name));
    const notesHtml = (notes, tag) => (nameDisplay ? nameDisplay.notesHtml(notes, tag) : escapeHtml(notes));
    let rosterLoad;
    let characterPoolsLoad;
    const ownedPage = window.GachaOwnedPage?.createOwnedPage({
        getRecords: () => records,
        refreshDraws: () => sync.refresh(),
        canUse: () => tabState.attached()
            && (currentUser ? cloudReady() && tabState.getOwner() === currentUser.uid : !tabState.getOwner()),
        render: renderNames,
        notify: (message, type = 'error') => showToast(message, type, type === 'error' ? TOAST_LONG_MS : TOAST_DURATION_MS),
        downloadJson,
        lookupCid: (name) => nameDisplay?.characterId?.(name) || null,
        prepareLookup: () => Promise.all([rosterLoad, characterPoolsLoad]),
        renameName: (name) => window.CharacterPools?.fixCharacterName?.(characterNameFixes, name) ?? name
    });
    let lastView = null;             // 上次畫的篩選結果 (換名稱顯示時只重畫名稱)

    function showToast(message, type = 'success', duration = TOAST_DURATION_MS) {
        toastMessage.textContent = message;
        toastMessage.style.backgroundColor = TOAST_COLORS[type] || TOAST_COLORS.success;
        toastMessage.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastMessage.classList.remove('show'), duration);
    }

    // 本機儲存包裝：隱私模式或容量滿時 localStorage 會丟例外，
    // 讀取失敗當作沒資料；寫入失敗提示一次，避免默默中斷流程
    let storageWarned = false;
    let recordsWriteFailed = false;
    const store = createStore(() => window.localStorage, (key, error) => {
        if (key === LOCAL_RECORDS_KEY) recordsWriteFailed = true;
        console.error('本機儲存失敗', key, error);
        if (!storageWarned) {
            storageWarned = true;
            showToast('這台裝置無法存到本機（可能是隱私模式或空間已滿），請登入雲端或下載備份', 'error');
        }
    });

    // 分頁同步狀態：localStorage 的紀錄 / 同步基準 / 版本 / 未上傳標記是同一瀏覽器所有分頁共用的，
    // 所有讀寫都經過這裡 (讀 → 三方合併 → 寫)，不直接 store.set 紀錄
    const tabState = createTabState({ store, sanitize: (list) => sanitizeRecords(list).records });

    // 沒被接住的非同步錯誤：提示使用者（10 秒內只提示一次，避免洗版）
    let lastErrorToast = 0;
    window.addEventListener('unhandledrejection', (e) => {
        console.error('未處理的錯誤', e.reason);
        if (Date.now() - lastErrorToast < 10000) return;
        lastErrorToast = Date.now();
        showToast('發生未預期的錯誤，剛才的操作可能沒完成，請重新整理後確認資料。', 'error');
    });

    function downloadJson(data, fileName) {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    // 活動名稱整理：去掉頭尾空白，連續空白合併成一個
    function normalizeName(name) {
        return String(name === undefined || name === null ? '' : name)
            .replace(/[ \t]{2,}/g, ' ')
            .trim();
    }

    const isValidEvent = (e) => e && typeof e === 'object' && typeof e.event === 'string' && normalizeName(e.event);

    // 整理單筆活動資料 (名稱、日期、結束日、標籤、舊名稱 aliases)
    // 結束日 endDate 是選填；沒有、格式不對或早於開始日時就不保留 (舊資料都沒有結束日)
    function normalizeMasterEvent(e) {
        const name = normalizeName(e.event);
        const aliases = Array.isArray(e.aliases)
            ? [...new Set(e.aliases.filter((a) => typeof a === 'string').map(normalizeName).filter((a) => a && a !== name))]
            : [];
        const result = {
            ...e,
            event: name,
            date: typeof e.date === 'string' ? e.date : '',
            tag: typeof e.tag === 'string' ? e.tag : ''
        };
        if (aliases.length > 0) result.aliases = aliases;
        else delete result.aliases;
        if (!(isValidDate(result.endDate) && result.date && result.endDate >= result.date)) delete result.endDate;
        return result;
    }

    // 同名活動只保留第一筆
    function dedupeMasterEvents(list) {
        const map = new Map();
        list.forEach((e) => { if (!map.has(e.event)) map.set(e.event, e); });
        return [...map.values()];
    }

    // 舊名稱 -> 新名稱 對照表 (活動更名後，所有使用者的紀錄會自動對應到新名稱)
    function buildAliasMap() {
        const names = new Set(masterEvents.map((e) => e.event));
        const map = new Map();
        masterEvents.forEach((e) => {
            (e.aliases || []).forEach((alias) => {
                if (!names.has(alias)) map.set(alias, e.event);
            });
        });
        return map;
    }

    // 把 2024/3/5、2024.03.05 這類寫法整理成 YYYY-MM-DD；無法辨識時原樣回傳
    function normalizeDate(value) {
        if (typeof value !== 'string') return value;
        const match = value.trim().match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
        return match ? `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` : value;
    }

    // 紀錄日期必須是真實存在的 YYYY-MM-DD (<input type="date"> 的格式)
    function isValidDate(value) {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        const [y, m, d] = value.split('-').map(Number);
        const date = new Date(Date.UTC(y, m - 1, d));
        return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
    }

    // 找出「同日、同活動、同帳號」的紀錄 (excludeIds 內的紀錄不算)
    function findDuplicateRecord({ date, event, account }, excludeIds = []) {
        return records.find((r) => !excludeIds.includes(r.id) && r.date === date && r.event === event && r.account === account) || null;
    }

    // 驗證並整理紀錄：略過格式不正確的項目，補齊欄位，確保 id 為不重複的數字
    // 這版不認得的欄位照留，但雲端存不了的要拿掉，不然之後每次上傳都會失敗
    const RECORD_FIELDS = ['id', 'date', 'event', 'account', 'pulls', 'notes', 'tag'];
    const storableFields = (item) => Object.fromEntries(Object.entries(item).filter(([key, value]) =>
        key && (RECORD_FIELDS.includes(key) || !window.MSShared?.contentProblem?.({ [key]: value }))));

    function sanitizeRecords(list) {
        const seenIds = new Set();
        let nextId = Date.now();
        const clean = [];
        let dropped = 0;

        list.forEach((rawItem) => {
            const item = rawItem && typeof rawItem === 'object' ? { ...rawItem, date: normalizeDate(rawItem.date) } : rawItem;
            const valid = item && typeof item === 'object'
                && isValidDate(item.date)
                && typeof item.event === 'string' && normalizeName(item.event)
                && typeof item.account === 'string' && item.account;
            if (!valid) {
                dropped++;
                return;
            }

            let id = Number(item.id);
            if (!Number.isFinite(id) || seenIds.has(id)) {
                while (seenIds.has(nextId)) nextId++;
                id = nextId++;
            }
            seenIds.add(id);

            const pulls = Number(item.pulls);
            clean.push({
                ...storableFields(item),
                id,
                event: normalizeName(item.event),
                pulls: Number.isFinite(pulls) && pulls >= 0 ? pulls : 0,
                notes: typeof item.notes === 'string' ? item.notes : '',
                tag: typeof item.tag === 'string' ? item.tag : ''
            });
        });
        return { records: clean, dropped };
    }

    // 套用一批新的紀錄 (載入 / 匯入)
    function setRecords(list) {
        const { records: clean, dropped } = sanitizeRecords(list);
        if (dropped > 0) console.warn(`[DATA] 已略過 ${dropped} 筆格式不正確的紀錄`);
        records = clean;
        dateFilterDirty = true;
        return dropped;
    }

    function generateRecordId() {
        let id = Date.now();
        while (records.some((r) => r.id === id)) id++;
        return id;
    }

    function extractEventDate(eventName) {
        const match = eventName.match(/^(\d{4})[-\/]?(\d{1,2})/);
        if (match) {
            const year = match[1];
            const month = match[2].padStart(2, '0');
            return `${year}-${month}`;
        }
        return null;
    }

    // 活動日期：優先使用 date 欄位，沒有則從活動名稱解析
    function getEventDate(e) {
        return e.date || extractEventDate(e.event) || '';
    }

    function compareEventNamesByDate(a, b) {
        const dateA = extractEventDate(a);
        const dateB = extractEventDate(b);
        if (dateA && dateB) return dateB.localeCompare(dateA);
        if (dateA && !dateB) return -1;
        if (!dateA && dateB) return 1;
        return a.localeCompare(b);
    }

    // 顯示用活動名稱：移除與日期重複的「YYYY-MM月」前綴
    function getCleanEventName(event, date) {
        const year = date.substring(0, 4);
        const monthNum = parseInt(date.split('-')[1], 10);
        const pattern = new RegExp(`^${year}[-年/]0?${monthNum}月?\\s*`);
        const displayEventName = event.replace(pattern, '').trim();
        return displayEventName || event;
    }

    function getSortedAccountNames() {
        const allNames = [...new Set(records.map((r) => r.account))];
        const preferred = [];
        const others = [];
        allNames.forEach((name) => PREFERRED_ACCOUNT_ORDER.includes(name) ? preferred.push(name) : others.push(name));
        preferred.sort((a, b) => PREFERRED_ACCOUNT_ORDER.indexOf(a) - PREFERRED_ACCOUNT_ORDER.indexOf(b));
        others.sort((a, b) => a.localeCompare(b));
        return [...preferred, ...others];
    }

    const hasSelectOption = (select, value) => [...select.options].some((o) => o.value === value);


    // =====================================================
    // 4. 雲端狀態、登入與管理員判斷 (Firebase)
    // =====================================================
    function updateCloudStatus(status, msg) {
        cloudStatus.style.display = 'flex';
        cloudStatusText.textContent = msg;
        statusDot.className = 'status-dot';

        if (status === 'online') statusDot.classList.add('status-online');
        else if (status === 'saving') statusDot.classList.add('status-saving');
        else if (status === 'error') statusDot.classList.add('status-error');
        else statusDot.classList.add('status-offline');
    }

    // 只反映既有寫入結果，不另外排程或重試。持有清單的訊息由 owned-page.js 獨立顯示。
    function displaySaveStatus(cloud) {
        const result = saveFeedback(!recordsWriteFailed && tabState.stored(), cloud);
        const status = result.error ? 'error' : cloud === 'synced' ? 'online' : cloud === 'offline' ? 'offline' : 'saving';
        updateCloudStatus(status, result.text);
        saveResult.textContent = '抽卡紀錄 · ' + result.text;
        saveResult.classList.toggle('save-error', result.error);
    }

    function showRecordResult(action) {
        saveResult.hidden = false;
        const failed = saveResult.classList.contains('save-error');
        showToast(failed ? saveResult.textContent : action + ' · 本機已存', failed ? 'error' : 'success',
            failed ? TOAST_LONG_MS : TOAST_DURATION_MS);
    }

    function renderAuthUI(userData) {
        if (userData) {
            loginBtn.style.display = 'none';
            userInfoDiv.style.display = 'flex';
            userDisplayNameSpan.textContent = userData.displayName || '使用者';
            if (userData.photoURL) userAvatarImg.src = userData.photoURL;
        } else {
            loginBtn.style.display = 'block';
            userInfoDiv.style.display = 'none';
            userDisplayNameSpan.textContent = '';
            userAvatarImg.src = '';
        }
    }

    // 從 sessionStorage 立即還原登入畫面，不等待 Firebase
    function checkAuthCache() {
        const cached = sessionStorage.getItem(USER_CACHE_KEY);
        if (!cached) return;
        try {
            renderAuthUI(JSON.parse(cached));
            console.log('[Optimization] 6.2: Restored Auth UI from sessionStorage');
        } catch (e) {
            console.warn('Cache parse error, clearing.', e);
            sessionStorage.removeItem(USER_CACHE_KEY);
        }
    }

    // 等待 Firebase SDK 與 Firestore 函式就緒
    // 共用檔 shared.js 的 PATHS；沒載入時為 null，各路徑退回自己拼的原字串（結果相同）
    const sharedPaths = () => (window.MSShared && window.MSShared.PATHS) || null;

    // 輪詢等待：有共用檔就用 MSShared.waitFor，否則退回簡單輪詢（間隔 100ms、最多 5 秒）
    function pollUntil(check) {
        if (window.MSShared && window.MSShared.waitFor) {
            return window.MSShared.waitFor(check, { interval: 100, timeout: FIREBASE_WAIT_RETRIES * 100 });
        }
        return new Promise((resolve) => {
            let tries = 0;
            const tick = () => {
                if (check()) return resolve(true);
                if (++tries >= FIREBASE_WAIT_RETRIES) return resolve(false);
                setTimeout(tick, 100);
            };
            tick();
        });
    }

    function waitForFirebaseServices() {
        return pollUntil(() => window.db && window.doc && window.getDoc);
    }

    function getCloudDocRef(uid) {
        const appId = window.envAppId || 'default-app-id';
        const p = sharedPaths();
        const path = p ? p.gachaRecords(appId, uid)
            : ['artifacts', appId, 'users', uid, 'data', 'gacha_records'];
        return window.doc(window.db, ...path);
    }

    const sharedEventsPath = () => { const p = sharedPaths(); return p ? p.sharedEvents : [SHARED_COLLECTION, EVENTS_DOC_ID]; };
    const sharedCharactersPath = () => { const p = sharedPaths(); return p ? p.sharedCharacters : [SHARED_COLLECTION, CHARACTER_FIXES_DOC_ID]; };
    const adminPath = (uid) => { const p = sharedPaths(); return p ? p.admin(uid) : [ADMINS_COLLECTION, uid]; };

    const getSharedEventsRef = () => window.doc(window.db, ...sharedEventsPath());

    const cloneRecords = (list) => JSON.parse(JSON.stringify(list));

    // 併入其他分頁寫在 localStorage 的修改；有變動時重畫 (不重設表單，避免打斷輸入)
    function pullFromOtherTabs() {
        const result = tabState.pull(records);
        if (!result.changed) return false;
        records = result.records;
        dateFilterDirty = true;
        renderAll();
        return true;
    }

    // ---- 三方合併 ----
    // 「同步基準」= 上次和雲端同步時的紀錄。雲端被其他裝置改過時，
    // 拿「同步基準、本機、雲端」三份比較，就知道哪一邊改了什麼，兩邊的修改都能保留。

    // 存檔流程 (延遲存檔、同時只做一件、失敗重試、同一台電腦的分頁輪流、換帳號作廢) 在 shared/sync-doc.js；這裡只提供怎麼合併、怎麼顯示
    const sync = window.MSSync.create({
        lockName: 'ms.gacha.cloud', save: saveToCloud, loadFailed: showCloudLoadFailed,
        load: (ctx) => loadFromCloud(ctx).catch((error) => {
            if (!ctx.stale()) console.warn('[CLOUD] 讀取或套用雲端紀錄失敗', error);
            throw error;
        }),
        delayMs: CLOUD_SAVE_DELAY_MS, recheckMs: 0,   // 多久看一次雲端由 syncOnReturn 決定
    });
    const cloudReady = () => !!currentUser && sync.state() === 'ready';

    const { withTimeout } = window.MSSync;   // 雲端請求 30 秒沒回應就當作失敗，之後再試

    // 流程層呼叫：把還沒上傳的修改寫上雲端。失敗時 throw，流程層會自動重試
    // 雲端的 version / lastUpdated 和上次看到的一樣就直接寫入；
    // 不一樣代表其他裝置 (或其他分頁) 改過，先三方合併再寫入，不會覆蓋別人的修改。
    async function saveToCloud({ uid, stale }) {
        pullFromOtherTabs();
        const localSnapshot = cloneRecords(records);
        const base = tabState.baseFor(uid) || [];
        const knownStamp = tabState.getStamp();
        const sent = tabState.sentList();   // 之前送出、還沒確認的：要和 localSnapshot 同時取，才不會用到別的分頁之後送出的
        const snapshotSaved = tabState.isSaved(localSnapshot);
        const mark = tabState.mark();
        const rollbacks = [...cancelledEdits.values()].filter((edit) => edit.uid === uid);
        if (!tabState.isDirty(records) && !rollbacks.length) {   // 排在前面的上傳已經送過了
            if (tabState.isStale()) setTimeout(() => sync.recheck());   // 是別的分頁送的：畫面還少了它的內容
            return displaySaveStatus('synced');
        }
        try {
            if (!window.runTransaction) throw new Error('Firebase SDK functions missing');
            const ref = getCloudDocRef(uid);
            const stamp = Date.now();
            // 還沒送出就能放棄 (之後就算通了也不能再寫)；已經送出的可能寫成功了，一定要等到結果，
            // 不然同步基準是舊的，接下來刪掉或改回去的會被當成別台的修改又合併回來。
            // 交易重跑也算已經送出：回應遺失時 Firestore 會自己重跑，上一次可能已經寫進去了
            let expired = false, submitted = false;
            const result = await withTimeout(window.runTransaction(window.db, async (tx) => {
                const snap = await tx.get(ref);
                if (stale() || expired) throw new Error('登入狀態已變更或等太久');
                const data = snap.exists() ? snap.data() : null;
                const resolved = resolveCloudWrite({
                    data, knownStamp, base, snapshot: localSnapshot, rollbacks, sent,
                    sanitize: (list) => sanitizeRecords(list).records
                });
                const entry = sentEntry({ version: resolved.version, updatedAt: stamp }, resolved.written, localSnapshot);
                sent.push(entry);   // 回應遺失時交易會自己重跑，要認得這一次寫的
                tabState.noteSent(entry, snapshotSaved);
                submitted = true;
                tx.set(ref, { records: resolved.written, version: resolved.version, lastUpdated: new Date(stamp) }, { merge: true });
                return resolved;
            }), () => (expired = !submitted));
            if (stale()) return;   // 存檔期間已登出或換帳號
            for (const edit of rollbacks) {
                if (cancelledEdits.get(edit.before.id) === edit) cancelledEdits.delete(edit.before.id);
            }

            // 套用結果，同時保留存檔期間使用者 (或其他分頁) 又做的修改
            const commit = tabState.commitCloudSave({
                uid, snapshot: localSnapshot, written: result.written,
                stamp: { version: result.version, updatedAt: stamp }, records, mark
            });
            const recordsChanged = !sameRecordSet(commit.records, records);
            records = commit.records;
            ownedPage?.mergeSources(result.merge?.replaced, result.written);
            if (recordsChanged || result.merge) {
                dateFilterDirty = true;
                renderAll();
            }
            if (result.merge) {
                const duplicates = duplicateSlotsText(newDuplicateSlots(localSnapshot, records));
                showToast('雲端資料已被其他裝置更新，已自動合併兩邊的修改。' + conflictText(result.merge.conflictRecords) + duplicates, 'info', duplicates ? TOAST_LONG_MS : undefined);
            }
            if (result.rollbackConflicts.length) {
                for (const edit of rollbacks) {
                    if (result.rollbackConflicts.includes(edit.before.id)) edit.showNotice(CANCEL_EDIT_CONFLICT);
                }
                showToast(CANCEL_EDIT_CONFLICT, 'info', TOAST_LONG_MS);
            }
            if (commit.dirty) {
                const sig = JSON.stringify(records);
                if (sig !== lastDirtyRetrySig) {
                    lastDirtyRetrySig = sig;
                    saveData();
                } else {
                    console.warn('[CLOUD] 存檔後紀錄仍與雲端不同，已略過重複補存');
                }
            } else {
                lastDirtyRetrySig = null;
            }
            displaySaveStatus(commit.dirty ? (sync.pending() ? 'saving' : 'pending') : 'synced');
            console.log(`[CLOUD] Saved${result.merge ? ' (merged)' : ''}.`);
        } catch (error) {
            if (stale()) return;
            console.error('[CLOUD] Auto-save failed:', error);
            displaySaveStatus('failed');
            throw error;
        }
    }

    // 新帳號雲端沒有資料、本機卻有紀錄時：若這些紀錄可能屬於另一個帳號，先詢問是否上傳
    function confirmUploadLocalRecords(uid) {
        const lastUid = store.get(LAST_UID_KEY);
        if (!lastUid || lastUid === uid) return true;
        return confirm(
            `本機還留著另一個帳號的 ${records.length} 筆紀錄，而目前登入的帳號在雲端還沒有資料。\n\n` +
            '按「確定」：把這些紀錄上傳到目前登入的帳號。\n' +
            '按「取消」：不上傳，並清空本機紀錄（原帳號的雲端資料不受影響）。'
        );
    }

    // 有沒上傳的修改、清掉後會不見：包含「把紀錄刪光還沒上傳」(備份是空清單，重新登入後載入等於再刪一次)
    const needsBackup = () => tabState.isDirty(records) && (records.length > 0 || tabState.isPendingEmpty(records));
    const EMPTY_BACKUP_NOTE = '「刪除全部紀錄」還沒上傳，重新登入後雲端的紀錄會再出現；已下載空的備份檔，登入後載入它就會再刪一次。';

    // 登出後不把雲端紀錄留在畫面與 LocalStorage 上。
    // 這個分頁有還沒上傳的修改、而且清除後就再也找不到時，先自動下載備份。回傳是否已自動備份
    // 本機紀錄屬於哪個帳號：這頁剛登出的，或在別的頁面登出後留下的 (還有修改沒上傳就先留著)
    const leftoverOwner = (previousUser) => previousUser?.uid ?? (tabState.isDirty(records) ? null : tabState.getOwner());

    function clearLocalCopyOfCloudRecords(uid, notice = '登出時還有修改沒上傳到雲端，已自動下載備份。') {
        cancelledEdits.clear();
        sessionStorage.removeItem(OLD_DATA_CACHE_PREFIX + uid);
        records = tabState.pull(records).records;   // 先取得別的分頁寫在 localStorage 的修改
        // 會真的丟掉：localStorage 還屬於這個帳號 (即將清除)，或 localStorage 已不屬於這個分頁 / 已被清空 / 無法使用 (記憶體是唯一副本)
        const willLose = store.get(LAST_UID_KEY) === uid || tabState.getEditor() === uid || !tabState.attached() || store.get(LOCAL_RECORDS_KEY) === null;
        let backedUp = false;
        // 已經說好下載備份、不留的 (按登出時問過) 就不收；其他的收起來，原帳號登入後自動補存
        if (tabState.alreadyExported(records)) tabState.discard(uid);
        else if (needsBackup() && tabState.park(records, uid)) notice = notice.replace(/。$/, '；用原本的帳號登入也會自動補存。');
        if (willLose && needsBackup() && !tabState.alreadyExported(records)) {
            downloadJson(records, `gacha_local_backup_${todayStamp()}.json`);
            if (records.length > 0) showToast(notice, 'info');
            else showToast(EMPTY_BACKUP_NOTE, 'info', TOAST_LONG_MS);
            backedUp = true;
        }
        records = sanitizeRecords(tabState.clear(uid)).records;
        dateFilterDirty = true;
        renderAll();
        resetFormState();
        return backedUp;
    }

    // 上次登入留下、還沒上傳的修改 (在別的頁登出、登入失效)：收起來不顯示，原帳號登入後再併回 (restoreParked)。
    let leftoverNote = '';   // 載入完成的提示會蓋掉前面的，要一起再說一次
    function hideLeftover(user) {
        const editor = tabState.getEditor(), holder = tabState.getHolder();
        // 這個分頁手上是一個人的、localStorage 是另一個人的：兩邊都要看
        const uid = [holder, editor].find((id) => id && id !== user?.uid);
        if (!uid) return;
        // 直接換成別人登入：馬上清掉，載入期間才不會看到、改到前一個帳號的紀錄
        if (uid !== editor && user) {
            if (clearLocalCopyOfCloudRecords(uid, '上一個帳號還有修改沒上傳到雲端，已自動下載備份。')) leftoverNote = '上一個帳號還有修改沒上傳，已下載備份。';
            return hideLeftover(user);   // 換成 localStorage 的內容後再看一次
        }
        try {
            const parked = window.MSShared.leaveAccountData('gacha');
            records = recordsFromRaw(tabState.open());
            dateFilterDirty = true;
            renderAll();
            resetFormState();
            if (parked) showToast('上次登入還有修改沒存到雲端，已先收起來；用原本的帳號登入就會自動補存。', 'info', TOAST_LONG_MS);
        } catch (e) {   // 收不起來 (空間滿、瀏覽器還留著舊的共用檔)：改成先下載備份再清掉
            console.warn('無法收起還沒上傳的修改', e);
            clearLocalCopyOfCloudRecords(uid, '上次登入還有修改沒上傳到雲端，已自動下載備份。');
        }
    }

    // 雲端載入後，把這個帳號之前收起來的修改併回去再上傳
    function restoreParked(uid) {
        const list = window.MSShared?.readParked?.('gacha', uid) || [];
        if (!list.length) return;
        const cloud = records;
        const cloudBase = tabState.baseFor(uid) || [];
        const conflicts = new Map();
        let outdated = false;
        for (const item of list) {
            const { data, base, before, stamp, sent, emptied } = item;
            const local = recordsFromRaw(data);
            if (window.MSShared.parkedOutdated?.(item, tabState.getStamp())) {
                if (!sameRecordSet(local, cloudBase)) {
                    downloadJson(local, `gacha_local_backup_${todayStamp()}.json`);
                    outdated = true;
                }
                continue;
            }
            const sentBefore = trustedSent(sent, data);
            // 空的要確定是使用者刪光的，不是資料壞掉
            if (!local.length && !sentBefore.length && !(before && data === '[]') && emptied !== uid + '|' + (stamp || '')) continue;
            // 雲端正好是收起來之前送出、沒收到回應的那一版：以它當起點，之後刪掉、改回去的才算數
            const from = isOwnWrite(sentBefore, tabState.getStamp(), cloudBase) ? cloudBase : recordsFromRaw(base ?? before);
            const merged = mergeRecords(from, local, records);
            // 有被蓋掉的 (雲端的，或前一份收起來的)：先下載
            if (merged.conflictRecords.length) downloadJson(records, `gacha_cloud_backup_${todayStamp()}.json`);
            records = merged.records;
            merged.conflictRecords.forEach((r) => conflicts.set(r.id, r));
            ownedPage?.mergeSources(merged.replaced, records);
        }
        if (!sameRecordSet(cloud, records)) {
            if (!conflicts.size && cloud.length && !records.length) downloadJson(cloud, `gacha_cloud_backup_${todayStamp()}.json`);
            normalizeAllRecords();
            const saved = saveData();
            renderAll({ preserveDraft: hasDraft() });
            if (!saved || !tabState.attached()) return;   // 沒存成，或只存進收著的那份：先留著，下次再併
            showToast('已補上之前登出時還沒存到雲端的修改' + conflictText([...conflicts.values()])
                + (conflicts.size ? '，原本的雲端紀錄已下載備份' : ''), 'success', TOAST_LONG_MS);
        }
        window.MSShared.dropParked('gacha', uid);
        if (outdated) showToast('之前登出時有還沒上傳的修改，但雲端之後又更新過，沒有自動併入，已下載備份。', 'info', TOAST_LONG_MS);
    }

    // 本地日期 YYYY-MM-DD（toISOString 是 UTC，台灣早上 8 點前會變成前一天）
    // 台灣日期 (UTC+8)，不看裝置的時區
    const todayStamp = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

    // 這台有登入前記的紀錄、雲端也有：問要補進雲端還是只用雲端的
    async function askAdoptLocal(cloud) {
        const latest = (list) => list.map((r) => r.date).filter(Boolean).sort().pop();
        const side = (list) => ({ count: `${list.length} 筆紀錄`, note: latest(list) ? `最近 ${latest(list)}` : '' });
        if (!window.MSShared?.askLocalData) return 'cloud';   // 瀏覽器還留著舊的共用檔：照原本的規則，先備份再用雲端的
        return window.MSShared.askLocalData({
            local: side(records), cloud: side(cloud),
            first: { value: 'add', label: '把這台的補進雲端', note: '兩邊的紀錄都留下' },
            second: { value: 'cloud', label: '只用雲端的', note: '這台的紀錄會從畫面移除' },
            footnote: '「我的角色」會照常合併兩邊，不受這個選擇影響。',
        });
    }

    // 從 localStorage 的原字串取出紀錄 (讀不到或壞掉當作空)
    function recordsFromRaw(raw) {
        try {
            const list = JSON.parse(raw);
            return Array.isArray(list) ? sanitizeRecords(list).records : [];
        } catch (e) {
            return [];
        }
    }

    // localStorage 已不屬於這個分頁 (別的分頁已登入、登出或換帳號)：
    // 這個分頁還有沒上傳的修改就先收起來 (這次載入雲端後會併回)，收不起來才下載備份，再改用 localStorage 現有的紀錄。回傳是否已備份
    function reattachLocalRecords() {
        const backup = !tabState.park(records) && needsBackup() && !tabState.alreadyExported(records);
        if (backup) downloadJson(records, `gacha_local_backup_${todayStamp()}.json`);
        records = recordsFromRaw(tabState.open());
        dateFilterDirty = true;
        hideLeftover(currentUser);   // localStorage 裡如果是別人的，先收起來
        return backup;
    }

    // 流程層呼叫：讀雲端並套用，套用完成時呼叫 ctx.ready()。失敗時 throw
    // 不使用快取：快取會讓其他裝置的修改在這個分頁看不到，之後存檔又把它們覆蓋
    // check：回到分頁時的檢查，雲端沒變、或正在輸入就什麼都不做
    // background：讀不到雲端後的自動重試，開著視窗或正在改某一筆時先不換資料，晚點再試
    // refresh：其他工具剛改過雲端，一定要套用
    let resetFormOnLoad = false;   // 只有登入後第一次載入會重設表單，之後的載入都保留正在輸入的內容
    const isBusy = () => !!document.querySelector('dialog[open]') || editingRecordId !== null;
    const hasDraft = () => hasUnsavedInput(formBaseline, readFormValues());
    const canRefresh = () => !isBusy() && !sync.pending() && !tabState.isDirty(records) && !hasDraft();

    async function loadFromCloud(ctx) {
        const { uid, stale, background, check } = ctx;
        if (check && !canRefresh()) return;
        sessionStorage.removeItem(OLD_DATA_CACHE_PREFIX + uid);

        // 讀取期間別的分頁剛存檔 (localStorage 的版本變了) 就再讀一次，最多一次
        let docSnap;
        for (let attempt = 0; attempt < 2; attempt++) {
            const before = store.get(syncStampPrefix + uid);
            docSnap = await withTimeout(window.getDoc(getCloudDocRef(uid)));
            if (stale()) return;
            if (store.get(syncStampPrefix + uid) === before) break;
        }
        if (check && (!docSnap.exists() || sameStamp(cloudStampOf(docSnap.data()), tabState.getStamp()) || !canRefresh())) return;
        if (background && (isBusy() || (hasDraft() && tabState.getOwner() !== uid))) return;   // 可能要跳出詢問：別打斷正在輸入的人

        let detachedBackup = false;
        let duplicates = '';
        let dropNote = '';
        if (!tabState.attached()) {
            detachedBackup = reattachLocalRecords();
        } else records = tabState.pull(records).records;

        const data = docSnap.exists() ? docSnap.data() : null;
        const cloudStamp = cloudStampOf(data);
        const cloudRecords = data && Array.isArray(data.records) ? data.records : [];
        const oldBase = tabState.baseFor(uid);

        // 登入前在這台記的 (不屬於任何帳號)：問過再併入；持有角色清單本來就會併入，兩邊才會一致
        let adopt = false;
        if (cloudRecords.length > 0 && !oldBase && !tabState.getOwner() && records.length > 0 && tabState.hasLocalEdits(records)
            && !sameRecordSet(records, sanitizeRecords(cloudRecords).records)) {
            // 等待回答期間還沒 ready：不存檔、不背景更新
            const answer = await askAdoptLocal(sanitizeRecords(cloudRecords).records);
            if (!answer || stale()) return;
            adopt = answer === 'add';
            // 等待回答期間別的分頁可能又記了一筆，或已完成登入載入
            if (!tabState.attached()) return loadFromCloud(ctx);
            records = tabState.pull(records).records;
        }

        if (cloudRecords.length > 0 || (oldBase && data)) {
            // 本機有還沒存到雲端的修改時 (含刪光)：有同步基準就合併，沒有就以雲端為準並先備份
            const local = cloneRecords(records);
            const hasEdits = tabState.hasLocalEdits(records);
            const pendingEmpty = tabState.isPendingEmpty(records);
            const dropped = setRecords(cloudRecords);
            const cloudClean = cloneRecords(records);
            // 雲端正好是這台之前送出、沒收到回應的那一版：以它當基準，之後刪掉、改回去的才算數
            const ownWrite = !!oldBase && isOwnWrite(tabState.sentList(), cloudStamp, cloudClean);
            const loaded = resolveCloudLoad({ local, base: ownWrite ? cloudClean : oldBase, cloud: cloudClean, hasEdits, pendingEmpty });
            const { changes: offlineChanges, unsyncedLocal } = loaded;
            records = cloneRecords(loaded.records);
            const adopted = adopt && unsyncedLocal ? adoptLocalRecords(unsyncedLocal, cloudClean) : null;
            if (adopted) records = cloneRecords(adopted.records);
            ownedPage?.mergeSources((adopted || loaded).replaced, records);
            // 沒併入的也一定先備份，不管後面顯示哪一句提示
            const localDropped = !adopted && unsyncedLocal && !sameRecordSet(unsyncedLocal, cloudClean);
            if (adopted || localDropped) downloadJson(unsyncedLocal, `gacha_local_backup_${todayStamp()}.json`);
            // 刪光會清掉雲端的紀錄：先留一份雲端備份
            if (loaded.emptied && cloudClean.length > 0) downloadJson(cloudClean, `gacha_cloud_backup_${todayStamp()}.json`);
            tabState.replaceForCloud(uid, records, cloudClean, cloudStamp, !sameRecordSet(records, cloudClean), { keepSent: loaded.merged });
            ctx.ready();
            normalizeAllRecords();
            // 這台以前同步過才比對；重新登入的裝置不必每次登入都提示
            if (oldBase) duplicates = duplicateSlotsText(newDuplicateSlots(local, records));
            renderAll({ preserveDraft: background && hasDraft() });
            if (resetFormOnLoad) resetFormState();
            if (tabState.isDirty(records)) saveData();

            if (dropped > 0) {
                downloadJson(cloudRecords, `gacha_cloud_raw_${todayStamp()}.json`);
                dropNote = `雲端有 ${dropped} 筆紀錄格式不正確已略過，原始資料已下載備份`;
                showToast(dropNote, 'error');
            } else if (loaded.emptied && cloudClean.length > 0) {
                showToast('已套用離線時刪除全部紀錄的修改，刪除前的雲端紀錄已下載備份', 'info', TOAST_LONG_MS);
            } else if (offlineChanges > 0) {
                showToast(`已載入雲端紀錄，並合併 ${offlineChanges} 筆離線時的修改${conflictText(loaded.conflictRecords)}`, 'success', loaded.conflictRecords.length ? TOAST_LONG_MS : undefined);
            } else if (adopted) {
                showToast(`已載入雲端紀錄，並併入 ${unsyncedLocal.length} 筆登入前的紀錄${conflictText(adopted.conflictRecords, '雲端')}`, 'success', adopted.conflictRecords.length ? TOAST_LONG_MS : undefined);
            } else if (localDropped) {
                showToast('本機有還沒上傳的紀錄，已下載備份，並改用雲端紀錄。', 'info');
            } else {
                showToast('已載入雲端紀錄', 'success');
            }
            if (!sync.pending()) {
                saveResult.hidden = true;
                updateCloudStatus('online', '已同步雲端');
            }
        } else if (records.length > 0) {
            // 使用者回答之前不寫 localStorage 的擁有者
            const upload = confirmUploadLocalRecords(uid);
            // 等待回答期間別的分頁已完成登入載入：不要用這邊的舊內容蓋掉，重新載入一次
            if (!tabState.attached()) return loadFromCloud(ctx);
            if (upload) {
                tabState.replaceForCloud(uid, records, [], cloudStamp, true, { keepSent: true });
                ctx.ready();
                saveData();
                showToast(saveResult.textContent, 'info');
            } else {
                // 前一個帳號還沒上傳的修改，清掉前先留一份
                if (tabState.isDirty(records)) downloadJson(records, `gacha_local_backup_${todayStamp()}.json`);
                records = [];
                dateFilterDirty = true;
                tabState.replaceForCloud(uid, records, [], cloudStamp, false);
                ctx.ready();
                renderAll();
                resetFormState();
                saveResult.hidden = true;
                updateCloudStatus('online', '已同步雲端（尚無紀錄）');
                showToast('已略過上傳，本機紀錄已清空', 'info');
            }
        } else {
            tabState.replaceForCloud(uid, records, [], cloudStamp, false, { keepSent: tabState.isPendingEmpty(records) });
            ctx.ready();
            saveResult.hidden = true;
            updateCloudStatus('online', '已同步雲端（尚無紀錄）');
            if (tabState.isDirty(records)) saveData();   // 剛記就刪掉、上傳還沒有結果：再送一次，晚到的才不會留在雲端
        }
        resetFormOnLoad = false;
        const notices = (dropNote && duplicates ? dropNote + '。' : '') + (detachedBackup ? '這個分頁有還沒上傳的修改，已下載備份。' : '') + leftoverNote + duplicates;
        leftoverNote = '';
        if (notices) showToast(notices, 'info', duplicates ? TOAST_LONG_MS : undefined);
        restoreParked(uid);
    }

    // 使用者正在等的那次載入失敗 (流程層已改成「讀不到雲端」，之後會在背景自動重試)：
    // 這段期間不寫雲端，避免以本機紀錄覆蓋；修改會在下次連上雲端時合併
    function showCloudLoadFailed(error) {
        const { uid } = currentUser;
        resetFormOnLoad = false;
        console.error('[CLOUD] Load failed:', error);
        if (saveResult.hidden) updateCloudStatus('error', '讀不到雲端，暫停同步');
        else displaySaveStatus('failed');
        showToast('無法載入雲端資料，修改會先存在本機，下次連上時合併。', 'error');
        // 本機還是另一個帳號的紀錄 (有沒上傳的修改才會留到現在)：先備份再清掉，免得接下來的修改混進那個帳號
        const localOwner = tabState.attached() ? tabState.getOwner() : null;
        if (localOwner && localOwner !== uid) clearLocalCopyOfCloudRecords(localOwner, '上一個帳號還有修改沒上傳到雲端，已自動下載備份。');
        // 脫鉤的分頁要先接回 localStorage，之後的修改才真的會存在本機
        if (!tabState.attached() && !(tabState.stored() && tabState.getOwner() === uid && tabState.isDirty(records))) {
            if (reattachLocalRecords()) showToast('無法載入雲端資料；這個分頁有還沒上傳的修改，已下載備份。', 'info');
            renderAll();
            resetFormState();
        }
    }

    // ---- 回到分頁、恢復網路 ----
    let lastCloudCheck = 0;

    function checkedRecently() {
        if (Date.now() - lastCloudCheck < CLOUD_RECHECK_MS) return true;
        lastCloudCheck = Date.now();
        return false;
    }

    function syncOnReturn() {
        if (document.visibilityState === 'hidden' || !currentUser || navigator.onLine === false) return;
        if (sync.state() === 'failed') {   // 開頁時沒讀到雲端：再試一次，成功就恢復同步
            if (checkedRecently()) return;
            updateCloudStatus('saving', '正在讀取雲端…');
            return sync.reload();
        }
        if (!cloudReady() || sync.pending()) return;
        if (tabState.isDirty(records)) return sync.flush();   // 上次沒傳成功的補傳
        if (!checkedRecently()) return sync.recheck();
    }

    // 切走或關掉頁面前，把還在等待的修改馬上送出
    function flushPendingSave() {
        if (sync.pending()) sync.flush();
    }
    document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? flushPendingSave() : syncOnReturn()));
    window.addEventListener('online', syncOnReturn);

    // ---- 管理員 ----
    function setAdminMode(enabled) {
        isAdmin = enabled;
        document.body.classList.toggle('is-admin', enabled);
        adminBadge.style.display = enabled ? 'inline-block' : 'none';
    }

    // Firestore 存在 admins/{uid} 文件即為管理員 (文件由你在 Firebase Console 手動建立)
    async function checkAdminStatus(user) {
        try {
            if (!(await waitForFirebaseServices())) throw new Error('Firebase not ready');
            const snap = await window.getDoc(window.doc(window.db, ...adminPath(user.uid)));
            setAdminMode(snap.exists());
            window.MSShared?.setLiveShared?.(snap.exists());
            // 開頁時讀的是發布的檔案：管理員要用雲端最新的清單，才能修改
            if (snap.exists() && !masterEventsReady) refreshMasterEventsFromCloud();
        } catch (error) {
            console.warn('[ADMIN] 無法確認管理員身分，視為一般使用者。', error);
            setAdminMode(false);
        }
    }

    function requireAdmin() {
        if (!isAdmin || !currentUser) {
            showToast('需要管理員權限', 'error');
            return false;
        }
        return true;
    }

    // 登入確認前先鎖住表單、歷史紀錄、載入備份與初始化：登入後會換成雲端紀錄並重設表單，這時輸入的會不見。
    // 收到登入結果或登入服務逾時就解鎖；服務載入了卻一直沒回報，最多再等 10 秒
    function lockEditing(locked) {
        [form, document.querySelector('.history'), importButton, clearButton].forEach((el) => { el.inert = locked; });
    }

    // 等待 Firebase SDK 載入 (Polling)
    function initFirebaseAuth(retries = 0) {
        if (window.firebaseAuth) {
            setTimeout(() => lockEditing(false), 10000);
            window.onAuthStateChanged(window.firebaseAuth, async (user) => {
                const previousUser = currentUser;
                lockEditing(false);
                if (previousUser?.uid !== user?.uid) saveResult.hidden = true;
                currentUser = user;
                window.MSShared?.cancelLocalDataAsk?.();
                sync.detach();   // 還在路上的讀寫回來後一律不採用，排好的存檔也取消
                lastDirtyRetrySig = null;
                if (user) {
                    // 沒經過未登入就直接換帳號：先清掉前一個帳號留在這台電腦上的紀錄
                    const leftover = leftoverOwner(previousUser);
                    if (leftover && leftover !== user.uid) clearLocalCopyOfCloudRecords(leftover);
                    hideLeftover(user);
                    tabState.setUser(user.uid);   // 前一個帳號的收好之後才換
                    const userData = { uid: user.uid, displayName: user.displayName, photoURL: user.photoURL };
                    sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(userData));
                    renderAuthUI(userData);

                    updateCloudStatus('saving', '正在讀取雲端…');
                    ownedPage?.open(user);
                    resetFormOnLoad = true;
                    lastCloudCheck = 0;
                    await Promise.all([sync.attach(user.uid), checkAdminStatus(user)]);
                    renderNames();
                } else {
                    sessionStorage.removeItem(USER_CACHE_KEY);
                    renderAuthUI(null);
                    setAdminMode(false);

                    updateCloudStatus('offline', '未登入・僅存本機');

                    // 在本頁或別的頁面登出：清除留在這台電腦上的雲端紀錄
                    // 一開始就未登入的離線使用者不受影響
                    const leftover = leftoverOwner(previousUser);
                    if (leftover) {
                        const backedUp = clearLocalCopyOfCloudRecords(leftover);
                        // 有自動備份時不要用「已登出」提示蓋掉備份提示
                        if (userInitiatedLogout && !backedUp) showToast('已登出，本機上的雲端紀錄已清除', 'info');
                    } else hideLeftover(null);
                    tabState.setUser(null);
                    window.MSShared?.clearSignedOutData?.('gacha');
                    userInitiatedLogout = false;
                    ownedPage?.open(null);
                }
            });

            logoutBtn.addEventListener('click', async () => {
                try {
                    // 登出前先併入其他分頁的修改，再送出尚未儲存的變更 (含其他分頁還沒上傳的)
                    pullFromOtherTabs();
                    // 還在載入就等載入完再存；等待期間登入狀態變了就不再登出。
                    // 等太久就不知道雲端會變成怎樣 (送出的可能晚點才寫進去)，不管看起來有沒有修改都先問
                    let timedOut = false;
                    if (currentUser && sync.state() !== 'failed' && (sync.pending() || tabState.isDirty(records))) {
                        const { uid } = currentUser;
                        timedOut = await Promise.race([sync.flush().then(() => false), new Promise((resolve) => setTimeout(() => resolve(true), LOGOUT_WAIT_MS))]);
                        if (currentUser?.uid !== uid) return;
                    }
                    // 仍有修改沒存到雲端 (例如雲端連線失敗)：登出會清除本機紀錄，先讓使用者備份
                    if (timedOut || needsBackup()) {
                        const deletedAll = tabState.isPendingEmpty(records) && tabState.baseFor(tabState.getOwner())?.length > 0;
                        const backup = records.length > 0 || deletedAll;   // 剛記就刪掉、沒有別的紀錄：沒東西可備份
                        if (!confirm(
                            (records.length > 0
                                ? '有修改還沒存到雲端，登出後會從這台電腦清除。\n\n'
                                : deletedAll
                                    ? '「刪除全部紀錄」還沒存到雲端，登出後再登入，雲端的紀錄會再出現（登入後載入這份空的備份會再刪一次）。\n\n'
                                    : '剛才的修改還沒確認有沒有存到雲端，登出後再登入，刪掉的紀錄可能會再出現，請再刪一次。\n\n') +
                            (backup ? '按「確定」：先下載備份再登出。\n' : '按「確定」：登出。\n') + '按「取消」：不登出。'
                        )) return;
                        if (backup) downloadJson(records, `gacha_records_${todayStamp()}.json`);
                        tabState.markExported(records);
                    }
                    userInitiatedLogout = true;
                    const { firebaseAuth: auth, signOut } = window;
                    // 共用檔沒載入時也要能登出
                    const failed = window.MSShared?.signOutOfGoogle ? await window.MSShared.signOutOfGoogle({ auth, signOut, own: 'gacha' }) : await signOut(auth);
                    if (failed) {
                        userInitiatedLogout = false;
                        showToast(failed, 'error', TOAST_LONG_MS);
                        return;
                    }
                    sessionStorage.removeItem(USER_CACHE_KEY);
                } catch (error) {
                    userInitiatedLogout = false;
                    console.error(error);
                    showToast('登出失敗，請重新整理後再試一次。', 'error');
                }
            });

        } else if (retries < 50) {
            setTimeout(() => initFirebaseAuth(retries + 1), 100);
        } else {
            console.error('Firebase SDK not loaded after timeout.');
            lockEditing(false);
            renderAuthUI(null);   // 登入按鈕要出現，才能再試一次
            updateCloudStatus('error', '登入服務沒有回應・僅存本機');
            window.MSShared?.recoverLateLogin?.(() => window.firebaseAuth, (text) => updateCloudStatus('offline', text));
        }
    }


    // =====================================================
    // 5. 存檔 / 讀取
    // =====================================================
    // 統一儲存：一律存 LocalStorage；雲端模式再以 Debounce 寫入 Firestore
    // deleteAll：紀錄變成空的時候，是否就是使用者要刪光 (見 sync.js 的 emptied 記號)
    function saveData({ deleteAll = true } = {}) {
        dateFilterDirty = true;
        // 先併入其他分頁寫在 localStorage 的修改再寫入；雲端存檔成功後才清除「未上傳」標記。
        // 呼叫端之後都要 renderAll，併入的紀錄才會顯示
        recordsWriteFailed = false;
        records = tabState.write(records, { unsynced: true, deleteAll, uid: currentUser?.uid });

        // 雲端載入中：只存本機，載入完成後再和雲端合併
        if (cloudReady()) {
            displaySaveStatus('saving');
            sync.touch();
        } else {
            const loading = sync.state() === 'loading';
            displaySaveStatus(loading ? 'loading' : currentUser ? 'failed' : 'offline');
            if (currentUser && !loading) setTimeout(syncOnReturn);   // 開頁時沒連上雲端：趁存檔再試一次
        }
        return recordsWriteFailed || !tabState.stored() ? null : records;
    }

    function saveWithOwnedChange(before, changedIds, accountChange, add = true, editedRecordId, trashLog) {
        if (!ownedPage) return saveData();
        const uid = currentUser?.uid;
        const cloudBefore = uid && tabState.baseFor(uid)?.find(({ id }) => id === editedRecordId);
        return ownedPage.commit(saveData, (saved) => ({
            before,
            after: saved.filter(({ id }) => changedIds.has(id)).map((record) => ({ ...record })),
            add, editedRecordId, trashLog,
            accountChange: accountChange && {
                ...accountChange,
                oldNameStillUsed: saved.some(({ account }) => account === accountChange.oldName),
                targetExists: saved.some(({ id, account }) => id !== accountChange.id && account === accountChange.newName)
            },
            cancelEdit: (original, edited, showNotice) => restoreCancelledEdit(original, edited, uid, cloudBefore, showNotice),
            onAccountMove: () => showToast('這筆紀錄的持有角色仍在原帳號', 'info', TOAST_LONG_MS)
        }));
    }

    function restoreCancelledEdit(before, edited, uid, cloudBefore, showNotice) {
        pullFromOtherTabs();
        const index = records.findIndex(({ id }) => id === edited.id);
        if (!sameRecord(records[index], edited)) return CANCEL_EDIT_CONFLICT;

        records[index] = { ...before };
        if (uid) cancelledEdits.set(before.id, { uid, before, edited, cloudBefore, showNotice });
        if (!saveData()) {
            cancelledEdits.delete(before.id);
            records = records.map((record) => record.id === before.id && sameRecord(record, before) ? edited : record);
            renderAll();
            return '還原紀錄時儲存失敗，請手動確認抽卡紀錄與持有清單。';
        }
        renderAll();
        return '已取消，這筆紀錄維持原本內容';
    }

    function loadRecords() {
        const raw = tabState.open();
        let stored = null;
        if (raw) {
            try {
                stored = JSON.parse(raw);
            } catch (e) {
                console.warn('本機紀錄格式損毀，已另存備份', e);
            }
            if (!Array.isArray(stored)) {
                store.set(LOCAL_RECORDS_KEY + '_corrupt_backup', raw);
                showToast('這台電腦上的抽卡紀錄損毀，讀不出來（原始內容已另外保留）。請登入讀取雲端紀錄，或載入備份檔。', 'error', TOAST_LONG_MS);
            }
        }

        if (Array.isArray(stored) && stored.length > 0) {
            setRecords(stored);
            normalizeAllRecords();
        } else {
            // 不把空清單寫回 localStorage：別的分頁會以為紀錄被刪光
            records = [];
        }
    }


    // =====================================================
    // 6. 角色字串格式化與活動清單
    // =====================================================
    // 整理所有紀錄：活動名稱 (空白整理 + 舊名稱自動對應新名稱) 與獲得角色格式
    function normalizeAllRecords({ save = true } = {}) {
        const aliasMap = buildAliasMap();
        let hasChanges = false;
        const lib = window.CharacterPools;
        const renameCharacter = characterNameFixes && characterNameFixes.renames.size > 0 && lib
            ? (name) => lib.resolveName(characterNameFixes, name) : null;

        records.forEach((record) => {
            const cleanedEvent = normalizeName(record.event);
            const canonicalEvent = aliasMap.get(cleanedEvent) || cleanedEvent;
            if (record.event !== canonicalEvent) {
                record.event = canonicalEvent;
                hasChanges = true;
            }

            const originalNotes = record.notes || '';
            let formattedNotes = formatCharacterString(originalNotes, record.tag);
            // 角色圖鑑管理員的名稱修正：寫錯的角色名稱改成正確名稱 (每個人打開抽卡統計時改自己的紀錄)
            if (renameCharacter) formattedNotes = renameCharacters(formattedNotes, record.tag, renameCharacter);
            if (originalNotes !== formattedNotes) {
                record.notes = formattedNotes;
                hasChanges = true;
            }
        });

        if (hasChanges) {
            if (save) saveData();
            console.log('Records have been auto-normalized.');
        }
    }

    // 免費或寶珠標籤且未輸入抽數時，預設為 0
    function checkFreeTagDefault() {
        const tag = tagSelect.value;
        if ((tag === 'free' || tag === 'orb') && pullsInput.value === '') pullsInput.value = 0;
    }

    // 合併活動 (已存在的不覆蓋)，回傳新增筆數
    function mergeNewEvents(newEvents) {
        if (!Array.isArray(newEvents)) {
            showToast('合併失敗：輸入的活動列表格式不正確。', 'error');
            return 0;
        }
        const existingEventsSet = new Set(masterEvents.map((e) => e.event));
        let newEventsAdded = 0;
        newEvents.forEach((newEvent) => {
            if (!isValidEvent(newEvent)) return;
            const normalized = normalizeMasterEvent(newEvent);
            if (!existingEventsSet.has(normalized.event)) {
                masterEvents.push(normalized);
                existingEventsSet.add(normalized.event);
                newEventsAdded++;
            }
        });
        masterEvents.sort((a, b) => compareEventNamesByDate(a.event, b.event));
        dateFilterDirty = true;
        updateEventFormSelect(records);
        return newEventsAdded;
    }

    // 開頁時讀本機快取當作活動清單 (僅供顯示，masterEventsReady 不受影響)；有效回傳 true
    function loadEventsFromCache() {
        const list = GachaStorage.readEventsCache(store, (data) => dedupeMasterEvents(data.filter(isValidEvent).map(normalizeMasterEvent)));
        if (!list) return false;
        masterEvents = list;
        dateFilterDirty = true;
        normalizeAllRecords();   // 讓舊名稱對照 (aliases) 立即生效
        return true;
    }

    // 載入靜態的 events.json (備援 / 初始資料)
    async function loadStaticEvents() {
        try {
            // 先用資料庫每天的備份，讀不到才用這裡的舊檔
            const read = (url) => fetch(url).then((response) => {
                if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
                return response.json();
            });
            const data = await read('/monster-strike-gacha-data/backup/firestore/events.json').then((backup) => {
                if (!Array.isArray(backup?.events) || !backup.events.length) throw new Error('備份格式不正確');
                return backup.events;
            }).catch(() => read('events.json'));
            if (!Array.isArray(data)) throw new Error('載入的資料格式不正確');
            if (masterEvents.length > 0) return;   // 雲端清單已先讀到，不能用備援資料覆蓋
            masterEvents = dedupeMasterEvents(data.filter(isValidEvent).map(normalizeMasterEvent));
            dateFilterDirty = true;
            normalizeAllRecords();   // 讓舊名稱對照 (aliases) 立即生效
            updateEventFormSelect(records);
            renderAll();
        } catch (error) {
            console.warn('無法載入活動清單 (events.json):', error);
        }
    }

    // 一般人用每天發布三次的檔案，省 Firestore 流量；管理員，或檔案讀不到時才讀雲端
    async function openMasterEvents() {
        const shared = window.MSShared;
        if (!shared?.loadSharedDoc || shared.readsLiveShared()) return refreshMasterEventsFromCloud();
        try {
            const data = await shared.loadSharedDoc('events', () => { throw new Error('改用一般的雲端讀取'); });
            const list = Array.isArray(data?.events) ? data.events.filter(isValidEvent) : [];
            if (!list.length) throw new Error('發布的活動清單是空的');
            await waitForFirebaseServices();   // 套用舊名稱會改到紀錄，和以前一樣等登入服務就緒（或逾時）
            if (masterEventsReady) return true;   // 管理員的雲端清單已先讀到
            masterEvents = dedupeMasterEvents(list.map(normalizeMasterEvent));
            GachaStorage.writeEventsCache(store, masterEvents);
            dateFilterDirty = true;
            normalizeAllRecords();
            renderAll();
            return true;
        } catch (error) {
            return refreshMasterEventsFromCloud();
        }
    }

    // 讀取雲端活動清單；雲端沒有清單時回傳 null，讀取失敗時丟出錯誤
    async function loadMasterEventsFromCloud() {
        if (!(await waitForFirebaseServices())) throw new Error('Firebase not ready');
        const snap = await window.getDoc(getSharedEventsRef());
        knownEventsStamp = snap.exists() ? eventsStampOf(snap.data()) : null;
        if (!snap.exists()) return null;
        const list = snap.data().events;
        if (!Array.isArray(list) || list.length === 0) return null;
        return dedupeMasterEvents(list.filter(isValidEvent).map(normalizeMasterEvent));
    }

    // 用雲端活動清單取代目前清單，並讓紀錄套用舊名稱對照。
    // 讀到清單 (或確認雲端還沒有清單) 才開放管理員寫入，避免以 events.json 備援覆蓋雲端清單。
    async function refreshMasterEventsFromCloud() {
        try {
            const list = await loadMasterEventsFromCloud();
            masterEventsReady = true;
            if (!list) return true;
            masterEvents = list;
            GachaStorage.writeEventsCache(store, list);   // 只當開頁快取，不影響寫入判斷
            dateFilterDirty = true;
            normalizeAllRecords();
            renderAll();
            return true;
        } catch (error) {
            masterEventsReady = false;
            console.warn('[CLOUD] 無法載入雲端活動清單，使用 events.json', error);
            return false;
        } finally {
            updateAdminButtonsState();
        }
    }

    function updateAdminButtonsState() {
        [saveEventMasterBtn, deleteEventMasterBtn, importEventsFileBtn].forEach((btn) => {
            btn.disabled = !masterEventsReady;
            btn.title = masterEventsReady ? '' : '雲端活動清單尚未載入，暫時無法修改';
        });
    }

    // 管理員修改清單前，先重新讀取最新的雲端清單 (其他管理員可能剛改過)
    async function prepareMasterEventsForWrite() {
        if (await refreshMasterEventsFromCloud()) return true;
        showToast('無法讀取雲端活動清單，為避免覆蓋雲端資料，請稍後再試。', 'error');
        return false;
    }

    const eventsStampOf = (data) => (data && data.updatedAt && typeof data.updatedAt.toMillis === 'function'
        ? data.updatedAt.toMillis() : null);

    // 管理員：把目前的活動清單寫入雲端。
    // 雲端清單在上次讀取後被改過 (例如每天中午的爬蟲新增了活動) 就不寫入，避免把新增的活動蓋掉
    async function saveMasterEventsToCloud() {
        if (!isAdmin || !currentUser) throw new Error('需要管理員權限');
        const events = JSON.parse(JSON.stringify(masterEvents));
        const ref = getSharedEventsRef();
        await window.runTransaction(window.db, async (tx) => {
            const snap = await tx.get(ref);
            const cloudStamp = snap.exists() ? eventsStampOf(snap.data()) : null;
            if (cloudStamp !== knownEventsStamp) {
                const error = new Error('雲端活動清單在讀取後被修改過');
                error.code = 'events-changed';
                throw error;
            }
            tx.set(ref, { events, updatedAt: window.serverTimestamp() });
        });
        GachaStorage.writeEventsCache(store, events);   // 寫入雲端成功後同步更新本機快取
    }

    // 寫入活動清單失敗時的提示文字
    function masterSaveErrorMessage(error, fallback) {
        return error && error.code === 'events-changed'
            ? '雲端活動清單剛被更新過（可能是爬蟲新增了活動），沒有儲存。已重新載入，請確認後再操作一次。'
            : fallback;
    }


    // =====================================================
    // 7. 渲染
    // =====================================================
    function renderAll({ preserveDraft = false, keepEvent = false } = {}) {
        // 先更新選項。刪除或匯入後，失效的篩選不能和畫面顯示的範圍不同。
        const sortedAccounts = getSortedAccountNames();
        updateAccountFilter(sortedAccounts);
        if (dateFilterDirty) {
            updateDateFilter();
            dateFilterDirty = false;
        }
        // 帳號名稱可能就是「all」，只有第一項才代表全部帳號。
        const account = accountFilter.selectedIndex > 0 ? accountFilter.value : null;
        const date = dateFilter.value;
        const tags = Array.from(document.querySelectorAll('.tag-filter:checked')).map((cb) => cb.value);
        const filteredRecords = filterRecords(records, account, date, tags);
        const types = TAG_SHARE_ORDER.filter(({ tag }) => tags.includes(tag)).map(({ label }) => label);
        const scope = [account === null ? '全部帳號' : `「${account}」`,
            date === 'all' ? '全部日期' : date.replace('-', '/'), types.join('、') || '全部類型'].join(' · ');
        lastView = [filteredRecords, scope, (list) => filterRecords(list, account, date, tags)];
        renderTable(...lastView);
        calculateStats(filteredRecords);
        // 刪掉某活動或帳號的最後一筆紀錄時，保留新增草稿正在使用的選項。
        if (!preserveDraft) {
            const clean = !hasUnsavedInput(formBaseline, readFormValues());
            updateEventFormSelect(filteredRecords, keepEvent);
            if (!editMode) updateAccountFormSelect(sortedAccounts);
            // 選好的活動或帳號因為最後一筆被刪掉而從選單消失，不算「未儲存的輸入」
            if (clean) {
                const { event, account: formAccount } = readFormValues();
                Object.assign(formBaseline, { event, account: formAccount });
            }
        }
        updateAccountEditBtnState();
    }

    // 剛刪除的那一筆在原本的位置留一列「已刪除／復原」；資料又改過、換帳號就收掉
    function withDeletedRow(filteredRecords, matches) {
        if (lastDelete && !canUndo(lastDelete, undoState())) lastDelete = null;
        if (!lastDelete || !matches([lastDelete.record]).length) return filteredRecords;
        const next = filteredRecords.findIndex((record) => records.indexOf(record) >= lastDelete.index);
        const rows = [...filteredRecords];
        rows.splice(next < 0 ? rows.length : next, 0, lastDelete.record);
        return rows;
    }

    function deletedRow({ record, busy }) {
        const row = document.createElement('tr');
        row.className = 'deleted-row';
        row.innerHTML = `
            <td colspan="6"><div>
                <span>已刪除：${escapeHtml(getCleanEventName(record.event, record.date))}（${escapeHtml(record.account)}）${record.pulls.toLocaleString()} 抽</span>
                <button type="button" class="ms-btn ms-btn-sm" id="undo-delete-btn"${busy ? ' disabled' : ''}><i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i> 復原</button>
            </div></td>`;
        return row;
    }

    function renderTable(filteredRecords, scope, matches) {
        const rows = withDeletedRow(filteredRecords, matches);
        historyTableTitle.innerHTML = `<i class="bi bi-clock-history" aria-hidden="true"></i> 歷史紀錄 <span>${filteredRecords.length.toLocaleString()} 筆</span>`;
        $('history-scope').textContent = scope;
        $('history-empty').hidden = filteredRecords.length > 0;
        $('history-empty').textContent = records.length ? '沒有符合篩選條件的紀錄。' : '尚無紀錄，按「編輯紀錄」開始記錄抽卡。';
        $('history-table').parentElement.hidden = !rows.length;
        const pending = ownedPage?.pendingIds(filteredRecords, scope);
        const sortedRecords = [...rows].sort((a, b) => b.date.localeCompare(a.date));
        // 手機一筆占好幾行，全部攤開會有幾十個螢幕長：先列最近的，其餘按「顯示更多」
        const shown = narrowScreen.matches ? sortedRecords.slice(0, historyLimit) : sortedRecords;
        const rest = sortedRecords.length - shown.length;
        historyMoreBtn.hidden = rest === 0;
        historyMoreBtn.textContent = `顯示更多（還有 ${rest.toLocaleString()} 筆）`;
        const fragment = document.createDocumentFragment();
        shown.forEach((record) => {
            if (record === lastDelete?.record) { fragment.appendChild(deletedRow(lastDelete)); return; }
            const row = document.createElement('tr');
            if (record.tag && record.tag !== 'none') row.setAttribute('data-tag', record.tag);
            const cleanEventName = getCleanEventName(record.event, record.date);
            const actionLabel = escapeHtml(`${record.event}（${record.account}）`);
            const cleanNotes = getCleanNotes(record.notes);
            const empty = record.tag === 'orb' ? '未記錄寶珠數' : '未取得角色';
            row.innerHTML = `
                <td class="history-date">${escapeHtml(record.date)}</td>
                <td class="history-event">${escapeHtml(cleanEventName)}</td>
                <td class="history-account">${escapeHtml(record.account)}</td>
                <td class="history-pulls">${record.pulls.toLocaleString()}<span class="mobile-only"> 抽</span></td>
                <td class="history-notes">
                    <span>${cleanNotes ? notesHtml(cleanNotes, record.tag) : `<span class="no-reward">${empty}</span>`}</span>
                    ${pending?.has(record.id) ? '<span class="pending-label">待加入持有清單</span>' : ''}
                </td>
                <td class="history-actions">
                    <button type="button" class="btn btn-warning btn-sm" data-id="${record.id}" title="修改" aria-label="修改${actionLabel}"><i class="bi bi-pencil" aria-hidden="true"></i><span class="mobile-only"> 修改</span></button>
                    <button type="button" class="btn btn-danger btn-sm" data-id="${record.id}" title="刪除" aria-label="刪除${actionLabel}"><i class="bi bi-trash" aria-hidden="true"></i><span class="mobile-only"> 刪除</span></button>
                </td>`;
            fragment.appendChild(row);
        });
        tableBody.replaceChildren(fragment);
    }

    // ---- 歷史紀錄表格：拖曳表頭右側的分隔線調整欄寬 ----
    // 欄寬記在 localStorage (只是這個瀏覽器的顯示偏好，不同步到雲端)；讀寫失敗就用預設寬度
    const DEFAULT_COL_WIDTHS = { date: 110, event: 260, account: 90, pulls: 70, notes: 300, actions: 100 };
    const MIN_COL_WIDTH = 48;
    let layoutColumns;

    function readColWidths() {
        try {
            const saved = JSON.parse(store.get(COL_WIDTHS_KEY));
            const widths = { ...DEFAULT_COL_WIDTHS };
            if (saved && typeof saved === 'object') {
                Object.keys(widths).forEach((k) => {
                    const w = Number(saved[k]);
                    if (Number.isFinite(w) && w >= MIN_COL_WIDTH && w <= 2000) widths[k] = Math.round(w);
                });
            }
            return widths;
        } catch (e) {
            return { ...DEFAULT_COL_WIDTHS };
        }
    }

    function writeColWidths(widths) {
        try {
            const custom = Object.keys(widths).some((k) => widths[k] !== DEFAULT_COL_WIDTHS[k]);
            if (custom) store.set(COL_WIDTHS_KEY, JSON.stringify(widths));
            else store.remove(COL_WIDTHS_KEY);
        } catch (e) { /* 存不了就只在這次開啟期間有效 */ }
    }

    function setupTableColumnResize() {
        const table = $('history-table');
        const resetBtn = $('reset-col-widths-btn');
        if (!table) return;
        const cols = [...table.querySelectorAll('col[data-col]')];
        const headers = [...table.querySelectorAll('thead th')];
        let widths = readColWidths();

        // 各欄照設定的寬度；加總比外框窄時，多出來的寬度全部給「獲得角色」，
        // 其他欄就會剛好是拖出來的寬度 (分隔線跟著滑鼠走)
        const FILL_COL = 'notes';
        const BORDER_ALLOWANCE = 6;
        const apply = () => {
            const total = Object.values(widths).reduce((a, b) => a + b, 0) - (globalEditMode ? 0 : widths.actions);
            // 扣掉 BORDER_ALLOWANCE：每列左邊的標籤色條 (5px) 會讓表格實際寬度多幾 px，避免出現一點點橫向捲軸
            const extra = Math.max(0, (table.parentElement.clientWidth || 0) - total - BORDER_ALLOWANCE);
            cols.forEach((col) => {
                const k = col.dataset.col;
                col.style.width = (widths[k] + (k === FILL_COL ? extra : 0)) + 'px';
            });
            table.style.width = (total + extra) + 'px';
            if (resetBtn) resetBtn.hidden = !Object.keys(widths).some((k) => widths[k] !== DEFAULT_COL_WIDTHS[k]);
        };

        headers.forEach((th, i) => {
            const key = cols[i] && cols[i].dataset.col;
            if (!key) return;
            const handle = document.createElement('span');
            handle.className = 'col-resizer';
            handle.title = '拖曳調整欄寬，雙擊恢復預設';
            th.appendChild(handle);

            handle.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                const startX = e.clientX;
                // 「獲得角色」畫面上可能比設定值寬 (補滿外框)，從畫面上的寬度開始拖才不會跳一下
                const startWidth = key === FILL_COL ? Math.round(th.getBoundingClientRect().width) : widths[key];
                try { handle.setPointerCapture(e.pointerId); } catch (err) { /* 拿不到 capture 也照樣可以拖 */ }
                handle.classList.add('is-dragging');
                document.body.classList.add('col-resizing');

                const onMove = (ev) => {
                    widths[key] = Math.max(MIN_COL_WIDTH, Math.round(startWidth + ev.clientX - startX));
                    apply();
                };
                const onUp = () => {
                    handle.removeEventListener('pointermove', onMove);
                    handle.removeEventListener('pointerup', onUp);
                    handle.removeEventListener('pointercancel', onUp);
                    handle.classList.remove('is-dragging');
                    document.body.classList.remove('col-resizing');
                    writeColWidths(widths);
                };
                handle.addEventListener('pointermove', onMove);
                handle.addEventListener('pointerup', onUp);
                handle.addEventListener('pointercancel', onUp);
            });

            handle.addEventListener('dblclick', () => {
                widths[key] = DEFAULT_COL_WIDTHS[key];
                apply();
                writeColWidths(widths);
            });
        });

        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                widths = { ...DEFAULT_COL_WIDTHS };
                apply();
                writeColWidths(widths);
            });
        }
        // 視窗大小改變 (旋轉手機、拉視窗) 時重新補滿外框
        window.addEventListener('resize', apply);
        // 紀錄變多出現直向捲軸時外框內寬會變小，也要重算，否則會多出橫向捲軸
        if (typeof ResizeObserver === 'function') new ResizeObserver(apply).observe(table.parentElement);
        layoutColumns = apply;
        apply();
    }

    // 統計：「抽數 ÷ 抽到角色數」只算本家與合作 (寶珠的獲得欄位是顆數、免費活動多半 0 抽)
    const RATIO_TAGS = ['honke', 'collab'];
    const TAG_SHARE_ORDER = [
        { tag: 'honke', label: '本家', color: '#dc3545' },
        { tag: 'collab', label: '合作', color: '#6610f2' },
        { tag: 'free', label: '免費', color: '#198754' },
        { tag: 'orb', label: '寶珠', color: '#ffc107' },
        { tag: '', label: '未分類', color: '#adb5bd' }
    ];

    const formatPullsPerChar = (pulls, chars) => {
        const v = pulls / chars;
        return (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString();
    };

    // 每月投入趨勢：依月份加總抽數，新的月份在上面
    function renderTrendStats(filteredRecords) {
        const byMonth = new Map();
        filteredRecords.forEach((r) => {
            const month = r.date.slice(0, 7);
            byMonth.set(month, (byMonth.get(month) || 0) + r.pulls);
        });
        const months = [...byMonth.entries()].sort(([a], [b]) => b.localeCompare(a));
        const max = Math.max(0, ...months.map(([, pulls]) => pulls));

        let html = '<h3><i class="bi bi-graph-up" aria-hidden="true"></i> 每月投入趨勢</h3>';
        if (months.length === 0) {
            html += '<p><i>尚無資料</i></p>';
        } else {
            html += '<div class="trend-list">' + months.map(([month, pulls]) => {
                const [y, m] = month.split('-');
                const width = max > 0 ? Math.max(pulls > 0 ? 2 : 0, Math.round(pulls / max * 100)) : 0;
                return `<div class="trend-row"><span class="trend-label">${escapeHtml(y)}/${escapeHtml(m)}</span>`
                    + `<span class="trend-track"><span class="trend-bar" style="width: ${width}%"></span></span>`
                    + `<span class="trend-value">${pulls.toLocaleString()}</span></div>`;
            }).join('') + '</div>';
        }
        $('trend-stats').innerHTML = html;
    }

    // 活動類型比例：各標籤的抽數占總抽數的比例
    function renderTagShareStats(filteredRecords) {
        const total = filteredRecords.reduce((sum, r) => sum + r.pulls, 0);
        const byTag = new Map();
        filteredRecords.forEach((r) => {
            const tag = TAG_SHARE_ORDER.some((t) => t.tag === r.tag) ? r.tag : '';
            byTag.set(tag, (byTag.get(tag) || 0) + r.pulls);
        });
        const parts = TAG_SHARE_ORDER.filter((t) => (byTag.get(t.tag) || 0) > 0)
            .map((t) => ({ ...t, pulls: byTag.get(t.tag), pct: byTag.get(t.tag) / total * 100 }));

        let html = '<h3><i class="bi bi-pie-chart" aria-hidden="true"></i> 活動類型比例</h3>';
        if (total === 0) {
            html += '<p><i>尚無資料</i></p>';
        } else {
            html += '<div class="share-bar">' + parts.map((p) =>
                `<span style="width: ${p.pct}%; background-color: ${p.color}" title="${p.label} ${Math.round(p.pct)}%"></span>`).join('') + '</div>';
            html += parts.map((p) =>
                `<p><span class="share-dot" style="background-color: ${p.color}"></span>${p.label}: <strong>${p.pulls.toLocaleString()}</strong> 抽 (${Math.round(p.pct)}%)</p>`).join('');
        }
        $('tag-share-stats').innerHTML = html;
    }

    // 抽到最多的角色：跟著篩選條件，只列前 CHAR_RANK_LIMIT 名
    const CHAR_RANK_LIMIT = 20;
    function renderCharRankStats(filteredRecords) {
        const ranked = rankCharacters(filteredRecords, characterKey, (name) => nameDisplay?.characterBaseName?.(name) ?? name)
            .slice(0, CHAR_RANK_LIMIT);
        const max = ranked.length > 0 ? ranked[0].count : 0;
        let html = '<h3><i class="bi bi-trophy" aria-hidden="true"></i> 抽到最多的角色</h3>';
        if (ranked.length === 0) {
            html += '<p><i>尚無資料</i></p>';
        } else {
            html += '<div class="trend-list">' + ranked.map(({ name, count }) => {
                const shown = nameDisplay && nameDisplay.shownName(name);
                const title = shown ? `${shown.name}（原名：${name}）` : name;
                return `<div class="trend-row"><span class="trend-label char-rank-name" title="${escapeHtml(title)}">${nameHtml(name, false)}</span>`
                + `<span class="trend-track"><span class="trend-bar" style="width: ${Math.max(2, Math.round(count / max * 100))}%"></span></span>`
                + `<span class="trend-value">${count.toLocaleString()} 隻</span></div>`;
            }).join('') + '</div>';
        }
        $('char-rank-stats').innerHTML = html;
    }

    function calculateStats(filteredRecords) {
        const totalPulls = filteredRecords.reduce((sum, record) => sum + record.pulls, 0);
        $('total-pulls').textContent = totalPulls.toLocaleString();

        // 各帳號總抽數
        const accountStats = new Map();
        filteredRecords.forEach((record) => {
            accountStats.set(record.account, (accountStats.get(record.account) || 0) + record.pulls);
        });
        $('account-stats-content').innerHTML = [...accountStats].sort(([, a], [, b]) => b - a).map(([acc, pulls]) => {
            const share = totalPulls ? pulls / totalPulls * 100 : 0;
            return `<p class="account-line"><span>${escapeHtml(acc)}</span><strong>${pulls.toLocaleString()} 抽</strong>
                <span class="trend-track"><span class="trend-bar" style="width:${share}%"></span></span></p>`;
        }).join('') || '<p>尚無資料</p>';

        // 各活動總抽數
        const eventStats = Object.create(null);
        let ratioPulls = 0;
        let ratioChars = 0;
        filteredRecords.forEach((record) => {
            if (!eventStats[record.event]) {
                eventStats[record.event] = { pulls: 0, chars: 0, ratio: false, firstDate: record.date };
            }
            const stat = eventStats[record.event];
            stat.pulls += record.pulls;
            if (record.date < stat.firstDate) stat.firstDate = record.date;
            if (RATIO_TAGS.includes(record.tag)) {
                const chars = countCharacters(record.notes);
                stat.ratio = true;
                stat.chars += chars;
                ratioPulls += record.pulls;
                ratioChars += chars;
            }
        });

        $('total-characters').textContent = ratioChars.toLocaleString();
        $('average-pulls').textContent = ratioChars ? formatPullsPerChar(ratioPulls, ratioChars) : '—';
        $('average-unit').hidden = !ratioChars;
        $('ratio-range').textContent = `（共 ${ratioPulls.toLocaleString()} 抽）`;
        const scrollableContent = $('event-stats-content');

        const sortedEvents = Object.entries(eventStats).sort(([, a], [, b]) => b.firstDate.localeCompare(a.firstDate));
        if (sortedEvents.length === 0) {
            scrollableContent.innerHTML = '<p><i>尚無資料</i></p>';
        } else {
            scrollableContent.innerHTML = sortedEvents.map(([event, data]) => {
                const [year, month] = data.firstDate.split('-');
                const displayEventName = getCleanEventName(event, data.firstDate);
                const ratio = data.ratio && data.pulls > 0
                    ? `<span class="event-ratio">${data.chars.toLocaleString()} 隻${data.chars > 0 ? ` · 每隻 ${formatPullsPerChar(data.pulls, data.chars)} 抽` : ''}</span>`
                    : '';
                return `<p class="event-line"><span class="event-date">${escapeHtml(year)}/${escapeHtml(month)}</span>`
                    + `<span class="event-body">${escapeHtml(displayEventName)}</span>${ratio}<strong>${data.pulls.toLocaleString()} 抽</strong></p>`;
            }).join('');
        }

        renderTrendStats(filteredRecords);
        renderTagShareStats(filteredRecords);
        renderCharRankStats(filteredRecords);
    }

    // keepEvent：改統計篩選時，表單已選的活動就算不在範圍內也留著，填到一半的內容才不會少掉活動
    function updateEventFormSelect(recordsToUse, keepEvent = false) {
        const currentEvent = eventSelect.value;
        const selectedDate = dateFilter.value;
        // 自己紀錄裡的活動也要照「日期範圍」篩選：儲存、取消、刪除後重設表單時傳進來的是全部紀錄，
        // 沒有這一步，選了月份後下拉選單會突然混進其他月份的活動
        const inRange = selectedDate === 'all' ? recordsToUse : recordsToUse.filter((r) => r.date.startsWith(selectedDate));
        const userEventNames = [...new Set(inRange.map((r) => r.event))];

        let filteredMasterEvents = masterEvents;
        if (selectedDate !== 'all') {
            filteredMasterEvents = masterEvents.filter((e) => getEventDate(e).startsWith(selectedDate));
        }

        const masterEventNames = filteredMasterEvents.map((e) => e.event);
        const kept = keepEvent && currentEvent && currentEvent !== '--new--' ? [currentEvent] : [];
        const names = [...new Set([...userEventNames, ...masterEventNames, ...kept])];
        // 新的在上面：先比月份，同月再比活動日期 (清單的日期，沒有就用自己紀錄裡最早的)
        const dates = new Map();
        records.forEach((r) => { if (!dates.has(r.event) || r.date < dates.get(r.event)) dates.set(r.event, r.date); });
        masterEvents.forEach((e) => { const date = getEventDate(e); if (date) dates.set(e.event, date); });
        const monthOf = (name) => extractEventDate(name) || (dates.get(name) || '').slice(0, 7);
        const allEventNames = names.sort((a, b) => monthOf(b).localeCompare(monthOf(a))
            || (dates.get(b) || '').localeCompare(dates.get(a) || '') || a.localeCompare(b));

        eventSelect.innerHTML = '';
        const fragment = document.createDocumentFragment();
        fragment.appendChild(placeholderOption('-- 選擇活動 --'));
        const newOption = document.createElement('option');
        newOption.value = '--new--';
        newOption.textContent = '-- 新增活動 --';
        newOption.style.fontStyle = 'italic';
        newOption.style.color = 'var(--ms-accent-text)';
        fragment.appendChild(newOption);
        allEventNames.forEach((name) => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            fragment.appendChild(option);
        });
        eventSelect.appendChild(fragment);

        if (allEventNames.includes(currentEvent)) eventSelect.value = currentEvent;
        else if (!editMode) eventSelect.value = '';
    }

    // 選單的第一項只是提示：預設停在「新增」的話，再選一次「新增」瀏覽器不會通知，輸入框就不會出現
    function placeholderOption(text) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = text;
        return option;
    }

    function updateAccountFilter(sortedAccounts) {
        const currentFilterValue = accountFilter.selectedIndex > 0 ? accountFilter.value : null;
        accountFilter.innerHTML = '<option value="all">全部帳號</option>';
        sortedAccounts.forEach((name) => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            accountFilter.appendChild(option);
        });
        accountFilter.selectedIndex = sortedAccounts.indexOf(currentFilterValue) + 1;
    }

    // 合作活動在月份選單中顯示的名稱 (移除日期前綴，必要時截斷「×」前面的部分)
    function getCollabDisplayName(name) {
        let clean = name.replace(/^\d{4}[-年/]\d{1,2}月?\s*/, '');
        if (clean.includes('×') && !TRUNCATION_EXCEPTIONS.some((ex) => clean.includes(ex))) {
            const parts = clean.split('×');
            if (parts.length > 1) clean = parts[parts.length - 1];
        }
        return clean.trim();
    }

    // 日期篩選：年份 + 月份合併成一個選單，月份會標出當月的合作活動
    function updateDateFilter() {
        const currentFilterValue = dateFilter.value;
        const dates = new Set();

        // 已知是「合作」的活動名稱 (來自官方清單或使用者紀錄)
        const knownCollabEvents = new Set();
        records.forEach((r) => { if (r.tag === 'collab') knownCollabEvents.add(r.event); });
        masterEvents.forEach((e) => { if (e.tag === 'collab') knownCollabEvents.add(e.event); });

        // 候選活動：官方清單 + 不在清單內的使用者紀錄
        const candidateEvents = [...masterEvents];
        const candidateNames = new Set(masterEvents.map((e) => e.event));
        records.forEach((r) => {
            if (!candidateNames.has(r.event)) {
                candidateNames.add(r.event);
                candidateEvents.push({ event: r.event, date: r.date, tag: r.tag });
            }
        });

        const collectDates = (dateStr) => {
            if (!dateStr || typeof dateStr !== 'string') return;
            const match = dateStr.match(/^(\d{4})-(\d{2})/);
            if (match) {
                dates.add(match[1]);
                dates.add(`${match[1]}-${match[2]}`);
            }
        };
        records.forEach((r) => collectDates(r.date));
        masterEvents.forEach((e) => collectDates(getEventDate(e)));

        // 依年份分組
        const dateTree = {};
        [...dates].sort().reverse().forEach((d) => {
            if (d.length === 4) {
                if (!dateTree[d]) dateTree[d] = [];
            } else {
                const y = d.substring(0, 4);
                if (!dateTree[y]) dateTree[y] = [];
                dateTree[y].push(d);
            }
        });

        const fragment = document.createDocumentFragment();
        const addOptionTo = (value, text, bold = false) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = text;
            if (bold) option.style.fontWeight = 'bold';
            fragment.appendChild(option);
        };

        addOptionTo('all', '全部日期');
        Object.keys(dateTree).sort().reverse().forEach((year) => {
            addOptionTo(year, `${year}年 (全)`, true);

            dateTree[year].sort().reverse().forEach((monthStr) => {
                const monthNum = parseInt(monthStr.split('-')[1], 10);
                let displayText = `${year}年${monthNum}月`;

                const collabNames = candidateEvents
                    .filter((e) => getEventDate(e).startsWith(monthStr) && knownCollabEvents.has(e.event))
                    .map((e) => e.event);

                if (collabNames.length > 0) {
                    const finalUniqueNames = [...new Set([...new Set(collabNames)].map(getCollabDisplayName))];
                    const eventNamesStr = finalUniqueNames.join(' / ');
                    const displayName = eventNamesStr.length > COLLAB_NAME_MAX_LENGTH
                        ? eventNamesStr.substring(0, COLLAB_NAME_MAX_LENGTH) + '...'
                        : eventNamesStr;
                    displayText += ` | 合作：${displayName}`;
                }
                addOptionTo(monthStr, displayText);
            });
        });

        dateFilter.innerHTML = '';
        dateFilter.appendChild(fragment);
        if (hasSelectOption(dateFilter, currentFilterValue)) dateFilter.value = currentFilterValue;
    }

    function updateAccountFormSelect(sortedAccounts, options = { isEditMode: false }) {
        const currentAccount = accountSelect.value;
        cancelNewAccount.style.display = sortedAccounts.length ? '' : 'none';   // 還沒有帳號可選，不必退回選單
        accountSelect.innerHTML = '';
        const fragment = document.createDocumentFragment();
        const defaultOption = document.createElement('option');
        if (options.isEditMode) {
            defaultOption.value = '--batch--';
            defaultOption.textContent = '-- 全部帳號 (僅編輯) --';
            defaultOption.style.color = 'var(--ms-accent-text)';
        } else {
            fragment.appendChild(placeholderOption('-- 選擇帳號 --'));
            defaultOption.value = '--new--';
            defaultOption.textContent = '-- 新增帳號 --';
            defaultOption.style.fontStyle = 'italic';
            defaultOption.style.color = 'var(--ms-accent-text)';
        }
        fragment.appendChild(defaultOption);
        sortedAccounts.forEach((name) => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            fragment.appendChild(option);
        });
        accountSelect.appendChild(fragment);

        if (hasSelectOption(accountSelect, currentAccount)) accountSelect.value = currentAccount;
        else if (!options.isEditMode) accountSelect.value = '';
    }

    function updateAccountEditBtnState() {
        if (!editAccountBtn) return;
        const selectedAccount = accountSelect.value;
        if (editMode) {
            editAccountBtn.title = '編輯帳號資訊或新增記錄';
        } else {
            editAccountBtn.title = (!selectedAccount || selectedAccount === '--new--') ? '輸入新帳號名稱' : '切換到新增帳號輸入';
        }
        editAccountBtn.style.display = 'block';
    }


    // =====================================================
    // 8. 表單模式 (新增 / 編輯 / 帳號)
    // =====================================================
    function showAccountSelectUI() {
        accountSelectGroup.style.display = 'flex';
        accountInputGroup.style.display = 'none';
        isAddingNewAccount = false;
        editingAccountOriginal = null;
        if (accountSelect.value === '--new--') accountSelect.value = '';
        updateAccountEditBtnState();
    }

    function showAccountInputUI({ focus = true } = {}) {
        accountSelectGroup.style.display = 'none';
        accountInputGroup.style.display = 'block';
        isAddingNewAccount = true;
        if (focus) accountInput.focus({ preventScroll: true });
        updateAccountEditBtnState();
    }

    // 新增紀錄時的帳號欄；還沒有任何帳號就直接給輸入框
    function resetAccountField() {
        const accounts = getSortedAccountNames();
        showAccountSelectUI();
        updateAccountFormSelect(accounts, { isEditMode: false });
        accountSelect.value = '';
        accountInput.value = '';
        if (!accounts.length) showAccountInputUI({ focus: false });
        updateAccountEditBtnState();
    }

    function showEventSelectUI() {
        eventSelect.style.display = 'block';
        eventInputGroup.style.display = 'none';
        isAddingNewEvent = false;
    }

    function showEventInputUI() {
        eventSelect.style.display = 'none';
        eventInputGroup.style.display = 'block';
        isAddingNewEvent = true;
        eventInput.value = '';
        eventInput.focus();
    }

    function togglePullFields(enabled) {
        pullsInput.disabled = !enabled;
        notesInput.disabled = !enabled;
        pullsAddBtn.disabled = !enabled;
        if (enabled) {
            pullsInput.classList.remove('field-disabled');
            notesInput.classList.remove('field-disabled');
        } else {
            pullsInput.classList.add('field-disabled');
            notesInput.classList.add('field-disabled');
            pullsInput.value = '';
            notesInput.value = '';
        }
    }

    // 讀取實際會送出的欄位。隱藏的輸入框可能留有舊值，切換成空白輸入框本身不算修改。
    function readFormValues() {
        return {
            date: dateInput.value, tag: tagSelect.value,
            event: isAddingNewEvent ? eventInput.value : eventSelect.value === '--new--' ? '' : eventSelect.value,
            account: isAddingNewAccount ? accountInput.value : accountSelect.value === '--new--' ? '' : accountSelect.value,
            pulls: pullsInput.value, notes: notesInput.value,
            endDate: isAdmin ? eventEndDateInput.value : '',
            badInput: pullsInput.validity.badInput || dateInput.validity.badInput || (isAdmin && eventEndDateInput.validity.badInput)
        };
    }

    function guardForm(action, dirty = hasUnsavedInput(formBaseline, readFormValues())) {
        if (!globalEditMode || !dirty) return action();
        discardDialog.returnValue = '';
        discardDialog.addEventListener('close', () => {
            if (discardDialog.returnValue === 'discard' && globalEditMode) action();
        }, { once: true });
        discardDialog.showModal();
    }

    function warnBeforeUnload(e) {
        e.preventDefault();
        e.returnValue = true;
    }

    function updateFormHint() {
        const dirty = hasUnsavedInput(formBaseline, readFormValues());
        if (globalEditMode && dirty) window.addEventListener('beforeunload', warnBeforeUnload);
        else window.removeEventListener('beforeunload', warnBeforeUnload);
        $('record-save-hint').textContent = dirty ? '有未儲存的輸入' : editMode ? '正在修改紀錄' : '新增紀錄';
        $('record-save-hint').classList.toggle('unsaved', dirty);
        if (dirty && !saveResult.classList.contains('save-error')) saveResult.hidden = true;
    }

    function rememberForm() {
        formBaseline = readFormValues();
        updateFormHint();
    }

    function resetFormState() {
        if (discardDialog.open) discardDialog.close('');   // 換人時還開著：不接著做前一個人的動作
        editMode = false;
        editEventName = null;
        editingRecordId = null;
        editingFromTable = false;
        form.reset();
        tagSelect.value = 'none';
        dateInput.value = todayStamp();
        submitBtnText.textContent = '儲存紀錄';
        cancelEditBtn.style.display = 'none';
        togglePullFields(true);
        showEventSelectUI();
        updateEventFormSelect(records);
        eventSelect.value = '';
        isAddingNewEvent = false;
        handleEventSelectChange();
        resetAccountField();
        renderCharPicker();
        rememberForm();
    }

    function enterAddMode() {
        editMode = false;
        editingRecordId = null;
        editingFromTable = false;
        submitBtnText.textContent = '儲存紀錄';
        cancelEditBtn.style.display = 'inline-block';
        editEventBtn.style.display = 'none';
        showEventInputUI();
        eventInput.value = '';
        eventEndDateInput.value = '';   // 新活動不要沿用上一個活動的結束日
        dateInput.value = todayStamp();
        tagSelect.value = 'none';
        togglePullFields(true);
        pullsInput.value = '';
        notesInput.value = '';
        resetAccountField();
        showToast('請輸入新活動資訊', 'info');
        renderCharPicker();
        rememberForm();
    }

    // 活動選單選了「新增活動」：換成輸入框。已經填的帳號、抽數、角色都留著，只清掉上一個活動自動帶入的欄位
    function startNewEvent() {
        cancelEditBtn.style.display = 'inline-block';
        editEventBtn.style.display = 'none';
        showEventInputUI();
        eventEndDateInput.value = '';
        if (dateInput.value === formBaseline.date) dateInput.value = todayStamp();
        if (tagSelect.value === formBaseline.tag) tagSelect.value = 'none';
        if (pullsInput.value === formBaseline.pulls) pullsInput.value = '';
        const { event, date, tag, endDate } = readFormValues();
        Object.assign(formBaseline, { event, date, tag, endDate, pulls: '' });
        renderCharPicker();
        updateFormHint();
    }

    function enterAccountEditMode() {
        const accountName = accountSelect.value;
        if (!accountName || accountName === '--new--') {
            showAccountInputUI();
            accountInput.value = '';
        } else if (accountName === '--batch--') {
            showToast('請先選擇一個特定的帳號進行編輯或取消編輯模式', 'error');
        } else {
            showAccountInputUI();
            accountInput.value = accountName;
            // 編輯模式下修改帳號名稱：記住原本的帳號，儲存時把「這一筆」移到新帳號下
            if (editMode) editingAccountOriginal = accountName;
        }
    }

    function enterEditMode(record) {
        const eventName = record?.event ?? eventSelect.value;
        if (eventName === '--new--' || !eventName) {
            enterAddMode();
            return;
        }
        showAccountSelectUI();
        editMode = true;
        editEventName = eventName;
        editingRecordId = record?.id ?? null;
        editingFromTable = editingRecordId !== null;
        submitBtnText.textContent = '更新紀錄';
        cancelEditBtn.style.display = 'inline-block';
        editEventBtn.style.display = 'none';
        showEventInputUI();
        updateAccountFormSelect(getSortedAccountNames(), { isEditMode: true });
        loadRecordForEdit(record?.account ?? '--batch--');
        showToast('進入編輯模式', 'info');
    }

    // 找出編輯對象：從表格進入時優先用 id，其餘以「活動 + 帳號」尋找
    function findRecordForEdit(accountName) {
        if (editingRecordId !== null) {
            const byId = records.find((r) => r.id === editingRecordId);
            if (byId && byId.account === accountName && byId.event === editEventName) return byId;
        }
        return records.find((r) => r.event === editEventName && r.account === accountName);
    }

    function loadRecordForEdit(accountName) {
        if (!editMode) return;
        accountSelect.value = accountName;
        eventInput.value = editEventName;
        let recordToLoad = null;
        if (accountName === '--batch--') {
            editingRecordId = null;
            editingFromTable = false;
            togglePullFields(false);
            recordToLoad = records.find((r) => r.event === editEventName) || masterEvents.find((e) => e.event === editEventName);
        } else {
            togglePullFields(true);
            const target = findRecordForEdit(accountName);
            editingRecordId = target?.id ?? null;
            recordToLoad = target || masterEvents.find((e) => e.event === editEventName);
        }

        // 活動結束日只存在活動清單，不在紀錄裡：一律從活動清單帶出。
        // 從表格的編輯按鈕進來時不會觸發活動選單的 change，沒有這一行結束日會是空的，
        // 管理員接著按「儲存活動到清單」就會把原本的結束日清掉
        const masterEntry = masterEvents.find((e) => e.event === editEventName);
        eventEndDateInput.value = (masterEntry && masterEntry.endDate) || '';

        if (recordToLoad) {
            dateInput.value = recordToLoad.date || '';
            tagSelect.value = recordToLoad.tag || 'none';
            if (accountName !== '--batch--') {
                // 嚴格檢查 undefined / null，確保 0 抽能被保留
                pullsInput.value = (recordToLoad.pulls !== undefined && recordToLoad.pulls !== null) ? recordToLoad.pulls : '';
                notesInput.value = recordToLoad.notes || '';
            }
        } else {
            dateInput.value = '';
            tagSelect.value = 'none';
            pullsInput.value = '';
            notesInput.value = '';
        }
        updateAccountEditBtnState();
        renderCharPicker();
        rememberForm();
    }

    function handleEventSelectChange() {
        const selectedEventName = eventSelect.value;

        // 總是顯示編輯按鈕，讓使用者可以隨時切換到輸入模式修改活動名稱
        editEventBtn.style.display = 'block';

        if (selectedEventName && selectedEventName !== '--new--') {
            const m = masterEvents.find((e) => e.event === selectedEventName);
            const dateToUse = m ? m.date : '';
            let tagToUse = m ? m.tag : '';

            // 官方清單沒標籤時，嘗試從歷史紀錄找
            if (!tagToUse) {
                const recordWithTag = records.find((r) => r.event === selectedEventName && r.tag);
                if (recordWithTag) tagToUse = recordWithTag.tag;
            }

            // 上一場留下來的日期、標籤不帶到別的活動；自己填的照留
            const past = records.find((r) => r.event === selectedEventName);
            if (dateToUse) dateInput.value = dateToUse;
            else if (carried && dateInput.value === carried.date) dateInput.value = past?.date || todayStamp();
            if (!tagToUse && carried && tagSelect.value === carried.tag) tagSelect.value = 'none';
            carried = null;
            eventEndDateInput.value = (m && m.endDate) || '';
            if (tagToUse) {
                tagSelect.value = tagToUse;
                checkFreeTagDefault();
            }
        }
    }

    function handleFormSubmit(e) {
        e.preventDefault();
        if (!globalEditMode) { showToast('請先點上方的「編輯紀錄」', 'info'); return; }

        const date = dateInput.value;
        const tag = tagSelect.value;
        const pulls = parseInt(pullsInput.value, 10);
        const notes = formatCharacterString(joinRosterNames(notesInput.value), tag);

        let event;
        if (isAddingNewEvent || editMode) {
            event = normalizeName(eventInput.value);
        } else {
            event = eventSelect.value;
        }
        const account = isAddingNewAccount ? accountInput.value.trim() : accountSelect.value;

        if (!date) { showToast('請選擇日期', 'error'); return; }
        if (!event || event === '--new--') { showToast('請輸入或選擇有效的活動', 'error'); return; }
        if (isAddingNewAccount && !account) { showToast('請輸入新帳號名稱', 'error'); return; }
        if (!account || account === '--new--') { showToast('請輸入或選擇有效的帳號', 'error'); return; }
        if (account !== '--batch--' && (isNaN(pulls) || pulls < 0)) { showToast('請輸入有效的抽數', 'error'); return; }

        const accountUsed = account;
        const added = !editMode;
        const fromTable = editingFromTable;
        const before = [];
        const changedIds = new Set();
        let accountChange;
        let editedRecordId;

        if (editMode) {
            if (account === '--batch--') {
                // 改名或改日期後，會不會和其他紀錄變成「同日、同活動、同帳號」
                const affected = records.filter((r) => r.event === editEventName);
                const affectedIds = affected.map((r) => r.id);
                // 只套用真的改過的欄位：各帳號原本的日期、標籤可能不同，只改活動名稱時不能一起蓋掉
                const changes = { event };
                if (date !== formBaseline.date) changes.date = date;
                if (tag !== formBaseline.tag) changes.tag = tag;
                const proposed = affected.map((r) => ({ ...r, ...changes }));
                const conflicts = [...new Set(proposed
                    .filter((r, i) => proposed.findIndex((o) => o.account === r.account && o.date === r.date) !== i
                        || findDuplicateRecord(r, affectedIds))
                    .map((r) => r.account))];
                if (conflicts.length > 0) {
                    showToast(`無法更新：${conflicts.join('、')} 會出現同一天、同一活動的重複紀錄。`, 'error');
                    return;
                }
                records.forEach((r) => {
                    if (r.event === editEventName) {
                        before.push({ ...r });
                        changedIds.add(r.id);
                        Object.assign(r, changes);
                    }
                });
            } else {
                // 帳號名稱被改過時，用原本的帳號找出要更新的那一筆 (只把這一筆移到新帳號下)
                const sourceAccount = (isAddingNewAccount && editingAccountOriginal) ? editingAccountOriginal : account;
                const recordToUpdate = records.find((r) => r.id === editingRecordId && r.event === editEventName)
                    || findRecordForEdit(sourceAccount);
                if (findDuplicateRecord({ date, event, account }, recordToUpdate ? [recordToUpdate.id] : [])) {
                    showToast(`錯誤：${account} 在 ${date} 已有這個活動的紀錄。`, 'error');
                    return;
                }
                if (recordToUpdate) {
                    editedRecordId = recordToUpdate.id;
                    before.push({ ...recordToUpdate });
                    changedIds.add(recordToUpdate.id);
                    if (recordToUpdate.account !== account) {
                        accountChange = { id: recordToUpdate.id, oldName: recordToUpdate.account, newName: account };
                    }
                    recordToUpdate.account = account;
                    recordToUpdate.event = event;
                    recordToUpdate.date = date;
                    recordToUpdate.tag = tag;
                    recordToUpdate.pulls = pulls;
                    recordToUpdate.notes = notes;
                } else {
                    const id = generateRecordId();
                    records.push({ id, date, event, account, pulls, notes, tag });
                    changedIds.add(id);
                }
            }
        } else {
            if (findDuplicateRecord({ date, event, account })) {
                showToast('錯誤：該筆紀錄已存在。', 'error');
                return;
            }
            const id = generateRecordId();
            records.push({ id, date, event, account, pulls, notes, tag });
            changedIds.add(id);
        }

        saveWithOwnedChange(before, changedIds, accountChange, true, editedRecordId);
        showRecordResult(account === '--batch--' ? `已更新 ${changedIds.size} 筆紀錄` : before.length ? '紀錄已更新' : '已新增紀錄');
        resetFormState();
        renderAll();

        if (!editMode && accountUsed && accountUsed !== '--batch--' && hasSelectOption(accountSelect, accountUsed)) {
            showAccountSelectUI();
            accountSelect.value = accountUsed;
        }
        // 連記幾個帳號時不用再找一次活動：剛新增的活動、日期、標籤留著，只清抽數與角色
        if (added && hasSelectOption(eventSelect, event)) {
            eventSelect.value = event;
            dateInput.value = date;
            tagSelect.value = tag;
            carried = { date, tag };
            eventEndDateInput.value = masterEvents.find((e) => e.event === event)?.endDate || '';
            checkFreeTagDefault();
            renderCharPicker();
        }
        rememberForm();
        // 手機的清單很長：從某一筆按「修改」進來的，存完回到那一筆
        if (fromTable && narrowScreen.matches) {
            tableBody.querySelector(`[data-id="${editedRecordId}"]`)?.closest('tr').scrollIntoView({ block: 'center' });
        }
    }

    // ---- 復原刪除 ----
    const undoState = () => ({ records, uid: currentUser?.uid ?? null, owner: tabState.getOwner(), attached: tabState.attached() });
    const UNDO_STALE = '刪除之後資料又改過，沒有復原。請自己再記一次。';

    // 把紀錄放回去。成功回傳 null，不能復原時回傳原因；由 sync.run 執行，不和上傳交錯
    async function restoreDeletedRecord(undo, stale) {
        const drop = () => { if (lastDelete === undo) lastDelete = null; return UNDO_STALE; };   // 等待時又刪了別筆，那筆的復原列要留著
        pullFromOtherTabs();
        if (!canUndo(undo, undoState())) return drop();
        const { record, uid } = undo;
        const cloudBefore = uid ? tabState.baseFor(uid)?.find(({ id }) => id === record.id) : undefined;
        // 刪除已經上傳：先確認別台沒有再改過。刪除後還沒上傳過的 (版本和雲端那份都沒變) 放回去就好，不必連線
        const notUploaded = sameRecord(cloudBefore, undo.cloudBefore) && sameStamp(tabState.getStamp(), undo.stamp);
        if (uid && !notUploaded && !sameRecord(cloudBefore, record)) {
            if (sync.state() === 'loading') return '雲端載入中，請稍後再按一次「復原」。';
            let stamp;
            try {
                const snap = await withTimeout(window.getDoc(getCloudDocRef(uid)));
                stamp = cloudStampOf(snap.exists() ? snap.data() : null);
            } catch (error) {
                console.warn('[UNDO] 讀不到雲端', error);
                return '讀不到雲端，暫時不能復原。連上網路後再按一次「復原」。';
            }
            if (stale()) return UNDO_STALE;
            pullFromOtherTabs();
            if (!canUndo(undo, undoState()) || !sameStamp(stamp, tabState.getStamp())) return drop();
        }
        records = [...records];
        records.splice(undo.index, 0, { ...record });
        lastDelete = null;
        // 上傳時再比對一次 (見 sync.js 的 rollbacks)：這段空檔別台又改了同一筆，就保留別台的
        if (uid) cancelledEdits.set(record.id, { uid, before: record, edited: undefined, cloudBefore, showNotice() {} });
        if (saveData()) return null;
        cancelledEdits.delete(record.id);
        records = records.filter(({ id }) => id !== record.id);
        lastDelete = undo;
        return saveResult.textContent;
    }

    async function undoDelete() {
        const undo = lastDelete;
        if (!undo || undo.busy) return;
        undo.busy = true;
        renderNames();
        let problem = '復原失敗，請重新整理後確認資料。';
        try {
            await undo.owned;   // 刪除時的持有清單還沒處理完就先等它
            problem = await sync.run(({ stale }) => restoreDeletedRecord(undo, stale));
            if (problem === undefined) {   // 等待時登出或換帳號了
                problem = UNDO_STALE;
                if (lastDelete === undo) lastDelete = null;
            }
        } catch (error) {
            console.error('[UNDO]', error);
        }
        undo.busy = false;
        renderAll({ preserveDraft: editingRecordId !== null || hasUnsavedInput(formBaseline, readFormValues()) });
        if (problem) { showToast(problem, 'error', TOAST_LONG_MS); return; }
        showRecordResult('紀錄已復原');
        const { trashLog } = undo;
        if (ownedPage && !trashLog.done) {
            showToast('紀錄已復原。刪除時持有清單沒有更新完成，請到「我的角色」確認角色。', 'info', TOAST_LONG_MS);
        } else if (trashLog.trashed.length) {
            const result = await ownedPage.restoreTrashed(trashLog);
            if (result) showToast(`已復原紀錄與 ${result.restored} 隻持有角色`
                + (result.skipped ? `；另外 ${result.skipped} 隻之後又改過，維持現狀` : ''), 'success', result.skipped ? TOAST_LONG_MS : undefined);
        }
    }

    function handleTableClick(e) {
        if (!globalEditMode) return;
        if (e.target.closest('#undo-delete-btn')) { undoDelete(); return; }
        const deleteButton = e.target.closest('.btn-danger');
        const editButton = e.target.closest('.btn-warning');

        if (deleteButton) {
            const idToDelete = Number(deleteButton.getAttribute('data-id'));
            const deletingCurrent = editingRecordId === idToDelete;
            const remove = () => {
                const target = records.find((record) => record.id === idToDelete);
                if (!target) return;
                const notes = getCleanNotes(target.notes);
                if (!confirm(`確定要刪除這筆紀錄嗎？\n\n${target.date}　${getCleanEventName(target.event, target.date)}\n${target.account}　${target.pulls} 抽${notes ? `\n${notes}` : ''}`)) return;
                const before = records.filter((record) => record.id === idToDelete);
                const index = records.findIndex((record) => record.id === idToDelete);
                records = records.filter((record) => record.id !== idToDelete);
                const deleting = undoState();
                const cloudBefore = deleting.uid ? tabState.baseFor(deleting.uid)?.find(({ id }) => id === idToDelete) : undefined;
                const stamp = tabState.getStamp();
                const trashLog = { rid: idToDelete, trashed: [], done: false };
                const owned = saveWithOwnedChange(before, new Set([idToDelete]), null, false, undefined, trashLog);
                const { uid, owner } = undoState();
                lastDelete = rememberDelete?.({ record: before[0], index, after: records, uid, owner }) || null;
                if (lastDelete) Object.assign(lastDelete, { owned, trashLog, cloudBefore, stamp });
                if (deletingCurrent) resetFormState();
                renderAll({ preserveDraft: !deletingCurrent && hasUnsavedInput(formBaseline, readFormValues()) });
                showRecordResult('紀錄已刪除');
                if (lastDelete) $('undo-delete-btn')?.focus({ preventScroll: true });
            };
            if (deletingCurrent) guardForm(remove);
            else remove();
        } else if (editButton) {
            const idToEdit = Number(editButton.getAttribute('data-id'));
            guardForm(() => {
                const recordToEdit = records.find((r) => r.id === idToEdit);
                if (!recordToEdit) return;
                eventSelect.value = recordToEdit.event;
                enterEditMode(recordToEdit);
                window.scrollTo({ top: 0, behavior: 'smooth' });
                showToast('請在上方表單編輯', 'info');
            });
        }
    }


    // =====================================================
    // 8-1. 卡池角色按鈕：選好活動後，把這個活動可以抽到的角色列成按鈕，點一下加進「獲得角色」
    //   卡池資料在角色圖鑑 (pools.js、pools.json)；讀不到時不顯示按鈕，照常手動輸入
    //   合作活動另外列出這個活動之前記過的角色
    // =====================================================
    let characterPools = [];
    let rosterNames = [];   // 名冊的所有名稱 (給 joinRosterNames 認含空白的名稱)
    // 果實分配的註記與同名編號：「虹夏-2(擊種)」→「虹夏」(和角色圖鑑、果實分配的解析一致)
    //   規則由角色圖鑑的 pools.js 提供；沒載入時只去前後空白 (此時卡池按鈕本來就不顯示)
    const baseCharacterName = (name) => (window.CharacterPools ? window.CharacterPools.baseCharacterName(name) : name.trim());
    // 輸入框以空白、逗號分隔角色，名稱裡的空白要拿掉 (「Two for all」→「Twoforall」)，結尾的逗號也拿掉
    const pickerName = (name) => name.replace(/\s+/g, '').replace(/[,，、]+$/, '');

    async function loadCharacterPools() {
        const lib = window.CharacterPools;
        if (!lib) return;   // 角色圖鑑的 pools.js 沒載入
        try {
            // no-cache：卡池剛更新時不要讀到 GitHub Pages 快取的舊版
            const res = await fetch(CHARACTER_POOLS_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            characterPools = lib.readPools(await res.json());
            renderCharPicker();
        } catch (e) {
            console.warn('[POOLS] 讀不到角色圖鑑的卡池，獲得角色請手動輸入', e);
        }
        // 管理員在角色圖鑑做的名稱修正 (shared/characters)：
        //   紀錄裡寫錯的名稱改成正確名稱 (normalizeAllRecords，有改到時照常存檔、同步雲端)，「之前記過」也用修正後的名稱
        try {
            // 這份會改到使用者的紀錄，一定直接讀雲端：發布的檔案可能還留著管理員已取消的改名
            if (!lib.readNameFixes || !(await waitForFirebaseServices())) return;
            const snap = await window.getDoc(window.doc(window.db, ...sharedCharactersPath()));
            characterNameFixes = lib.readNameFixes(snap.exists() ? snap.data() : null);
            if (nameDisplay) nameDisplay.setFixes(characterNameFixes);
            if (characterNameFixes.renames.size > 0) {
                normalizeAllRecords();
                renderAll();
            }
            renderCharPicker();   // 有名稱修正時上面的 renderAll 已經重畫
        } catch (e) {
            console.warn('[POOLS] 讀不到角色名稱修正，照紀錄原樣顯示', e);
        }
    }

    // ---- 角色名稱顯示 (進化前／各階段／最終形態)：設定各工具共用，選單要名冊讀到才出現 ----
    const nameModeSelect = $('name-mode-select');
    const readRawSetting = (key) => window.localStorage.getItem(key);

    async function loadNameDisplay() {
        // pools.js / display.js 沒載入、是舊版，或 index.html 是舊版：不出現選單
        if (!nameDisplay || !nameModeSelect || nameDisplay.modes.length === 0) return;
        try {
            const res = await fetch(CHARACTER_ROSTER_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const roster = await res.json();
            nameDisplay.setRoster(roster);
            rosterNames = (roster.characters || []).flatMap((c) => [c.name, ...(c.aliases || []), ...(c.forms || []).map((f) => f.name)])
                .filter((name) => typeof name === 'string');
        } catch (e) {
            console.warn('[NAMES] 讀不到角色名冊，照紀錄原樣顯示名稱', e);
            return;
        }
        nameDisplay.readMode(readRawSetting);
        nameModeSelect.replaceChildren(...nameDisplay.modes.map((m) => new Option(m.label, m.value)));
        nameModeSelect.value = nameDisplay.getMode();
        $('name-mode-group').hidden = false;
        renderNames();
    }

    // 只重畫有角色名稱的地方 (不碰表單與其他統計)
    function renderNames() {
        if (!lastView) return;
        renderTable(...lastView);
        renderCharRankStats(lastView[0]);
        renderCharPicker();
    }

    function bindNameDisplay() {
        if (!nameDisplay || !nameModeSelect) return;
        nameModeSelect.addEventListener('change', () => {
            nameDisplay.setMode(nameModeSelect.value);
            // 選 base 也要寫入；存不了就只在這次開啟期間有效
            try { window.localStorage.setItem(nameDisplay.modeKey, nameDisplay.getMode()); } catch (e) { /* 無法使用儲存空間 */ }
            renderNames();
        });
        // 別的分頁 (含其他工具) 改了設定
        window.addEventListener('storage', (e) => {
            if (!nameDisplay.hasRoster() || (e.key !== null && e.key !== nameDisplay.modeKey)) return;
            if (!nameDisplay.readMode(readRawSetting)) return;
            nameModeSelect.value = nameDisplay.getMode();
            renderNames();
        });
    }

    // 手打或貼上「糸師 凜」這類含空白的角色名稱，合成一個名字才不會存成兩隻。名冊還沒讀到時原樣回傳
    function joinRosterNames(text) {
        return tagSelect.value === 'orb' ? text : joinSpacedNames(text, rosterNames);
    }

    function currentFormEventName() {
        const name = (isAddingNewEvent || editMode) ? eventInput.value : eventSelect.value;
        return name === '--new--' ? '' : normalizeName(name || '');
    }

    function recordedCharacterName(name) {
        const base = baseCharacterName(name);
        return base && characterNameFixes && window.CharacterPools
            ? window.CharacterPools.resolveName(characterNameFixes, base) : base;
    }

    function renderCharPicker() {
        const picker = $('char-picker');
        if (!picker) return;
        const eventName = currentFormEventName();
        const lib = window.CharacterPools;
        const groups = [];
        if (eventName && !notesInput.disabled) {
            if (lib) {
                const pools = lib.poolsForEvent(characterPools, eventName);
                const grouped = typeof window.GachaDisplay?.pickerPoolGroups === 'function'
                    ? window.GachaDisplay.pickerPoolGroups(pools)
                    : pools.map(({ pool, kind, chars }) => ({ title: `${kind === 'collab' ? '合作' : '限定'}：${pool}`, kind, chars }));
                grouped.forEach((g) => {
                    groups.push({ ...g, chars: g.chars.map(pickerName) });
                });
            }
            if (tagSelect.value === 'collab') {
                const shown = new Set(groups.flatMap((g) => g.chars.map(characterKey)));
                const past = recordedCharactersOf(records, eventName, recordedCharacterName, characterKey)
                    .filter((n) => !shown.has(characterKey(n)));
                if (past.length > 0) groups.push({ title: '這個活動之前記過', kind: 'past', chars: past });
            }
        }

        picker.hidden = groups.length === 0;
        if (picker.hidden) { picker.replaceChildren(); return; }

        const counts = characterCounts(notesInput.value, tagSelect.value, characterKey);
        picker.replaceChildren(...groups.map((g) => {
            const group = document.createElement('div');
            group.className = `char-picker-group char-picker-${g.kind}`;
            const title = document.createElement('div');
            title.className = 'char-picker-title';
            title.textContent = g.title;
            group.appendChild(title);
            g.chars.forEach((name) => {
                // 一個角色一組：主按鈕加 1 隻；已選的角色後面多一個「−」減 1 隻
                const wrap = document.createElement('span');
                wrap.className = 'char-chip-wrap';
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'char-chip';
                btn.dataset.name = name;
                btn.dataset.step = '1';
                btn.title = `加 1 隻「${name}」`;
                btn.innerHTML = nameHtml(name, false);   // data-name 一定是原名：點了填進輸入框的是原名
                wrap.appendChild(btn);
                const count = counts.get(characterKey(name));
                if (count) {
                    wrap.classList.add('is-picked');
                    const badge = document.createElement('span');
                    badge.className = 'char-chip-count';
                    badge.textContent = `×${count}`;
                    btn.appendChild(badge);
                    const minus = document.createElement('button');
                    minus.type = 'button';
                    minus.className = 'char-chip char-chip-minus';
                    minus.dataset.name = name;
                    minus.dataset.step = '-1';
                    minus.title = `減 1 隻「${name}」`;
                    minus.setAttribute('aria-label', `減 1 隻「${name}」`);
                    minus.textContent = '−';
                    wrap.appendChild(minus);
                }
                group.appendChild(wrap);
            });
            return group;
        }));
    }

    function bindCharPicker() {
        const picker = $('char-picker');
        if (!picker) return;
        picker.addEventListener('click', (e) => {
            const btn = e.target.closest('.char-chip');
            if (!btn || notesInput.disabled) return;
            notesInput.value = adjustCharacterCount(notesInput.value, btn.dataset.name, btn.dataset.step === '-1' ? -1 : 1, tagSelect.value, characterKey);
            renderCharPicker();
        });
        notesInput.addEventListener('input', renderCharPicker);
        // change 比角色按鈕的 click 早發生，加減隻數時名稱已經合好
        notesInput.addEventListener('change', () => {
            const joined = joinRosterNames(notesInput.value);
            if (joined === notesInput.value) return;
            notesInput.value = joined;
            renderCharPicker();
        });
        eventInput.addEventListener('input', renderCharPicker);
        tagSelect.addEventListener('change', renderCharPicker);
    }


    // =====================================================
    // 9. 事件綁定
    // =====================================================
    function bindFormEvents() {
        form.addEventListener('submit', handleFormSubmit);
        form.addEventListener('input', updateFormHint);
        form.addEventListener('change', updateFormHint);
        form.addEventListener('click', updateFormHint);
        tableBody.addEventListener('click', handleTableClick);

        cancelEditBtn.addEventListener('click', (e) => {
            e.preventDefault();
            guardForm(() => {
                resetFormState();
                showToast('已取消編輯', 'info');
            });
        });

        tagSelect.addEventListener('change', checkFreeTagDefault);
        // 換活動只會重帶日期與標籤，抽數和角色都留著，不必問要不要放棄。
        // 選活動、帳號與自動帶入的欄位不算「未儲存的輸入」，之後按鉛筆才不會誤報。
        eventSelect.addEventListener('change', () => {
            if (eventSelect.value === '--new--') return startNewEvent();
            const pullsBefore = pullsInput.value;
            handleEventSelectChange();
            renderCharPicker();
            const { event, date, tag, endDate, pulls } = readFormValues();
            Object.assign(formBaseline, { event, date, tag, endDate });
            if (pulls !== pullsBefore) formBaseline.pulls = pulls;   // 免費、寶珠自動帶的 0 抽
            updateFormHint();
        });
        editEventBtn.addEventListener('click', () => guardForm(enterEditMode));
        cancelNewEvent.addEventListener('click', () => guardForm(resetFormState));

        accountSelect.addEventListener('change', () => {
            if (!editMode) {
                if (accountSelect.value === '--new--') enterAccountEditMode();
                formBaseline.account = readFormValues().account;
                return updateAccountEditBtnState();
            }
            const target = accountSelect.value;
            // 從歷史紀錄修改時，改選沒有這個活動紀錄的帳號＝把這一筆搬過去，表單內容不動
            const editing = editingFromTable && records.find((r) => r.id === editingRecordId);
            if (editing && target !== '--batch--' && (target === editing.account
                || !records.some((r) => r.event === editEventName && r.account === target))) {
                if (target !== editing.account) showToast(`按「更新紀錄」後，這筆會從「${editing.account}」搬到「${target}」`, 'info', TOAST_LONG_MS);
                return;
            }
            accountSelect.value = formBaseline.account;
            guardForm(() => loadRecordForEdit(target));
        });
        editAccountBtn.addEventListener('click', enterAccountEditMode);
        // 「未儲存的輸入」由表單的 click 事件接著更新
        pullsAddBtn.addEventListener('click', () => { pullsInput.value = (parseInt(pullsInput.value, 10) || 0) + 10; });
        cancelNewAccount.addEventListener('click', () => {
            const original = accountSelect.value === '--new--' ? '' : accountSelect.value;
            guardForm(() => {
                showAccountSelectUI();
                updateFormHint();
            }, accountInput.value !== original);
        });

        modeToggleBtn.addEventListener('click', () => guardForm(toggleMode));

        function toggleMode() {
            globalEditMode = !globalEditMode;
            document.body.classList.toggle('edit-mode-active', globalEditMode);
            gachaFieldset.disabled = !globalEditMode;
            modeToggleBtn.setAttribute('aria-expanded', String(globalEditMode));
            if (globalEditMode) modeToggleBtn.setAttribute('aria-describedby', 'record-save-hint');
            else modeToggleBtn.removeAttribute('aria-describedby');
            modeToggleBtn.querySelector('i').className = globalEditMode ? 'bi bi-box-arrow-right' : 'bi bi-pencil-square';
            $('mode-toggle-text').textContent = globalEditMode ? '離開編輯' : '編輯紀錄';
            saveResult.hidden = true;
            resetFormState();
            if (lastDelete) {   // 離開編輯就不再提供復原
                lastDelete = null;
                renderNames();
            }
            layoutColumns();
        }
    }

    function bindFilterEvents() {
        $('more-stats').open = window.matchMedia('(min-width: 768px)').matches;
        const applyFilter = () => {
            historyLimit = HISTORY_FIRST_ROWS;
            renderAll({ keepEvent: true });
        };
        historyMoreBtn.addEventListener('click', () => {
            historyLimit *= 2;
            renderNames();
        });
        narrowScreen.addEventListener?.('change', renderNames);
        accountFilter.addEventListener('change', applyFilter);
        dateFilter.addEventListener('change', applyFilter);
        document.querySelectorAll('.tag-filter').forEach((checkbox) => {
            checkbox.addEventListener('change', applyFilter);
        });
    }

    function bindDataEvents() {
        clearButton.addEventListener('click', () => {
            // 沒登入、但本機留著某個帳號的紀錄 (例如登入失效)：只清這台電腦，不當成要刪雲端
            const localOwner = currentUser ? null : tabState.getOwner();
            const cloudNote = currentUser ? '\n登入狀態下，雲端的紀錄也會一併清除。'
                : localOwner ? '\n目前沒有登入，只會清除這台電腦上的紀錄；登入後會再載入雲端的紀錄。' : '';
            if (confirm(`警告：這將刪除所有儲存的抽卡紀錄！確定嗎？${cloudNote}\n\n按「確定」會先自動下載目前紀錄的備份。`)) {
                if (records.length > 0) downloadJson(records, `gacha_初始化前_${todayStamp()}.json`);
                if (localOwner) {
                    records = sanitizeRecords(tabState.clear(localOwner)).records;
                    dateFilterDirty = true;
                } else {
                    const before = records;
                    records = [];
                    saveWithOwnedChange(before, new Set(before.map(({ id }) => id)), null, false);
                }
                renderAll();
                resetFormState();
                if (localOwner) showToast('本機紀錄已清除', 'info');
                else showRecordResult('抽卡紀錄已清除');
            }
        });

        exportButton.addEventListener('click', () => {
            if (records.length === 0) { showToast('目前沒有資料可匯出', 'info'); return; }
            downloadJson(records, `gacha_records_${todayStamp()}.json`);
            showToast('備份已下載', 'success');
        });

        importButton.addEventListener('click', () => importFileInput.click());
        importFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (event) => {
                try {
                    const jsonData = JSON.parse(event.target.result);
                    if (!Array.isArray(jsonData)) throw new Error('格式錯誤');
                    const problem = window.MSShared?.importProblem?.('gacha', jsonData);
                    if (problem) {
                        showToast(`載入失敗：備份檔${problem}，目前的紀錄沒有更動。`, 'error', TOAST_LONG_MS);
                        return;
                    }

                    const cloudNote = (currentUser && sync.state() !== 'failed') ? '\n登入狀態下，雲端的紀錄也會一併被取代。' : '';
                    if (records.length > 0 && !confirm(
                        `載入「${file.name}」（${jsonData.length} 筆）會取代目前的 ${records.length} 筆紀錄，確定嗎？${cloudNote}\n\n按「確定」會先自動下載目前紀錄的備份。`
                    )) return;

                    if (jsonData.length > 0 && sanitizeRecords(jsonData).records.length === 0) {
                        showToast('載入失敗：檔案裡沒有格式正確的紀錄，目前的紀錄沒有更動。', 'error');
                        return;
                    }
                    if (records.length > 0) downloadJson(records, `gacha_載入前_${todayStamp()}.json`);
                    const dropped = setRecords(jsonData);
                    const deleteAll = !!currentUser && jsonData.length === 0;
                    // 備份只取代抽卡紀錄，持有角色保留原來的來源與狀態。
                    normalizeAllRecords({ save: false });
                    saveData({ deleteAll });
                    renderAll();
                    if (saveResult.classList.contains('save-error')) {
                        showToast('備份已讀入。' + saveResult.textContent, 'error', TOAST_LONG_MS);
                        return;
                    }
                    showToast(
                        dropped > 0 ? `備份已載入，已略過 ${dropped} 筆格式不正確的紀錄` : '備份已成功載入',
                        dropped > 0 ? 'info' : 'success'
                    );
                } catch (err) {
                    showToast('載入失敗：檔案格式錯誤。', 'error');
                } finally {
                    importFileInput.value = null;
                }
            };
            reader.readAsText(file);
        });
    }

    // 管理員：在表單旁儲存 / 刪除雲端活動清單中的活動
    async function handleSaveEventToMaster() {
        if (!requireAdmin()) return;
        if (!globalEditMode) { showToast('請先切換到編輯模式', 'info'); return; }

        const rawName = (isAddingNewEvent || editMode) ? eventInput.value : eventSelect.value;
        const name = normalizeName(rawName);
        if (!name || name === '--new--') { showToast('請先選擇或輸入有效的活動名稱', 'error'); return; }
        const date = dateInput.value;
        if (!date) { showToast('請選擇日期', 'error'); return; }
        const tag = tagSelect.value === 'none' ? '' : tagSelect.value;
        const endDate = eventEndDateInput.value;
        if (endDate && endDate < date) { showToast('活動結束日不能早於開始日期', 'error'); return; }

        // 編輯模式下名稱有變動 = 更名；舊名稱會記在 aliases，讓所有人的紀錄自動對應到新名稱
        const oldName = (editMode && editEventName) ? normalizeName(editEventName) : null;
        const isRename = !!oldName && oldName !== name;

        if (!(await prepareMasterEventsForWrite())) return;

        if (isRename) {
            if (masterEvents.some((e) => e.event === name)) {
                showToast('清單中已有同名活動，無法更名。', 'error');
                return;
            }
            if (!confirm(`將活動「${oldName}」更名為「${name}」？\n所有使用者的紀錄會在下次開啟頁面時自動對應到新名稱。`)) return;
        }

        let entry = masterEvents.find((e) => e.event === (isRename ? oldName : name));
        if (entry) {
            const aliases = new Set(entry.aliases || []);
            if (isRename) {
                aliases.add(oldName);
                entry.event = name;
            }
            entry.date = date;
            entry.tag = tag;
            if (endDate) entry.endDate = endDate;
            else delete entry.endDate;
            if (aliases.size > 0) entry.aliases = [...aliases];
            else delete entry.aliases;
        } else {
            entry = { event: name, date, tag };
            if (endDate) entry.endDate = endDate;
            if (isRename) entry.aliases = [oldName];
            masterEvents.push(entry);
        }
        masterEvents.sort((a, b) => compareEventNamesByDate(a.event, b.event));
        dateFilterDirty = true;

        try {
            await saveMasterEventsToCloud();
            normalizeAllRecords();
            resetFormState();
            renderAll();
            showToast(isRename ? `已更名並儲存：${name}` : `已儲存到雲端活動清單：${name}`, 'success');
        } catch (error) {
            console.error('[ADMIN] 儲存活動失敗', error);
            await refreshMasterEventsFromCloud();
            showToast(masterSaveErrorMessage(error, '儲存失敗，請檢查管理員權限或網路。'), 'error');
        }
    }

    async function handleDeleteEventFromMaster() {
        if (!requireAdmin()) return;
        if (!globalEditMode) { showToast('請先切換到編輯模式', 'info'); return; }

        const name = normalizeName(eventSelect.value);
        if (!name || name === '--new--') { showToast('請先選擇一個活動', 'error'); return; }
        if (!(await prepareMasterEventsForWrite())) return;
        if (!masterEvents.some((e) => e.event === name)) { showToast('此活動不在雲端活動清單中。', 'info'); return; }
        if (!confirm(`確定要從雲端活動清單移除「${name}」嗎？\n（不會刪除任何人的抽卡紀錄）`)) return;

        masterEvents = masterEvents.filter((e) => e.event !== name);
        dateFilterDirty = true;

        try {
            await saveMasterEventsToCloud();
            resetFormState();
            renderAll();
            showToast(`已從清單移除：${name}`, 'success');
        } catch (error) {
            console.error('[ADMIN] 刪除活動失敗', error);
            await refreshMasterEventsFromCloud();
            showToast(masterSaveErrorMessage(error, '刪除失敗，請檢查管理員權限或網路。'), 'error');
        }
    }

    // 管理員：資料管理區的活動清單匯入 / 匯出
    function bindAdminEvents() {
        saveEventMasterBtn.addEventListener('click', handleSaveEventToMaster);
        deleteEventMasterBtn.addEventListener('click', handleDeleteEventFromMaster);

        // 匯入活動清單 (events.json)：合併進目前清單並寫入雲端；已存在的活動不會被覆蓋。
        // 首次建立雲端清單時，直接選擇 repo 裡的 events.json 即可。
        importEventsFileBtn.addEventListener('click', () => {
            if (!requireAdmin()) return;
            importEventsFileInput.click();
        });
        importEventsFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = async (event) => {
                try {
                    const importedData = JSON.parse(event.target.result);
                    if (!Array.isArray(importedData)) throw new Error('格式錯誤');
                    if (!(await prepareMasterEventsForWrite())) return;

                    const addedCount = mergeNewEvents(importedData);
                    await saveMasterEventsToCloud();
                    normalizeAllRecords();
                    renderAll();
                    showToast(`匯入成功：新增 ${addedCount} 筆活動，雲端清單共 ${masterEvents.length} 筆。`, 'success');
                } catch (err) {
                    console.error('[ADMIN] 匯入活動清單失敗', err);
                    await refreshMasterEventsFromCloud();
                    showToast(masterSaveErrorMessage(err, `匯入失敗：${err.message}`), 'error');
                } finally {
                    importEventsFileInput.value = null;
                }
            };
            reader.readAsText(file);
        });

        // 匯出活動清單：缺少標籤或日期的活動，嘗試從紀錄補齊 (可用來更新 repo 裡的 events.json 備援)
        exportAllEventsBtn.addEventListener('click', () => {
            if (!masterEvents || masterEvents.length === 0) {
                showToast('目前沒有活動資料可匯出', 'error');
                return;
            }
            const enrichedEvents = masterEvents.map((evt) => {
                const newEvt = { ...evt };
                if (!newEvt.tag) {
                    const record = records.find((r) => r.event === newEvt.event && r.tag);
                    if (record) newEvt.tag = record.tag;
                }
                if (!newEvt.date) {
                    const record = records.find((r) => r.event === newEvt.event && r.date);
                    if (record) newEvt.date = record.date;
                }
                return newEvt;
            });
            downloadJson(enrichedEvents, `events_list_${todayStamp()}.json`);
            showToast(`已匯出活動清單 (共 ${enrichedEvents.length} 筆)`, 'success');
        });
    }

    // 別的分頁改了紀錄或同步版本：併入並重畫 (不重設表單，避免打斷輸入)
    function bindStorageSync() {
        window.addEventListener('storage', (e) => {
            if (!e.key || e.newValue === null) return;   // 清除 (登出) 由登入狀態變化處理
            if (e.key === LOCAL_RECORDS_KEY || e.key.startsWith(storagePrefix + syncStampPrefix) || e.key.startsWith(storagePrefix + 'parked.')) pullFromOtherTabs();
        });
    }

    function bindEvents() {
        bindStorageSync();
        bindFormEvents();
        bindNameDisplay();
        bindCharPicker();   // 要在 bindFormEvents 之後：選活動時先帶入標籤，再更新按鈕
        setupTableColumnResize();
        bindFilterEvents();
        bindDataEvents();
        bindAdminEvents();
    }


    // 懸浮工具箱：選單重建交給共用檔 shared.js（動態載入 tools.js，不擋頁面啟動）；
    // 共用檔沒載入就維持 index.html 裡寫死的連結
    function loadToolboxMenu() {
        if (window.MSShared && window.MSShared.loadToolboxMenu) window.MSShared.loadToolboxMenu(THIS_TOOL_ID);
        else console.warn('[TOOLBOX] 共用檔 shared.js 沒載入，使用內建連結');
    }


    // =====================================================
    // 10. 啟動
    // =====================================================
    async function init() {
        // 先載入本機紀錄，再啟動登入偵測，避免登入流程搶在本機資料載入之前執行
        loadRecords();
        updateAdminButtonsState();   // 雲端活動清單讀到之前先停用管理員寫入
        lockEditing(true);
        window.MSShared?.bindLogin?.({
            button: loginBtn,
            sdk: () => ({ auth: window.firebaseAuth, GoogleAuthProvider: window.GoogleAuthProvider, signInWithPopup: window.signInWithPopup }),
            onWaiting: (text) => showToast(text, 'info'),
            onError: (text) => showToast(text, 'error', TOAST_LONG_MS),
            saved: () => !storageWarned,
        });
        if (!window.MSShared?.bindLogin) loginBtn.onclick = () => showToast('頁面沒有載入完整，請重新整理後再試一次。', 'error', TOAST_LONG_MS);
        initFirebaseAuth();
        loadToolboxMenu();

        ownedPage?.open(null);

        // 有有效的本機快取就同步使用；沒有才在畫面出現後再抓 events.json，不擋第一次畫面
        const cachedEvents = loadEventsFromCache();
        renderAll();
        resetFormState();
        gachaFieldset.disabled = true;

        updateAccountEditBtnState();

        // 活動清單 (有資料時取代 events.json)，不阻塞畫面
        openMasterEvents();
        characterPoolsLoad = loadCharacterPools();
        rosterLoad = loadNameDisplay();
        if (!cachedEvents) loadStaticEvents();
    }

    store.migrate();
    checkAuthCache();
    bindEvents();
    init();
});
