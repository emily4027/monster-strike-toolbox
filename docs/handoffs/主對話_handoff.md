# 主對話交接（2026-12-07，local_b3d7353a 交棒）

## 已完成
- 持有角色階段 1、2 上線：toolbox 1.8.0、gacha-data 1.14.0、gacha 1.13.0（tag 已推、線上檔案相符）。
- 階段 3（果實分配 2.0.0）在 fruit-assign 分支 `owned-stage3`，本機提交、未 push：
  - 97c1e1a 搬移計畫＋試跑腳本、b1d581c 同名自動配對（使用者決定，見設計書「決定」6）、15e4153 applyMigration、3f7e846 2.0 執行邏輯＋升級畫面＋加入角色視窗（Codex）、5dc6251 修正審查 13 項（Codex）。
  - 93 測試全過；用使用者真實備份試搬：3 帳號 222 隻、有來源 166（含配對 85）、無來源 56；之後抽卡「一次加入」補 838 隻，本機瀏覽器端到端實測無重複。
  - 報告：`E:\Computer Science\Data\Monster-Strike\outputs\2026-12-07-階段3試搬\migration-report.md`；截圖：`...\outputs\2026-12-07-果實2.0截圖\`（已傳給使用者）。

## 未完成／下一步
1. 等使用者看果實 2.0 截圖同意（改設計）。
2. 真登入、真 Firestore 實測（使用者本人登入狀態升級；本機升級後再登入的改指流程）——上線前最好做一次，或上線後由使用者先在一個存檔試。
3. 寫開發筆記 `monster-strike-fruit-assign/docs/notes/fruit-assign/2026-12-07-改用持有角色清單.md`（四段）；CHANGELOG 2.0.0 標題補日期（Codex 已寫草稿，核對內容）。
4. 合併 `owned-stage3` → main、升 2.0.0、打 tag、push；INTERFACES 持有角色列補「fruit-assign 2.0.0 起」。
5. 未做：`canTrashUnit`（果實還在用的角色在別的工具不能丟垃圾桶）要改共用介面，另規劃。加入視窗搜尋框樣式陽春，可順手套既有輸入框樣式。

## 暫存（用完要清）
- `E:\Computer Science\Github\Monster-Strike\_work\stage3-test\`：使用者備份的複本（給本機伺服器 catalog 讀），測完刪。
- `E:\Computer Science\Github\Monster-Strike\_work\fruit-main\`：fruit-assign main 的 git worktree（改前截圖用），用完 `git -C monster-strike-fruit-assign worktree remove ../_work/fruit-main`。
- 本機測試方式：preview `catalog`（port 8001），在瀏覽器 localStorage 寫入 `_work/stage3-test/*.json` 造 1.x 存檔（做法見本對話：鍵 `ms.fruit.<slot>_<欄位>`、預設存檔不加前綴；`gachaRecords` 放抽卡紀錄）。

## 注意
- Codex 寫入權限已修好（共用主對話處理）；但 Codex 寫不進 `E:\Computer Science\Data\` 的輸出目錄，試搬由主對話自己跑。
- 本機 `node --test` 可直接跑；Codex 沙箱裡要加 `--test-isolation=none`。
- 沒有在跑的背景工作。
