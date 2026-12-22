// 一份雲端文件的存檔流程 (瀏覽器：MSSync；Node：require)
// 這裡只管「什麼時候做、同時只做一件、失敗再試、換帳號後作廢」；
// 怎麼讀、怎麼合併、怎麼顯示都在各工具自己的 load / save 裡。
//
// MSSync.create({
//   lockName,                    同一台電腦的分頁輪流存取雲端用的鎖名 (Web Locks)
//   load(ctx),                   讀雲端並套用；套用完成時呼叫 ctx.ready()。沒呼叫就結束＝這次先不套用；失敗就 throw
//   save(ctx),                   把還沒上傳的修改寫上雲端；沒東西要寫就直接結束；失敗就 throw (流程會自動重試)
//   loadFailed(error),           看得見的載入失敗時呼叫一次 (背景重試失敗不會再呼叫)
// }) → { attach(uid), detach(), touch(), flush(), reload(), recheck(), state(), pending(), saving() }
//
// ctx：{ uid, stale(), background, check, ready() }
//   stale()     登出或換帳號了：等待 (await) 之後都要先問，true 就什麼都不要動
//   background  不是使用者正在等的那一次 (自動重試、回到分頁的檢查)：不要打斷正在編輯的人
//   check       已經載入過，只是回來看雲端有沒有變：沒變就直接結束
// state()：off 未登入 / loading 第一次載入中 / failed 讀不到雲端 / ready 已載入。只有 ready 才會存檔。
(function (root) {
    'use strict';

    // 再試也不會好的錯誤 (沒有權限、內容太大)：不自動重試，等使用者又改了或回到分頁才再試一次
    const HOPELESS = new Set(['permission-denied', 'invalid-argument', 'unauthenticated']);

    function create({ lockName, load, save, loadFailed = () => {}, delayMs = 1000, retryMs = [5000, 15000, 30000, 60000],
        recheckMs = 60000, lockWaitMs = 15000, env = globalThis }) {
        let uid = null, epoch = 0, state = 'off';
        let running = null, again = false, pending = false, saving = null;
        let timer = null, step = 0, checkedAt = 0;

        const later = (ms) => { env.clearTimeout(timer); timer = env.setTimeout(syncNow, ms); };
        const retryLater = () => { if (retryMs.length) later(retryMs[Math.min(step++, retryMs.length - 1)]); };

        // 同一台電腦的分頁輪流存取雲端；等太久或瀏覽器不支援就直接做 (雲端寫入仍有版本比對保護)
        async function withLock(task) {
            const locks = lockName && env.navigator && env.navigator.locks;
            if (!locks) return task();
            let started = false;
            try {
                return await locks.request(lockName, { signal: env.AbortSignal.timeout(lockWaitMs) }, () => {
                    started = true;
                    return task();
                });
            } catch (error) {
                if (started) throw error;
                return task();
            }
        }

        // 已載入就存檔，還沒載入就載入。回傳 true＝這次做完了
        async function work(ctx, check) {
            if (state === 'ready' && !check) {
                saving = ctx;
                try { await save(ctx); } finally { if (saving === ctx) saving = null; }
                return true;
            }
            try {
                await load({ ...ctx, check, background: state !== 'loading', ready() { if (!ctx.stale()) state = 'ready'; } });
            } catch (error) {
                if (!ctx.stale() && state === 'loading') {
                    state = 'failed';
                    loadFailed(error);
                }
                throw error;
            }
            return state === 'ready';
        }

        // 同時只做一件；進行中又有人要存，就在結束後再排一次
        function syncNow(check = false) {
            if (!uid) return Promise.resolve();
            if (running) {
                if (!check) again = true;
                return running;
            }
            env.clearTimeout(timer);
            timer = null;
            if (!check) pending = false;
            const my = epoch;
            const ctx = { uid, stale: () => my !== epoch };
            const job = (async () => {
                try {
                    const done = await withLock(() => (ctx.stale() ? false : work(ctx, check)));
                    if (ctx.stale()) return;
                    if (done) {
                        step = 0;
                        checkedAt = env.Date.now();
                    } else retryLater();
                } catch (error) {
                    if (ctx.stale()) return;
                    if (check) console.warn('[sync] 檢查雲端更新失敗，之後再試', error);
                    else if (HOPELESS.has(error?.code)) step = Math.max(step, 1);   // 記成「有失敗在等」，recheck 會馬上試
                    else retryLater();
                }
            })().finally(() => {
                if (running !== job) return;   // 已登出或換帳號：新的那一輪自己管
                running = null;
                if (again) {
                    again = false;
                    if (timer === null) later(delayMs);   // 剛失敗、已排好重試就照那個時間
                }
            });
            running = job;
            return job;
        }

        function reset(nextUid, nextState) {
            epoch++;
            uid = nextUid;
            state = nextState;
            running = saving = null;
            again = pending = false;
            step = checkedAt = 0;
            env.clearTimeout(timer);
            timer = null;
        }

        return {
            // 登入：之前的結果全部作廢，開始第一次載入
            attach(nextUid) { reset(nextUid, 'loading'); return syncNow(); },
            // 登出：進行中的讀寫回來後一律不採用
            detach() { reset(null, 'off'); },
            // 有新的修改：等一下存 (還沒載入完成就不存，載入時工具自己會合併)
            touch() {
                if (state !== 'ready') return;
                pending = true;
                if (running) again = true;
                else later(delayMs);
            },
            // 馬上存，並等它結束。回傳 false＝等待期間已登出或換帳號
            async flush() {
                const my = epoch;
                while (running && my === epoch) await running;
                if (my === epoch && state === 'ready') await syncNow();
                return my === epoch;
            },
            // 使用者要求重新載入 (讀不到雲端之後)
            reload() {
                if (state !== 'failed') return Promise.resolve();
                state = 'loading';
                step = 0;
                return syncNow();
            },
            // 網路恢復、回到分頁：有失敗在等重試就馬上試；否則隔一段時間看一次雲端有沒有變
            recheck() {
                if (!uid || running) return running || Promise.resolve();
                if (step > 0) {
                    step = 0;
                    return syncNow();
                }
                if (state === 'ready' && timer === null && env.Date.now() - checkedAt >= recheckMs) return syncNow(true);
                return Promise.resolve();
            },
            state: () => state,
            pending: () => pending,
            saving: () => !!saving,
        };
    }

    const api = { create };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.MSSync = api;
})(this);
