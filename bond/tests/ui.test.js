const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const L = require('../bond.js');
const screen = require('./play-dom');
const { seed } = require('../../docs/help-shots/seed.mjs');
const members = JSON.parse(seed.bond_play_members_v1);
const fixture = () => JSON.parse(seed.bond_tracker_data_v1);
const third = () => {
    const data = fixture();
    data.accounts.push({ ...L.makeAccount({ name: '帳號C', level: 1500 }), id: 'c' });
    return data;
};
const byClass = (ui, name) => ui.find((e) => e.className === name).label;
const pressed = (ui, id) => ui.get(id)['aria-pressed'] === 'true';

test('單一主區域與說明入口，截圖目標保留直接子層', () => {
    const html = readFileSync(require.resolve('../index.html'), 'utf8');
    assert.equal(html.match(/<main /g).length, 1);
    assert.match(html, /id="howto-toggle".*aria-controls="howto"/);
    assert.match(html, /class="toolbox-main-btn"[^]*class="toolbox-items-list"[^]*id="howto-toggle"/);
    assert.match(html, /id="playSection"[^]*id="accountTabs"[^]*<section id="accountPanel"[^]*id="rosterSection"/);
    const ui = screen(fixture(), members);
    const children = ui.get('playSection').children;
    assert.ok(children.find((e) => e.className === 'play-plan').children.some((e) => e.className === 'roster-head'));
    assert.ok(children.some((e) => e.className === 'play-record'));
    assert.equal(ui.find((e) => e.className === 'bond-grid').children[0].tag, 'article');
});

test('首次登入回呼延遲仍只記手選的 A，切換使用者才重設出場', async () => {
    const ui = screen(fixture(), members);
    const auth = await ui.startAuth();
    const beforeB = structuredClone(ui.context.data.accounts[1]);
    ui.click('actualPickerToggle', 'actual-acc_b');
    await auth({ uid: 'first' });
    assert.equal(ui.run('playNext.join()'), 'acc_a');
    assert.match(ui.get('playPreview').label, /預計 2 段/);
    ui.click('recordPlayBtn');
    assert.match(ui.get('playResult').label, /已記錄 2 段/);
    assert.deepEqual(ui.context.data.accounts[1], beforeB);
    ui.click('actualPickerToggle', 'actual-acc_b');
    assert.equal(ui.run('playNext.join()'), 'acc_a');
    await auth({ uid: 'second' });
    assert.equal(ui.run('playNext'), null);
});

test('缺少的 ID 回傳 null，收合的面板不能點擊，預告保留朗讀節點', () => {
    const ui = screen(fixture(), members);
    assert.equal(ui.run('document.getElementById("missing")'), null);
    assert.throws(() => ui.click('actual-acc_b'), /無法點擊/);
    ui.get('accountsSection').hidden = true;
    assert.throws(() => ui.click('tab-acc_b'), /無法點擊/);
    const live = ui.get('playAnnouncement');
    assert.match(live.textContent, /預計 4 段/);
    ui.click('actualPickerToggle', 'actual-acc_b');
    assert.equal(ui.get('playAnnouncement'), live);
    assert.match(live.textContent, /預計 2 段/);
});

test('滿隊和今天已完成同時出現時，預告與正式結果各自交代全部略過原因', () => {
    const ui = screen(fixture(), members);
    ui.click('recordPlayBtn');
    ui.context.commit(() => {
        const data = ui.context.data;
        for (const id of ['x', 'y']) {
            data.roster[0].members.push({ id, name: id, level: 800 });
            data.accounts[0] = L.selectPartner(data.accounts[0], { type: 'player', id }, '2026-11-08').account;
        }
    });
    const reasons = /2 段.*略過 2 段：1 段今天已羈完、1 段隊伍已滿/;
    assert.match(ui.get('playPreview').label, reasons);
    assert.match(ui.get('playAnnouncement').textContent, reasons);
    ui.click('recordPlayBtn');
    assert.match(ui.get('playResult').label, reasons);
});

