# 回滾方式

> 各元件壞掉時怎麼退回上一版。進度板「回滾」欄只寫摘要，細節以本檔為準。

| 元件 | 回滾方式 |
|---|---|
| toolbox 工具箱 | `git revert` 壞掉的 commit 後 push，GitHub Pages 自動重新部署；對照用 tag `v<版本>` |
| gacha 抽蛋統計 | 同上；使用者資料用「下載／載入備份」JSON 還原 |
| fruit-assign 果實分配 | 同上；存檔衝突自動下載 JSON 備份，可「載入備份」還原 |
| gacha-data 轉蛋資料庫 | 程式與 json：`git revert` 後 push；爬蟲壞掉先停用 workflow；Firestore 共用資料：爬蟲每日備份到 `backup/firestore/`，先用 Actions「備份比較（只讀）」確認，再在本機用 `scraper/restore.js --yes` 還原 |
| bond 羈絆場次 | `git revert` 後 push；使用者資料用 JSON 下載／載入還原（登出、載入備份前會自動下載備份） |

通用：`git revert <壞掉的 commit>` 後 push，GitHub Pages 自動重新部署；對照上一版用 `git diff v<上一版> HEAD`。
