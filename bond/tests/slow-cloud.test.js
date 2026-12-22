// 雲端一直沒回應時：讀取 30 秒當作失敗再試、已送出的寫入等到結果、登出最多等 15 秒。跑頁面實際的 script.js (假時鐘、假雲端)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const L = require('../bond.js');
const S = require('../tab-sync.js');
const { createClock } = require('../../gacha/tests/cloud-page.js');

const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n');
// 把頁面裡面的東西露出來給測試用 (只在測試的副本上加)
const pageScript = read('../script.js').replace(/\n\}\);\s*$/, '\n    globalThis.__page = { commit, tabState, sync, get data() { return data; } };\n});');
const player = (id) => ({ id: 'person_' + id, social: { platform: 'LINE', customPlatform: '', handle: id }, note: '', createdAt: 1, members: [{ id, name: id, level: 100, createdAt: 1 }] });
const fixture = (...ids) => L.normalizeData(L.sanitizeData({ settings: { staminaPerGame: 60 }, roster: ids.map(player),
    accounts: [{ id: 'acc', name: '甲', level: 500, createdAt: 1, bonds: [], history: [] }] })).data;

// line：hang 一直不回應、lateReply 寫進去了但回應多久才到、loseReply 寫進去了但收不到
async function page({ login = true } = {}) {
    const clock = createClock(), line = { hang: false, lateReply: 0, loseReply: false }, elements = new Map(), events = new Map(), raw = new Map();
    const cloud = { doc: fixture('p1'), at: 1, rev: 1, reads: 0 };
    cloud.doc.version = 1;
    const log = { downloads: [], asked: [], errors: [] };
    let auth, answer = true, blob;
    class Element {
        constructor() { this.listeners = new Map(); this.style = {}; this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; }
        addEventListener(type, handler) { this.listeners.set(type, handler); }
        setAttribute() {} removeAttribute() {} append() {} replaceChildren() {} focus() {}
        click() { if (this.download) log.downloads.push({ name: this.download, data: blob }); }
    }
    const element = (id) => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
    const hop = async () => { await clock.sleep(100); while (line.hang) await clock.sleep(100); };
    const snap = () => { const { doc, at } = structuredClone(cloud); return { exists: () => true, data: () => ({ ...doc, lastUpdated: { toMillis: () => at } }) }; };
    const window = {
        BondLogic: L, BondTabSync: S, firebaseAuth: {}, db: {}, onAuthStateChanged: (_, fn) => { auth = fn; }, signOut: () => auth(null),
        addEventListener: (name, fn) => events.set(name, fn), doc: (_, ...parts) => parts.join('/'),
        getDoc: async () => { await hop(); cloud.reads++; return snap(); },
        async runTransaction(_, perform) {
            for (;;) {
                let seen, written;
                const result = await perform({
                    get: async () => { await hop(); seen = cloud.rev; return snap(); },
                    set(_, { lastUpdated, ...doc }) { written = { doc: structuredClone(doc), at: lastUpdated.getTime() }; },
                });
                await hop();
                if (seen !== cloud.rev) continue;
                Object.assign(cloud, written, { rev: cloud.rev + 1 });
                if (line.loseReply) continue;   // 回應遺失：Firestore 會自己重跑交易
                if (line.lateReply) await clock.sleep(line.lateReply);
                return result;
            }
        },
    };
    const context = vm.createContext({
        window, __now: clock.now, structuredClone,
        localStorage: { getItem: (k) => raw.get(k) ?? null, setItem: (k, v) => raw.set(k, String(v)), removeItem: (k) => raw.delete(k) },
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
    vm.runInContext(pageScript, context);
    events.get('DOMContentLoaded')();
    await clock.advance(0);
    const tab = context.__page;
    const ids = (d) => d.roster.flatMap((x) => x.members.map((m) => m.id)).sort();
    const p = {
        clock, line, cloud, log, page: tab, context,
        answer: (value) => { answer = value; },
        signIn: (uid) => auth(uid ? { uid } : null),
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
