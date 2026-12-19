// 整頁截圖（改前改後對照用）。環境變數：SHOT_W 寬度、SHOT_THEME light|dark、SHOT_MODE in|out|open|edit|long、HELP_BASE 網址
// 用法（先在上層 Monster-Strike 資料夾起 jwebserver -p 8001）：
//   node docs/help-shots/full.mjs <輸出資料夾> [只截名稱含此字的圖]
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
const FAKE = (name, status, title) => `
 document.getElementById('google-login-btn').style.display='none';
 const u=document.getElementById('user-info'); u.style.display='flex'; u.hidden=false;
 document.getElementById('user-avatar').src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="#f4b6c8"/></svg>');
 document.getElementById('user-display-name').textContent=${JSON.stringify(name)};
 const c=document.getElementById('cloudStatus'); c.style.display='';
 document.getElementById('cloudStatusText').textContent=${JSON.stringify(status)};
 c.querySelector('.status-dot, .ms-dot').className='status-dot status-online';
 ${title ? `document.querySelector('.ms-title').textContent=${JSON.stringify(title)};` : ''}
 await __h.sleep(300);`;
const W = Number(process.env.SHOT_W || 1440);
const THEME = process.env.SHOT_THEME || 'light';
const MODE = process.env.SHOT_MODE || 'in'; // in=登入後 out=未登入 open=登入後且展開存檔與備份
const SFX = `-${W}-${THEME}${MODE === 'in' ? '' : '-' + MODE}.webp`;
const PRE = `document.documentElement.dataset.theme=${JSON.stringify(THEME)};`;
const OUTSET = PRE + `document.getElementById('user-info').style.display='none'; const b=document.getElementById('google-login-btn'); b.style.display='inline-flex'; b.hidden=false; await __h.sleep(300);`;
const mk = (name0, status0, title0) => { const L = MODE === 'long'; return mk0(L ? '超級長的使用者名稱範例 Example' : name0, L ? '儲存失敗，且這台裝置也無法保留修改，請先「下載備份」保存資料' : status0, L && title0 ? '超級無敵長的存檔名稱測試的果實分配' : title0); };
const mk0 = (name, status, title) => MODE === 'out' ? OUTSET : PRE + FAKE(name, status, title) + (MODE === 'open' ? `document.querySelectorAll('.slot-menu').forEach(d=>d.open=true); await __h.sleep(200);` : '') + (MODE === 'edit' ? `document.getElementById('mode-toggle-btn')?.click(); await __h.sleep(600); document.querySelectorAll('.toast,#toast-message').forEach(e=>e.remove());` : '');
const SHOTS = [
  { file: 'home'+SFX, url: '', keepChrome: true, setup: PRE + 'await __h.sleep(300);', target: `[document.body]` },
  { file: 'gacha'+SFX, url: 'gacha/', keepChrome: true, setup: mk('範例玩家','雲端就緒 (已載入)'), target: `[document.body]` },
  { file: 'fruit'+SFX, url: 'fruit-assign/', keepChrome: true, setup: mk('範例玩家','已載入: 範例存檔','範例存檔'), target: `[document.body]` },
  { file: 'bond'+SFX, url: 'bond/', keepChrome: true, setup: PRE + FAKE('範例玩家','雲端就緒 (已載入)'), target: `[document.body]` },
  { file: 'data-calendar'+SFX, url: '../monster-strike-gacha-data/', keepChrome: true, setup: PRE + 'await __h.sleep(1500);', target: `[document.body]` },
  { file: 'data-characters'+SFX, url: '../monster-strike-gacha-data/characters.html', keepChrome: true, setup: PRE + 'await __h.sleep(1500);', target: `[document.body]` },
  { file: 'data-owned'+SFX, url: '../monster-strike-gacha-data/owned.html', keepChrome: true, setup: PRE + 'await __h.sleep(1500);', target: `[document.body]` },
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
        await send('Emulation.setDeviceMetricsOverride', { width: W, height: 900, deviceScaleFactor: W < 600 ? 2 : 1, mobile: W < 600 });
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
                scrollTo(0,0); await __h.sleep(300);
                const rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
                const pad = 8, x = 0, y = Math.min(...rs.map((r) => r.top)) - pad + scrollY;
                const right = innerWidth, bottom = Math.max(...rs.map((r) => r.bottom)) + pad + scrollY;
                return { x, y: Math.max(0, y), width: right - x, height: bottom - Math.max(0, y) };
            })()`);
            rect.height = Math.min(rect.height, Number(process.env.SHOT_MAXH || 2600));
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
