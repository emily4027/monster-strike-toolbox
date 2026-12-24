// 雲端存檔走共用流程 (shared/sync-doc.js)：在 Node 裡跑整份 script.js，用假時鐘、假雲端
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./cloud-page.js');
const slot = require('../owned-slot.js');

const v1 = (extra) => ({ characters: ['起始'], fruitAssignments: {}, fruitObtained: {}, storageCharacters: [], storageAssignments: {}, bankAssignments: [], recordName: '', version: 1, lastUpdated: new Date(1000), ...extra });
const list = (...ids) => ({ slots: ids.map((id) => ({ id, name: id })), version: 1, lastUpdated: new Date(1000) });
const chars = (world, uid, id = 'default') => world.get(P.slotPath(uid, id))?.characters;
const add = (tab, name) => tab.page.edit((state) => state.characters.push(name));

async function setup({ uid = 'u', docs = {}, options, ...tabOptions } = {}) {
    const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock, options);
    for (const user of ['u', 'v']) {
        world.set(P.listPath(user), list('default', 'b'));
        world.set(P.slotPath(user, 'default'), v1({ characters: [user + '一'], recordName: 'default' }));
        world.set(P.slotPath(user, 'b'), v1({ characters: [user + '二'], recordName: 'b' }));
    }
    for (const [ref, doc] of Object.entries(docs)) world.set(ref, doc);
    const open = (extra) => P.openTab({ clock, world, device, ...tabOptions, ...extra });
    const tab = open();
    await clock.advance(100);
    tab.signIn(uid);
    await clock.advance(10000);
    return { clock, world, device, tab, open };
}
const noBugs = (tab) => assert.deepEqual(tab.log.errors.filter((e) => /TypeError|ReferenceError|RangeError/.test(e)), []);
// 帶共用持有清單的存檔 (2.0 格式)
function ownedDocs() {
    let data = P.O.addAccount({ accounts: [], units: {} }, { id: 'a_1', name: '主帳', now: 1 });
    data = P.O.addUnit(data, 'a_1', { id: 'u_1', name: '甲', cid: null, now: 1 });
    return {
        [P.O.cloudPath('test', 'u', 'accounts').join('/')]: { version: 1, accounts: data.accounts },
        [P.O.cloudPath('test', 'u', 'a_1').join('/')]: { version: 1, units: data.units.a_1 },
        [P.listPath('u')]: list('default'),
        [P.slotPath('u', 'default')]: { ...slot.empty('a_1'), units: ['u_1'], fruitCategories: { 同族: ['同族加擊', '同族加擊速'] }, bankAssignments: Array(7).fill(''), recordName: 'default', version: 1, lastUpdated: new Date(1000) },
    };
}
const tagsOf = (world) => world.get(P.O.cloudPath('test', 'u', 'a_1').join('/')).units[0].tags;

