# 主對話交接（2026-12-24，由 local_025e33b4-3be3-4eb4-ba52-5c40214c114c 更新）

## 已完成（全部已提交、已推送、已打 tag；沒有改到一半的檔案）
- 使用者的交辦「審查完修好就上線，一直做到清單完成」做完了；正本 `docs/reports/全面審查修正清單_2026-12-22.md`，剩的都是緩做、不做或等使用者。
- 線上版本：toolbox 1.25.0、gacha 1.28.0、fruit 2.17.0、bond 1.11.0（12-24 晚上由 local_53ef1e04 更新）；gacha-data 由專屬對話負責（見 [交接](gacha-data_handoff.md)），正在發一版換共用檔版本號。

## 下一步
1. 使用者用真帳號在抽卡、果實、羈絆各改一處，看有沒有「已同步雲端」。存檔失敗就先懷疑資料庫規則：主控台「規則」時間軸選 2026-11-03 那版重新發布即可退回；再查是哪個欄位沒放行。
2. App Check：12-24 已上線、只觀察（toolbox 1.25.0）。約一週後看主控台「已驗證」比例再問使用者要不要開強制；不可自行開啟。見 [筆記](../notes/toolbox/2026-12-24-AppCheck只觀察.md)。
3. 雲端環境：設定檔在上層資料夾 `雲端環境\`（不進 repo，含個人規則）。使用者照 `設定步驟.md` 建立環境並貼回測試結果後，協助調整；全域規則或 TEAM.md 改過要先重跑 `build.py`。
4. 看爬蟲一天三次有沒有都跑（GitHub 常晚幾小時，晚 7 小時也遇過），有問題交 Gacha-data 對話。
5. 使用者實際用過後回報的問題；使用者問過版本號要不要壓縮：建議舊號不改、小改動湊一批再發，還沒定案。

## 這批的教訓
- 改登出、清本機資料、合併修改時，一定要測「兩個分頁同開、只有一頁登出、別台同時改」，並用審查者自己寫的隨機測試和舊版對照。
- 上限要用程式自己會產生的最長值來定（果實升級存檔的帳號編號有三、四百字）。
- 幾個代理共用同一個暫存區，會互相清掉檔案：交辦時指定各自的資料夾，只准刪自己的。開模擬器用不跳視窗的方式，用完就關。
- worktree 旁邊沒有 `monster-strike-gacha-data` 時，抽卡、果實測試會失敗：複製成並排再跑。

## 待排：小試 playwright-cli（不急）
來源：「共用｜影片文章」12-22 轉交，轉述使用者同意小試；還沒開始、沒安裝。安裝前先跟使用者確認一次（套件名稱、來源、下載大小）。
- 目標：用它的 WebKit＋iPhone 尺寸，看能不能抓到現有做法看不到的問題，回答「留／不留」。只挑一頁，建議羈絆「今天一起打」（Safari 未測）。
- 產出：WebKit 與 Chromium 同尺寸截圖對照、主要操作各點一次、裝了多少 MB、一次檢查多久、留或不留的理由；附實際指令輸出，寫明 WebKit 模擬不等於真 iPhone Safari、哪些仍要真手機測。
- 不做：不改網頁程式（問題先列出來）、不登入真帳號、不寫 Firestore（用本機預覽）、不接 CI、不寫成規則、不推到其他頁、不用 `--extension` 連使用者的 Chrome。
- 回滾：不放進 repo 的正式依賴；不留就移除套件和這次下載的瀏覽器檔；用完關瀏覽器與本機伺服器。
- 資料：https://github.com/microsoft/playwright-cli （指令以 README 為準）；評估紀錄在 `E:\Computer Science\Claude\docs\media-log.md` 最後一列。
- 做完或卡住時傳一則給 `local_b92bc5ca-8b69-4113-826b-d3e0c024dfd1`（留／不留＋一句理由）。

## 等使用者
見修正清單「等使用者」四項（彩獸神祭改本家、取消亞絲娜名稱修正、羈絆換日歸零實測、Firebase 用量與自動索引）。

## 還沒驗證
- 都沒用真帳號、真手機測；雲端情境用假雲端＋無頭 Chrome 模擬。登入時問我那批，審查後的修正有補測試與實測，沒有再送審。
- Safari、Firefox。

## 做法（使用者已定案）
- 改版與美觀調整交給誰、用什麼強度：照 `~/.claude/skills/delegation/codex-models.md`（正本，這裡不抄）。
- 設計稿附錄若已是實測過的定稿程式（首頁就是），直接套用再交 Codex 審，可省一次施工。
- 改版一定先給改前改後截圖，使用者同意才提交、上線。
- 工具箱發版要同步改 `index.html`、`help.html` 的版本字串（測試會擋）；改到各工具的 `script.js` 或 `shared.js` 時，也要改各頁 `?v=`。
- 發版前根目錄與各工具的測試都要跑。

## 限制與教訓
- 換版本號只能換 `?v=舊版本` 這種帶前綴的字串（曾把 `firebasejs/11.6.1` 換壞，羈絆登入斷了約兩個半小時）；`fruit-assign/tests/layout.test.js` 也寫死版本。發版後用真瀏覽器查 404，狀態要變成「未登入・僅存本機」。
- 先推 toolbox 再推 gacha-data；`shared.js`、`theme.css`、`owned.js`、`sync-doc.js` 有改，五個工具引用的 `?v=` 都要換。
- 審查報告（下面的 outputs 資料夾）含弱點細節，不提交進公開 repo。
- 改到任何個人資料格式時要一起看 `backup.js`。

## 工具
- 假雲端真頁面測試：`E:\Computer Science\Data\Monster-Strike\outputs\2026-12-22-全面審查\回歸工具\假雲端頁面測試\`（先在上層資料夾起 8022 伺服器；`q1.mjs gacha|fruit`、`q3.mjs`、`w1.mjs`、`v1.mjs` 測登入視窗與羈絆，`fuzz.cjs 300`、`fuzz-gacha.cjs`、`fuzz-fruit.cjs` 測存檔流程，`n1.mjs` 測帳號改名連動；路徑寫死暫存資料夾的要改）。
- 歷史公告解析比對：同一個 `回歸工具\` 資料夾（222 篇，不公開）。
- 本機預覽：在上層資料夾起 `jwebserver -p 8001`，用完關。
- 說明圖 `docs/help-shots/shoot.mjs`；整頁對照圖 `docs/help-shots/full.mjs`；模擬登入服務慢 `docs/help-shots/slow-login.mjs`。
- 拍改前版本：`git worktree add ../_head HEAD`，再設 `HELP_BASE=http://127.0.0.1:8001/_head/`，用完移除 worktree。
- 兩台裝置同步實測：審查留下的 `outputs\2026-12-22-全面審查\gacha\scripts\t04-sync.mjs` 等（要先在上層資料夾起 port 8022 的伺服器；`lib.mjs` 的 DIR 指向暫存資料夾，搬走後要改；Chrome 設定檔會快取 script.js，改程式後先刪它的 Cache）。
- 用腳本改檔時注意 `gacha/script.js`、`fruit-assign/script.js` 可能是 CRLF，字串比對前先統一換行。
- Codex：`codex exec -m gpt-6.3-astra -c model_reasoning_effort=<low|medium> -s read-only|workspace-write - < 提示檔`；在上層資料夾跑要加 `--skip-git-repo-check`；用背景執行，不用 nohup。

## 背景工作
- 無。
