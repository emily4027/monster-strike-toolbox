// 雲端載入、存檔、回到分頁、斷線補傳、換帳號、登入時問、復原刪除：跑頁面實際的程式 (見 cloud-page.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClock, createWorld, createDevice, openTab, record: rec } = require('./cloud-page.js');

const RECORDS = 'gachaRecords';
const cloudIds = (world, uid = 'u') => (world.get(uid)?.records || []).map((r) => r.id).sort((a, b) => a - b);

// signedOut：登入前在這台記的；cloud：雲端原本的紀錄
async function page({ signedOut = [], cloud, version = 1, local = {}, login = true, ...options } = {}) {
    const clock = createClock(), world = createWorld(), device = createDevice(clock);
    if (cloud) world.put('u', cloud, version);
    if (signedOut.length) { device.raw.set(RECORDS, JSON.stringify(signedOut)); device.raw.set('ms.gacha.unsynced', '1'); }
    for (const [key, value] of Object.entries(local)) device.raw.set(key, value);
    const p = openTab({ clock, world, device, ...options });
    Object.assign(p, { clock, world, other: () => openTab({ clock, world, device }) });
    if (login) { p.signIn('u'); await clock.advance(1000); }
    return p;
}
// 使用者還沒回答的詢問視窗
function question() {
    let answer;
    const wait = new Promise((resolve) => { answer = resolve; });
    return { ask: () => wait, answer };
}

test('問要不要併入時別的分頁又記了一筆：三筆都在', async () => {
    const { ask, answer } = question();
    const p = await page({ signedOut: [rec(1)], cloud: [rec(2)], ask });
    assert.equal(p.page.sync.state(), 'loading');   // 等待回答期間不存檔
    p.device.raw.set(RECORDS, JSON.stringify([rec(1), rec(3)]));
    await p.clock.advance(60000);
    assert.equal(p.world.writes, 0);
    answer('add');
    await p.clock.advance(1000);
    assert.deepEqual(p.ids(), [1, 2, 3]);
    assert.deepEqual(cloudIds(p.world), [1, 2, 3]);
    assert.equal(p.world.writes, 1);
    assert.equal(p.log.downloads.length, 1);       // 補進去也先留一份備份
});

test('不併入：改用雲端並下載備份', async () => {
    const p = await page({ signedOut: [rec(1)], cloud: [rec(2)], ask: () => 'cloud' });
    assert.deepEqual(p.ids(), [2]);
    assert.equal(p.log.downloads.length, 1);
    assert.equal(p.world.writes, 0);
});

test('回答之前登入帳號變了：舊的回答不採用，新帳號重新問', async () => {
    const { ask, answer } = question();
    const p = await page({ signedOut: [rec(1)], cloud: [rec(2)], ask });
    p.world.put('other', [rec(9)], 1);
    p.signIn('other');
    answer('add');
    await p.clock.advance(1000);
    assert.equal(p.log.asks, 2);
    assert.deepEqual(cloudIds(p.world), [2], '原帳號的雲端沒被動到');
    assert.deepEqual(cloudIds(p.world, 'other'), [1, 9]);
});

test('等待登入詢問時登出：什麼都不動，再登入會重新問，紀錄還在', async () => {
    const { ask, answer } = question();
    const p = await page({ signedOut: [rec(1)], cloud: [rec(2)], ask });
    p.signIn(null);
    await p.clock.advance(1000);
    answer('cloud');   // 視窗已經收掉，晚到的回答不算
    await p.clock.advance(60000);
    assert.equal(p.page.sync.state(), 'off');
    assert.deepEqual([p.ids(), cloudIds(p.world), p.world.writes, p.log.downloads.length], [[1], [2], 0, 0]);
    p.signIn('u');
    await p.clock.advance(1000);
    assert.equal(p.log.asks, 2);
});

test('回到分頁：雲端有新版就換上，沒變不動，雲端文件不見也不重新上傳', async () => {
    const p = await page({ cloud: [rec(2)] });
    p.world.put('u', [rec(2), rec(4)], 2);
    p.show();
    await p.clock.advance(1000);
    assert.deepEqual(p.ids(), [2, 4], '剛登入或剛存過檔，第一次切回也會看');
    const { reads } = p.world;
    p.show();
    await p.clock.advance(1000);
    assert.equal(p.world.reads, reads, '30 秒內不重讀');
    const { renders } = p.log;
    await p.clock.advance(31000);
    p.show();
    await p.clock.advance(1000);
    assert.equal(p.log.renders, renders);
    p.world.docs.clear();
    await p.clock.advance(31000);
    p.show();
    await p.clock.advance(1000);
    assert.deepEqual(p.ids(), [2, 4]);
    assert.equal(p.world.writes, 0);
    assert.equal(p.log.resets, 1, '只有登入那次重設表單');
});

