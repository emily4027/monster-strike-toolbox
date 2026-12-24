// 幾個頁面同時開著，只有其中一頁收到登出：還登入著的頁面照常用，每筆最後一次的修改都算數 (測試架見 cloud-page.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClock, createWorld, createDevice, openTab, record: rec } = require('./cloud-page.js');
const Shared = require('../../shared/shared.js');

const cloudOf = (world, uid) => (world.get(uid)?.records || []).map((r) => r.id + r.notes).sort();
const shown = (p) => Array.from(p.page.records, (r) => r.id + r.notes).sort();
const parkedOf = (device, uid) => device.raw.get('ms.gacha.parked.' + uid) ?? null;

function setup() {
    const clock = createClock(), world = createWorld(), device = createDevice(clock);
    const open = async (uid, ms = 1000) => { const p = openTab({ clock, world, device }); p.signIn(uid); await clock.advance(ms); return p; };
    const close = (p) => { p.page.sync.detach(); device.tabs.splice(device.tabs.indexOf(p), 1); };
    // 首頁或別的工具收到登出
    const otherPageSignedOut = () => Shared.clearSignedOutData(undefined, { localStorage: device.storageFor({}), sessionStorage: { length: 0 } });
    world.put('a', [rec(1)], 1);
    return { clock, world, device, open, close, otherPageSignedOut };
}

test('別的頁清掉後這一頁照常上傳、又改過：重開不會變回舊的', async () => {
    const { clock, world, device, open, close, otherPageSignedOut } = setup();
    let p = await open('a');
    p.edit(1, { notes: '舊' });
    await clock.advance(50);
    otherPageSignedOut();
    await clock.advance(5000);
    assert.deepEqual(cloudOf(world, 'a'), ['1舊']);
    assert.equal(parkedOf(device, 'a'), null, '上傳成功就不用再收著');
    p.edit(1, { notes: '新' });
    await clock.advance(5000);
    close(p);
    p = await open('a', 5000);
    assert.deepEqual([shown(p), cloudOf(world, 'a')], [['1新'], ['1新']]);
});

test('離線時別的頁清掉、又刪又加：重開後照最後的樣子，刪掉的不會跑回來', async () => {
    for (const reconnect of [true, false]) {
        const { clock, world, device, open, close, otherPageSignedOut } = setup();
        let p = await open('a');
        device.line.offline = true;
        p.add(2);
        p.edit(1, { notes: '舊' });
        await clock.advance(2000);
        otherPageSignedOut();
        await clock.advance(100);
        p.page.remove(2);
        p.add(3);
        p.edit(1, { notes: '新' });
        await clock.advance(2000);
        if (reconnect) { device.line.offline = false; p.fire('online'); await clock.advance(60000); }
        close(p);
        device.line.offline = false;
        p = await open('a', 5000);
        assert.deepEqual([shown(p), cloudOf(world, 'a'), parkedOf(device, 'a')], [['1新', '3'], ['1新', '3'], null]);
    }
});

test('都上傳好了才被別的頁清掉，之後離線記一筆就關掉：重開會補上', async () => {
    const { clock, world, device, open, close, otherPageSignedOut } = setup();
    let p = await open('a');
    otherPageSignedOut();
    device.line.offline = true;
    p.add(2);
    await clock.advance(2000);
    close(p);
    device.line.offline = false;
    p = await open('a', 5000);
    assert.deepEqual([shown(p), cloudOf(world, 'a')], [['1', '2'], ['1', '2']]);
});

test('同一頁登出後馬上又登入同一個帳號：還沒上傳的自動補回，刪掉的不會跑回來', async () => {
    const { clock, world, device, open } = setup();
    world.put('a', [rec(1), rec(2)], 1);
    const p = await open('a');
    p.add(3);
    p.page.remove(2);
    p.signIn(null);
    await clock.advance(20);
    assert.deepEqual(shown(p), []);
    p.signIn('a');
    await clock.advance(5000);
    assert.deepEqual([shown(p), cloudOf(world, 'a'), parkedOf(device, 'a')], [['1', '3'], ['1', '3'], null]);
});

