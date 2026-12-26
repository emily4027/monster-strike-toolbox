// 推送檢查：測試版與開發中的 commit 不能進公開 repo。node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.join(__dirname, '..', '.githooks', 'check-public.js');
const PUBLIC = 'https://github.com/emily4027/monster-strike-toolbox.git';
const PRIVATE = 'https://github.com/emily4027/monster-strike-toolbox-beta.git';
const ZERO = '0'.repeat(40);

test('推送檢查：公開 repo 只收一筆、不含 beta、不刪不改歷史', (t) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'push-guard-'));
    t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
    const git = (...args) => {
        const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd, encoding: 'utf8' });
        assert.equal(run.status, 0, run.stderr);
        return run.stdout.trim();
    };
    const commit = (file, text) => {
        fs.writeFileSync(path.join(cwd, file), text);
        git('add', '.');
        git('commit', '-qm', file);
        return git('rev-parse', 'HEAD');
    };
    const push = (url, sha, ref, old = ZERO) => {
        const run = spawnSync(process.execPath, [script, 'x', url], { cwd, encoding: 'utf8', input: `refs/heads/main ${sha} ${ref} ${old}\n` });
        return run.status === 0 ? '' : run.stderr;
    };

    git('init', '-q');
    const base = commit('CHANGELOG.md', '## [1.0.0] - 2026-01-01\n');
    git('update-ref', 'refs/remotes/public/main', base);
    const main = 'refs/heads/main';

    // 內文提到 beta 不算，標題才算
    const good = commit('CHANGELOG.md', '## [1.1.0] - 2026-01-02\n\n- 由 1.1.0-beta.3 整理\n');
    assert.equal(push(PUBLIC, good, main, base), '');
    assert.equal(push(PUBLIC, good, 'refs/tags/v1.1.0'), '');
    assert.match(push(PUBLIC, good, 'refs/tags/v1.1.0-beta.1'), /測試版/);
    assert.match(push(PUBLIC, good, 'refs/heads/dev'), /只收 main/);
    assert.match(push(PUBLIC, ZERO, main, base), /不能刪除/);
    assert.match(push('https://github.com/someone/else.git', good, main), /不認得/);

    const second = commit('a.js', 'const a = 1;\n');
    assert.match(push(PUBLIC, second, main, base), /2 筆 commit/);
    git('update-ref', 'refs/remotes/public/main', second);
    assert.match(push(PUBLIC, good, main, second), /不能強推/);

    const beta = commit('CHANGELOG.md', '## [1.2.0-beta.1] - 2026-01-03\n');
    assert.match(push(PUBLIC, beta, main, second), /還是測試版 → CHANGELOG\.md/);
    assert.equal(push(PRIVATE, beta, main), '');
    assert.equal(spawnSync(process.execPath, [script, '--head'], { cwd }).status, 1);
    git('update-ref', 'refs/remotes/public/main', beta);
    const page = commit('index.html', '<script src="a.js?v=1.2.0-beta.1"></script>\n');
    assert.match(push(PUBLIC, page, main, beta), /index\.html/);
});
