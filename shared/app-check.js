// App Check：雲端請求附上「從我們網頁來的」證明。目前只觀察、不強制，拿不到證明也要能照常存檔。
// SITE_KEY 是公開的 reCAPTCHA Enterprise 網站金鑰；空字串＝不啟用。自己架站的人換成自己的金鑰與網域。
export const SITE_KEY = '6LdLD1AuAAAAAIH8BUXyFlCC8yJZqIYHoaUYZkjz';
export const SITE_HOST = 'emily4027.github.io';
export const MAX_WAIT_MS = 5000;

// 官方 SDK 在驗證碼程式被擋（廣告阻擋、網路問題）時會一直等，存檔也跟著卡住，所以加上等待上限。
// 逾時一次後不再重複等；原本的請求之後結束，就恢復正常。
// 沒登入時直接放行：登入視窗要先等證明才會開，等太久會被手機瀏覽器擋掉；資料庫也只有登入後才用。
export function limitWait(provider, { ms = MAX_WAIT_MS, wanted = () => true } = {}) {
    const original = provider.getToken.bind(provider);
    let pending = null;
    let late = false;
    provider.getToken = async () => {
        if (!wanted()) throw new Error('還沒登入，先不取得 App Check 證明');
        if (late) throw new Error('App Check 還沒有回應');
        pending ??= Promise.resolve().then(original).finally(() => { pending = null; late = false; });
        let timer;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => { late = true; reject(new Error('App Check 等候逾時')); }, ms);
        });
        return Promise.race([pending, timeout]).finally(() => clearTimeout(timer));
    };
    return provider;
}

// 第一次登入後才啟用。SDK 另外下載，被擋也不影響登入與存檔。
// 不自動更新：頁面開著不動時不用掉每月免費次數，要讀寫時 SDK 會自己換新。
export function startAfterLogin({ app, auth, onAuthStateChanged, loadSdk, siteKey = SITE_KEY, hostname = globalThis.location?.hostname }) {
    if (!siteKey || hostname !== SITE_HOST) return;
    const failed = (error) => console.warn('App Check 沒有啟用，不影響存檔', error);
    const sdk = loadSdk();
    sdk.catch(failed);
    let started = false;
    onAuthStateChanged(auth, (user) => {
        if (!user || started) return;
        started = true;
        sdk.then(({ initializeAppCheck, ReCaptchaEnterpriseProvider }) => initializeAppCheck(app, {
            provider: limitWait(new ReCaptchaEnterpriseProvider(siteKey), { wanted: () => !!auth.currentUser }),
            isTokenAutoRefreshEnabled: false
        })).catch(failed);
    });
}
