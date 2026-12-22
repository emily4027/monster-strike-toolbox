// 執行：node --test tests/sync-doc.test.js
// 共用存檔流程 (shared/sync-doc.js)：用假時鐘、假雲端和一個最小的工具 (資料是一組 id) 驗證排程與作廢
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, withTimeout } = require('../shared/sync-doc.js');

// 假時鐘：advance 會依時間順序跑到期的計時器，中間讓 Promise 都跑完
function createClock() {
    let now = 1000000, seq = 0;
    const queue = [];
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    const clock = {
        Date: { now: () => now },
        setTimeout(fn, ms = 0) { queue.push({ at: now + ms, id: ++seq, fn }); return seq; },
        clearTimeout(id) { const i = queue.findIndex((t) => t.id === id); if (i >= 0) queue.splice(i, 1); },
        sleep: (ms) => new Promise((resolve) => clock.setTimeout(resolve, ms)),
        timers: () => queue.length,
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

// 假雲端：每個使用者一份 { ids, version }；寫入要版本沒變才成功 (和 Firestore 交易一樣會重跑)
function createCloud(clock) {
    const cloud = {
        docs: new Map(), offline: false, loseReply: false, delay: 100, reads: 0, writes: 0, active: 0, maxActive: 0, reading: 0, maxReading: 0, log: [],
        async hop() {
            await clock.sleep(cloud.delay);
            if (cloud.offline) throw new Error('離線');
        },
        async read(uid) {
            cloud.maxReading = Math.max(cloud.maxReading, ++cloud.reading);
            try { await cloud.hop(); } finally { cloud.reading--; }
            cloud.reads++;
            const doc = cloud.docs.get(uid);
            return doc ? { ids: [...doc.ids], version: doc.version } : null;
        },
        async transact(uid, merge) {
            cloud.active++;
            cloud.maxActive = Math.max(cloud.maxActive, cloud.active);
            cloud.log.push(clock.Date.now());
            try {
                for (;;) {
                    const seen = await cloud.read(uid);
                    const next = merge(seen);
                    await cloud.hop();
                    if ((cloud.docs.get(uid)?.version || 0) !== (seen?.version || 0)) continue;
                    cloud.docs.set(uid, { ids: [...next.ids], version: next.version });
                    cloud.writes++;
                    if (cloud.loseReply) {
                        cloud.loseReply = false;
                        throw new Error('回應遺失');
                    }
                    return next;
                }
            } finally { cloud.active--; }
        },
    };
    return cloud;
}

// 最小的工具：本機一組 id、上次同步的基準；合併＝聯集。回傳的 doc 就是流程層的介面
function createTool(clock, cloud, options = {}) {
    const tool = { ids: new Set(), base: null, version: 0, loads: 0, failures: [], saved: 0 };
    const dirty = () => !tool.base || tool.ids.size !== tool.base.size;
    tool.dirty = dirty;
    tool.doc = create({
        env: { ...clock, navigator: options.navigator, AbortSignal },
        lockName: 'test.lock',
        async load({ uid, stale, check, ready }) {
            const seen = await cloud.read(uid);
            if (stale() && !options.careless) return;
            if (check && seen && seen.version === tool.version) return;
            tool.loads++;
            tool.base = new Set(seen ? seen.ids : []);
            tool.version = seen ? seen.version : 0;
            for (const id of tool.base) tool.ids.add(id);
            ready();
            if (dirty()) tool.doc.touch();
        },
        async save({ uid, stale }) {
            if (!dirty()) return;
            const snapshot = [...tool.ids];
            const out = await cloud.transact(uid, (seen) => ({ ids: [...new Set([...(seen ? seen.ids : []), ...snapshot])], version: (seen ? seen.version : 0) + 1 }));
            if (stale()) return;
            tool.saved++;
            tool.base = new Set(out.ids);
            tool.version = out.version;
            for (const id of out.ids) tool.ids.add(id);
            if (dirty()) tool.doc.touch();
        },
        loadFailed: (error) => tool.failures.push(error.message),
        ...options.flow,
    });
    tool.add = (id) => { tool.ids.add(id); tool.doc.touch(); };
    return tool;
}

async function ready(options) {
    const clock = createClock(), cloud = createCloud(clock), tool = createTool(clock, cloud, options);
    tool.doc.attach('u');
    await clock.advance(500);
    assert.equal(tool.doc.state(), 'ready');
    return { clock, cloud, tool };
}

test('載入完成前不寫：載入中的修改先留著，載入後才合併上傳', async () => {
    const clock = createClock(), cloud = createCloud(clock), tool = createTool(clock, cloud);
    cloud.docs.set('u', { ids: ['cloud'], version: 3 });
    cloud.delay = 5000;
    tool.doc.attach('u');
    assert.equal(tool.doc.state(), 'loading');
    tool.add('early');
    assert.equal(tool.doc.pending(), false);
    assert.equal(await Promise.race([tool.doc.flush(), clock.advance(4000).then(() => 'waiting')]), 'waiting', 'flush 也要等載入');
    assert.equal(cloud.writes, 0);
    await clock.advance(30000);
    assert.equal(tool.doc.state(), 'ready');
    assert.deepEqual(cloud.docs.get('u').ids.sort(), ['cloud', 'early']);
    assert.equal(cloud.writes, 1);
});

test('延遲存檔：連續修改只存一次', async () => {
    const { clock, cloud, tool } = await ready();
    tool.add('a');
    await clock.advance(600);
    tool.add('b');
    assert.equal(tool.doc.pending(), true);
    await clock.advance(900);
    assert.equal(cloud.writes, 0, '最後一次修改後還沒滿 1 秒');
    await clock.advance(1000);
    assert.equal(cloud.writes, 1);
    assert.equal(tool.doc.pending(), false);
    assert.deepEqual(cloud.docs.get('u').ids, ['a', 'b']);
});

test('存檔失敗自動重試：5→15→30→60→60 秒，成功後歸零', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.offline = true;
    cloud.delay = 0;
    tool.add('a');
    await clock.advance(1000 + 5000 + 15000 + 30000 + 60000 + 60000 + 100);
    const gaps = cloud.log.map((at, i) => at - (cloud.log[i - 1] ?? at)).slice(1);
    assert.deepEqual(gaps, [5000, 15000, 30000, 60000, 60000]);
    cloud.offline = false;
    await clock.advance(60000);
    assert.deepEqual(cloud.docs.get('u').ids, ['a']);
    assert.equal(clock.timers(), 0, '成功後不再排重試');
    cloud.offline = true;
    cloud.log.length = 0;
    tool.add('b');
    await clock.advance(1000 + 5000 + 100);
    assert.deepEqual(cloud.log.map((at, i) => at - (cloud.log[i - 1] ?? at)).slice(1), [5000], '重新從 5 秒開始');
});

test('恢復連線補傳：不用等到下一次重試', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.offline = true;
    tool.add('a');
    await clock.advance(1000 + 5000 + 15000 + 30000 + 2000);
    assert.equal(cloud.writes, 0);
    cloud.offline = false;
    tool.doc.recheck();
    await clock.advance(500);
    assert.deepEqual(cloud.docs.get('u').ids, ['a']);
    assert.equal(tool.dirty(), false);
});

