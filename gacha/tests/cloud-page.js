// 測試用：假時鐘、假雲端 (條件寫入、斷線、慢請求、回應遺失)，在 vm 裡跑真正的 script.js＋shared/sync-doc.js。
// 只略過畫面 (renderAll、表單) 和持有清單；登入、載入、存檔、詢問、復原刪除、分頁同步都是頁面實際的程式
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const clone = (v) => (v === null || v === undefined ? null : JSON.parse(JSON.stringify(v)));

const Shared = require('../../shared/shared.js');

function createClock() {
    let now = 1766000000000, seq = 0;
    const queue = [];
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    const clock = {
        now: () => now,
        setTimeout(fn, ms = 0) { queue.push({ at: now + (Number(ms) || 0), id: ++seq, fn }); return seq; },
        clearTimeout(id) { const i = queue.findIndex((t) => t.id === id); if (i >= 0) queue.splice(i, 1); },
        sleep: (ms) => new Promise((resolve) => clock.setTimeout(resolve, ms)),
        async advance(ms) {
            const end = now + ms;
            for (;;) {
                await settle();
                queue.sort((a, b) => a.at - b.at || a.id - b.id);
                if (!queue.length || queue[0].at > end) break;
                const next = queue.shift();
                now = next.at;
                next.fn();
            }
            now = end;
            await settle();
        },
    };
    return clock;
}

// 雲端：路徑 → { doc, at (lastUpdated), rev }
function createWorld() {
    const world = { docs: new Map(), rev: 0, reads: 0, writes: 0, active: 0, maxActive: 0 };
    const key = (uid) => `artifacts/test/users/${uid}/data/gacha_records`;
    world.put = (uid, records, version, at = version) => world.docs.set(key(uid), { doc: { records: clone(records), version }, at, rev: ++world.rev });
    world.get = (uid) => world.docs.get(key(uid))?.doc ?? null;
    return world;
}

// 一台裝置：共用的 localStorage、一把鎖、storage 事件 (只通知別的分頁)、一條網路線
function createDevice(clock, { rnd = () => 0.5, delay = () => 100, flaky = 0, loseReply = 0 } = {}) {
    const raw = new Map(), tabs = [];
    let tail = Promise.resolve();
    const notify = (from, key, newValue) => tabs.forEach((tab) => {
        if (tab !== from) clock.setTimeout(() => tab.fire('storage', { key, newValue }), 5 + Math.floor(rnd() * 40));
    });
    const device = {
        full: () => false,   // 哪些鍵寫不進去 (空間滿)
        raw, tabs, rnd, line: { offline: false, delay, flaky, loseReply },
        // 和瀏覽器一樣：等太久 (signal) 就不等了，由呼叫端自己決定怎麼做
        locks: { request(name, { signal }, task) {
            let gaveUp = false, timer;
            const tooLong = new Promise((_, reject) => { timer = clock.setTimeout(() => { gaveUp = true; reject(new Error('等鎖太久')); }, signal.ms); });
            const run = tail.then(() => { clock.clearTimeout(timer); return gaveUp ? undefined : task(); });
            tail = run.catch(() => {});
            return Promise.race([run, tooLong]);
        } },
        storageFor: (tab) => ({
            get length() { return raw.size; },
            key: (i) => [...raw.keys()][i] ?? null,
            getItem: (k) => raw.get(k) ?? null,
            setItem(k, v) { if (device.full(k)) throw new Error('空間滿'); const old = raw.get(k); raw.set(k, String(v)); if (old !== String(v)) notify(tab, k, String(v)); },
            removeItem(k) { if (raw.delete(k)) notify(tab, k, null); },
        }),
    };
    return device;
}

