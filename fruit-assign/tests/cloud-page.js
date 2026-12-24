// 測試用：假時鐘、假雲端 (多份文件、條件寫入、斷線、慢請求、不回應、回應遺失)，在 vm 裡跑真正的 script.js＋shared/sync-doc.js＋shared/owned.js。
// 只略過畫面 (表格、總覽、卡片) 和提示視窗；登入、存檔清單、切換存檔、草稿、存檔、衝突、持有清單都是頁面實際的程式
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createClock } = require('../../gacha/tests/cloud-page.js');

const encode = (v) => {
    if (v instanceof Date || typeof v?.getTime === 'function') return { __ts: v.getTime() };
    if (Array.isArray(v)) return Array.from(v, (x) => (x === undefined ? null : encode(x)));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, encode(x)]));
    return v;
};
const decode = (v) => {
    if (v && typeof v === 'object' && '__ts' in v) return { seconds: Math.floor(v.__ts / 1000), nanoseconds: (v.__ts % 1000) * 1e6, toMillis: () => v.__ts };
    if (Array.isArray(v)) return v.map(decode);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]));
    return v;
};

const O = require('../../shared/owned.js');
const userPath = (uid, ...rest) => ['artifacts', 'test', 'users', uid, ...rest].join('/');
const listPath = (uid) => userPath(uid, 'fruit_data', 'fruit_slots');
const slotPath = (uid, id) => userPath(uid, 'fruit_data', id === 'default' ? 'fruit_assign' : 'fruit_assign_' + id);

// 雲端：路徑 → { doc, rev }。log 記下每次寫入的路徑
function createWorld() {
    const world = { docs: new Map(), rev: 0, reads: 0, log: [] };
    world.set = (ref, doc) => world.docs.set(ref, { doc: encode(doc), rev: ++world.rev });
    world.get = (ref) => world.docs.get(ref)?.doc ?? null;
    return world;
}

// 一台裝置：共用的 localStorage、Web Locks、BroadcastChannel、登入狀態、一條網路線
function createDevice(clock, { rnd = () => 0.5, delay = () => 100, flaky = 0, loseReply = 0 } = {}) {
    return { raw: new Map(), locks: new Map(), channels: [], tabs: [], rnd, line: { offline: false, hang: false, lateReply: 0, delay, flaky, loseReply } };
}

function storageFor(raw, onSet = () => {}) {
    const api = {
        getItem: (k) => raw.get(k) ?? null, key: (i) => [...raw.keys()][i] ?? null,
        setItem(k, v) { const old = raw.get(k); raw.set(k, String(v)); if (old !== String(v)) onSet(k, String(v)); },
        removeItem(k) { if (raw.delete(k)) onSet(k, null); },
    };
    return new Proxy(api, {
        get: (t, k) => (k === 'length' ? raw.size : t[k]),
        ownKeys: () => [...raw.keys()],
        getOwnPropertyDescriptor: (t, k) => (raw.has(k) ? { enumerable: true, configurable: true, value: raw.get(k) } : undefined),
    });
}

// 鎖的持有者是分頁：分頁關掉就放開
function locksFor(device, tab) {
    const next = (name) => {
        const lock = device.locks.get(name);
        lock.owner = null;
        const waiting = lock.queue.shift();
        if (waiting) waiting(); else device.locks.delete(name);
    };
    tab.releaseLocks = () => { for (const [name, lock] of [...device.locks]) if (lock.owner === tab) next(name); };
    return {
        request(name, options, task) {
            if (typeof options === 'function') { task = options; options = {}; }
            if (options.ifAvailable && device.locks.get(name)?.owner) return Promise.resolve(task(null));
            return new Promise((resolve, reject) => {
                const run = () => {
                    device.locks.get(name).owner = tab;
                    Promise.resolve().then(() => task({ name })).then(resolve, reject).finally(() => { if (!tab.closed) next(name); });
                };
                if (!device.locks.has(name)) device.locks.set(name, { owner: null, queue: [] });
                if (device.locks.get(name).owner) device.locks.get(name).queue.push(run); else run();
            });
        },
    };
}

