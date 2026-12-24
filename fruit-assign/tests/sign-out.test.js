// 登出、換帳號：前一個人的內容不留在畫面、視窗裡，也不會變成下一個人的 (測試架見 cloud-page.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./cloud-page.js');

const v1 = (extra) => ({ characters: ['甲的角色'], fruitAssignments: {}, fruitObtained: {}, storageCharacters: [], storageAssignments: {}, bankAssignments: [], recordName: '', version: 1, lastUpdated: new Date(1000), ...extra });

test('開頁還原上次畫面到一半出錯：那份內容不留下，接著登入的人拿不到', async () => {
    const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock);
    world.set(P.slotPath('a', 'default'), v1());
    const session = new Map([['fruit_user_cache_v1', '{"uid":"a"}'], ['fruit_data_cache_a_default', JSON.stringify({ ...v1(), lastUpdated: 1000 })]]);
    let broken = true;
    const tab = P.openTab({ clock, world, device, session, onRender() { if (broken) { broken = false; throw new Error('畫不出來'); } } });
    await clock.advance(100);
    assert.equal(broken, false, '有走到還原那一步');
    assert.deepEqual([...tab.page.state.characters], []);
    assert.equal(session.has('fruit_data_cache_a_default'), false);
    device.line.offline = true;
    tab.signIn('b');
    await clock.advance(5000);
    assert.doesNotMatch(JSON.stringify(tab.page.state), /甲的角色/);
});

test('登出或換帳號：匯入、轉移、搬入、加入、升級視窗的內容一起清掉', async () => {
    const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock);
    const tab = P.openTab({ clock, world, device });
    await clock.advance(100);
    for (const next of [null, 'b']) {
        tab.signIn('a');
        await clock.advance(5000);
        Object.assign(tab.page.gachaImport, { records: [{ id: 1, notes: '亞森' }], account: '甲的帳號', pending: [{}], otherAccounts: new Map([['x', ['y']]]) });
        const cleared = new Set();
        for (const id of ['gachaImportList', 'gachaAccountSelect', 'ownedJoinList', 'ownedUpgradePreview', 'pullSourceSelect', 'transferTargetSelect']) {
            tab.byId(id).replaceChildren = (...items) => { if (!items.length) cleared.add(id); };
        }
        tab.byId('ownedJoinAccount').textContent = '帳號「甲」的角色';
        tab.signIn(next);
        const { records, account, pending, otherAccounts } = tab.page.gachaImport;
        assert.deepEqual([records.length, account, pending.length, otherAccounts.size, cleared.size, tab.byId('ownedJoinAccount').textContent], [0, '', 0, 0, 6, '']);
        await clock.advance(5000);
    }
});

test('送出登出後一直沒有回應：說明還沒登出，沒上傳的修改不動', async () => {
    const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock);
    const tab = P.openTab({ clock, world, device });
    await clock.advance(100);
    tab.signIn('a');
    await clock.advance(5000);
    tab.stuckSignOut = true;
    tab.logout();
    await clock.advance(20000);
    assert.match(tab.log.alerts.at(-1), /還沒登出/);
    assert.equal(tab.auth.currentUser.uid, 'a');
    assert.equal(tab.page.canEdit, true);
});

// 果實沒上傳的修改本來就綁帳號、每個分頁各存一份：別的頁收到登出時不會動到，也不會留下舊的一份
test('別的頁收到登出、這一頁還登入著：照常上傳，重開後是最後的樣子；離線改的也補得回來', async () => {
    const Shared = require('../../shared/shared.js');
    for (const offline of [false, true]) {
        const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock);
        world.set(P.slotPath('a', 'default'), v1());
        const open = async () => { const t = P.openTab({ clock, world, device }); await clock.advance(100); t.signIn('a'); await clock.advance(5000); return t; };
        const add = (t, name) => { t.byId('newCharacter').value = name; t.byId('addCharacter').onclick(); };
        const { raw } = device;
        const shared = { getItem: (k) => raw.get(k) ?? null, setItem: (k, v) => raw.set(k, v), removeItem: (k) => raw.delete(k), get length() { return raw.size; }, key: (i) => [...raw.keys()][i] };
        let tab = await open();
        device.line.offline = offline;
        add(tab, '舊的');
        await clock.advance(50);
        Shared.clearSignedOutData(undefined, { localStorage: shared, sessionStorage: { length: 0 } });
        await clock.advance(3000);
        tab.page.state.characters = tab.page.state.characters.filter((name) => name !== '舊的');
        add(tab, '新的');
        await clock.advance(offline ? 3000 : 8000);
        tab.close();
        device.line.offline = false;
        tab = await open();
        await clock.advance(10000);
        assert.deepEqual([...tab.page.state.characters], ['甲的角色', '新的']);
        assert.deepEqual([...world.get(P.slotPath('a', 'default')).characters], ['甲的角色', '新的']);
    }
});

test('同一頁登出後馬上又登入同一個帳號：還沒上傳的自動補回', async () => {
    const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock);
    world.set(P.slotPath('a', 'default'), v1());
    const tab = P.openTab({ clock, world, device });
    await clock.advance(100);
    tab.signIn('a');
    await clock.advance(5000);
    tab.byId('newCharacter').value = '新的';
    tab.byId('addCharacter').onclick();
    tab.signIn(null);
    await clock.advance(20);
    assert.deepEqual([...tab.page.state.characters], []);
    tab.signIn('a');
    await clock.advance(15000);
    assert.deepEqual([...world.get(P.slotPath('a', 'default')).characters], ['甲的角色', '新的']);
});

test('按登出後的詢問還開著，別的分頁已換成另一個人登入：不登出那個人', async () => {
    const clock = P.createClock(), world = P.createWorld(), device = P.createDevice(clock);
    world.set(P.slotPath('a', 'default'), v1());
    const tab = P.openTab({ clock, world, device });
    await clock.advance(100);
    tab.signIn('a');
    await clock.advance(5000);
    device.line.offline = true;
    tab.byId('newCharacter').value = '新的';
    tab.byId('addCharacter').onclick();
    let answer;
    tab.choice = (text, title, choices) => new Promise((resolve) => { answer = () => resolve(choices.at(-1).value === 'cancel' ? choices[0].value : choices.at(-1).value); });
    tab.logout();
    await clock.advance(60000);
    assert.ok(answer, '有詢問');
    tab.signIn('b');
    await clock.advance(1000);
    answer();
    await clock.advance(20000);
    assert.equal(tab.auth.currentUser.uid, 'b');
});