function cloudFor(world, clock, { line, rnd }) {
    const unavailable = (text) => Object.assign(new Error(text), { code: 'unavailable' });
    const hop = async () => {
        await clock.sleep(line.delay());
        while (line.hang) await clock.sleep(100);   // 一直不回應
        if (line.offline || rnd() < line.flaky) throw unavailable('離線');
    };
    const snap = (entry) => ({ exists: () => !!entry, data: () => (entry ? { ...clone(entry.doc), lastUpdated: { toMillis: () => entry.at } } : undefined) });
    const busy = async (work) => {
        world.maxActive = Math.max(world.maxActive, ++world.active);
        try { return await work(); } finally { world.active--; }
    };
    return {
        getDoc: (ref) => (ref.startsWith('artifacts/') ? busy(async () => { await hop(); world.reads++; return snap(world.docs.get(ref)); }) : Promise.resolve(snap(null))),
        runTransaction: (_, perform) => busy(async () => {
            for (let i = 0; i < 5; i++) {
                const seen = new Map(), writes = [];
                const result = await perform({
                    async get(ref) { await hop(); world.reads++; const entry = world.docs.get(ref); seen.set(ref, entry?.rev || 0); return snap(entry); },
                    set(ref, doc) { const { lastUpdated, ...rest } = doc; writes.push([ref, clone(rest), lastUpdated.getTime()]); },
                });
                await hop();
                if ([...seen].some(([ref, rev]) => (world.docs.get(ref)?.rev || 0) !== rev)) continue;
                for (const [ref, doc, at] of writes) { world.docs.set(ref, { doc, at, rev: ++world.rev }); world.writes++; }
                if (line.lateReply) await clock.sleep(line.lateReply);   // 已經寫進去，回應很慢
                if (rnd() < line.loseReply) {
                    if (line.sdkRetry) continue;   // Firestore 會自己重跑交易
                    throw unavailable('回應遺失');
                }
                return result;
            }
            throw Object.assign(new Error('aborted'), { code: 'aborted' });
        }),
    };
}

const BOOT = /    store\.migrate\(\);\s*checkAuthCache\(\);\s*bindEvents\(\);\s*init\(\);/;
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
function compile(file) {
    const source = read(file);
    if (!BOOT.test(source)) throw new Error('找不到啟動程式');
    return new vm.Script(source.replace(BOOT, `
        renderAll = () => { window.__log.renders++; window.__onRender?.(); };
        resetFormState = () => { window.__log.resets++; editingRecordId = null; formBaseline = {}; };
        renderNames = renderAuthUI = updateAdminButtonsState = refreshMasterEventsFromCloud = () => {};
        store.migrate();
        loadRecords();
        bindStorageSync();
        initFirebaseAuth();
        window.__page = {
            sync, tabState, sanitizeRecords,
            get records() { return records; },
            get status() { return cloudStatusText.textContent; },
            set editing(id) { editingRecordId = id; },
            set draft(on) { formBaseline = on ? { notes: '原本的內容' } : {}; },
            save(next) { records = next; saveData(); },
            remove(id) { globalEditMode = true; handleTableClick({ target: { closest: (s) => (s === '.btn-danger' ? { getAttribute: () => String(id) } : null) } }); },
            undo: undoDelete,
            canUndo: () => !!lastDelete,
        };
    `), { filename: file });
}
const scripts = new Map();
const scriptOf = (file, make = (f) => new vm.Script(read(f), { filename: f })) => {
    if (!scripts.has(file)) scripts.set(file, make(file));
    return scripts.get(file);
};