test('三帳號排程 A+B 兩場再 C 一場，換 C 並切換明細不改建議和參與記憶', () => {
    const data = third();
    const before = structuredClone(data);
    const ui = screen(data, members);
    const { click, get, run, context } = ui;
    assert.equal(run('playAccounts'), null);
    assert.match(byClass(ui, 'actual-summary'), /帳號A帳號B/);
    assert.equal(byClass(ui, 'play-steps'), '第 1～2 場帳號A+帳號B共 2 場下一場第 3 場帳號C');
    click('actualPickerToggle');
    click('actual-acc_a', 'actual-acc_b', 'actual-c', 'actualPickerToggle', 'tab-acc_b');
    assert.equal(run('currentAccountId'), 'acc_b');
    assert.equal(byClass(ui, 'actual-summary'), '帳號C');
    assert.match(byClass(ui, 'play-next-pills'), /帳號A.*帳號B/);
    assert.match(get('playPreview').label, /2 段/);
    assert.deepEqual(context.data, before);
    assert.ok(!ui.writes.includes('bond_play_accounts_v1'));
    click('recordPlayBtn');
    assert.equal(run('playNext'), null);
    assert.deepEqual(context.data.accounts.slice(0, 2), before.accounts.slice(0, 2));
    assert.deepEqual(context.data.accounts[2].history.map((e) => e.partnerPlayerId).sort(), members);
    assert.match(byClass(ui, 'actual-summary'), /帳號A帳號B/);
    const reload = screen(context.data, members, ui.saved);
    for (const id of ['acc_a', 'acc_b', 'c']) assert.ok(pressed(reload, 'plan-' + id));
});

test('出場選滿後再點別的帳號直接換下最早選的，提示和朗讀都說出會換下誰', () => {
    const ui = screen(third(), members);
    const { click, get, run } = ui;
    click('actualPickerToggle');
    assert.ok(!get('actual-c').disabled);
    assert.match(get('actualPicker').label, /最多帶 2 個自己的帳號。已選滿，再點別的帳號會換下 帳號A。/);
    assert.match(get('actual-c')['aria-label'], /選了會換下帳號A/);
    click('actual-c');
    assert.equal(run('playNext.join()'), 'acc_b,c');
    assert.match(get('actualPicker').label, /會換下 帳號B。/);
    click('actual-acc_a');
    assert.equal(run('playNext.join()'), 'c,acc_a');
    assert.match(get('playSection').label, /本場已調整/);
    // 點已選的只是取消，不換人；沒滿時直接加入
    click('actual-c');
    assert.equal(run('playNext.join()'), 'acc_a');
    assert.doesNotMatch(get('actualPicker').label, /換下/);
    click('actual-acc_b');
    assert.equal(run('playNext.join()'), 'acc_a,acc_b');
    assert.doesNotMatch(get('playSection').label, /本場已調整/);
});

test('完整排程列出第幾場帶誰，表格有還要上場和未加入隊伍的說明', () => {
    const ui = screen(third(), members);
    const panel = ui.get('schedulePanel').label;
    assert.match(panel, /一場 4 人，同行隊友 2 位，所以每場最多帶 2 個自己的帳號。接下來照這個順序帶，預計再 3 場打完（隊友羈完離開後，空出的位子會多帶自己的帳號；每記錄一場重算）。/);
    assert.match(panel, /自己的帳號甲的大號乙的小號還要上場帳號A還差 2 場約 1 場未加入隊伍2 場帳號B還差 1 場還差 2 場2 場帳號C約 1 場未加入隊伍約 1 場未加入隊伍1 場/);
    assert.match(panel, /帳號C還要上場 1 場甲的大號約 1 場未加入隊伍/);
    assert.match(panel, /未加入隊伍：/);
    ui.click('recordPlayBtn');
    assert.match(ui.get('schedulePanel').label, /第 1 場帳號A\+帳號B下一場第 2 場帳號C/);
    assert.match(ui.get('schedulePanel').label, /✓ 今天已羈完/);
    ui.click('recordPlayBtn');
    assert.match(ui.get('schedulePanel').label, /預計再 1 場打完（隊友羈完離開後，空出的位子會多帶自己的帳號；每記錄一場重算）。第 1 場帳號C下一場/);
    assert.match(ui.get('schedulePanel').label, /帳號A不用上場甲的大號✓ 今天已羈完/);
});