test('同時只有一個存檔：存到一半又改、又有人催，結束後才存下一次', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.delay = 3000;
    tool.add('a');
    await clock.advance(1500);
    assert.equal(tool.doc.saving(), true);
    tool.add('b');
    tool.doc.recheck();
    const flushed = tool.doc.flush();
    tool.add('c');
    await clock.advance(60000);
    assert.equal(await flushed, true);
    assert.equal(cloud.maxActive, 1);
    assert.equal(tool.doc.saving(), false);
    assert.deepEqual(cloud.docs.get('u').ids, ['a', 'b', 'c']);
});

test('同一台的兩個分頁共用鎖：輪流存取，不重疊', async () => {
    const clock = createClock(), cloud = createCloud(clock);
    let tail = Promise.resolve();
    const names = [];
    const navigator = { locks: { request(name, _, task) { names.push(name); const run = tail.then(task); tail = run.catch(() => {}); return run; } } };
    const a = createTool(clock, cloud, { navigator }), b = createTool(clock, cloud, { navigator });
    a.doc.attach('u');
    b.doc.attach('u');
    await clock.advance(1000);
    cloud.delay = 2000;
    a.add('a');
    b.add('b');
    await clock.advance(60000);
    assert.equal(cloud.maxActive, 1);
    assert.deepEqual(cloud.docs.get('u').ids, ['a', 'b']);
    assert.ok(names.every((name) => name === 'test.lock'));
});

