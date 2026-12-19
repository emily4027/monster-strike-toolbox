const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const theme = read('theme.css');
const definitions = css => css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g);
const refs = css => Array.from(css.matchAll(/var\(\s*(--[\w-]+)/g), m => m[1]);
const shared = /^--ms-(?:accent-text|border-strong|result-bg|result-line|danger-text|text-faint|control-h|content-width|fs-[\w-]+|tool-[\w-]+)$/;
const database = '../monster-strike-gacha-data/css/';
const pages = ['style.css', 'gacha/style.css', 'fruit-assign/style.css', 'bond/style.css'];
if (fs.existsSync(path.join(root, database))) {
    pages.push(database + 'style.css', database + 'characters.css', database + 'owned.css');
}

test('共用變數集中在主題，所有頁面引用的主題變數都有定義且無循環', () => {
    for (const file of ['theme.css', ...pages]) {
        const css = read(file);
        if (file !== 'theme.css') {
            for (const [, name] of definitions(css)) {
                if (file === database + 'style.css' && ['--ms-accent-text', '--ms-result-bg', '--ms-border-strong'].includes(name)) continue;
                assert.ok(!shared.test(name), file + ' 重複定義 ' + name);
            }
            assert.doesNotMatch(css, /--(?:home|fruit|bond)-danger-text/);
        }
        // 同時檢查淺深色宣告，避免工具覆寫後才形成循環。
        const base = file.startsWith(database) && file !== database + 'style.css' ? read(database + 'style.css') : '';
        const source = (file === 'theme.css' ? '' : theme) + base + css;
        const deps = new Map();
        for (const [, name, value] of definitions(source)) {
            deps.set(name, [...(deps.get(name) || []), ...refs(value)]);
        }
        function visit(name, chain = []) {
            assert.ok(!chain.includes(name), file + ' ' + [...chain, name].join(' → '));
            if (name.startsWith('--ms-')) assert.ok(deps.has(name), file + ' 缺少 ' + name);
            for (const next of deps.get(name) || []) visit(next, [...chain, name]);
        }
        for (const name of new Set(refs(source))) visit(name);
    }
});