function cloudFor(world, clock, tab) {
    const { line, rnd } = tab.device;
    const fail = (code, text) => Object.assign(new Error(text), { code });
    const forever = new Promise(() => {});
    const hop = async () => {
        await clock.sleep(line.delay());
        while (line.hang) await clock.sleep(100);   // 一直不回應
        if (tab.closed) await forever;
        if (line.offline || rnd() < line.flaky) throw fail('unavailable', '離線');
    };
    const snap = (entry) => ({ exists: () => !!entry, data: () => (entry ? decode(JSON.parse(JSON.stringify(entry.doc))) : undefined) });
    // 登入的人只能碰自己的資料 (和 Firestore 規則一樣)
    const allow = (ref) => { if (!ref.startsWith(userPath(tab.auth.currentUser?.uid, ''))) throw fail('permission-denied', '沒有權限 ' + ref); };
    return {
        doc: (_, ...parts) => parts.join('/'),
        async getDoc(ref) {
            if (ref.includes('/users/')) allow(ref);
            await hop();
            world.reads++; tab.log.reads.push(ref);
            return snap(world.docs.get(ref));
        },
        async deleteDoc(ref) { allow(ref); await hop(); world.docs.delete(ref); world.log.push({ del: true, ref }); },
        async runTransaction(_, perform) {
            for (let i = 0; i < 5; i++) {
                const seen = new Map(), writes = [];
                const result = await perform({
                    async get(ref) {
                        if (writes.length) throw new Error('交易要先讀完才能寫');
                        allow(ref);
                        await hop();
                        world.reads++; tab.log.reads.push(ref);
                        const entry = world.docs.get(ref);
                        seen.set(ref, entry?.rev || 0);
                        return snap(entry);
                    },
                    set(ref, doc, options) { writes.push([ref, encode(doc), options]); },
                });
                writes.forEach(([ref]) => allow(ref));   // 送出時的身分
                if (writes.length) await hop();
                if ([...seen].some(([ref, rev]) => (world.docs.get(ref)?.rev || 0) !== rev)) continue;
                for (const [ref, doc, options] of writes) {
                    const old = options ? world.get(ref) : null;
                    world.set(ref, { ...old, ...doc });
                    world.log.push({ ref, doc });
                }
                if (writes.length && line.lateReply) await clock.sleep(line.lateReply);   // 已經寫進去，回應很慢
                if (tab.closed) await forever;
                if (writes.length && rnd() < line.loseReply) throw fail('unavailable', '回應遺失');
                return result;
            }
            throw fail('aborted', 'aborted');
        },
    };
}