test('正在改某一筆、開著視窗或表單有沒存的內容：回到分頁不換資料', async () => {
    const p = await page({ cloud: [rec(2)] });
    p.world.put('u', [rec(2, { pulls: 99 })], 2);
    const busy = [(on) => { p.page.editing = on ? 2 : null; }, (on) => p.openDialog(on), (on) => { p.page.draft = on; }];
    for (const set of busy) {
        set(true);
        await p.clock.advance(31000);
        p.show();
        await p.clock.advance(1000);
        assert.equal(p.page.records[0].pulls, 10);
        set(false);
    }
    await p.clock.advance(31000);
    p.show();
    await p.clock.advance(1000);
    assert.equal(p.page.records[0].pulls, 99);
});

test('舊帳號讀取失敗，不關掉新帳號的雲端同步', async () => {
    const p = await page({ cloud: [], login: false });
    p.world.put('other', [rec(9)], 1);
    p.device.line.delay = () => 3000;
    p.signIn('u');
    await p.clock.advance(1000);
    p.signIn('other');
    p.device.line.offline = true;
    await p.clock.advance(2500);
    p.device.line.offline = false;
    assert.equal(p.page.sync.state(), 'loading');
    assert.deepEqual(p.log.errors, []);
    await p.clock.advance(10000);
    assert.equal(p.page.sync.state(), 'ready');
    assert.deepEqual(p.ids(), [9]);
});

test('兩台各記了同一筆：合併成一筆，並通知持有清單哪一筆被併掉', async () => {
    const same = { date: '2026-12-22', event: '同場', notes: '亞森' };
    const p = await page({ signedOut: [rec(1, same)], cloud: [rec(2, same), rec(3)] });
    assert.deepEqual(p.ids(), [2, 3]);   // 雲端那筆的編號不變
    assert.deepEqual(p.log.merged.map(({ from, to }) => ({ from, to })), [{ from: 1, to: 2 }]);
});

test('換帳號後讀不到雲端：本機還是前一個帳號的紀錄就先備份清掉，同一個帳號不動', async () => {
    for (const owner of ['a', 'u']) {
        const p = await page({ signedOut: [rec(1)], local: { 'ms.gacha.last_uid': owner, ['ms.gacha.sync_base.' + owner]: '[]' }, login: false });
        p.device.line.offline = true;
        p.signIn('u');
        await p.clock.advance(1000);
        assert.deepEqual(p.ids(), owner === 'a' ? [] : [1]);
        assert.equal(p.log.downloads.length, owner === 'a' ? 1 : 0);
        assert.equal(p.page.sync.state(), 'failed');
        assert.match(p.toast(), /備份|無法載入雲端資料/);
        assert.equal(p.draws.canUse(), false);
    }
});

test('只用雲端的：雲端有格式不對的紀錄時，這台的紀錄一樣先下載備份', async () => {
    const p = await page({ signedOut: [rec(1)], cloud: [rec(2), { id: 3, date: '壞的' }], ask: () => 'cloud' });
    assert.ok(p.log.downloads.some(({ data }) => data.length === 1 && data[0].id === 1), '這台的那筆');
    assert.equal(p.log.downloads.length, 2);
});

// ---- 斷線 ----
test('斷線時改的紀錄：連上後自己補傳，不用操作；別台的修改也都在', async () => {
    const p = await page({ cloud: [rec(1), rec(2)] });
    p.device.line.offline = true;
    p.add(3);
    await p.clock.advance(1000);
    assert.match(p.page.status, /雲端同步失敗/);
    p.edit(1, { pulls: 50 });
    await p.clock.advance(30000);
    assert.equal(p.world.writes, 0);
    p.world.put('u', [rec(1), rec(2, { pulls: 70 }), rec(4)], 5);   // 別台
    p.device.line.offline = false;
    await p.clock.advance(61000);
    assert.deepEqual(cloudIds(p.world), [1, 2, 3, 4]);
    assert.deepEqual(p.world.get('u').records.filter(({ id }) => id < 3).map(({ pulls }) => pulls).sort(), [50, 70]);
    assert.match(p.page.status, /雲端已同步/);
    assert.deepEqual(p.ids(), [1, 2, 3, 4]);
});

