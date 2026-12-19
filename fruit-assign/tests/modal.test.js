const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = fs.readFileSync(path.join(__dirname, '../script.js'), 'utf8');
const code = script.split('// MODAL_DISMISS_BEGIN')[1].split('// MODAL_DISMISS_END')[0];
const open = [];
const ctx = { document: { querySelectorAll(selector) {
    assert.equal(selector, '.modal.show');
    return open;
} } };
vm.runInNewContext(code, ctx);

test('關閉路徑選取消、提示確認或關閉鈕', () => {
    assert.equal(ctx.dismissSelector('confirmModal'), '#confirmCancelBtn');
    assert.equal(ctx.dismissSelector('inputModal'), '#inputCancelBtn');
    assert.equal(ctx.dismissSelector('alertModal'), '#alertOkBtn');
    assert.equal(ctx.dismissSelector('choiceModal'), '.close-modal');
});

test('最後開啟的視窗優先，沒有視窗時回傳空值', () => {
    assert.equal(ctx.topModal(), null);
    open.push({ id: 'characterModal' }, { id: 'confirmModal' });
    assert.equal(ctx.topModal(), open[1]);
});

test('只點一次取消，缺少控制項或視窗也安全', () => {
    let clicks = 0;
    ctx.dismissModal({ id: 'confirmModal', querySelector(selector) {
        assert.equal(selector, '#confirmCancelBtn');
        return { click: () => clicks++ };
    } });
    ctx.dismissModal({ querySelector: () => null });
    ctx.dismissModal(null);
    assert.equal(clicks, 1);
});
