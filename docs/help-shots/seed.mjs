// 使用說明截圖用的匿名範例資料：帳號、隊友都是假名，角色與活動是遊戲公開資料。
// 寫進瀏覽器 localStorage 後，各工具以「未登入・僅存本機」狀態顯示這些資料。
const T = 1797100000000;
const json = (v) => JSON.stringify(v);

// ---------- 抽卡統計 ----------
const gachaEvents = [
    ['2026-12-11', '2026-12月 激獸神祭', 'honke'],
    ['2026-12-09', '2026-12月 怪物彈珠世代', 'honke'],
    ['2026-12-06', '2026-12月 彩獸神祭', 'free'],
    ['2026-12-04', '2026-12月 水之遊宴', 'honke'],
    ['2026-12-04', '2026-12月 真英雄祭', 'honke'],
    ['2026-12-02', '2026-12月 怪物彈珠聖誕節2026', 'honke'],
    ['2026-11-29', '2026-11月 超獸神祭', 'honke'],
    ['2026-11-23', '2026-11月 火焰之星', 'honke'],
];
const gachaNotes = ['盧涅桑絲', '三途*2', '', '亞森', '', '基度山', '', '莉莉涅薇α'];
const gachaRecords = [];
gachaEvents.forEach(([date, event, tag], i) => {
    ['帳號A', '帳號B'].forEach((account, j) => {
        gachaRecords.push({
            id: T + i * 2 + j, date, event, tag, account,
            pulls: tag === 'free' ? 0 : 10 * (1 + ((i + j) % 3)),
            notes: j === (i % 2) ? gachaNotes[i] : '',
        });
    });
});

// ---------- 果實分配（已升級成持有角色清單的存檔） ----------
const acc = 'a_demo';
const unit = (n, name, cid, tags = []) => ({ id: `u_demo_${n}`, name, cid, tags, from: null, state: 'owned', createdAt: T, updatedAt: T });
const units = [
    unit(1, '基度山', 'c0215', ['戰型']), unit(2, '盧涅桑絲', 'c0218', ['同族']), unit(3, '三途', 'c0224', ['雙削']),
    unit(4, '亞森', 'c0205'), unit(5, '莉莉涅薇α', 'c0987'), unit(6, '諾斯特拉達姆士', null),
    unit(7, '路西法', 'c0349'), unit(8, '加百列', 'c0354'),
];
const ownedRoster = {
    accounts: [{ id: acc, name: '帳號A', gachaNames: ['帳號A'], order: 0, state: 'owned', updatedAt: T }],
    units: { [acc]: units },
};
const ownedSlot = {
    schema: 2,
    ownedAccountId: acc,
    units: ['u_demo_1', 'u_demo_2', 'u_demo_3', 'u_demo_4', 'u_demo_5', 'u_demo_6'],
    storageUnits: ['u_demo_7', 'u_demo_8'],
    unitFruits: {
        u_demo_1: ['戰型加擊', '戰型加命擊', '戰型加擊速', ''],
        u_demo_2: ['同族加擊', '同族加命擊', '同族加擊速', ''],
        u_demo_3: ['將消', '兵消', '速必', ''],
    },
    unitObtained: {
        u_demo_1: [true, false, false, false],
        u_demo_2: [true, true, false, false],
        u_demo_3: [false, false, false, false],
    },
    storageUnitFruits: { u_demo_7: ['', '', '', ''], u_demo_8: ['', '', '', ''] },
};
const fruitCategories = {
    同族: ['同族加擊', '同族加命擊', '同族加擊速'],
    戰型: ['戰型加擊', '戰型加命擊', '戰型加擊速'],
    擊種: ['擊種加擊', '擊種加命擊', '擊種加擊速'],
    其他: ['將消', '兵消', '熱友', '速必'],
};

// ---------- 羈絆場次 ----------
const social = (handle) => ({ platform: 'LINE', customPlatform: '', handle });
const bond = (id, playerId, gameName, handle, level, gamesPlayed) => ({
    id, partnerAccountId: null, partnerPlayerId: playerId, partnerGameName: gameName, partnerSocial: social(handle),
    partnerLevel: level, staminaPerGame: null, cycleCount: 3, totalCycles: 0, gamesPlayed, gamesOverride: null,
    overrideBasis: null, lastCompletedDate: null, startedAt: '2026-12-01', createdAt: T, note: '',
});
const bondData = {
    settings: { staminaPerGame: 60 },
    roster: [
        { id: 'person_a', social: social('隊友甲'), note: '', createdAt: T, members: [{ id: 'p_a', name: '甲的大號', level: 980, createdAt: T }] },
        { id: 'person_b', social: social('隊友乙'), note: '', createdAt: T, members: [{ id: 'p_b', name: '乙的小號', level: 620, createdAt: T }] },
    ],
    accounts: [
        { id: 'acc_a', name: '帳號A', level: 1200, createdAt: T, bonds: [bond('bond_1', 'p_a', '甲的大號', '隊友甲', 980, 0)], history: [] },
        { id: 'acc_b', name: '帳號B', level: 850, createdAt: T, bonds: [bond('bond_2', 'p_a', '甲的大號', '隊友甲', 980, 1), bond('bond_3', 'p_b', '乙的小號', '隊友乙', 620, 0)], history: [] },
    ],
};

export const seed = {
    'ms.shared.theme': 'light',
    'ms.gacha.migrated': '1',
    gachaRecords: json(gachaRecords),
    'ms.fruit.migrated': '1',
    'ms.fruit.lastSelectedSlot': 'default',
    'ms.fruit.fruit_mobile_tab': 'assign',
    'ms.fruit.fruitCategories': json(fruitCategories),
    'ms.fruit.bankAssignments': json(['同族加命擊', '戰型加命擊', '同族加擊速', '', '', '', '']),
    'ms.fruit.ownedSlot': json(ownedSlot),
    'ms.shared.ownedRoster': json(ownedRoster),
    bond_tracker_data_v1: json(bondData),
    bond_current_account_v1: 'acc_b',
    bond_play_members_v1: json(['p_a', 'p_b']),
};
