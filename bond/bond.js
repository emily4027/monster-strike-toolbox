// =====================================================
// 羈絆計算與資料處理 (純函式，不碰 DOM / Firebase)
// 瀏覽器：window.BondLogic；Node (測試)：require('./bond.js')
// =====================================================
(function (root) {
    'use strict';

    // ---------------- 設定常數 ----------------

    // 跑滿一次羈絆條需要的體力 (依等級差，原表為大約值)。maxDiff 是這一格的等級差上限 (含)。
    const STAMINA_TABLE = [
        { maxDiff: 25, stamina: 215 },
        { maxDiff: 50, stamina: 175 },
        { maxDiff: 75, stamina: 150 },
        { maxDiff: 100, stamina: 125 },
        { maxDiff: 150, stamina: 115 },
        { maxDiff: 200, stamina: 100 },
        { maxDiff: 300, stamina: 75 },
        { maxDiff: Infinity, stamina: 50 },
    ];

    // 每輪 20 次的獎勵；orbTicket 標記寶珠交換券 (「還差幾天」依這個標記計算)
    const REWARDS = [
        { name: '紅億經驗龜 x3體' },
        { name: '藍億經驗龜 x3體' },
        { name: '獸神龍・紅 x1體' },
        { name: '綠億經驗龜 x3體' },
        { name: '體力罐 x1個' },
        { name: '光億經驗龜 x3體' },
        { name: '獸神龍・蒼 x1體' },
        { name: '億經驗龜 x3體' },
        { name: '紅億經驗龜 x3體' },
        { name: '寶珠交換券 x1張', orbTicket: true },
        { name: '獸神龍・碧 x1體' },
        { name: '藍億經驗龜 x3體' },
        { name: '綠億經驗龜 x3體' },
        { name: '獸神龍・光 x1體' },
        { name: '降神玉 x1個' },
        { name: '光億經驗龜 x3體' },
        { name: '億經驗龜 x3體' },
        { name: '獸神龍・闇 x1體' },
        { name: '綠億經驗龜 x3體' },
        { name: '寶珠交換券 x1張', orbTicket: true },
    ];
    const CYCLE_LENGTH = REWARDS.length;

    // 「今天」一律用台灣時間 (UTC+8) 判斷，不看裝置時區；每天 DAY_RESET_HOUR 點換日
    const TIMEZONE_OFFSET_HOURS = 8;
    const DAY_RESET_HOUR = 0;

    const DEFAULT_STAMINA_PER_GAME = 60;
    const MAX_BONDS_PER_ACCOUNT = 3;
    const LEVEL_MIN = 1;
    const LEVEL_MAX = 9999;
    const STAMINA_PER_GAME_MAX = 999;
    const SOCIAL_PLATFORMS = ['LINE', 'Discord', 'Facebook', 'Instagram', '其他'];

    // ---------------- 日期 ----------------

    const HOUR_MS = 3600 * 1000;

    // 遊戲日 (YYYY-MM-DD)。所有「今天」的判斷都要經過這個函式
    function getGameDate(now = Date.now()) {
        const ms = now instanceof Date ? now.getTime() : now;
        return new Date(ms + (TIMEZONE_OFFSET_HOURS - DAY_RESET_HOUR) * HOUR_MS).toISOString().slice(0, 10);
    }

    function addDays(dateStr, days) {
        const d = new Date(dateStr + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
    }

    // ---------------- 數字驗證 ----------------

    // 正整數字串 → 數字；不合法回傳 null
    function parseIntInRange(value, min, max) {
        const s = String(value === undefined || value === null ? '' : value).trim();
        if (!/^\d+$/.test(s)) return null;
        const n = Number(s);
        return n >= min && n <= max ? n : null;
    }
    const parseLevel = (v) => parseIntInRange(v, LEVEL_MIN, LEVEL_MAX);
    const parseStaminaPerGame = (v) => parseIntInRange(v, 1, STAMINA_PER_GAME_MAX);

    // ---------------- 場數計算 ----------------

    const levelDiff = (myLevel, partnerLevel) => Math.abs(myLevel - partnerLevel);
    const bracketIndexFor = (diff) => STAMINA_TABLE.findIndex((row) => diff <= row.maxDiff);
    const staminaForDiff = (diff) => STAMINA_TABLE[bracketIndexFor(diff)].stamina;

    const staminaPerGameFor = (bond, settings) =>
        (Number.isInteger(bond.staminaPerGame) && bond.staminaPerGame > 0)
            ? bond.staminaPerGame
            : (settings && settings.staminaPerGame) || DEFAULT_STAMINA_PER_GAME;

    const estimateGames = (stamina, staminaPerGame) => Math.max(1, Math.ceil(stamina / staminaPerGame));

    // 修正過的場數只在「等級差同一格、每場體力相同」時有效
    function overrideBasisFor(bond, myLevel, settings) {
        return {
            bracketIndex: bracketIndexFor(levelDiff(myLevel, bond.partnerLevel)),
            staminaPerGame: staminaPerGameFor(bond, settings),
        };
    }
    function isOverrideValid(bond, myLevel, settings) {
        if (!Number.isInteger(bond.gamesOverride) || bond.gamesOverride < 1 || !bond.overrideBasis) return false;
        const now = overrideBasisFor(bond, myLevel, settings);
        return bond.overrideBasis.bracketIndex === now.bracketIndex
            && bond.overrideBasis.staminaPerGame === now.staminaPerGame;
    }

    // 跑滿一次需要幾場，以及計算用的中間值
    function gameLimit(bond, myLevel, settings) {
        const diff = levelDiff(myLevel, bond.partnerLevel);
        const bracketIndex = bracketIndexFor(diff);
        const stamina = STAMINA_TABLE[bracketIndex].stamina;
        const staminaPerGame = staminaPerGameFor(bond, settings);
        const estimate = estimateGames(stamina, staminaPerGame);
        const overridden = isOverrideValid(bond, myLevel, settings);
        return { diff, bracketIndex, stamina, staminaPerGame, estimate, overridden, limit: overridden ? bond.gamesOverride : estimate };
    }

    const isCompletedToday = (bond, today) => bond.lastCompletedDate === today;

    // 今天還差幾場、大約幾體
    function todayStatus(bond, myLevel, settings, today) {
        const info = gameLimit(bond, myLevel, settings);
        const completedToday = isCompletedToday(bond, today);
        const played = bond.gamesPlayed || 0;
        // 等級或體力改變讓上限低於已打場數時，還沒達成就至少差 1 場 (下一場自動算滿)，不會卡在「還差 0 場」
        const remainingGames = completedToday ? 0 : Math.max(1, info.limit - played);
        const remainingStamina = completedToday ? 0 : info.overridden
            ? remainingGames * info.staminaPerGame
            : played >= info.limit ? info.staminaPerGame : Math.max(0, info.stamina - played * info.staminaPerGame);
        return { ...info, completedToday, played, remainingGames, remainingStamina };
    }

    // ---------------- 達成次數與獎勵 ----------------

    // 第 n 次 (1–20) 的獎勵
    const rewardFor = (n) => REWARDS[n - 1];

    // 寶珠交換券還差幾次 / 幾天
    function ticketInfo(cycleCount, completedToday) {
        const next = cycleCount + 1;
        let ticketNo = null;
        for (let n = next; n <= CYCLE_LENGTH; n++) if (REWARDS[n - 1].orbTicket) { ticketNo = n; break; }
        if (ticketNo === null) {   // 本輪後面沒有券：下一輪的第一張
            const first = REWARDS.findIndex((r) => r.orbTicket) + 1;
            ticketNo = CYCLE_LENGTH + first;
        }
        const remaining = ticketNo - cycleCount;
        return {
            ticketNo: ((ticketNo - 1) % CYCLE_LENGTH) + 1,
            remaining,                                  // 還要達成幾次 (= 還差幾天)
            days: remaining,
            includesToday: !completedToday,             // 今天還沒達成：天數含今天
            todayGetsTicket: !completedToday && remaining === 1,
            tomorrowGetsTicket: completedToday && remaining === 1,
        };
    }

    const cloneBond = (b) => JSON.parse(JSON.stringify(b));

    // 達成一次：次數 +1 (第 20 次後回到 0)、羈絆條歸 0
    function applyCompletion(bond, today, auto) {
        const b = cloneBond(bond);
        const number = b.cycleCount + 1;
        b.lastCompletion = {
            date: today,
            auto: !!auto,
            gamesAtCompletion: b.gamesPlayed || 0,
            prevCycleCount: b.cycleCount,
            prevTotalCycles: b.totalCycles,
            prevLastCompletedDate: b.lastCompletedDate || null,
            prevGamesOverride: Number.isInteger(b.gamesOverride) ? b.gamesOverride : null,
            prevOverrideBasis: b.overrideBasis || null,
        };
        b.cycleCount = number >= CYCLE_LENGTH ? 0 : number;
        if (number >= CYCLE_LENGTH) b.totalCycles = (b.totalCycles || 0) + 1;
        b.lastCompletedDate = today;
        b.gamesPlayed = 0;
        return { bond: b, number, reward: rewardFor(number) };
    }

    // 打完一場：場數 +1，到達上限就自動達成
    function addGame(bond, myLevel, settings, today) {
        if (isCompletedToday(bond, today)) return { bond, completion: null, blocked: true };
        const b = cloneBond(bond);
        b.gamesPlayed = (b.gamesPlayed || 0) + 1;
        const { limit } = gameLimit(b, myLevel, settings);
        if (b.gamesPlayed >= limit) {
            const c = applyCompletion(b, today, true);
            return { bond: c.bond, completion: { number: c.number, reward: c.reward } };
        }
        return { bond: b, completion: null };
    }

    // 按錯「＋1 場」時減回來
    function removeGame(bond) {
        const b = cloneBond(bond);
        b.gamesPlayed = Math.max(0, (b.gamesPlayed || 0) - 1);
        return b;
    }

    function setOverride(b, games, myLevel, settings) {
        b.gamesOverride = games;
        b.overrideBasis = overrideBasisFor(b, myLevel, settings);
    }

    // 「已經羈完」：比估計的早跑滿 → 立刻達成，上限改成目前的場數
    function markFull(bond, myLevel, settings, today) {
        if (isCompletedToday(bond, today)) return { bond, completion: null, blocked: true };
        const b = cloneBond(bond);
        const played = b.gamesPlayed || 0;
        const c = applyCompletion(b, today, false);
        if (played >= 1) setOverride(c.bond, played, myLevel, settings);
        return { bond: c.bond, completion: { number: c.number, reward: c.reward }, newLimit: played >= 1 ? played : null };
    }

    const canUndoCompletion = (bond, today) =>
        !!bond.lastCompletion && bond.lastCompletion.date === today && bond.lastCompletedDate === today;

    // 「還沒羈完」：撤銷今天這次達成。自動達成的，上限改成「達成時的場數 + 1」；
    //   自己按「已經羈完」達成的 (誤按)，上限還原成按之前的，newLimit 為 null
    function notFullYet(bond, myLevel, settings, today) {
        if (!canUndoCompletion(bond, today)) return { bond, undone: false };
        const b = cloneBond(bond);
        const lc = b.lastCompletion;
        b.cycleCount = lc.prevCycleCount;
        b.totalCycles = lc.prevTotalCycles;
        b.lastCompletedDate = lc.prevLastCompletedDate;
        b.gamesPlayed = lc.gamesAtCompletion;
        b.gamesOverride = lc.prevGamesOverride;
        b.overrideBasis = lc.prevOverrideBasis;
        delete b.lastCompletion;
        if (!lc.auto) return { bond: b, undone: true, newLimit: null };
        const newLimit = Math.max(lc.gamesAtCompletion, 0) + 1;
        setOverride(b, newLimit, myLevel, settings);
        return { bond: b, undone: true, newLimit };
    }

    // 等級或每場體力改變後：修正值失效就清掉
    function reconcileOverride(bond, myLevel, settings) {
        if (bond.gamesOverride == null) return { bond, cleared: false };
        if (isOverrideValid(bond, myLevel, settings)) return { bond, cleared: false };
        const b = cloneBond(bond);
        b.gamesOverride = null;
        b.overrideBasis = null;
        return { bond: b, cleared: true };
    }

    // 「修改次數」：直接設定次數、今天是否已達成、目前場數、上限 (null = 用估算)
    function setCounts(bond, { cycleCount, completedToday, gamesPlayed, limit }, myLevel, settings, today) {
        const b = cloneBond(bond);
        b.cycleCount = cycleCount;
        b.gamesPlayed = completedToday ? 0 : gamesPlayed;   // 達成後羈絆條歸 0，和 applyCompletion 一致
        if (completedToday) b.lastCompletedDate = today;
        else if (b.lastCompletedDate === today) b.lastCompletedDate = null;
        delete b.lastCompletion;
        if (limit == null) { b.gamesOverride = null; b.overrideBasis = null; }
        else setOverride(b, limit, myLevel, settings);
        return b;
    }

    // ---------------- 建立 / 結束 / 找回 ----------------

    function newId(prefix) {
        return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function makeAccount({ name, level }, now = Date.now()) {
        return { id: newId('acc_'), name, level, createdAt: now, bonds: [], history: [] };
    }

    // 隊友名單裡的其他玩家：以社群帳號為主，底下可以有好幾個遊戲帳號 (members)
    //   羈絆算在「我的帳號 × 他的某個遊戲帳號」，bond.partnerPlayerId 存的是遊戲帳號的 id
    function makeMember({ name, level }, now = Date.now()) {
        return { id: newId('p_'), name, level, createdAt: now };
    }

    function makePlayer({ social, note, members }, now = Date.now()) {
        return {
            id: newId('person_'),
            social: social || { platform: 'LINE', customPlatform: '', handle: '' },
            note: note || '',
            createdAt: now,
            members: (members || []).map((m, i) => (m.id ? m : makeMember(m, now + i))),
        };
    }

    // 玩家顯示的名稱：社群帳號名稱，沒填就用第一個遊戲帳號
    const playerName = (p) => (p.social && p.social.handle) || (p.members[0] && p.members[0].name) || '未命名';

    // 名單裡所有遊戲帳號：[{ player, member }]
    const rosterMembers = (roster) => (roster || []).flatMap((player) => player.members.map((member) => ({ player, member })));
    const findMember = (roster, memberId) => rosterMembers(roster).find((x) => x.member.id === memberId) || null;

    // 同一個社群帳號 (平台 + 帳號名稱都有填且相同) = 同一位玩家
    const socialKey = (social) => (social && social.handle ? [social.platform, social.platform === '其他' ? social.customPlatform : '', social.handle.trim().toLowerCase()].join('|') : null);

    // 舊資料轉換用：同名同社群帳號 → 同一個固定 id (兩台裝置各自轉換也會得到同一筆)
    function legacyPlayerId(name, social) {
        const s = [name, social && social.platform, social && social.customPlatform, social && social.handle].map((x) => x || '').join('|');
        let h = 5381;
        for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
        return 'p_legacy_' + h.toString(36);
    }

    // 隊友是誰：{ type: 'account' | 'player', id }
    const partnerRefOf = (b) => (b.partnerAccountId ? { type: 'account', id: b.partnerAccountId }
        : b.partnerPlayerId ? { type: 'player', id: b.partnerPlayerId } : null);
    const sameRef = (b, ref) => {
        const r = partnerRefOf(b);
        return !!r && !!ref && r.type === ref.type && r.id === ref.id;
    };

    // 帳號從名單選一位隊友：以前羈絆過就從歷史接續 (最近結束的那筆)，否則從 0 開始
    // 名稱、等級等顯示用的值由 normalizeData 補上
    function selectPartner(account, ref, today, now = Date.now()) {
        const acc = JSON.parse(JSON.stringify(account));
        if (acc.bonds.length >= MAX_BONDS_PER_ACCOUNT) return { account, error: 'full' };
        if (acc.bonds.some((b) => sameRef(b, ref))) return { account, error: 'duplicate' };
        if (ref.type === 'account' && ref.id === acc.id) return { account, error: 'self' };
        const past = acc.history.filter((h) => sameRef(h, ref))
            .sort((x, y) => String(y.endedAt).localeCompare(String(x.endedAt)))[0];
        if (past && past.lastCompletedDate === today) return { account, error: 'doneToday' };   // 一天只能羈完一次
        let bond;
        if (past) {
            bond = restoreBond(past, now);
            acc.history = acc.history.filter((h) => h.id !== past.id);
        } else {
            bond = makeBond(ref.type === 'account' ? { partnerAccountId: ref.id } : { partnerPlayerId: ref.id }, today, now);
        }
        acc.bonds.push(bond);
        return { account: acc, bond, resumedFrom: past || null };
    }

    function makeBond({ partnerGameName, partnerSocial, partnerLevel, staminaPerGame, note, partnerAccountId, partnerPlayerId }, today, now = Date.now()) {
        return {
            id: newId('bond_'),
            partnerAccountId: partnerAccountId || null,   // 隊友是自己的另一個帳號
            partnerPlayerId: partnerPlayerId || null,     // 隊友是名單裡的其他玩家
            partnerGameName: partnerGameName || '',
            partnerSocial: partnerSocial || { platform: '其他', customPlatform: '', handle: '' },
            partnerLevel: partnerLevel || LEVEL_MIN,
            staminaPerGame: Number.isInteger(staminaPerGame) ? staminaPerGame : null,
            cycleCount: 0,
            totalCycles: 0,
            gamesPlayed: 0,
            gamesOverride: null,
            overrideBasis: null,
            lastCompletedDate: null,
            startedAt: today,
            createdAt: now,
            note: note || '',
        };
    }

    // 結束羈絆：完整進度留在歷史紀錄，之後可以找回
    function endBond(bond, today) {
        const b = cloneBond(bond);
        delete b.lastCompletion;
        return { ...b, endedAt: today };
    }

    function restoreBond(entry, now = Date.now()) {
        const b = cloneBond(entry);
        delete b.endedAt;
        b.createdAt = now;
        return b;
    }

    // 「還沒羈完」：今天羈完而退出的隊友放回隊伍，並撤銷這次達成 (上限見 notFullYet)
    function undoDoneToday(account, entryId, settings, today, now = Date.now()) {
        const acc = JSON.parse(JSON.stringify(account));
        const entry = acc.history.find((e) => e.id === entryId);
        if (!entry || !canUndoCompletion(entry, today)) return { account, error: 'notUndoable' };
        if (acc.bonds.length >= MAX_BONDS_PER_ACCOUNT) return { account, error: 'full' };
        const r = notFullYet(restoreBond(entry, now), acc.level, settings, today);
        acc.history = acc.history.filter((e) => e.id !== entryId);
        acc.bonds.push(r.bond);
        return { account: acc, bond: r.bond, newLimit: r.newLimit };
    }

    // 某個帳號和某位隊友的進度紀錄：隊伍中的那筆，否則歷史裡最近的那筆，都沒有就是 null
    function findPair(account, ref) {
        const active = account.bonds.find((b) => sameRef(b, ref));
        if (active) return { entry: active, active: true };
        const past = account.history.filter((h) => sameRef(h, ref))
            .sort((x, y) => String(y.endedAt).localeCompare(String(x.endedAt)))[0];
        return past ? { entry: past, active: false } : null;
    }

    // 不用拉進隊伍也能調整進度：改隊伍中 / 歷史裡的那筆；都沒有就在歷史建立一筆 (之後選進隊伍會接續)
    function setPairProgress(account, ref, { cycleCount, totalCycles, completedToday }, today, now = Date.now()) {
        const acc = JSON.parse(JSON.stringify(account));
        const found = findPair(acc, ref);
        let entry;
        if (found) entry = found.entry;
        else {
            entry = { ...makeBond(ref.type === 'account' ? { partnerAccountId: ref.id } : { partnerPlayerId: ref.id }, today, now), endedAt: today };
            acc.history.unshift(entry);
        }
        entry.cycleCount = cycleCount;
        entry.totalCycles = totalCycles;
        if (completedToday) { entry.lastCompletedDate = today; entry.gamesPlayed = 0; }
        else if (entry.lastCompletedDate === today) entry.lastCompletedDate = null;
        delete entry.lastCompletion;
        return acc;
    }

    // ---------------- 資料格式整理 ----------------

    const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    const str = (v, max = 100) => (typeof v === 'string' ? v : '').slice(0, max);
    const intOr = (v, min, max, fallback) => (Number.isInteger(v) && v >= min && v <= max ? v : fallback);
    const dateOr = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

    const idOrNull = (v) => (typeof v === 'string' && v ? v : null);
    function sanitizeSocial(raw) {
        const social = isObj(raw) ? raw : {};
        return {
            platform: SOCIAL_PLATFORMS.includes(social.platform) ? social.platform : '其他',
            customPlatform: str(social.customPlatform, 30),
            handle: str(social.handle),
        };
    }

    // 以下各層都先帶上原本的欄位：舊版頁面不認得的新欄位也要原樣保留，存檔時才不會洗掉
    function sanitizeMember(raw) {
        if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return null;
        return {
            ...raw,
            id: raw.id,
            name: str(raw.name) || '未命名',
            level: intOr(raw.level, LEVEL_MIN, LEVEL_MAX, LEVEL_MIN),
            createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
        };
    }

    // 舊版名單 (一位玩家 = 一個遊戲帳號) 自動轉成「玩家 + 一個遊戲帳號」，遊戲帳號沿用舊 id，羈絆不用改
    function sanitizePlayer(raw) {
        if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return null;
        const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : 0;
        if (!Array.isArray(raw.members)) {
            const m = sanitizeMember(raw);
            return { id: 'person_' + raw.id, social: sanitizeSocial(raw.social), note: str(raw.note, 300), createdAt, members: m ? [m] : [] };
        }
        return {
            ...raw,
            id: raw.id,
            social: sanitizeSocial(raw.social),
            note: str(raw.note, 300),
            createdAt,
            members: raw.members.map(sanitizeMember).filter(Boolean),
        };
    }

    // 同一個社群帳號的玩家合併成一位 (遊戲帳號合在一起，備註接起來)
    function mergeSamePlayers(roster) {
        const out = [];
        const byKey = new Map();
        const byId = new Map();
        const seenMembers = new Set();
        [...roster].sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0) || String(x.id).localeCompare(String(y.id))).forEach((p) => {
            // 同一個遊戲帳號只能在一位玩家底下 (雲端合併時舊格式、新格式可能同時出現)
            p = { ...p, members: p.members.filter((m) => !seenMembers.has(m.id)) };
            p.members.forEach((m) => seenMembers.add(m.id));
            const key = socialKey(p.social);
            const into = byId.get(p.id) || (key && byKey.get(key));
            if (!into) {
                if (p.members.length === 0) return;
                out.push(p);
                byId.set(p.id, p);
                if (key) byKey.set(key, p);
                return;
            }
            p.members.forEach((m) => { if (!into.members.some((x) => x.id === m.id)) into.members.push(m); });
            if (p.note && !into.note.includes(p.note)) into.note = [into.note, p.note].filter(Boolean).join('／').slice(0, 300);
        });
        return out;
    }

    function sanitizeBond(raw) {
        if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return null;
        const b = {
            ...raw,
            id: raw.id,
            partnerAccountId: idOrNull(raw.partnerAccountId),
            partnerPlayerId: idOrNull(raw.partnerPlayerId),
            partnerGameName: str(raw.partnerGameName),
            partnerSocial: sanitizeSocial(raw.partnerSocial),
            partnerLevel: intOr(raw.partnerLevel, LEVEL_MIN, LEVEL_MAX, LEVEL_MIN),
            staminaPerGame: intOr(raw.staminaPerGame, 1, STAMINA_PER_GAME_MAX, null),
            cycleCount: intOr(raw.cycleCount, 0, CYCLE_LENGTH - 1, 0),
            totalCycles: intOr(raw.totalCycles, 0, 1e6, 0),
            gamesPlayed: intOr(raw.gamesPlayed, 0, 999, 0),
            gamesOverride: intOr(raw.gamesOverride, 1, 999, null),
            overrideBasis: isObj(raw.overrideBasis)
                && Number.isInteger(raw.overrideBasis.bracketIndex) && Number.isInteger(raw.overrideBasis.staminaPerGame)
                ? { bracketIndex: raw.overrideBasis.bracketIndex, staminaPerGame: raw.overrideBasis.staminaPerGame } : null,
            lastCompletedDate: dateOr(raw.lastCompletedDate),
            startedAt: dateOr(raw.startedAt),
            createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
            note: str(raw.note, 300),
        };
        if (!isObj(raw.lastCompletion) || !dateOr(raw.lastCompletion.date)) delete b.lastCompletion;
        if (!dateOr(raw.endedAt)) delete b.endedAt;
        return b;
    }

    function sanitizeAccount(raw) {
        if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return null;
        return {
            ...raw,
            id: raw.id,
            name: str(raw.name) || '未命名帳號',
            level: intOr(raw.level, LEVEL_MIN, LEVEL_MAX, LEVEL_MIN),
            createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
            bonds: (Array.isArray(raw.bonds) ? raw.bonds : []).map(sanitizeBond).filter(Boolean),
            history: (Array.isArray(raw.history) ? raw.history : []).map(sanitizeBond).filter(Boolean),
        };
    }

    function emptyData() {
        return { settings: { staminaPerGame: DEFAULT_STAMINA_PER_GAME }, roster: [], accounts: [] };
    }

    function sanitizeData(raw) {
        const data = emptyData();
        if (!isObj(raw)) return data;
        if (isObj(raw.settings)) data.settings.staminaPerGame = intOr(raw.settings.staminaPerGame, 1, STAMINA_PER_GAME_MAX, DEFAULT_STAMINA_PER_GAME);
        data.roster = mergeSamePlayers((Array.isArray(raw.roster) ? raw.roster : []).map(sanitizePlayer).filter(Boolean));
        data.accounts = (Array.isArray(raw.accounts) ? raw.accounts : []).map(sanitizeAccount).filter(Boolean);
        return data;
    }

    // 同一帳號內同一個 id 同時在隊伍與歷史 (三方合併「一邊羈完、另一邊改同一段」會造成) → 只留一份
    //   進度 (totalCycles*20+cycleCount) 多的勝，一樣就看 lastCompletedDate 較新的，再一樣以歷史為準
    function dedupeAccountEntries(acc) {
        const progress = (e) => (e.totalCycles || 0) * CYCLE_LENGTH + (e.cycleCount || 0);
        const hist = new Map(acc.history.map((h) => [h.id, h]));
        const dropBonds = new Set();
        const dropHist = new Set();
        acc.bonds.forEach((b) => {
            const h = hist.get(b.id);
            if (!h) return;
            const pb = progress(b), ph = progress(h);
            const db = String(b.lastCompletedDate || ''), dh = String(h.lastCompletedDate || '');
            const bondWins = pb !== ph ? pb > ph : db !== dh ? db > dh : false;
            (bondWins ? dropHist : dropBonds).add(b.id);
        });
        if (dropBonds.size) acc.bonds = acc.bonds.filter((b) => !dropBonds.has(b.id));
        if (dropHist.size) acc.history = acc.history.filter((h) => !dropHist.has(h.id));
        return acc;
    }

    // 每次修改後 (以及載入時) 整理資料：
    //   1. 隊友是自己的帳號 → 名稱、等級跟著那個帳號；那個帳號被刪除 → 改成名單裡的其他玩家，保留最後的值
    //   2. 隊友是名單裡的玩家 → 名稱、社群帳號、等級跟著名單
    //   3. 舊版資料 (隊友資料直接存在羈絆裡) → 移到名單，同名同社群帳號合併成一筆
    //   4. 等級差跨格或每場體力改變 → 清掉失效的修正場數
    // 回傳新資料與清掉幾段的修正值
    // today 有給的話：今天已羈完的隊友自動退出隊伍 (移到歷史，保留進度與「還沒羈完」需要的資料)，空出位子給其他隊友
    function normalizeData(data, today = null) {
        const d = JSON.parse(JSON.stringify(data));
        if (!Array.isArray(d.roster)) d.roster = [];
        // 舊版名單 (沒有 members) 先轉成新格式
        if (d.roster.some((p) => !Array.isArray(p.members))) d.roster = mergeSamePlayers(d.roster.map((p) => (Array.isArray(p.members) ? p : sanitizePlayer(p))).filter(Boolean));
        const byId = new Map(d.accounts.map((a) => [a.id, a]));
        const players = new Map(rosterMembers(d.roster).map((x) => [x.member.id, x]));
        let cleared = 0;
        // 羈絆的隊友不在名單裡 → 補進名單 (同社群帳號的玩家底下加一個遊戲帳號，否則新增一位玩家)
        const toRosterPlayer = (b) => {
            const id = legacyPlayerId(b.partnerGameName, b.partnerSocial);
            if (!players.has(id)) {
                const member = { id, name: b.partnerGameName || '未命名', level: b.partnerLevel || LEVEL_MIN, createdAt: b.createdAt || 0 };
                const key = socialKey(b.partnerSocial);
                let player = key && d.roster.find((p) => socialKey(p.social) === key);
                if (player) player.members.push(member);
                else {
                    player = { id: 'person_' + id, social: { ...b.partnerSocial }, note: b.note || '', createdAt: b.createdAt || 0, members: [member] };
                    d.roster.push(player);
                }
                players.set(id, { player, member });
            }
            b.partnerAccountId = null;
            b.partnerPlayerId = id;
        };
        const fix = (acc, b, reconcile) => {
            if (b.partnerAccountId) {
                const target = byId.get(b.partnerAccountId);
                if (target && target.id !== acc.id) {
                    b.partnerPlayerId = null;
                    b.partnerGameName = target.name;
                    b.partnerLevel = target.level;
                } else toRosterPlayer(b);
            } else if (b.partnerPlayerId) {
                const x = players.get(b.partnerPlayerId);
                if (x) {
                    b.partnerGameName = x.member.name;
                    b.partnerLevel = x.member.level;
                    b.partnerSocial = { ...x.player.social };
                } else if (reconcile) toRosterPlayer(b);   // 進行中的羈絆不能沒有隊友
                // 歷史紀錄：玩家已從名單刪除，保留原 id 與名稱 (清成 null 會被當成舊格式補回名單)
            } else if (reconcile || b.partnerGameName) toRosterPlayer(b);
            if (!reconcile) return b;
            const r = reconcileOverride(b, acc.level, d.settings);
            if (r.cleared) cleared++;
            return r.bond;
        };
        d.accounts.forEach((acc) => {
            acc.bonds = acc.bonds.map((b) => fix(acc, b, true));
            acc.history = acc.history.map((b) => fix(acc, b, false));
        });
        d.accounts.forEach(dedupeAccountEntries);
        repairOwnPairs(d, today);
        d.accounts.forEach((acc) => {
            if (today) {
                const done = acc.bonds.filter((b) => b.lastCompletedDate === today);
                if (done.length) {
                    acc.bonds = acc.bonds.filter((b) => b.lastCompletedDate !== today);
                    acc.history.unshift(...done.map((b) => ({ ...b, endedAt: today })));
                }
            }
        });
        return { data: d, cleared };
    }

    // ---------------- 自己兩個帳號之間的羈絆：同一段，兩邊各存一份、保持一致 ----------------
    // 羽入和梨花的羈絆 = 梨花和羽入的羈絆：兩個帳號的隊伍都有它 (各佔一個位子)，次數、場數、今天羈完都一樣

    const PAIR_FIELDS = ['cycleCount', 'totalCycles', 'gamesPlayed', 'gamesOverride', 'overrideBasis',
        'lastCompletedDate', 'lastCompletion', 'staminaPerGame', 'startedAt', 'endedAt'];
    const pairKey = (entry, active) => stableStringify([active, ...PAIR_FIELDS.map((f) => (active && f === 'endedAt' ? null : entry[f] === undefined ? null : entry[f]))]);
    const isOwnPair = (acc, e, ids) => !!e.partnerAccountId && e.partnerAccountId !== acc.id && ids.has(e.partnerAccountId);

    // 某帳號裡和 partnerId 那段羈絆的位置：隊伍中優先，否則最近結束的歷史
    function locatePair(acc, partnerId) {
        const ref = { type: 'account', id: partnerId };
        const i = acc.bonds.findIndex((b) => sameRef(b, ref));
        if (i >= 0) return { list: 'bonds', index: i, entry: acc.bonds[i], active: true };
        let best = -1;
        acc.history.forEach((h, j) => {
            if (sameRef(h, ref) && (best < 0 || String(h.endedAt) > String(acc.history[best].endedAt))) best = j;
        });
        return best >= 0 ? { list: 'history', index: best, entry: acc.history[best], active: false } : null;
    }

    // 把 src (在 A 帳號、active 表示在隊伍中) 的進度複製到 B 帳號裡對應的那一筆，位置也跟著 (隊伍 / 歷史)
    function placeCounterpart(A, B, src, active, today) {
        const loc = locatePair(B, A.id);
        let cp;
        if (loc) {
            cp = loc.entry;
            B[loc.list].splice(loc.index, 1);
        } else {
            cp = makeBond({ partnerAccountId: A.id, partnerGameName: A.name, partnerLevel: A.level }, src.startedAt || today);
        }
        PAIR_FIELDS.forEach((f) => {
            if (src[f] === undefined) delete cp[f];
            else cp[f] = JSON.parse(JSON.stringify(src[f]));
        });
        const toActive = active && B.bonds.length < MAX_BONDS_PER_ACCOUNT;
        if (toActive) {
            delete cp.endedAt;
            if (loc && loc.list === 'bonds') B.bonds.splice(loc.index, 0, cp); else B.bonds.push(cp);
        } else {
            if (!cp.endedAt) cp.endedAt = today || src.startedAt || null;
            if (loc && loc.list === 'history') B.history.splice(loc.index, 0, cp); else B.history.unshift(cp);
        }
    }

    // 修改後：把這次有變的「自己帳號之間的羈絆」複製到另一邊；刪掉的歷史另一邊也刪
    function mirrorOwnPairs(before, after, today) {
        const d = JSON.parse(JSON.stringify(after));
        const ids = new Set(d.accounts.map((a) => a.id));
        const prev = new Map();
        (before && before.accounts || []).forEach((acc) => {
            acc.bonds.forEach((e) => prev.set(e.id, { accId: acc.id, entry: e, active: true }));
            acc.history.forEach((e) => prev.set(e.id, { accId: acc.id, entry: e, active: false }));
        });
        const present = new Set();
        const changed = [];
        d.accounts.forEach((acc) => [['bonds', true], ['history', false]].forEach(([list, active]) => acc[list].forEach((e) => {
            present.add(e.id);
            if (!isOwnPair(acc, e, ids)) return;
            const p = prev.get(e.id);
            if (!p || pairKey(p.entry, p.active) !== pairKey(e, active)) changed.push({ accId: acc.id, id: e.id });
        })));
        const done = new Set();
        changed.forEach(({ accId, id }) => {
            const A = d.accounts.find((a) => a.id === accId);
            const where = A.bonds.find((b) => b.id === id) ? 'bonds' : 'history';
            const e = A[where].find((x) => x.id === id);
            const key = [accId, e.partnerAccountId].sort().join('|');
            if (done.has(key)) return;   // 同一次兩邊都改了：以先找到的為準
            done.add(key);
            placeCounterpart(A, d.accounts.find((a) => a.id === e.partnerAccountId), e, where === 'bonds', today);
        });
        prev.forEach((p, id) => {
            if (present.has(id) || p.active || !ids.has(p.accId) || !p.entry.partnerAccountId || !ids.has(p.entry.partnerAccountId)) return;
            const B = d.accounts.find((a) => a.id === p.entry.partnerAccountId);
            const i = B.history.findIndex((h) => h.partnerAccountId === p.accId && h.endedAt === p.entry.endedAt && h.cycleCount === p.entry.cycleCount);
            if (i >= 0) B.history.splice(i, 1);
        });
        return d;
    }

    // 載入 / 合併後：兩邊不一致 (或只有一邊有) 時，用比較「新」的那邊補齊另一邊
    //   隊伍中 > 今天羈完 > 最近結束；再一樣就看次數多的
    function repairOwnPairs(d, today) {
        const ids = new Set(d.accounts.map((a) => a.id));
        const byId = new Map(d.accounts.map((a) => [a.id, a]));
        const score = (loc) => (!loc ? [-1] : [
            loc.active ? 3 : loc.entry.lastCompletedDate && loc.entry.lastCompletedDate === today ? 2 : 1,
            loc.active ? '' : String(loc.entry.endedAt || ''),
            loc.entry.totalCycles * CYCLE_LENGTH + loc.entry.cycleCount,
            loc.entry.gamesPlayed || 0,
        ]);
        const better = (x, y) => {
            for (let i = 0; i < x.length; i++) { if (x[i] > y[i]) return true; if (x[i] < y[i]) return false; }
            return false;
        };
        const seen = new Set();
        d.accounts.forEach((A) => [...A.bonds, ...A.history].forEach((e) => {
            if (!isOwnPair(A, e, ids)) return;
            const B = byId.get(e.partnerAccountId);
            const key = [A.id, B.id].sort().join('|');
            if (seen.has(key)) return;
            seen.add(key);
            const la = locatePair(A, B.id), lb = locatePair(B, A.id);
            if (la && lb && pairKey(la.entry, la.active) === pairKey(lb.entry, lb.active)) return;
            if (better(score(lb), score(la))) placeCounterpart(B, A, lb.entry, lb.active, today);
            else placeCounterpart(A, B, la.entry, la.active, today);
        }));
    }

    // 選自己的另一個帳號當隊友 / 放回隊伍時，對方隊伍也要有位子 (已經在對方隊伍裡就不用)
    function ownPairHasRoom(data, partnerAccountId, accId) {
        const B = data.accounts.find((a) => a.id === partnerAccountId);
        if (!B) return true;
        return B.bonds.length < MAX_BONDS_PER_ACCOUNT || B.bonds.some((b) => b.partnerAccountId === accId);
    }

    // ---------------- 今天一起打：排出用哪幾個自己的帳號、各打幾場 ----------------
    // 一場最多 4 人。選了 n 位其他玩家的遊戲帳號，每場就能帶 4 - n 個自己的帳號；
    // 場上「自己的帳號 × 其他玩家」每一組都 +1 場。自己帳號之間一定會滿，不計算。
    const PARTY_SIZE = 4;

    // 自己某個帳號和某個遊戲帳號今天還要打幾場
    function pairNeed(acc, member, settings, today) {
        const ref = { type: 'player', id: member.id };
        const found = findPair(acc, ref);
        let entry;
        if (found && found.active) entry = found.entry;
        else if (found && found.entry.lastCompletedDate === today) return { need: 0, state: 'doneToday', active: false };
        else entry = { ...(found ? restoreBond(found.entry) : makeBond({ partnerPlayerId: member.id }, today)), partnerLevel: member.level };
        const s = todayStatus({ ...entry, partnerLevel: member.level }, acc.level, settings, today);
        if (s.completedToday) return { need: 0, state: 'doneToday', active: !!(found && found.active) };
        return { need: s.remainingGames, state: found && found.active ? 'active' : 'notInTeam', active: !!(found && found.active), played: s.played, limit: s.limit };
    }

    // 每場挑 k 個帳號：不能再休息的優先，其次沿用上一場的 (last) 少換人，再來是還要打最多場的；總場數 = max(最多的那個, ceil(總和 / k))，這是最少的
    function scheduleGames(needs, k, last = []) {
        const left = needs.map((x) => ({ ...x }));
        const games = [];
        let prev = last;
        while (left.some((x) => x.need > 0)) {
            const total = Math.max(...left.map((x) => x.need), Math.ceil(left.reduce((n, x) => n + x.need, 0) / k));
            const urgent = (x) => (x.need === total ? 2 : prev.includes(x.id) ? 1 : 0);   // 每場都得上的優先，其次沿用上一場的人
            const pick = left.filter((x) => x.need > 0)
                .sort((x, y) => urgent(y) - urgent(x) || y.need - x.need || x.order - y.order)
                .slice(0, k);
            pick.forEach((x) => { x.need--; });
            prev = pick.map((x) => x.id);
            games.push(pick.map((x) => x.id).sort((a, b) => needs.findIndex((n) => n.id === a) - needs.findIndex((n) => n.id === b)));
        }
        // 同樣組合的併成一步：「A + B 打 2 場」(順序不影響總場數，照第一次出現的順序)
        const steps = [];
        games.forEach((g) => {
            const same = steps.find((s) => s.accountIds.join() === g.join());
            if (same) same.games++;
            else steps.push({ accountIds: g, games: 1 });
        });
        return { total: games.length, steps };
    }

    function planPlayTogether(data, accountIds, memberIds, today, last = []) {
        const members = memberIds.map((id) => findMember(data.roster, id)).filter(Boolean).map((x) => x.member);
        const slots = PARTY_SIZE - members.length;
        const accounts = accountIds.map((id) => data.accounts.find((a) => a.id === id)).filter(Boolean);
        const rows = accounts.map((acc, order) => {
            const cells = members.map((m) => ({ memberId: m.id, ...pairNeed(acc, m, data.settings, today) }));
            const toAdd = cells.filter((c) => c.state === 'notInTeam').length;
            const full = acc.bonds.length + toAdd > MAX_BONDS_PER_ACCOUNT;
            const need = full ? 0 : Math.max(0, ...cells.map((c) => c.need));
            return { accountId: acc.id, order, cells, toAdd, full, need };
        });
        const plan = slots > 0 ? scheduleGames(rows.filter((r) => !r.full).map((r) => ({ id: r.accountId, need: r.need, order: r.order })), slots, last)
            : { total: 0, steps: [] };
        return { slots, rows, ...plan };
    }

    // 記錄一場：這場的自己帳號 × 其他玩家的遊戲帳號各 +1 場；還不在隊伍的先加進隊伍 (以前羈絆過就接續)
    //   隊伍滿了加不進去的、今天已羈完的跳過；回傳新資料、這場達成的獎勵、跳過了哪些
    function recordPlayTogether(data, accountIds, memberIds, today, now = Date.now()) {
        const d = JSON.parse(JSON.stringify(data));
        const completions = [];
        const skipped = [];
        let added = 0;
        accountIds.forEach((accId) => {
            let acc = d.accounts.find((a) => a.id === accId);
            if (!acc) return;
            memberIds.forEach((memberId) => {
                const x = findMember(d.roster, memberId);
                if (!x) return;
                const ref = { type: 'player', id: memberId };
                let bond = acc.bonds.find((b) => sameRef(b, ref));
                if (!bond) {
                    const r = selectPartner(acc, ref, today, now);
                    if (r.error) { skipped.push({ accountId: accId, memberId, reason: r.error }); return; }
                    acc = r.account;
                    d.accounts = d.accounts.map((a) => (a.id === accId ? acc : a));
                    bond = r.bond;
                }
                // 新加進來的還沒帶入對方的名稱 / 等級，先補上，場數上限才會對
                Object.assign(bond, { partnerGameName: x.member.name, partnerLevel: x.member.level, partnerSocial: { ...x.player.social } });
                const r = addGame(bond, acc.level, d.settings, today);
                if (r.blocked) { skipped.push({ accountId: accId, memberId, reason: 'doneToday' }); return; }
                acc.bonds = acc.bonds.map((b) => (b.id === bond.id ? r.bond : b));
                added++;
                if (r.completion) completions.push({ accountId: accId, memberId, bondId: r.bond.id, completion: r.completion });
            });
        });
        return { data: d, completions, skipped, added };
    }

    // 復原剛記的那一場：只換回那場動到的帳號。之後又改過 (含別台裝置、換日) 就回傳 null，不蓋掉新的修改
    function undoPlay(data, before, after) {
        const find = (d, id) => d.accounts.find((a) => a.id === id);
        const same = (a, b) => stableStringify(a) === stableStringify(b);
        const touched = after.accounts.filter((a) => find(before, a.id) && !same(find(before, a.id), a));
        if (!touched.length || !touched.every((a) => find(data, a.id) && same(find(data, a.id), a))) return null;
        const ids = new Set(touched.map((a) => a.id));
        return { ...data, accounts: data.accounts.map((a) => (ids.has(a.id) ? JSON.parse(JSON.stringify(find(before, a.id))) : a)) };
    }

    // 今天要打幾場、每一段帶誰。隊友和選到的帳號都羈完就會離開，空出的位子能多帶自己的帳號，所以兩種排法都模擬到打完：
    //   少換人 (scheduleGames)、先送走快羈完的隊友 (pickToFree，同行 3 位時平均少約 1～2 場)
    // 取場數少的，一樣就取換人少的
    function planToFinish(data, accountIds, memberIds, today, last = []) {
        const MAX = 200;   // 正常最多幾十場；設定很極端時不逐場模擬，直接用公式
        const plain = planPlayTogether(data, accountIds, memberIds, today, last);
        if (plain.total > MAX) return { total: plain.total, steps: plain.steps };
        const keep = simulatePlay(data, accountIds, memberIds, today, last, false);
        const free = simulatePlay(data, accountIds, memberIds, today, last, true);
        const { total, steps } = free.total < keep.total || (free.total === keep.total && free.swaps < keep.swaps) ? free : keep;
        return { total, steps };
    }

    // 挑最快能和大家羈完的那位隊友，先帶還欠他場數的帳號
    function pickToFree(plan, prev) {
        const rows = plan.rows.filter((r) => r.need > 0);
        const target = plan.rows[0].cells.map((_, i) => {
            const needs = rows.map((r) => r.cells[i].need);
            return { i, games: Math.max(...needs, Math.ceil(needs.reduce((n, x) => n + x, 0) / plan.slots)) };
        }).filter((x) => x.games > 0).sort((x, y) => x.games - y.games)[0];
        const score = (r) => {
            const need = r.cells[target.i].need;
            return (need > 0 ? 4 : 0) + (need === target.games ? 2 : 0) + (prev.includes(r.accountId) ? 1 : 0);
        };
        return rows.sort((x, y) => score(y) - score(x) || y.need - x.need || x.order - y.order).slice(0, plan.slots)
            .sort((x, y) => x.order - y.order).map((r) => r.accountId);
    }

    function simulatePlay(data, accountIds, memberIds, today, last, freeFirst) {
        const wanted = new Set(memberIds);
        // 只留算場數用得到的，每場都要複製一次資料
        let d = {
            settings: data.settings,
            roster: data.roster.filter((p) => p.members.some((m) => wanted.has(m.id))),
            accounts: data.accounts.filter((a) => accountIds.includes(a.id))
                .map((a) => ({ ...a, history: a.history.filter((e) => wanted.has(e.partnerPlayerId)) })),
        };
        const doneToday = (id) => d.accounts.every((a) => findPair(a, { type: 'player', id })?.entry.lastCompletedDate === today);
        const steps = [];
        let members = memberIds;
        let total = 0;
        let swaps = 0;
        let prev = last;
        while (total < 1000) {   // 保險，不會真的打到
            members = members.filter((id) => !doneToday(id));
            const plan = members.length ? planPlayTogether(d, accountIds, members, today, prev) : { total: 0 };
            if (!plan.total) break;
            const next = freeFirst ? pickToFree(plan, prev) : plan.steps[0].accountIds;
            const r = recordPlayTogether(d, next, members, today);
            if (!r.added) break;
            d = { ...r.data, accounts: r.data.accounts.map((a) => ({
                ...a, bonds: a.bonds.filter((b) => b.lastCompletedDate !== today),
                history: [...a.bonds.filter((b) => b.lastCompletedDate === today), ...a.history],
            })) };
            const same = steps.length && steps[steps.length - 1].accountIds.join() === next.join();
            if (same) steps[steps.length - 1].games++;
            else steps.push({ accountIds: next, games: 1 });
            total++;
            swaps += next.filter((id) => !prev.includes(id)).length;
            prev = next;
        }
        return { total, steps, swaps };
    }

    // ---------------- 雲端同步：版本比對與三方合併 ----------------

    const cloudStampOf = (data) => ({
        version: data && Number.isInteger(data.version) ? data.version : 0,
        updatedAt: (data && data.lastUpdated && typeof data.lastUpdated.toMillis === 'function') ? data.lastUpdated.toMillis() : null,
    });
    const sameStamp = (a, b) => !!a && !!b && a.version === b.version && a.updatedAt === b.updatedAt;

    const stableStringify = (v) => {
        if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
        if (v && typeof v === 'object') {
            return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort()
                .map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
        }
        return JSON.stringify(v === undefined ? null : v);
    };
    const sameRecord = (a, b) => (a === undefined || b === undefined) ? a === b : stableStringify(a) === stableStringify(b);

    // 巢狀資料 → 以 id 為單位的扁平紀錄 (設定 / 玩家 / 玩家底下的遊戲帳號 / 帳號 / 羈絆 / 歷史各自一筆)
    function flatten(data) {
        const out = [{ key: 'settings', value: data.settings }];
        (data.roster || []).forEach(({ members, ...p }) => {
            out.push({ key: 'p:' + p.id, value: p });
            members.forEach((m) => out.push({ key: 'm:' + m.id, value: { ...m, playerId: p.id } }));
        });
        data.accounts.forEach((a) => {
            const { bonds, history, ...acc } = a;
            out.push({ key: 'a:' + a.id, value: acc });
            bonds.forEach((b) => out.push({ key: 'b:' + b.id, value: { ...b, accountId: a.id } }));
            history.forEach((h) => out.push({ key: 'h:' + h.id, value: { ...h, accountId: a.id } }));
        });
        return out;
    }

    function unflatten(records) {
        const data = emptyData();
        const byCreated = (x, y) => (x.createdAt || 0) - (y.createdAt || 0);
        const accounts = new Map();
        records.filter((r) => r.key.startsWith('a:')).map((r) => r.value).sort(byCreated)
            .forEach((a) => accounts.set(a.id, { ...a, bonds: [], history: [] }));
        // 遊戲帳號照原本的順序接回玩家底下；兩邊各刪一個而一個都不剩的玩家不留
        const players = new Map(records.filter((r) => r.key.startsWith('p:')).map((r) => [r.value.id, { ...r.value, members: [] }]));
        records.filter((r) => r.key.startsWith('m:')).forEach(({ value: { playerId, ...m } }) => { if (players.has(playerId)) players.get(playerId).members.push(m); });
        data.roster = [...players.values()].filter((p) => p.members.length > 0).sort(byCreated);
        records.forEach(({ key, value }) => {
            if (key === 'settings') data.settings = value;
            const list = key.startsWith('b:') ? 'bonds' : key.startsWith('h:') ? 'history' : null;
            if (!list) return;
            const acc = accounts.get(value.accountId);
            if (!acc) return;   // 帳號已被刪除
            const { accountId, ...rest } = value;
            acc[list].push(rest);
        });
        accounts.forEach((a) => { dedupeAccountEntries(a); a.bonds.sort(byCreated); a.history.sort((x, y) => String(y.endedAt).localeCompare(String(x.endedAt))); });
        data.accounts = [...accounts.values()];
        return data;
    }

    const recordMap = (data) => new Map(flatten(data).map(({ key, value }) => [key, value]));

    // 兩台各自第一次記同一位隊友：同一個帳號會多出兩段羈絆、佔兩個位子 → 只留進度多的那一邊 (一樣多就留雲端的)
    //   只看「只有一邊有」的紀錄，其中要有基準沒有的新紀錄 (另一筆可能是被別台換掉、這台又改過而留下的)，
    //   而且基準要有這個帳號 (沒有共同基準時分不出是不是同一次，不動)。拿掉的算進 lost，呼叫端會先下載備份
    //   一邊在隊伍、另一邊只是在歷史補的進度 (不是拉進隊伍後才達成的)：留在隊伍，次數帶入較多的
    function newOnBothSides(merged, b, l, r) {
        const groups = new Map();
        merged.forEach(({ key, value }) => {
            const [kind, id] = [key.slice(0, 2), key.slice(2)];
            const ref = (kind === 'b:' || kind === 'h:') && partnerRefOf(value);
            if (!ref || !b.has('a:' + value.accountId)) return;
            const inLocal = l.has('b:' + id) || l.has('h:' + id), inRemote = r.has('b:' + id) || r.has('h:' + id);
            if (inLocal === inRemote) return;
            const group = [value.accountId, ref.type, ref.id].join('|');
            if (!groups.has(group)) groups.set(group, { local: [], remote: [] });
            groups.get(group)[inLocal ? 'local' : 'remote'].push({ key, value, fresh: !b.has('b:' + id) && !b.has('h:' + id) });
        });
        const times = (v) => (v.totalCycles || 0) * CYCLE_LENGTH + (v.cycleCount || 0);
        const progress = (rows) => Math.max(...rows.map(({ value: v }) => times(v) * 1000 + (v.gamesPlayed || 0)));
        const drop = new Set();
        let lostLocal = 0, lostRemote = 0;
        groups.forEach(({ local, remote }) => {
            if (!local.length || !remote.length || ![...local, ...remote].some((x) => x.fresh)) return;
            const active = [...local, ...remote].filter(({ key }) => key.startsWith('b:'));
            const past = [...local, ...remote].filter(({ key }) => key.startsWith('h:'));
            if (active.length === 1 && past.length && past.every(({ value: v }) => !v.lastCompletedDate || v.lastCompletedDate < active[0].value.startedAt)) {
                const best = past.reduce((x, y) => (times(y.value) > times(x.value) ? y : x)).value;
                if (times(best) > times(active[0].value)) {
                    const row = merged.find(({ key }) => key === active[0].key);
                    row.value = { ...row.value, cycleCount: best.cycleCount, totalCycles: best.totalCycles };
                }
                past.forEach(({ key }) => drop.add(key));
                return;
            }
            const keepLocal = progress(local) > progress(remote);
            (keepLocal ? remote : local).forEach(({ key }) => drop.add(key));
            if (keepLocal) lostRemote += remote.length; else lostLocal += local.length;
        });
        return { drop, lostLocal, lostRemote };
    }

    // 以 id 逐筆比較：只有一邊改了 → 用改了的那邊；兩邊都改了同一筆 → 以本機為準 (計入 conflicts)
    function mergeRecords(b, l, r) {
        const keys = [...new Set([...r.keys(), ...l.keys(), ...b.keys()])];
        const merged = [];
        let conflicts = 0;
        keys.forEach((key) => {
            const bv = b.get(key), lv = l.get(key), rv = r.get(key);
            let v;
            if (sameRecord(lv, rv)) v = lv;
            else if (sameRecord(lv, bv)) v = rv;
            else if (sameRecord(rv, bv)) v = lv;
            else if (!lv || !rv) v = lv || rv;   // 一邊刪除、另一邊修改 → 保留修改
            else { v = lv; conflicts++; }
            if (v !== undefined) merged.push({ key, value: v });
        });
        // 一邊刪了玩家、另一邊替他加或改了遊戲帳號 → 玩家跟著留下
        const playerIds = new Set(merged.filter(({ key }) => key.startsWith('p:')).map(({ value }) => value.id));
        merged.filter(({ key, value }) => key.startsWith('m:') && !playerIds.has(value.playerId)).forEach(({ value: { playerId } }) => {
            const key = 'p:' + playerId;
            const value = l.get(key) || r.get(key) || b.get(key);
            if (!value || playerIds.has(playerId)) return;
            playerIds.add(playerId);
            merged.push({ key, value });
        });
        const accountKeys = new Set(merged.filter(({ key }) => key.startsWith('a:')).map(({ key }) => key));
        let lostLocal = 0, lostRemote = 0;
        merged.forEach(({ key, value }) => {
            if (!(key.startsWith('b:') || key.startsWith('h:')) || accountKeys.has('a:' + value.accountId)) return;
            if (l.has(key) && !sameRecord(l.get(key), b.get(key))) lostLocal++;
            if (r.has(key) && !sameRecord(r.get(key), b.get(key))) lostRemote++;
        });
        const twice = newOnBothSides(merged, b, l, r);
        return { data: unflatten(merged.filter(({ key }) => !twice.drop.has(key))), conflicts,
            lostLocal: lostLocal + twice.lostLocal, lostRemote: lostRemote + twice.lostRemote, duplicates: twice.lostLocal + twice.lostRemote };
    }

    const mergeData = (base, local, remote) => mergeRecords(recordMap(base), recordMap(local), recordMap(remote));

    const parentOf = (key, value) => (key.startsWith('m:') ? 'p:' + value.playerId : /^[bh]:/.test(key) ? 'a:' + value.accountId : null);
    // 替底下的紀錄補上所屬的玩家、帳號，不然會跟著不見
    function addParents(map, from) {
        for (const [key, value] of [...map]) {
            const parent = parentOf(key, value);
            if (parent && !map.has(parent)) { const row = from.map((m) => m.get(parent)).find(Boolean); if (row) map.set(parent, row); }
        }
        return map;
    }
    const fromMap = (map) => unflatten([...map].map(([key, value]) => ({ key, value })));

    // known 是已經交出去的內容：把 known → data 的修改改接到 base 上。回傳新的內容與起點
    function rebaseEdits(known, data, base) {
        const [k, d, b] = [known, data, base].map(recordMap);
        const next = new Map(b), origin = new Map(b);
        for (const key of new Set([...k.keys(), ...d.keys()])) {
            if (sameRecord(k.get(key), d.get(key)) || sameRecord(d.get(key), next.get(key))) continue;
            if (d.has(key)) next.set(key, d.get(key)); else next.delete(key);
            if (k.has(key)) origin.set(key, k.get(key));   // 是接著交出去的樣子改的
        }
        // 起點還沒有的玩家、帳號：底下的一起帶上
        for (const [map, from] of [[next, d], [origin, k]]) {
            for (const [key, value] of from) {
                const parent = parentOf(key, value);
                if (parent && !b.has(parent) && map.has(parent)) map.set(key, value);
            }
        }
        return { data: fromMap(addParents(next, [d])), base: fromMap(addParents(origin, [k])) };
    }

    // 兩個分頁各自從不同的雲端版本改下來、不是接著對方改的：逐筆看誰有還沒上傳的修改。
    // 只有一邊改 → 用改的那邊；都沒改 → 用雲端版本比較新的那邊 (newer：mine 比較新)；兩邊都改 → 以 mine 為準
    function mergeCopies(mine, other, newer) {
        const maps = [mine.data, mine.base, other.data, other.base].map(recordMap);
        const out = new Map();
        for (const key of new Set(maps.flatMap((map) => [...map.keys()]))) {
            const [m, mBase, o, oBase] = maps.map((map) => map.get(key));
            const mChanged = !sameRecord(m, mBase), oChanged = !sameRecord(o, oBase);
            const latest = newer ? mBase : oBase;
            let value = latest;
            if (mChanged && oChanged) value = m || o;
            else if (mChanged || oChanged) {
                value = mChanged ? m : o;
                if (!value && !sameRecord(latest, mChanged ? mBase : oBase)) value = latest;   // 刪掉的那筆在比較新的版本裡被改過
            }
            if (value) out.set(key, value);
        }
        for (const [key, value] of [...out]) {   // 一邊刪了玩家、另一邊替他加或改了遊戲帳號 → 玩家跟著留下
            if (key.startsWith('m:')) addParents(out, maps.filter((map) => map.get(key) === value));
        }
        return fromMap(out);
    }

    // 接著上次看到的 last 改的：mine 裡就是雲端內容 (clean) 的那幾筆，自己沒改，theirs 剛改的為準。
    // older：theirs 沒改過、而且來自比較舊的雲端版本 (theirsClean) 的那幾筆，仍用 mine
    function mergeSeen(last, clean, mine, theirs, theirsClean, older) {
        const [l, c, m, t, tc] = [last, clean, mine, theirs, theirsClean].map(recordMap);
        for (const [key, value] of [...m]) {
            if (!t.has(key) || !sameRecord(value, c.get(key)) || sameRecord(t.get(key), l.get(key))) continue;
            if (older && sameRecord(t.get(key), tc.get(key))) continue;
            if (l.has(key)) m.set(key, l.get(key)); else m.delete(key);
        }
        return mergeRecords(l, m, t);
    }

    // 上傳快照優先；補上基準中快照沒有的紀錄。保留隊伍與歷史的鍵，待合併完成才去重。
    const mergeAfterCloudSave = (base, snapshot, local, remote) =>
        mergeRecords(new Map([...recordMap(base), ...recordMap(snapshot)]), recordMap(local), recordMap(remote));

    const sameData = (a, b) => stableStringify(unflatten(flatten(a))) === stableStringify(unflatten(flatten(b)));

    function countChanges(base, local) {
        const bm = new Map(flatten(base).map((r) => [r.key, r.value]));
        const lm = new Map(flatten(local).map((r) => [r.key, r.value]));
        let n = 0;
        // 整位玩家新增或刪除時只算一筆，不把底下的遊戲帳號再算一次
        const withPlayer = (k, v) => k.startsWith('m:') && bm.has('p:' + v.playerId) !== lm.has('p:' + v.playerId);
        lm.forEach((v, k) => { if (!sameRecord(bm.get(k), v) && !withPlayer(k, v)) n++; });
        bm.forEach((v, k) => { if (!lm.has(k) && !withPlayer(k, v)) n++; });
        return n;
    }

    // 合併訊息的衝突說明：兩邊都改過同一筆時，告訴使用者採用了這台的版本
    const conflictNote = (conflicts) => (conflicts > 0 ? `（${conflicts} 筆兩邊都改過，採用這台的版本）` : '');

    const api = {
        STAMINA_TABLE, REWARDS, CYCLE_LENGTH, TIMEZONE_OFFSET_HOURS, DAY_RESET_HOUR,
        DEFAULT_STAMINA_PER_GAME, MAX_BONDS_PER_ACCOUNT, LEVEL_MIN, LEVEL_MAX, STAMINA_PER_GAME_MAX, SOCIAL_PLATFORMS,
        getGameDate, addDays, parseLevel, parseStaminaPerGame, parseIntInRange,
        levelDiff, bracketIndexFor, staminaForDiff, staminaPerGameFor, estimateGames,
        isOverrideValid, gameLimit, isCompletedToday, todayStatus,
        rewardFor, ticketInfo,
        addGame, removeGame, markFull, notFullYet, canUndoCompletion, reconcileOverride, setCounts,
        makeAccount, makeBond, makePlayer, makeMember, playerName, rosterMembers, findMember, socialKey, endBond, restoreBond, legacyPlayerId, partnerRefOf, sameRef, selectPartner, undoDoneToday, findPair, setPairProgress,
        emptyData, sanitizeData, normalizeData, mirrorOwnPairs, ownPairHasRoom,
        PARTY_SIZE, scheduleGames, planPlayTogether, planToFinish, recordPlayTogether, undoPlay,
        cloudStampOf, sameStamp, stableStringify, mergeData, mergeAfterCloudSave, rebaseEdits, mergeCopies, mergeSeen, sameData, countChanges, conflictNote,
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.BondLogic = api;
})(this);