test('送出後還沒收到回應就登出，期間刪掉的那筆：補存時不會跑回來', async () => {
    const { clock, world, device, open } = setup();
    const p = await open('a');
    device.line.lateReply = 5000;
    p.add(2);
    await clock.advance(3000);
    assert.deepEqual(cloudOf(world, 'a'), ['1', '2']);
    p.page.remove(2);
    p.signIn(null);
    device.line.lateReply = 0;
    p.signIn('a');
    await clock.advance(20000);
    assert.deepEqual([shown(p), cloudOf(world, 'a')], [['1'], ['1']]);
});

test('補存時同一筆雲端也改過：說明採用哪一版，並先下載雲端那版', async () => {
    const { clock, world, device, open, close, otherPageSignedOut } = setup();
    let p = await open('a');
    device.line.offline = true;
    p.edit(1, { notes: '這台' });
    await clock.advance(1000);
    close(p);
    otherPageSignedOut();
    device.line.offline = false;
    world.put('a', [rec(1, { notes: '別台' })], 2);
    p = await open('a', 5000);
    assert.deepEqual(cloudOf(world, 'a'), ['1這台']);
    assert.match(p.toast(), /已補上.*兩邊都改過，採用這台的版本/);
    assert.deepEqual(p.log.downloads.map(({ name, data }) => [name.startsWith('gacha_cloud_backup'), data[0].notes]), [[true, '別台']]);
});

test('兩頁都開著，只有一頁收到登出：另一頁繼續改，再登入後兩頁都是最後的樣子', async () => {
    const { clock, world, device, open } = setup();
    const p = await open('a'), q = await open('a');
    device.line.offline = true;
    p.edit(1, { notes: '舊' });
    await clock.advance(1000);
    p.signIn(null);
    await clock.advance(1000);
    q.edit(1, { notes: '新' });
    q.add(2);
    await clock.advance(1000);
    device.line.offline = false;
    p.signIn('a');
    await clock.advance(60000);
    q.show();
    await clock.advance(60000);
    assert.deepEqual([cloudOf(world, 'a'), shown(p), shown(q)], [['1新', '2'], ['1新', '2'], ['1新', '2']]);
});

test('睡著的分頁錯過了登出又登入：醒來不會用舊內容蓋掉後來改的', async () => {
    const { clock, world, device, open, close, otherPageSignedOut } = setup();
    const sleeping = await open('a');
    device.line.offline = true;
    sleeping.edit(1, { notes: '舊' });
    device.tabs.splice(device.tabs.indexOf(sleeping), 1);   // 睡著：收不到其他分頁的通知
    otherPageSignedOut();
    device.line.offline = false;
    sleeping.context.setTimeout = () => 0;
    const p = await open('a', 5000);
    p.edit(1, { notes: '新' });
    await clock.advance(5000);
    close(p);
    otherPageSignedOut();
    sleeping.show();
    await clock.advance(60000);
    assert.deepEqual(cloudOf(world, 'a'), ['1新']);
});

test('睡著時別頁換成別的帳號：醒來後修改仍屬於原帳號，不進別人的', async () => {
    const { clock, world, device, open, close, otherPageSignedOut } = setup();
    world.put('b', [rec(9)], 1);
    let p = await open('a');
    device.line.offline = true;
    p.add(2);
    otherPageSignedOut();
    device.line.offline = false;
    device.tabs.splice(device.tabs.indexOf(p), 1);
    const other = await open('b', 3000);
    p.signIn('b');
    await clock.advance(5000);
    other.add(10);
    await clock.advance(5000);
    assert.deepEqual(cloudOf(world, 'b'), ['10', '9']);
    close(other);
    p.signIn('a');
    await clock.advance(5000);
    assert.deepEqual([shown(p), cloudOf(world, 'a'), cloudOf(world, 'b')], [['1', '2'], ['1', '2'], ['10', '9']]);
});

test('空間滿、收不起來：先下載備份，不會默默不見', async () => {
    const { clock, device, open, otherPageSignedOut } = setup();
    const p = await open('a');
    device.line.offline = true;
    device.full = (key) => key.includes('parked');
    p.add(2);
    await clock.advance(1000);
    otherPageSignedOut();
    p.add(3);
    p.signIn(null);
    await clock.advance(1000);
    assert.deepEqual(p.log.downloads.map(({ data }) => data.map((r) => r.id)), [[1, 2, 3]]);
});

