// 寫入成功但回應遺失、還沒到：這時刪掉或改回去的不能又跑回來，別台新增的也不能被刪；登出沒傳完一定先問 (測試架見 cloud-page.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClock, createWorld, createDevice, openTab, record: rec } = require('./cloud-page.js');

const FOREVER = 1e9;
const cloudIds = (world, uid = 'u') => (world.get(uid)?.records || []).map((r) => r.id).sort((a, b) => a - b);
const pullsOf = (world, id) => world.get('u').records.find((r) => r.id === id).pulls;

async function page(cloud = [rec(1)]) {
    const clock = createClock(), world = createWorld(), device = createDevice(clock);
    if (cloud) world.put('u', cloud, 1);
    const p = openTab({ clock, world, device });
    p.signIn('u');
    await clock.advance(1000);
    return Object.assign(p, {
        clock, world, line: device.line,
        async otherTab() { const tab = openTab({ clock, world, device }); tab.signIn('u'); await clock.advance(1000); return tab; },
        async otherDevice() { const tab = openTab({ clock, world, device: createDevice(clock) }); tab.signIn('u'); await clock.advance(1000); return tab; },
        // 關掉這個分頁 (送出去的還在路上)，重新打開
        async reopen() {
            p.page.sync.detach();
            device.tabs.splice(device.tabs.indexOf(p), 1);
            return p.otherTab();
        },
        // 改完等到寫進雲端，但這台收不到回應
        async sendAndLose(change) {
            const { writes } = world;
            device.line.loseReply = 1;
            change();
            await clock.advance(1000);
            device.line.loseReply = 0;
            assert.equal(world.writes, writes + 1, '有寫進雲端');
        },
        // 改完送出，40 秒後才寫進雲端 (比別的分頁等鎖的時間久)
        async sendSlowly(change) {
            const waits = [100, 40000];
            device.line.delay = () => waits.shift() ?? 10;
            change();
            await clock.advance(1000);
        },
        // 改完等到寫進雲端，回應一直沒到
        async sendAndWait(change) {
            device.line.lateReply = FOREVER;
            change();
            await clock.advance(1000);
            device.line.lateReply = 0;
        },
    });
}
const settled = (p, tab = p) => {
    assert.equal(tab.page.tabState.isDirty(tab.page.records), false, '沒有還沒確認的');
    assert.equal(p.device.raw.has('ms.gacha.sent.u'), false, '確認後清掉記號');
};

for (const [name, undo] of Object.entries({
    '刪掉剛加的': [(p) => p.add(2), (p) => p.page.remove(2)],
    '抽數改回原值': [(p) => p.edit(1, { pulls: 99 }), (p) => p.edit(1, { pulls: 10 })],
})) {
    test(`上傳沒回應時${name}再登出：等 15 秒後一定先問`, async () => {
        const [change, back] = undo;
        for (const answer of [false, true]) {
            const p = await page();
            await p.sendAndWait(() => change(p));
            back(p);
            const asked = [];
            p.confirm = (text) => { asked.push(text); return answer; };
            p.logout();
            await p.clock.advance(14000);
            assert.equal(asked.length, 0);
            await p.clock.advance(2000);
            assert.equal(asked.length, 1);
            assert.equal(p.page.sync.state(), answer ? 'off' : 'ready');
            assert.deepEqual(p.log.downloads.map(({ data }) => data.map(({ id, pulls }) => [id, pulls])), answer ? [[[1, 10]]] : [], '備份是使用者最後的內容，只下載一次');
        }
    });

    test(`寫入成功但回應遺失，再試之前${name}：不會跑回來`, async () => {
        const [change, back] = undo;
        const p = await page();
        await p.sendAndLose(() => change(p));
        back(p);
        await p.clock.advance(60000);
        assert.deepEqual([p.ids(), cloudIds(p.world), pullsOf(p.world, 1)], [[1], [1], 10]);
        assert.match(p.page.status, /雲端已同步/);
        settled(p);
    });
}

