# 主對話交接（2026-12-07，local_537d6e2b 交棒）

## 已完成
- 持有角色階段 1、2、3 都上線：toolbox 1.8.0、gacha-data 1.14.0、gacha 1.13.0、fruit-assign 2.0.0（v2.0.0，3a719da，93 測試）。
- 果實 2.0 真登入實測（本機預覽 localhost:8001、使用者本人登入）：升級「羽入」→ 雲端 `schema: 2`、77 個 unit（有來源 65、無來源 12）、4 組同名配對正確、舊欄位全留；梨花、沙都子選「保留舊版唯讀」，只多 `ownedMigrationDeferred`，2.0 裡編輯控制全停用。
- 開發筆記 `monster-strike-fruit-assign/docs/notes/fruit-assign/2026-12-07-改用持有角色清單.md`；CHANGELOG、README、INTERFACES 已更新。
- 暫存 `_work/`（試搬備份複本、main worktree）已清。

## 未完成／下一步
0. 「我的角色」連到名冊＋改名（進度板待決第一條）：交 Codex → Sonnet 審 → 本機假資料實測 → 改前改後截圖給使用者同意 → 上線。改名同步（toolbox 1.9.0、gacha 1.14.0、fruit 2.1.0）與形態名稱合併（gacha-data 1.15.0、gacha 1.15.0、fruit 2.2.0）已上線。
1. （已完成 12-07）梨花、沙都子在線上升級：雲端梨花 74 個 unit（有來源 52）、沙都子 71（有來源 49），同名配對 81 組照預設（使用者決定），無重複連結，兩個存檔重新整理後可編輯。
2. （已完成 12-07）抽卡統計「一次加入」：加入 838 隻（羽入 279、梨花 285、沙都子 274，和試搬報告一致），無重複來源、沒多建帳號；果實「加入角色」可加入區已有角色（沙都子 274）。
3. `canTrashUnit`（果實還在用的角色在別的工具不能丟垃圾桶）：使用者 12-07 決定先放著，實際使用常誤丟再規劃（要改共用介面）。
4. 階段 4：觀察一段時間後刪果實舊欄位與舊匯入程式。

## 未驗證
- 本機升級後再登入的改指流程（真帳號）、真手機。

## 注意
- 本機 `node --test` 可直接跑；Codex 沙箱裡要加 `--test-isolation=none`。
- fruit-assign 用絕對路徑引用 `/monster-strike-gacha/notes.js`、`owned-sync.js`、`/monster-strike-toolbox/shared/*`：這些檔改介面時 fruit-assign 會跟著受影響。
- 沒有在跑的背景工作。
