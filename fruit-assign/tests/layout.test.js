const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = read('index.html');
const js = read('script.js');
const css = read('style.css');
const REQUIRED_IDS = [
    'undoBtn', 'redoBtn', 'mainTitle', 'cloudStatus', 'cloudStatusText',
    'google-login-btn', 'user-info', 'user-avatar', 'user-display-name', 'logout-btn',
    'saveSlotSelect', 'renameSlotBtn', 'addSlotBtn', 'deleteSlotBtn', 'saveData',
    'loadFile', 'loadData', 'resetAllData', 'howto', 'ownedUpgradeBtn',
    'ownedSlotNotice', 'mobileTabs', 'mobileAssignCount', 'newCharacter', 'addCharacter',
    'gachaImportBtn', 'showCharacterList', 'characterCount', 'resetCharacterList', 'storageCharCount',
    'tab-overview', 'attackFruitsOverview', 'otherFruitsOverview', 'newFruitName', 'newFruitCategory',
    'addFruit', 'deleteFruitBtn', 'tab-bank', 'bankFruitSelectors', 'resetBank',
    'tab-storage', 'newStorageChar', 'addStorageChar', 'searchStorageChar', 'showFourthStorage',
    'fourthCountStorage', 'storageTable', 'storageTableBody', 'uncompletedCharCount', 'searchCharacter',
    'fourthCountMain', 'sortCharacterBy', 'filterModeCheckbox', 'hideCompletedCheckbox', 'showFourthMain',
    'nameModeGroup', 'nameModeSelect', 'presetCharacter', 'presetBtn1', 'presetBtn2',
    'presetBtn3', 'presetBtn4', 'resetPresetCharacter', 'resetAssignments', 'autoTagCharacters',
    'fruitTable', 'fruitTableBody', 'characterModal', 'modalCharacterSearch', 'characterList',
    'deleteFruitModal', 'deleteFruitSelect', 'confirmDeleteFruit', 'fruitTransferModal', 'transferSourceMessage',
    'storageSourceSelector', 'storageSourceSlotSelect', 'transferDestinationType', 'transferTargetContainer', 'transferTargetSelect',
    'confirmTransferBtn', 'pullFruitModal', 'pullFruitMessage', 'pullSourceSelect', 'confirmPullBtn',
    'ownedJoinModal', 'ownedJoinTitle', 'ownedJoinAccount', 'ownedJoinDatesNotice', 'ownedJoinSearch',
    'ownedJoinList', 'ownedJoinCount', 'ownedJoinSelectedOnly', 'ownedJoinMain', 'ownedJoinStorage',
    'ownedUpgradeModal', 'ownedUpgradeTitle', 'ownedUpgradeStatus', 'ownedBackupLink', 'ownedUpgradePreview',
    'ownedBackupReady', 'ownedUpgradeApply', 'gachaImportModal', 'gachaImportSource', 'gachaImportTarget',
    'gachaAccountSelect', 'gachaChangeAccountBtn', 'gachaShowDate', 'giCountPending', 'giCountImported',
    'giCountTrash', 'gachaImportList', 'confirmGachaImportBtn', 'choiceModal', 'choiceTitle',
    'choiceMessage', 'choiceButtons', 'alertModal', 'alertTitle', 'alertMessage',
    'alertOkBtn', 'confirmModal', 'confirmTitle', 'confirmMessage', 'confirmCancelBtn',
    'confirmOkBtn', 'inputModal', 'inputTitle', 'inputMessage', 'inputField',
    'inputCancelBtn', 'inputOkBtn',
];

test('保留 2.8.0 所有 id，所有元素的 id 唯一', () => {
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of REQUIRED_IDS) assert.ok(ids.includes(id), id);
});