test('更新前就開著的舊版頁面留下的：雲端之後又更新過就不併入，改下載備份；沒更新過照常補存', async () => {
    for (const newer of [true, false]) {
        const { clock, world, device, open, close, otherPageSignedOut } = setup();
        let p = await open('a');
        device.line.offline = true;
        p.add(2);
        p.edit(1, { notes: '舊' });
        await clock.advance(100);
        device.raw.delete('ms.gacha.line');   // 舊版頁面不會寫編號
        close(p);
        otherPageSignedOut();
        if (newer) world.put('a', [rec(1, { notes: '新' })], 2, Date.now() + 1000);
        device.line.offline = false;
        p = await open('a', 5000);
        assert.deepEqual([cloudOf(world, 'a'), p.log.downloads.length, parkedOf(device, 'a')], [newer ? ['1新'] : ['1舊', '2'], newer ? 1 : 0, null]);
    }
});

test('兩頁都還登入著、別台又新增一筆：兩頁輪流改，別台新增的不會不見', async () => {
    const { clock, world, open, otherPageSignedOut } = setup();
    const p = await open('a'), q = await open('a');
    otherPageSignedOut();
    await clock.advance(100);
    world.put('a', [rec(1), rec(50)], 2);
    p.edit(1, { notes: '甲' });
    await clock.advance(5000);
    assert.deepEqual(cloudOf(world, 'a'), ['1甲', '50']);
    q.add(2);
    await clock.advance(300);
    p.edit(1, { notes: '甲二' });
    await clock.advance(10000);
    assert.deepEqual(cloudOf(world, 'a'), ['1甲二', '2', '50']);
});

test('分頁還留著前一個帳號的紀錄、這台電腦又有現在帳號剛記的：前一個帳號的不會跑進來', async () => {
    const { clock, world, device, open } = setup();
    world.put('b', [rec(9)], 1);
    const p = openTab({ clock, world, device });
    device.line.offline = true;
    p.signIn('a');
    await clock.advance(1000);
    p.add(2);   // 還沒讀到雲端就記的
    const late = openTab({ clock, world, device });   // 開頁時看到 a 的，還沒回報登入的是誰
    assert.deepEqual(late.ids(), [2]);
    p.signIn('b');
    await clock.advance(100);
    p.add(10);
    late.signIn('b');
    assert.equal(late.ids().includes(2), false);
    late.add(11);   // 還在載入就記
    await clock.advance(1000);
    device.line.offline = false;
    p.fire('online'); late.fire('online');
    await clock.advance(60000);
    assert.deepEqual(cloudOf(world, 'b'), ['10', '11', '9']);
    p.signIn('a');
    await clock.advance(10000);
    assert.deepEqual(cloudOf(world, 'a'), ['1', '2']);
});