test('修改後 1 秒存上雲端，草稿清掉；存的過程中又改也會存', async () => {
    const { clock, world, tab } = await setup();
    assert.equal(tab.page.sync.state(), 'ready');
    add(tab, '甲');
    assert.equal(tab.page.drafts('u').length, 1, '先留草稿');
    await clock.advance(1050);
    add(tab, '乙');
    await clock.advance(5000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲', '乙']);
    assert.equal(tab.page.drafts('u').length, 0);
    assert.match(tab.status(), /已同步雲端/);
    noBugs(tab);
});

test('斷線時改的：不必操作，連上後自動補傳；連續失敗也會一直試', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.offline = true;
    add(tab, '甲');
    await clock.advance(100000);
    assert.match(tab.status(), /修改已保留在這台裝置/);
    assert.equal(tab.page.drafts('u').length, 1);
    device.line.offline = false;   // 沒有 online 事件
    await clock.advance(61000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲']);
    assert.equal(tab.page.unsaved, false);
    device.line.offline = true;
    add(tab, '乙');
    await clock.advance(100000);
    device.line.offline = false;
    tab.fire('online');
    await clock.advance(2000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲', '乙'], '網路恢復就馬上試');
    assert.equal(tab.log.alerts.length, 0);
});

test('存檔的回應遺失：重試時認得是自己寫的，不算衝突', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.loseReply = 1;
    add(tab, '甲');
    await clock.advance(2000);
    device.line.loseReply = 0;
    add(tab, '乙');
    await clock.advance(10000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲', '乙']);
    assert.deepEqual([tab.log.alerts, tab.log.downloads], [[], []]);
});

test('存檔途中換帳號：不寫到新帳號、舊結果不採用，草稿留給原帳號；登回來自動補存', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.delay = () => 3000;
    add(tab, '甲');
    await clock.advance(2000);   // 正在讀雲端版本，還沒寫
    assert.equal(tab.page.sync.saving(), true);
    tab.signIn('v');
    await clock.advance(30000);
    assert.deepEqual([chars(world, 'u'), chars(world, 'v')], [['u一'], ['v一']]);
    assert.deepEqual([...tab.page.state.characters], ['v一']);
    assert.equal(tab.page.drafts('u').length, 1);
    add(tab, '丙');
    await clock.advance(10000);
    assert.deepEqual(chars(world, 'v'), ['v一', '丙']);
    tab.signIn('u');
    await clock.advance(60000);
    assert.deepEqual([chars(world, 'u'), chars(world, 'v')], [['u一', '甲'], ['v一', '丙']]);
    assert.equal(tab.page.drafts('u').length, 0);
    noBugs(tab);
});

test('存檔途中切換存檔：先等存好才換；換過去後只動新的存檔', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.delay = () => 2000;
    add(tab, '甲');
    await clock.advance(1500);
    const switched = tab.page.changeSlot('b');
    await clock.advance(30000);
    assert.equal(await switched, true);
    assert.deepEqual([chars(world, 'u'), [...tab.page.state.characters]], [['u一', '甲'], ['u二']]);
    add(tab, '乙');
    await clock.advance(10000);
    assert.deepEqual([chars(world, 'u'), chars(world, 'u', 'b')], [['u一', '甲'], ['u二', '乙']]);
    assert.equal(tab.page.drafts('u').length, 0);
});

test('存檔一直沒結果時放棄並切換：晚到的寫入、結果都不影響新的存檔', async () => {
    for (const sent of [false, true]) {
        const { clock, world, device, tab } = await setup();
        tab.choice = (text, title) => (title === '修改尚未儲存' ? 'discard' : null);
        add(tab, '甲');
        if (sent) device.line.lateReply = 40000; else device.line.hang = true;
        const switched = tab.page.changeSlot('b');
        await clock.advance(16000);
        assert.equal(tab.page.slot, 'b');
        assert.match(tab.log.downloads.at(-1).name, /未上傳備份/);
        device.line.lateReply = 0;
        device.line.hang = false;
        await clock.advance(60000);
        assert.equal(await switched, true);
        assert.deepEqual([...tab.page.state.characters], ['u二']);
        assert.deepEqual(chars(world, 'u'), sent ? ['u一', '甲'] : ['u一'], '還沒送出的，放棄後不能再寫');
        add(tab, '乙');
        await clock.advance(5000);
        assert.deepEqual(chars(world, 'u', 'b'), ['u二', '乙']);
        noBugs(tab);
    }
});

test('別台改過同一個存檔：不覆蓋，下載這台的備份並載入最新；別的存檔不受影響', async () => {
    const { clock, world, tab } = await setup();
    world.set(P.slotPath('u', 'default'), v1({ characters: ['別台'], recordName: 'default', version: 2, lastUpdated: new Date(2000) }));
    add(tab, '甲');
    await clock.advance(5000);
    assert.deepEqual([chars(world, 'u'), [...tab.page.state.characters]], [['別台'], ['別台']]);
    assert.match(tab.log.downloads[0].name, /衝突備份/);
    assert.deepEqual([...tab.log.downloads[0].data.characters], ['u一', '甲']);
    assert.match(tab.log.alerts[0], /已被其他裝置更新/);
    add(tab, '乙');
    await clock.advance(5000);
    assert.deepEqual(chars(world, 'u'), ['別台', '乙']);
    assert.deepEqual(chars(world, 'u', 'b'), ['u二']);
});

