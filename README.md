# 🧰 怪物彈珠工具組 (Monster Strike Toolbox)

> 終極目標與方向：見 [VISION.md](VISION.md)。

讓多帳號的《怪物彈珠》玩家在一個地方管好抽卡、果實和羈絆。從工具箱首頁進出各工具，共用 Google 登入與角色名冊。

🔗 **工具箱首頁**：https://emily4027.github.io/monster-strike-toolbox/

---

## 🧩 工具一覽

| 工具 | 做什麼 | 線上使用 | 說明文件 | 版本 |
|------|------|------|------|------|
| 📊 抽卡統計 | 記錄各帳號在各活動的抽蛋投入與結果 | [開啟](https://emily4027.github.io/monster-strike-toolbox/gacha/) | [gacha/](gacha/README.md) | ![抽卡統計版本](https://img.shields.io/github/v/tag/emily4027/monster-strike-toolbox?filter=gacha-v*&label=) |
| 🍏 果實分配 | 管理角色的果實配置、算庫存需求 | [開啟](https://emily4027.github.io/monster-strike-toolbox/fruit-assign/) | [fruit-assign/](fruit-assign/README.md) | ![果實分配版本](https://img.shields.io/github/v/tag/emily4027/monster-strike-toolbox?filter=fruit-v*&label=) |
| 🤝 羈絆場次 | 記錄每天的羈絆場次、排出最省場數的組合 | [開啟](https://emily4027.github.io/monster-strike-toolbox/bond/) | [bond/](bond/README.md) | ![羈絆場次版本](https://img.shields.io/github/v/tag/emily4027/monster-strike-toolbox?filter=bond-v*&label=) |
| 🗂️ 轉蛋資料庫 | 活動清單、卡池、角色名冊與「我的角色」；每日爬官網公告 | [開啟](https://emily4027.github.io/monster-strike-gacha-data/) | [另一個 repo](https://github.com/emily4027/monster-strike-gacha-data) | ![轉蛋資料庫版本](https://img.shields.io/github/v/tag/emily4027/monster-strike-gacha-data?sort=semver&label=) |

版本欄由 [shields.io](https://shields.io) 讀各工具最新的 git tag 自動顯示，發版打 tag 就會更新，不用改本表（子資料夾工具的 tag 帶 `gacha-v`、`fruit-v`、`bond-v` 前綴；工具箱本身是 `v`，目前 ![工具箱版本](https://img.shields.io/github/v/tag/emily4027/monster-strike-toolbox?filter=v*&label=)）。

---

## 📁 Repo 結構

```
monster-strike-toolbox/
├── index.html、script.js、tools.js …  # 工具箱首頁
├── shared/        # 各工具共用：Firebase 設定、登入、持有角色清單、Firestore 路徑
├── theme.css      # 共用外觀
├── gacha/         # 抽卡統計
├── fruit-assign/  # 果實分配
├── bond/          # 羈絆場次
└── docs/          # 介面約定、回滾、開發筆記
```

轉蛋資料庫因為每天由爬蟲自動更新，獨立放在 [monster-strike-gacha-data](https://github.com/emily4027/monster-strike-gacha-data)。gacha、fruit-assign、bond 原本各自一個 repo，2026-12-07 連同歷史併入本 repo，舊網址會自動轉到新網址。

---

## 🚀 本機開發

各工具用 `/monster-strike-toolbox/…`、`/monster-strike-gacha-data/…` 這種網站根路徑互相引用，所以要把兩個 repo clone 在同一層，從**上一層**開伺服器（Google 登入需要 `http(s)`，不能用 `file://`）：

```bash
mkdir Monster-Strike && cd Monster-Strike
git clone https://github.com/emily4027/monster-strike-toolbox.git
git clone https://github.com/emily4027/monster-strike-gacha-data.git
python -m http.server 8001     # 開 http://127.0.0.1:8001/monster-strike-toolbox/
```

測試：在工具箱根目錄、`gacha/`、`fruit-assign/`、`bond/` 與轉蛋資料庫根目錄各自執行 `node --test tests/`（不需要安裝套件）。

---

## 🧰 工具箱首頁（本頁）

### 🚀 整合入口
- 三個工具各一張卡片，整張可點；轉蛋資料庫自成一塊，直接列出行事曆、抽到的角色、我的角色三個入口。
- 入口由 `tools.js` 的工具清單自動產生，新增工具不需要改 HTML。
- 左上角「外觀」切換淺色、深色或跟隨系統（五個工具共用同一個設定）；右上角是「使用說明」。

### 🔐 Google 登入 (Firebase Authentication)
- 頁首卡片右邊（手機在卡片底部）顯示資料存在哪：「未登入・僅存本機」或「已登入・資料存雲端」。
- 「Google 登入」會開啟 Google 帳號選擇視窗；登入後顯示頭像、名稱與「登出」按鈕，登出前會提醒其他工具也會一起登出。
- 登入僅用於雲端儲存各工具的資料，電子郵件不會公開；頁面最下面的「資料存在哪裡」有說明。
- 登入狀態以 sessionStorage 暫存，重新開啟頁面時會立即顯示登入狀態，避免按鈕閃爍；實際狀態仍以 Firebase 回報為準，登入過期時會自動修正畫面。
- 登入服務超過 5 秒沒回應時，登入按鈕會停用並顯示「登入服務暫時無法使用，請重新整理頁面。」；晚一點有回應會自動恢復。

### 🎨 視覺與互動
- 版面和四個工具同一副骨架：頂列＋頁首卡，內容最寬 1216px。
- 每張卡片的圖示方塊用該工具的代表色（和工具頁首的圖示方塊相同）；其餘是中性色，沒有漸層、陰影與動畫背景。
- 頁尾有版本號（連到更新紀錄）與 GitHub 連結。

### 📱 響應式設計 (RWD)
- 手機（寬度 768px 以下）是單欄橫式卡片；電腦與平板是三欄直式卡片，轉蛋資料庫的三個頁面橫排並對齊上面三欄。
- 可點的地方高度都至少 44px。

---

## 🛠 工具箱首頁的開發

### ➕ 新增一個工具
在 `tools.js` 的 `MS_TOOLS` 陣列多加一筆即可：

```js
{
    id: 'xxx',                  // 英文代號（小寫英數與 -），卡片會帶有 card-xxx class
    name: '新工具',              // 卡片標題與各工具的工具箱選單；和該工具頁面的大標題一致
    description: '一句話說明',    // 卡片說明（不加句號）
    url: 'https://emily4027.github.io/monster-strike-toolbox/xxx/',
    emoji: '🎯',                // 沒填 icon 時的備用圖示
    icon: 'bi-bullseye',        // 圖示：Bootstrap Icons 類名
    color: '#ff9800',           // 代表色：卡片圖示方塊的底色
    bg: '#fff3e0',              // （首頁已不使用，保留欄位）
    // parent: 'gacha',         // （選填）附屬工具：選單裡縮排在主工具後面
    // pages: [{ name: '頁面', description: '一句話', url: 'https://…', icon: 'bi-…' }],   // （選填）可以直接打開的頁面
},
```

- 一般工具是一張卡片。
- 附屬工具（有 `parent`、沒有 `pages`）顯示成主工具卡片下緣的小入口；`parent` 找不到時當一般工具。
- 有 `pages` 的工具（目前是轉蛋資料庫）在首頁自成一塊：標題列開 `url`，底下每個頁面一個入口。
- 各工具的工具箱選單也讀這份清單：有 `parent` 的排在主工具正後方並縮排，`pages` 不影響選單。

新工具在淺色、深色模式都用 `color` 這個色。想讓深色模式用另一個較亮的色，在 `theme.css` 照現有 `--ms-tool-<id>` 的寫法淺深色各加一個，再加一行 `.card-xxx { --tool: var(--ms-tool-xxx); }`（淺色值要和 `tools.js` 的 `color` 相同，`tests/home.test.js` 會比對）。

### 🔖 發版時要同步的版本號
工具箱每次發版，下面幾處要改成同一個版本（`tests/home.test.js` 會比對，漏改測試不會過）：

- `CHANGELOG.md` 最上面的 `## [x.y.z]`
- `index.html`、`help.html` 的 `<meta name="application-version">`
- 這兩頁裡每個本地 `.css`／`.js` 後面的 `?v=x.y.z`
- `index.html` 頁尾顯示的 `vx.y.z`

---

## 🔗 共用檔案（shared/）

五個工具共用的前端檔案，所有工具同網域，一律用根相對路徑引用（本機預覽以 `Monster-Strike` 資料夾為根）。

```html
<script src="/monster-strike-toolbox/shared/shared.js"></script>   <!-- window.MSShared -->
<script type="module">
  import { app, auth } from '/monster-strike-toolbox/shared/firebase.js';
</script>
```

| 檔案 | 內容 |
|------|------|
| `shared/firebase.js` | ES module。唯一一份 Firebase 設定，SDK 11.6.1；匯出 `app`、`auth`、`firebaseConfig`。不含 Firestore，各工具自己 `getFirestore(app)`。 |
| `shared/shared.js` | 一般 script，掛 `window.MSShared`（Node 下為 `module.exports`）。 |
| `shared/owned.js` | 一般 script，掛 `window.MSOwned`。持有角色清單的操作、合併與存取，簽名見檔頭。 |

`MSShared` API：
- `PATHS`：Firestore 路徑，回傳陣列，用法 `doc(db, ...PATHS.sharedEvents)`。常數：`sharedEvents`、`sharedRoster`、`sharedCharacters`；函式：`admin(uid)`、`userDoc(appId, uid, collection, docId)`、`gachaRecords(appId, uid)`、`fruitSave(appId, uid, slot)`、`fruitSlotList(appId, uid)`、`bondTracker(appId, uid)`。
- `waitFor(check, { interval = 100, timeout = 5000 })`：輪詢到 `check()` 為真回傳 `true`，逾時回傳 `false`。
- `recoverLateLogin(check, onBlocked)`：頁面因登入服務逾時進離線模式後呼叫；`check()` 在 2 分鐘內成立時，沒操作過就自動重新整理一次，否則呼叫 `onBlocked(提示文字)`。
- `signInWithGoogle({ auth, GoogleAuthProvider, signInWithPopup })`、`signOutOfGoogle({ auth, signOut })`：登入（一律出現選帳號）與登出；成功或使用者自己關掉視窗回傳 `null`，失敗回傳給使用者看的說明。
- `loadToolboxMenu(toolId, options)`：載入 `/monster-strike-toolbox/tools.js` 後重建 `.toolbox-items-list`的連結，保留 `.toolbox-home`，現行工具加 `active` 與「(現行)」；讀不到就保留 HTML 內的連結。`options`：`fallbackTool`、`toolsUrl`、`listSelector`、`itemClass`、`currentLabel`。
- `buildToolboxMenuHtml(tools, options)`、`renderToolboxMenu(list, tools, options)`、`filterValidTools`、`escapeHtml`：選單重建的底層函式。

測試：`node --test tests/`。

---

## 📂 工具箱首頁的檔案

```
.
├── index.html      # 入口首頁（頂列、頁首卡、登入區、Firebase SDK 載入）
├── help.html       # 使用說明頁
├── backup.js       # 首頁「備份與還原全部工具」
├── style.css       # 首頁與說明頁的樣式（共用外觀在 theme.css）
├── tools.js        # 工具清單（名稱、說明、網址、圖示、代表色、直達頁面）
├── script.js       # 產生入口、顯示登入狀態（不碰畫面的函式可在 Node 測試）
├── favicon.svg     # 網站小圖示（四顆彈珠）
├── shared/         # 五個工具共用：firebase.js、shared.js、owned.js
├── tests/          # node --test 測試
├── CHANGELOG.md    # 更新日誌
└── README.md       # 專案說明
```

---

## 🛠 技術架構

- **HTML5**：語意化結構。
- **CSS3**：CSS 變數、Grid / Flexbox、媒體查詢。
- **JavaScript**：原生 Vanilla JS，無需建置工具。
- **外部資源（CDN）**：
  - Firebase Authentication SDK (11.6.1)
  - Bootstrap Icons (1.11.3)
  - Google Fonts：Noto Sans TC

### 關於 Firebase 設定
`shared/firebase.js` 內的 Firebase 設定（`apiKey` 等）是網頁端用的識別資訊，本來就會出現在前端程式碼中，**不屬於機密**。實際的資料安全由 Firebase 的授權網域設定與 Firestore 安全規則把關。

---

## 📝 授權與備註

- 本專案為非官方粉絲製作工具，與 MIXI 無直接關聯。
- 字體使用 Google Fonts (Noto Sans TC)。
- 本工具由 AI 協助撰寫。