test('過期結果作廢：存檔中途登出，結果不採用、不重試', async () => {
    for (const fail of [false, true]) {
        const { clock, cloud, tool } = await ready();
        cloud.delay = 3000;
        tool.add('a');
        await clock.advance(2000);
        assert.equal(tool.doc.saving(), true);
        tool.doc.detach();
        cloud.offline = fail;
        assert.equal(tool.doc.state(), 'off');
        assert.equal(tool.doc.saving(), false);
        await clock.advance(6500);   // 舊的那次這時已經回來 (成功或失敗)
        assert.equal(clock.timers(), 0, '過期的結果不排重試');
        await clock.advance(300000);
        assert.equal(tool.saved, 0, '回來的結果沒有套用到畫面');
        assert.equal(clock.timers(), 0);
        assert.equal(cloud.log.length, 1, '沒有再送一次');
    }
});

test('過期結果作廢：存檔、載入中途換帳號，舊帳號的結果不會套到新帳號', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.docs.set('other', { ids: ['x'], version: 7 });
    cloud.delay = 3000;
    tool.add('a');
    await clock.advance(2000);
    const flushed = tool.doc.flush();
    tool.ids = new Set();   // 工具在換帳號時清掉上一個人的資料
    tool.base = null;
    tool.doc.attach('other');
    assert.equal(tool.doc.state(), 'loading');
    await clock.advance(60000);
    assert.equal(await flushed, false, '等存檔的人會知道登入狀態變了');
    assert.equal(tool.saved, 0);
    assert.equal(tool.doc.state(), 'ready');
    assert.deepEqual([...tool.ids], ['x']);
    assert.equal(tool.version, 7);
    assert.deepEqual(cloud.docs.get('other'), { ids: ['x'], version: 7 }, '新帳號的雲端沒被寫到');

    // 載入中途換帳號：慢的那次回來後不能把狀態改成已載入
    const next = createTool(clock, cloud);
    cloud.delay = 5000;
    next.doc.attach('u');
    await clock.advance(1000);
    cloud.delay = 20000;
    next.doc.attach('other');
    await clock.advance(10000);
    assert.equal(next.doc.state(), 'loading', '舊帳號的載入回來了，新帳號還沒');
    assert.equal(next.loads, 0);
    await clock.advance(30000);
    assert.equal(next.doc.state(), 'ready');
    assert.deepEqual([...next.ids], ['x']);
});

test('過期結果作廢：工具忘了檢查時，舊帳號的載入也不能把新帳號變成已載入；登出會取消排好的存檔', async () => {
    const clock = createClock(), cloud = createCloud(clock), tool = createTool(clock, cloud, { careless: true });
    cloud.delay = 5000;
    tool.doc.attach('u');
    await clock.advance(1000);
    cloud.delay = 20000;
    tool.doc.attach('other');
    await clock.advance(10000);
    assert.equal(tool.loads, 1, '粗心的工具套用了舊結果');
    assert.equal(tool.doc.state(), 'loading', '流程層仍然知道新帳號還沒載入');
    tool.add('x');
    assert.equal(tool.doc.pending(), false);
    await clock.advance(30000);
    assert.equal(tool.doc.state(), 'ready');

    const { clock: c2, tool: t2 } = await ready();
    t2.add('a');
    assert.equal(c2.timers(), 1);
    t2.doc.detach();
    assert.equal(c2.timers(), 0);
    assert.equal(t2.doc.pending(), false);
});