// ask：登入時詢問的答案 'add'／'cloud'，或回傳 Promise 的函式；登入狀態變了會像頁面一樣收掉 (null)
function openTab({ clock, world, device, ask = () => 'add', noLocks = false, modules = {},
    scriptFile = path.join(__dirname, '../script.js'), syncFile = path.join(__dirname, '../../shared/sync-doc.js') }) {
    const events = new Map(), elements = new Map();
    const log = { renders: 0, resets: 0, asks: 0, downloads: [], errors: [], warnings: [], merged: [] };
    const tab = { device, log, confirm: () => true };
    let auth = null, cancelAsk = () => {}, draws = null;
    const element = () => {
        const classes = new Set();
        const el = { style: {}, dataset: {}, options: [], value: '', validity: {}, textContent: '', listeners: {},
            classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
            addEventListener(type, fn) { el.listeners[type] = fn; }, click() { if (el.download) log.downloads.push({ name: el.download, data: tab.lastBlob }); } };
        for (const name of ['setAttribute', 'removeAttribute', 'append', 'appendChild', 'replaceChildren', 'focus', 'scrollIntoView', 'remove', 'reset']) el[name] = () => {};
        el.closest = element;
        el.querySelector = () => null;
        el.querySelectorAll = () => [];
        return el;
    };
    const byId = (id) => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
    const listen = (name, fn) => events.set(name, [...(events.get(name) || []), fn]);
    let dialogOpen = false;
    const document = Object.assign(element(), { body: element(), visibilityState: 'visible', getElementById: byId, createElement: element,
        querySelector: (s) => (s === 'dialog[open]' ? (dialogOpen ? {} : null) : byId(s)), addEventListener: listen });
    const context = vm.createContext({
        document, console: { log() {}, warn: (...args) => log.warnings.push(args.map(String).join(' ')), error: (...args) => log.errors.push(args.map(String).join(' ')) },
        localStorage: device.storageFor(tab), sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        navigator: noLocks ? {} : { locks: device.locks }, AbortSignal: { timeout: (ms) => ({ ms }) }, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
        matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener: listen, removeEventListener() {},
        URL: { createObjectURL: () => 'blob:', revokeObjectURL() {} }, Blob: class { constructor(parts) { tab.lastBlob = JSON.parse(parts.join('')); } },
        confirm: (text) => tab.confirm(text), __now: clock.now, __log: log,
        GachaSync: require('../sync.js'), GachaNotes: require('../notes.js'), GachaStorage: require('../storage.js'),
        GachaUndoDelete: require('../undo-delete.js'), GachaDisplay: require('../display.js'),
        GachaOwnedPage: { createOwnedPage(api) { draws = api; return { open() {}, commit: (save) => save(), mergeSources(list) { if (list?.length) log.merged.push(...list); } }; } },
        ...modules,   // 換成別的版本的檔案
        MSShared: {
            askLocalData() {
                log.asks++;
                if (tab.keepAsk) return Promise.resolve().then(ask);   // 視窗沒被收掉
                return Promise.race([new Promise((resolve) => { cancelAsk = () => resolve(null); }), Promise.resolve().then(ask)]);
            },
            cancelLocalDataAsk: () => cancelAsk(),
            waitFor: async () => true,
            ...(({ LIMITS, contentProblem, sizeProblem, importProblem }) => ({ LIMITS, contentProblem, sizeProblem, importProblem }))(Shared),
            // 登出清理用真的程式，讀寫這台裝置的 localStorage
            leaveAccountData: (id) => Shared.leaveAccountData(id, device.storageFor(tab)),
            readParked: (id, uid) => Shared.readParked(id, uid, device.storageFor(tab)),
            parkedOutdated: Shared.parkedOutdated,
            dropParked: (id, uid) => Shared.dropParked(id, uid, device.storageFor(tab)),
            clearSignedOutData: (own) => Shared.clearSignedOutData(own, { localStorage: device.storageFor(tab), sessionStorage: { length: 0 } }),
        },
        firebaseAuth: {}, db: {}, envAppId: 'test', onAuthStateChanged: (_, fn) => { auth = fn; }, signOut: async () => auth(null),
        doc: (_, ...parts) => parts.join('/'), ...cloudFor(world, clock, device),
    });
    context.window = context;
    vm.runInContext('Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__now()); } static now() { return __now(); } };', context);
    document.addEventListener = (name, fn) => (name === 'DOMContentLoaded' ? fn() : listen(name, fn));
    scriptOf(syncFile).runInContext(context);
    device.tabs.push(tab);
    scriptOf(scriptFile, compile).runInContext(context);
    return Object.assign(tab, {
        page: context.__page, draws, context,
        signIn: (uid) => auth(uid ? { uid } : null),
        toast: () => byId('toast-message').textContent,
        logout: () => byId('logout-btn').listeners.click(),
        fire: (name, event) => (events.get(name) || []).forEach((fn) => fn(event)),
        hide() { document.visibilityState = 'hidden'; tab.fire('visibilitychange'); },
        show() { document.visibilityState = 'visible'; tab.fire('visibilitychange'); },
        openDialog(on) { dialogOpen = on; },
        ids: () => Array.from(context.__page.records, (r) => r.id).sort((a, b) => a - b),
        add(id, fields) { context.__page.save([...context.__page.records, record(id, fields)]); },
        edit(id, fields) { context.__page.save(context.__page.records.map((r) => (r.id === id ? { ...r, ...fields } : r))); },
    });
}

const record = (id, fields) => ({ id, date: '2026-12-01', event: '活動' + id, account: '主帳', pulls: 10, notes: '', tag: 'none', ...fields });

module.exports = { createClock, createWorld, createDevice, openTab, record };
