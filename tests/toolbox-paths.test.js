const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('HTML and JavaScript use the merged toolbox paths', () => {
    const root = path.resolve(__dirname, '..');
    const legacyPath = /\/monster-strike-(?:gacha|fruit-assign|bond)\//;
    const excludedDirectories = new Set(['.git', 'node_modules', 'docs']);
    const matches = [];

    function scan(directory) {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
            const file = path.join(directory, entry.name);
            if (entry.isDirectory() && !excludedDirectories.has(entry.name)) {
                scan(file);
            } else if (entry.isFile() && /\.(html|js)$/.test(entry.name)
                && !entry.name.startsWith('CHANGELOG')
                && legacyPath.test(fs.readFileSync(file, 'utf8'))) {
                matches.push(path.relative(root, file));
            }
        }
    }

    scan(root);
    assert.deepEqual(matches.sort(), []);
});

test('登入程式版本：每一頁都和 shared/firebase.js 相同（換工具版本號時容易誤改）', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const versions = (file) => [...fs.readFileSync(path.join(__dirname, '..', file), 'utf8').matchAll(/firebasejs\/([\d.]+)\//g)].map((m) => m[1]);
    const [expected] = versions('shared/firebase.js');
    assert.match(expected, /^\d+\.\d+\.\d+$/);
    for (const file of ['index.html', 'gacha/index.html', 'bond/index.html', 'fruit-assign/index.html', 'shared/firebase.js']) {
        const found = versions(file);
        assert.ok(found.length > 0, file + ' 要有登入程式');
        assert.deepEqual([...new Set(found)], [expected], file);
    }
});