test('清空、收合、恢復與改組，空陣列不等於預設值', () => {
    const { click, get, run, saved } = screen(fixture(), members);
    click('actualPickerToggle', 'actual-acc_a', 'actual-acc_b', 'actualPickerToggle', 'scheduleToggle', 'playSetupToggle');
    assert.equal(run('playNext.length'), 0);
    assert.match(get('playPreview').label, /0 段.*請選擇/);
    assert.ok(get('recordPlayBtn').disabled);
    click('actualPickerToggle', 'resetActual');
    assert.equal(run('playNext'), null);
    assert.match(get('playPreview').label, /4 段/);
    click('actual-acc_a', 'actual-acc_a');
    assert.doesNotMatch(get('playSection').label, /本場已調整/);
    click('actual-acc_a', 'member-p_b');
    assert.equal(run('playNext'), null);
    click('actual-acc_a', 'plan-acc_b');
    assert.equal(run('playNext'), null);
    assert.equal(run('document.activeElement.id'), 'plan-acc_b');
    click('plan-acc_a');
    assert.equal(saved.bond_play_accounts_v1, '[]');
    assert.equal(run('playAccounts.length'), 0);
    assert.ok(get('recordPlayBtn').disabled);
    click('plan-acc_a', 'plan-acc_b');
    assert.equal(run('playAccounts'), null);
});

test('匿名範例連打兩場，正確加入、略過、完成並從完成清單撤銷', () => {
    const ui = screen(fixture(), members);
    const { click, get, context } = ui;
    assert.match(byClass(ui, 'today-overview'), /4 段還沒羈完0 段已羈完/, '要一起打、還沒加入的 1 段也算，記錄後總數不變');
    assert.match(get('joinList').label, /帳號A × 乙的小號/);
    assert.match(get('scheduleToggle').label, /預計 2 場/);
    assert.match(get('playPreview').label, /4 段/);
    click('recordPlayBtn');
    assert.equal(ui.run('document.activeElement.id'), 'recordPlayBtn');
    assert.match(get('playResult').label, /已記錄 4 段.*2 段羈完/);
    assert.deepEqual(context.data.accounts.map((a) => a.history[0].partnerPlayerId), ['p_b', 'p_a']);
    assert.match(byClass(ui, 'today-overview'), /2 段還沒羈完2 段已羈完/);
    assert.match(get('scheduleToggle').label, /預計 1 場/);
    assert.match(get('playPreview').label, /預計 2 段.*略過 2 段：2 段今天已羈完/);
    click('recordPlayBtn');
    assert.match(get('playResult').label, /已記錄 2 段.*略過 2 段：2 段今天已羈完/);
    assert.match(get('playResult').label, /帳號A × 甲的大號、帳號B × 乙的小號/);
    assert.match(byClass(ui, 'today-overview'), /今天已羈完 4 段/);
    assert.equal(ui.saved.bond_play_members_v1, '[]');
    assert.ok(get('recordPlayBtn').disabled);
    assert.equal(ui.run('document.activeElement.id'), 'playFinished');
    ui.find((e) => e.label === '查看今天已羈完').click();
    assert.ok(get('doneToday').open);
    ui.find((e) => e.tag === 'button' && e.label === '還沒羈完？放回隊伍').click();
    assert.equal(context.data.accounts[0].bonds.length, 1);
});