test('回到分頁或恢復網路：上次沒傳成功的馬上補傳', async () => {
    for (const event of ['show', 'online']) {
        const p = await page({ cloud: [rec(1)] });
        p.device.line.offline = true;
        p.add(2);
        await p.clock.advance(25000);   // 已經退到隔 30 秒才再試
        p.device.line.offline = false;
        if (event === 'show') p.show(); else p.fire('online');
        await p.clock.advance(500);
        assert.deepEqual(cloudIds(p.world), [1, 2], event);
    }
});

test('切走分頁：還在等的修改馬上送出', async () => {
    const p = await page({ cloud: [rec(1)] });
    p.add(2);
    p.hide();
    await p.clock.advance(210);   // 比延遲存檔的 0.3 秒早
    assert.deepEqual(cloudIds(p.world), [1, 2]);
});

test('開頁時讀不到雲端：不寫雲端，存檔時馬上再試並合併；正在改某一筆時背景重試先等', async () => {
    const p = await page({ cloud: [rec(1)], login: false });
    p.device.line.offline = true;
    p.signIn('u');
    await p.clock.advance(1000);
    assert.equal(p.page.status, '讀不到雲端，暫停同步');
    p.add(2);
    assert.equal(p.world.writes, 0);
    p.device.line.offline = false;
    await p.clock.advance(1000);   // 比背景重試的 5 秒早
    assert.deepEqual(cloudIds(p.world), [1, 2]);

    const q = await page({ cloud: [rec(1)], login: false });
    q.device.line.offline = true;
    q.signIn('u');
    await q.clock.advance(1000);
    q.device.line.offline = false;
    q.page.editing = 1;
    await q.clock.advance(100000);
    assert.equal(q.page.sync.state(), 'failed', '背景重試不打斷編輯');
    assert.equal(q.log.renders, 0);
    q.page.editing = null;
    await q.clock.advance(61000);
    assert.equal(q.page.sync.state(), 'ready');
    assert.deepEqual(q.ids(), [1]);
});

test('背景重試連上時，表單有沒存的內容又要問怎麼併入：等存檔或清空再問', async () => {
    const p = await page({ signedOut: [rec(1)], cloud: [rec(2)], login: false });
    p.device.line.offline = true;
    p.signIn('u');
    await p.clock.advance(1000);
    p.device.line.offline = false;
    p.page.draft = true;
    await p.clock.advance(100000);
    assert.equal(p.log.asks, 0);
    p.page.draft = false;
    await p.clock.advance(61000);
    assert.equal(p.log.asks, 1);
    assert.deepEqual(cloudIds(p.world), [1, 2]);
});

// ---- 換帳號 ----
test('存檔途中換帳號或登出：舊的結果不採用，不會寫進新帳號', async () => {
    for (const next of ['other', null]) {
        const p = await page({ cloud: [rec(1)] });
        p.world.put('other', [rec(9)], 7);
        p.device.line.delay = () => 2000;
        p.add(2);
        await p.clock.advance(3000);   // 讀完了、正在寫
        assert.equal(p.page.sync.saving(), true);
        p.signIn(next);
        await p.clock.advance(60000);
        assert.deepEqual(p.ids(), next ? [9] : []);
        assert.deepEqual(cloudIds(p.world, 'other'), [9]);
        assert.equal(p.world.get('other').version, 7);
        assert.equal(p.page.tabState.getOwner(), next);
        assert.equal(p.log.downloads.length, 1, '不確定有沒有存到：先下載備份');
        assert.deepEqual(p.log.downloads[0].data.map(({ id }) => id), [1, 2]);
        assert.deepEqual(p.log.errors, []);
    }
});

test('按登出：先等存檔傳完才登出；等待時帳號換了就不登出', async () => {
    const p = await page({ cloud: [rec(1)] });
    p.add(2);
    p.logout();
    await p.clock.advance(1000);
    assert.deepEqual(cloudIds(p.world), [1, 2]);
    assert.equal(p.page.sync.state(), 'off');
    assert.deepEqual([p.ids(), p.log.downloads.length], [[], 0]);

    const q = await page({ cloud: [rec(1)] });
    q.world.put('other', [rec(9)], 1);
    q.device.line.delay = () => 2000;
    q.add(2);
    q.logout();
    await q.clock.advance(1000);
    q.signIn('other');
    await q.clock.advance(20000);
    assert.equal(q.page.sync.state(), 'ready', '新帳號沒有被登出');
    assert.deepEqual(q.ids(), [9]);
});

