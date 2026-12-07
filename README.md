# 🧰 怪物彈珠工具組 (Monster Strike Toolbox)

> 終極目標與方向：見 [VISION.md](VISION.md)。

讓多帳號的《怪物彈珠》玩家在一個地方管好抽卡、果實和羈絆。從工具箱首頁進出各工具，共用 Google 登入與角色名冊。

🔗 **工具箱首頁**：https://emily4027.github.io/monster-strike-toolbox/

---

## 🧩 工具一覽

| 工具 | 做什麼 | 線上使用 | 說明文件 | 版本 |
|------|------|------|------|------|
| 📊 抽卡統計 | 記錄各帳號在各活動的抽蛋投入與結果 | [開啟](https://emily4027.github.io/monster-strike-toolbox/gacha/) | [gacha/](gacha/README.md) | ![抽卡統計版本](https://img.shields.io/github/v/tag/emily4027/monster-strike-toolbox?filter=gacha-v*&label=) |
| 🍏 果實分配計算機 | 管理角色的果實配置、算庫存需求 | [開啟](https://emily4027.github.io/monster-strike-toolbox/fruit-assign/) | [fruit-assign/](fruit-assign/README.md) | ![果實分配版本](https://img.shields.io/github/v/tag/emily4027/monster-strike-toolbox?filter=fruit-v*&label=) |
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
- 卡片式導覽，點擊卡片即可前往對應工具。
- 卡片由 `tools.js` 的工具清單自動產生，版面採 CSS Grid 自動排列，新增工具不需要改 HTML 或 CSS。

### 🔐 Google 登入 (Firebase Authentication)
- 頁首的「登入」按鈕會開啟 Google 帳號選擇視窗。
- 登入後顯示頭像與名稱；點擊該區塊並確認後即可登出。
- 登入僅用於雲端儲存各工具的資料，電子郵件不會公開。
- 登入狀態以 sessionStorage 暫存，重新開啟頁面時會立即顯示登入狀態，避免按鈕閃爍；實際狀態仍以 Firebase 回報為準，登入過期時會自動修正畫面。
- Firebase SDK 超過 5 秒仍未載入時，登入按鈕會停用並提示「登入服務暫時無法使用，請重新整理頁面」。

### 🎨 視覺與互動
- **3D 傾斜效果**：滑鼠移到卡片上時，依游標位置計算 `rotateX / rotateY`，卡片會跟著傾斜；卡片角落的裝飾圓圈有視差位移。
- **動態背景**：緩慢旋轉的柔光漸層，不搶視覺焦點。
- **主題色**：果實為綠色、抽卡為藍紫色，在 `tools.js` 中設定。
- **GitHub 連結**：右上角可前往專案原始碼。

### 📱 響應式設計 (RWD)
- 電腦版多欄卡片，手機版（寬度 600px 以下）自動改為單欄，並縮小標題與連結圖示。

---

## 🛠 工具箱首頁的開發

### ➕ 新增一個工具卡片
在 `tools.js` 的 `MS_TOOLS` 陣列多加一筆即可：

```js
{
    id: 'xxx',                 // 英文代號，卡片會帶有 card-xxx class
    name: '新工具',              // 卡片標題
    description: '一句話說明。', // 卡片說明
    url: 'https://emily4027.github.io/monster-strike-xxx/',
    emoji: '🎯',                // 卡片圖示
    color: '#ff9800',           // 主題色：裝飾圓圈、按鈕 hover 底色
    bg: '#fff3e0',              // 淺色底：圖示背景
    // parent: 'gacha',         // （選填）附屬工具：填主工具 id，不產生獨立卡片，掛在主工具卡片下
},
```

附屬工具（有 `parent`）會顯示成主工具卡片下緣的小入口，懸浮選單裡排在主工具正後方並縮排；`parent` 找不到時當一般工具。

卡片樣式、配色與 3D 傾斜效果都會自動套用，不需要修改 `index.html`、`style.css` 或 `script.js`。若某張卡片需要特別的樣式，可以在 `style.css` 用 `.card-xxx` 個別調整。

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

`MSShared` API：
- `PATHS`：Firestore 路徑，回傳陣列，用法 `doc(db, ...PATHS.sharedEvents)`。常數：`sharedEvents`、`sharedRoster`、`sharedCharacters`；函式：`admin(uid)`、`userDoc(appId, uid, collection, docId)`、`gachaRecords(appId, uid)`、`fruitSave(appId, uid, slot)`、`fruitSlotList(appId, uid)`、`bondTracker(appId, uid)`。
- `waitFor(check, { interval = 100, timeout = 5000 })`：輪詢到 `check()` 為真回傳 `true`，逾時回傳 `false`。
- `loadToolboxMenu(toolId, options)`：載入 `/monster-strike-toolbox/tools.js` 後重建 `.toolbox-items-list`（或 `.toolbox-list`）的連結，保留 `.toolbox-home`，現行工具加 `active` 與「(現行)」；讀不到就保留 HTML 內的連結。`options`：`fallbackTool`、`toolsUrl`、`listSelector`、`itemClass`、`activeAsDiv`、`currentLabel`。
- `buildToolboxMenuHtml(tools, options)`、`renderToolboxMenu(list, tools, options)`、`filterValidTools`、`escapeHtml`：選單重建的底層函式。

測試：`node --test tests/`。

---

## 📂 工具箱首頁的檔案

```
.
├── index.html      # 入口首頁（卡片模板、登入區塊、Firebase SDK 載入）
├── style.css       # 樣式（CSS 變數、動畫、RWD、登入元件）
├── tools.js        # 工具清單（卡片的名稱、說明、網址、圖示與主題色）
├── script.js       # 互動腳本（產生卡片、3D 傾斜效果、登入狀態管理）
├── shared/         # 五個工具共用：firebase.js、shared.js
├── tests/          # node --test 測試
├── CHANGELOG.md    # 更新日誌
└── README.md       # 專案說明
```

---

## 🛠 技術架構

- **HTML5**：語意化結構。
- **CSS3**：CSS 變數、Grid / Flexbox、`@keyframes` 動畫、媒體查詢。
- **JavaScript**：原生 Vanilla JS，無需建置工具。
- **外部資源（CDN）**：
  - Firebase Authentication SDK (11.6.1)
  - Bootstrap Icons (1.11.3)
  - Google Fonts：Noto Sans TC

### 關於 Firebase 設定
`index.html` 內的 Firebase 設定（`apiKey` 等）是網頁端用的識別資訊，本來就會出現在前端程式碼中，**不屬於機密**。實際的資料安全由 Firebase 的授權網域設定與 Firestore 安全規則把關。

---

## 📝 授權與備註

- 本專案為非官方粉絲製作工具，與 MIXI 無直接關聯。
- 字體使用 Google Fonts (Noto Sans TC)。
- 本工具由 AI 協助撰寫。