test('開頁讀不到雲端：不能改、不拿本機頂替，自動重試後恢復，之後的修改存得上去', async () => {
    const { clock, world, device, tab } = await setup({ uid: null });
    device.line.offline = true;
    tab.signIn('u');
    await clock.advance(2000);
    assert.equal(tab.page.failed.kind, 'login');
    assert.match(tab.page.notice, /暫時讀不到/);
    const before = tab.log.renders;
    add(tab, '不該存');
    await clock.advance(200000);
    assert.equal(tab.log.renders, before + 1, '背景重試不重畫');
    assert.match(tab.page.notice, /暫時讀不到/);
    device.line.offline = false;
    await clock.advance(61000);
    assert.equal(tab.page.failed, null);
    assert.deepEqual([...tab.page.state.characters], ['u一']);
    assert.ok(tab.page.roster, '持有清單也讀到了');
    add(tab, '甲');
    await clock.advance(5000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲']);
    assert.ok(!world.log.some(({ doc }) => doc?.characters?.includes('不該存')));
});

test('切換存檔時讀不到：自動重試只重讀那個存檔；按「重試」馬上讀；也能直接切回別的存檔', async () => {
    const { clock, device, tab } = await setup();
    tab.page.changeSlot('b');
    device.line.offline = true;
    await clock.advance(1000);
    assert.deepEqual([tab.page.failed.kind, tab.page.failed.empty, tab.page.slot], ['slot', true, 'b']);
    device.line.offline = false;
    tab.log.reads.length = 0;
    const retry = tab.page.retryCloudRead();
    assert.match(tab.page.notice, /正在重新讀取/);
    await clock.advance(150);
    await retry;
    assert.equal(tab.log.reads[0], P.slotPath('u', 'b'));
    assert.deepEqual([tab.page.failed, [...tab.page.state.characters]], [null, ['u二']]);
    await clock.advance(5000);
    device.line.offline = true;
    tab.page.changeSlot('default');
    await clock.advance(1000);
    device.line.offline = false;
    tab.page.changeSlot('b');
    await clock.advance(70000);
    assert.deepEqual([tab.page.slot, tab.page.failed, [...tab.page.state.characters]], ['b', null, ['u二']]);
});

test('存檔內容看不懂：不自動一直重讀，其他存檔照常能用', async () => {
    const { clock, world, tab } = await setup();
    world.set(P.slotPath('u', 'b'), { schema: 2, units: 'x', version: 3 });
    tab.page.changeSlot('b');
    await clock.advance(2000);
    assert.equal(tab.page.failed.broken, true);
    tab.log.reads.length = 0;
    await clock.advance(200000);
    assert.deepEqual(tab.log.reads, []);
    tab.page.changeSlot('default');
    await clock.advance(2000);
    assert.deepEqual([tab.page.failed, [...tab.page.state.characters]], [null, ['u一']]);
});

test('等待登入詢問時登出：收掉詢問，什麼都不上傳；換帳號也不會把答案用到新帳號', async () => {
    for (const next of [null, 'v']) {
        const { clock, world, device, tab } = await setup({ uid: null, ask: () => new Promise(() => {}) });
        add(tab, '登入前');
        assert.ok(device.raw.get('ms.fruit.characters').includes('登入前'));
        const before = world.log.length;
        tab.signIn('u');
        await clock.advance(5000);
        assert.equal(tab.log.asks, 1);
        assert.equal(tab.page.sync.state(), 'loading');
        tab.signIn(next);
        await clock.advance(20000);
        assert.equal(world.log.length, before);
        assert.equal(tab.page.sync.state(), next ? 'loading' : 'off');   // 新帳號也會問自己的
        if (!next) assert.deepEqual([...tab.page.state.characters], ['登入前']);
        assert.ok(device.raw.get('ms.fruit.characters').includes('登入前'));
        noBugs(tab);
    }
});

test('登入時選「補進雲端」：這台的預設存檔另存一份，雲端原本的不動', async () => {
    const { clock, world, tab } = await setup({ uid: null });
    add(tab, '登入前');
    tab.signIn('u');
    await clock.advance(20000);
    const slots = world.get(P.listPath('u')).slots;
    assert.equal(slots.length, 3);
    assert.deepEqual([chars(world, 'u'), chars(world, 'u', slots[2].id)], [['u一'], ['登入前']]);
    assert.match(tab.log.downloads[0].name, /登入前備份/);
});

test('讀取一直沒回應：30 秒後當作失敗再試；通了以後放棄的那次也不能再寫', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.hang = true;
    add(tab, '甲');
    await clock.advance(25000);
    assert.match(tab.status(), /儲存中/);
    await clock.advance(10000);
    assert.match(tab.status(), /修改已保留在這台裝置/);
    add(tab, '乙');
    device.line.hang = false;
    await clock.advance(20000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲', '乙']);
    assert.equal(world.log.filter(({ ref }) => ref === P.slotPath('u', 'default')).length, 1);
    assert.equal(tab.log.alerts.length, 0, '不會誤判成衝突');

    const opening = await setup({ uid: null });
    opening.device.line.hang = true;
    opening.tab.signIn('u');
    await opening.clock.advance(31000);
    assert.equal(opening.tab.page.failed.kind, 'login');
    opening.device.line.hang = false;
    await opening.clock.advance(20000);
    assert.equal(opening.tab.page.failed, null);
});

test('已經送出的寫入：回應再慢也等到結果，不重複送、不誤判衝突', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.lateReply = 100000;
    add(tab, '甲');
    await clock.advance(5000);
    add(tab, '乙');
    await clock.advance(80000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲']);
    device.line.lateReply = 0;
    await clock.advance(60000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲', '乙']);
    assert.equal(world.get(P.slotPath('u', 'default')).version, 3);
    assert.deepEqual([tab.log.alerts, tab.log.downloads], [[], []]);
});

test('切回分頁：60 秒內不重讀；過了才讀一次，連續切回不重複讀', async () => {
    const { clock, world, tab } = await setup();
    tab.log.reads.length = 0;
    tab.focus();
    await clock.advance(30000);
    tab.focus();
    await clock.advance(1000);
    assert.deepEqual(tab.log.reads, []);
    world.set(P.slotPath('u', 'default'), v1({ characters: ['別台'], recordName: 'default', version: 2, lastUpdated: new Date(2000) }));
    await clock.advance(30000);
    tab.focus(); tab.focus(); tab.focus();
    await clock.advance(5000);
    assert.equal(tab.log.reads.filter((ref) => ref === P.slotPath('u', 'default')).length, 1);
    assert.deepEqual([...tab.page.state.characters], ['別台'], '別台改過就換成最新');
    tab.log.reads.length = 0;
    tab.focus();
    await clock.advance(1000);
    assert.deepEqual(tab.log.reads, []);
});

test('切回分頁：上次沒讀成、或有較新的內容還不能換，60 秒內切回還是會再讀', async () => {
    const { clock, world, device, tab } = await setup();
    await clock.advance(60000);
    device.line.offline = true;
    tab.focus();
    await clock.advance(1000);
    device.line.offline = false;
    world.set(P.slotPath('u', 'default'), v1({ characters: ['別台'], recordName: 'default', version: 2, lastUpdated: new Date(2000) }));
    tab.modal = true;
    tab.focus();
    await clock.advance(3000);
    assert.deepEqual([...tab.page.state.characters], ['u一'], '視窗開著先不換');
    tab.modal = false;
    tab.focus();
    await clock.advance(3000);
    assert.deepEqual([...tab.page.state.characters], ['別台']);
});

test('註記沒寫成：60 秒內切回也會補寫；別的存檔的留著，不因此一直重讀', async () => {
    const { clock, world, device, tab } = await setup({ docs: ownedDocs() });
    assert.equal(tab.page.canEdit, true, tab.page.notice);
    tab.page.edit((state) => { state.fruitAssignments = { ...state.fruitAssignments, u_1: ['同族加擊', '同族加擊速'] }; });
    await clock.advance(3000);
    device.line.offline = true;
    tab.page.editOwnedTags([{ name: 'u_1', tag: '同族' }]);
    await clock.advance(5000);
    assert.equal(tab.page.tagFailed.size, 1);
    device.line.offline = false;
    tab.focus();
    await clock.advance(5000);
    assert.equal(tab.page.tagFailed.size, 0);
    assert.deepEqual(tagsOf(world), ['同族']);
    tab.log.reads.length = 0;
    tab.focus();
    await clock.advance(1000);
    assert.deepEqual(tab.log.reads, []);
});

test('斷線時改存檔名稱：清單也會自動補傳，和別台新增的存檔合併', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.offline = true;
    tab.page.rename('新名字');
    await clock.advance(30000);
    assert.equal(tab.page.listDirty, true);
    world.set(P.listPath('u'), { ...list('default', 'b', 'c'), version: 2, lastUpdated: new Date(3000) });
    device.line.offline = false;
    await clock.advance(61000);
    assert.deepEqual(world.get(P.listPath('u')).slots, [{ id: 'default', name: '新名字' }, { id: 'b', name: 'b' }, { id: 'c', name: 'c' }]);
    assert.equal(world.get(P.slotPath('u', 'default')).recordName, '新名字');
    assert.equal(tab.page.listDirty, false);
    assert.match(tab.status(), /已同步雲端/);
});

test('寫清單途中換帳號：甲的清單不會套到乙', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.lateReply = 5000;
    tab.page.rename('甲的名字');
    await clock.advance(1000);
    device.line.lateReply = 0;
    tab.signIn('v');
    await clock.advance(20000);
    tab.page.rename('乙的名字');
    await clock.advance(5000);
    assert.deepEqual(world.get(P.listPath('v')).slots, [{ id: 'default', name: '乙的名字' }, { id: 'b', name: 'b' }]);
    assert.deepEqual(world.get(P.listPath('u')).slots[1], { id: 'b', name: 'b' });
});