test('過期結果作廢：還在等別的分頁放鎖時就登出，輪到時不再讀寫', async () => {
    const clock = createClock(), cloud = createCloud(clock);
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const tool = createTool(clock, cloud, { navigator: { locks: { request: (name, _, task) => gate.then(task) } } });
    tool.doc.attach('u');
    await clock.advance(100);
    tool.doc.detach();
    release();
    await clock.advance(1000);
    assert.equal(cloud.maxReading, 0);
});

test('回應遺失後重送：雲端只有一份，不重複', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.loseReply = true;
    tool.add('a');
    await clock.advance(1500);
    assert.deepEqual(cloud.docs.get('u').ids, ['a'], '其實已經寫進去，只是沒收到回應');
    assert.equal(tool.dirty(), true);
    await clock.advance(5000);
    assert.deepEqual(cloud.docs.get('u').ids, ['a']);
    assert.equal(tool.dirty(), false);
    assert.equal(tool.saved, 1);
    assert.equal(clock.timers(), 0);
});

test('第一次載入失敗：只通知一次，背景自動重試，連上後恢復並補傳', async () => {
    const clock = createClock(), cloud = createCloud(clock), tool = createTool(clock, cloud);
    cloud.offline = true;
    cloud.delay = 0;
    tool.doc.attach('u');
    await clock.advance(100);
    assert.equal(tool.doc.state(), 'failed');
    tool.add('a');
    assert.equal(tool.doc.pending(), false, '讀不到雲端時不排存檔');
    await clock.advance(5000 + 15000 + 30000);
    assert.equal(cloud.writes, 0);
    assert.deepEqual(tool.failures, ['離線'], '背景重試失敗不再通知');
    assert.equal(tool.doc.state(), 'failed');
    cloud.offline = false;
    await clock.advance(60000 + 2000);
    assert.equal(tool.doc.state(), 'ready');
    assert.deepEqual(cloud.docs.get('u').ids, ['a']);
});

test('使用者按重試：變回載入中，再失敗會再通知一次', async () => {
    const clock = createClock(), cloud = createCloud(clock), tool = createTool(clock, cloud);
    cloud.offline = true;
    tool.doc.attach('u');
    await clock.advance(1000);
    tool.doc.reload();
    assert.equal(tool.doc.state(), 'loading');
    await clock.advance(1000);
    assert.equal(tool.doc.state(), 'failed');
    assert.equal(tool.failures.length, 2);
    cloud.offline = false;
    tool.doc.reload();
    await clock.advance(1000);
    assert.equal(tool.doc.state(), 'ready');
    assert.equal(tool.doc.reload() instanceof Promise, true, '已載入時按重試不做事');
    assert.equal(tool.doc.state(), 'ready');
});

test('背景重試還在路上時按重試：不會同時讀兩次，失敗照樣通知', async () => {
    const clock = createClock(), cloud = createCloud(clock), tool = createTool(clock, cloud);
    cloud.offline = true;
    tool.doc.attach('u');
    await clock.advance(1000);
    cloud.delay = 4000;
    await clock.advance(5000);   // 背景重試已送出、還沒回來
    assert.equal(cloud.reading, 1);
    tool.doc.reload();
    tool.doc.recheck();
    assert.equal(tool.doc.state(), 'loading');
    await clock.advance(4000);
    assert.equal(cloud.maxReading, 1);
    assert.equal(tool.doc.state(), 'failed');
    assert.equal(tool.failures.length, 2, '使用者在等的這次失敗要通知');
    cloud.offline = false;
    await clock.advance(30000);
    assert.equal(tool.doc.state(), 'ready');
    assert.equal(cloud.maxReading, 1);
});