test('登入後讀不到雲端：說資料還在並給重試，不顯示新手引導；登出後恢復新手引導', () => {
    const data = fixture();
    data.accounts = [];
    const ui = screen(data, []);
    ui.run('currentUser = { uid: "u" }; syncState = "failed"; renderPlay()');
    assert.match(ui.get('playSection').label, /暫時讀不到雲端資料.*沒有不見/);
    assert.equal(ui.get('firstAccount'), undefined);
    ui.context.retryCloudLoad = () => { ui.context.retried = true; };
    ui.click('retryCloud');
    assert.ok(ui.context.retried);
    ui.run('currentUser = null; renderPlay()');
    assert.ok(ui.get('firstAccount'));
});

test('一個同行可選三帳號，同名與同一玩家多帳號按 ID 選，第四個停用', () => {
    const data = third();
    data.roster[0].members.push({ id: 'x', name: '乙的小號', level: 620 }, { id: 'y', name: '另一個', level: 800 });
    const ui = screen(data, ['p_a']);
    ui.click('actualPickerToggle');
    assert.match(ui.get('playSection').label, /最多帶 3 個/);
    ui.click('playSetupToggle', 'member-x', 'member-p_b');
    assert.match(byClass(ui, 'play-plan'), /乙的小號（隊友甲）.*乙的小號（隊友乙）/);
    assert.ok(ui.get('member-y').disabled);
    assert.equal(ui.run('playMembers.join()'), 'p_a,x,p_b');
});

test('隊伍不足不當成完成，警告可切至對應帳號，失效 ID 不再記錄', () => {
    const data = third();
    for (const id of ['x', 'y', 'z']) data.roster[0].members.push({ id, name: id, level: 800 });
    for (const id of ['x', 'y']) data.accounts[2] = L.selectPartner(data.accounts[2], { type: 'player', id }, '2026-11-08').account;
    const ui = screen(L.normalizeData(data, '2026-11-08').data, members);
    assert.doesNotMatch(byClass(ui, 'play-next-pills'), /帳號C/);
    assert.ok(ui.get('actual-c').disabled);
    assert.match(ui.get('schedulePanel').label, /帳號C隊伍位子不足未排入甲的大號/);
    ui.find((e) => e.label === '查看帳號C').click();
    assert.equal(ui.run('currentAccountId'), 'c');
    ui.click('playSetupToggle', 'plan-acc_a', 'plan-acc_b');
    assert.match(byClass(ui, 'play-next'), /沒有可排程/);
    assert.ok(ui.get('recordPlayBtn').disabled);
    ui.run('playAccounts = null; playNext = ["acc_a"]; data.accounts.shift(); data.roster.pop(); render()');
    assert.equal(ui.run('playNext.length'), 0);
    assert.equal(ui.run('playMembers.join()'), 'p_a');
    assert.ok(ui.get('recordPlayBtn').disabled);
});

test('自己帳號互羈只計一次、占位且不跟著加場，單筆完成可從提示撤銷', () => {
    const data = fixture();
    data.accounts[0] = L.selectPartner(data.accounts[0], { type: 'account', id: 'acc_b' }, '2026-11-08').account;
    const ui = screen(L.normalizeData(data, '2026-11-08').data, ['p_a']);
    assert.match(byClass(ui, 'today-overview'), /4 段還沒羈完/);
    assert.equal(ui.context.data.accounts[1].bonds.length, 3);
    ui.click('recordPlayBtn');
    for (const a of ui.context.data.accounts) assert.equal(a.bonds.find((b) => b.partnerAccountId).gamesPlayed, 0);
    assert.equal(ui.context.toast.label, '還沒羈完');
    ui.context.toast.run();
    assert.equal(ui.context.data.accounts[1].history.length, 0);
});

