const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const L = require('../bond.js');
const source = readFileSync(require.resolve('../script.js'), 'utf8');
const html = readFileSync(require.resolve('../index.html'), 'utf8');

// 執行正式畫面和操作，在記憶體取代儲存、時鐘及雲端。
module.exports = function screen(initial, members, saved = {}, colorsFull = false) {
    const day = '2026-11-08';
    saved.bond_play_members_v1 ??= JSON.stringify(members);
    const writes = [];
    class Element {
        constructor(tag) { this.tag = tag; this.children = []; this.style = {}; }
        append(child) { this.children.push(child); }
        replaceChildren(...items) { this.children = items; }
        setAttribute(key, value) { this[key] = ['hidden', 'disabled'].includes(key) ? true : value; }
        addEventListener(name, fn) { this['on' + name] = fn; }
        get label() { return (this.textContent || '') + this.children.map((c) => c instanceof Element ? c.label : c).join(''); }
        find(fn) { return fn(this) ? this : this.children.map((c) => c instanceof Element && c.find(fn)).find(Boolean); }
        contains(el) { return !!this.find((c) => c === el); }
        focus() { document.activeElement = this; }
        scrollIntoView() {}
        click() {
            if (this.disabled || find((e) => e.hidden && e.contains(this))) throw new Error('無法點擊 ' + this.id);
            this.focus();
            this.onclick();
        }
    }
    // 保留頁面容器的父子關係，讓靜態和動態面板都能檢查隱藏祖先。
    const root = new Element('document');
    const stack = [root];
    const markup = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/g, '');
    for (const [, closing, tag, attrs] of markup.matchAll(/<(\/?)(\w+)\b([^>]*)>/g)) {
        if (closing) {
            if (stack.at(-1).tag === tag) stack.pop();
            continue;
        }
        const el = new Element(tag);
        el.id = attrs.match(/\sid="([^"]+)"/)?.[1];
        el.hidden = /\shidden(?:\s|$)/.test(attrs);
        stack.at(-1).append(el);
        if (!['meta', 'link', 'img', 'input', 'br', 'hr'].includes(tag)) stack.push(el);
    }
    const find = (fn) => root.find(fn);
    const get = (id) => id ? find((e) => e.id === id) : undefined;
    const document = {
        getElementById: (id) => get(id) ?? null,
        createElement: (tag) => new Element(tag), createTextNode: String,
    };
    const clock = { now: 1, step: 1000 };   // 每按一下過一秒；測連點時把 step 設成 0
    const context = vm.createContext({
        Date: { now: () => clock.now }, L, document, Node: Element, today: () => day, data: initial,
        store: { get: (key) => saved[key], set(key, value) { writes.push(key); saved[key] = value; } },
        localStorage: { setItem(key, value) { if (colorsFull) throw new Error('空間滿'); writes.push(key); saved[key] = value; } },
        // 存檔流程 (shared/sync-doc.js) 的狀態：測試直接改 syncState / cloudSaving
        syncState: 'off', cloudSaving: false, sync: { state: () => context.syncState, saving: () => context.cloudSaving },
        tabState: { getProblem: () => '' }, cloudProblem: null, pullFromOtherTabs() { context.otherTab?.(); },
        awaitingAuth: false, currentUser: null, currentAccountId: initial.accounts[0]?.id,
        CURRENT_ACCOUNT_KEY: 'current', PLATFORM_ICONS: {},
        showToast(message, type, toast) { Object.assign(context, { message, toast }); },
        commit(mutate) {
            mutate();
            context.data = L.normalizeData(context.data, day).data;
            run('render()');
        },
    });
    const run = (code) => vm.runInContext(code, context);
    const part = (a, b) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)));
    async function startAuth() {
        let callback;
        Object.assign(context, {
            window: { firebaseAuth: {}, onAuthStateChanged(_, fn) { callback = fn; } },
            currentUser: null, awaitingAuth: true,
            USER_CACHE_KEY: 'user', renderAuthUI() {}, updateCloudStatus() {},
            tabState: { getOwner: () => null, isDirty: () => false }, clearLocalCopy(uid) { context.cleared = uid; }, hideLeftover() {}, resetModals() { context.modalsReset = true; },
            sync: { ...context.sync, detach() { context.syncState = 'off'; }, attach() { context.syncState = 'ready'; run('render()'); } },
        });
        await run(part('const waitForFirebase =', 'function fixCurrentAccount()') + '\ninitFirebaseAuth()');
        return callback;
    }
    run(part('const $ =', 'const today =') + part('function h(', '// ---------------- Toast')
        + part('const currentAccount =', 'function loadLocal') + part('function fixCurrentAccount()', 'function changeMyLevel(')
        + '\nrender();');
    return { run, get, find, startAuth, clock, click: (...ids) => ids.forEach((id) => { clock.now += clock.step; get(id).click(); }), context, saved, writes };
};
