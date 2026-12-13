# 更新日誌 (Changelog)

本專案所有重大變更都會記錄於此文件。
格式參考 [Keep a Changelog](https://keepachangelog.com/zh-TW/1.1.0/)。

## [1.12.0] - 2026-12-13

- 新增使用說明：首頁加「使用說明」入口與說明頁 help.html（首頁 4 步，連到三個工具的「怎麼用」）；共用樣式 theme.css 新增 .ms-howto（只加新 class）；截圖腳本 docs/help-shots/（匿名範例資料）。回滾到上一版 1.11.0。

## [1.11.0] - 2026-12-13

- 改版（6.3 Astra 試作、使用者看手機與桌機截圖同意）：頁首縮成一行；首頁工具卡變矮、整張可點；手機工具列改放頁首／頁尾隨頁捲動，不再壓住內容；工具選單用線條圖示。回滾到上一版 1.10.2。

## [1.10.2] - 2026-12-09

- 修正：選「淺色」時，手機瀏覽器開了網頁深色模式仍會把五個工具強制染黑；改宣告「只用淺色」。回滾到上一版 1.10.1。

## [1.10.1] - 2026-12-09

- 首頁去 AI 味（參考 unslop，CC BY 4.0）：卡片改線條圖示、拿掉色條、標題 900→700、「前往使用」平時中性滑過才變代表色；回滾到上一版 1.10.0。

## [1.10.0] - 2026-12-07

- 三個工具併入工具箱 repo，統一從此網址進入 https://emily4027.github.io/monster-strike-toolbox/；回滾到上一版 1.9.0。

## [1.9.0] - 2026-12-07

### 新增 (Added)
- 持有角色清單新增 `renameUnit(data, accountId, id, { name, cid, fromName, fromK, now })`：改角色名稱與名冊編號，可一併改抽卡來源名稱與序號；保留 id、註記、狀態。給抽卡統計與果實分配的「改名兩邊同步」用。

回滾：`git revert` 本版提交，回到 1.8.0（資料格式不變）；抽卡統計 1.14.0、果實分配 2.1.0 依賴本版，要一起退。

## [1.8.0] - 2026-12-07

### 新增 (Added)
- 持有角色清單 `shared/owned.js`（瀏覽器 `MSOwned`）：帳號與角色的新增、改名、排序、註記、丟垃圾桶與還原；逐隻依 id 三方合併；未登入存本機 `ms.shared.ownedRoster`，登入存 Firestore `owned_data/`，登入時本機併入雲端（換 Google 帳號要先確認）。
- `update`（以最新清單重算）與 `addGachaUnits`（批次加入抽卡來源角色），給抽卡統計用。
- `shared.js` 的 `PATHS` 新增 `ownedAccounts`、`ownedUnits`。

## [1.7.0] - 2026-11-28

### 新增 (Added)
- 外觀切換：懸浮工具箱選單最下面多「☀️ 淺色／🌙 深色／🖥️ 系統」三選一，5 個工具共用設定 `localStorage['ms.shared.theme']`（`light`／`dark`；跟隨系統就刪掉 key），套用到 `html[data-theme]`（跟隨系統就移除屬性）。`shared.js` 新增 `getThemePref`、`setThemePref`、`applyTheme`、`initThemeSwitch` 等；別的分頁改了也會跟著換。
- 各工具 `<head>` 在 `theme.css` 前加一行內聯碼先套用設定，開頁不閃。
- 工具箱首頁右下角新增「外觀」按鈕（首頁沒有工具選單，只放外觀切換）。

### 修正 (Fixed)
- 果實分配桌機版展開工具箱時，半透明的停用「復原／重做」按鈕蓋在選單上（1.6.0 調整順序後出現）：工具箱外框加 `z-index`。
- `renderToolboxMenu` 重建選單時保留外觀切換。

## [1.6.0] - 2026-11-28

### 新增 (Added)
- `shared/shared.js` 新增 `MSShared.initToolboxFloat()`，載入時自動執行：懸浮工具箱點按鈕開／關，點選單外的地方或按 Esc 關閉，按鈕帶 `aria-expanded`／`aria-controls`。綁過的外框標 `data-toolbox-bound`，各工具 HTML 的備援不會重綁。兩種結構（`.toolbox-menu-wrapper`、fruit 的 `.toolbox-container`）都支援。

### 變更 (Changed)
- `theme.css`：工具箱按鈕開著時變強調色、箭頭 ▴ 換成 ✕；拿掉「滑鼠移上去／取得焦點就展開」，改成只看 `.is-open`。
- `theme.css`：懸浮按鈕順序統一，不看 HTML 順序——工具箱最靠角落，其次 GitHub，各工具自己的按鈕（復原／重做）在最外側；桌機由下往上、手機由右往左。

## [1.5.0] - 2026-11-28

### 新增 (Added)
- 首頁與懸浮選單支援附屬工具：`tools.js` 新增選填欄位 `parent`（主工具 id）。有 `parent` 的不產生獨立卡片，改成主工具卡片下緣的小入口；選單裡排在主工具正後方並縮排（`toolbox-sub` class）。parent 找不到時退回一般項目。
- 加入「羈絆場次工具」與「轉蛋資料庫」（抽卡統計的附屬工具）。

### 變更 (Changed)
- 首頁工具卡片由 `<a>` 改為 `<div>`，主連結放在標題並撐滿整張卡片（避免巢狀連結），外觀與 3D 傾斜效果不變；整張卡片顯示手指游標。
- `theme.css`：果實分配的選單（`.toolbox-link`）附屬項目也會縮排。
- 新增 `firestore.rules`：Firebase 主控台現行安全規則的副本（使用者只能讀寫自己的資料、共用資料只有管理員可寫、管理員名單前端不能寫）。

## [1.4.0] - 2026-11-28

### 新增 (Added)
- **共用檔案 `shared/`**：`shared/firebase.js`（唯一一份 Firebase 設定與初始化，SDK 11.6.1，匯出 `app`、`auth`、`firebaseConfig`）與 `shared/shared.js`（`window.MSShared`：Firestore 路徑常數 `PATHS`、`waitFor`、懸浮工具箱選單 `loadToolboxMenu`）。其他工具之後可改為引用，不必各貼一份。
- `tests/shared.test.js`：`node --test tests/` 涵蓋 `waitFor`、`PATHS`、選單重建。

### 變更 (Changed)
- 首頁的 Firebase 改由 `shared/firebase.js` 載入；等待 Firebase 就緒改用 `MSShared.waitFor`（行為不變，仍最多等 5 秒）。

## [1.3.1] - 2026-11-27

### 變更 (Changed)
- `theme.css` 加上「銜接層」：Bootstrap 表單、表格（含 `table-light`）、清單、視窗、按鈕，懸浮工具箱選單、雲端狀態燈接到共用變數；用 `hidden` 屬性切換的登入區不會被共用樣式蓋掉。原本 gacha、bond、gacha-data 各寫一份，現在只留這一份。
- 抽卡統計的活動類型篩選按鈕保留各自的分類顏色。

## [1.3.0] - 2026-11-27

### 新增 (Added)
- **共用風格 `theme.css`**：五個工具共用的 CSS 變數（顏色、字級、間距、圓角、陰影）、深色模式（跟隨系統，也可用 `html[data-theme]` 手動切換）與共用元件（頁首、登入區、按鈕、表單、卡片、表格、浮動列），類別一律 `ms-` 開頭。各工具只覆寫強調色 `--ms-accent`。
- `theme-demo.html`：共用元件示範頁，可切換深淺色與各工具強調色。

### 變更 (Changed)
- 首頁改用共用風格：頁首改為圖示＋標題＋一句說明，登入按鈕改為「用 Google 登入」，工具卡片頂端一條代表色、「前往使用」用代表色按鈕，支援深色模式。
- GitHub 連結改到浮動列：手機在底部固定一列並預留空間，桌機在右下角。

## [1.2.0] - 2026-11-06

### 變更 (Changed)
- **工具卡片改由清單產生**：新增 `tools.js`，集中設定每個工具的名稱、說明、網址、圖示與主題色，首頁卡片由 `script.js` 依清單自動產生。新增工具只要在 `tools.js` 加一筆，不需要再改 `index.html` 與 `style.css`。
- 卡片配色改用共用的 `--card-color` / `--card-bg` 變數，取代原本各工具分開的 `.card-fruit` / `.card-gacha` 樣式與 `:root` 主題色。

## [1.1.2] - 2026-11-04

### 修正 (Fixed)
- Firebase SDK 載入超時（5 秒）時，登入按鈕會停用，隱私權提示改為顯示「登入服務暫時無法使用，請重新整理頁面」，不再出現點了沒反應的按鈕。
- 已有登入快取但 Firebase 載入失敗時，頭像照常顯示，點擊時改為提示登入服務無法使用。
- 頭像預設圖改用 Bootstrap Icons 的人像圖示（原本的 via.placeholder.com 已停止服務），Google 頭像載入失敗時也會自動改用此圖示。
- 登入失敗訊息改為使用者看得懂的說明：自行關閉登入視窗時不再跳出提示；彈出視窗被擋下時提示允許彈出視窗；其他錯誤附上錯誤代碼。開發用的提示改為只輸出到 console。

### 變更 (Changed)
- 登入後的使用者資訊區塊改為 `<button>`，可用鍵盤（Tab + Enter）登出，並加上鍵盤焦點外框。
- 頁尾版權年份改為自動帶入當年（2025–今年）。
- 移除 `index.html` 中已過時的「請記得替換 href」註解。

## [1.1.1] - 2026-11-04

### 修正 (Fixed)
- 修正網路較慢、Firebase SDK 超過 0.5 秒才載入完成時，登入與登出按鈕沒有反應的問題；改為每 100ms 檢查一次，最多等待 5 秒。

### 文件 (Docs)
- 更正 README 中的 Firebase SDK 版本（9.23.0 → 11.6.1）。

## [1.1.0] - 2026-11-03

### 新增 (Added)
- **Google 登入 (Firebase Authentication)**：
  - 頁首新增「登入」按鈕，使用 Google 帳號選擇視窗登入。
  - 登入後顯示頭像與名稱（膠囊樣式），點擊並確認後可登出。
  - 新增隱私權提示：登入僅用於雲端儲存工具資料，電子郵件不會公開。
- **GitHub 專案連結**：右上角新增 GitHub 圖示，可前往原始碼。
- 引入 Bootstrap Icons，用於登入、登出與 GitHub 圖示。

### 變更 (Changed)
- **登入狀態快取**：以 sessionStorage 暫存登入狀態（含頭像與名稱），重新開啟頁面時立即顯示，避免登入按鈕閃爍；實際狀態仍以 Firebase 回報為準，登入過期時自動修正畫面。

## [1.0.0] - 2025-11-23

### 正式上線 (Initial Release)
- 工具箱入口頁，收錄「果實分配計算機」與「抽卡統計工具」。
- **3D 傾斜卡片效果**：卡片依滑鼠位置傾斜，裝飾圓圈具視差位移。
- **動態背景**：緩慢旋轉的柔光漸層。
- **響應式設計 (RWD)**：電腦版多欄、手機版單欄。
- 以 CSS 變數管理各工具的主題色（果實為綠色、抽卡為藍紫色）。