test('刪除存檔：等進行中的存檔做完，刪掉後不會又被寫回來', async () => {
    const { clock, world, device, tab } = await setup();
    tab.page.changeSlot('b');
    await clock.advance(5000);
    device.line.lateReply = 3000;
    add(tab, '甲');
    await clock.advance(1500);
    tab.page.deleteSlot();
    await clock.advance(1500);
    add(tab, '刪除途中');
    device.line.lateReply = 0;
    await clock.advance(120000);
    assert.equal(world.get(P.slotPath('u', 'b')), null);
    assert.deepEqual(world.get(P.listPath('u')).slots.map(({ id }) => id), ['default']);
    assert.equal(tab.page.slot, 'default');
    assert.match(tab.log.downloads[0].name, /刪除前備份/);
    assert.equal(tab.page.drafts('u').length, 0);
});

test('重新整理後：沒上傳的草稿補存；別台改過就改成下載備份', async () => {
    for (const changed of [false, true]) {
        const { clock, world, device, tab, open } = await setup();
        device.line.offline = true;
        add(tab, '甲');
        await clock.advance(3000);
        tab.close();
        device.line.offline = false;
        if (changed) world.set(P.slotPath('u', 'default'), v1({ characters: ['別台'], version: 2, lastUpdated: new Date(2000) }));
        const next = open({ session: tab.session });
        await clock.advance(500);
        assert.deepEqual([...next.page.state.characters], ['u一', '甲'], '登入確認前先顯示草稿');
        next.signIn('u');
        await clock.advance(20000);
        assert.deepEqual(chars(world, 'u'), changed ? ['別台'] : ['u一', '甲']);
        assert.equal(next.log.downloads.length, changed ? 1 : 0, next.log.alerts.join());
        assert.deepEqual(next.page.drafts('u').map((d) => [d.key, d.slot, d.rev]), []);
        noBugs(next);
    }
});

