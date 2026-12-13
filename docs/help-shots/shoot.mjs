// 使用說明截圖：用無頭 Chrome 開本機預覽、寫入匿名範例資料，依 SHOTS 清單截局部畫面（webp）。
// 用法（先在上層 Monster-Strike 資料夾起 jwebserver -p 8001）：
//   node docs/help-shots/shoot.mjs <輸出資料夾> [只截名稱含此字的圖]
// 截完把 webp 複製到各工具的 help/ 資料夾（見 docs/notes/toolbox/2026-12-13-使用說明.md）。
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seed } from './seed.mjs';

const BASE = process.env.HELP_BASE || 'http://127.0.0.1:8001/monster-strike-toolbox/';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const [OUT, ONLY] = process.argv.slice(2);
if (!OUT) { console.error('用法：node shoot.mjs <輸出資料夾> [篩選字]'); process.exit(1); }
// 只對本機預覽寫入範例資料，避免把線上網站或別的來源的資料清掉
if (!['127.0.0.1', 'localhost'].includes(new URL(BASE).hostname)) { console.error('HELP_BASE 只能是本機網址'); process.exit(1); }

// 頁面內小工具：每次換頁前注入
const HELPERS = `
window.__h = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  $: (s) => document.querySelector(s),
  click(s) { const e = document.querySelector(s); if (!e) throw new Error('找不到 ' + s); e.click(); },
  set(s, v) { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); },
  open(s) { const e = document.querySelector(s); if (e) e.open = true; },
};`;

// target 是頁面內的運算式，回傳元素或元素陣列；截取它們合起來的範圍
const SHOTS = [
    // 首頁
    { file: 'help/home-1-tools.webp', url: '', target: `[__h.$('#card-grid')]` },
    { file: 'help/home-2-data.webp', url: '', target: `[__h.$('.card-subtools:not([hidden])').closest('.tool-card')]` },
    { file: 'help/home-3-login.webp', url: '', target: `[__h.$('.main-header')]` },
    { file: 'help/home-4-theme.webp', url: '', keepChrome: true, setup: `document.querySelector('.ms-footer').style.visibility = 'hidden'; __h.click('.toolbox-main-btn'); await __h.sleep(400);`,
      target: `[__h.$('.toolbox-main-btn'), __h.$('.toolbox-items-list')]` },
    // 抽卡統計
    { file: 'gacha/help/gacha-1-edit.webp', url: 'gacha/', target: `[__h.$('.record-actions')]` },
    { file: 'gacha/help/gacha-2-form.webp', url: 'gacha/', setup: `
        __h.click('#mode-toggle-btn'); await __h.sleep(500);
        const ev = __h.$('#event-select'); ev.value = ev.options[1].value; ev.dispatchEvent(new Event('change', { bubbles: true }));
        __h.set('#account-select', '帳號A'); __h.set('#pulls', '30'); await __h.sleep(300);`,
      target: `[__h.$('#date').closest('[class*=col]'), __h.$('#pulls').closest('[class*=col]')]` },
    { file: 'gacha/help/gacha-3-chars.webp', url: 'gacha/', setup: `
        __h.click('#mode-toggle-btn'); await __h.sleep(500); __h.set('#notes', '基度山、三途*2'); await __h.sleep(300);`,
      target: `[__h.$('#notes').closest('[class*=col]'), __h.$('#gacha-form button[type=submit]')]` },
    { file: 'gacha/help/gacha-4-history.webp', url: 'gacha/', maxH: 330, setup: `
        __h.click('#mode-toggle-btn'); await __h.sleep(500);
        const t = __h.$('#history-table').closest('.table-responsive'); t.scrollLeft = t.scrollWidth; await __h.sleep(200);`,
      target: `[__h.$('#history-table-title').closest('.ms-card, .section-card')]` },
    { file: 'gacha/help/gacha-5-filter.webp', url: 'gacha/', target: `[__h.$('#total-pulls-title').closest('.stat-card, .ms-card, .section-card')]` },
    // 果實分配
    { file: 'fruit-assign/help/fruit-1-slot.webp', url: 'fruit-assign/', setup: `__h.open('details.slot-menu'); await __h.sleep(300);`,
      target: `[__h.$('#saveSlotSelect'), __h.$('.slot-actions')]` },
    { file: 'fruit-assign/help/fruit-2-add.webp', url: 'fruit-assign/', setup: `__h.click('[data-mtab=character]'); await __h.sleep(500);`,
      target: `[__h.$('#newCharacter').closest('section')]` },
    { file: 'fruit-assign/help/fruit-3-assign.webp', url: 'fruit-assign/', setup: `__h.click('[data-mtab=assign]'); await __h.sleep(500);`,
      target: `[__h.$('#fruitTableBody > tr')]` },
    { file: 'fruit-assign/help/fruit-4-preset.webp', url: 'fruit-assign/', setup: `
        __h.click('[data-mtab=assign]'); await __h.sleep(400);
        const d = __h.$('#presetCharacter').closest('details'); d.open = true;
        const p = __h.$('#presetCharacter'); p.value = p.options[1].value; p.dispatchEvent(new Event('change', { bubbles: true })); await __h.sleep(300);`,
      target: `[__h.$('#presetCharacter').closest('details')]` },
    { file: 'fruit-assign/help/fruit-5-overview.webp', url: 'fruit-assign/', setup: `
        __h.click('[data-mtab=inventory]'); await __h.sleep(300); __h.click('[data-tab=tab-overview]'); await __h.sleep(900);`,
      target: `[__h.$('#attackFruitsOverview').closest('.inventory-box')]` },
    { file: 'fruit-assign/help/fruit-6-undo.webp', url: 'fruit-assign/', keepChrome: true, setup: `
        __h.click('[data-mtab=assign]'); await __h.sleep(400);
        __h.click('#fruitTableBody input[type=checkbox]'); await __h.sleep(400); window.scrollTo(0, 0);`,
      target: `[__h.$('.history-controls').parentElement]` },
    // 羈絆場次
    { file: 'bond/help/bond-1-account.webp', url: 'bond/', target: `[__h.$('#accountTabs'), __h.$('#accountPanel .account-head')]` },
    { file: 'bond/help/bond-2-roster.webp', url: 'bond/', maxH: 420, target: `[__h.$('#rosterSection')]` },
    { file: 'bond/help/bond-3-card.webp', url: 'bond/', target: `[__h.$('.bond-grid > *')]` },
    { file: 'bond/help/bond-4-play.webp', url: 'bond/', target: `[...document.querySelectorAll('#playSection > div > :is(.roster-head, .play-label, .play-pick, .play-pick-row, .table-responsive)')]` },
    { file: 'bond/help/bond-5-record.webp', url: 'bond/', target: `[__h.$('#playSection .play-plan'), __h.$('#playSection .play-record')]` },
];

