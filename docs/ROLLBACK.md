# 回滾方式

> 各元件壞掉時怎麼退回上一版。進度板「回滾」欄只寫摘要，細節以本檔為準。
> 「退程式」可直接做；「還原資料」會覆蓋正式資料、不可復原，一律先問使用者（2026-12-10）。

| 元件 | 退程式 | 還原資料（先問使用者） |
|---|---|---|
| toolbox 工具箱 | `git revert` 壞掉的 commit 後 push，GitHub Pages 自動重新部署；對照用 tag `v<版本>`。`theme.css`、`shared/` 是五個工具共用：退版時各工具引用它們的 `?v=` 也要換成新號碼，否則使用者會繼續拿到快取裡的壞版本 | 持有清單（我的角色）：併入雲端前自動下載的 `owned_cloud_backup_*.json` 可對照內容；目前沒有頁面能直接載回，誤刪的先到「我的角色」垃圾桶還原 |
| gacha 抽蛋統計 | 同上 | 「下載／載入備份」JSON 還原 |
| fruit-assign 果實分配 | 同上 | 存檔衝突自動下載 JSON 備份，可「載入備份」還原 |
| gacha-data 轉蛋資料庫 | 程式與 json：`git revert` 後 push；爬蟲壞掉先停用 workflow | Firestore 共用資料：爬蟲每日備份到 `backup/firestore/`，先用 Actions「備份比較（只讀）」確認，再在本機用 `scraper/restore.js --yes` 還原 |
| bond 羈絆場次 | `git revert` 後 push | JSON 下載／載入還原（登出、載入備份前會自動下載備份） |

通用：`git revert <壞掉的 commit>` 後 push，GitHub Pages 自動重新部署；對照上一版用 `git diff <上一版 tag> HEAD`（gacha、fruit-assign、bond 的 tag 是 `gacha-v`、`fruit-v`、`bond-v` 前綴，加 `-- <子資料夾>` 只看該工具）。

合併 repo（2026-12-07）整個退回：工具箱 `git revert bc02468` 與三個 subtree 合併提交；舊 3 repo 在 GitHub 取消封存（Settings → Unarchive）後 `git revert` 轉址提交，舊網址即恢復原工具；gacha-data `git revert 32cc843`。
