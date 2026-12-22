# 主對話交接（2026-12-22，由 local_34d81cce-6b38-4802-931e-f161deab1f38 更新）

## 已完成（全部已提交、已推送、已打 tag；沒有改到一半的檔案）
- Opus 5.6 全面審查（五工具＋雲端硬碟評估）完成；使用者說「照優先順序開始修」。清單與狀態：`docs/reports/全面審查修正清單_2026-12-22.md`（正本，修完一批就更新）。
- 第 1 批已上線：bond 1.6.1、gacha 1.21.0、fruit 2.10.2、toolbox 1.15.1、gacha-data 1.24.1，和聖誕節轉蛋 6 場。

- 第 2 批已上線：toolbox 1.16.0、gacha 1.22.0、fruit 2.11.0、bond 1.7.0、gacha-data 1.25.0。
- 第 3 批已上線：toolbox 1.17.0、gacha 1.23.0、fruit 2.12.0、bond 1.8.2、gacha-data 1.26.0（tag 都打了，線上八頁打開沒有錯誤）。
- 第 4 批第 1 項已上線：toolbox 1.18.0「備份與還原全部工具」（`backup.js`；改到任何個人資料格式時要一起看它）。
- 第 4 批：共用登入按鈕（toolbox 1.19.0）、持有清單包裝合一與公用資料改讀檔案（toolbox 1.20.0、gacha-data 1.27.0，排程實跑成功）已上線。
- 教訓：換版本號只能換 `?v=舊版本` 這種帶前綴的字串（羈絆曾把 `firebasejs/11.6.1` 換壞，登入斷了約兩個半小時）；發版後要用真瀏覽器查 404，狀態要變成「未登入・僅存本機」。

## 下一步
1. 第 3 批剩 S4（併入第 4 批）、S19（不急）。
2. 第 4 批第 2 項：共用登入按鈕已上線（toolbox 1.19.0）；包裝合一與公用資料改檔案也完成；接著共用存檔流程（羈絆試點由 Fable 子代理做，改到 `shared/sync-doc.js`、`bond/`，未提交）→ 抽卡 → 果實，再做切回分頁只下載有變的、S4「登入時問我」視窗（先給圖）。使用者 12-22 說有重置券、不用等額度，在同一個對話繼續做。使用者 12-22：「審查完修好就上線，一直做到清單完成」；一個工具一批，免問。
3. 12-23 看 gacha-data 的 Actions：一天三次（約 12:17、18:17、23:17，GitHub 常晚幾小時）有沒有跑、測試關卡有沒有過。12-22 已自動跑成功一次、1.27.0 後手動跑成功一次。
4. 週報 `docs/reports/feedback_2026-12-20.md`（未追蹤、不是主對話建的）還沒處理；週報處理到：無紀錄，從這份開始。
5. 回歸工具（不公開）：`E:\Computer Science\Data\Monster-Strike\outputs\2026-12-22-全面審查\回歸工具\`（222 篇歷史公告與新舊解析比對）。
6. Codex 5 小時額度滿時改由 Sonnet 子代理審（照 delegation 四欄）。
7. 前任主對話 local_a9d7da5d 封存失敗（遠端控制從手機開的，被 hook 擋），留給 app 自動封存，不必再試。

## 待排：小試 playwright-cli（不急，排在修正清單手上那批之後）
來源：「共用｜影片文章」12-22 轉交，轉述使用者同意小試；還沒開始、沒安裝。安裝前先跟使用者確認一次（套件名稱、來源、下載大小）。
- 目標：用它的 WebKit＋iPhone 尺寸，看能不能抓到現有做法看不到的問題，回答「留／不留」。只挑一頁，建議羈絆「今天一起打」（Safari 未測）。
- 產出：WebKit 與 Chromium 同尺寸截圖對照、主要操作各點一次、裝了多少 MB、一次檢查多久、留或不留的理由；附實際指令輸出，寫明 WebKit 模擬不等於真 iPhone Safari、哪些仍要真手機測。
- 不做：不改網頁程式（問題先列出來）、不登入真帳號、不寫 Firestore（用本機預覽）、不接 CI、不寫成規則、不推到其他頁、不用 `--extension` 連使用者的 Chrome。
- 回滾：不放進 repo 的正式依賴；不留就移除套件和這次下載的瀏覽器檔；用完關瀏覽器與本機伺服器。
- 資料：https://github.com/microsoft/playwright-cli （指令以 README 為準）；評估紀錄在 `E:\Computer Science\Claude\docs\media-log.md` 最後一列。
- 做完或卡住時傳一則給 `local_b92bc5ca-8b69-4113-826b-d3e0c024dfd1`（留／不留＋一句理由）。

## 等使用者
見修正清單「等使用者」三項（取消亞絲娜名稱修正、羈絆換日歸零實測、Firebase 用量與自動索引）。

## 還沒驗證
- 這批都沒用真帳號、真手機測；雲端情境用假雲端＋無頭 Chrome 模擬。抽卡第二輪審查的修正有補測試與實測，沒有再送審。
- Safari、Firefox。

## 做法（使用者已定案）
- 改版與美觀調整交給誰、用什麼強度：照 `~/.claude/skills/delegation/codex-models.md`（正本，這裡不抄）。
- 設計稿附錄若已是實測過的定稿程式（首頁就是），直接套用再交 Codex 審，可省一次施工。
- 改版一定先給改前改後截圖，使用者同意才提交、上線。
- 工具箱發版要同步改 `index.html`、`help.html` 的版本字串（測試會擋）；改到各工具的 `script.js` 或 `shared.js` 時，也要改各頁 `?v=`。
- 發版前根目錄與各工具的測試都要跑。

## 工具
- 本機預覽：在上層資料夾起 `jwebserver -p 8001`，用完關。
- 說明圖 `docs/help-shots/shoot.mjs`；整頁對照圖 `docs/help-shots/full.mjs`；模擬登入服務慢 `docs/help-shots/slow-login.mjs`。
- 拍改前版本：`git worktree add ../_head HEAD`，再設 `HELP_BASE=http://127.0.0.1:8001/_head/`，用完移除 worktree。
- 兩台裝置同步實測：審查留下的 `outputs\2026-12-22-全面審查\gacha\scripts\t04-sync.mjs` 等（要先在上層資料夾起 port 8022 的伺服器；`lib.mjs` 的 DIR 指向暫存資料夾，搬走後要改；Chrome 設定檔會快取 script.js，改程式後先刪它的 Cache）。
- 用腳本改檔時注意 `gacha/script.js`、`fruit-assign/script.js` 可能是 CRLF，字串比對前先統一換行。
- Codex：`codex exec -m gpt-6.3-astra -c model_reasoning_effort=<low|medium> -s read-only|workspace-write - < 提示檔`；在上層資料夾跑要加 `--skip-git-repo-check`；用背景執行，不用 nohup。

## 背景工作
- 無（8022 測試伺服器已關、`_head` 工作樹已移除）。