test('還在載入就按登出：等載入完把修改傳上去才登出', async () => {
    const p = await page({ cloud: [rec(1)], login: false });
    p.device.line.delay = () => 2000;
    p.signIn('u');
    p.add(2);
    p.logout();
    await p.clock.advance(30000);
    assert.deepEqual(cloudIds(p.world), [1, 2]);
    assert.equal(p.page.sync.state(), 'off');
});

// ---- 強制重讀 (持有角色) ----
test('強制重讀和存檔撞在一起：不重疊，別的工具改的和這裡剛記的都在', async () => {
    const p = await page({ cloud: [rec(1, { notes: '舊名' }), rec(2)] });
    p.device.line.delay = () => 1000;
    p.add(3);
    await p.clock.advance(800);
    assert.equal(p.page.sync.saving(), true);
    p.world.put('u', [rec(1, { notes: '新名' }), rec(2)], 5);   // 果實改了角色名稱
    const refreshed = p.draws.refreshDraws();
    p.edit(2, { pulls: 77 });
    await p.clock.advance(60000);
    await refreshed;
    assert.equal(p.world.maxActive, 1);
    const byId = Object.fromEntries(p.world.get('u').records.map((r) => [r.id, r]));
    assert.deepEqual([byId[1].notes, byId[2].pulls, !!byId[3]], ['新名', 77, true]);
    assert.deepEqual(p.ids(), [1, 2, 3]);
    assert.equal(p.page.tabState.isDirty(p.page.records), false);
});

test('強制重讀：剛讀過、正在編輯也會換上，不重設表單；讀不到就停用一次加入', async () => {
    const p = await page({ cloud: [rec(1)] });
    p.world.put('u', [rec(1, { notes: '新名' })], 2);
    p.page.editing = 1;
    const refreshed = p.draws.refreshDraws();
    await p.clock.advance(500);
    assert.equal(await refreshed, true);
    assert.equal(p.page.records[0].notes, '新名');
    assert.equal(p.log.resets, 1);
    p.page.editing = null;
    p.device.line.offline = true;
    const failed = p.draws.refreshDraws();
    await p.clock.advance(500);
    assert.equal(await failed, false);
    assert.equal(p.draws.canUse(), false);
    p.device.line.offline = false;
    await p.clock.advance(20000);
    assert.equal(p.draws.canUse(), true);
});

// ---- 復原刪除 ----
test('復原刪除和存檔撞在一起：等刪除傳完再確認雲端，紀錄回來；別的修改不會不見', async () => {
    const p = await page({ cloud: [rec(1), rec(2)] });
    p.device.line.delay = () => 1000;
    p.page.remove(1);
    await p.clock.advance(1000);
    assert.equal(p.page.sync.saving(), true);
    const undone = p.page.undo();
    await p.clock.advance(60000);
    await undone;
    assert.equal(p.world.maxActive, 1);
    assert.deepEqual(p.ids(), [1, 2]);
    assert.deepEqual(cloudIds(p.world), [1, 2]);
    assert.equal(p.page.canUndo(), false);
});

test('復原刪除等待時：又改了資料、別台改過雲端就不復原', async () => {
    for (const change of [(p) => p.add(5), (p) => p.world.put('u', [rec(2), rec(6)], 9)]) {
        const p = await page({ cloud: [rec(1), rec(2)] });
        p.page.remove(1);
        await p.clock.advance(2000);
        assert.deepEqual(cloudIds(p.world), [2]);
        p.device.line.delay = () => 1000;
        const undone = p.page.undo();
        change(p);
        await p.clock.advance(60000);
        await undone;
        assert.match(p.toast(), /沒有復原/);
        assert.ok(!p.ids().includes(1));
        assert.ok(!cloudIds(p.world).includes(1));
        assert.equal(p.page.canUndo(), false);
    }
});