test('回應遺失後，Firestore 自己重跑交易：不當成別台改過', async () => {
    const p = await page();
    p.line.sdkRetry = true;
    p.line.loseReply = 1;
    p.clock.setTimeout(() => { p.line.loseReply = 0; }, 550);
    p.add(2);
    await p.clock.advance(5000);
    assert.equal(p.world.writes, 2);
    assert.doesNotMatch(p.toast(), /其他裝置/);
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[1, 2], [1, 2]]);
    settled(p);
});

test('回應還沒到就刪掉，同帳號又來一次登入事件：已經寫進去、還沒寫進去都不會跑回來', async () => {
    const p = await page();
    await p.sendAndWait(() => p.add(2));
    p.page.remove(2);
    p.signIn('u');
    await p.clock.advance(60000);
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[1], [1]]);
    settled(p);

    // 送出後卡在路上：重新登入時雲端還是舊的，之後才寫進去
    const q = await page();
    await q.sendSlowly(() => q.add(2));
    q.page.remove(2);
    q.signIn('u');
    await q.clock.advance(120000);
    assert.deepEqual([q.ids(), cloudIds(q.world)], [[1], [1]]);
    settled(q);
});

test('回應遺失後刪掉、關掉分頁再打開：不會跑回來', async () => {
    const p = await page();
    await p.sendAndLose(() => p.add(2));
    p.page.remove(2);
    const again = await p.reopen();
    await p.clock.advance(60000);
    assert.deepEqual([again.ids(), cloudIds(p.world)], [[1], [1]]);
    settled(p, again);
});

test('只有一筆、回應遺失後刪掉：雲端也變空，重新打開也一樣', async () => {
    for (const reopen of [false, true]) {
        const p = await page(null);
        await p.sendAndLose(() => p.add(2));
        p.page.remove(2);
        const tab = reopen ? await p.reopen() : p;
        await p.clock.advance(60000);
        assert.deepEqual([tab.ids(), cloudIds(p.world)], [[], []], `重新打開：${reopen}`);
        settled(p, tab);
    }
});

test('兩個分頁：一個送出沒收到回應，另一個刪掉、又加一筆：刪的不回來，加的都在', async () => {
    const p = await page(), other = await p.otherTab();
    await p.sendAndLose(() => p.add(2));
    other.page.remove(2);
    other.add(3);
    await p.clock.advance(120000);
    assert.deepEqual([p.ids(), other.ids(), cloudIds(p.world)], [[1, 3], [1, 3], [1, 3]]);
    settled(p);
    settled(p, other);
});

test('回應遺失後別台接著新增：別台的一定留著', async () => {
    const p = await page();
    await p.sendAndLose(() => p.add(2));
    const other = await p.otherDevice();
    other.add(3);
    await p.clock.advance(1000);
    p.page.remove(2);
    await p.clock.advance(60000);
    assert.ok(cloudIds(p.world).includes(3) && p.ids().includes(3));
    settled(p);
});

test('送出的內容已經合併了別台新增的，回應遺失：這台還沒看過的那筆不會被當成刪掉', async () => {
    const p = await page();
    const other = await p.otherDevice();
    other.add(3);
    await p.clock.advance(1000);
    await p.sendAndLose(() => p.add(2));
    assert.deepEqual(cloudIds(p.world), [1, 2, 3]);
    p.page.remove(2);
    await p.clock.advance(60000);
    assert.ok(cloudIds(p.world).includes(3) && p.ids().includes(3));
    settled(p);
});

test('沒寫進去的那次，剛好和別台的版本號、時間都一樣：看內容不同就不當成自己寫的', async () => {
    const p = await page();
    p.line.loseReply = 0;
    p.line.delay = () => 400;
    p.add(2);
    await p.clock.advance(700);
    p.line.offline = true;   // 送出了，沒寫進去
    await p.clock.advance(1000);
    const [sent] = JSON.parse(p.device.raw.get('ms.gacha.sent.u')).list;
    p.world.put('u', [rec(1), rec(3)], sent.version, sent.updatedAt);
    p.page.remove(2);
    p.line.offline = false;
    await p.clock.advance(60000);
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[1, 3], [1, 3]]);
    settled(p);
});