test('庫存的三個按鈕各有對應分頁', () => {
    const buttons = html.match(/<button [^>]*class="tab-btn[^>]*>/g);
    const pages = html.match(/<div [^>]*class="tab-content[^>]*>/g);
    assert.equal(buttons.length, 3);
    assert.equal(pages.length, 3);
    assert.deepEqual(buttons.map(tag => tag.match(/data-tab="([^"]+)"/)[1]).sort(),
        pages.map(tag => tag.match(/id="([^"]+)"/)[1]).sort());
});

test('摘要腳本在名稱顯示之後、主程式之前', () => {
    assert.match(html, /<script src="display\.js[^"]*">[\s\S]*<script src="overview\.js[^"]*">[\s\S]*<script src="script\.js[^"]*">/);
});

test('十一個視窗都有標題、對話框角色與鍵盤焦點', () => {
    assert.doesNotMatch(html, /<span class="close-modal/);
    const boxes = html.match(/<div class="modal-content[^>]*>/g);
    assert.equal(boxes.length, 11);
    for (const tag of boxes) {
        assert.match(tag, /role="(?:alert)?dialog"/);
        assert.match(tag, /aria-modal="true"/);
        assert.match(tag, /tabindex="-1"/);
        const title = tag.match(/aria-labelledby="([^"]+)"/)[1];
        assert.ok(html.includes('<h3 id="' + title + '"'), title);
    }
});

test('第一個狀態燈在雲端狀態內', () => {
    const dot = html.indexOf('status-dot');
    assert.ok(html.indexOf('id="cloudStatus"') < dot && dot < html.indexOf('id="cloudStatusText"'));
});

test('頁首在主要內容之前', () => {
    assert.match(html, /<header class="ms-header ms-toolhead">[\s\S]*<\/header>/);
    assert.ok(html.indexOf('<main') > html.indexOf('</header>'));
});

test('靜態操作與狀態文案', () => {
    for (const text of ['建立新角色', '管理主力', '清空主力名單', '隻尚未完成', '從庫存搬入', '綁定帳號', '存檔與備份', '完整總覽']) {
        assert.ok(html.includes(text), text);
    }
    assert.doesNotMatch(html, /新增角色<|重置角色清單|待辦|角色管理 \(主力需求方\)/);
});

test('動態按鈕文案區分角色來源與搬入', () => {
    for (const text of ['從持有清單選擇', '從抽卡統計匯入', '已獲得', '從庫存搬入']) assert.ok(js.includes(text), text);
    assert.ok(!js.includes('<i class="bi bi-plus-lg" aria-hidden="true"></i> 加入角色'));
});

test('移除浮動列與舊色碼，保留名稱及匯入視窗樣式', () => {
    assert.doesNotMatch(css, /fadeIn|--float-rail|--content-max|#374151|#6610f2|#16a34a/i);
    for (const selector of ['.name-tr-badge', '.gi-', '.owned-join-']) assert.ok(css.includes(selector));
});

test('自己與共用的程式、樣式都帶版本號，更新後不會新舊混用', () => {
    const local = [...html.matchAll(/(?:src|href)="((?:\/monster-strike-toolbox\/)?[\w/-]+\.(?:js|css))(\?v=[\d.]+)?"/g)];
    assert.ok(local.length >= 12);
    for (const [, file, version] of local.filter(([, file]) => !file.startsWith('/monster-strike-gacha-data/'))) assert.ok(version, `${file} 要帶 ?v=`);
});

test('應用版本和最新發布條目一致，並註明回滾版本', () => {
    const [latest, previous] = read('CHANGELOG.md').split(/^## /m).slice(1);
    const version = entry => entry.match(/^\[([\d.]+)\]/)[1];
    assert.equal(version(latest), '2.12.2');
    assert.ok(html.includes(`name="application-version" content="${version(latest)}"`));
    assert.ok(latest.includes(`回滾到上一版 ${version(previous)}`));
});

test('搜尋預設過濾，原有隱藏完成勾選框由晶片控制', () => {
    assert.match(html, /<input[^>]*id="filterModeCheckbox"[^>]*\bchecked\b/);
    assert.match(html, /<label[^>]*\bhidden\b[^>]*>\s*<input[^>]*id="hideCompletedCheckbox"/);
});

test('需要新版腳本的控制項預設隱藏', () => {
    for (const id of ['slotBinding', 'characterHint', 'stockTag', 'stockSummary', 'filterChips', 'guideImportBtn', 'storagePickBtn']) {
        const tag = html.match(new RegExp('<[^>]*id="' + id + '"[^>]*>'))[0];
        assert.match(tag, /\bhidden\b/);
    }
});
