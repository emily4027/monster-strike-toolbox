// 工具箱首頁：入口排版規則、產生的 HTML、登入狀態對照，
// 以及 index.html／help.html／tools.js／style.css／CHANGELOG.md 之間要一致的地方。node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const MSHome = require('../script.js');

const {
    validTools, validPages, planHome, buildCardHtml, buildBlockHtml, renderHome,
    AUTH_TEXT, authView, readCache, writeCache, waitFor,
} = MSHome;

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// tools.js 是給瀏覽器用的（寫到 window.MS_TOOLS）：在沙盒裡跑一次把清單拿出來
function loadTools() {
    const sandbox = { window: {} };
    vm.runInNewContext(read('tools.js'), sandbox);
    return JSON.parse(JSON.stringify(sandbox.window.MS_TOOLS));
}

const tool = (id, extra = {}) => Object.assign({ id, name: `工具${id}`, url: `https://x.test/${id}/` }, extra);
const page = (name, extra = {}) => Object.assign({ name, url: `https://x.test/p/${name}` }, extra);
const ids = (list) => list.map((entry) => (entry.tool || entry).id);

// ---- 排版規則 ----
test('planHome：一般工具是卡片，順序照清單', () => {
    const plan = planHome([tool('b'), tool('a'), tool('c')]);
    assert.deepEqual(ids(plan.cards), ['b', 'a', 'c']);
    assert.deepEqual(plan.blocks, []);
    assert.deepEqual(plan.cards.map((c) => c.subs), [[], [], []]);
});

test('planHome：有 pages 的工具是資料區塊，有沒有 parent 都一樣', () => {
    const plan = planHome([tool('a'), tool('data', { parent: 'a', pages: [page('一'), page('二')] }), tool('solo', { pages: [page('三')] })]);
    assert.deepEqual(ids(plan.cards), ['a']);
    assert.deepEqual(plan.cards[0].subs, []);
    assert.deepEqual(ids(plan.blocks), ['data', 'solo']);
    assert.deepEqual(plan.blocks[0].pages.map((p) => p.name), ['一', '二']);
});

test('planHome：有 parent、沒有 pages 的工具掛在主工具卡片下', () => {
    const plan = planHome([tool('sub1', { parent: 'main' }), tool('main'), tool('other'), tool('sub2', { parent: 'main' })]);
    assert.deepEqual(ids(plan.cards), ['main', 'other']);
    assert.deepEqual(ids(plan.cards[0].subs), ['sub1', 'sub2']);
    assert.deepEqual(plan.cards[1].subs, []);
});

test('planHome：parent 找不到、指向自己、指向資料區塊或指向附屬工具，都當一般卡片', () => {
    const plan = planHome([
        tool('main'),
        tool('lost', { parent: 'nope' }),
        tool('self', { parent: 'self' }),
        tool('data', { pages: [page('一')] }),
        tool('under-data', { parent: 'data' }),
        tool('sub', { parent: 'main' }),
        tool('under-sub', { parent: 'sub' }),
    ]);
    assert.deepEqual(ids(plan.cards), ['main', 'lost', 'self', 'under-data', 'under-sub']);
    assert.deepEqual(ids(plan.cards[0].subs), ['sub']);
    assert.deepEqual(ids(plan.blocks), ['data']);
});

test('validTools：濾掉沒名稱、不是 https、id 不合規、重複 id 與不是陣列的輸入', () => {
    const list = [tool('ok'), tool('no-name', { name: ' ' }), tool('http', { url: 'http://x.test/' }), tool('no-host', { url: 'https://' }), tool('Bad Id'),
        tool('ok', { name: '重複' }), null, 'x', { name: '沒 id', url: 'https://x.test/' }];
    assert.deepEqual(validTools(list).map((t) => t.name), ['工具ok']);
    assert.deepEqual(validTools(undefined), []);
    assert.deepEqual(validTools({ length: 1, 0: tool('a') }), []);
    assert.deepEqual(planHome(null), { cards: [], blocks: [] });
});

test('validPages：只收有名稱與 https 網址的頁面；全部不合格就不是資料區塊', () => {
    const pages = [page('好'), page(''), page('壞', { url: 'javascript:alert(1)' }), page('沒主機', { url: 'https://' }), null];
    assert.deepEqual(validPages(tool('a', { pages })).map((p) => p.name), ['好']);
    assert.deepEqual(validPages(tool('a')), []);
    assert.deepEqual(validPages(tool('a', { pages: 'x' })), []);
    const plan = planHome([tool('a', { pages: [page(''), null] })]);
    assert.deepEqual(ids(plan.cards), ['a']);
    assert.deepEqual(plan.blocks, []);
});