test('沒確認的記號只給同一個帳號用：登出、換帳號就清掉，別台新增的不受影響', async () => {
    for (const next of [null, 'v']) {
        const p = await page();
        await p.sendAndLose(() => p.add(2));
        p.page.remove(2);
        p.signIn(next);
        await p.clock.advance(1000);
        assert.equal(p.device.raw.has('ms.gacha.sent.u'), false);
        assert.equal(p.log.downloads.length, 1, '還不確定有沒有刪到雲端：登出先備份');
        p.signIn('u');
        await p.clock.advance(60000);
        assert.deepEqual(p.ids(), [1], '登出前刪掉的有補回去，不會跑回來');
        assert.equal(p.world.get('v'), null);
    }
});

test('舊版留下或壞掉的記號不影響載入與存檔', async () => {
    for (const raw of ['壞掉', '{}', '[null,1,{"version":"x"}]', '[{"version":1,"updatedAt":1,"print":"x"}]',
        '{"tip":"x","list":[null,1,{"version":"x"},{"version":9,"updatedAt":1,"print":"x"}]}', '{"list":3}', 'null']) {
        const p = await page();
        p.device.raw.set('ms.gacha.sent.u', raw);
        const tab = await p.reopen();
        assert.deepEqual(tab.ids(), [1]);
        tab.add(2);
        await p.clock.advance(5000);
        assert.deepEqual(cloudIds(p.world), [1, 2]);
        settled(p, tab);
    }
});

test('還沒送出就卡住，又把剛加的刪掉：看起來沒有修改，登出等太久一樣先問', async () => {
    const p = await page();
    p.line.hang = true;
    p.add(2);
    await p.clock.advance(1000);
    p.page.remove(2);
    assert.equal(p.page.tabState.isDirty(p.page.records), false);
    const asked = [];
    p.confirm = (text) => { asked.push(text); return true; };
    p.logout();
    await p.clock.advance(16000);
    assert.equal(asked.length, 1);
    assert.equal(p.log.downloads.length, 1);
});

test('改用雲端的紀錄、或本機紀錄壞掉時忘掉送出過的版本：晚到的那一版不會被當成這台刪掉的', () => {
    const { createStore } = require('../storage.js');
    const { createTabState, sentEntry } = require('../sync.js');
    const values = new Map();
    const store = createStore(() => ({ getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: (k) => values.delete(k) }), () => {});
    const tab = createTabState({ store, sanitize: (list) => list });
    const stamp = { version: 1, updatedAt: 1 }, sent = sentEntry({ version: 2, updatedAt: 2 }, [rec(1), rec(2)], [rec(1), rec(2)]);
    const start = () => { tab.open(); tab.replaceForCloud('u', [rec(1)], [rec(1)], stamp, false); tab.noteSent(sent, true); assert.equal(tab.sentList().length, 1); };
    start();
    tab.replaceForCloud('u', [rec(1)], [rec(1)], stamp, false, { keepSent: true });
    assert.equal(tab.sentList().length, 1, '保留了本機的修改：雲端還是舊的，晚點可能才寫進去');
    tab.replaceForCloud('u', [rec(1)], [rec(1)], stamp, false);
    assert.equal(tab.sentList().length, 0);
    start();
    tab.replaceForCloud('v', [rec(1)], [rec(1)], stamp, false, { keepSent: true });
    assert.equal(tab.sentList().length, 0, '別的帳號');
    start();
    values.set('gachaRecords', '壞掉');
    tab.open();
    assert.equal(values.has('ms.gacha.sent.u'), false);
});

test('空帳號剛記一筆就刪掉、上傳還在路上，同帳號又來一次登入事件：晚到的不會留在雲端', async () => {
    const p = await page(null);
    await p.sendSlowly(() => p.add(2));
    p.page.remove(2);
    p.signIn('u');
    await p.clock.advance(30000);
    assert.equal(p.page.sync.state(), 'ready');
    await p.clock.advance(60000);
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[], []]);
    settled(p);
});

