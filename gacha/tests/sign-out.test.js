// 登出、換帳號後：帳號的紀錄不留在這台電腦、不跑到下一個帳號；還沒上傳的不會不見；未登入時自己記的不會被刪 (測試架見 cloud-page.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { createClock, createWorld, createDevice, openTab, record: rec } = require('./cloud-page.js');

const cloudIds = (world, uid) => (world.get(uid)?.records || []).map((r) => r.id).sort((a, b) => a - b);
const stored = (device) => JSON.parse(device.raw.get('gachaRecords') || '[]').map((r) => r.id);
const keysOf = (device, uid) => [...device.raw.keys()].filter((key) => key.endsWith(uid));

function setup() {
    const clock = createClock(), world = createWorld(), device = createDevice(clock);
    const open = async (uid, ms = 1000) => { const p = openTab({ clock, world, device }); p.signIn(uid); await clock.advance(ms); return p; };
    const close = (p) => { p.page.sync.detach(); device.tabs.splice(device.tabs.indexOf(p), 1); };
    return { clock, world, device, open, close };
}

test('讀不到雲端時記的紀錄：登出會清掉，下一個帳號拿不到；登入前就在這台的還在', async () => {
    for (const before of [[], [rec(7)]]) {
        const { clock, world, device, open } = setup();
        const guest = await open(null);
        if (before.length) guest.page.save(before);
        world.put('b', [], 1);
        device.line.offline = true;
        guest.signIn('a');
        await clock.advance(1000);
        guest.add(1);
        assert.deepEqual(guest.ids(), [1, ...before.map((r) => r.id)]);
        await guest.logout();
        await clock.advance(20000);
        assert.equal(guest.log.downloads.length, 1, '清掉前先下載備份');
        assert.deepEqual([guest.ids(), stored(device)], [before.map((r) => r.id), before.map((r) => r.id)]);
        device.line.offline = false;
        guest.signIn('b');
        await clock.advance(5000);
        assert.deepEqual(cloudIds(world, 'b'), before.map((r) => r.id));
    }
});

test('在別的頁登出時還有修改沒上傳：打開後看不到，換別人登入也拿不到，原帳號登入自動補存', async () => {
    const { clock, world, device, open, close } = setup();
    world.put('a', [rec(1), rec(2)], 1);
    world.put('b', [rec(9)], 1);
    const p = await open('a');
    device.line.offline = true;
    p.add(3);
    p.page.remove(2);
    await clock.advance(2000);
    close(p);
    device.line.offline = false;

    const later = await open(null);
    assert.deepEqual([later.ids(), stored(device)], [[], []]);
    assert.match(later.toast(), /先收起來/);
    later.signIn('b');
    await clock.advance(5000);
    assert.deepEqual([later.ids(), cloudIds(world, 'b')], [[9], [9]]);
    later.signIn('a');
    await clock.advance(5000);
    assert.deepEqual([later.ids(), cloudIds(world, 'a')], [[1, 3], [1, 3]]);
    assert.deepEqual(keysOf(device, '.a').filter((key) => key.includes('parked')), []);
});

test('還沒補存前又記了一筆、又在別的頁登出：兩次的都補得回來，雲端別人改的也留著', async () => {
    const { clock, world, device, open, close } = setup();
    world.put('a', [rec(1)], 1);
    let p = await open('a');
    device.line.offline = true;
    p.add(2);
    await clock.advance(1000);
    close(p);
    close(await open(null));
    p = await open('a', 2000);   // 還是連不上
    p.add(3);
    await clock.advance(1000);
    close(p);
    close(await open(null));
    device.line.offline = false;
    world.put('a', [rec(1), rec(5)], 2);
    p = await open('a', 5000);
    assert.deepEqual([p.ids(), cloudIds(world, 'a')], [[1, 2, 3, 5], [1, 2, 3, 5]]);
});

test('收起來的地方滿了：先下載備份再清掉，不會默默不見', async () => {
    const { clock, world, device, open, close } = setup();
    world.put('a', [rec(1)], 1);
    const p = await open('a');
    device.line.offline = true;
    p.add(2);
    await clock.advance(1000);
    close(p);
    device.full = (key) => key.includes('parked');
    const later = await open(null);
    assert.deepEqual(later.ids(), []);
    assert.deepEqual(later.log.downloads.map(({ data }) => data.map((r) => r.id)), [[1, 2]]);
});

test('直接換帳號：前一個帳號留在這台電腦的比對資料一起清掉，沒上傳的有備份', async () => {
    const { clock, world, device, open, close } = setup();
    world.put('a', [rec(1)], 1);
    world.put('b', [rec(9)], 1);
    const p = await open('a');
    device.line.offline = true;
    p.add(2);
    await clock.advance(2000);
    close(p);
    device.line.offline = false;
    const other = await open('b');
    assert.deepEqual([other.ids(), keysOf(device, '.a')], [[9], ['ms.gacha.parked.a']]);
    assert.deepEqual(other.log.downloads.map(({ data }) => data.map((r) => r.id)), [[1, 2]]);
    other.signIn('a');
    await clock.advance(5000);
    assert.deepEqual([cloudIds(world, 'a'), cloudIds(world, 'b')], [[1, 2], [9]], '留給原帳號下次登入');
});

test('換帳號時，加入持有清單的三個視窗關掉並清空', () => {
    const fs = require('node:fs');
    const vm = require('node:vm');
    const nodes = new Map();
    const node = (id) => {
        if (!nodes.has(id)) nodes.set(id, { items: ['主帳'], textContent: '主帳', open: id.endsWith('-dialog'), close() { this.open = false; }, addEventListener() {}, replaceChildren(...items) { this.items = items; } });
        return nodes.get(id);
    };
    const context = vm.createContext({ document: { getElementById: node }, addEventListener() {}, navigator: {}, localStorage: {}, console,
        MSOwned: { createLocalStore: () => ({ read: async () => ({ accounts: [], units: {} }) }) }, GachaOwnedSync: { createOwnedSync: () => ({}) } });
    vm.runInContext(fs.readFileSync(require.resolve('../owned-page.js'), 'utf8'), context);
    context.GachaOwnedPage.createOwnedPage({ getRecords: () => [], canUse: () => true, render() {} }).open(null);
    assert.deepEqual([...nodes.values()].filter((n) => n.open), []);
    assert.deepEqual(['owned-account-select', 'owned-batch-accounts'].map((id) => node(id).items), [[], []]);
    assert.deepEqual(['owned-account-message', 'owned-rename-message', 'owned-rename-apply', 'owned-batch-scope', 'owned-batch-total'].map((id) => node(id).textContent), ['', '', '', '', '']);
});

test('換人時「放棄輸入」的詢問還開著：關掉，不接著做前一個人的動作', () => {
    const fs = require('node:fs'), vm = require('node:vm');
    const code = fs.readFileSync(require.resolve('../script.js'), 'utf8').match(/    function resetFormState\(\) \{[\s\S]*?\n    \}/)[0];
    const calls = [];
    const any = () => ({ style: {}, reset() {} });
    const context = vm.createContext({ discardDialog: { open: true, close: (value) => calls.push(value) }, form: any(), tagSelect: any(), dateInput: any(), submitBtnText: any(), cancelEditBtn: any(), eventSelect: any(), records: [],
        todayStamp() {}, togglePullFields() {}, showEventSelectUI() {}, updateEventFormSelect() {}, handleEventSelectChange() {}, resetAccountField() {}, renderCharPicker() {}, rememberForm() {} });
    vm.runInContext(code + '\nresetFormState();', context);
    assert.deepEqual(calls, ['']);
});