// ---- 產生的 HTML ----
test('buildCardHtml：卡片結構', () => {
    const html = buildCardHtml({ tool: tool('gacha', { name: '抽卡統計', description: '記每次轉蛋', icon: 'bi-bar-chart-line', color: '#4f5bd5' }), subs: [] });
    assert.equal(html, '<li class="tool-card card-gacha" style="--card-color: #4f5bd5">'
        + '<span class="tool-icon" aria-hidden="true"><i class="bi bi-bar-chart-line"></i></span>'
        + '<div class="tool-text"><h3 class="tool-name"><a class="card-main-link" href="https://x.test/gacha/" aria-describedby="tool-desc-gacha">抽卡統計</a></h3>'
        + '<p class="tool-desc" id="tool-desc-gacha">記每次轉蛋</p></div>'
        + '<i class="bi bi-arrow-right tool-go" aria-hidden="true"></i></li>');
});

test('buildCardHtml：名稱、說明、網址會跳脫', () => {
    const html = buildCardHtml({ tool: tool('a', { name: '<b>名</b>', description: '"說明" & \'more\'', url: 'https://x.test/?a="1"&b=<2>' }), subs: [] });
    assert.ok(html.includes('&lt;b&gt;名&lt;/b&gt;'));
    assert.ok(html.includes('&quot;說明&quot; &amp; &#39;more&#39;'));
    assert.ok(html.includes('href="https://x.test/?a=&quot;1&quot;&amp;b=&lt;2&gt;"'));
    assert.ok(!html.includes('<b>'));
});

test('buildCardHtml：icon 不合規用 emoji、color 不合規不輸出、沒有說明就沒有 aria-describedby', () => {
    const html = buildCardHtml({ tool: tool('a', { icon: 'bi-x" onclick="1', emoji: '🧪', color: 'red; background: url(x)' }), subs: [] });
    assert.ok(html.includes('<span class="tool-emoji">🧪</span>'));
    assert.ok(!html.includes('onclick'));
    assert.ok(!html.includes('style='));
    assert.ok(!html.includes('aria-describedby'));
    assert.ok(!html.includes('tool-desc'));
    const bare = buildCardHtml({ tool: tool('b'), subs: [] });
    assert.ok(bare.includes('<span class="tool-icon" aria-hidden="true"></span>'));
});

test('buildCardHtml：附屬工具是卡片下緣的小入口', () => {
    const html = buildCardHtml({ tool: tool('main'), subs: [tool('s1', { name: '附屬<一>' }), tool('s2')] });
    assert.ok(html.endsWith('<div class="card-subtools"><a class="card-subtool" href="https://x.test/s1/">附屬&lt;一&gt;</a>'
        + '<a class="card-subtool" href="https://x.test/s2/">工具s2</a></div></li>'));
});

test('buildBlockHtml：標題列開工具網址，每個頁面一個入口', () => {
    const block = { tool: tool('data', { name: '資料庫', description: '說明', icon: 'bi-archive' }),
        pages: [page('行事曆', { description: '活動', icon: 'bi-calendar-event' }), page('<沒圖示>')] };
    const html = buildBlockHtml(block);
    assert.ok(html.startsWith('<section class="data-block card-data" aria-labelledby="block-data">'));
    assert.ok(html.includes('<h3 class="tool-name" id="block-data"><a class="card-main-link" href="https://x.test/data/" aria-describedby="tool-desc-data">資料庫</a></h3>'));
    assert.ok(html.includes('<ul class="data-pages" role="list"><li><a class="data-page" href="https://x.test/p/行事曆">'
        + '<i class="bi bi-calendar-event data-page-icon" aria-hidden="true"></i>'
        + '<span class="data-page-text"><span class="data-page-name">行事曆</span><span class="data-page-desc">活動</span></span>'
        + '<i class="bi bi-arrow-right data-page-go" aria-hidden="true"></i></a></li>'));
    assert.ok(html.includes('<span class="data-page-icon" aria-hidden="true"></span><span class="data-page-text"><span class="data-page-name">&lt;沒圖示&gt;</span></span>'));
    assert.equal(html.match(/<li>/g).length, 2);
});

function makeDoc() {
    const nodes = { 'card-grid': { innerHTML: 'x', hidden: false }, 'data-blocks': { innerHTML: 'x', hidden: false }, 'tools-empty': { hidden: true } };
    return { nodes, getElementById: (id) => nodes[id] || null };
}