test('兩個分頁開同一個存檔：後存的不蓋掉先存的', async () => {
    const { clock, world, tab, open } = await setup();
    const other = open();
    await clock.advance(100);
    other.signIn('u');
    await clock.advance(5000);
    add(tab, '甲');
    await clock.advance(200);
    add(other, '乙');
    await clock.advance(5000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲']);
    assert.deepEqual([...other.log.downloads[0].data.characters], ['u一', '乙']);
});

test('登出：沒存到的先問；選取消就不登出', async () => {
    const { clock, world, device, tab } = await setup();
    add(tab, '甲');
    tab.logout();
    await clock.advance(5000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲']);
    assert.equal(tab.auth.currentUser, null);
    assert.equal(tab.page.sync.state(), 'off');
    tab.signIn('u');
    await clock.advance(5000);
    device.line.offline = true;
    add(tab, '乙');
    tab.logout();
    await clock.advance(60000);
    assert.equal(tab.auth.currentUser.uid, 'u');
    assert.equal(tab.page.drafts('u').length, 1);
});

test('刪除存檔或等待切換的途中換帳號：後面的步驟不能做在新帳號上', async () => {
    for (const action of ['delete', 'switch']) {
        const { clock, world, device, tab } = await setup();
        tab.page.changeSlot('b');
        await clock.advance(5000);
        const listU = JSON.stringify(world.get(P.listPath('u')));
        if (action === 'delete') { tab.page.deleteSlot(); await clock.advance(250); device.line.delay = () => 3000; }
        else { device.line.delay = () => 3000; add(tab, '甲'); tab.page.changeSlot('default'); }
        await clock.advance(1000);
        tab.signIn('v');
        await clock.advance(60000);
        assert.deepEqual([tab.page.sync.state(), tab.page.source, Array.from(tab.page.slots)], ['ready', 'cloud', ['default', 'b']], action);
        assert.deepEqual([chars(world, 'v'), chars(world, 'v', 'b')], [['v一'], ['v二']]);
        assert.equal(world.get(P.listPath('v')).version, 1);
        if (action === 'switch') assert.equal(JSON.stringify(world.get(P.listPath('u'))), listU);
        noBugs(tab);
    }
});

test('登入時沒補存成的草稿：切回那個存檔會先接回來，再改也不會蓋掉；別台改過就下載備份', async () => {
    for (const changed of [false, true]) {
        const { clock, world, device, tab, open } = await setup();
        device.line.offline = true;
        add(tab, '甲');
        await clock.advance(3000);
        device.raw.set('ms.fruit.lastSelectedSlot', 'b');   // 別的分頁停在 b
        tab.close();
        device.line.offline = false;
        const next = open();
        await clock.advance(100);
        next.signIn('u');
        for (let i = 0; i < 100 && next.page.sync.state() !== 'ready'; i++) await clock.advance(20);
        device.line.offline = true;   // 目前存檔讀到了，另一個存檔的草稿沒補存成
        await clock.advance(1000);
        assert.deepEqual([next.page.slot, next.page.drafts('u').length], ['b', 1]);
        device.line.offline = false;
        await clock.advance(1000);
        if (changed) world.set(P.slotPath('u', 'default'), v1({ characters: ['別台'], version: 2, lastUpdated: new Date(2000) }));
        next.page.changeSlot('default');
        await clock.advance(500);
        add(next, '乙');
        await clock.advance(10000);
        assert.deepEqual(chars(world, 'u'), changed ? ['別台', '乙'] : ['u一', '甲', '乙']);
        assert.deepEqual(next.log.downloads.map(({ data }) => Array.from(data.characters)), changed ? [['u一', '甲']] : []);
        assert.equal(next.page.drafts('u').length, 0);
        noBugs(next);
    }
});

test('登入後還在背景補存別的存檔時就切過去改：不會多出一份假的衝突備份', async () => {
    const { clock, world, device, tab, open } = await setup();
    device.line.offline = true;
    add(tab, '甲');
    await clock.advance(3000);
    device.raw.set('ms.fruit.lastSelectedSlot', 'b');
    tab.close();
    device.line.offline = false;
    const next = open();
    await clock.advance(100);
    next.signIn('u');
    for (let i = 0; i < 100 && next.page.sync.state() !== 'ready'; i++) {
        device.line.delay = () => (next.page.sync.state() === 'ready' ? 20000 : 100);   // 背景那次讀取要 20 秒
        await clock.advance(20);
    }
    device.line.delay = () => 100;
    next.page.changeSlot('default');
    await clock.advance(3000);
    add(next, '乙');
    await clock.advance(60000);
    assert.deepEqual(chars(world, 'u'), ['u一', '甲', '乙']);
    assert.deepEqual([next.log.downloads.length, next.page.drafts('u').length], [0, 0]);
    noBugs(next);
});

test('全部初始化：回應慢、前面還有存檔在送、馬上切換存檔，雲端都會清乾淨', async () => {
    for (const [delay, wait] of [[100, 0], [100, 1050], [5000, 1500], [12000, 0], [800, 'switch']]) {
        const { clock, world, device, tab } = await setup();
        add(tab, '甲');
        device.line.delay = () => delay;
        if (typeof wait === 'number') await clock.advance(wait);
        else await clock.advance(10000);
        tab.page.reset();
        await clock.advance(300);
        if (wait === 'switch') {
            assert.equal(await tab.page.changeSlot('b'), false);   // 做完前先擋下
            assert.equal(tab.page.slot, 'default');
        }
        await clock.advance(120000);
        const label = `${delay} ${wait}`;
        assert.deepEqual(chars(world, 'u'), [], label);
        assert.deepEqual(tab.log.alerts, ['已重置【default】。'], label);
        assert.equal(tab.page.busy, false);
        add(tab, '乙');   // 清空後接著改也存得上去
        await clock.advance(120000);
        assert.deepEqual(chars(world, 'u'), ['乙'], label);
        noBugs(tab);
    }
});

test('全部初始化時斷線：說明雲端沒清掉，之後可以切換存檔、可以再做一次', async () => {
    const { clock, world, device, tab } = await setup();
    device.line.offline = true;
    tab.page.reset();
    await clock.advance(5000);
    assert.match(tab.log.alerts[0], /雲端資料清空失敗/);
    assert.equal(tab.page.busy, false);
    device.line.offline = false;
    tab.page.reset();
    await clock.advance(5000);
    assert.deepEqual(chars(world, 'u'), []);
});

test('離線新增的存檔正在背景補存，切到別的存檔也會補完，不會冒出假的合併提示', async () => {
    const { clock, world, device, tab } = await setup();
    tab.close();
    const { version, lastUpdated, ...data } = v1({ characters: ['丙'], recordName: '新的' });
    device.raw.set('ms.fruit.cloud_draft_p1_u_slot_new', JSON.stringify({ v: 1, uid: 'u', slot: 'slot_new', pageId: 'p1', rev: 1, base: { exists: false }, attempts: [], savedAt: 1, data }));
    const next = P.openTab({ clock, world, device });
    await clock.advance(100);
    next.signIn('u');
    for (let i = 0; i < 100 && !next.page.canEdit; i++) await clock.advance(20);
    device.line.delay = () => 3000;
    await clock.advance(200);
    next.page.changeSlot('b');
    await clock.advance(120000);
    assert.deepEqual(chars(world, 'u', 'slot_new'), ['丙']);
    assert.ok(world.get(P.listPath('u')).slots.some((s) => s.id === 'slot_new'));
    assert.equal(next.log.alerts.some((text) => /合併/.test(text)), false);
    assert.equal(next.page.slot, 'b');
});

test('全部初始化送出後一直沒回應、或前一次儲存卡住時換帳號：新帳號可以切換存檔，也看不到上一個帳號的失敗訊息', async () => {
    for (const stuckBefore of [false, true]) {
        const { clock, world, device, tab } = await setup();
        device.line.lateReply = 1e9;
        if (stuckBefore) { add(tab, '甲'); await clock.advance(2000); }
        tab.page.reset();
        await clock.advance(3000);
        assert.equal(tab.page.busy, true);
        device.line.lateReply = 0;
        tab.signIn('v');
        await clock.advance(5000);
        const alerts = tab.log.alerts.length;
        tab.page.changeSlot('b');
        await clock.advance(120000);
        assert.deepEqual([tab.page.slot, tab.page.busy, [...tab.page.state.characters]], ['b', false, ['v二']]);
        assert.deepEqual(tab.log.alerts.slice(alerts), []);
        assert.deepEqual([chars(world, 'v'), chars(world, 'v', 'b')], [['v一'], ['v二']]);
    }
});

test('工作列的目前帳號：切換、改名、新增、刪除後跟著變；沒取名時用綁定帳號名稱', async () => {
    const { clock, tab } = await setup();
    const name = () => tab.byId('wbAccountName').textContent;
    const bar = tab.byId('wbSlotSelect');
    const same = () => assert.deepEqual(bar.options.map((o) => [o.value, o.text]), tab.byId('saveSlotSelect').options.map((o) => [o.value, o.text]));
    assert.equal(name(), 'default');

    tab.page.renderSlotOptions();
    bar.onchange({ target: { value: 'b' } });
    for (let i = 0; i < 50 && tab.page.slot !== 'b'; i++) await clock.advance(1);
    assert.equal(name(), 'b', '載入完成前就顯示新的存檔');
    await clock.advance(5000);
    assert.deepEqual([tab.page.slot, name(), bar.value], ['b', 'b', 'b']);

    tab.page.rename('<b>小號</b>');
    assert.equal(name(), '<b>小號</b>', '原樣當文字顯示');
    same();

    const binding = tab.byId('slotBinding');
    binding.dataset.state = 'bound';
    tab.byId('slotBindingName').textContent = '主帳';
    tab.page.rename('');
    assert.equal(name(), '主帳');
    binding.dataset.state = 'none';
    tab.page.renderSlotOptions();
    assert.equal(name(), '存檔 2');

    const created = tab.page.createLegacy('c');
    await clock.advance(5000);
    assert.equal(await created, 'ok');
    assert.deepEqual([name(), bar.value], ['存檔 3', 'c']);
    same();

    tab.page.deleteSlot();
    await clock.advance(10000);
    assert.deepEqual([tab.page.slot, name(), bar.value], ['default', 'default', 'default']);
    same();
    noBugs(tab);
});

test('工作列切換存檔被擋下：選單回到目前的存檔', async () => {
    const { clock, device, tab } = await setup();
    const bar = tab.byId('wbSlotSelect');
    device.line.offline = true;
    add(tab, '甲');
    tab.page.changeSlot('b');   // 正在切換 (等存檔)，這時再切會被擋下
    bar.value = 'b';
    bar.onchange({ target: { value: 'b' } });
    assert.equal(bar.value, 'default', '等待期間也不能先變');
    await clock.advance(1);
    assert.deepEqual([tab.page.slot, bar.value, tab.byId('wbAccountName').textContent], ['default', 'default', 'default']);
    noBugs(tab);
});