test('紀錄寫不進這台電腦：送出後沒收到回應、關掉再打開，雲端的一筆都不能少', async () => {
    const full = (p, on) => { p.device.full = (key) => on && key === 'gachaRecords'; };
    const cases = {
        '送出時就寫不進去': async (p) => { full(p, true); await p.sendAndLose(() => p.add(2)); },
        '舊的記號還在，之後的修改才寫不進去': async (p) => {
            await p.sendAndLose(() => p.add(2));
            full(p, true);
            await p.sendAndLose(() => p.add(3));
        },
        '紀錄和記號都寫不進去': async (p) => { p.device.full = (key) => /gachaRecords|sent/.test(key); await p.sendAndLose(() => p.add(2)); },
        '記號留著，紀錄變成較舊的內容': async (p) => { await p.sendAndLose(() => p.add(2)); p.device.raw.set('gachaRecords', JSON.stringify([rec(1, { pulls: 11 })])); },
        '記號留著，紀錄變舊後又改過': async (p) => {
            await p.sendAndLose(() => p.add(2));
            p.page.sync.detach();
            p.device.raw.set('gachaRecords', JSON.stringify([rec(1, { pulls: 11 })]));
            const tab = openTab({ clock: p.clock, world: p.world, device: p.device });
            tab.edit(1, { pulls: 12 });
        },
    };
    for (const [name, run] of Object.entries(cases)) {
        const p = await page();
        p.line.offline = true;
        p.edit(1, { pulls: 11 });   // 先有一筆沒上傳的修改
        await p.clock.advance(1000);
        p.line.offline = false;
        await run(p);
        const before = cloudIds(p.world);
        const tab = await p.reopen();
        p.device.full = () => false;
        await p.clock.advance(60000);
        assert.ok(before.includes(2));
        assert.deepEqual([cloudIds(p.world), tab.ids()], [before, before], name);
    }
});

test('記號自己寫不進去：刪掉的可能回來，但一筆都不會少', async () => {
    const p = await page();
    p.device.full = (key) => key.includes('sent');
    await p.sendAndLose(() => p.add(2));
    p.page.remove(2);
    const tab = await p.reopen();
    await p.clock.advance(60000);
    assert.deepEqual([tab.ids(), cloudIds(p.world)], [[1, 2], [1, 2]]);
});

test('登出等太久、畫面是空的但沒刪過雲端的紀錄：不說「刪除全部」，也不下載空的備份', async () => {
    for (const start of ['sendAndWait', 'hang']) {
        const p = await page(null);
        if (start === 'hang') { p.line.hang = true; p.add(2); await p.clock.advance(1000); } else await p.sendAndWait(() => p.add(2));
        p.page.remove(2);
        const asked = [];
        p.confirm = (text) => { asked.push(text); return true; };
        p.logout();
        await p.clock.advance(16000);
        assert.equal(asked.length, 1);
        assert.doesNotMatch(asked[0], /刪除全部|備份/);
        assert.match(asked[0], /可能會再出現/);
        assert.deepEqual([p.log.downloads.length, p.page.sync.state()], [0, 'off'], start);
    }
    // 真的把雲端的紀錄刪光、還沒存到：照舊
    const q = await page();
    q.line.hang = true;
    q.page.remove(1);
    const asked = [];
    q.confirm = (text) => { asked.push(text); return true; };
    q.logout();
    await q.clock.advance(16000);
    assert.match(asked[0], /刪除全部紀錄/);
    assert.equal(q.log.downloads.length, 1);
});

test('回應遺失、交易自己重跑時卡住：可能已經寫進去了，不能放棄', async () => {
    const p = await page();
    p.line.sdkRetry = true;
    p.line.loseReply = 1;
    p.device.full = (key) => key.includes('sent');   // 沒有記號可用時也要對
    p.add(2);
    p.clock.setTimeout(() => { p.line.hang = true; }, 550);
    await p.clock.advance(40000);
    p.page.remove(2);
    p.line.loseReply = 0;
    p.line.hang = false;
    await p.clock.advance(60000);
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[1], [1]]);
    assert.equal(p.log.errors.filter((text) => text.includes('Auto-save failed')).length, 0);
});