test('renderHome：畫進兩個容器；一個入口都沒有時顯示提示', () => {
    const doc = makeDoc();
    const plan = renderHome(doc, [tool('a'), tool('d', { pages: [page('一')] })]);
    assert.equal(plan.cards.length, 1);
    assert.ok(doc.nodes['card-grid'].innerHTML.startsWith('<li class="tool-card card-a">'));
    assert.ok(doc.nodes['data-blocks'].innerHTML.startsWith('<section class="data-block card-d"'));
    assert.deepEqual([doc.nodes['card-grid'].hidden, doc.nodes['data-blocks'].hidden, doc.nodes['tools-empty'].hidden], [false, false, true]);

    renderHome(doc, undefined);
    assert.deepEqual([doc.nodes['card-grid'].innerHTML, doc.nodes['data-blocks'].innerHTML], ['', '']);
    assert.deepEqual([doc.nodes['card-grid'].hidden, doc.nodes['data-blocks'].hidden, doc.nodes['tools-empty'].hidden], [true, true, false]);

    assert.doesNotThrow(() => renderHome({ getElementById: () => null }, [tool('a')]));
});

// ---- 真的 tools.js ----
// 下面只鎖住現有四個工具；之後在 tools.js 多加一筆工具，這些測試不用跟著改
const CORE_IDS = ['fruit', 'gacha', 'bond', 'gacha-data'];

test('tools.js：果實、抽卡、羈絆是卡片（順序照清單），轉蛋資料庫是資料區塊（三個頁面）', () => {
    const plan = planHome(loadTools());
    assert.deepEqual(ids(plan.cards).filter((id) => CORE_IDS.includes(id)), ['fruit', 'gacha', 'bond']);
    const block = plan.blocks.find((b) => b.tool.id === 'gacha-data');
    assert.ok(block, '轉蛋資料庫要是資料區塊');
    assert.deepEqual(block.pages.map((p) => p.name), ['行事曆', '抽到的角色', '我的角色']);
    assert.deepEqual(block.pages.map((p) => p.url.replace('https://emily4027.github.io/monster-strike-gacha-data/', '')), ['', 'characters.html', 'owned.html']);
});

test('tools.js：每筆都保有各工具選單要用的欄位，網址都是 https', () => {
    const tools = loadTools();
    assert.equal(validTools(tools).length, tools.length);
    for (const t of tools) {
        assert.ok(t.emoji, `${t.id} 缺 emoji`);
        assert.match(t.icon, /^bi-[a-z0-9-]+$/, `${t.id} 的 icon`);
        assert.ok(t.description, `${t.id} 缺 description`);
        assert.equal(validPages(t).length, (t.pages || []).length, `${t.id} 的 pages 有不合格的`);
        for (const p of t.pages || []) assert.match(p.icon, /^bi-[a-z0-9-]+$/, `${t.id}／${p.name} 的 icon`);
    }
    assert.equal(tools.find((t) => t.id === 'gacha-data').parent, 'gacha');   // 選單裡仍縮排在抽卡統計下面
});