const BOOT = /    bindEvents\(\);\n    loadToolboxMenu\(\);\n    initApp\(\);\n    loadNameDisplay\(\);/;
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
function compile(file) {
    const source = read(file);
    if (!BOOT.test(source)) throw new Error('找不到啟動程式');
    return new vm.Script(source.replace(BOOT, `
        renderAll = () => { __log.renders++; __tab.onRender?.(); syncOwnedNames(); updateTitle(); settleHistoryBase(); };
        renderTable = renderOwnedControls = closeSlotModals = lockEditing = renderAuthUI = () => {};
        toggleModal = () => {};
        customAlert = (text) => { __log.alerts.push(text); };
        customConfirm = async (text, title) => __tab.confirm(text, title);
        customChoice = async (text, title, choices) => __tab.choice(text, title, choices);
        customInput = async (text) => __tab.input(text);
        bindEvents();
        window.__page = {
            sync, changeSlot, addSlot, deleteSlot, retryCloudRead, editOwnedTags, importBackup, undo,
            get state() { return state; }, get slot() { return currentSlot; }, get slots() { return [...slotList]; }, get names() { return { ...cloudSlotNames }; },
            get source() { return slotSource; }, get failed() { return cloudReadFailed; }, get notice() { return editNotice(); }, get unsaved() { return hasUnsaved(); },
            get listDirty() { return slotListDirty; }, get tagFailed() { return new Map(tagFailed); }, get roster() { return ownedContext?.roster; },
            get busy() { return slotOpBusy || ownedBusy || migrationBusy || isCloudLoading() || !authSettled; }, get canEdit() { return authSettled && !isCloudLoading() && !editDisabled(); },
            drafts: (uid) => draftStore.list(uid),
            edit(change) { change(state); commit(); },
            reset: () => document.getElementById('resetAllData').onclick(),   // 全部初始化
            async createLegacy(id) { slotOpBusy = true; try { return await createSlot(id); } finally { slotOpBusy = false; } },   // 和載入備份「另存成新存檔」一樣鎖住存檔操作
            gachaImport, clearAccountModals, getFruitUsageData, getTotalStockCounts, isCharacterCompleted, renderSlotOptions,
            rename(name) { state.recordName = name; recordHistory(); saveData(); updateTitle(); },
        };
        initApp();
    `), { filename: file });
}
const scripts = new Map();
const scriptOf = (file, make = (f) => new vm.Script(read(f), { filename: f })) => {
    if (!scripts.has(file)) scripts.set(file, make(file));
    return scripts.get(file);
};
let ids = 0;