test('只更新到一部分的檔案：提示重新整理，不啟動', () => {
    const { sentEntry, ...oldSync } = require('../sync.js');
    const { sentPrefix, ...oldStorage } = require('../storage.js');
    assert.ok(sentEntry && sentPrefix);
    for (const modules of [{ GachaSync: oldSync }, { GachaStorage: oldStorage }]) {
        const clock = createClock();
        const p = openTab({ clock, world: createWorld(), device: createDevice(clock), modules });
        assert.equal(p.page, undefined);
        assert.match(p.context.document.getElementById('cloudStatusText').textContent, /請重新整理/);
    }
});

test('回應遺失後離線改內容、刪掉、復原：連線後保留改過的內容', async () => {
    const p = await page();
    await p.sendAndLose(() => p.add(2));
    p.line.offline = true;
    p.edit(2, { pulls: 99 });
    p.page.remove(2);
    p.page.undo();
    await p.clock.advance(1000);
    assert.deepEqual(p.ids(), [1, 2]);
    p.line.offline = false;
    await p.clock.advance(60000);
    assert.deepEqual([cloudIds(p.world), pullsOf(p.world, 2), p.page.records.find((r) => r.id === 2).pulls], [[1, 2], 99, 99]);
    settled(p);
});

test('載入雲端時紀錄寫不進這台電腦：本機原本多的那筆不會被當成這個分頁刪掉的', async () => {
    const p = await page();
    p.device.raw.set('gachaRecords', JSON.stringify([rec(1), rec(2)]));   // 「未上傳」標記當時也沒寫成
    p.world.put('u', [rec(1), rec(4)], 2);
    p.device.full = (key) => key === 'gachaRecords';
    const tab = await p.reopen();
    assert.deepEqual(tab.ids(), [1, 4]);
    p.device.full = () => false;
    tab.add(5);
    await p.clock.advance(60000);
    assert.deepEqual([tab.ids(), cloudIds(p.world)], [[1, 2, 4, 5], [1, 2, 4, 5]]);
});

test('空間滿時重新打開：之後的刪除、改名、清空都要有效，別台刪掉的不會跑回來', async () => {
    const cases = {
        '刪一筆': [(tab) => tab.page.remove(2), ['1:活動1']],
        '清空全部': [(tab) => tab.page.save([]), []],
        '改活動名': [(tab) => tab.edit(2, { event: '改名' }), ['1:活動1', '2:改名']],
        '別台刪掉、這台新增': [(tab) => tab.add(3, { event: '新的' }), ['1:活動1', '3:新的'], [rec(1, { event: '活動1' })]],
    };
    for (const [name, [change, expected, cloudNow]] of Object.entries(cases)) {
        const p = await page([rec(1, { event: '活動1' }), rec(2, { event: '活動2' })]);
        if (cloudNow) p.world.put('u', cloudNow, 2);
        p.device.full = (key) => key === 'gachaRecords';
        const tab = await p.reopen();
        change(tab);
        await p.clock.advance(60000);
        const list = (records) => records.map((r) => `${r.id}:${r.event}`).sort().join();   // 比字串：頁面的陣列來自另一個執行環境
        assert.equal(list(tab.page.records), expected.join(), name + '：畫面');
        assert.equal(list(p.world.get('u').records), expected.join(), name + '：雲端');
    }
});

test('紀錄裡雲端存不了的欄位會拿掉，不認得的正常欄位照留，之後照樣上傳', async () => {
    const clock = createClock(), world = createWorld(), device = createDevice(clock);
    const row = { id: 1, date: '2026-12-01', event: '活動', account: '大號', pulls: 1, notes: '', tag: '' };
    const tab = openTab({ clock, world, device });
    tab.signIn('u');
    await clock.advance(3000);
    const { records } = tab.page.sanitizeRecords([{ ...row, 壞的: [[1]], __x__: 1, '': 2, 新欄位: { a: [1] } }]);
    assert.deepEqual(JSON.parse(JSON.stringify(records)), [{ ...row, 新欄位: { a: [1] } }]);
});
