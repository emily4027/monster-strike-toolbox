// 五個工具共用的 Firebase 初始化（ES module）。
// 設定只放這一份；SDK 版本固定 11.6.1（各工具都是這版，升級時一起改這裡）。
// 只匯出 app 與 auth；需要 Firestore 的工具自己 import 並呼叫 getFirestore(app)。
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";

const firebaseConfig = {
    apiKey: "AIzaSyAjpfcNC4ZniqIxYzgYwp5Cs_8gbbmflVY",
    authDomain: "ms-toolbox-web.firebaseapp.com",
    projectId: "ms-toolbox-web",
    storageBucket: "ms-toolbox-web.firebasestorage.app",
    messagingSenderId: "777818785736",
    appId: "1:777818785736:web:880b878f4a510132dfe2fd",
    measurementId: "G-7KV0FSL1RG"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// App Check 另外載入：檔案被廣告阻擋器擋掉時，登入和存檔照常
import('./app-check.js').then(({ startAfterLogin }) => startAfterLogin({
    app, auth, onAuthStateChanged, loadSdk: () => import("https://www.gstatic.com/firebasejs/11.6.1/firebase-app-check.js")
})).catch((error) => console.warn('App Check 沒有載入，不影響存檔', error));

export { app, auth, firebaseConfig };
