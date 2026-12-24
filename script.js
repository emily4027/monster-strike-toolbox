// 工具箱首頁：依 tools.js 產生入口、顯示登入狀態。
// 不碰畫面的函式（排版規則、HTML、登入狀態對照）掛在 window.MSHome，Node 下用 module.exports（tests/home.test.js）。
(function (root) {
    'use strict';

    // =====================================================
    // 入口：tools.js 的清單 → 卡片與資料區塊
    // =====================================================
    const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    function escapeHtml(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
    }

    const ID_RE = /^[a-z0-9-]+$/;
    const ICON_RE = /^bi-[a-z0-9-]+$/;
    const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
    const hasText = (v) => typeof v === 'string' && v.trim() !== '';
    const isHttps = (v) => {
        if (typeof v !== 'string' || !/^https:\/\//.test(v)) return false;
        try { return new URL(v).hostname !== ''; } catch (e) { return false; }
    };

    // 只收 id（小寫英數與 -）、名稱、https 網址都有的工具；id 重複的留第一筆
    function validTools(tools) {
        const seen = new Set();
        return (Array.isArray(tools) ? tools : []).filter((t) => {
            if (!t || typeof t.id !== 'string' || !ID_RE.test(t.id) || seen.has(t.id)) return false;
            if (!hasText(t.name) || !isHttps(t.url)) return false;
            seen.add(t.id);
            return true;
        });
    }

    // 工具底下可以直接打開的頁面：只收有名稱與 https 網址的
    function validPages(tool) {
        return (Array.isArray(tool && tool.pages) ? tool.pages : []).filter((p) => p && hasText(p.name) && isHttps(p.url));
    }

    // 首頁怎麼排（順序都照清單）：
    //   資料區塊 blocks：有 pages 的工具（不管有沒有 parent）
    //   附屬入口 subs  ：沒有 pages、parent 指向另一個「沒有 pages、自己也沒有 parent」的工具 → 掛在那張卡片下緣
    //   主卡片 cards   ：其餘
    function planHome(tools) {
        const valid = validTools(tools);
        const byId = new Map(valid.map((t) => [t.id, t]));
        const pagesOf = new Map(valid.map((t) => [t.id, validPages(t)]));
        const isBlock = (t) => pagesOf.get(t.id).length > 0;
        const isSub = (t) => {
            if (isBlock(t) || !t.parent || t.parent === t.id) return false;
            const parent = byId.get(t.parent);
            return !!parent && !isBlock(parent) && !parent.parent;
        };
        return {
            cards: valid.filter((t) => !isBlock(t) && !isSub(t))
                .map((t) => ({ tool: t, subs: valid.filter((s) => isSub(s) && s.parent === t.id) })),
            blocks: valid.filter(isBlock).map((t) => ({ tool: t, pages: pagesOf.get(t.id) })),
        };
    }

    function iconHtml(item) {
        if (ICON_RE.test(item.icon)) return `<i class="bi ${item.icon}"></i>`;
        return hasText(item.emoji) ? `<span class="tool-emoji">${escapeHtml(item.emoji)}</span>` : '';
    }

    // style.css 沒列到的新工具靠 --card-color 上色；只收 #rgb／#rrggbb，其他寫法不輸出
    function colorAttr(tool) {
        return COLOR_RE.test(tool.color) ? ` style="--card-color: ${tool.color}"` : '';
    }

    // 卡片與資料區塊標題列共用：圖示、名稱（主連結）、說明、箭頭
    function headHtml(tool, headingId) {
        const desc = hasText(tool.description);
        return `<span class="tool-icon" aria-hidden="true">${iconHtml(tool)}</span>`
            + '<div class="tool-text">'
            + `<h3 class="tool-name"${headingId ? ` id="${headingId}"` : ''}>`
            + `<a class="card-main-link" href="${escapeHtml(tool.url)}"${desc ? ` aria-describedby="tool-desc-${tool.id}"` : ''}>${escapeHtml(tool.name)}</a></h3>`
            + (desc ? `<p class="tool-desc" id="tool-desc-${tool.id}">${escapeHtml(tool.description)}</p>` : '')
            + '</div>'
            + '<i class="bi bi-arrow-right tool-go" aria-hidden="true"></i>';
    }

    function buildCardHtml(card) {
        const subs = card.subs || [];
        const subHtml = subs.length
            ? `<div class="card-subtools">${subs.map((s) => `<a class="card-subtool" href="${escapeHtml(s.url)}">${escapeHtml(s.name)}</a>`).join('')}</div>`
            : '';
        return `<li class="tool-card card-${card.tool.id}"${colorAttr(card.tool)}>${headHtml(card.tool)}${subHtml}</li>`;
    }

    function buildBlockHtml(block) {
        const tool = block.tool;
        const items = block.pages.map((p) => `<li><a class="data-page" href="${escapeHtml(p.url)}">`
            + (ICON_RE.test(p.icon) ? `<i class="bi ${p.icon} data-page-icon" aria-hidden="true"></i>` : '<span class="data-page-icon" aria-hidden="true"></span>')
            + `<span class="data-page-text"><span class="data-page-name">${escapeHtml(p.name)}</span>`
            + (hasText(p.description) ? `<span class="data-page-desc">${escapeHtml(p.description)}</span>` : '')
            + '</span><i class="bi bi-arrow-right data-page-go" aria-hidden="true"></i></a></li>').join('');
        return `<section class="data-block card-${tool.id}" aria-labelledby="block-${tool.id}"${colorAttr(tool)}>`
            + `<div class="data-head">${headHtml(tool, `block-${tool.id}`)}</div>`
            + `<ul class="data-pages" role="list">${items}</ul></section>`;
    }

    // 把入口畫進 #card-grid、#data-blocks；一個入口都沒有就顯示 #tools-empty。回傳排版結果
    function renderHome(doc, tools) {
        const plan = planHome(tools);
        const grid = doc.getElementById('card-grid');
        const blocks = doc.getElementById('data-blocks');
        const empty = doc.getElementById('tools-empty');
        if (grid) { grid.innerHTML = plan.cards.map(buildCardHtml).join(''); grid.hidden = !plan.cards.length; }
        if (blocks) { blocks.innerHTML = plan.blocks.map(buildBlockHtml).join(''); blocks.hidden = !plan.blocks.length; }
        if (empty) empty.hidden = plan.cards.length + plan.blocks.length > 0;
        return plan;
    }

    // =====================================================
    // 登入狀態
    // =====================================================
    const AUTH_TEXT = {
        out: '未登入・僅存本機',
        in: '已登入・資料存雲端',
        failed: '登入服務暫時無法使用，請重新整理頁面。',
        waiting: '登入服務載入中，好了會自動繼續…',
        loggingOut: '還沒登出，正在等登入服務回應…',
        notLoggedOut: '還沒登出：登入服務沒有回應',
    };

    // 登入區要顯示成什麼樣子。
    // status：'loading' 還沒收到 Firebase 的回報、'ready' 已回報、'failed' 登入服務載入逾時
    // user  ：Firebase 回報的使用者（ready 才看）
    // cached：sessionStorage 的快取（loading 時先照它顯示，開頁不閃）
    // logout：{ uid 要登出誰，不知道是空字串 }，確認要登出了，但登入服務還沒回應；帳號要照樣顯示，不能看起來像已經登出
    function authView(state) {
        const { status, user, cached, logout } = state || {};
        if (status === 'failed' && logout) {
            return { loggedIn: true, loginDisabled: true, dot: 'is-error', error: true, text: AUTH_TEXT.notLoggedOut, name: cached?.displayName || '使用者', photoURL: cached?.photoURL || '' };
        }
        if (status === 'failed') {
            return { loggedIn: false, loginDisabled: true, dot: 'is-error', error: true, text: AUTH_TEXT.failed, name: '', photoURL: '' };
        }
        const who = status === 'ready' ? user : (cached && cached.isLoggedIn ? cached : null);
        if (who) {
            return { loggedIn: true, loginDisabled: false, dot: 'status-online', error: false, text: AUTH_TEXT.in, name: who.displayName || '使用者', photoURL: who.photoURL || '' };
        }
        return { loggedIn: false, loginDisabled: false, dot: 'status-offline', error: false, text: AUTH_TEXT.out, name: '', photoURL: '' };
    }

    // 登入狀態快取（sessionStorage，關掉分頁就沒了）：下次開頁先照它顯示，Firebase 回報後以回報為準
    const CACHE_KEYS = { flag: 'ms_toolbox_isLoggedIn', name: 'ms_toolbox_displayName', photo: 'ms_toolbox_photoURL', uid: 'ms_toolbox_uid' };   // uid：晚到的登出要確認是同一個人

    function readCache(storage) {
        try {
            return {
                isLoggedIn: storage.getItem(CACHE_KEYS.flag) === 'true',
                displayName: storage.getItem(CACHE_KEYS.name) || '',
                photoURL: storage.getItem(CACHE_KEYS.photo) || '',
                uid: storage.getItem(CACHE_KEYS.uid) || '',
            };
        } catch (e) {
            return { isLoggedIn: false, displayName: '', photoURL: '', uid: '' };
        }
    }

    function writeCache(storage, user) {
        try {
            if (user) {
                storage.setItem(CACHE_KEYS.flag, 'true');
                storage.setItem(CACHE_KEYS.name, user.displayName || '');
                storage.setItem(CACHE_KEYS.photo, user.photoURL || '');
                if (user.uid) storage.setItem(CACHE_KEYS.uid, user.uid); else storage.removeItem(CACHE_KEYS.uid);
            } else {
                Object.values(CACHE_KEYS).forEach((key) => storage.removeItem(key));
            }
        } catch (e) { /* 無痕模式或停用儲存：不快取 */ }
    }

    // 輪詢直到 check() 為真或逾時（共用檔沒載入時的備用，寫法同 shared/shared.js）
    function waitFor(check, { interval = 100, timeout = 5000 } = {}) {
        const safeCheck = () => { try { return !!check(); } catch (e) { return false; } };
        return new Promise((resolve) => {
            const deadline = Date.now() + timeout;
            const tick = () => {
                if (safeCheck()) return resolve(true);
                if (Date.now() >= deadline) return resolve(false);
                setTimeout(tick, interval);
            };
            tick();
        });
    }

    // =====================================================
    // 以下碰畫面，只在瀏覽器執行
    // =====================================================
    function initAuth(win) {
        const doc = win.document;
        const byId = (id) => doc.getElementById(id);
        const el = {
            status: byId('cloudStatus'), dot: byId('statusDot'), text: byId('cloudStatusText'),
            login: byId('google-login-btn'), info: byId('user-info'), name: byId('user-display-name'),
            avatar: byId('user-avatar'), fallback: byId('user-photo-fallback'), logout: byId('logout-btn'),
        };
        if (Object.values(el).some((node) => !node)) return;   // 頁面結構對不上（例如瀏覽器還留著舊版 HTML）：不動登入區

        let storage = null;
        try { storage = win.sessionStorage; } catch (e) { /* 儲存被停用 */ }
        const state = { status: 'loading', user: null, cached: readCache(storage) };
        const wait = (win.MSShared && win.MSShared.waitFor) || waitFor;

        // 頭像：沒有照片網址或照片載入失敗時，改顯示預設的人像圖示
        function setAvatar(photoURL) {
            if (photoURL) el.avatar.src = photoURL; else el.avatar.removeAttribute('src');
            el.avatar.hidden = !photoURL;
            el.fallback.hidden = !!photoURL;
        }
        el.avatar.addEventListener('error', () => setAvatar(''));

        function render() {
            const view = authView(state);
            el.name.textContent = view.name;
            setAvatar(view.photoURL);
            el.login.disabled = view.loginDisabled;
            el.login.style.display = view.loggedIn ? 'none' : 'inline-flex';
            el.info.style.display = view.loggedIn ? 'flex' : 'none';   // theme.css 靠 style 裡的 flex 判斷「已登入」，不要改成 class
            el.dot.className = `status-dot ms-dot ${view.dot}`;
            el.status.classList.toggle('is-error', view.error);
            el.text.textContent = view.text;
            el.status.hidden = false;
        }
        render();

        // 登入服務還在載入時按下去：先說明在等，收到第一次回報後自動繼續（載入失敗會改顯示錯誤）
        let waiting = false;
        async function whenReady(wantUser, action) {
            if (waiting) return;
            if (state.status !== 'ready') {
                waiting = true;
                state.logout = wantUser ? { uid: state.cached.uid } : null;
                el.text.textContent = wantUser ? AUTH_TEXT.loggingOut : AUTH_TEXT.waiting;
                const ready = await wait(() => state.status !== 'loading', { interval: 100, timeout: 35000 });
                waiting = false;
                if (!ready || state.status !== 'ready') {
                    if (!wantUser) return;
                    render();
                    win.alert('還沒登出：登入服務沒有回應，你的帳號仍是登入狀態，資料沒有更動。\n\n'
                        + (state.logout.uid ? '這一頁先不要關，連上後會自動登出；也可以重新整理後再按一次「登出」。' : '請稍後或重新整理後再按一次「登出」。')
                        + '用共用電腦時，請確認畫面顯示「未登入」再離開。');
                    return;
                }
            }
            const target = state.logout;   // 等到現在才連上的登出
            state.logout = null;
            if (target && state.user && (!target.uid || target.uid !== state.user.uid)) {
                render();
                win.alert(`還沒登出：現在登入的是「${state.user.displayName || '使用者'}」，和剛才要登出的不一定是同一個帳號。確定要登出，請再按一次「登出」。`);
                return;
            }
            if (!action) { win.alert('頁面沒有載入完整，請重新整理後再試一次。'); return; }
            if (!!state.user !== wantUser) return;   // 等到後發現本來就登入（或已登出），不用再做
            const message = await action({
                auth: win.firebaseAuth, GoogleAuthProvider: win.GoogleAuthProvider,
                signInWithPopup: win.signInWithPopup, signOut: win.signOut,
            });   // 成功後畫面由下面的 onAuthStateChanged 更新
            if (message) win.alert(message);
        }
        const shared = win.MSShared;
        el.login.addEventListener('click', () => whenReady(false, shared?.signInWithGoogle));
        el.logout.addEventListener('click', () => {
            const uid = win.firebaseAuth?.currentUser?.uid;   // 還在確認登入狀態時是空的：登出那一步再問
            const note = shared?.unsyncedNote?.(uid, undefined, win);
            if (win.confirm('登出後，其他工具也會一起登出。確定要登出嗎？' + (note ? `\n\n${note}` : ''))) {
                logOut(!!uid);
            }
        });
        function logOut(asked = false) {
            return whenReady(true, shared && ((sdk) => shared.signOutOfGoogle({ ...sdk, asked })));
        }

        // Firebase 的回報才是準的：快取說已登入但其實過期了，這裡會改回未登入
        function listen() {
            win.onAuthStateChanged(win.firebaseAuth, (user) => {
                state.status = 'ready';
                state.user = user ? { uid: user.uid || '', displayName: user.displayName || '', photoURL: user.photoURL || '' } : null;
                writeCache(storage, state.user);
                if (!user) shared?.clearSignedOutData?.(undefined, win);   // 在別的頁面登出，或登入失效
                render();
                if (state.logout && !waiting) logOut();   // 之前確認過要登出，等到現在才連上
            });
        }

        // index.html 的 module script 把 firebaseAuth 掛到 window 的時間不固定：每 100ms 看一次，最多等 35 秒
        wait(() => win.firebaseAuth, { interval: 100, timeout: 35000 }).then((loaded) => { if (loaded) listen(); });

        // 5 秒內沒收到第一次回報（沒載入，或載入了但沒回應）就顯示錯誤；之後回報晚到會自動恢復
        wait(() => state.status === 'ready', { interval: 100, timeout: 5000 }).then((ready) => {
            if (ready) return;
            console.warn('登入服務逾時');
            state.status = 'failed';
            render();
        });
    }

    function boot(win) {
        const doc = win.document;
        renderHome(doc, win.MS_TOOLS);

        // 頁尾年份：2025 起算，自動帶到今年
        const year = doc.getElementById('copyright-year');
        const thisYear = new Date().getFullYear();
        if (year && thisYear > 2025) year.textContent = `2025–${thisYear}`;

        // 共用檔 shared/shared.js 沒載入時外觀選單打不開，整顆收起來（畫面仍照先前存的外觀或系統設定）
        if (!win.MSShared) {
            const menu = doc.querySelector('.page-tools');
            if (menu) menu.hidden = true;
        }

        initAuth(win);
    }

    const api = {
        escapeHtml, validTools, validPages, planHome, buildCardHtml, buildBlockHtml, renderHome,
        AUTH_TEXT, authView, readCache, writeCache, waitFor,
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) {
        root.MSHome = api;
        if (root.document) {
            const start = () => boot(root);
            if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start);
            else start();
        }
    }
})(typeof window !== 'undefined' ? window : undefined);
