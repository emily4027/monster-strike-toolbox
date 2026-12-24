// 內容壞掉或太大的存檔、存檔清單：載入時拒絕；已經存在的也不能讓整頁打不開 (測試架見 cloud-page.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./cloud-page.js');

const v1 = (characters, extra) => ({ characters, fruitAssignments: {}, fruitObtained: {}, storageCharacters: [], storageAssignments: {}, bankAssignments: [], recordName: '', version: 1, lastUpdated: new Date(1000), ...extra });
const huge = { fruitCategories: { 自訂: Array.from({ length: 10000 }, (_, i) => '果實' + i) } };
const many = Array.from({ length: 1000 }, (_, i) => '角色' + i);
const slots = (...list) => ({ slots: list, version: 1, lastUpdated: new Date(1000) });

async function open(prepare = () => {}) {
    const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock);
    world.set(P.listPath('a'), slots({ id: 'default', name: '' }));
    world.set(P.slotPath('a', 'default'), v1(['原本的角色']));
    prepare(world, device);
    const tab = P.openTab({ clock, world, device });
    await clock.advance(100);
    tab.signIn('a');
    await clock.advance(5000);
    return { clock, world, device, tab };
}

test('雲端存檔清單的名稱不是文字、編號和內建名稱相同：照樣打得開，之後清單也存得回去', async () => {
    const { clock, world, tab } = await open((w) => {
        w.set(P.listPath('a'), slots({ id: 'default', name: '' }, { id: 'slot_x', name: { toString: 0, valueOf: 0 } }, { id: 'constructor', name: '' }));
        w.set(P.slotPath('a', 'slot_x'), v1(['乙']));
    });
    assert.equal(tab.page.failed, null);
    assert.deepEqual([...tab.page.slots], ['default', 'slot_x', 'constructor']);
    assert.deepEqual({ ...tab.page.names }, {});
    tab.page.rename('新名稱');
    await clock.advance(5000);
    assert.deepEqual(world.get(P.listPath('a')).slots, [{ id: 'default', name: '新名稱' }, { id: 'slot_x', name: '' }, { id: 'constructor', name: '' }]);
});

test('角色或果實的名稱和內建名稱相同：照一般名稱計算', async () => {
    const { clock, world, tab } = await open((w) => w.set(P.slotPath('a', 'default'), v1(['constructor', 'toString'], { recordName: 5, storageCharacters: ['valueOf'],
        fruitAssignments: { toString: ['constructor', '同族加擊'] }, bankAssignments: ['constructor'] })));
    assert.equal(tab.page.failed, null);
    assert.equal(tab.page.state.recordName, '');
    assert.deepEqual(JSON.parse(JSON.stringify(tab.page.getFruitUsageData())), { constructor: { total: 1, obtained: 0 }, 同族加擊: { total: 1, obtained: 0 } });
    assert.equal(tab.page.getTotalStockCounts().constructor, 1);
    assert.equal(tab.page.isCharacterCompleted('constructor'), false);
    tab.page.edit((state) => { state.fruitObtained.toString = [true]; });
    await clock.advance(5000);
    assert.deepEqual(world.get(P.slotPath('a', 'default')).fruitObtained.toString, [true]);
    assert.equal({}[0], undefined);
});

test('雲端已有太大的存檔：說明無法顯示、不讓編輯，其他存檔照常使用', async () => {
    const { clock, tab } = await open((w, device) => {
        w.set(P.listPath('a'), slots({ id: 'default', name: '' }, { id: 'slot_x', name: '太大' }));
        w.set(P.slotPath('a', 'slot_x'), v1(many, huge));
        device.raw.set('ms.fruit.fruitLastSelectedSlot', 'slot_x');
        device.raw.set('fruitLastSelectedSlot', 'slot_x');
    });
    if (tab.page.slot !== 'slot_x') { tab.page.changeSlot('slot_x'); await clock.advance(5000); }
    assert.equal(tab.page.failed.broken, true);
    assert.equal(tab.page.canEdit, false);
    assert.match(tab.page.notice, /其他存檔不受影響/);
    tab.page.changeSlot('default');
    await clock.advance(5000);
    assert.deepEqual([...tab.page.state.characters], ['原本的角色']);
    assert.equal(tab.page.canEdit, true);
});

