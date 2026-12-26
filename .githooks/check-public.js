// 擋住不該進公開 repo 的推送。
//   pre-push 呼叫：node check-public.js <remote 名稱> <remote 網址>，要推的 ref 從 stdin 進來
//   自動測試呼叫：node check-public.js --head，只檢查目前這版有沒有 -beta（沒裝 hook 的電腦也擋得住）
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');

const PUBLIC = 'emily4027/monster-strike-toolbox';
const PRIVATE = 'emily4027/monster-strike-toolbox-beta';
const ZERO = /^0+$/;
const BETA = /\d+\.\d+\.\d+-beta/;

const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

function repoOf(url) {
    const match = /github\.com(?::\d+)?[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(url);
    return match ? match[1].toLowerCase() : null;
}

// 這個 commit 裡還是測試版的地方：更新日誌的標題，以及網頁與程式裡的 beta 版號（例如 ?v=）
function betaPlaces(commit) {
    const places = [];
    for (const file of git('ls-tree', '-r', '--name-only', '-z', commit).split('\0')) {
        const isLog = /(^|\/)CHANGELOG\.md$/.test(file);
        if (!isLog && (!/\.(html|js|css)$/.test(file) || /(^|\/)(tests|docs|\.githooks)\//.test(file))) continue;
        const lines = git('show', `${commit}:${file}`).split('\n');
        const hit = lines.find((line) => BETA.test(line) && (!isLog || line.startsWith('## ')));
        if (hit) places.push(`${file}：${hit.trim().slice(0, 80)}`);
    }
    return places;
}

// 回傳擋下的理由；空陣列＝可以推
function checkPush(url, refs) {
    const repo = repoOf(url);
    if (repo === PRIVATE) return [];
    if (repo !== PUBLIC) return [`不認得的推送目標：${repo || '非 GitHub 網址'}`];
    const problems = [];
    for (const { localSha, remoteRef, remoteSha } of refs) {
        if (ZERO.test(localSha)) { problems.push(`不能刪除公開 repo 的 ${remoteRef}`); continue; }
        if (BETA.test(remoteRef)) { problems.push(`${remoteRef} 是測試版，只能推到私人 repo`); continue; }
        if (!/^refs\/(heads\/(main$|release\/)|tags\/)/.test(remoteRef)) problems.push(`公開 repo 只收 main、release/ 與標籤，不收 ${remoteRef}`);
        for (const place of betaPlaces(localSha)) problems.push(`還是測試版 → ${place}`);
        // 公開版一次只加一筆，私人開發的中間 commit 不會跟著出去
        const added = git('rev-list', localSha, '--not', '--remotes=public').split('\n').filter(Boolean).length;
        if (added > 1) problems.push(`${remoteRef} 會帶出 ${added} 筆 commit，公開時要併成一筆`);
        if (remoteRef === 'refs/heads/main' && !ZERO.test(remoteSha)) {
            try { git('merge-base', '--is-ancestor', remoteSha, localSha); } catch { problems.push('不是接在公開 main 後面（要先 git fetch public，不能強推）'); }
        }
    }
    return problems;
}

if (require.main === module) {
    const [first, url] = process.argv.slice(2);
    const refs = first === '--head' ? [] : fs.readFileSync(0, 'utf8').split('\n').filter(Boolean).map((line) => {
        const [, localSha, remoteRef, remoteSha] = line.split(' ');
        return { localSha, remoteRef, remoteSha };
    });
    const problems = first === '--head' ? betaPlaces('HEAD').map((place) => `還是測試版 → ${place}`) : checkPush(url || '', refs);
    if (problems.length) {
        console.error(`擋下，不能進公開 repo：\n${problems.map((p) => `- ${p}`).join('\n')}\n做法見 docs/notes/toolbox/2026-12-27-私人beta與公開流程.md`);
        process.exit(1);
    }
}

module.exports = { repoOf, checkPush, betaPlaces };