test('復原刪除等待時登出或換帳號：不復原，紀錄不會跑到新帳號', async () => {
    for (const next of ['other', null]) {
        const p = await page({ cloud: [rec(1), rec(2)] });
        p.world.put('other', [rec(9)], 1);
        p.page.remove(1);
        await p.clock.advance(2000);
        p.device.line.delay = () => 1000;
        const undone = p.page.undo();
        await p.clock.advance(500);
        p.signIn(next);
        await p.clock.advance(20000);
        await undone;
        assert.deepEqual(p.ids(), next ? [9] : []);
        assert.deepEqual([cloudIds(p.world), cloudIds(p.world, 'other')], [[2], [9]]);
        assert.equal(p.page.canUndo(), false);
        if (!next) assert.match(p.toast(), /沒有復原/);   // 換帳號時接著顯示「已載入雲端紀錄」
    }
});

test('復原刪除讀不到雲端：可以再按一次；沒登入也能復原', async () => {
    const p = await page({ cloud: [rec(1), rec(2)] });
    p.page.remove(1);
    await p.clock.advance(2000);
    p.device.line.offline = true;
    let undone = p.page.undo();
    await p.clock.advance(1000);
    await undone;
    assert.match(p.toast(), /再按一次/);
    assert.equal(p.page.canUndo(), true);
    p.device.line.offline = false;
    undone = p.page.undo();
    await p.clock.advance(2000);
    await undone;
    assert.deepEqual(cloudIds(p.world), [1, 2]);

    const q = await page({ signedOut: [rec(1), rec(2)], login: false });
    q.page.remove(1);
    q.page.undo();
    await q.clock.advance(100);
    assert.deepEqual(q.ids(), [1, 2]);
    assert.equal(q.world.reads, 0);
});

test('同一台兩個分頁一起改、一起存：輪流存取，紀錄都在', async () => {
    const p = await page({ cloud: [rec(1)] });
    const other = p.other();
    other.signIn('u');
    await p.clock.advance(1000);
    p.device.line.delay = () => 700;
    p.add(2);
    other.add(3);
    await p.clock.advance(30000);
    assert.equal(p.world.maxActive, 1);
    assert.deepEqual(cloudIds(p.world), [1, 2, 3]);
    assert.deepEqual([p.ids(), other.ids()], [[1, 2, 3], [1, 2, 3]]);
});

// ---- 作廢檢查：每一道都要有測試守著 ----
test('存檔途中換帳號，而且雲端剛被別台改過、需要合併：前一個帳號的紀錄不會進新帳號', async () => {
    for (const wait of [1000, 3000]) {   // 還在讀雲端／已經在寫
        const p = await page({ cloud: [rec(1)] });
        p.world.put('other', [rec(9)], 1);
        p.world.put('u', [rec(1), rec(5)], 2);
        p.device.line.delay = () => 2000;
        p.add(2);
        await p.clock.advance(wait);
        p.signIn('other');
        await p.clock.advance(60000);
        assert.deepEqual(p.ids(), [9]);
        assert.deepEqual(cloudIds(p.world, 'other'), [9]);
        assert.equal(p.world.get('other').version, 1);
        assert.deepEqual(cloudIds(p.world), wait === 1000 ? [1, 5] : [1, 2, 5], '讀到一半就停，已經送出的照樣完成');
    }
});

test('換帳號時詢問視窗沒收掉、舊的回答晚到：不採用', async () => {
    const { ask, answer } = question();
    let asks = 0;
    const p = await page({ signedOut: [rec(1)], cloud: [rec(2)], ask: () => (++asks === 1 ? ask() : 'cloud'), login: false });
    p.keepAsk = true;
    p.signIn('u');
    await p.clock.advance(1000);
    p.world.put('other', [], 1);
    p.signIn(null);
    await p.clock.advance(1000);
    answer('cloud');
    await p.clock.advance(1000);
    assert.deepEqual([p.ids(), p.log.downloads.length, p.page.tabState.getOwner()], [[1], 0, null]);
});

test('讀雲端途中換帳號或登出：讀回來的不套用', async () => {
    const p = await page({ cloud: [rec(1)], login: false });
    p.world.put('other', [rec(9)], 1);
    p.device.line.delay = () => 2000;
    p.signIn('u');
    await p.clock.advance(1000);
    p.signIn(null);
    await p.clock.advance(5000);
    assert.deepEqual([p.ids(), p.page.tabState.getOwner()], [[], null]);
});