// ask：登入時詢問的答案 'add'／'cloud'，或回傳 Promise 的函式；登入狀態變了會像頁面一樣收掉 (null)。session：重新整理時帶上一頁的 sessionStorage
function openTab({ clock, world, device, ask = () => 'add', session = new Map(), onRender,
    scriptFile = path.join(__dirname, '../script.js'), syncFile = path.join(__dirname, '../../shared/sync-doc.js') }) {
    const events = new Map(), elements = new Map();
    const log = { renders: 0, asks: 0, alerts: [], downloads: [], errors: [], warnings: [], reads: [] };
    const tab = { device, log, session, onRender, closed: false, auth: { currentUser: null }, confirm: () => true, choice: () => null, input: () => null };
    let onAuth = () => {}, cancelAsk = () => {};
    const element = (tag) => {
        const classes = new Set();
        const el = { style: { setProperty() {} }, dataset: {}, options: [], value: '', textContent: '', className: '', classList: {
            add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
        addEventListener() {}, appendChild(child) { if (child.tag === 'option') el.options.push(child); return child; },
        click() { if (el.download) log.downloads.push({ name: el.download, data: el.href }); }, tag };
        for (const name of ['setAttribute', 'removeAttribute', 'append', 'replaceChildren', 'focus', 'remove']) el[name] = () => {};
        Object.defineProperty(el, 'innerHTML', { get: () => '', set() { el.options = []; } });
        Object.defineProperty(el, 'selectedIndex', { get: () => el.options.findIndex((o) => o.value === el.value) });
        Object.defineProperty(el, 'text', { get: () => el.textContent });
        el.closest = () => null;
        el.querySelector = () => element();
        el.querySelectorAll = () => [];
        return el;
    };
    const byId = (id) => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
    const listen = (name, fn) => events.set(name, [...(events.get(name) || []), fn]);
    const timer = (fn, ms) => clock.setTimeout(() => { if (!tab.closed) fn(); }, ms);
    const document = Object.assign(element(), { body: element(), visibilityState: 'visible', getElementById: byId, createElement: element,
        querySelector: (s) => (s === '.modal.show' ? (tab.modal ? {} : null) : s === '.search-row' ? null : byId(s)), addEventListener: (name, fn) => (name === 'DOMContentLoaded' ? fn() : listen(name, fn)) });
    const context = vm.createContext({
        document, __log: log, __tab: tab, __now: clock.now,
        console: { log() {}, warn: (...args) => log.warnings.push(args.map(String).join(' ')), error: (...args) => log.errors.push(args.map((a) => a?.stack || String(a)).join(' ')) },
        localStorage: storageFor(device.raw, (key, newValue) => device.tabs.forEach((other) => {
            if (other !== tab) clock.setTimeout(() => other.fire('storage', { key, newValue }), 5 + Math.floor(device.rnd() * 40));
        })),
        sessionStorage: storageFor(session), navigator: { locks: locksFor(device, tab) }, AbortSignal,
        setTimeout: timer, clearTimeout: clock.clearTimeout, addEventListener: listen, removeEventListener() {}, confirm: () => true, matchMedia: () => ({ matches: false, addEventListener() {} }),
        BroadcastChannel: class {
            constructor(name) { Object.assign(this, { name, tab }); device.channels.push(this); }
            postMessage(data) { device.channels.filter((c) => c.tab !== tab && !c.tab.closed && c.name === this.name).forEach((c) => clock.setTimeout(() => c.onmessage?.({ data }), 5)); }
        },
        crypto: { randomUUID: () => (++ids).toString(16).padStart(4, '0') + '-uuid' }, fetch: async () => { throw new Error('沒有名冊'); },
        Blob: class { constructor(parts) { this.data = JSON.parse(parts.join('')); } }, URL: { createObjectURL: (blob) => blob.data, revokeObjectURL() {} },
        FruitStorage: require('../storage.js'), FruitDrafts: require('../drafts.js'), FruitOwnedSlot: require('../owned-slot.js'),
        MSOwned: O, MSOwnedMigrate: require('../owned-migrate.js'),
        MSShared: {
            ...(({ LIMITS, contentProblem, sizeProblem, importProblem, repairOwnedAccounts, repairOwnedUnits }) => ({ LIMITS, contentProblem, sizeProblem, importProblem, repairOwnedAccounts, repairOwnedUnits }))(require('../../shared/shared.js')),
            NOT_SIGNED_OUT: require('../../shared/shared.js').NOT_SIGNED_OUT,
            signOutInTime: (auth, signOut) => Promise.race([signOut(auth).then(() => true), clock.sleep(15000).then(() => false)]),
            waitFor: async () => true, cancelLocalDataAsk: () => cancelAsk(), loadToolboxMenu() {},
            askLocalData: () => { log.asks++; return Promise.race([new Promise((resolve) => { cancelAsk = () => resolve(null); }), Promise.resolve().then(ask)]); },
        },
        firebaseApp: {}, firebaseAuth: tab.auth, firebaseDb: {}, envAppId: 'test',
        onAuthStateChanged: (_, fn) => { onAuth = fn; if (tab.signed) timer(() => fn(tab.auth.currentUser), 0); },
        firebaseModules: { ...cloudFor(world, clock, tab), signOut: async () => (tab.stuckSignOut ? new Promise(() => {}) : tab.signIn(null)) },
    });
    context.window = context;
    vm.runInContext('Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__now()); } static now() { return __now(); } };', context);
    device.tabs.push(tab);
    Object.assign(tab, {
        fire: (name, event) => { if (!tab.closed) (events.get(name) || []).forEach((fn) => fn(event)); },
        signIn(uid) { tab.signed = true; tab.auth.currentUser = uid ? { uid, displayName: uid } : null; return onAuth(tab.auth.currentUser); },
        focus: () => tab.fire('focus'),
        byId,
        hide() { document.visibilityState = 'hidden'; tab.fire('visibilitychange'); document.visibilityState = 'visible'; },
        logout: () => byId('logout-btn').onclick(),
        status: () => byId('cloudStatusText').textContent,
        close() { tab.fire('pagehide'); tab.closed = true; device.tabs.splice(device.tabs.indexOf(tab), 1); tab.releaseLocks(); },
    });
    scriptOf(syncFile).runInContext(context);
    scriptOf(scriptFile, compile).runInContext(context);
    tab.page = context.__page;
    return tab;
}

module.exports = { createClock, createWorld, createDevice, openTab, listPath, slotPath, userPath, O };