test('工具色：theme.css 的 --ms-tool-<id> 淺色值等於 tools.js 的 color，深色值兩處都有', () => {
    const css = read('theme.css');
    const home = read('style.css');
    assert.ok(home.includes('--tool: var(--card-color, var(--ms-accent))'), '未列出的工具使用 tools.js 提供的顏色');
    const tools = loadTools();
    const found = {};
    for (const m of css.matchAll(/--ms-tool-([a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gi)) (found[m[1]] = found[m[1]] || []).push(m[2].toLowerCase());
    for (const id of CORE_IDS) assert.ok(found[id], `theme.css 缺 --ms-tool-${id}`);
    for (const [id, values] of Object.entries(found)) {
        const t = tools.find((x) => x.id === id);
        assert.ok(t, `theme.css 有 --ms-tool-${id}，tools.js 沒有這個工具`);
        assert.equal(values.length, 3, `--ms-tool-${id} 要有淺色、跟隨系統的深色、手動深色三處`);
        assert.equal(values[0], t.color.toLowerCase(), `--ms-tool-${id} 的淺色值要等於 tools.js 的 color`);
        assert.equal(values[1], values[2], `--ms-tool-${id} 的兩個深色值要一樣`);
        assert.ok(home.includes(`.card-${id} { --tool: var(--ms-tool-${id}); }`), `缺 .card-${id}`);
    }
});

// ---- 登入狀態 ----
const CACHED = { isLoggedIn: true, displayName: '快取名', photoURL: 'https://x.test/c.png' };

test('authView：還沒收到回報時照快取顯示', () => {
    assert.deepEqual(authView({ status: 'loading', user: null, cached: CACHED }),
        { loggedIn: true, loginDisabled: false, dot: 'status-online', error: false, text: AUTH_TEXT.in, name: '快取名', photoURL: 'https://x.test/c.png' });
    assert.deepEqual(authView({ status: 'loading', user: null, cached: { isLoggedIn: false, displayName: '', photoURL: '' } }),
        { loggedIn: false, loginDisabled: false, dot: 'status-offline', error: false, text: AUTH_TEXT.out, name: '', photoURL: '' });
    assert.equal(authView({ status: 'loading' }).loggedIn, false);
    assert.equal(authView().loggedIn, false);
});

test('authView：收到回報後以回報為準，快取說已登入也沒用', () => {
    assert.equal(authView({ status: 'ready', user: null, cached: CACHED }).loggedIn, false);
    assert.equal(authView({ status: 'ready', user: null, cached: CACHED }).text, '未登入・僅存本機');
    const view = authView({ status: 'ready', user: { displayName: '', photoURL: '' }, cached: null });
    assert.deepEqual([view.loggedIn, view.name, view.photoURL, view.text, view.dot], [true, '使用者', '', '已登入・資料存雲端', 'status-online']);
});

test('authView：登入服務載入失敗時一律顯示錯誤並停用登入鈕', () => {
    for (const cached of [CACHED, null]) {
        assert.deepEqual(authView({ status: 'failed', user: null, cached }),
            { loggedIn: false, loginDisabled: true, dot: 'is-error', error: true, text: '登入服務暫時無法使用，請重新整理頁面。', name: '', photoURL: '' });
    }
});


function makeStorage(initial = {}) {
    const data = Object.assign({}, initial);
    return {
        data,
        getItem: (k) => (k in data ? data[k] : null),
        setItem: (k, v) => { data[k] = String(v); },
        removeItem: (k) => { delete data[k]; },
    };
}

test('登入快取：寫入顯示用的三個 key 和 uid (晚到的登出要確認是同一個人)，登出清掉', () => {
    const storage = makeStorage();
    assert.deepEqual(readCache(storage), { isLoggedIn: false, displayName: '', photoURL: '', uid: '' });
    writeCache(storage, { displayName: '小明', photoURL: 'https://x.test/a.png', uid: 'u1' });
    assert.deepEqual(storage.data, { ms_toolbox_isLoggedIn: 'true', ms_toolbox_displayName: '小明', ms_toolbox_photoURL: 'https://x.test/a.png', ms_toolbox_uid: 'u1' });
    assert.deepEqual(readCache(storage), { isLoggedIn: true, displayName: '小明', photoURL: 'https://x.test/a.png', uid: 'u1' });
    writeCache(storage, null);
    assert.deepEqual(storage.data, {});
});

test('登入快取：儲存壞掉或被停用時不丟錯', () => {
    const broken = { getItem() { throw new Error('停用'); }, setItem() { throw new Error('停用'); }, removeItem() { throw new Error('停用'); } };
    assert.deepEqual(readCache(broken), { isLoggedIn: false, displayName: '', photoURL: '', uid: '' });
    assert.deepEqual(readCache(null), { isLoggedIn: false, displayName: '', photoURL: '', uid: '' });
    assert.doesNotThrow(() => writeCache(broken, { displayName: 'x' }));
    assert.doesNotThrow(() => writeCache(null, null));
});

test('waitFor（共用檔沒載入時的備用）：成立回傳 true，逾時回傳 false', async () => {
    const start = Date.now();
    assert.equal(await waitFor(() => Date.now() - start > 30, { interval: 5, timeout: 500 }), true);
    assert.equal(await waitFor(() => { throw new Error('還沒好'); }, { interval: 5, timeout: 40 }), false);
});

// ---- 檔案之間要一致的地方 ----
test('index.html：script.js 與 theme.css 要用的元素都在，結構沒走樣', () => {
    const html = read('index.html');
    for (const id of ['cloudStatus', 'statusDot', 'cloudStatusText', 'auth-container', 'google-login-btn', 'user-info', 'user-avatar',
        'user-photo-fallback', 'user-display-name', 'logout-btn', 'card-grid', 'data-blocks', 'tools-empty', 'copyright-year', 'login-note']) {
        assert.equal(html.split(`id="${id}"`).length - 1, 1, `id="${id}" 要剛好一個`);
    }
    assert.match(html, /<body class="ms-page ms-compact home">/);
    assert.match(html, /<header class="ms-header ms-toolhead home-head">/);
    assert.match(html, /<div id="user-info" class="ms-user-chip" style="display: none;">/, '帳號區是 div，登出要按裡面的按鈕');
    assert.match(html, /<div class="ms-float page-tools">\s*<div class="toolbox-menu-wrapper">\s*<button type="button" class="toolbox-main-btn"/, '外觀選單的結構要讓 shared.js 認得');
    assert.match(html, /<div class="toolbox-items-list"><\/div>/);
    const theme = require('../shared/shared.js').buildThemeSwitchHtml();
    assert.deepEqual([...theme.matchAll(/data-theme-value="([a-z]+)"/g)].map((m) => m[1]), ['light', 'dark', 'system']);
    for (const icon of ['sun', 'moon', 'circle-half']) assert.ok(theme.includes(`class="bi bi-${icon}" aria-hidden="true"`));
    assert.doesNotMatch(theme, /\p{Extended_Pictographic}/u);
    for (const id of CORE_IDS) assert.ok(html.includes(`<circle class="logo-${id}"`), `標誌缺 ${id} 那一顆`);
    assert.match(html, /<link rel="icon" href="favicon\.svg" type="image\/svg\+xml">/);
    assert.match(html, /href="https:\/\/github\.com\/emily4027\/monster-strike-toolbox"/);
    assert.doesNotMatch(html, /\p{Extended_Pictographic}/u, '首頁不用 emoji');
    assert.doesNotMatch(html, /ms-has-dock|tool-card-template|privacy-note/);
    const order = ['shared/shared.js', 'tools.js', 'script.js'].map((file) => html.indexOf(`<script src="${file}`));
    assert.ok(order.every((at) => at > 0) && order[0] < order[1] && order[1] < order[2], '載入順序：shared.js → tools.js → script.js');
});

test('版本一致：兩頁的版本＝CHANGELOG 最新版，本地 .css／.js 都帶 ?v=版本，頁尾顯示同一個版本', () => {
    const version = read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)[1];
    for (const file of ['index.html', 'help.html']) {
        const html = read(file);
        assert.ok(html.includes(`<meta name="application-version" content="${version}">`), `${file} 的 application-version 要是 ${version}`);
        const local = [...html.matchAll(/(?:href|src)="(?!https?:|\/\/)([^"?#]+\.(?:css|js))(\?[^"]*)?"/g)];
        assert.ok(local.length >= 2, `${file} 至少載入 theme.css 與 style.css`);
        for (const m of local) assert.equal(m[2], `?v=${version}`, `${file} 的 ${m[1]} 要帶 ?v=${version}`);
    }
    assert.ok(read('index.html').includes(`>v${version}</a>`), '頁尾顯示的版本');
});

test('script.js：不直接依賴共用檔', () => {
    const src = read('script.js');
    assert.doesNotMatch(src, /(?<![.\w])MSShared\b/, '共用檔可能沒載入：一律寫 win.MSShared 並先判斷存在');
    assert.match(src, /win\.MSShared && win\.MSShared\.waitFor/);
});

test('favicon.svg：四顆彈珠的顏色就是四個工具色', () => {
    const svg = read('favicon.svg').toLowerCase();
    const tools = loadTools();
    for (const id of CORE_IDS) {
        const t = tools.find((x) => x.id === id);
        assert.ok(t, `tools.js 缺 ${id}`);
        assert.ok(svg.includes(t.color.toLowerCase()), `favicon.svg 缺 ${id} 的 ${t.color}`);
    }
});

// ---- 真的跑一次開頁流程（假的畫面與 Firebase、模擬時間） ----
function openHome(t, { cache = {}, shared } = {}) {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const nodes = {};
    const node = () => {
        const on = {};
        return { style: {}, hidden: true, className: '', textContent: '', innerHTML: '', classList: { toggle() {} },
            addEventListener(type, fn) { on[type] = fn; }, removeAttribute(name) { delete this[name]; }, fire: (type) => on[type]() };
    };
    const menu = node();
    menu.hidden = false;
    const store = new Map(Object.entries(cache));
    const win = {
        document: { readyState: 'complete', getElementById: (id) => (nodes[id] = nodes[id] || node()), querySelector: () => menu },
        sessionStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
        MS_TOOLS: loadTools(), MSShared: shared, confirm: () => true, alert() {}, signOuts: 0,
    };
    win.signOut = async () => { win.signOuts += 1; win.report(null); };
    vm.runInNewContext(read('script.js'), { window: win, setTimeout: (...args) => setTimeout(...args), Date, URL, console: { warn() {}, error() {} } });
    const pass = async (ms) => {
        for (let i = 0; i < ms; i += 100) { t.mock.timers.tick(100); await Promise.resolve(); await Promise.resolve(); }
    };
    // 登入服務載入完成；還要再呼叫 win.report(user) 才算回報
    const loadSdk = () => { win.onAuthStateChanged = (auth, cb) => { win.report = cb; }; win.firebaseAuth = {}; };
    return { win, nodes, menu, store, pass, loadSdk, text: () => nodes.cloudStatusText.textContent };
}
const CACHED_LOGIN = { ms_toolbox_isLoggedIn: 'true', ms_toolbox_displayName: '範例玩家', ms_toolbox_photoURL: '', ms_toolbox_uid: 'me' };

test('開頁：入口馬上出現，先照快取顯示已登入，Firebase 回報未登入就改回來', async (t) => {
    const home = openHome(t, { cache: CACHED_LOGIN });
    assert.match(home.nodes['card-grid'].innerHTML, /果實分配/);
    assert.equal(home.menu.hidden, true, '沒有 shared.js 時外觀選單收起來');
    assert.equal(home.text(), AUTH_TEXT.in);
    home.loadSdk();
    await home.pass(200);
    home.win.report(null);
    assert.equal(home.text(), AUTH_TEXT.out);
    assert.equal(home.store.size, 0);
    await home.pass(6000);
    assert.equal(home.text(), AUTH_TEXT.out, '回報過就不會再跳逾時');
});

test('開頁：登入服務 5 秒沒載入顯示錯誤，晚到自動恢復', async (t) => {
    const home = openHome(t, { cache: CACHED_LOGIN });
    await home.pass(5200);
    assert.equal(home.text(), AUTH_TEXT.failed);
    assert.equal(home.nodes['google-login-btn'].disabled, true);
    home.loadSdk();
    await home.pass(300);
    home.win.report({ displayName: '範例玩家', photoURL: '' });
    assert.equal(home.text(), AUTH_TEXT.in);
    assert.equal(home.nodes['user-info'].style.display, 'flex');
});

test('開頁：登入服務載入了但一直沒回報，也會顯示錯誤', async (t) => {
    const home = openHome(t, { cache: CACHED_LOGIN });
    home.loadSdk();
    await home.pass(5200);
    assert.equal(home.text(), AUTH_TEXT.failed);
});

const SHARED = require('../shared/shared.js');

test('登入服務還沒好就按登入：先說明在等，好了自動繼續；等到後發現已登入就不再登入', async (t) => {
    for (const user of [null, { displayName: '範例玩家', photoURL: '' }]) {
        const home = openHome(t, { shared: SHARED });
        let popups = 0;
        home.win.GoogleAuthProvider = class { setCustomParameters() {} };
        home.win.signInWithPopup = async () => { popups += 1; };
        home.nodes['google-login-btn'].fire('click');
        home.nodes['google-login-btn'].fire('click');
        assert.equal(home.text(), AUTH_TEXT.waiting);
        await home.pass(1000);
        assert.equal(popups, 0);
        home.loadSdk();
        await home.pass(200);
        home.win.report(user);
        await home.pass(300);
        assert.equal(popups, user ? 0 : 1);
        assert.equal(home.text(), user ? AUTH_TEXT.in : AUTH_TEXT.out);
        t.mock.timers.reset();
    }
});

test('登出：按取消不動作，確定後登出並改成未登入', async (t) => {
    const home = openHome(t, { shared: SHARED });
    home.loadSdk();
    await home.pass(200);
    home.win.report({ displayName: '範例玩家', photoURL: '' });
    home.win.confirm = () => false;
    await home.nodes['logout-btn'].fire('click');
    assert.equal(home.win.signOuts, 0);
    home.win.confirm = () => true;
    home.nodes['logout-btn'].fire('click');
    await home.pass(100);
    assert.equal(home.win.signOuts, 1);
    assert.equal(home.text(), AUTH_TEXT.out);
});

const memory = (entries = {}) => {
    const map = new Map(Object.entries(entries));
    return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), key: (i) => [...map.keys()][i], get length() { return map.size; } };
};
const LEFT = {
    'ms.gacha.migrated': '1', 'ms.gacha.last_uid': 'me', gachaRecords: '[{"id":1}]', 'ms.gacha.sync_base.me': '[]', 'ms.gacha.sync_stamp.me': '{}',
    'ms.gacha.sent.old': '{}', 'gacha_sync_base_v1_old': '[]', bond_last_uid_v1: 'me', bond_tracker_data_v1: '{"accounts":[]}', bond_sync_base_v1_old: '{}',
    'ms.fruit.fruitAssignV4': '這台電腦自己的', 'ms.shared.ownedRoster': '這台電腦自己的',
};

test('在首頁登出：各工具留在這台電腦的帳號資料一起清掉，未登入時自己記的不動', async (t) => {
    const home = openHome(t, { shared: SHARED });
    const local = home.win.localStorage = memory(LEFT);
    const session = home.win.sessionStorage = memory({ gacha_user_cache_v1: '{}', fruit_data_cache_me_default: '{}', 'ms.shared.lateReload': '1' });
    home.loadSdk();
    await home.pass(200);
    home.win.firebaseAuth.currentUser = { uid: 'me' };
    home.win.report({ displayName: '範例玩家', photoURL: '' });
    home.nodes['logout-btn'].fire('click');
    await home.pass(100);
    assert.equal(home.win.signOuts, 1);
    assert.deepEqual([...local.map.keys()], ['ms.gacha.migrated', 'ms.fruit.fruitAssignV4', 'ms.shared.ownedRoster']);
    assert.deepEqual([...session.map.keys()], ['ms.shared.lateReload']);

    const guest = memory({ 'ms.gacha.migrated': '1', gachaRecords: '[{"id":7}]', 'ms.gacha.unsynced': '1', bond_tracker_data_v1: '{"accounts":[]}', bond_unsynced_v1: '1' });
    const before = [...guest.map];
    SHARED.clearSignedOutData(undefined, { localStorage: guest, sessionStorage: memory() });
    assert.deepEqual([...guest.map], before);
});

test('在首頁登出時別的工具還有修改沒上傳：說明並讓使用者選；照樣登出的收起來留給原帳號', async (t) => {
    const home = openHome(t, { shared: SHARED });
    const local = home.win.localStorage = memory({ ...LEFT, 'ms.gacha.unsynced': '1', 'ms.fruit.cloud_draft_p_me_default': '{"uid":"me"}' });
    home.loadSdk();
    await home.pass(200);
    home.win.firebaseAuth.currentUser = { uid: 'me' };
    home.win.report({ displayName: '範例玩家', photoURL: '' });
    const asked = [];
    home.win.confirm = (text) => { asked.push(text); return asked.length > 1; };
    home.nodes['logout-btn'].fire('click');
    await home.pass(100);
    assert.equal(home.win.signOuts, 0);
    assert.match(asked[0], /「抽卡統計、果實分配」還有修改沒存到雲端/);
    home.nodes['logout-btn'].fire('click');
    await home.pass(100);
    assert.deepEqual([home.win.signOuts, asked.length], [1, 2]);
    assert.equal(local.map.has('gachaRecords'), false);
    assert.deepEqual(SHARED.readParked('gacha', 'me', local).map(({ data }) => data), ['[{"id":1}]']);
    assert.deepEqual(SHARED.unsyncedTools(local, 'me'), ['抽卡統計', '果實分配']);
    assert.deepEqual(SHARED.unsyncedTools(local, 'other'), []);
    assert.equal(local.map.has('ms.fruit.cloud_draft_p_me_default'), true);
});

test('index.html：登入服務的 module 有 async，不會拖住首頁', () => {
    assert.match(read('index.html'), /<script type="module" async>/);
});

const LOGGED_IN = { uid: 'me', displayName: '範例玩家', photoURL: '' };
const PENDING = { ...LEFT, 'ms.gacha.unsynced': '1' };

test('確認登出後登入服務一直沒回應：說明還沒登出、帳號照樣顯示、沒上傳的修改不動；晚到就接著登出', async (t) => {
    const home = openHome(t, { cache: CACHED_LOGIN, shared: SHARED });
    const local = home.win.localStorage = memory(LEFT);
    const alerts = [];
    home.win.alert = (text) => alerts.push(text);
    home.loadSdk();
    home.nodes['logout-btn'].fire('click');
    assert.match(home.text(), /還沒登出/);
    await home.pass(6000);
    assert.equal(alerts.length, 1);
    assert.match(alerts[0], /還沒登出/);
    assert.match(home.text(), /還沒登出/);
    assert.equal(home.nodes['user-info'].style.display, 'flex');
    assert.deepEqual([...local.map], Object.entries(LEFT));

    home.nodes['logout-btn'].fire('click');   // 可以再按一次，仍然說明還沒登出
    await home.pass(200);
    assert.equal(alerts.length, 2);

    home.win.firebaseAuth.currentUser = { uid: 'me' };
    home.win.report(LOGGED_IN);
    await home.pass(200);
    assert.equal(home.win.signOuts, 1);
    assert.equal(home.text(), AUTH_TEXT.out);
    assert.equal(local.map.has('gachaRecords'), false);
});

test('確認登出後登入服務始終沒回應：不清這台電腦的資料，也不顯示成未登入', async (t) => {
    const home = openHome(t, { cache: CACHED_LOGIN, shared: SHARED });
    const local = home.win.localStorage = memory(PENDING);
    home.nodes['logout-btn'].fire('click');
    await home.pass(40000);
    assert.equal(home.win.signOuts, 0);
    assert.match(home.text(), /還沒登出/);
    assert.equal(home.nodes['google-login-btn'].style.display, 'none');
    assert.deepEqual([...local.map], Object.entries(PENDING));
});

test('晚到的回報說本來就沒登入：不用再登出，畫面改成未登入', async (t) => {
    const home = openHome(t, { cache: CACHED_LOGIN, shared: SHARED });
    home.loadSdk();
    home.nodes['logout-btn'].fire('click');
    await home.pass(6000);
    home.win.report(null);
    await home.pass(200);
    assert.equal(home.win.signOuts, 0);
    assert.equal(home.text(), AUTH_TEXT.out);
});

test('送出登出後沒有回應：15 秒後說還沒登出，資料不清；之後才登出成功再清', async (t) => {
    const home = openHome(t, { shared: SHARED });
    const local = home.win.localStorage = memory(LEFT);
    const alerts = [];
    home.win.alert = (text) => alerts.push(text);
    home.loadSdk();
    await home.pass(200);
    home.win.report(LOGGED_IN);
    let finish;
    home.win.signOut = () => new Promise((resolve) => { finish = resolve; });
    home.nodes['logout-btn'].fire('click');
    await home.pass(16000);
    assert.match(alerts[0], /還沒登出/);
    assert.equal(home.text(), AUTH_TEXT.in);
    assert.deepEqual([...local.map], Object.entries(LEFT));
    finish();
    home.win.report(null);
    assert.equal(home.text(), AUTH_TEXT.out);
    assert.equal(local.map.has('gachaRecords'), false);
});

test('登出還在等服務時別的分頁換成另一個人登入：不登出那個人，也不清他的資料；認不出是不是同一個人時也不自動登出', async (t) => {
    const { ms_toolbox_uid, ...oldCache } = CACHED_LOGIN;
    for (const [cache, uid, late] of [[CACHED_LOGIN, 'other', true], [CACHED_LOGIN, 'other', false], [oldCache, 'me', true]]) {
        const home = openHome(t, { cache, shared: SHARED });
        const mine = Object.fromEntries(Object.entries(PENDING).map(([key, value]) => [key.replace(/me$/, uid), value === 'me' ? uid : value]));
        const local = home.win.localStorage = memory(mine);
        const alerts = [];
        home.win.alert = (text) => alerts.push(text);
        home.loadSdk();
        home.nodes['logout-btn'].fire('click');
        await home.pass(late ? 6000 : 500);
        alerts.length = 0;
        home.win.firebaseAuth.currentUser = { uid };
        home.win.report({ uid, displayName: '後來的人', photoURL: '' });
        await home.pass(500);
        assert.equal(home.win.signOuts, 0);
        assert.deepEqual([...local.map], Object.entries(mine));
        assert.deepEqual([home.text(), home.nodes['user-display-name'].textContent], [AUTH_TEXT.in, '後來的人']);
        assert.equal(alerts.length, 1);
        assert.match(alerts[0], /還沒登出.*後來的人.*再按一次/);
        home.nodes['logout-btn'].fire('click');   // 再按一次就是要登出現在這個人
        await home.pass(200);
        assert.equal(home.win.signOuts, 1);
        t.mock.timers.reset();
    }
});

test('送出登出後很久才完成，期間已換成另一個人登入：不清他的資料', async () => {
    for (const next of [{ uid: 'me' }, null]) {
        const local = memory(LEFT);
        const window = { localStorage: local, sessionStorage: memory(), addEventListener() {} };
        const document = { readyState: 'loading', addEventListener() {}, documentElement: { dataset: {}, setAttribute() {}, removeAttribute() {} }, querySelector: () => null, getElementById: () => null };
        vm.runInNewContext(read('shared/shared.js'), { window, document, localStorage: local, setTimeout: () => 0, clearTimeout() {}, console, URL });
        const auth = { currentUser: { uid: 'before' } };
        assert.equal(await window.MSShared.signOutOfGoogle({ auth, signOut: async () => { auth.currentUser = next; }, asked: true }), null);
        assert.equal(local.map.has('gachaRecords'), !!next);
    }
});