test('復原刪除讀雲端途中登出再登入同一個帳號：作廢，不會放回去', async () => {
    const p = await page({ cloud: [rec(1), rec(2)] });
    p.page.remove(1);
    await p.clock.advance(2000);
    p.device.line.delay = () => 3000;
    const undone = p.page.undo();
    await p.clock.advance(2000);
    p.device.line.delay = () => 100;
    p.signIn('u');   // 登入事件再來一次：資料和剛刪完一樣，只有流程層知道這次已經作廢
    await p.clock.advance(20000);
    await undone;
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[2], [2]]);
});

// ---- 請求一直不回應 ----
test('載入或存檔一直沒回應：30 秒後當作失敗再試，登出不會按了沒反應', async () => {
    const p = await page({ cloud: [rec(1)] });
    p.device.line.hang = true;
    p.add(2);
    await p.clock.advance(20000);
    p.add(3);
    const asked = [];
    p.confirm = (text) => { asked.push(text); return false; };
    p.logout();
    await p.clock.advance(70000);
    assert.equal(asked.length, 1);
    p.page.save(p.page.records.filter(({ id }) => id !== 2));   // 之後把 2 刪掉
    p.device.line.hang = false;
    await p.clock.advance(120000);
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[1, 3], [1, 3]]);

    const q = await page({ cloud: [rec(1)], login: false });
    q.device.line.hang = true;
    q.signIn('u');
    await q.clock.advance(31000);
    assert.equal(q.page.sync.state(), 'failed');
    q.device.line.hang = false;
    await q.clock.advance(61000);
    assert.deepEqual(q.ids(), [1]);
});

test('等太久放棄的那次上傳，之後網路通了也不能再寫：中間刪掉的紀錄不會跑回雲端', async () => {
    const p = await page({ cloud: [rec(1)] });
    p.device.line.hang = true;
    p.add(2);
    await p.clock.advance(31000);
    assert.match(p.page.status, /雲端同步失敗/);
    p.page.save(p.page.records.filter(({ id }) => id !== 2));
    p.device.line.hang = false;
    await p.clock.advance(60000);
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[1], [1]]);
});

test('已經送出的上傳很久才有回應：等到結果才存下一次，期間刪掉、改回去的都算數', async () => {
    const slow = {
        '寫進去了，回應 45 秒才到': (p) => { p.device.line.lateReply = 45000; return () => { p.device.line.lateReply = 0; }; },
        '送出後卡住 40 秒': (p) => { p.clock.setTimeout(() => { p.device.line.hang = true; }, 1500); return () => { p.device.line.hang = false; }; },
    };
    for (const [name, start] of Object.entries(slow)) {
        const p = await page({ cloud: [rec(1), rec(3)] });
        p.device.line.delay = () => 1000;
        const recover = start(p);
        p.page.save([...p.page.records.map((r) => (r.id === 1 ? { ...r, pulls: 99 } : r)), rec(2)]);
        await p.clock.advance(35000);
        p.page.remove(2);
        p.edit(1, { pulls: 10 });
        await p.clock.advance(5000);
        assert.doesNotMatch(p.page.status, /已同步/, name);
        recover();
        await p.clock.advance(200000);
        assert.deepEqual([p.ids(), cloudIds(p.world)], [[1, 3], [1, 3]], name);
        assert.equal(p.world.get('u').records.find(({ id }) => id === 1).pulls, 10, name);
        assert.match(p.page.status, /雲端已同步/, name);
    }
});

test('已經送出的上傳一直沒回應時按登出：等 15 秒就問要不要下載備份', async () => {
    const p = await page({ cloud: [rec(1)] });
    p.device.line.lateReply = 10000000;
    p.add(2);
    await p.clock.advance(1000);
    const asked = [];
    p.confirm = (text) => { asked.push(text); return true; };
    p.logout();
    await p.clock.advance(14000);
    assert.equal(asked.length, 0);
    await p.clock.advance(2000);
    assert.equal(asked.length, 1);
    assert.equal(p.log.downloads.length, 1);
    assert.equal(p.page.sync.state(), 'off');
});

test('套用雲端紀錄時程式出錯：留下訊息，資料不受影響', async () => {
    const p = await page({ cloud: [rec(1)], login: false });
    let thrown = false;
    p.context.__onRender = () => { if (!thrown) { thrown = true; throw new Error('畫面壞了'); } };
    p.signIn('u');
    await p.clock.advance(10000);
    assert.ok(p.log.warnings.some((text) => text.includes('畫面壞了')));
    assert.deepEqual([p.ids(), cloudIds(p.world)], [[1], [1]]);
});
