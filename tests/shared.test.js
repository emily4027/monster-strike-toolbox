// 共用檔案測試：node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const MSShared = require('../shared/shared.js');
const {
    PATHS, waitFor, escapeHtml, filterValidTools, buildToolboxMenuHtml, renderToolboxMenu,
} = require('../shared/shared.js');

// ---- waitFor ----
test('waitFor：一開始就成立，立刻回傳 true', async () => {
    assert.equal(await waitFor(() => true, { interval: 10, timeout: 100 }), true);
});

test('waitFor：稍後成立，回傳 true', async () => {
    const start = Date.now();
    assert.equal(await waitFor(() => Date.now() - start > 50, { interval: 10, timeout: 1000 }), true);
});

test('waitFor：逾時回傳 false', async () => {
    const start = Date.now();
    assert.equal(await waitFor(() => false, { interval: 10, timeout: 60 }), false);
    assert.ok(Date.now() - start >= 55);
});

test('waitFor：check 丟錯視為還沒好', async () => {
    let n = 0;
    const ok = await waitFor(() => { if (n++ < 2) throw new Error('尚未就緒'); return true; }, { interval: 5, timeout: 500 });
    assert.equal(ok, true);
});

// ---- PATHS ----
test('PATHS：共用文件路徑', () => {
    assert.deepEqual(PATHS.sharedEvents, ['shared', 'events']);
    assert.deepEqual(PATHS.sharedRoster, ['shared', 'roster']);
    assert.deepEqual(PATHS.sharedCharacters, ['shared', 'characters']);
    assert.deepEqual(PATHS.admin('u1'), ['admins', 'u1']);
});

test('PATHS：使用者資料路徑', () => {
    assert.deepEqual(PATHS.gachaRecords('app', 'u1'), ['artifacts', 'app', 'users', 'u1', 'data', 'gacha_records']);
    assert.deepEqual(PATHS.gachaRecords(undefined, 'u1')[1], 'default-app-id');
    assert.deepEqual(PATHS.bondTracker('app', 'u1'), ['artifacts', 'app', 'users', 'u1', 'bond_data', 'bond_tracker']);
    assert.deepEqual(PATHS.fruitSlotList('app', 'u1').slice(4), ['fruit_data', 'fruit_slots']);
});

test('PATHS：果實存檔 default 沒有後綴，其他槽位加後綴', () => {
    assert.equal(PATHS.fruitSave('a', 'u', 'default').pop(), 'fruit_assign');
    assert.equal(PATHS.fruitSave('a', 'u').pop(), 'fruit_assign');
    assert.equal(PATHS.fruitSave('a', 'u', 'slot2').pop(), 'fruit_assign_slot2');
});

// ---- 選單 ----
const TOOLS = [
    { id: 'fruit', name: '果實<分配>', url: 'https://x.test/fruit/', emoji: '🍏' },
    { id: 'gacha', name: '抽卡統計', url: 'https://x.test/gacha/', emoji: '📊' },
    { id: 'bad1', name: '', url: 'https://x.test/a/' },
    { id: 'bad2', name: '非 https', url: 'http://x.test/b/' },
    null,
];

