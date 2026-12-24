const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

const load = () => import('../shared/app-check.js');
const settle = () => new Promise((resolve) => setImmediate(resolve));

async function setup(options = {}) {
    const module = await load();
    const calls = [];
    const auth = { currentUser: null };
    let listener;
    let loads = 0;
    class ReCaptchaEnterpriseProvider {
        constructor(key) { this.key = key; }
        getToken() { return options.getToken ? options.getToken() : Promise.resolve({ token: 'ok' }); }
    }
    module.startAfterLogin({
        app: 'app', auth, siteKey: 'key', hostname: module.SITE_HOST,
        onAuthStateChanged: (_, callback) => { listener = callback; },
        loadSdk: async () => {
            loads++;
            if (options.sdkBlocked) throw new Error('被擋');
            return { ReCaptchaEnterpriseProvider, initializeAppCheck: (app, config) => { calls.push({ app, config }); if (options.broken) throw new Error('壞了'); } };
        },
        ...options.input
    });
    const emit = async (user) => { auth.currentUser = user; listener?.(user); await settle(); };
    return { calls, emit, listening: () => !!listener, loads: () => loads };
}

test('App Check：登入後才啟用，換帳號、登出再登入也只啟用一次', async () => {
    const run = await setup();
    await run.emit(null);
    assert.equal(run.calls.length, 0);
    for (const user of [{ uid: 'a' }, { uid: 'b' }, null, { uid: 'c' }]) await run.emit(user);
    assert.equal(run.calls.length, 1);
    const { config } = run.calls[0];
    assert.equal(config.isTokenAutoRefreshEnabled, false);
    assert.equal(config.provider.key, 'key');
    assert.deepEqual(await config.provider.getToken(), { token: 'ok' });
});

test('App Check：登出後不取得證明，登入視窗才不會多等', async () => {
    let asked = 0;
    const run = await setup({ getToken: () => { asked++; return new Promise(() => {}); } });
    await run.emit({ uid: 'a' });
    await run.emit(null);
    await assert.rejects(run.calls[0].config.provider.getToken(), /還沒登入/);
    assert.equal(asked, 0);
});

test('App Check：沒填金鑰、本機預覽或別的網站都不啟用，也不下載 SDK', async () => {
    for (const input of [{ siteKey: '' }, { hostname: '127.0.0.1' }]) {
        const run = await setup({ input });
        assert.equal(run.listening(), false);
        assert.equal(run.loads(), 0);
    }
});

test('App Check：SDK 被擋或啟用失敗只留警告，不影響登入流程', async (t) => {
    const warn = t.mock.method(console, 'warn', () => {});
    const broken = await setup({ broken: true });
    await broken.emit({ uid: 'a' });
    assert.equal(broken.calls.length, 1);
    assert.equal(warn.mock.callCount(), 1);
    const blocked = await setup({ sdkBlocked: true });
    await blocked.emit({ uid: 'a' });
    assert.ok(warn.mock.callCount() > 1);
});

test('App Check：交給 SDK 的 provider 有等待上限；逾時後立刻放行，結束後恢復', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { MAX_WAIT_MS } = await load();
    const waiting = [];
    const run = await setup({ getToken: () => new Promise((resolve, reject) => waiting.push({ resolve, reject })) });
    await run.emit({ uid: 'a' });
    const { provider } = run.calls[0].config;
    const both = Promise.allSettled([provider.getToken(), provider.getToken()]);
    await settle();
    t.mock.timers.tick(MAX_WAIT_MS);
    assert.deepEqual((await both).map((r) => r.status), ['rejected', 'rejected']);
    await assert.rejects(provider.getToken(), /還沒有回應/);
    assert.equal(waiting.length, 1, '同時要只問一次');
    waiting[0].reject(new Error('晚到的失敗'));
    await settle();
    const next = provider.getToken();
    await settle();
    waiting[1].resolve({ token: 'new' });
    assert.deepEqual(await next, { token: 'new' });
});

test('App Check：取得失敗（含同步丟錯）會變成拒絕，下次重試', async () => {
    const { limitWait } = await load();
    let count = 0;
    const provider = limitWait({ getToken: () => { if (++count === 1) throw new Error('拒絕'); return Promise.resolve({ token: 'ok' }); } });
    await assert.rejects(provider.getToken(), /拒絕/);
    assert.deepEqual(await provider.getToken(), { token: 'ok' });
});

test('App Check：不能是共用登入檔的必要檔案', () => {
    const source = readFileSync(require.resolve('../shared/firebase.js'), 'utf8');
    assert.doesNotMatch(source, /^import .*app-check/m);
    assert.match(source, /import\('\.\/app-check\.js'\)/);
});