// 截局部時不要讓黏頂分頁、底部工具列蓋到內容
const HIDE_CHROME = '.mobile-tabs { position: static !important; } .ms-float { display: none !important; }';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
    const profile = mkdtempSync(join(tmpdir(), 'help-shots-'));
    // 埠號讓 Chrome 自己挑（0），再從這次的暫存設定檔讀 DevToolsActivePort：
    // 確定連到的是剛開的無頭 Chrome，不會連到使用者正在用、開著除錯埠的瀏覽器
    const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
        '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
    try {
        const portFile = join(profile, 'DevToolsActivePort');
        for (let i = 0; i < 75 && !existsSync(portFile); i++) await sleep(200);
        if (chrome.exitCode !== null || !existsSync(portFile)) throw new Error('無頭 Chrome 沒有啟動');
        const port = Number(readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
        let targets;
        for (let i = 0; i < 50 && !targets; i++) {
            targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => null);
            if (!targets) await sleep(200);
        }
        const page = targets?.find((t) => t.type === 'page' && t.url === 'about:blank');
        if (!page) throw new Error('找不到剛開的空白分頁');
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((r) => ws.addEventListener('open', r, { once: true }));
        let seq = 0;
        const pending = new Map();
        const waiters = [];
        ws.addEventListener('message', (e) => {
            const m = JSON.parse(e.data);
            if (m.id && pending.has(m.id)) {
                const { res, rej } = pending.get(m.id); pending.delete(m.id);
                m.error ? rej(new Error(m.error.message)) : res(m.result);
            } else if (m.method) {
                for (const w of [...waiters]) if (w.method === m.method) { waiters.splice(waiters.indexOf(w), 1); w.res(m.params); }
            }
        });
        const send = (method, params = {}) => new Promise((res, rej) => {
            const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
        });
        const once = (method) => new Promise((res) => waiters.push({ method, res }));
        const evaluate = async (expression) => {
            const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
            return r.result.value;
        };
        const goto = async (url) => { const loaded = once('Page.loadEventFired'); await send('Page.navigate', { url }); await loaded; await sleep(1800); };

        await send('Page.enable');
        await send('Runtime.enable');
        await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
        await send('Page.addScriptToEvaluateOnNewDocument', { source: HELPERS });
        await goto(BASE);

        for (const shot of SHOTS) {
            if (ONLY && !shot.file.includes(ONLY)) continue;
            // 每張圖都從同一份範例資料開始（暫存設定檔裡只有範例資料，清掉不影響使用者）
            await evaluate(`localStorage.clear(); sessionStorage.clear(); const s = ${JSON.stringify(seed)}; for (const k in s) localStorage.setItem(k, s[k]); true`);
            await goto(BASE + shot.url);
            if (!shot.keepChrome) await evaluate(`document.head.insertAdjacentHTML('beforeend', '<style>${HIDE_CHROME}</style>'); true`);
            if (shot.setup) await evaluate(`(async () => { ${shot.setup} })()`);
            await evaluate(`document.head.insertAdjacentHTML('beforeend', '<style>#toast-message, .toast, [class*=toast] { display: none !important; }</style>'); true`);
            const rect = await evaluate(`(async () => {
                const els = (${shot.target}).filter(Boolean);
                if (!els.length) throw new Error('找不到截圖目標');
                els[0].scrollIntoView({ block: 'start' }); await __h.sleep(300);
                const rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
                const pad = 8, x = Math.max(0, Math.min(...rs.map((r) => r.left)) - pad), y = Math.min(...rs.map((r) => r.top)) - pad + scrollY;
                const right = Math.min(innerWidth, Math.max(...rs.map((r) => r.right)) + pad), bottom = Math.max(...rs.map((r) => r.bottom)) + pad + scrollY;
                return { x, y: Math.max(0, y), width: right - x, height: bottom - Math.max(0, y) };
            })()`);
            if (shot.maxH) rect.height = Math.min(rect.height, shot.maxH);
            const { data } = await send('Page.captureScreenshot', { format: 'webp', quality: 72, captureBeyondViewport: true, clip: { ...rect, scale: 1 } });
            const path = join(OUT, shot.file);
            mkdirSync(join(path, '..'), { recursive: true });
            writeFileSync(path, Buffer.from(data, 'base64'));
            console.log(`${shot.file}  ${Math.round(rect.width)}×${Math.round(rect.height)}  ${Math.round(data.length * 0.75 / 1024)} KB`);
        }
        ws.close();
    } finally {
        chrome.kill();
        await sleep(500);
        try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome 還沒放開檔案時留給系統清 */ }
    }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