test('回到分頁：60 秒內不重讀；讀不到也不改狀態、不重試', async () => {
    const { clock, cloud, tool } = await ready();
    const reads = cloud.reads;
    await clock.advance(30000);
    tool.doc.recheck();
    await clock.advance(1000);
    assert.equal(cloud.reads, reads, '離上次載入不到 60 秒');
    await clock.advance(30000);
    cloud.docs.set('u', { ids: ['other-device'], version: 9 });
    tool.doc.recheck();
    tool.doc.recheck();
    await clock.advance(1000);
    assert.equal(cloud.reads, reads + 1);
    assert.deepEqual([...tool.ids], ['other-device']);
    tool.doc.recheck();
    await clock.advance(1000);
    assert.equal(cloud.reads, reads + 1, '剛看過');

    await clock.advance(60000);
    cloud.offline = true;
    const warn = console.warn;
    console.warn = () => {};
    try {
        tool.doc.recheck();
        await clock.advance(300000);
    } finally { console.warn = warn; }
    assert.equal(tool.doc.state(), 'ready');
    assert.deepEqual(tool.failures, []);
    assert.equal(clock.timers(), 0);

    // 有修改在等存檔時不檢查 (存檔那一步會合併)
    cloud.offline = false;
    cloud.delay = 0;
    const before = cloud.reads;
    tool.add('mine');
    tool.doc.recheck();
    await clock.advance(500);
    assert.equal(cloud.reads, before);
});

test('存檔完成算看過雲端；存檔時刻之後 60 秒內不重讀', async () => {
    const { clock, cloud, tool } = await ready();
    await clock.advance(120000);
    tool.add('a');
    await clock.advance(2000);
    const reads = cloud.reads;
    tool.doc.recheck();
    await clock.advance(1000);
    assert.equal(cloud.reads, reads);
});

test('未登入：什麼都不做', async () => {
    const clock = createClock(), cloud = createCloud(clock), tool = createTool(clock, cloud);
    tool.add('a');
    tool.doc.recheck();
    tool.doc.reload();
    assert.equal(await tool.doc.flush(), true);
    await clock.advance(120000);
    assert.equal(cloud.reads + cloud.writes, 0);
    assert.equal(tool.doc.state(), 'off');
});

test('關掉重試 (retryMs: [])：失敗後不會自己再送，用來確認重試真的有作用', async () => {
    const { clock, cloud, tool } = await ready({ flow: { retryMs: [] } });
    cloud.offline = true;
    tool.add('a');
    await clock.advance(2000);
    cloud.offline = false;
    await clock.advance(600000);
    assert.equal(cloud.writes, 0);
    assert.equal(tool.dirty(), true);
});

test('沒有權限這類再試也不會好的錯誤：不自動重試；回到分頁或又有修改時才再試', async () => {
    const { clock, cloud, tool } = await ready();
    const hop = cloud.hop;
    let tries = 0;
    cloud.hop = async () => { tries++; throw Object.assign(new Error('沒有權限'), { code: 'permission-denied' }); };
    tool.add('a');
    await clock.advance(600000);
    assert.equal(tries, 1);
    assert.equal(tool.dirty(), true);
    tool.doc.recheck();
    await clock.advance(600000);
    assert.equal(tries, 2);
    cloud.hop = hop;
    tool.add('b');
    await clock.advance(5000);
    assert.equal(tool.dirty(), false);
});

test('存檔失敗時剛好又有修改：照排好的重試時間，不會每秒一直送', async () => {
    const { clock, cloud, tool } = await ready();
    const hop = cloud.hop;
    let tries = 0;
    cloud.hop = async () => { tries++; tool.doc.touch(); await clock.sleep(100); throw new Error('離線'); };
    tool.add('a');
    await clock.advance(20000);   // 1 秒後第一次，之後隔 5、15 秒
    assert.ok(tries <= 3, `試了 ${tries} 次`);
    cloud.hop = hop;
    await clock.advance(60000);
    assert.equal(tool.dirty(), false);
});

// ---- refresh()、run() ----
test('強制重讀：剛讀過也會再讀，雲端沒變照樣套用；看得出是強制的，不影響排好的存檔', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.docs.set('u', { ids: ['other-tool'], version: 9 });
    const reads = cloud.reads, loads = tool.loads;
    tool.add('mine');   // 還在等 1 秒
    const result = tool.doc.refresh();
    assert.equal(tool.doc.state(), 'ready', '重讀期間仍是已載入');
    await clock.advance(500);
    assert.equal(await result, true);
    assert.equal(cloud.reads, reads + 1);
    assert.deepEqual([...tool.ids].sort(), ['mine', 'other-tool']);
    assert.equal(tool.doc.pending(), true);
    await clock.advance(3000);
    assert.deepEqual(cloud.docs.get('u').ids.sort(), ['mine', 'other-tool']);
    const again = tool.doc.refresh();
    await clock.advance(500);
    assert.equal(await again, true);
    assert.equal(tool.loads, loads + 2, '雲端沒變也套用');
    assert.equal(clock.timers(), 0);
});