test('載入中不顯示首次使用，無帳號仍保留名單，沒有其他玩家時可新增', () => {
    const data = fixture();
    data.accounts = [];
    const ui = screen(data, []);
    assert.ok(ui.get('accountsSection').hidden);
    assert.match(ui.get('rosterSection').label, /隊友甲/);
    assert.ok(ui.get('firstAccount'));
    assert.equal(ui.get('recordPlayBtn'), undefined);
    ui.run('syncState = "loading"; renderPlay()');
    assert.equal(ui.get('playSection').label, '正在載入羈絆資料');
    ui.run('syncState = "ready"; data.accounts.push(L.makeAccount({ name: "新帳號", level: 100 })); data.roster = []; fixCurrentAccount(); render()');
    assert.equal(ui.get('accountsSection').hidden, false);
    assert.ok(ui.get('firstPlayer'));
    assert.match(ui.get('accountPanel').label, /目前沒有羈絆隊友/);
});

test('尚未組隊時自動展開，收合將焦點還給開關，各面板狀態同步', () => {
    const ui = screen(fixture(), []);
    const { get, click, run } = ui;
    assert.equal(get('playSetupToggle')['aria-expanded'], 'true');
    assert.equal(get('scheduleToggle'), undefined);
    ui.find((e) => e.tag === 'button' && e.label === '完成調整').click();
    assert.ok(get('playSetup').hidden);
    assert.equal(run('document.activeElement.id'), 'playSetupToggle');
    click('playSetupToggle', 'member-p_a', 'member-p_b');
    assert.equal(run('document.activeElement.id'), 'member-p_b');
    assert.ok(!get('playSetup').hidden);
    click('playSetupToggle');
    for (const id of ['playSetupToggle', 'scheduleToggle', 'actualPickerToggle', 'joinToggle']) {
        const panel = get(id)['aria-controls'];
        assert.ok(get(panel).hidden);
        click(id);
        assert.equal(get(id)['aria-expanded'], 'true');
        assert.ok(!get(panel).hidden);
        click(id);
        assert.equal(get(id)['aria-expanded'], 'false');
        assert.equal(run('document.activeElement.id'), id);
    }
});

test('本機選擇會去重並排除不存在的 ID，自己帳號同名仍分別記錄', () => {
    const data = fixture();
    data.accounts[1].name = data.accounts[0].name;
    const ui = screen(data, members, { bond_play_accounts_v1: '["acc_b","acc_b","missing"]' });
    assert.match(ui.get('playPreview').label, /預計 2 段/);
    const before = structuredClone(data.accounts[0]);
    ui.click('recordPlayBtn');
    assert.deepEqual(ui.context.data.accounts[0], before);
    assert.equal(ui.context.data.accounts[1].history.length, 1);
});

test('全部羈完自動取消的隊友，按「還沒羈完」後會選回同行', () => {
    const data = fixture();
    const [first, second] = members;
    // 第一位隊友再打一場就滿，第二位還要打很多場
    data.accounts.forEach((acc) => {
        acc.bonds = [first, second].map((id) => ({ ...L.makeBond({ partnerPlayerId: id }, '2026-11-08', 1), id: acc.id + id, gamesPlayed: id === first ? 99 : 0 }));
        acc.history = [];
    });
    data.roster.forEach((p) => p.members.forEach((m) => { m.level = data.accounts[0].level; }));
    const ui = screen(L.normalizeData(L.sanitizeData(data), '2026-11-08').data, members);
    ui.click('recordPlayBtn');
    assert.equal(ui.run('playMembers.join()'), second);
    const done = ui.context.data.accounts[0].history.find((h) => h.partnerPlayerId === first);
    ui.run(`undoCompletion(${JSON.stringify(ui.context.data.accounts[0].id)}, ${JSON.stringify(done.id)})`);
    assert.deepEqual([...ui.run('playMembers')].sort(), [first, second].sort());
    // 已經手動選回的不能再加一次，不然一場會記成兩場
    ui.run(`autoRemoved.add(${JSON.stringify(first)})`);
    const other = ui.context.data.accounts[1], h = other.history.find((x) => x.partnerPlayerId === first);
    ui.run(`undoCompletion(${JSON.stringify(other.id)}, ${JSON.stringify(h.id)})`);
    assert.equal(ui.run('playMembers').filter((id) => id === first).length, 1);
});