test('這台電腦留著太大的草稿：不顯示它，但仍可切換到其他存檔', async () => {
    const first = await open((w) => { w.set(P.listPath('a'), slots({ id: 'default', name: '' }, { id: 'slot_x', name: '乙' })); w.set(P.slotPath('a', 'slot_x'), v1(['乙'])); });
    first.device.line.offline = true;
    first.tab.page.edit((state) => { state.characters.push('草稿'); });
    await first.clock.advance(5000);
    first.tab.close();
    const key = [...first.device.raw.keys()].find((name) => name.includes('cloud_draft_'));
    const draft = JSON.parse(first.device.raw.get(key));
    Object.assign(draft.data, { characters: many }, huge);
    first.device.raw.set(key, JSON.stringify(draft));
    first.device.line.offline = false;
    const tab = P.openTab({ clock: first.clock, world: first.world, device: first.device });
    await first.clock.advance(100);
    tab.signIn('a');
    await first.clock.advance(5000);
    assert.equal(tab.page.failed.broken, true);
    tab.page.changeSlot('slot_x');
    await first.clock.advance(5000);
    assert.deepEqual([...tab.page.state.characters], ['乙']);
});

test('本機已有太大的存檔：暫停編輯，不會停住', async () => {
    const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock);
    device.raw.set('ms.fruit.fruitCharacters', '[]');
    const probe = P.openTab({ clock, world, device });
    await clock.advance(100);
    probe.signIn(null);
    await clock.advance(1000);
    probe.page.edit((state) => { state.characters.push('甲'); });
    await clock.advance(5000);
    probe.close();
    for (const [key, value] of device.raw) {
        if (value === '["甲"]') device.raw.set(key, JSON.stringify(many));
        if (value.includes('同族加擊')) device.raw.set(key, JSON.stringify(huge.fruitCategories));
    }
    const tab = P.openTab({ clock, world, device });
    await clock.advance(100);
    tab.signIn(null);
    await clock.advance(1000);
    assert.equal(tab.page.state.characters.length, 0);
    assert.equal(tab.page.canEdit, false);
});

test('載入備份：太大、名稱不是文字的整份拒絕，說明原因，不新增存檔也不改資料；正常的照常載入', async () => {
    const { clock, world, tab } = await open();
    const before = world.log.length;
    tab.choice = (text, title, choices) => choices.at(-1).value;
    const type = 'fruit_assign_all_slots';
    for (const [data, text] of [
        [{ ...v1(many), ...huge }, /果實種類太多/],
        [{ type, slots: [{ name: 12345, data: v1(['甲']) }] }, /名稱格式不正確/],
        [{ type, slots: Array.from({ length: 201 }, () => ({ name: '甲', data: v1(['甲']) })) }, /存檔太多/],
        [{ schema: 2, ownedAccountId: 'a_1', units: [], storageUnits: [], unitFruits: {}, unitObtained: {}, storageUnitFruits: {},
            ownedSnapshot: { account: { id: 'a_1' + 'x'.repeat(1500), name: '甲', state: 'owned', updatedAt: 1, gachaNames: [], order: 0 }, units: [] } }, /編號不正常/],
        [{ ...v1(many), fruitCategories: { 自訂: Array(20000).fill('火') } }, /果實種類太多/],
    ]) {
        tab.page.importBackup(data, 'x.json');
        await clock.advance(5000);
        assert.match(tab.log.alerts.at(-1), text);
    }
    assert.equal(world.log.length, before);
    assert.deepEqual([...tab.page.slots], ['default']);
    tab.page.importBackup({ type, slots: [{ name: '舊備份', data: { characters: ['乙'] } }] }, 'x.json');
    await clock.advance(5000);
    assert.deepEqual([...tab.page.state.characters], ['乙']);
});

test('備份裡的帳號順序、角色序號超出範圍：改成可用的值照常載入，不整份拒絕', async () => {
    const { clock, tab } = await open();
    tab.choice = (text, title, choices) => choices.find(({ value }) => value === 'new').value;
    const unit = { id: 'u_1', name: '甲', cid: null, tags: [], from: { rid: '1', name: '甲', k: 2 ** 60 }, state: 'owned', createdAt: 1, updatedAt: 1 };
    tab.page.importBackup({ schema: 2, ownedAccountId: 'a_1', units: ['u_1'], storageUnits: [], unitFruits: {}, unitObtained: {}, storageUnitFruits: {}, bankAssignments: [], fruitCategories: {},
        ownedSnapshot: { account: { id: 'a_1', name: '甲的帳號', state: 'owned', updatedAt: 1, gachaNames: [], order: 2 ** 60 }, units: [unit] } }, 'x.json');
    await clock.advance(8000);
    assert.match(tab.log.alerts.at(-1), /已另存成新存檔/);
    assert.deepEqual([...tab.page.state.units], ['u_1']);
});
