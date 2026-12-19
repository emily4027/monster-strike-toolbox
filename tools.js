// ------------------------------------------------
// 工具清單：新增工具只要在這裡多加一筆，首頁入口與各工具的工具箱選單會自動產生
// ------------------------------------------------
// id          英文代號（小寫英數與 -），會變成首頁卡片的 class（card-<id>）
// name        工具名稱：首頁卡片標題、各工具的工具箱選單；和該工具頁面的大標題一致
// description 首頁卡片上的一句說明（不加句號）
// url         工具網址（https）
// emoji       沒填 icon 時的備用圖示（舊版選單也用它）
// icon        圖示：Bootstrap Icons 類名
// color       代表色（淺色模式）：和該工具頁首的圖示方塊同色。首頁 style.css 的 --tool-<id> 要跟著改（測試會比對）；
//             style.css 沒列到的新工具直接用這個色
// bg          （首頁已不使用，保留欄位）
// parent      （選填）主工具的 id：選單裡排在主工具正後方並縮排；
//             首頁上，沒有 pages 的附屬工具掛在主工具卡片下緣的小入口。找不到主工具時當一般工具
// pages       （選填）這個工具裡可以直接打開的頁面 [{ name, description, url, icon }]：
//             有 pages 的工具在首頁自成一塊，標題列開 url，底下每個頁面一個入口
window.MS_TOOLS = [
    {
        id: 'fruit',
        name: '果實分配',
        description: '排每隻角色的果實、看庫存缺什麼',
        url: 'https://emily4027.github.io/monster-strike-toolbox/fruit-assign/',
        emoji: '🍏',
        icon: 'bi-apple',
        color: '#2e9d4f',
        bg: '#e8f5e9',
    },
    {
        id: 'gacha',
        name: '抽卡統計',
        description: '記每次轉蛋、看各帳號花了多少抽',
        url: 'https://emily4027.github.io/monster-strike-toolbox/gacha/',
        emoji: '📊',
        icon: 'bi-bar-chart-line',
        color: '#4f5bd5',
        bg: '#e8eaf6',
    },
    {
        id: 'gacha-data',
        name: '轉蛋資料庫',
        description: '活動、卡池與角色資料',
        url: 'https://emily4027.github.io/monster-strike-gacha-data/',
        emoji: '🗂️',
        icon: 'bi-archive',
        color: '#b64b00',
        bg: '#fff3e0',
        parent: 'gacha',
        pages: [
            { name: '行事曆', description: '活動、卡池與投入抽數', url: 'https://emily4027.github.io/monster-strike-gacha-data/', icon: 'bi-calendar-event' },
            { name: '抽到的角色', description: '各帳號抽到了哪些角色', url: 'https://emily4027.github.io/monster-strike-gacha-data/characters.html', icon: 'bi-book' },
            { name: '我的角色', description: '管理各帳號持有的角色', url: 'https://emily4027.github.io/monster-strike-gacha-data/owned.html', icon: 'bi-collection' },
        ],
    },
    {
        id: 'bond',
        name: '羈絆場次',
        description: '算還要打幾場、每場帶哪幾個帳號',
        url: 'https://emily4027.github.io/monster-strike-toolbox/bond/',
        emoji: '🤝',
        icon: 'bi-people',
        color: '#d6336c',
        bg: '#fce4ec',
    },
];