test('強制重讀和存檔撞在一起：輪流做、不重疊，兩邊的資料都在', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.delay = 3000;
    tool.add('a');
    await clock.advance(1500);
    assert.equal(tool.doc.saving(), true);
    cloud.docs.set('u', { ids: ['other-tool'], version: 9 });   // 存到一半，別的工具改了雲端
    const refreshed = tool.doc.refresh();
    tool.add('b');
    await clock.advance(60000);
    assert.equal(await refreshed, true);
    assert.equal(cloud.maxReading, 1);
    assert.deepEqual(cloud.docs.get('u').ids.sort(), ['a', 'b', 'other-tool']);
    assert.equal(tool.dirty(), false);
    assert.equal(tool.doc.pending(), false);
});

test('強制重讀失敗：停止存檔、通知一次、自動重試，連上後重讀的內容與期間的修改都在', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.docs.set('u', { ids: ['other-tool'], version: 9 });
    cloud.offline = true;
    const refreshed = tool.doc.refresh();
    tool.add('a');
    await clock.advance(1000);
    assert.equal(await refreshed, false);
    assert.equal(tool.doc.state(), 'failed');
    assert.equal(tool.doc.pending(), false);
    assert.deepEqual(tool.failures, ['離線']);
    assert.equal(await tool.doc.refresh(), false, '讀不到雲端時交給自動重試');
    cloud.offline = false;
    await clock.advance(30000);
    assert.equal(tool.doc.state(), 'ready');
    assert.deepEqual(cloud.docs.get('u').ids.sort(), ['a', 'other-tool']);
    assert.equal(clock.timers(), 0);
});

test('強制重讀途中換帳號或還沒登入：回傳 false，舊結果不採用', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.docs.set('u', { ids: ['old-user'], version: 9 });
    cloud.delay = 3000;
    const refreshed = tool.doc.refresh();
    await clock.advance(1000);
    cloud.docs.set('other', { ids: ['x'], version: 1 });
    tool.doc.attach('other');
    await clock.advance(10000);
    assert.equal(await refreshed, false);
    assert.deepEqual([...tool.ids], ['x']);
    assert.equal(tool.doc.state(), 'ready');
    tool.doc.detach();
    assert.equal(await tool.doc.refresh(), false);
});

test('跑別的雲端工作：等存檔做完才跑，跑的時候不存檔；期間的修改之後照樣存', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.delay = 3000;
    tool.add('a');
    await clock.advance(1500);
    const log = [];
    const work = tool.doc.run(async ({ uid, stale }) => {
        log.push(cloud.active, uid, stale());
        await cloud.transact('u', (seen) => ({ ids: [...seen.ids, 'task'], version: seen.version + 1 }));
        return 'done';
    });
    assert.deepEqual(log, [], '存檔還沒做完');
    await clock.advance(9000);
    tool.add('b');
    await clock.advance(60000);
    assert.equal(await work, 'done');
    assert.deepEqual(log, [0, 'u', false]);
    assert.equal(cloud.maxActive, 1);
    assert.deepEqual(cloud.docs.get('u').ids.sort(), ['a', 'b', 'task']);
    assert.equal(clock.timers(), 0);
});

test('跑別的雲端工作：排好的存檔不會不見，失敗重試中也一樣；工作失敗照樣丟出、不重試、不改狀態', async () => {
    const { clock, cloud, tool } = await ready();
    tool.add('a');
    const slow = tool.doc.run(() => clock.sleep(5000));   // 比存檔的 1 秒久
    await clock.advance(4000);
    assert.equal(cloud.writes, 0);
    await clock.advance(3000);
    assert.equal(await slow, undefined);
    assert.deepEqual(cloud.docs.get('u').ids, ['a']);

    cloud.offline = true;
    tool.add('b');
    await clock.advance(1500);   // 存檔失敗，等 5 秒後重試
    let runs = 0;
    const failing = assert.rejects(tool.doc.run(async () => { runs++; await clock.sleep(100); throw new Error('壞了'); }), /壞了/);
    cloud.offline = false;
    await clock.advance(5000);
    await failing;
    assert.equal(runs, 1);
    assert.equal(tool.doc.state(), 'ready');
    assert.deepEqual(cloud.docs.get('u').ids, ['a', 'b']);
    assert.equal(clock.timers(), 0);
});