// ---- 固定種子的隨機操作：幾個頁面、兩個帳號，隨機編輯、清理、登出登入、睡著、離線連線、重開 ----
function random(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 別台裝置只新增、修改自己加的那幾筆 (同一筆兩邊都改要看誰後補存，另外有測試)
async function randomRun(seed, steps, otherDevice = false) {
    const phone = random(seed + 1e6), phoneIds = { a: [], b: [] }, deleted = { a: new Set(), b: new Set() };
    const rnd = random(seed), pick = (list) => list[Math.floor(rnd() * list.length)];
    const clock = createClock(), world = createWorld();
    const device = createDevice(clock, { rnd, delay: () => 20 + Math.floor(rnd() * 400) });
    const expected = { a: new Map([[1, ''], [2, '']]), b: new Map([[11, ''], [12, '']]) };
    for (const uid of ['a', 'b']) world.put(uid, [...expected[uid].keys()].map((id) => rec(id)), 1);
    const pages = [];
    let nextId = 100, nextNote = 0;
    const open = (uid) => { const p = openTab({ clock, world, device }); p.confirm = (text) => !text.includes('另一個帳號'); p.signIn(uid); p.uid = uid; p.name = 'P' + nextId++; pages.push(p); return p; };
    const close = (p) => { p.page.sync.detach(); p.context.setTimeout = () => 0; if (device.tabs.includes(p)) device.tabs.splice(device.tabs.indexOf(p), 1); pages.splice(pages.indexOf(p), 1); };
    open('a');
    open('a');
    await clock.advance(2000);
    for (let step = 0; step < steps; step++) {
        if (otherDevice && phone() < 0.3) {
            const uid = phone() < 0.6 ? 'a' : 'b', { records, version } = world.get(uid), mine = phoneIds[uid];
            const id = mine.length && phone() < 0.4 ? mine[Math.floor(phone() * mine.length)] : 5000 + step, notes = 'm' + step;
            if (!mine.includes(id)) mine.push(id);
            world.put(uid, [...records.filter((r) => r.id !== id), rec(id, { notes })], version + 1, clock.now());
            expected[uid].set(id, notes);
        }
        const p = pick(pages);
        const awake = device.tabs.includes(p);
        const action = rnd();
        if (action < 0.45) {
            if (p.uid && awake) {
                const want = expected[p.uid], shownIds = p.ids().filter((id) => want.has(id) && !phoneIds[p.uid].includes(id));
                const kind = rnd();
                if (kind < 0.4 || !shownIds.length) { const id = nextId++; p.add(id); want.set(id, ''); }
                else if (kind < 0.7) { const id = pick(shownIds), notes = 'n' + ++nextNote; p.edit(id, { notes }); want.set(id, notes); }
                // 睡醒還沒更新、看到的是舊內容就刪：照「一邊刪除、一邊修改就保留修改」的既有規則，不在這裡比
                else if (shownIds.some((id) => p.page.records.find((r) => r.id === id).notes === want.get(id))) {
                    const id = pick(shownIds.filter((n) => p.page.records.find((r) => r.id === n).notes === want.get(n)));
                    p.page.remove(id); want.delete(id); deleted[p.uid].add(id);
                }
            }
        } else if (action < 0.55) { Shared.clearSignedOutData(undefined, { localStorage: device.storageFor({}), sessionStorage: { length: 0 } }); }
        else if (action < 0.63) { p.uid = null; p.signIn(null); }
        else if (action < 0.73) { p.uid = pick(['a', 'a', 'b']); p.signIn(p.uid); }
        else if (action < 0.79) { device.line.offline = !device.line.offline; if (!device.line.offline) pages.forEach((q) => q.fire('online')); }
        else if (action < 0.86) { if (awake && pages.length > 1) { device.tabs.splice(device.tabs.indexOf(p), 1); } else if (!awake) { device.tabs.push(p); p.show(); } }
        else if (action < 0.93) { close(p); if (!pages.length || rnd() < 0.7) open(pick(['a', 'a', 'b', null])); }
        else if (pages.length < 4) open(pick(['a', 'b']));
        await clock.advance(pick([60, 60, 200, 1500, 6000]));
    }
    device.line.offline = false;
    while (pages.length) close(pages[0]);
    await clock.advance(1000);
    for (const uid of ['a', 'b', 'a']) {
        const p = open(uid);
        await clock.advance(8000);
        assert.deepEqual(shown(p), cloudOf(world, uid), `種子 ${seed}：畫面和雲端一樣`);
        close(p);
    }
    // 不見、變回舊的、跑到別人那裡、重複都不行；刪掉的又出現另外算 (兩邊都離線或還沒看到對方的修改時，寧可多留)
    let revived = 0;
    for (const uid of ['a', 'b']) {
        const kept = world.get(uid).records.map(({ id, notes }) => ({ id, text: notes })).filter(({ id }) => expected[uid].has(id) || !deleted[uid].has(id));
        revived += world.get(uid).records.map(({ id, notes }) => ({ id, text: notes })).length - kept.length;
        assert.deepEqual(kept.map(({ id, text }) => id + text).sort(), [...expected[uid]].map(([id, text]) => id + text).sort(), `種子 ${seed}：${uid} 每筆都是最後的樣子`);
        assert.equal(parkedOf(device, uid), null);
    }
    return revived;
}

test('多頁隨機操作：每筆最後一次的編輯或刪除都算數，不重複、不跑到別人的帳號', async () => {
    let revived = 0;
    for (let seed = 1; seed <= 300; seed++) {
        const count = await randomRun(seed, 30, seed % 2 === 0);
        if (seed % 2) assert.equal(count, 0, `種子 ${seed}：刪掉的又出現`);
        revived += count;
    }
    assert.ok(revived <= 2, `刪掉的又出現 ${revived} 筆`);
});
