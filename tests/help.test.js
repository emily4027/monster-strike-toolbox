// 使用說明：首頁有入口、三個工具有「怎麼用」，引用的截圖都在、都有替代文字
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function checkImages(htmlPath, min = 4) {
    const html = read(htmlPath);
    const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((tag) => /src="[^"]*help\//.test(tag));
    assert.ok(imgs.length >= min, `${htmlPath} 至少 ${min} 張說明圖`);
    for (const tag of imgs) {
        const src = tag.match(/src="([^"]+)"/)[1];
        assert.ok(fs.existsSync(path.join(root, path.dirname(htmlPath), src)), `${htmlPath} 的 ${src} 不存在`);
        assert.match(tag, /alt="[^"]{4,}"/, `${src} 缺替代文字`);
    }
}

test('首頁有「使用說明」入口，說明頁的圖都在', () => {
    assert.match(read('index.html'), /href="help\.html"/);
    checkImages('help.html');
    for (const tool of ['gacha', 'fruit-assign', 'bond']) assert.match(read('help.html'), new RegExp(`href="${tool}/#howto"`));
});

for (const tool of ['gacha', 'fruit-assign', 'bond']) {
    test(`${tool} 有「怎麼用」面板與網址 #howto 自動展開`, () => {
        const html = read(`${tool}/index.html`);
        // 舊版是 <details>；改版後（gacha 1.19.0 起）是頂列「怎麼用」按鈕控制的 <section hidden>
        assert.match(html, /<details class="ms-howto" id="howto">|<section class="ms-howto" id="howto"[^>]*>/);
        assert.match(html, /location\.hash === '#howto'/);
        checkImages(`${tool}/index.html`, 2);
    });
}
