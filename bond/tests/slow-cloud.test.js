// 雲端一直沒回應時：讀取 30 秒當作失敗再試、已送出的寫入等到結果、登出最多等 15 秒。跑頁面實際的 script.js (假時鐘、假雲端)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../bond.js');
const S = require('../tab-sync.js');
const Shared = require('../../shared/shared.js');
const { createClock } = require('../../gacha/tests/cloud-page.js');

const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n');
// 把頁面裡面的東西露出來給測試用 (只在測試的副本上加)
const pageScript = read('../script.js').replace(/\n\}\);\s*$/, '\n    globalThis.__page = { commit, tabState, sync, get data() { return data; } };\n});');
const player = (id) => ({ id: 'person_' + id, social: { platform: 'LINE', customPlatform: '', handle: id }, note: '', createdAt: 1, members: [{ id, name: id, level: 100, createdAt: 1 }] });
const fixture = (...ids) => L.normalizeData(L.sanitizeData({ settings: { staminaPerGame: 60 }, roster: ids.map(player),
    accounts: [{ id: 'acc', name: '甲', level: 500, createdAt: 1, bonds: [], history: [] }] })).data;

// line：hang 一直不回應、lateReply 寫進去了但回應多久才到、loseReply 寫進去了但收不到
// device：幾個頁面共用同一台裝置 { clock, line, raw, tabs, clouds }；沒給就自己一台
async function page({ login = true, raw = new Map(), doc = fixture('p1'), breakRender = false, device = null } = {}) {
    const clock = device?.clock ?? createClock(), line = device?.line ?? { hang: false, lateReply: 0, loseReply: false }, elements = new Map(), events = new Map();
    raw = device?.raw ?? raw;
    const me = { fire: (name, event) => events.get(name)?.(event) };
    const notify = (key, newValue) => device?.tabs.forEach((tab) => { if (tab !== me) clock.setTimeout(() => tab.fire('storage', { key, newValue }), 10); });
    const storage = { getItem: (k) => raw.get(k) ?? null, setItem(k, v) { if (device?.full?.(k)) throw new Error('空間滿'); const old = raw.get(k); raw.set(k, String(v)); if (old !== String(v)) notify(k, String(v)); },
        removeItem(k) { if (raw.delete(k)) notify(k, null); }, get length() { return raw.size; }, key: (i) => [...raw.keys()][i] };
    const cloud = { doc, at: 1, rev: 1, reads: 0 };
    const cloudOf = (ref) => (device ? device.clouds[ref.split('/users/')[1].split('/')[0]] : cloud);   // 路徑決定寫到誰的
    if (!device) cloud.doc.version = 1;
    device?.tabs.push(me);
    const log = { downloads: [], asked: [], errors: [] };
    let auth, answer = true, blob;
    class Element {
        constructor() { this.listeners = new Map(); this.style = {}; this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; }
        addEventListener(type, handler) { this.listeners.set(type, handler); }
        setAttribute() {} removeAttribute() {} append(...items) { this.children = [...(this.children || []), ...items]; } replaceChildren(...items) { this.children = items; } focus() {}
        click() { if (this.download) log.downloads.push({ name: this.download, data: blob }); }
    }
    const element = (id) => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
    const hop = async () => { await clock.sleep(100); while (line.hang) await clock.sleep(100); if (line.offline) throw Object.assign(new Error('離線'), { code: 'unavailable' }); };
    const snap = (ref) => { const { doc, at } = structuredClone(cloudOf(ref)); return { exists: () => true, data: () => ({ ...doc, lastUpdated: { toMillis: () => at } }) }; };
    const window = {
        BondLogic: L, BondTabSync: S,
        MSShared: { PATHS: Shared.PATHS, sizeProblem: Shared.sizeProblem, importProblem: Shared.importProblem, leaveAccountData: (id) => Shared.leaveAccountData(id, storage), readParked: (id, uid) => Shared.readParked(id, uid, storage),
            parkedOutdated: Shared.parkedOutdated, dropParked: (id, uid) => Shared.dropParked(id, uid, storage),
            clearSignedOutData: (own) => Shared.clearSignedOutData(own, { localStorage: storage, sessionStorage: { length: 0 } }) },
        firebaseAuth: {}, db: {}, onAuthStateChanged: (_, fn) => { auth = fn; }, signOut: () => auth(null),
        addEventListener: (name, fn) => events.set(name, fn), doc: (_, ...parts) => parts.join('/'),
        getDoc: async (ref) => { await hop(); cloud.reads++; return snap(ref); },
        async runTransaction(_, perform) {
            for (;;) {
                let seen, written, target;
                const result = await perform({
                    get: async (ref) => { await hop(); target = cloudOf(ref); seen = target.rev; return snap(ref); },
                    set(_, { lastUpdated, ...doc }) { written = { doc: structuredClone(doc), at: lastUpdated.getTime() }; },
                });
                await hop();
                if (seen !== target.rev) continue;
                Object.assign(target, written, { rev: target.rev + 1 });
                if (line.loseReply) continue;   // 回應遺失：Firestore 會自己重跑交易
                if (line.lateReply) await clock.sleep(line.lateReply);
                return result;
            }
        },
    };
    const context = vm.createContext({
        window, __now: clock.now, structuredClone,
        localStorage: storage,
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: Object.assign(new Element(), { getElementById: element, createElement: () => new Element(), createTextNode: (v) => v,
            addEventListener: (name, fn) => events.set(name, fn), querySelector: () => null, hasFocus: () => false }),
        console: { log() {}, warn() {}, error: (...args) => log.errors.push(args.map(String).join(' ')) },
        Node: Element, URL: { createObjectURL: () => 'blob:', revokeObjectURL() {} }, Blob: class { constructor(parts) { blob = JSON.parse(parts.join('')); } },
        queueMicrotask, navigator: {}, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval() {},
        confirm: (text) => { log.asked.push(text); return answer; }, location: { reload() {} },
    });
    vm.runInContext('Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(__now()); } static now() { return __now(); } };', context);
    vm.runInContext(read('../../shared/sync-doc.js'), context);
    window.MSSync = context.MSSync;
    context.__break = breakRender;
    vm.runInContext(pageScript.replace(/\n    function render\(\) \{/, (line) => line + ' if (__break) { __break = false; throw new Error("畫不出來"); }'), context);
    events.get('DOMContentLoaded')();
    await clock.advance(0);
    const tab = context.__page;
    const ids = (d) => d.roster.flatMap((x) => x.members.map((m) => m.id)).sort();
    const p = {
        clock, line, cloud, log, page: tab, context, raw, element,
        answer: (value) => { answer = value; },
        signIn: (uid) => auth(uid ? { uid } : null),
        fire: me.fire,
        close() { tab.sync.detach(); context.setTimeout = () => 0; if (device) device.tabs.splice(device.tabs.indexOf(me), 1); },
        note: (id, text) => tab.commit(() => { tab.data.roster.find((x) => x.members[0].id === id).note = text; }),
        shown: () => tab.data.roster.map((x) => x.members[0].id + x.note).sort(),
        said: (id) => { const read = (n) => (typeof n === 'string' ? n : n ? [n.textContent, ...(n.children || []).map(read)].join('') : ''); return read(element(id)); },
        logout: () => element('logout-btn').listeners.get('click')(),
        status: () => element('cloudStatusText').textContent,
        add: (id) => tab.commit(() => { tab.data.roster.push(player(id)); }),
        remove: (id) => tab.commit(() => { tab.data.roster = tab.data.roster.filter((x) => x.members[0].id !== id); }),
        ids: () => ids(tab.data), cloudIds: () => ids(cloud.doc),
    };
    if (login) { p.signIn('u'); await clock.advance(2000); assert.equal(tab.sync.state(), 'ready'); }
    return p;
}

test('開頁讀雲端一直沒回應：30 秒後說讀不到，網路好了自己載入', async () => {
    const p = await page({ login: false });
    p.line.hang = true;
    p.signIn('u');
    await p.clock.advance(29000);
    assert.equal(p.page.sync.state(), 'loading');
    await p.clock.advance(2000);
    assert.equal(p.page.sync.state(), 'failed');
    assert.match(p.status(), /讀不到雲端/);
    p.line.hang = false;
    await p.clock.advance(60000);
    assert.equal(p.page.sync.state(), 'ready');
    assert.deepEqual(p.ids(), ['p1']);
});

test('存檔時讀不到雲端：30 秒後當作失敗自動再試；放棄的那次之後通了也不能再寫', async () => {
    const p = await page();
    p.line.hang = true;
    p.add('p2');
    await p.clock.advance(32000);
    assert.match(p.status(), /儲存失敗/);
    p.remove('p2');
    p.add('p3');
    p.line.hang = false;
    await p.clock.advance(60000);
    assert.deepEqual([p.ids(), p.cloudIds()], [['p1', 'p3'], ['p1', 'p3']]);
    assert.equal(p.cloud.doc.version, 2, '只寫一次');
    assert.match(p.status(), /已同步/);
});

test('已經送出的寫入很久才有回應：等到結果才存下一次，期間刪掉的不會跑回來', async () => {
    const p = await page();
    p.line.lateReply = 45000;
    p.add('p2');
    await p.clock.advance(35000);
    p.remove('p2');
    p.line.lateReply = 0;
    await p.clock.advance(5000);
    assert.doesNotMatch(p.status(), /已同步|失敗/);
    await p.clock.advance(60000);
    assert.deepEqual([p.ids(), p.cloudIds()], [['p1'], ['p1']]);
    assert.match(p.status(), /已同步/);
});

for (const [name, change, expected] of [
    ['剛加一位', () => {}, ['p1', 'p2']],
    ['剛加一位又刪掉', (p) => p.remove('p2'), ['p1']],
]) {
    test(`上傳沒回應時登出 (${name})：等 15 秒就先問，按取消不登出，按確定先下載備份`, async () => {
        for (const answer of [false, true]) {
            const p = await page();
            p.answer(answer);
            p.line.lateReply = 1e9;
            p.add('p2');
            await p.clock.advance(2000);
            change(p);
            p.logout();
            await p.clock.advance(14000);
            assert.deepEqual([p.log.asked.length, p.page.sync.state()], [0, 'ready']);
            await p.clock.advance(2000);
            assert.equal(p.log.asked.length, 1);
            assert.equal(p.page.sync.state(), answer ? 'off' : 'ready');
            assert.deepEqual(p.log.downloads.map(({ data }) => data.roster.map((x) => x.members[0].id)), answer ? [expected] : []);
        }
    });
}

test('登出：很快就傳完的不問；等待時登入狀態變了就不再登出', async () => {
    const p = await page();
    p.add('p2');
    p.logout();
    await p.clock.advance(20000);
    assert.deepEqual([p.log.asked.length, p.log.downloads.length, p.page.sync.state(), p.cloudIds()], [0, 0, 'off', ['p1', 'p2']]);

    const q = await page();
    q.line.lateReply = 1e9;
    q.add('p2');
    await q.clock.advance(2000);
    q.logout();
    await q.clock.advance(5000);
    q.signIn('v');
    await q.clock.advance(20000);
    assert.equal(q.log.asked.length, 0);
    assert.equal(q.page.tabState.getOwner(), 'v');
});

test('存檔途中換帳號：前一個帳號還沒送出的不能寫', async () => {
    const p = await page();
    p.line.hang = true;
    p.add('p2');
    await p.clock.advance(2000);
    p.signIn(null);
    p.line.hang = false;
    await p.clock.advance(60000);
    assert.deepEqual(p.cloudIds(), ['p1']);
});

test('回應遺失、交易自己重跑時卡住：可能已經寫進去了，不能放棄，期間刪掉的不會跑回來', async () => {
    const p = await page();
    p.line.loseReply = true;
    p.clock.setTimeout(() => { p.line.hang = true; }, 1250);   // 1 秒後送出、寫進去，重跑時卡住
    p.add('p2');
    await p.clock.advance(40000);
    assert.deepEqual(p.cloudIds(), ['p1', 'p2']);
    p.remove('p2');
    p.line.loseReply = p.line.hang = false;
    await p.clock.advance(60000);
    assert.deepEqual([p.ids(), p.cloudIds()], [['p1'], ['p1']]);
    assert.deepEqual(p.log.errors, []);
});

// ---- 登出、換帳號：帳號的資料不留在這台電腦、不跑到下一個帳號；還沒上傳的不會不見 ----
const empty = () => fixture();
const localIds = (raw) => JSON.parse(raw.get('bond_tracker_data_v1') || '{"roster":[]}').roster.flatMap((x) => x.members.map((m) => m.id));

test('讀不到雲端時記的資料：登出會清掉，下一個帳號拿不到；登入前就在這台的還在', async () => {
    for (const before of [[], ['g1']]) {
        const p = await page({ login: false, doc: empty() });
        p.signIn(null);
        before.forEach((id) => p.add(id));
        p.line.hang = true;
        p.signIn('a');
        await p.clock.advance(31000);
        p.add('p2');
        p.logout();
        await p.clock.advance(20000);
        assert.equal(p.log.downloads.length, 1, '清掉前先下載備份');
        assert.deepEqual([p.ids(), localIds(p.raw)], [before, before]);
    }
});

test('在別的頁登出時還有修改沒上傳：打開後看不到，換別人登入也拿不到，原帳號登入自動補存', async () => {
    const raw = new Map();
    const p = await page({ raw });
    p.line.hang = true;
    p.add('p2');
    await p.clock.advance(3000);

    const later = await page({ raw, login: false });
    later.signIn(null);
    await later.clock.advance(100);
    assert.deepEqual([later.ids(), localIds(raw)], [[], []]);
    later.signIn('b');
    await later.clock.advance(3000);
    assert.deepEqual(later.cloudIds(), ['p1']);
    later.signIn('u');
    await later.clock.advance(5000);
    assert.deepEqual([later.ids(), later.cloudIds()], [['p1', 'p2'], ['p1', 'p2']]);
    assert.deepEqual([...raw.keys()].filter((key) => key.startsWith('bond_parked')), []);
});

test('換帳號後讀不到雲端：不顯示前一個帳號的資料，沒上傳的先備份；讀得到時前一個帳號的比對資料也清掉', async () => {
    for (const offline of [true, false]) {
        const raw = new Map();
        const p = await page({ raw });
        p.line.hang = true;
        p.add('p2');
        await p.clock.advance(3000);
        const later = await page({ raw, login: false });
        later.line.hang = offline;
        later.signIn('b');
        await later.clock.advance(31000);
        assert.deepEqual(later.ids(), offline ? [] : ['p1']);
        assert.equal(later.log.downloads.length, 1);
        assert.deepEqual([...raw.keys()].filter((key) => /_u$/.test(key)), ['bond_parked_v1_u'], '只收著，留給原帳號下次登入');
    }
});

test('登出時開著的視窗關掉、清空，不留前一個人的內容', async () => {
    const p = await page();
    const hidden = [];
    p.context.window.bootstrap = { Modal: { getInstance: (el) => ({ hide: () => hidden.push(el) }) } };
    let rows = ['小明'];
    p.element('memberRows').replaceChildren = (...next) => { rows = next; };
    p.element('partnerHandle').value = '小明的帳號';
    p.element('progressModalTitle').textContent = '和 小明 的羈絆進度';
    p.logout();
    await p.clock.advance(1000);
    assert.equal(hidden.length, 5);
    assert.deepEqual([rows, p.element('partnerHandle').value, p.element('progressModalTitle').textContent], [[], '', '']);
});

test('開頁後才知道登入的是誰：視窗裡是前一個人的內容就關掉清空，是自己的不動', async () => {
    for (const [next, cleared] of [[null, true], ['b', true], ['u', false]]) {
        const raw = new Map();
        const first = await page({ raw });
        first.line.hang = true;
        first.add('p2');   // 還沒上傳
        await first.clock.advance(3000);
        const p = await page({ raw, login: false });
        const hidden = [];
        p.context.window.bootstrap = { Modal: { getInstance: (el) => ({ hide: () => hidden.push(el) }) } };
        p.element('partnerHandle').value = '前一個人的隊友';
        p.signIn(next);
        await p.clock.advance(100);
        assert.deepEqual([hidden.length > 0, p.element('partnerHandle').value], [cleared, cleared ? '' : '前一個人的隊友']);
    }
});

test('雲端資料多到頁面會停住：當作讀不到，不覆蓋雲端，頁面照常開', async () => {
    const doc = fixture('p1');
    doc.accounts = Array.from({ length: 5000 }, (_, i) => ({ id: 'a' + i, name: '帳號' + i, level: 1, bonds: [], history: [] }));
    const p = await page({ login: false, doc });
    p.signIn('u');
    await p.clock.advance(5000);
    assert.equal(p.page.sync.state(), 'failed');
    assert.equal(p.page.data.accounts.length, 0);
    assert.equal(p.cloud.doc.accounts.length, 5000);
    for (const text of [p.status(), p.said('playSection'), p.element('toastText').textContent]) assert.match(text, /太大|太多/);
    assert.match(p.said('playSection'), /帳號太多（5,000，上限 100）.*還在雲端/);
});

test('這台電腦的資料多到頁面會停住：另外留著，不拿來顯示', async () => {
    const raw = new Map([['bond_tracker_data_v1', JSON.stringify({ accounts: [{ id: 'a' }], roster: Array.from({ length: 10000 }, (_, i) => player('m' + i)) })]]);
    const p = await page({ login: false, raw });
    assert.equal(p.page.data.roster.length, 0);
    assert.ok([...raw.keys()].some((key) => key.endsWith('corrupt_backup')));
    p.signIn(null);
    await p.clock.advance(100);
    assert.match(p.said('playSection'), /隊友太多（10,000，上限 2,000）.*還留在這台電腦/);
});

test('資料太大時的下載，只給留下資料的那個帳號或沒有主人的資料用', async () => {
    const big = JSON.stringify({ accounts: [{ id: 'a' }], roster: Array.from({ length: 10000 }, (_, i) => player('m' + i)) });
    for (const [owner, shown] of [[null, /下載原始資料/], ['a', /用原本的帳號登入才能下載/]]) {
        const raw = new Map([['bond_tracker_data_v1', big]]);
        if (owner) { raw.set('bond_last_uid_v1', owner); raw.set('bond_sync_base_v1_' + owner, big); }
        await page({ login: false, raw });
        const p = await page({ login: false, raw });   // 換下一個人開頁
        p.signIn(null);
        await p.clock.advance(100);
        assert.match(p.said('playSection'), shown);
        if (owner) assert.doesNotMatch(p.said('playSection'), /下載原始資料/);
    }
});

test('開頁畫面畫不出來時，登入照樣能用', async () => {
    const p = await page({ login: false, breakRender: true });
    p.signIn('u');
    await p.clock.advance(3000);
    assert.equal(p.page.sync.state(), 'ready');
    assert.match(p.log.errors.join(), /畫不出來/);
});

// ---- 幾個頁面同時開著，只有其中一頁收到登出：還登入著的照常用，每筆最後一次的修改都算數 ----
function sharedDevice() {
    const d = { clock: createClock(), line: { hang: false, lateReply: 0, loseReply: false, offline: false }, raw: new Map(), tabs: [], clouds: {} };
    for (const [uid, id] of [['a', 'p1'], ['b', 'q1']]) d.clouds[uid] = { doc: Object.assign(fixture(id), { version: 1 }), at: 1, rev: 1 };
    d.open = async (uid, ms = 2000) => { const p = await page({ login: false, device: d }); p.uid = uid; p.signIn(uid); await d.clock.advance(ms); return p; };
    d.cloud = (uid) => d.clouds[uid].doc.roster.map((x) => x.members[0].id + x.note).sort();
    // 首頁或別的工具收到登出
    d.otherPageSignedOut = () => Shared.clearSignedOutData(undefined, { sessionStorage: { length: 0 }, localStorage: { getItem: (k) => d.raw.get(k) ?? null, get length() { return d.raw.size; }, key: (i) => [...d.raw.keys()][i],
        setItem(k, v) { if (d.full?.(k)) throw new Error('空間滿'); d.raw.set(k, v); d.tabs.forEach((t) => d.clock.setTimeout(() => t.fire('storage', { key: k, newValue: v }), 10)); },
        removeItem(k) { if (d.raw.delete(k)) d.tabs.forEach((t) => d.clock.setTimeout(() => t.fire('storage', { key: k, newValue: null }), 10)); } } });
    // 別台裝置：直接改雲端
    d.phone = (uid, id, note) => {
        const cloud = d.clouds[uid], doc = structuredClone(cloud.doc);
        doc.roster = [...doc.roster.filter((x) => x.members[0].id !== id), { ...player(id), note }];
        Object.assign(cloud, { doc: { ...doc, version: doc.version + 1 }, at: d.clock.now(), rev: cloud.rev + 1 });
    };
    d.parked = (uid) => d.raw.get('bond_parked_v1_' + uid) ?? null;
    return d;
}

test('別的頁清掉後這一頁照常上傳、又改過：重開不會變回舊的', async () => {
    const d = sharedDevice();
    let p = await d.open('a');
    p.note('p1', '舊');
    await d.clock.advance(50);
    d.otherPageSignedOut();
    await d.clock.advance(5000);
    assert.deepEqual([d.cloud('a'), d.parked('a')], [['p1舊'], null]);
    p.note('p1', '新');
    await d.clock.advance(5000);
    p.close();
    p = await d.open('a', 5000);
    assert.deepEqual([p.shown(), d.cloud('a')], [['p1新'], ['p1新']]);
});

test('離線時別的頁清掉、又刪又加：重開後照最後的樣子，刪掉的不會跑回來', async () => {
    for (const early of [true, false]) {
        const d = sharedDevice();
        let p = await d.open('a');
        d.line.offline = true;
        if (early) p.add('p2');
        p.note('p1', '舊');
        await d.clock.advance(1000);
        d.otherPageSignedOut();
        await d.clock.advance(100);
        if (early) p.remove('p2');
        p.add('p3');
        p.note('p1', '新');
        await d.clock.advance(1000);
        p.close();
        d.line.offline = false;
        p = await d.open('a', 5000);
        assert.deepEqual([p.shown(), d.cloud('a'), d.parked('a')], [['p1新', 'p3'], ['p1新', 'p3'], null]);
    }
});

test('同一頁登出後馬上又登入同一個帳號：還沒上傳的自動補回', async () => {
    const d = sharedDevice();
    const p = await d.open('a');
    p.add('p2');
    p.signIn(null);
    await d.clock.advance(20);
    assert.deepEqual(p.shown(), []);
    p.signIn('a');
    await d.clock.advance(5000);
    assert.deepEqual([p.shown(), d.cloud('a'), d.parked('a')], [['p1', 'p2'], ['p1', 'p2'], null]);
});

test('空間滿、收不起來：先下載備份，不會默默不見', async () => {
    const d = sharedDevice();
    const p = await d.open('a');
    d.line.offline = true;
    d.full = (key) => key.includes('parked');
    p.add('p2');
    await d.clock.advance(100);
    p.signIn(null);
    await d.clock.advance(100);
    assert.deepEqual(p.log.downloads.map(({ data }) => data.roster.map((x) => x.members[0].id)), [['p1', 'p2']]);
});

test('補存時同一位雲端也改過：說明採用這台的，並先下載雲端那版', async () => {
    const d = sharedDevice();
    let p = await d.open('a');
    d.line.offline = true;
    p.note('p1', '這台');
    await d.clock.advance(1000);
    p.close();
    d.otherPageSignedOut();
    d.phone('a', 'p1', '別台');
    d.line.offline = false;
    p = await d.open('a', 5000);
    assert.deepEqual(d.cloud('a'), ['p1這台']);
    assert.deepEqual(p.log.downloads.map(({ name, data }) => [name.startsWith('bond_cloud_backup'), data.roster[0].note]), [[true, '別台']]);
    assert.match(p.element('toastText').textContent, /兩邊都改過，採用這台的版本/);
});

test('更新前就開著的舊版頁面留下的：雲端之後又更新過就不併入，改下載備份；沒更新過照常補存', async () => {
    for (const newer of [true, false]) {
        const d = sharedDevice();
        let p = await d.open('a');
        d.line.offline = true;
        p.note('p1', '舊');
        await d.clock.advance(100);
        d.raw.delete('bond_line_v1');   // 舊版頁面不會寫編號
        p.close();
        d.otherPageSignedOut();
        if (newer) Object.assign(d.clouds.a, { at: Date.now() + 1000, rev: 9 }).doc = Object.assign(fixture('p1', 'p2'), { version: 2 });
        d.line.offline = false;
        p = await d.open('a', 5000);
        assert.deepEqual([d.cloud('a'), p.log.downloads.length, d.parked('a')], [newer ? ['p1', 'p2'] : ['p1舊'], newer ? 1 : 0, null]);
    }
});

test('兩頁都還登入著、別台又新增一位：兩頁輪流改，別台新增的不會不見', async () => {
    const d = sharedDevice();
    const p = await d.open('a'), q = await d.open('a');
    d.otherPageSignedOut();
    await d.clock.advance(100);
    d.phone('a', 'p50', '');
    p.note('p1', '甲');
    await d.clock.advance(5000);
    assert.deepEqual(d.cloud('a'), ['p1甲', 'p50']);
    q.add('p2');
    await d.clock.advance(300);
    p.note('p1', '甲二');
    await d.clock.advance(10000);
    assert.deepEqual(d.cloud('a'), ['p1甲二', 'p2', 'p50']);
});

test('別的分頁剛上傳完，這一頁接著替同一位玩家寫備註：備註和玩家底下的遊戲帳號都在', async () => {
    const d = sharedDevice();
    const p = await d.open('a'), q = await d.open('a');
    d.otherPageSignedOut();
    await d.clock.advance(100);
    p.add('p2');
    await d.clock.advance(100);
    assert.deepEqual(q.ids(), ['p1', 'p2']);
    for (let i = 0; i < 300 && d.parked('a'); i++) await d.clock.advance(10);   // 剛上傳完、拿掉收著的那一份
    q.note('p2', '備註');
    await d.clock.advance(20000);
    assert.deepEqual(d.cloud('a'), ['p1', 'p2備註']);
});

test('分頁還留著前一個帳號的資料、這台電腦又有現在帳號剛記的：前一個帳號的不會跑進來', async () => {
    const d = sharedDevice();
    d.line.offline = true;
    const p = await d.open('a', 1000);
    p.add('p2');
    const late = await page({ login: false, device: d });   // 開頁時看到 a 的，還沒回報登入的是誰
    assert.deepEqual(late.ids(), ['p2']);
    p.signIn('b');
    await d.clock.advance(100);
    p.add('q2');
    late.signIn('b');
    assert.doesNotMatch(late.ids().join(), /p2/);
    await d.clock.advance(1000);
    d.line.offline = false;
    p.fire('online'); late.fire('online');
    await d.clock.advance(60000);
    assert.doesNotMatch(d.cloud('b').join(), /p2/);
});

function random(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// 固定種子：幾個頁面、兩個帳號，隨機編輯、清理、登出登入、離線連線、重開。
// 只在載入過雲端的頁面編輯：沒讀到雲端時記的羈絆資料合不起來，照既有規則問使用者
// 別台裝置只新增、修改自己加的那幾位
async function randomRun(seed, steps, otherDevice = false) {
    const phone = random(seed + 1e6), phoneIds = { a: [], b: [] }, deleted = { a: new Set(), b: new Set() };
    const rnd = random(seed), pick = (list) => list[Math.floor(rnd() * list.length)], d = sharedDevice();
    const expected = { a: new Map([['p1', '']]), b: new Map([['q1', '']]) };
    const pages = [];
    let next = 1;
    const open = async (uid) => { const p = await d.open(uid, 0); p.answer(true); p.name = 'P' + next++; pages.push(p); return p; };
    const close = (p) => { p.close(); pages.splice(pages.indexOf(p), 1); };
    await open('a'); await open('a');
    await d.clock.advance(3000);
    for (let step = 0; step < steps; step++) {
        if (otherDevice && phone() < 0.3) {
            const uid = phone() < 0.6 ? 'a' : 'b', mine = phoneIds[uid];
            const id = mine.length && phone() < 0.4 ? mine[Math.floor(phone() * mine.length)] : 'm' + step + '_', note = 'v' + step;
            if (!mine.includes(id)) mine.push(id);
            d.phone(uid, id, note);
            expected[uid].set(id, note);
        }
        const p = pick(pages), action = rnd();
        if (action < 0.5) {
            if (p.uid && p.page.tabState.getOwner() === p.uid) {
                const want = expected[p.uid], seen = p.ids().filter((id) => want.has(id) && !phoneIds[p.uid].includes(id)), kind = rnd(), id = seen.length ? pick(seen) : null;
                if (kind < 0.4 || !id) { const added = 'n' + next++ + '_'; p.add(added); want.set(added, ''); }
                else if (kind < 0.7) { const text = 't' + next++; p.note(id, text); want.set(id, text); }
                else if (p.shown().includes(id + want.get(id))) { p.remove(id); want.delete(id); deleted[p.uid].add(id); }
            }
        } else if (action < 0.62) { d.otherPageSignedOut(); }
        else if (action < 0.7) { p.uid = null; p.signIn(null); }
        else if (action < 0.8) { p.uid = pick(['a', 'a', 'b']); p.signIn(p.uid); }
        else if (action < 0.86) { d.line.offline = !d.line.offline; if (!d.line.offline) pages.forEach((q) => q.fire('online')); }
        else if (action < 0.93) { close(p); if (!pages.length || rnd() < 0.7) await open(pick(['a', 'a', 'b', null])); }
        else if (pages.length < 4) await open(pick(['a', 'b']));
        await d.clock.advance(pick([60, 60, 200, 1500, 6000]));
    }
    d.line.offline = false;
    while (pages.length) close(pages[0]);
    await d.clock.advance(1000);
    for (const uid of ['a', 'b', 'a']) {
        const p = await open(uid);
        await d.clock.advance(8000);
        assert.deepEqual(p.shown(), d.cloud(uid), `種子 ${seed}：畫面和雲端一樣`);
        close(p);
    }
    // 不見、變回舊的、跑到別人那裡、重複都不行；刪掉的又出現另外算 (兩邊都離線或還沒看到對方的修改時，寧可多留)
    let revived = 0;
    for (const uid of ['a', 'b']) {
        const kept = d.clouds[uid].doc.roster.map((x) => ({ id: x.members[0].id, text: x.note })).filter(({ id }) => expected[uid].has(id) || !deleted[uid].has(id));
        revived += d.clouds[uid].doc.roster.map((x) => ({ id: x.members[0].id, text: x.note })).length - kept.length;
        assert.deepEqual(kept.map(({ id, text }) => id + text).sort(), [...expected[uid]].map(([id, text]) => id + text).sort(), `種子 ${seed}：${uid} 每筆都是最後的樣子`);
        assert.equal(d.parked(uid), null);
    }
    return revived;
}
test('多頁隨機操作：每筆最後一次的編輯或刪除都算數，不重複、不跑到別人的帳號', async () => {
    let revived = 0;
    for (let seed = 1; seed <= 100; seed++) revived += await randomRun(seed, 25, seed % 2 === 0);
    assert.equal(revived, 0, '刪掉的又出現');
});
