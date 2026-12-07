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