test('escapeHtml 跳脫特殊字元', () => {
    assert.equal(escapeHtml('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
});

test('filterValidTools 濾掉無名稱、非 https、null', () => {
    assert.deepEqual(filterValidTools(TOOLS).map((t) => t.id), ['fruit', 'gacha']);
    assert.deepEqual(filterValidTools(undefined), []);
});

test('選單：現行工具加 active 與「(現行)」，名稱會跳脫', () => {
    const { html, hasCurrent } = buildToolboxMenuHtml(TOOLS, { toolId: 'gacha' });
    assert.equal(hasCurrent, true);
    assert.match(html, /<a href="https:\/\/x\.test\/fruit\/" class="toolbox-item">🍏 果實&lt;分配&gt;<\/a>/);
    assert.match(html, /<a href="https:\/\/x\.test\/gacha\/" class="toolbox-item active">📊 抽卡統計 \(現行\)<\/a>/);
});

test('選單：清單沒有現行工具時補 fallbackTool；沒給則 hasCurrent 為 false', () => {
    const fb = { id: 'bond', name: '羈絆', url: 'https://x.test/bond/', emoji: '🔗' };
    const withFb = buildToolboxMenuHtml(TOOLS, { toolId: 'bond', fallbackTool: fb });
    assert.match(withFb.html, /class="toolbox-item active">🔗 羈絆 \(現行\)<\/a>$/);
    assert.equal(buildToolboxMenuHtml(TOOLS, { toolId: 'bond' }).hasCurrent, false);
});

test('選單：清單全部無效時回傳空字串', () => {
    assert.equal(buildToolboxMenuHtml([{ id: 'x', name: 'a', url: 'ftp://a' }], { toolId: 'x' }).html, '');
});

// ---- 附屬工具 ----
const SUB_TOOLS = [
    { id: 'fruit', name: '果實', url: 'https://x.test/fruit/', emoji: '🍏' },
    { id: 'gacha', name: '抽卡', url: 'https://x.test/gacha/', emoji: '📊' },
    { id: 'bond', name: '羈絆', url: 'https://x.test/bond/', emoji: '🤝' },
    { id: 'gacha-data', name: '轉蛋資料庫', url: 'https://x.test/gd/', emoji: '🗂️', parent: 'gacha' },
];

test('選單：附屬工具排在主工具正後方並加 toolbox-sub', () => {
    const { html } = buildToolboxMenuHtml(SUB_TOOLS, { toolId: 'fruit' });
    const names = [...html.matchAll(/>([^<]+)</g)].map((m) => m[1]);
    assert.deepEqual(names, ['🍏 果實 (現行)', '📊 抽卡', '🗂️ 轉蛋資料庫', '🤝 羈絆']);
    assert.match(html, /class="toolbox-item toolbox-sub">🗂️/);
    assert.doesNotMatch(html, /toolbox-sub">📊/);
});

test('選單：parent 不存在就當一般項目、維持原位', () => {
    const tools = [SUB_TOOLS[3], SUB_TOOLS[0]];
    const { html } = buildToolboxMenuHtml(tools, { toolId: 'fruit' });
    assert.doesNotMatch(html, /toolbox-sub/);
    assert.ok(html.indexOf('轉蛋資料庫') < html.indexOf('果實'));
});

test('選單：現行工具是附屬工具時 active 且保有縮排 class', () => {
    const { html, hasCurrent } = buildToolboxMenuHtml(SUB_TOOLS, { toolId: 'gacha-data' });
    assert.equal(hasCurrent, true);
    assert.match(html, /class="toolbox-item toolbox-sub active">🗂️ 轉蛋資料庫 \(現行\)<\/a>/);
});

// 簡易 DOM stub：只支援 renderToolboxMenu 用到的 classList / querySelector / innerHTML
function makeList(className, homeHtml, activeHtml) {
    return {
        classList: { contains: (c) => className.split(' ').includes(c) },
        innerHTML: homeHtml + (activeHtml || ''),
        querySelector(sel) {
            if (sel === '.toolbox-home') return homeHtml ? { outerHTML: homeHtml } : null;
            if (sel === '.active') return activeHtml ? { outerHTML: activeHtml } : null;
            return null;
        },
    };
}

test('renderToolboxMenu：保留 .toolbox-home，其餘重建', () => {
    const home = '<a class="toolbox-home" href="/">首頁</a>';
    const list = makeList('toolbox-items-list', home, '');
    assert.equal(renderToolboxMenu(list, TOOLS, { toolId: 'gacha' }), true);
    assert.ok(list.innerHTML.startsWith(home));
    assert.match(list.innerHTML, /抽卡統計 \(現行\)/);
});

test('renderToolboxMenu：清單沒有現行工具時保留原本 HTML 裡的 active 項目（bond 行為）', () => {
    const active = '<a class="toolbox-item active" href="/bond/">羈絆</a>';
    const list = makeList('toolbox-items-list', '', active);
    renderToolboxMenu(list, TOOLS, { toolId: 'bond' });
    assert.ok(list.innerHTML.endsWith(active));
});

test('renderToolboxMenu：清單無效時不動原本 HTML', () => {
    const list = makeList('toolbox-items-list', '', '<a class="active">原本</a>');
    const before = list.innerHTML;
    assert.equal(renderToolboxMenu(list, [], { toolId: 'x' }), false);
    assert.equal(list.innerHTML, before);
    assert.equal(renderToolboxMenu(null, TOOLS, { toolId: 'x' }), false);
});

// ---- initToolboxFloat：懸浮工具箱開關 ----
function makeEl() {
    const attrs = {};
    const classes = new Set();
    const listeners = {};
    return {
        id: '', children: [],
        classList: {
            contains: (c) => classes.has(c),
            toggle: (c, force) => { const on = force === undefined ? !classes.has(c) : force; on ? classes.add(c) : classes.delete(c); return on; },
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
        fire(t, e = {}) { (listeners[t] || []).forEach((fn) => fn(e)); },
        focus() { this.focused = true; },
    };
}
function makeFloatDoc() {
    const wrap = makeEl(), btn = makeEl(), list = makeEl(), link = makeEl(), outside = makeEl();
    wrap.contains = (n) => n === wrap || n === btn || n === list || n === link;
    wrap.querySelector = (sel) => (sel.includes('toolbox-main-btn') ? btn : sel.includes('toolbox-items-list') ? list : null);
    const doc = makeEl();
    doc.querySelector = (sel) => (sel.includes('toolbox-menu-wrapper') ? wrap : null);
    return { doc, wrap, btn, list, link, outside };
}

test('initToolboxFloat：點按鈕開／關，aria-expanded 跟著變', () => {
    const { doc, wrap, btn, list } = makeFloatDoc();
    assert.equal(MSShared.initToolboxFloat(doc), true);
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    assert.equal(btn.getAttribute('aria-controls'), list.id);
    btn.fire('click');
    assert.equal(wrap.classList.contains('is-open'), true);
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    btn.fire('click');
    assert.equal(wrap.classList.contains('is-open'), false);
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
});

test('initToolboxFloat：點選單外關閉，點選單裡的連結不關', () => {
    const { doc, wrap, btn, link, outside } = makeFloatDoc();
    MSShared.initToolboxFloat(doc);
    btn.fire('click');
    doc.fire('pointerdown', { target: link });
    assert.equal(wrap.classList.contains('is-open'), true);
    doc.fire('pointerdown', { target: outside });
    assert.equal(wrap.classList.contains('is-open'), false);
});

test('initToolboxFloat：Esc 關閉並把焦點還給按鈕', () => {
    const { doc, wrap, btn } = makeFloatDoc();
    MSShared.initToolboxFloat(doc);
    btn.fire('click');
    doc.fire('keydown', { key: 'Escape' });
    assert.equal(wrap.classList.contains('is-open'), false);
    assert.equal(btn.focused, true);
});

test('initToolboxFloat：已綁過（備援先綁）就不重綁；沒有工具箱回傳 false', () => {
    const { doc, wrap } = makeFloatDoc();
    wrap.setAttribute('data-toolbox-bound', 'fallback');
    assert.equal(MSShared.initToolboxFloat(doc), false);
    assert.equal(MSShared.initToolboxFloat({ querySelector: () => null }), false);
});

// ---- 外觀：深色／淺色／跟隨系統 ----
function makeStorage(init = {}) {
    const m = new Map(Object.entries(init));
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
function makeThemeDoc() {
    const attrs = {};
    const buttons = ['light', 'dark', 'system'].map((v) => { const a = { 'data-theme-value': v }; return { getAttribute: (k) => a[k], setAttribute: (k, x) => { a[k] = x; }, a }; });
    return {
        documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } },
        querySelectorAll: () => buttons, attrs, buttons,
    };
}

test('外觀：只認 light／dark，其他都當跟隨系統', () => {
    assert.equal(MSShared.normalizeTheme('dark'), 'dark');
    assert.equal(MSShared.normalizeTheme('light'), 'light');
    assert.equal(MSShared.normalizeTheme(null), 'system');
    assert.equal(MSShared.normalizeTheme('"dark"'), 'system');
    assert.equal(MSShared.getThemePref(makeStorage({ 'ms.shared.theme': 'light' })), 'light');
    assert.equal(MSShared.getThemePref({ getItem() { throw new Error('停用'); } }), 'system');
});

test('外觀：存 ms.shared.theme、套用 data-theme，跟隨系統就刪 key 與屬性', () => {
    const st = makeStorage(); const doc = makeThemeDoc();
    MSShared.setThemePref('dark', st, doc);
    assert.equal(st.getItem('ms.shared.theme'), 'dark');
    assert.equal(doc.attrs['data-theme'], 'dark');
    assert.deepEqual(doc.buttons.map((b) => b.a['aria-pressed']), ['false', 'true', 'false']);
    MSShared.setThemePref('system', st, doc);
    assert.equal(st.getItem('ms.shared.theme'), null);
    assert.equal('data-theme' in doc.attrs, false);
    assert.deepEqual(doc.buttons.map((b) => b.a['aria-pressed']), ['false', 'false', 'true']);
});

test('外觀：切換按鈕 HTML 有三個選項', () => {
    const html = MSShared.buildThemeSwitchHtml();
    assert.match(html, /class="ms-theme-switch"/);
    assert.equal((html.match(/data-theme-value=/g) || []).length, 3);
});

test('renderToolboxMenu：重建時保留外觀切換並放最後', () => {
    const list = makeList('toolbox-items-list', '<a class="toolbox-home">首頁</a>');
    const sw = { outerHTML: '<div class="ms-theme-switch">SW</div>' };
    const orig = list.querySelector;
    list.querySelector = (sel) => (sel === '.ms-theme-switch' ? sw : orig(sel));
    assert.equal(renderToolboxMenu(list, [{ id: 'a', name: 'A', url: 'https://a.example/' }], { toolId: 'a' }), true);
    assert.ok(list.innerHTML.endsWith('<div class="ms-theme-switch">SW</div>'));
});

test('PATHS：持有角色依帳號分文件，沿用預設 app id', () => {
    assert.deepEqual(PATHS.ownedAccounts(undefined, 'u1'),
        ['artifacts', 'default-app-id', 'users', 'u1', 'owned_data', 'owned_accounts']);
    assert.deepEqual(PATHS.ownedUnits('app', 'u1', 'a_1'),
        ['artifacts', 'app', 'users', 'u1', 'owned_data', 'owned_units_a_1']);
});

// ---- recoverLateLogin ----
function latePage({ last, broken } = {}) {
    const store = new Map(last === undefined ? [] : [['ms.shared.lateReload', String(last)]]);
    const page = { reloads: 0, texts: [] };
    page.win = {
        location: { reload() { page.reloads += 1; } },
        sessionStorage: {
            getItem: (k) => { if (broken) throw new Error('停用'); return store.has(k) ? store.get(k) : null; },
            setItem: (k, v) => store.set(k, v),
        },
    };
    page.run = (touched, check = () => true) => MSShared.recoverLateLogin(check, (text) => page.texts.push(text),
        { timeout: 20, win: page.win, touched: () => touched });
    return page;
}

test('recoverLateLogin：沒操作過就重新整理，而且只自動做一次', async () => {
    const page = latePage();
    assert.equal(await page.run(false), 'reload');
    assert.equal(await page.run(false), 'blocked');
    assert.equal(page.reloads, 1);
    assert.equal(page.texts.length, 1);
    assert.equal(await latePage({ last: Date.now() - 6 * 60 * 1000 }).run(false), 'reload');
});

test('recoverLateLogin：操作過、儲存停用或一直沒載入都不重新整理', async () => {
    const touched = latePage();
    assert.equal(await touched.run(true), 'blocked');
    assert.match(touched.texts[0], /重新整理頁面/);
    const broken = latePage({ broken: true });
    assert.equal(await broken.run(false), 'blocked');
    const never = latePage();
    assert.equal(await never.run(false, () => false), 'timeout');
    assert.deepEqual([touched.reloads, broken.reloads, never.reloads, never.texts.length], [0, 0, 0, 0]);
});

test('各工具：登入服務的 module 有 async，逾時後會呼叫 recoverLateLogin', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    for (const dir of ['gacha', 'bond', 'fruit-assign']) {
        const read = (file) => fs.readFileSync(path.join(__dirname, '..', dir, file), 'utf8');
        assert.match(read('index.html'), /<script type="module" async>/, dir);
        assert.match(read('script.js'), /recoverLateLogin\?\.\(/, dir);
    }
});

test('登入：固定出現選帳號；自己關掉視窗不提示，被擋下或斷線給看得懂的話', async () => {
    const { signInWithGoogle, loginErrorMessage } = require('../shared/shared.js');
    let params;
    class GoogleAuthProvider { setCustomParameters(value) { params = value; } }
    assert.equal(await signInWithGoogle({ auth: {}, GoogleAuthProvider, signInWithPopup: async () => {} }), null);
    assert.deepEqual(params, { prompt: 'select_account' });
    const original = console.error;
    console.error = () => {};
    const fail = (code) => signInWithGoogle({ auth: {}, GoogleAuthProvider, signInWithPopup: async () => { throw { code }; } });
    assert.equal(await fail('auth/popup-closed-by-user'), null);
    assert.match(await fail('auth/popup-blocked'), /彈出視窗/);
    assert.match(await fail('auth/network-request-failed'), /網路/);
    console.error = original;
    assert.equal(loginErrorMessage({ code: 'auth/cancelled-popup-request' }), null);
    assert.match(loginErrorMessage(null), /unknown/);
});

test('登出：成功回傳 null，失敗回傳說明', async () => {
    const { signOutOfGoogle } = require('../shared/shared.js');
    const original = console.error;
    console.error = () => {};
    assert.equal(await signOutOfGoogle({ auth: {}, signOut: async () => {} }), null);
    assert.match(await signOutOfGoogle({ auth: {}, signOut: async () => { throw { code: 'auth/x' }; } }), /登出失敗.*auth\/x/);
    console.error = original;
});

// ---- bindLogin ----
function loginPage({ user = null, late = false, loadAfter = 0, popup, saved = true, active = true } = {}) {
    const page = { waits: [], errors: [], reloads: 0, popups: 0 };
    const auth = { currentUser: user, authStateReady: async () => {} };
    const sdk = { auth, GoogleAuthProvider: class {}, signInWithPopup: popup || (async () => { page.popups += 1; auth.currentUser = { uid: 'u' }; }) };
    let loaded = loadAfter === 0;
    if (loadAfter > 0) setTimeout(() => { loaded = true; }, loadAfter);
    page.login = MSShared.bindLogin({
        button: { addEventListener(type, fn) { page.click = fn; } }, sdk: () => (loaded ? sdk : { auth: undefined }),
        onWaiting: (t) => page.waits.push(t), onError: (t) => page.errors.push(t),
        timeout: 300, silence: 20, saved: () => saved, canPopup: () => active, late: () => late, reload: () => { page.reloads += 1; },
    });
    page.auth = auth;
    return page;
}

test('bindLogin：載入中按登入會先說明、好了接著登入，連點只開一次', async () => {
    const page = loginPage({ loadAfter: 50 });
    await Promise.all([page.login(), page.login()]);
    assert.deepEqual([page.waits.length, page.popups, page.errors.length, page.reloads], [1, 1, 0, 0]);
    const ready = loginPage();
    await ready.login();
    assert.deepEqual([ready.waits.length, ready.popups], [0, 1]);
});

test('bindLogin：一直沒載入就說明；之後還能再按', async () => {
    const page = loginPage({ loadAfter: 450 });
    await page.login();
    assert.match(page.errors[0], /沒有回應/);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await page.login();
    assert.equal(page.popups, 1);
});

test('bindLogin：等到後本來就登入，不再開視窗；服務不回報也不會卡住', async () => {
    const page = loginPage({ loadAfter: 30, user: { uid: 'u' } });
    await page.login();
    assert.deepEqual([page.popups, page.reloads], [0, 0]);
    const silent = loginPage({ loadAfter: 30 });
    silent.auth.authStateReady = () => new Promise(() => {});
    await silent.login();
    assert.equal(silent.popups, 1);
});

test('bindLogin：頁面已改用本機資料時，登入成功才重新整理；自己關掉視窗不動', async () => {
    const page = loginPage({ late: true });
    await page.login();
    assert.equal(page.reloads, 1);
    const already = loginPage({ late: true, loadAfter: 30, user: { uid: 'u' } });
    await already.login();
    assert.deepEqual([already.popups, already.reloads], [0, 1]);
    const original = console.error;
    console.error = () => {};
    const closed = loginPage({ late: true, popup: async () => { throw { code: 'auth/popup-closed-by-user' }; } });
    await closed.login();
    console.error = original;
    assert.deepEqual([closed.reloads, closed.errors.length], [0, 0]);
});

test('bindLogin：等太久瀏覽器會擋視窗，改請使用者再按一次；視窗開著時可以再按', async () => {
    const page = loginPage({ loadAfter: 30, active: false });
    await page.login();
    assert.deepEqual([page.popups, page.waits.length], [0, 2]);
    assert.match(page.waits[1], /再按一次/);
    await page.login();
    assert.equal(page.popups, 1);
    let opened = 0;
    const open = loginPage({ popup: () => { opened += 1; return new Promise(() => {}); } });
    open.login(); open.login();
    assert.equal(opened, 2);
});

test('bindLogin：這台裝置存不下修改時不自動重新整理；選同一個帳號也算登入成功', async () => {
    const page = loginPage({ late: true, saved: false });
    await page.login();
    assert.equal(page.reloads, 0);
    assert.match(page.errors[0], /下載備份/);
    const same = loginPage({ late: true, user: { uid: 'u' }, popup: async () => {} });
    await same.login();
    assert.equal(same.reloads, 1);
});

test('抽卡、羈絆、果實的登入按鈕都用 bindLogin，不等登入服務載入才綁', () => {
    for (const dir of ['gacha', 'bond', 'fruit-assign']) {
        const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', dir, 'script.js'), 'utf8');
        assert.equal(source.match(/bindLogin\?\.\(/g)?.length, 1, dir);
        assert.doesNotMatch(source, /signInWithGoogle/, dir);
    }
});

// ---- 公用資料：一般人讀發布的檔案，管理員讀雲端 ----
test('loadSharedDoc：一般人只讀檔案，管理員只讀雲端；其中一邊壞了改讀另一邊', async () => {
    const original = console.warn;
    console.warn = () => {};
    const run = async ({ live, file = true, cloud = true }) => {
        const log = [];
        const data = await MSShared.loadSharedDoc('events', async () => { log.push('雲端'); if (!cloud) throw new Error('斷線'); return { from: '雲端' }; }, {
            live, fetchFile: async (url) => { log.push(url); return { ok: file, status: 404, json: async () => ({ from: '檔案' }) }; },
        }).catch(() => '都讀不到');
        return [data.from || data, log.length];
    };
    assert.deepEqual(await run({ live: false }), ['檔案', 1]);
    assert.deepEqual(await run({ live: true }), ['雲端', 1]);
    assert.deepEqual(await run({ live: false, file: false }), ['雲端', 2]);
    assert.deepEqual(await run({ live: true, cloud: false }), ['檔案', 2]);
    assert.deepEqual(await run({ live: false, file: false, cloud: false }), ['都讀不到', 2]);
    console.warn = original;
});

test('setLiveShared：只有剛變成管理員時回傳 true；儲存被停用時不會一直要求重讀', () => {
    const store = new Map();
    const win = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) } };
    assert.deepEqual([false, true, true, false, true].map((admin) => MSShared.setLiveShared(admin, win)), [false, true, false, false, true]);
    const broken = { localStorage: { getItem() { throw new Error('停用'); }, setItem() { throw new Error('停用'); }, removeItem() { throw new Error('停用'); } } };
    assert.deepEqual([MSShared.setLiveShared(true, broken), MSShared.readsLiveShared(broken)], [false, false]);
});

// ---- 固定頂列的帳號小選單 ----
// 假頁面：只有 initBarAccount 用到的部分；io／mo／ro 由測試觸發
// 在假的 window 下重新載入 shared.js（它在載入時就決定 root）
function sharedWith(win) {
    const file = require.resolve('../shared/shared.js');
    const cached = require.cache[file];
    delete require.cache[file];
    global.window = win;
    try { return require(file); } finally {
        delete global.window;
        require.cache[file] = cached;
    }
}
function barPage(names, extra = {}, missing = []) {
    const node = () => {
        const on = {};
        return {
            on, options: [], selectedIndex: -1, disabled: false, textContent: '', rects: 1,
            addEventListener: (type, fn) => { (on[type] ||= []).push(fn); },
            dispatchEvent(event) { (on[event.type] || []).forEach((fn) => fn(event)); },
            replaceChildren(...list) { this.options = list; this.rebuilt = (this.rebuilt || 0) + 1; },
            getClientRects() { return { length: this.rects }; },
            setAttribute() {}, focus(options) { assert.equal(options.preventScroll, true); doc.activeElement = this; },
        };
    };
    const source = Object.assign(node(), { options: names.map((text) => ({ text })), selectedIndex: 0 });
    const label = node(), select = node(), scope = node();
    const box = { hidden: false, querySelector: (q) => (q === 'select' ? select : label) };
    const toolbox = node(), nameMode = { rects: 1, inside: null, contains(el) { return !!el && el === this.inside; }, getClientRects() { return { length: this.rects }; } };
    const parts = { '.page-tools': { after() {} }, '.toolbox-main-btn': toolbox, '.name-mode-group': nameMode };
    const bar = { offsetHeight: 52, querySelector: (q) => parts[q] || null };
    const doc = { activeElement: null, querySelector: () => bar, createElement: (tag) => (tag === 'div' ? box : node()) };
    const fire = {};
    const watcher = (key) => class { constructor(fn) { fire[key] = fn; } observe() {} disconnect() {} };
    const win = { IntersectionObserver: watcher('io'), MutationObserver: watcher('mo'), ResizeObserver: watcher('ro'), addEventListener() {}, Event: class { constructor(type) { this.type = type; } } };
    missing.forEach((key) => delete win[key]);
    const made = sharedWith(win).initBarAccount({ source, scope, ...extra }, doc);
    if (!made) return { made };
    fire.ro?.();
    const pass = (target, gone) => fire.io([{ target, isIntersecting: !gone }]);
    const pick = (index) => { select.selectedIndex = index; select.dispatchEvent({ type: 'change' }); };
    return { made, doc, source, scope, select, label, box, toolbox, nameMode, fire, pass, pick };
}

test('固定列帳號：原選擇器捲過上緣才出現，藏起來、停用、沒有帳號時不出現', () => {
    const p = barPage(['全部帳號', '大號']);
    assert.equal(p.box.hidden, true, '還沒捲動');
    p.pass(p.source, true);
    assert.equal(p.box.hidden, false);
    p.source.rects = 0; p.fire.ro();
    assert.equal(p.box.hidden, true, '編輯模式把原選擇器藏起來');
    p.source.rects = 1; p.fire.ro();
    p.pass(p.scope, true);
    assert.equal(p.box.hidden, true, '這個帳號管的區塊也捲過去了');
    p.pass(p.scope, false);
    p.source.disabled = true; p.fire.mo();
    assert.equal(p.box.hidden, true);
    p.source.disabled = false; p.source.options = []; p.source.selectedIndex = -1; p.fire.mo();
    assert.equal(p.box.hidden, true);
    p.source.options = [{ text: '大號' }]; p.source.selectedIndex = 0; p.fire.mo();
    assert.equal(p.box.hidden, false);
    p.pass(p.source, false);
    assert.equal(p.box.hidden, true, '捲回來就收起');
});

test('固定列帳號：兩邊同步、改名跟著變、名稱當文字、清單沒變不重建', () => {
    const p = barPage(['全部帳號', 'all', '<b>小號</b>']);
    let changes = 0;
    p.source.addEventListener('change', () => { changes++; });
    p.pick(1);
    assert.deepEqual([p.source.selectedIndex, changes, p.label.textContent], [1, 1, 'all'], '帳號剛好叫 all 也分得出來');
    p.source.selectedIndex = 2;
    p.source.dispatchEvent({ type: 'change' });
    assert.deepEqual([p.select.selectedIndex, p.label.textContent, p.select.rebuilt], [2, '<b>小號</b>', 1]);
    p.source.options = [{ text: '全部帳號' }, { text: '主帳' }, { text: '小號' }, { text: '新帳號' }];
    p.fire.mo();
    assert.deepEqual([p.select.options.map((o) => o.textContent), p.label.textContent], [['全部帳號', '主帳', '小號', '新帳號'], '小號']);
});

test('固定列帳號：自訂讀取與切換（羈絆的帳號分頁），沒切成就回到目前的帳號', () => {
    let index = 0, locked = false;
    const p = barPage([], { read: () => ({ names: ['甲', '乙'], index }), choose: (i) => { if (!locked) index = i; } });
    p.pick(1);
    assert.deepEqual([index, p.label.textContent], [1, '乙']);
    locked = true;
    p.pick(0);
    assert.deepEqual([index, p.select.selectedIndex, p.label.textContent], [1, 1, '乙']);
});

test('固定列帳號：瀏覽器沒有 ResizeObserver 照樣能用，沒有 IntersectionObserver 就不放', () => {
    const p = barPage(['全部帳號', '大號'], {}, ['ResizeObserver']);
    p.pass(p.source, true);
    assert.equal(p.box.hidden, false);
    p.pick(1);
    assert.equal(p.source.selectedIndex, 1);
    assert.equal(barPage(['大號'], {}, ['IntersectionObserver']).made, false);
});

test('固定列帳號：收起來的控制項有焦點時，交給看得見的那一個', () => {
    const p = barPage(['全部帳號', '大號']);
    const nameSelect = {};
    p.nameMode.inside = p.doc.activeElement = nameSelect;
    p.pass(p.source, true);
    assert.equal(p.doc.activeElement, nameSelect, '電腦上名稱顯示還在，焦點不動');
    p.pass(p.source, false);
    p.nameMode.rects = 0;
    p.pass(p.source, true);
    assert.equal(p.doc.activeElement, p.select, '手機的名稱顯示收起，交給帳號');
    p.pass(p.source, false);
    assert.equal(p.doc.activeElement, p.source, '帳號收起，交給原本的選單');
    p.pass(p.source, true);
    p.doc.activeElement = p.select;
    p.pass(p.scope, true);
    assert.equal(p.doc.activeElement, p.toolbox, '原本的也看不到，交給工具箱');
});

// ---- 固定頂列本身 ----
function fixedBar(missing = []) {
    const clicks = [], classes = new Set();
    const toggle = { open: false, getAttribute() { return String(this.open); }, contains: (el) => el === toggle };
    const howto = { top: 100, scrolled: 0, getBoundingClientRect() { return { top: this.top }; }, scrollIntoView() { this.scrolled++; } };
    const bar = {
        classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
        addEventListener: (type, fn, capture) => clicks.push({ fn, capture: !!capture }), getAttribute: () => null,
    };
    let stuck = null;
    const win = { IntersectionObserver: class { constructor(fn) { stuck = fn; } observe() {} } };
    missing.forEach((key) => delete win[key]);
    const doc = {
        querySelector: () => bar, getElementById: (id) => ({ howto, 'howto-toggle': toggle })[id] || null,
        createElement: () => ({ style: {}, setAttribute() {} }), body: { prepend() {} },
    };
    const made = sharedWith(win).initFixedBar(doc);
    // 照瀏覽器的順序：先攔截，沒被擋下才輪到頁面自己的開關，最後是冒泡
    const click = () => {
        let stopped = false;
        const event = { target: toggle, stopPropagation() { stopped = true; } };
        clicks.filter((c) => c.capture).forEach((c) => c.fn(event));
        if (stopped) return;
        toggle.open = !toggle.open;
        clicks.filter((c) => !c.capture).forEach((c) => c.fn(event));
    };
    return { made, classes, toggle, howto, click, scroll: (down) => stuck([{ isIntersecting: !down }]) };
}

test('固定頂列：捲下去才加外框；說明在上方時按「怎麼用」會帶過去，已展開的不收起', () => {
    const p = fixedBar();
    assert.equal(p.made, true);
    p.scroll(true);
    assert.ok(p.classes.has('is-stuck'));
    p.scroll(false);
    assert.ok(!p.classes.has('is-stuck'));
    p.click(); p.click();
    assert.deepEqual([p.toggle.open, p.howto.scrolled], [false, 0], '在最上面：照常開關，不捲動');
    p.howto.top = -500;
    p.click();
    assert.deepEqual([p.toggle.open, p.howto.scrolled], [true, 1]);
    p.click();
    assert.deepEqual([p.toggle.open, p.howto.scrolled], [true, 2], '已展開：再帶過去，不收起');
});

test('固定頂列：沒有 IntersectionObserver 時，「怎麼用」照樣帶到說明', () => {
    const p = fixedBar(['IntersectionObserver']);
    p.howto.top = -500;
    p.click();
    assert.deepEqual([p.made, p.toggle.open, p.howto.scrolled], [true, true, 1]);
});