test('跑別的雲端工作時登出或換帳號：還沒輪到就不執行，跑到一半的結果作廢，失敗也不丟出', async () => {
    const { clock, cloud, tool } = await ready();
    cloud.docs.set('other', { ids: ['x'], version: 1 });
    let runs = 0;
    const early = tool.doc.run(async ({ stale }) => { await clock.sleep(3000); return stale() ? '知道作廢了' : 'ok'; });
    const waiting = tool.doc.run(() => { runs++; return 'late'; });
    await clock.advance(1000);
    tool.ids = new Set();
    tool.base = null;
    tool.doc.attach('other');
    await clock.advance(10000);
    assert.equal(await early, undefined);
    assert.equal(await waiting, undefined);
    assert.equal(runs, 0);
    assert.equal(tool.doc.state(), 'ready');
    assert.deepEqual([...tool.ids], ['x']);

    const failing = tool.doc.run(async () => { await clock.sleep(1000); throw new Error('離線'); });
    tool.doc.detach();
    await clock.advance(2000);
    assert.equal(await failing, undefined);
    assert.equal(clock.timers(), 0);
    assert.equal(await tool.doc.run(({ uid }) => [uid]).then(([uid]) => uid), null, '未登入也能用');
});

test('強制重讀、別的工作同時排很多件：一次一件，照順序，用同一把鎖', async () => {
    const names = [];
    const navigator = { locks: { request(name, _, task) { names.push(name); return Promise.resolve().then(task); } } };
    const { clock, tool } = await ready({ navigator });
    const log = [];
    let active = 0, most = 0;
    const job = (id) => tool.doc.run(async () => { most = Math.max(most, ++active); await clock.sleep(100); active--; log.push(id); return id; });
    const all = Promise.all([job(1), tool.doc.refresh(), job(2), job(3), tool.doc.flush()]);
    await clock.advance(5000);
    assert.deepEqual(await all, [1, true, 2, 3, true]);
    assert.deepEqual(log, [1, 2, 3]);
    assert.equal(most, 1);
    assert.ok(names.length >= 5 && names.every((name) => name === 'test.lock'));
});

test('withTimeout：太久沒回應就放棄；有回應照傳並清掉計時器；還不能放棄時繼續等', async () => {
    const clock = createClock(), never = new Promise(() => {}), done = [];
    const track = (promise, name) => promise.then((v) => done.push(`${name}:${v}`), (e) => done.push(`${name}!${e.message}`));
    track(withTimeout(clock.sleep(100).then(() => '好'), undefined, { env: clock }), '快');
    track(withTimeout(clock.sleep(100).then(() => { throw new Error('壞'); }), undefined, { env: clock }), '錯');
    await clock.advance(200);
    assert.deepEqual(done, ['快:好', '錯!壞']);
    assert.equal(clock.timers(), 0);

    track(withTimeout(never, undefined, { env: clock }), '卡');
    await clock.advance(29000);
    assert.equal(done.length, 2);
    await clock.advance(2000);
    assert.deepEqual(done.slice(2), ['卡!雲端太久沒有回應']);

    let sent = true;   // 已經送出：要等到結果，不能放棄
    track(withTimeout(clock.sleep(50000).then(() => '晚到'), () => !sent, { env: clock }), '送出');
    await clock.advance(60000);
    assert.deepEqual(done.slice(3), ['送出:晚到']);
    track(withTimeout(never, () => !sent, { ms: 1000, env: clock }), '之後可放棄');
    await clock.advance(1500);
    sent = false;
    await clock.advance(1000);
    assert.deepEqual(done.slice(4), ['之後可放棄!雲端太久沒有回應']);
    assert.equal(clock.timers(), 0);
});
