// ------------------------------------------------
// 工具清單：新增工具只要在這裡多加一筆，首頁卡片會自動產生
// ------------------------------------------------
// id          英文代號，會變成卡片的 class（card-<id>），需要個別調整樣式時可用
// name        卡片標題
// description 卡片說明
// url         工具網址
// emoji       卡片圖示
// color       主題色：裝飾圓圈、按鈕 hover 底色
// bg          淺色底：圖示背景
// parent      （選填）主工具的 id：有 parent 的不產生獨立卡片，掛在主工具卡片底下的小入口；
//             選單裡排在主工具正後方並縮排。找不到主工具時退回一般項目
window.MS_TOOLS = [
    {
        id: 'fruit',
        name: '果實分配計算機',
        description: '管理角色果實配置、計算庫存需求。',
        url: 'https://emily4027.github.io/monster-strike-toolbox/fruit-assign/',
        emoji: '🍏',
        color: '#4caf50',
        bg: '#e8f5e9',
    },
    {
        id: 'gacha',
        name: '抽卡統計工具',
        description: '紀錄抽卡結果。',
        url: 'https://emily4027.github.io/monster-strike-toolbox/gacha/',
        emoji: '📊',
        color: '#5c6bc0',
        bg: '#e8eaf6',
    },
    {
        id: 'gacha-data',
        name: '轉蛋資料庫',
        description: '抽卡統計的附屬工具：活動行事曆、卡池與抽到的角色。',
        url: 'https://emily4027.github.io/monster-strike-gacha-data/',
        emoji: '🗂️',
        color: '#ef6c00',
        bg: '#fff3e0',
        parent: 'gacha',
    },
    {
        id: 'bond',
        name: '羈絆場次工具',
        description: '記錄每天和隊友的羈絆場次，排出最省場數的組合。',
        url: 'https://emily4027.github.io/monster-strike-toolbox/bond/',
        emoji: '🤝',
        color: '#e91e63',
        bg: '#fce4ec',
    },
];