test('在別的頁面登出後才打開：清掉已上傳過的別人資料，沒上傳的留著', async () => {
    for (const [owner, dirty, user, expected] of [['old', false, null, 'old'], ['old', true, null, undefined], ['me', false, { uid: 'me' }, undefined], ['old', false, { uid: 'me' }, 'old']]) {
        const ui = screen(fixture(), members);
        const auth = await ui.startAuth();
        ui.context.tabState = { getOwner: () => owner, isDirty: () => dirty };
        ui.context.store.del = () => {};
        await auth(user);
        assert.equal(ui.context.cleared, expected, `${owner} ${dirty} ${user && user.uid}`);
    }
});

// 每場耗體力調低，同一天要打的場數變多，才測得到連點
const longFixture = () => { const data = fixture(); data.settings.staminaPerGame = 20; return data; };

test('「打完這場」可以連點，每一下都記；連點落在「復原這場」上不算', () => {
    const ui = screen(longFixture(), members);
    const copy = () => structuredClone(ui.context.data.accounts);
    ui.clock.step = 0;
    let last = copy();
    for (let i = 0; i < 3; i++) {
        ui.click('recordPlayBtn');
        assert.notDeepEqual(copy(), last, `第 ${i + 1} 下要記`);
        last = copy();
    }
    ui.click('undoPlayBtn');
    assert.deepEqual(copy(), last);
});

test('「復原這場」可以一場一場退回最前面；正在上傳或之後又改過就不提供', () => {
    const ui = screen(longFixture(), members);
    const copy = () => structuredClone(ui.context.data.accounts);
    const steps = [copy()];
    for (let i = 0; i < 3; i++) { ui.click('recordPlayBtn'); steps.push(copy()); }
    ui.context.cloudSaving = true;
    ui.click('undoPlayBtn');
    assert.deepEqual(copy(), steps[3], '正在上傳時先不復原');
    assert.match(ui.context.message, /請等一下/);
    ui.context.cloudSaving = false;
    for (let i = 2; i >= 0; i--) { ui.click('undoPlayBtn'); assert.deepEqual(copy(), steps[i]); }
    assert.equal(ui.get('undoPlayBtn'), undefined);
    ui.click('recordPlayBtn');
    ui.click('recordPlayBtn');
    ui.click('undoPlayBtn');
    ui.context.commit(() => { ui.context.data.accounts[0].level += 1; });
    assert.equal(ui.get('undoPlayBtn'), undefined, '復原到一半改過資料就不再提供');
});

test('兩場之間改過資料：只能復原後面那場，不會說還能再退', () => {
    const ui = screen(longFixture(), members);
    ui.click('recordPlayBtn');
    ui.context.commit(() => { ui.context.data.accounts[0].name = '新名字'; });
    ui.click('recordPlayBtn');
    ui.click('undoPlayBtn');
    assert.equal(ui.get('undoPlayBtn'), undefined);
    assert.equal(ui.run('lastResult'), null);
});

test('記錄前先併入別的分頁的修改：復原時不會把它退掉', () => {
    const ui = screen(longFixture(), members);
    ui.context.otherTab = () => { ui.context.data.accounts[0].name = '別的分頁改的'; ui.context.otherTab = null; };
    ui.click('recordPlayBtn', 'undoPlayBtn');
    assert.equal(ui.context.data.accounts[0].name, '別的分頁改的');
});

test('復原讓隊友羈完的那場：自動取消的隊友會勾回來，再打一場不漏記', () => {
    const ui = screen(fixture(), members);
    const before = structuredClone(ui.context.data.accounts);
    for (let i = 0; i < 20 && ui.run('playMembers.length') === members.length; i++) ui.click('recordPlayBtn');
    assert.ok(ui.run('playMembers.length') < members.length);
    ui.click('undoPlayBtn');
    assert.deepEqual([...ui.run('playMembers')], [...members]);
    assert.ok(ui.get('recordPlayBtn'));
    assert.equal(ui.context.data.accounts.length, before.length);
});

