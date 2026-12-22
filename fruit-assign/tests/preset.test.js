const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = fs.readFileSync(path.join(__dirname, '../script.js'), 'utf8');
const code = script.split('// PRESET_APPLY_BEGIN')[1].split('// PRESET_APPLY_END')[0];
const preset = { tag: '同族', fruits: ['同族加擊', '同族加命擊', '同族加擊速'] };

function setup(overrides = {}) {
    const calls = { commits: 0, alerts: [], tags: [] };
    const ctx = {
        calls, state: { fruitAssignments: {}, fruitObtained: {} },
        editDisabled: () => false, customAlert: text => calls.alerts.push(text),
        getAllFruits: () => preset.fruits, ownedSlot: { isOwned: () => false },
        tagCharacter: name => ({ name }), FRUITS_PER_CHAR: 4, UNDO_HINT: '',
        commit: () => calls.commits++, DOM: { presetCharacterSelect: { value: '' } },
        ownedUnits: new Set(['甲']), editOwnedTags: tags => calls.tags.push(...structuredClone(tags)),
        confirmEdit: async () => true, characterLabel: name => name, ...overrides
    };
    vm.runInNewContext(code, ctx);
    return ctx;
}

test('舊格式套用組合重設四格標記，只提交一次', () => {
    const ctx = setup();
    ctx.applyPreset('甲', preset);
    assert.deepEqual([...ctx.state.fruitAssignments['甲']], [...preset.fruits, '']);
    assert.deepEqual([...ctx.state.fruitObtained['甲']], Array(4).fill(false));
    assert.equal(ctx.calls.commits, 1);
});

test('註記改名後以新名稱分配與選取', () => {
    const ctx = setup({ tagCharacter: () => ({ name: '甲(同族)' }) });
    ctx.applyPreset('甲', preset);
    assert.deepEqual(Object.keys(ctx.state.fruitAssignments), ['甲(同族)']);
    assert.deepEqual(Object.keys(ctx.state.fruitObtained), ['甲(同族)']);
    assert.equal(ctx.DOM.presetCharacterSelect.value, '甲(同族)');
});

test('清單缺少組合中的果實時只提示', () => {
    const ctx = setup({ getAllFruits: () => preset.fruits.slice(1) });
    const before = structuredClone(ctx.state);
    ctx.applyPreset('甲', preset);
    assert.match(ctx.calls.alerts[0], /同族加擊/);
    assert.equal(ctx.calls.commits, 0);
    assert.deepEqual(ctx.state, before);
});

test('暫停編輯不套用', () => {
    const ctx = setup({ editDisabled: () => true, tagCharacter: assert.fail });
    const before = structuredClone(ctx.state);
    ctx.applyPreset('甲', preset);
    assert.deepEqual(ctx.state, before);
    assert.deepEqual(ctx.calls, { commits: 0, alerts: [], tags: [] });
});

test('持有清單存檔改用持有角色註記', () => {
    const ctx = setup({ ownedSlot: { isOwned: () => true }, tagCharacter: assert.fail });
    ctx.applyPreset('甲', preset);
    assert.deepEqual(ctx.calls.tags, [{ name: '甲', tag: '同族' }]);
    assert.equal(ctx.calls.commits, 1);
});

test('清除分配須確認，取消完整保留', async () => {
    for (const ok of [false, true]) {
        const ctx = setup({ confirmEdit: async () => ok });
        ctx.state.fruitAssignments['甲'] = ['速必'];
        ctx.state.fruitObtained['甲'] = [true];
        const before = structuredClone(ctx.state);
        await ctx.clearAssignment('甲');
        assert.deepEqual(structuredClone(ctx.state), ok ? { fruitAssignments: { '甲': [] }, fruitObtained: { '甲': [] } } : before);
        assert.equal(ctx.calls.commits, Number(ok));
    }
});

test('沒有選角色時兩種動作都提示', async () => {
    const ctx = setup();
    ctx.applyPreset('', preset);
    await ctx.clearAssignment('');
    assert.deepEqual(ctx.calls.alerts, ['請先選擇角色', '請先選擇角色']);
    assert.equal(ctx.calls.commits, 0);
});
