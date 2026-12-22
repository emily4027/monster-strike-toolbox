// 果實分配：庫存缺額與角色進度的計算（不碰 DOM、不改傳入的資料）
(function (root) {
    // 一隻角色的進度：分配了幾格、已獲得幾格、幾格現在可以從庫存搬入
    function slotCounts(assigned, obtained, stock, slots) {
        let total = 0;
        let got = 0;
        let ready = 0;
        const left = { ...stock };   // 同一隻兩格選同一顆、庫存只有 1 顆時，只能搬一格
        for (let i = 0; i < slots; i++) {
            const fruit = assigned && assigned[i];
            if (!fruit) continue;
            total++;
            if (obtained && obtained[i]) got++;
            else if (left[fruit] > 0) { ready++; left[fruit]--; }
        }
        return { total, got, ready, state: total === 0 ? 'none' : got === total ? 'done' : 'todo' };
    }

    function progressText(counts) {
        if (counts.total === 0) return '尚未分配';
        if (counts.got === counts.total) return '完成';
        return `已獲得 ${counts.got}／${counts.total}` + (counts.ready > 0 ? `・可搬入 ${counts.ready}` : '');
    }

    // usage：{ 果實: { total, obtained } }　stock：{ 果實: 顆數 }
    // neededSlots：{ 果實: [{ char, slot }] }（slot 從 1 起算）　order：果實清單順序
    function summarize({ usage, stock, neededSlots, order }) {
        const list = order || [];
        const rank = new Map(list.map((fruit, index) => [fruit, index]));
        const rankOf = (fruit) => (rank.has(fruit) ? rank.get(fruit) : list.length);
        const short = [];
        const ready = [];
        let needTotal = 0;
        let assignedTotal = 0;
        let lackTotal = 0;
        let readyTotal = 0;
        let stockTotal = 0;
        Object.keys(stock || {}).forEach((fruit) => { stockTotal += stock[fruit] || 0; });
        Object.keys(usage || {}).forEach((fruit) => {
            const total = usage[fruit].total || 0;
            const need = total - (usage[fruit].obtained || 0);
            assignedTotal += total;
            if (need <= 0) return;
            const have = (stock && stock[fruit]) || 0;
            const targets = ((neededSlots && neededSlots[fruit]) || []).map(({ char, slot }) => ({ char, slot }));
            needTotal += need;
            if (need > have) {
                short.push({ fruit, lack: need - have, need, have, targets });
                lackTotal += need - have;
            }
            if (have > 0) {
                const count = Math.min(need, have);
                ready.push({ fruit, have, need, count, targets });
                readyTotal += count;
            }
        });
        short.sort((a, b) => b.lack - a.lack || rankOf(a.fruit) - rankOf(b.fruit));
        ready.sort((a, b) => rankOf(a.fruit) - rankOf(b.fruit));
        return { short, ready, needTotal, assignedTotal, stockTotal, lackTotal, lackKinds: short.length, readyTotal };
    }

    // 庫存標題旁的標籤
    function stockTag(summary) {
        if (summary.lackTotal > 0) return { text: `缺 ${summary.lackKinds} 種・共 ${summary.lackTotal} 顆`, tone: 'danger' };
        if (summary.needTotal > 0) return { text: '庫存夠補齊', tone: 'ok' };
        if (summary.assignedTotal > 0) return { text: '都拿到了', tone: 'ok' };
        return { text: '尚無分配', tone: 'muted' };
    }

    // 工作列「庫存」底下那行字
    function stockSub(summary) {
        if (summary.lackTotal > 0) return { text: `缺 ${summary.lackTotal} 顆`, tone: 'danger' };
        if (summary.readyTotal > 0) return { text: `可搬入 ${summary.readyTotal} 顆`, tone: 'info' };
        return { text: `共 ${summary.stockTotal} 顆`, tone: 'muted' };
    }

    // 摘要沒有內容時要顯示的那句話；有內容時回傳空字串
    function emptyText(summary, characterCount) {
        if (summary.needTotal > 0) return '';
        if (characterCount === 0) return '還沒有主力角色。加入角色、選好果實後，這裡會列出還缺哪些，以及庫存裡哪些可以直接搬入。';
        if (summary.assignedTotal === 0) return '還沒有替角色選果實。到「主力分配」選好後，這裡會列出還缺哪些。';
        return '分配的果實都拿到了，目前不缺。';
    }

    const api = { slotCounts, progressText, summarize, stockTag, stockSub, emptyText };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.FruitOverview = api;
})(this);