test('刪掉一個帳號，其他帳號顏色不變；新帳號拿沒人用的顏色，重新打開也一樣', () => {
    const saved = {};
    const ui = screen(third(), members, saved);
    const colors = () => ['acc_a', 'acc_b', 'c'].map((id) => ui.run(`accColor('${id}')`));
    const before = colors();
    assert.deepEqual(before, ['#5c6bc0', '#26a69a', '#ef6c00'], '第一次照排列位置，和舊版一樣');
    ui.run('data.accounts.shift(); render()');
    assert.deepEqual(colors().slice(1), before.slice(1));
    ui.run(`data.accounts.push({ ...data.accounts[0], id: 'd', name: '帳號D', bonds: [], history: [] }); render()`);
    const d = ui.run(`accColor('d')`);
    assert.ok(!before.slice(1).includes(d), '不和現有帳號同色');
    const again = screen(structuredClone(JSON.parse(ui.run('JSON.stringify(data)'))), members, saved);
    assert.deepEqual(['acc_b', 'c', 'd'].map((id) => again.run(`accColor('${id}')`)), [...before.slice(1), d]);
});

test('顏色紀錄壞掉或超過 8 個帳號都有顏色可用', () => {
    for (const bad of ['{壞', '[1]', 'null', '{"acc_a":99,"acc_b":"x"}']) {
        const ui = screen(third(), members, { bond_account_colors_v1: bad });
        assert.deepEqual(['acc_a', 'acc_b', 'c'].map((id) => ui.run(`accColor('${id}')`)), ['#5c6bc0', '#26a69a', '#ef6c00'], bad);
    }
    const data = third();
    for (let i = 0; i < 7; i++) data.accounts.push({ ...L.makeAccount({ name: 'N' + i, level: 100 }), id: 'n' + i });
    const ui = screen(data, members);
    const colors = data.accounts.map((a) => ui.run(`accColor('${a.id}')`));
    assert.equal(new Set(colors.slice(0, 8)).size, 8, '前 8 個都不同色');
    assert.deepEqual(colors.slice(8), colors.slice(0, 2), '第 9 個起照順序重複');
});

test('兩個分頁同時配色互相蓋掉：補回來，刪帳號再重開也不換色', () => {
    const saved = {};
    const ui = screen(third(), members, saved);
    const c = ui.run(`accColor('c')`);
    saved.bond_account_colors_v1 = '{"acc_a":0}';   // 較慢的分頁用舊結果蓋掉
    ui.run('mergeColors()');
    assert.deepEqual(JSON.parse(saved.bond_account_colors_v1), { acc_a: 0, acc_b: 1, c: 2 });
    const { length } = ui.writes;
    ui.run('mergeColors()');
    assert.equal(ui.writes.length, length, '沒少就不再寫，兩個分頁不會互相觸發');
    const data = third();
    data.accounts.shift();
    assert.equal(screen(data, members, saved).run(`accColor('c')`), c);
});

test('先後看過不同的登入資料，合在一起也不撞色；顏色存不進去照樣能用、不佔用存檔提醒', () => {
    const saved = {};
    screen(fixture(), members, saved);
    const other = third();
    other.accounts = other.accounts.slice(2);
    screen(other, members, saved);
    const ui = screen(third(), members, saved);
    assert.equal(new Set(['acc_a', 'acc_b', 'c'].map((id) => ui.run(`accColor('${id}')`))).size, 3);
    const full = screen(third(), members, {}, true);
    assert.equal(full.run(`accColor('c')`), '#ef6c00');
    assert.ok(!full.writes.includes('bond_account_colors_v1'));
});
