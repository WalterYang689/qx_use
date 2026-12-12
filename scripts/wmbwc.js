/*
歪麦霸王餐
作者：@WalterYang
更新时间：2026-12-12

更新内容
2026-12-12 11:10  任务领取拆为独立定时入口，按参数区分签到/领任务，签到不再夹带领任务
2026-12-12 10:55  任务中心遍历待领取档位自动领取，未解锁档位提示解锁时间与倒计时；只领可领状态，未完成/未解锁/已领自动跳过
2026-12-12 09:02  空凭证过滤，账号间加串行间隔，错误与无凭证通知接入 sendNotify，金额兜底与可选链对齐，调试变量名修正
2026-12-12 08:37  内嵌 Env 统一标准版，请求层改 Promise 风格 $.http，通知接入 sendNotify，修复回调卡住，兼容 Node / 青龙环境
2026-12-12 03:27  通知按账号分段、一字段一行，图标统一走调色板
2026-12-11 23:50  上线签到与周三兑换，自建加密层，通知补金币、会员与到期
2026-12-05 21:23  接入插件，脚本改走本仓库 raw 直链

使用说明：打开 App 进「我的」页面，凭证自动存 wmbwc_data，随后可关闭「获取CK」
*/
const $ = new Env("歪麦霸王餐");
const notify = $.isNode() ? require("./sendNotify") : "";
const ckName = "wmbwc_data";
const userCookie = $.toObj($.isNode() ? process.env[ckName] : $.getdata(ckName)) || [];
$.userIdx = 0, $.userList = [], $.notifyMsg = [];
$.succCount = 0;
$.is_debug = ($.isNode() ? process.env.IS_DEBUG : $.getdata('is_debug')) || 'false';

const ApiBase = "https://wmapp-api-v2.waimaimingtang.com/api";
const H5Key = "jnd674751fh6fkgu";
const AppVersion = "1.1.223";

//用户信息走 H5 那套签名，能直接拿到会员到期时间，不用等抓凭证
const UserInfoApi = {
    url: "https://wmapp-api.waimaimingtang.com/api/api/v2/user/api_user_info_one",
    signKey: "asdf545asdf4545d",
    appVersion: "1.1.175"
};
let Keys = null;

//入口模式：签到 sign（默认）/ 任务领取 reward；$argument 可能是对象或 Raw String JSON
function readMode() {
    const raw = typeof $argument !== "undefined" ? $argument : null;
    if (!raw) return "sign";
    if (typeof raw === "string") {
        try { return JSON.parse(raw).mode || "sign"; } catch (e) { return "sign"; }
    }
    return raw.mode || "sign";
}

//------------------------------------------
async function main() {
    Keys = loadKeys();
    const mode = readMode();
    for (let user of $.userList) {
        try {
            if (mode === "reward") {
                await user.runReward();
            } else {
                const signLine = await user.sign();
                await user.account(signLine);
            }
            $.succCount++;
        } catch (e) {
            if ($.notifyMsg.length) DoubleLog("");
            DoubleLog(`${icon("account")} [${accountName(user)}]`);
            const label = mode === "reward" ? "任务领取失败" : "签到失败";
            DoubleLog(`${icon("sad")} ${label}：${e?.message || e}`);
        }
        await $.wait(1500 + Math.random() * 1500);
    }
    const failCount = $.userList.length - $.succCount;
    $.title = `${icon("summary")} 共 ${$.userList.length} 个账号 ｜ ${icon("success")} 成功 ${$.succCount} 个` + (failCount ? ` ｜ ${icon("fail")} 失败 ${failCount} 个` : "");
    await sendMsg($.notifyMsg.join("\n"));
}

//用户
class UserInfo {
    constructor(user) {
        this.index = ++$.userIdx;
        this.token = user.token || "";
        this.userId = user.userId || "";
        this.cityCode = user.cityCode || "";
        this.innerUid = `${user.innerUid || ""}`;
        this.mobile = `${user.mobile || ""}`;
        this.openid = `${user.openid || ""}`;
        this.userName = user.userName || "";
        this.vipEnd = `${user.vipEnd || ""}`;
        this.vipType = `${user.vipType || ""}`;
        this.city = user.city || "信阳市";
        this.deviceId = user.deviceId || uuid();
        this.home = null;
        this.moreRewardLines = [];
        this.headers = {
            'content-type': `application/json;charset=UTF-8`,
            'accept': `*/*`,
            'application': `app`,
            'apiversion': `2`,
            'appversion': AppVersion,
            'appchannel': `App Store`,
            'system': `iOS`,
            'x-device-type': `iOS`,
            'x-device-id': this.deviceId,
            'city': encodeURIComponent(this.city),
            'waimai-accept-encoding': `gzip`,
            'token': this.token
        };
        this.fetch = async (path, body = {}) => {
            const res = await this.raw(path, body);
            if (res?.code != 200) throw new Error(res?.msg || `接口没有返回内容，稍后再试`);
            return res;
        }
        //原样返回业务体，签到这类要用业务码区分已签到/未开始
        this.raw = async (path, body = {}) => {
            const res = await EncryptedCall(path, body, this.headers);
            debug({ code: res?.code, msg: res?.msg }, path.substring(path.lastIndexOf('/') + 1));
            return res;
        }
    }
    //签到：金币中心的「每日签到得金币」，按当天档位领取
    async sign() {
        const task = await this.signTask();
        const days = Number(task.continuousSignInDays) || 0;
        const item = todaySlot(task);
        if (isSlotSigned(item)) {
            await this.claimTiers();
            return [`${icon("sign")} 签到状态：今日已签到`].concat(days > 0 ? [`${icon("streak")} 连续签到：${days} 天`] : []);
        }
        if (!item) throw new Error("签到任务里没有今天的档位，稍后再试");
        const res = await this.raw(`/bwc/waimaimt-web-bwc/user/task/earning/receive`, {
            taskId: task.id,
            taskKey: task.taskKey,
            taskAwardType: task.taskAwardType,
            sort: item.sort
        });
        const code = `${res?.code ?? ""}`;
        if (code === "4302") {
            await this.claimTiers();
            return [`${icon("sign")} 签到状态：今日已签到`].concat(days > 0 ? [`${icon("streak")} 连续签到：${days} 天`] : []);
        }
        if (code !== "200") throw new Error(`${res?.msg ?? ""}`.trim() || `签到失败（${code || "无返回"}）`);
        this.home = null;
        //领完再查一次，确认状态和天数
        let daysAfter = days;
        try {
            const again = await this.signTask();
            daysAfter = Number(again.continuousSignInDays) || days;
            if (!isSlotSigned(todaySlot(again))) throw new Error("签到没有生效，App 里仍显示未签到");
        } catch (e) {
            if (/没有生效/.test(`${e?.message || e}`)) throw e;
        }
        const got = `${res?.data?.rewardValue ?? ""}`.trim();
        const boost = `${res?.data?.boostRewardValue ?? ""}`.trim();
        const lines = [`${icon("done")} 签到成功${got ? `：+${got} 金币` : ""}`];
        if (boost && boost !== "0") lines.push(`${icon("gift")} 连续加成：+${boost} 金币`);
        if (daysAfter > 0) lines.push(`${icon("streak")} 连续签到：${daysAfter} 天`);
        await this.claimTiers();
        return lines;
    }

    //累计签到奖励（7/14/21/28 天），够档就领，领到才提示
    async claimTiers() {
        this.rewardLines = [];
        try {
            const q = await this.fetch(`/bwc/sign-in/query-cumulative-rewards`);
            const tiers = (q?.data || []).filter(t => Number(t.remainingDays) <= 0 && !/^(RECEIVED|CLAIMED|GOT|FINISH|DONE)/i.test(`${t.status}`) && !/已领/.test(`${t.status}`));
            for (const t of tiers) {
                const r = await this.raw(`/bwc/sign-in/claim-cumulative-reward`, { cumulativeDays: t.cumulativeDays });
                if (`${r?.code}` === "200") {
                    const items = (t.rewardItems || []).map(x => `${x.rewardName}+${x.rewardAmount}`).join("、");
                    this.rewardLines.push(`${icon("gift")} 累计签到 ${t.cumulativeDays} 天奖励已领${items ? `：${items}` : ""}`);
                } else if (!/已领|重复/.test(`${r?.msg || ""}`)) {
                    this.rewardLines.push(`${icon("info")} 累计 ${t.cumulativeDays} 天奖励没领到：${`${r?.msg || ""}`.trim() || `错误码 ${r?.code ?? "无"}`}`);
                }
                await $.wait(1500);
            }
        } catch (e) {
            debug(e?.message || e, "tiers");
        }
        return this.rewardLines;
    }

    //任务中心主页（一次拉取缓存）
    async taskHome() {
        if (!this.home) {
            const res = await this.fetch(`/bwc/waimaimt-web-bwc/user/task/earning/home`);
            this.home = res?.data || {};
        }
        return this.home;
    }

    //拉签到任务，找不到直接报错
    async signTask() {
        const home = await this.taskHome();
        const list = home.signInTaskList || [];
        const task = list.find(t => t.taskKey === "daily_sign_in") || list[0];
        if (!task) throw new Error("没有找到每日签到任务，App 里看一眼是否下线");
        return task;
    }

    //领取任务中心里待领取的奖励（看视频、逛商城、拆红包等），只领状态为可领的档位
    async claimMoreTasks() {
        this.moreRewardLines = [];
        const home = await this.taskHome();
        const tasks = [].concat(home.moreTaskList || [], home.newUserTaskList || []);
        for (const task of tasks) {
            const slots = task.rewardList || [];
            const claimable = slots.filter(x => `${x.rewardStatus}` === "1");
            for (const slot of claimable) {
                try {
                    const res = await this.raw(`/bwc/waimaimt-web-bwc/user/task/earning/receive`, {
                        taskId: task.id,
                        taskKey: task.taskKey,
                        taskAwardType: task.taskAwardType,
                        sort: slot.sort
                    });
                    const code = `${res?.code ?? ""}`;
                    const got = `${res?.data?.rewardValue ?? ""}`.trim();
                    if (code === "200") {
                        this.moreRewardLines.push(`${icon("gift")} ${task.taskName} 已领${got ? `：+${got} 金币` : ""}`);
                    } else if (!/已领|重复/.test(`${res?.msg || ""}`)) {
                        this.moreRewardLines.push(`${icon("info")} ${task.taskName} 没领到：${`${res?.msg || ""}`.trim() || `错误码 ${code || "无"}`}`);
                    }
                } catch (e) {
                    this.moreRewardLines.push(`${icon("info")} ${task.taskName} 没领到：${e?.message || e}`);
                }
                await $.wait(1500);
            }
            //未到点档位：只提示解锁时间和倒计时，不挂起等待，靠后续定时触发再来领
            const pending = slots.find(x => `${x.rewardStatus}` === "0");
            if (pending && task.unlockTime) {
                const unlock = parseTaskTime(task.unlockTime);
                if (!isNaN(unlock)) {
                    const slotName = pending.slotName || `第${pending.sort}档`;
                    const remain = unlock - Date.now();
                    if (remain > 0) {
                        this.moreRewardLines.push(`${icon("pending")} ${task.taskName} ${slotName} ${fmtUnlock(unlock)} 解锁（剩 ${fmtRemain(remain)}）`);
                    } else {
                        this.moreRewardLines.push(`${icon("pending")} ${task.taskName} ${slotName} 已到点，稍后再试`);
                    }
                }
            }
        }
        return this.moreRewardLines;
    }

    //任务领取入口：只领任务中心可领奖励并出余额，不做签到
    async runReward() {
        await this.claimMoreTasks();
        const earn = await this.fetch(`/bwc/waimaimt-web-bwc/user/task/earning/gold/summary`);
        const d = earn?.data || {};
        if ($.notifyMsg.length) DoubleLog("");
        DoubleLog(`${icon("account")} [${accountName(this)}]`);
        for (const line of this.moreRewardLines || []) DoubleLog(line);
        DoubleLog(`${icon("coin")} 金币余额：${num(d.availableGold)}`);
    }

    //金币（签到后输出，一个账号一段，一个字段一行）
    async account(signLines) {
        const earn = await this.fetch(`/bwc/waimaimt-web-bwc/user/task/earning/gold/summary`);
        const d = earn?.data || {};

        if ($.notifyMsg.length) DoubleLog("");
        DoubleLog(`${icon("account")} [${accountName(this)}]`);
        for (const line of [].concat(signLines || [])) DoubleLog(line);
        for (const line of this.rewardLines || []) DoubleLog(line);
        DoubleLog(`${icon("coin")} 金币余额：${num(d.availableGold)}`);
        const task = signTaskLine(d);
        if (task) DoubleLog(task);
        for (const line of memberLines(this, await this.member(), await this.userInfo())) DoubleLog(line);
    }
    //实时用户信息（含会员到期），失败返回空对象
    async userInfo() {
        try {
            return await fetchUserInfo(this);
        } catch (e) {
            debug(e?.message || e, "userInfo");
            return {};
        }
    }
    //会员状态：查不到不影响签到结果
    async member() {
        try {
            return (await this.fetch(`/bwc/member/info`))?.data || {};
        } catch (e) {
            debug(e?.message || e, "member");
            return {};
        }
    }
}

/* ------------------------------ 接口层 ------------------------------ */

//固定 RSA 密钥对（App 客户端内置，请求密钥用它包裹，响应密钥用它解开）
const PUB_KEY = "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDc1awKURsvACHORUhbbrebf3xuSy2v2DLO0wUP3Wh9ehWdrq2B3TiwHJpvl7jP2VZNvPjdjFLQ8J+X3KcqierF8RinhfPEhYDWF91BqExMKzg7BJJC+IOiW8OFFKrWRGudWzC9N2Dtm6/WvAyCnB0apEdN385qExv6nXzoVnEuAQIDAQAB";
const PRI_KEY = "MIICdwIBADANBgkqhkiG9w0BAQEFAASCAmEwggJdAgEAAoGBAJcDOP6tHa3CyPBkOSs18kKdvwvQ3yniGOrXOiBx4gojn7skzjJZqLlECI7bIXLElADQm82saferyHZegxYdxIKnOM4H0ECH6BmuXlhY7Q6LA85wFAttIYpbJUKfPYQI8Wuz/wm4KurZY1IibemKGzaOeSHhseeSBgno2eNSbXzjAgMBAAECgYAsazE/kBIzwyCxvPkn4aVRvO6t/hE2U5/6q7YYRwcy7kmUlX3lR4Qegol147TR+kqCdtntRHKi/C9pyeELB1R+mf9r34/yZnz8DjQHo7/UmZq3Fqew9p5FtmZq2d+EDWcwhfm8B3NJdBPtNAcuq4PcxzPYcICoW/2xW1M5pWbV4QJBAM4U5SQtOIW+6UXTi75djP9qIqy1WcuFmbugmLRodogkn5MTKph0S6cFoRdR9SCofzQp0jHYuro7PkVr8Wgj3zECQQC7l4BPD88SK+rl4N6WgP/i3AW0RfwWq3yL3Kren3teyVh0+xcp0Lfuw+5fEvEK9AwGkhaXW8zAw4o4c2PjxiBTAkEAkjkHQT0I3vVQBWiNvhwY4F3Jjqv6s8rvAs93qoJ4oC8EPtIZpiTWTQNUgvx3Jp4H69ZEu3OhQmSo0Y8+sfrJ8QJAGe4oM0WJJwbhEmOSARXVySMGutONtAiCT8bx65H5+LE2Q/1NR19tfViiA4xXu17epq3c55Et7VtaKNFydlK1twJBAIFWaFIv0VvQaYv8ykYcb3RDtFKMehhSZ7tGe4WJ1lSGtA9J6f7ZEAOKH3SbOYfRvfT+7pSrQYdYBJvp+SxvSUg=";

function loadKeys() {
    const pub = ReadPublicKey(PUB_KEY), pri = ReadPrivateKey(PRI_KEY);
    return {
        pub: { n: pub.n, e: pub.e, size: `${pub.n.toString(16)}`.length / 2 | 0 },
        pri: { n: pri.n, d: pri.d, size: `${pri.n.toString(16)}`.length / 2 | 0 }
    };
}

//新接口：AES 加密请求体，RSA 包裹密钥，响应同理解密
async function EncryptedCall(path, params, headers) {
    const key = RandStr(32);
    const wrap = BytesToB64(RsaEncrypt(Utf8Bytes(BytesToB64(Utf8Bytes(key))), Keys.pub));
    const body = BytesToB64(AesEncrypt(Utf8Bytes(JSON.stringify(params)), key));
    const res = await RawRequest({ method: "POST", url: ApiBase + path, headers: { ...headers, 'encrypt-key': wrap }, body });
    const respKey = res.headers['encrypt-key'];
    const text = RawBody(res);
    let obj = $.toObj(text);
    if (!respKey) return Unwrap(obj ?? text);
    const decKey = Utf8BytesToString(RsaDecrypt(B64ToBytes(respKey), Keys.pri));
    const key2 = Utf8BytesToString(B64ToBytes(decKey));
    if (obj && typeof obj.data === "string") obj.data = Unwrap(AesDecrypt(obj.data, key2));
    else obj = Unwrap(AesDecrypt(text.trim(), key2));
    return Unwrap(obj);
}

async function RawRequest(o) {
    const method = (o.method || "GET").toUpperCase();
    const opt = { url: o.url, headers: o.headers || {} };
    if (o.body !== undefined) opt.body = o.body;
    let resp;
    try {
        resp = method === "POST" ? await $.http.post(opt) : await $.http.get(opt);
    } catch (e) {
        throw new Error(`${e}`);
    }
    const headers = {};
    const raw = (resp && resp.headers) || {};
    Object.keys(raw).forEach(k => headers[k.toLowerCase()] = raw[k]);
    return { status: (resp && (resp.status || resp.statusCode)) || 0, headers, body: resp?.body ?? "" };
}

function RawBody(res) {
    let body = res && res.body;
    if (body && typeof body === "object") body = JSON.stringify(body);
    return `${body ?? ""}`.trim();
}

function Unwrap(v) {
    let cur = v;
    for (let i = 0; i < 3 && typeof cur === "string"; i++) {
        const t = $.toObj(cur);
        if (!t || typeof t !== "object") break;
        cur = t;
    }
    return cur;
}

/* ------------------------------ 加解密 ------------------------------ */

const SBOX = new Uint8Array(256), RSBOX = new Uint8Array(256), GEXP = new Uint8Array(512), GLOG = new Uint8Array(256);
(function initTables() {
    const xt = a => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
    let x = 1;
    for (let i = 0; i < 255; i++) { GEXP[i] = x; GLOG[x] = i; x ^= xt(x); }
    for (let i = 255; i < 512; i++) GEXP[i] = GEXP[i - 255];
    const rotl = (v, n) => ((v << n) | (v >> (8 - n))) & 0xff;
    for (let i = 0; i < 256; i++) {
        const b = i ? GEXP[255 - GLOG[i]] : 0;
        const s = (b ^ rotl(b, 1) ^ rotl(b, 2) ^ rotl(b, 3) ^ rotl(b, 4) ^ 0x63) & 0xff;
        SBOX[i] = s; RSBOX[s] = i;
    }
})();

const GMul = (a, b) => (a && b) ? GEXP[GLOG[a] + GLOG[b]] : 0;
const XTime = a => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;

function KeySchedule(keyBytes) {
    const Nk = keyBytes.length / 4, Nr = Nk + 6;
    const w = new Uint8Array(16 * (Nr + 1));
    w.set(keyBytes);
    let rcon = 1;
    for (let i = Nk; i < 4 * (Nr + 1); i++) {
        let t = [w[4 * i - 4], w[4 * i - 3], w[4 * i - 2], w[4 * i - 1]];
        if (i % Nk === 0) {
            t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
            rcon = XTime(rcon);
        } else if (Nk > 6 && i % Nk === 4) {
            t = t.map(v => SBOX[v]);
        }
        for (let j = 0; j < 4; j++) w[4 * i + j] = w[4 * (i - Nk) + j] ^ t[j];
    }
    return { w, Nr };
}

function AddRoundKey(s, ks, r) { for (let i = 0; i < 16; i++) s[i] ^= ks.w[16 * r + i]; }
function SubBytes(s) { for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]]; }
function InvSubBytes(s) { for (let i = 0; i < 16; i++) s[i] = RSBOX[s[i]]; }
function ShiftRows(s) {
    let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
}
function InvShiftRows(s) {
    let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
    t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
}
function MixColumns(s) {
    for (let c = 0; c < 4; c++) {
        const i = 4 * c, a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
        s[i] = GMul(a0, 2) ^ GMul(a1, 3) ^ a2 ^ a3;
        s[i + 1] = a0 ^ GMul(a1, 2) ^ GMul(a2, 3) ^ a3;
        s[i + 2] = a0 ^ a1 ^ GMul(a2, 2) ^ GMul(a3, 3);
        s[i + 3] = GMul(a0, 3) ^ a1 ^ a2 ^ GMul(a3, 2);
    }
}
function InvMixColumns(s) {
    for (let c = 0; c < 4; c++) {
        const i = 4 * c, a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
        s[i] = GMul(a0, 14) ^ GMul(a1, 11) ^ GMul(a2, 13) ^ GMul(a3, 9);
        s[i + 1] = GMul(a0, 9) ^ GMul(a1, 14) ^ GMul(a2, 11) ^ GMul(a3, 13);
        s[i + 2] = GMul(a0, 13) ^ GMul(a1, 9) ^ GMul(a2, 14) ^ GMul(a3, 11);
        s[i + 3] = GMul(a0, 11) ^ GMul(a1, 13) ^ GMul(a2, 9) ^ GMul(a3, 14);
    }
}
function EncBlock(s, ks) {
    AddRoundKey(s, ks, 0);
    for (let r = 1; r < ks.Nr; r++) { SubBytes(s); ShiftRows(s); MixColumns(s); AddRoundKey(s, ks, r); }
    SubBytes(s); ShiftRows(s); AddRoundKey(s, ks, ks.Nr);
}
function DecBlock(s, ks) {
    AddRoundKey(s, ks, ks.Nr);
    for (let r = ks.Nr - 1; r > 0; r--) { InvShiftRows(s); InvSubBytes(s); AddRoundKey(s, ks, r); InvMixColumns(s); }
    InvShiftRows(s); InvSubBytes(s); AddRoundKey(s, ks, 0);
}

//AES-ECB + PKCS7，返回原始字节
function AesEncrypt(plainBytes, keyStr) {
    const ks = KeySchedule(Utf8Bytes(keyStr));
    const padLen = 16 - (plainBytes.length % 16);
    const buf = new Uint8Array(plainBytes.length + padLen);
    buf.set(plainBytes);
    for (let i = plainBytes.length; i < buf.length; i++) buf[i] = padLen;
    for (let i = 0; i < buf.length; i += 16) EncBlock(buf.subarray(i, i + 16), ks);
    return buf;
}
function AesDecrypt(b64OrBytes, keyStr) {
    const raw = typeof b64OrBytes === "string" ? B64ToBytes(b64OrBytes.trim()) : b64OrBytes;
    const ks = KeySchedule(Utf8Bytes(keyStr));
    const buf = new Uint8Array(raw);
    for (let i = 0; i < buf.length; i += 16) DecBlock(buf.subarray(i, i + 16), ks);
    let len = buf.length;
    const pad = buf[len - 1];
    if (pad > 0 && pad <= 16 && pad <= len) len -= pad;
    return Utf8BytesToString(buf.subarray(0, len));
}

//RSA PKCS#1 v1.5
function RsaEncrypt(msgBytes, key) {
    const size = key.size, ps = new Uint8Array(size - msgBytes.length - 3);
    for (let i = 0; i < ps.length; i++) { let v = 0; while (!v) v = Math.floor(Math.random() * 255); ps[i] = v; }
    const em = new Uint8Array(size);
    em[0] = 0, em[1] = 2;
    em.set(ps, 2);
    em[2 + ps.length] = 0;
    em.set(msgBytes, 3 + ps.length);
    return BigToBytes(ModPow(BytesToBig(em), key.e, key.n), size);
}
function RsaDecrypt(ctBytes, key) {
    const size = key.size;
    const em = BigToBytes(ModPow(BytesToBig(ctBytes), key.d, key.n), size);
    let i = 2;
    while (i < em.length && em[i] !== 0) i++;
    return em.subarray(i + 1);
}

//BigInt
function BytesToBig(b) { let r = 0n; for (let i = 0; i < b.length; i++) r = (r << 8n) | BigInt(b[i]); return r; }
function BigToBytes(v, len) { const out = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { out[i] = Number(v & 255n); v >>= 8n; } return out; }
function ModPow(b, e, m) { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = r * b % m; e >>= 1n; b = b * b % m; } return r; }

//DER：只取需要的整数
function DerRead(buf, pos) {
    const tag = buf[pos];
    let len = buf[pos + 1], p = pos + 2;
    if (len & 0x80) {
        const n = len & 0x7f; len = 0;
        for (let i = 0; i < n; i++) len = (len << 8) | buf[p++];
    }
    return { tag, len, start: p, end: p + len };
}
function DerInts(buf, start, end) {
    const list = [];
    let p = start;
    while (p < end) {
        const node = DerRead(buf, p);
        if (node.tag === 0x02) list.push(buf.subarray(node.start, node.end));
        p = node.end;
    }
    return list;
}
function ReadPublicKey(b64) {
    const buf = B64ToBytes(b64);
    const outer = DerRead(buf, 0);
    const alg = DerRead(buf, outer.start);
    const bit = DerRead(buf, alg.end);
    const inner = buf.subarray(bit.start + 1, bit.end);
    const ints = DerInts(inner, DerRead(inner, 0).start, inner.length);
    return { n: BytesToBig(ints[0]), e: BytesToBig(ints[1]) };
}
function ReadPrivateKey(b64) {
    const buf = B64ToBytes(b64);
    const outer = DerRead(buf, 0);
    const ver = DerRead(buf, outer.start);
    const alg = DerRead(buf, ver.end);
    const oct = DerRead(buf, alg.end);
    const inner = buf.subarray(oct.start, oct.end);
    const ints = DerInts(inner, DerRead(inner, 0).start, inner.length);
    return { n: BytesToBig(ints[1]), d: BytesToBig(ints[3]) };
}

/* ------------------------------ 工具区 ------------------------------ */

function Utf8Bytes(str) {
    const bin = unescape(encodeURIComponent(str));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
function Utf8BytesToString(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
}
function BytesToB64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
}
function B64ToBytes(b64) {
    const bin = atob(`${b64}`.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
function RandStr(n) {
    const t = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let s = "";
    for (let i = 0; i < n; i++) s += t.charAt(Math.floor(Math.random() * t.length));
    return s;
}
function uuid() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === "x" ? r : (r & 3 | 8)).toString(16).toUpperCase();
    });
}
function num(v) {
    const n = Number(v);
    return (v === null || v === undefined || v === "" || isNaN(n)) ? "0.00" : n.toFixed(2);
}
//每日签到金币任务进度
//今天的日期，跟 signDate 对齐
function dateStr(d = new Date()) {
    const pad = n => `${n}`.padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

//解析任务解锁时间（本地时间字符串），iOS 用 / 分隔
function parseTaskTime(str) {
    if (!str) return NaN;
    const s = `${str}`.trim();
    if (/^\d+$/.test(s)) return Number(s);
    return new Date(s.replace(/-/g, "/")).getTime();
}

//解锁时刻展示：同日只显时分，跨天显月日时分
function fmtUnlock(ms) {
    const d = new Date(ms);
    const pad = n => `${n}`.padStart(2, "0");
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return dateStr(d) === dateStr() ? hm : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}

//剩余时长：小于 1 小时显分钟，否则显小时+分钟
function fmtRemain(ms) {
    const total = Math.max(0, Math.ceil(ms / 60000));
    if (total < 60) return `${total} 分钟`;
    const h = Math.floor(total / 60), m = total % 60;
    return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

//签到任务里今天那一档
function todaySlot(task) {
    return (task?.rewardList || []).find(x => `${x.signDate}` === dateStr()) || null;
}

//rewardStatus：2 已签到，4 未签到已过期，0 未开始；joinFlag 为 true 也表示已签
function isSlotSigned(item) {
    if (!item) return false;
    return item.joinFlag === true || `${item.rewardStatus}` === "2";
}

function signTaskLine(d) {
    const task = (d.signInTaskList || [])[0];
    if (!task) return "";
    const parts = [];
    if (task.targetCount) parts.push(`签到进度 ${task.nowCount ?? 0}/${task.targetCount} 天`);
    const days = task.continuousSignInDays ?? 0;
    const tier = (task.continuousRewardTiers || []).find(e => !e.claimed && e.days > days);
    if (tier) parts.push(`再签 ${tier.days - days} 天得 ${tier.awardNumber} 金币`);
    return parts.join(" ｜ ");
}

//会员状态：优先实时接口的 vipEndDate，等级名取会员信息接口，凭证快照只兜底；一个字段一行
function memberLines(user, info, live) {
    //老凭证没存 userId，实时查询调不了，直接提示重抓
    if (!live && user && !user.userId) return [`${icon("vip")} 会员：信息待更新`, `${icon("tip")} 重新抓一次凭证即可显示到期时间`];
    const flat = flattenObj(info || {});
    const name = pickLevel(flat) || vipTypeName((live && live.vipType) || (user && user.vipType));
    const expire = toTime(live && (live.vipEndDate || live.vipEnd)) || pickExpire(flat) || toTime(user && user.vipEnd);
    const days = pickDays(flat);
    const lines = [`${icon("vip")} 会员：${name || "未查到"}`];
    if (!expire) {
        if (days !== null) lines.push(days > 0 ? `${icon("expire")} 当前状态：剩余 ${days} 天` : `${icon("expire")} 当前状态：已过期`);
        return lines;
    }
    const left = Math.ceil((expire - Date.now()) / 86400000);
    if (left > 0) {
        lines.push(`⏳ 到期时间：${fmtDateTime(expire)}`);
        lines.push(`${icon("status")} 当前状态：剩余 ${left} 天`);
    } else {
        const over = Math.floor((Date.now() - expire) / 86400000);
        lines.push(`⏳ 到期时间：${fmtDateTime(expire)}`);
        lines.push(`${icon("status")} 当前状态：已过期${over > 0 ? ` ${over} 天` : ""}`);
    }
    return lines;
}

//vipType 兜个中文名，接口没下发等级名时不至于空着
function vipTypeName(v) {
    const s = `${v || ""}`.trim().toLowerCase();
    if (!s) return "";
    if (s === "common_user" || s === "commonuser") return "普通用户";
    return /vip|member/.test(s) ? "会员" : "";
}

function fmtDateTime(ms) {
    const d = new Date(ms);
    const pad = n => `${n}`.padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

//嵌套对象摊平成 小写键 → 值，只留标量
function flattenObj(obj, out = {}, depth = 0) {
    if (!obj || typeof obj !== "object" || depth > 3) return out;
    for (const [k, v] of Object.entries(obj)) {
        const key = `${k}`.toLowerCase();
        if (v && typeof v === "object") flattenObj(v, out, depth + 1);
        else if (out[key] === undefined) out[key] = v;
    }
    return out;
}

function pickLevel(map) {
    const keys = ["levelname", "memberlevel", "viplevelname", "vipname", "leveltext", "gradename", "viplevel"];
    for (const k of keys) {
        const v = `${map[k] ?? ""}`.trim();
        if (v && !/^\d+$/.test(v)) return v;
    }
    return "";
}

//优先带 vip/member 字样的到期字段，再退到通用到期字段
function pickExpire(map) {
    const scan = re => {
        let best = null;
        for (const [k, v] of Object.entries(map)) {
            if (!re.test(k)) continue;
            const t = toTime(v);
            if (t && (!best || t > best)) best = t;
        }
        return best;
    };
    return scan(/(vip|member).*(expire|end|deadline|valid|invalid|overtime)|(expire|endtime|enddate|deadline|validtime|overtime).*(vip|member)/)
        || scan(/expire|endtime|enddate|deadline|invalid|validtime|overtime/);
}

function pickDays(map) {
    for (const [k, v] of Object.entries(map)) {
        if (!/(remain|residue|surplus|left).*day|day.*(remain|residue|left)/.test(k)) continue;
        const n = Number(v);
        if (!isNaN(n) && n >= 0) return n;
    }
    return null;
}

//毫秒/秒时间戳、带年份的日期串才认；纯数字短值（如等级 3）不当时间
function toTime(v) {
    if (v === undefined || v === null || `${v}`.trim() === "") return null;
    const s = `${v}`.trim();
    const inRange = ms => (ms > 946684800000 && ms < 4102444800000 ? ms : null);
    if (/^\d{13}$/.test(s)) return inRange(Number(s));
    if (/^\d{10}$/.test(s)) return inRange(Number(s) * 1000);
    if (!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s)) return null;
    const t = new Date(s.replace(/-/g, "/")).getTime();
    return isNaN(t) ? null : inRange(t);
}

function fmtDate(ms) {
    const d = new Date(ms);
    const pad = n => `${n}`.padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function DoubleLog(...t) {
    $.log(...t);
    $.notifyMsg.push(t.join(" "));
}
function debug(t, tag) {
    if (`${$.is_debug}` === "true") console.log(`[调试] ${tag} ${typeof t === "string" ? t : JSON.stringify(t)}`);
}
async function sendMsg(msg) {
    if (!msg) return;
    $.isNode() ? await notify.sendNotify($.name, msg) : $.msg($.name, $.title, msg);
}

//用户信息：App 侧报文，body 是 {"json": AES(参数)}，头里带 sign/nonce/timestamp
async function fetchUserInfo(user) {
    if (!user.userId) throw new Error("凭证里没存 userId，重新抓一次凭证");
    const ts = `${Date.now()}`;
    let nonce = "";
    for (let i = 0; i < 6; i++) nonce += Math.floor(9 * Math.random());
    const sign = BytesToB64(AesEncrypt(Utf8Bytes(ts + nonce), UserInfoApi.signKey));
    const inner = JSON.stringify({
        serviceNoStr: "api_user_info_one",
        userId: user.userId,
        city: user.city || "信阳市"
    });
    const body = JSON.stringify({ json: BytesToB64(AesEncrypt(Utf8Bytes(inner), H5Key)) });
    const res = await RawRequest({
        method: "POST",
        url: UserInfoApi.url,
        headers: {
            "content-type": "application/json;charset=UTF-8",
            "accept": "*/*",
            "application": "app",
            "apiversion": "2",
            "appversion": AppVersion,
            "appchannel": "App Store",
            "system": "iOS",
            "x-device-type": "iOS",
            "x-device-id": user.deviceId || uuid(),
            "city": encodeURIComponent(user.city || "信阳市"),
            "city-code": user.cityCode || "",
            "waimai-accept-encoding": "gzip",
            "token": user.token,
            "nonce": nonce,
            "timestamp": ts,
            "x-fetch-ts": ts,
            "sign": sign
        },
        body
    });
    const obj = BodyObj(RawBody(res));
    const info = $.toObj(AesDecrypt(obj?.data || "", H5Key));
    if (!info) throw new Error(`用户信息解析失败（${obj?.code ?? ""}${obj?.message || obj?.msg || ""}）`);
    return info;
}

/* --- 通知图标 start --- */
//状态与常用字段的图标，换风格只改这一张表
const ICON = {
    summary: "📊",
    account: "👤",
    success: "👍",
    fail: "🙁",
    error: "⛔️",
    warn: "⚠️",
    info: "ℹ️",
    pending: "⏳",
    done: "🎉",
    sad: "😵",
    sign: "✨",
    streak: "🔥",
    calendar: "🗓",
    gift: "🎁",
    box: "🎁",
    coin: "🪙",
    cash: "💰",
    money: "💵",
    payout: "💸",
    wallet: "🏦",
    profit: "📈",
    commission: "💼",
    redpack: "🧧",
    energy: "⚡",
    task: "📋",
    package: "📦",
    disk: "💾",
    folder: "🗂",
    free: "🆓",
    vip: "👑",
    expire: "⏳",
    status: "📅",
    tip: "💡",
    key: "🔑",
    result: "🎯"
};

//备选配色：换一套只需从数组里挑一个填到上面 ICON
const ICON_CHOICES = {
    success: ["💚", "✅", "🎉", "🌟", "🏆", "👍", "🍀", "💎", "🟢"],
    fail: ["💔", "❌", "🥀", "😵", "🚫", "🙁", "😢", "💢", "🔴"],
    warn: ["⚠️", "🟡", "🔔", "📢", "❗️", "🧐", "🟠"],
    error: ["⛔️", "🚫", "❌", "😖", "🛑"]
};

//取图标：icon("success")；没登记的状态回落 info
function icon(name) {
    return ICON[`${name}`] || ICON.info;
}
/* --- 通知图标 end --- */

/* ------------------------------ 抓凭证 ------------------------------ */
async function getCookie() {
    const req = typeof $request !== "undefined" ? $request : {};
    const res = typeof $response !== "undefined" ? $response : {};
    if (`${req.method || "GET"}`.toUpperCase() === "OPTIONS") return;

    const header = ObjectKeys2LowerCase(req.headers || {}) ?? {};
    const token = header["token"];
    if (!token) throw new Error("请求头没带 token，确认已登录且 MITM 生效");

    const reqBody = BodyObj(req.body);
    const params = $.toObj(AesDecrypt(reqBody.json || "", H5Key)) || {};

    const rawRes = RawBody(res);
    const resBody = BodyObj(rawRes);
    let info = {};
    try {
        info = $.toObj(AesDecrypt(resBody.data || "", H5Key)) || {};
    } catch (e) {
        throw new Error(`响应体解析失败（长度 ${rawRes.length}，开头 ${rawRes.slice(0, 40)}）`);
    }

    const innerUid = `${info.uid || ""}`;
    const phone = `${info.phoneNumber || info.meituanAccount || ""}`;
    const openid = `${info.openid || ""}`;
    if (!openid && !innerUid) throw new Error(`响应里没解析到账号标识（body 长度 ${rawRes.length}）`);

    //认领顺序：openid（微信唯一标识）→ 内部 uid → token
    let index = -1;
    if (openid) index = userCookie.findIndex(e => `${e.openid || ""}` === openid);
    if (index < 0 && innerUid) index = userCookie.findIndex(e => `${e.innerUid || ""}` === innerUid);
    if (index < 0) index = userCookie.findIndex(e => e.token === token);

    const old = index >= 0 ? userCookie[index] : null;
    const next = old ? { ...old } : {};
    next.token = token;
    if (openid) next.openid = openid;
    if (innerUid) next.innerUid = innerUid;
    if (phone) next.mobile = phone;
    next.city = params.city || old?.city || "信阳市";
    if (params.userId) next.userId = `${params.userId}`;
    if (header["city-code"]) next.cityCode = `${header["city-code"]}`;
    next.deviceId = header["x-device-id"] || old?.deviceId || uuid();
    if (info.nickName) next.userName = `${info.nickName}`.trim();
    //会员到期与等级只有这个接口下发，顺手存下来给通知用
    if (info.vipEndDate) next.vipEnd = `${info.vipEndDate}`;
    if (info.vipType) next.vipType = `${info.vipType}`;
    if (info.level !== undefined && info.level !== null) next.level = `${info.level}`;

    index >= 0 ? userCookie[index] = next : userCookie.push(next);
    $.setjson(userCookie, ckName);

    const tip = [
        `${icon("account")} 账号：${accountName(next)}`,
        userCookie.length > 1 ? `${icon("summary")} 共 ${userCookie.length} 个账号` : "",
        `${icon("info")} 抓完可关「获取CK」`
    ].filter(Boolean).join("\n");
    $.msg($.name, old ? `${icon("success")} 凭证已更新` : `${icon("success")} 凭证已保存`, tip);
}

//通知标识：openid 脱敏（om6P****pf2w），无则内部 uid 脱敏，再退手机号
function accountName(u) {
    if (u.openid) return maskOpenid(u.openid);
    if (u.innerUid) return maskNum(u.innerUid);
    if (u.mobile) return maskPhone(u.mobile);
    return `账号${u.index || 1}`;
}

function maskOpenid(s) {
    s = `${s || ""}`;
    return s.length <= 8 ? s : `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function maskNum(s) {
    s = `${s || ""}`;
    return s.length <= 8 ? s : `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function maskPhone(phone) {
    const s = `${phone || ""}`;
    return /^\d{11}$/.test(s) ? `${s.slice(0, 3)}****${s.slice(7)}` : s;
}

//请求/响应体可能是明文 JSON，也可能是 base64 后的 JSON
function BodyObj(raw) {
    const text = `${raw ?? ""}`.trim();
    if (!text) return {};
    const direct = $.toObj(text);
    if (direct) return direct;
    try { return $.toObj(Utf8BytesToString(B64ToBytes(text))) || {}; } catch (e) { return {}; }
}

function ObjectKeys2LowerCase(obj) {
    if (!obj) return {};
    return Object.keys(obj).reduce((a, k) => (a[k.toLowerCase()] = obj[k], a), {});
}

/* ------------------------------ 启动 ------------------------------ */
(async () => {
    if (typeof $request !== "undefined" || typeof $response !== "undefined") {
        await getCookie();
    } else {
        $.userList = userCookie.filter(e => e && e.token).map(e => new UserInfo(e));
        if (!$.userList.length) {
            const body = `${icon("error")} 没有凭证\n${icon("tip")} 打开 App 进「我的」页面抓一次凭证`;
            $.isNode() ? notify.sendNotify($.name, body) : $.msg($.name, `${icon("error")} 没有凭证`, `${icon("tip")} 打开 App 进「我的」页面抓一次凭证`);
            return;
        }
        await main();
    }
})().catch(e => {
    $.logErr(e);
    const body = `${icon("error")} 运行出错：${e?.message || e}`;
    $.isNode() ? notify.sendNotify($.name, body) : $.msg($.name, `${icon("error")} 运行出错`, `${e?.message || e}`);
}).finally(() => {
    $.done();
});
function Env(name, opts) {
  class Http {
    constructor(env) {
      this.env = env
    }

    send(opts, method = 'GET') {
      opts = typeof opts === 'string' ? { url: opts } : opts
      let sender = this.get
      if (method === 'POST') {
        sender = this.post
      }

      const delayPromise = (promise, delay = 1000) => {
        return Promise.race([
          promise,
          new Promise((resolve, reject) => {
            setTimeout(() => {
              reject(new Error('请求超时'))
            }, delay)
          })
        ])
      }

      const call = new Promise((resolve, reject) => {
        sender.call(this, opts, (err, resp, body) => {
          if (err) reject(err)
          else resolve(resp)
        })
      })

      return opts.timeout ? delayPromise(call, opts.timeout) : call
    }

    get(opts) {
      return this.send.call(this.env, opts)
    }

    post(opts) {
      return this.send.call(this.env, opts, 'POST')
    }
  }

  return new (class {
    constructor(name, opts) {
      this.logLevels = { debug: 0, info: 1, warn: 2, error: 3 }
      this.logLevelPrefixs = {
        debug: '[DEBUG] ',
        info: '[INFO] ',
        warn: '[WARN] ',
        error: '[ERROR] '
      }
      this.logLevel = 'info'
      this.name = name
      this.http = new Http(this)
      this.data = null
      this.dataFile = 'box.dat'
      this.logs = []
      this.isMute = false
      this.isNeedRewrite = false
      this.logSeparator = '\n'
      this.encoding = 'utf-8'
      this.startTime = new Date().getTime()
      Object.assign(this, opts)
      this.log('', `🔔${this.name}, 开始!`)
    }

    getEnv() {
      if ('undefined' !== typeof Egern) return 'Egern'
      if ('undefined' !== typeof $environment && $environment['surge-version'])
        return 'Surge'
      if ('undefined' !== typeof $environment && $environment['stash-version'])
        return 'Stash'
      if ('undefined' !== typeof module && !!module.exports) return 'Node.js'
      if ('undefined' !== typeof $task) return 'Quantumult X'
      if ('undefined' !== typeof $loon) return 'Loon'
      if ('undefined' !== typeof $rocket) return 'Shadowrocket'
    }

    isNode() {
      return 'Node.js' === this.getEnv()
    }

    isQuanX() {
      return 'Quantumult X' === this.getEnv()
    }

    isSurge() {
      return 'Surge' === this.getEnv()
    }

    isLoon() {
      return 'Loon' === this.getEnv()
    }

    isShadowrocket() {
      return 'Shadowrocket' === this.getEnv()
    }

    isStash() {
      return 'Stash' === this.getEnv()
    }

    isEgern() {
      return 'Egern' === this.getEnv()
    }

    toObj(str, defaultValue = null) {
      try {
        return JSON.parse(str)
      } catch {
        return defaultValue
      }
    }

    toStr(obj, defaultValue = null, ...args) {
      try {
        return JSON.stringify(obj, ...args)
      } catch {
        return defaultValue
      }
    }

    getjson(key, defaultValue) {
      let json = defaultValue
      const val = this.getdata(key)
      if (val) {
        try {
          json = JSON.parse(this.getdata(key))
        } catch {}
      }
      return json
    }

    setjson(val, key) {
      try {
        return this.setdata(JSON.stringify(val), key)
      } catch {
        return false
      }
    }

    getScript(url) {
      return new Promise((resolve) => {
        this.get({ url }, (err, resp, body) => resolve(body))
      })
    }

    runScript(script, runOpts) {
      return new Promise((resolve) => {
        let httpapi = this.getdata('@chavy_boxjs_userCfgs.httpapi')
        httpapi = httpapi ? httpapi.replace(/\n/g, '').trim() : httpapi
        let httpapi_timeout = this.getdata(
          '@chavy_boxjs_userCfgs.httpapi_timeout'
        )
        httpapi_timeout = httpapi_timeout ? httpapi_timeout * 1 : 20
        httpapi_timeout =
          runOpts && runOpts.timeout ? runOpts.timeout : httpapi_timeout
        const [key, addr] = httpapi.split('@')
        const opts = {
          url: `http://${addr}/v1/scripting/evaluate`,
          body: {
            script_text: script,
            mock_type: 'cron',
            timeout: httpapi_timeout
          },
          headers: {
            'X-Key': key,
            'Accept': '*/*'
          },
          policy: 'DIRECT',
          timeout: httpapi_timeout
        }
        this.post(opts, (err, resp, body) => resolve(body))
      }).catch((e) => this.logErr(e))
    }

    loaddata() {
      if (this.isNode()) {
        this.fs = this.fs ? this.fs : require('fs')
        this.path = this.path ? this.path : require('path')
        const curDirDataFilePath = this.path.resolve(this.dataFile)
        const rootDirDataFilePath = this.path.resolve(
          process.cwd(),
          this.dataFile
        )
        const isCurDirDataFile = this.fs.existsSync(curDirDataFilePath)
        const isRootDirDataFile =
          !isCurDirDataFile && this.fs.existsSync(rootDirDataFilePath)
        if (isCurDirDataFile || isRootDirDataFile) {
          const datPath = isCurDirDataFile
            ? curDirDataFilePath
            : rootDirDataFilePath
          try {
            return JSON.parse(this.fs.readFileSync(datPath))
          } catch (e) {
            return {}
          }
        } else return {}
      } else return {}
    }

    writedata() {
      if (this.isNode()) {
        this.fs = this.fs ? this.fs : require('fs')
        this.path = this.path ? this.path : require('path')
        const curDirDataFilePath = this.path.resolve(this.dataFile)
        const rootDirDataFilePath = this.path.resolve(
          process.cwd(),
          this.dataFile
        )
        const isCurDirDataFile = this.fs.existsSync(curDirDataFilePath)
        const isRootDirDataFile =
          !isCurDirDataFile && this.fs.existsSync(rootDirDataFilePath)
        const jsondata = JSON.stringify(this.data)
        if (isCurDirDataFile) {
          this.fs.writeFileSync(curDirDataFilePath, jsondata)
        } else if (isRootDirDataFile) {
          this.fs.writeFileSync(rootDirDataFilePath, jsondata)
        } else {
          this.fs.writeFileSync(curDirDataFilePath, jsondata)
        }
      }
    }

    lodash_get(source, path, defaultValue = undefined) {
      const paths = path.replace(/\[(\d+)\]/g, '.$1').split('.')
      let result = source
      for (const p of paths) {
        result = Object(result)[p]
        if (result === undefined) {
          return defaultValue
        }
      }
      return result
    }

    lodash_set(obj, path, value) {
      if (Object(obj) !== obj) return obj
      if (!Array.isArray(path)) path = path.toString().match(/[^.[\]]+/g) || []
      path
        .slice(0, -1)
        .reduce(
          (a, c, i) =>
            Object(a[c]) === a[c]
              ? a[c]
              : (a[c] = Math.abs(path[i + 1]) >> 0 === +path[i + 1] ? [] : {}),
          obj
        )[path[path.length - 1]] = value
      return obj
    }

    getdata(key) {
      let val = this.getval(key)
      // 如果以 @
      if (/^@/.test(key)) {
        const [, objkey, paths] = /^@(.*?)\.(.*?)$/.exec(key)
        const objval = objkey ? this.getval(objkey) : ''
        if (objval) {
          try {
            const objedval = JSON.parse(objval)
            val = objedval ? this.lodash_get(objedval, paths, '') : val
          } catch (e) {
            val = ''
          }
        }
      }
      return val
    }

    setdata(val, key) {
      let issuc = false
      if (/^@/.test(key)) {
        const [, objkey, paths] = /^@(.*?)\.(.*?)$/.exec(key)
        const objdat = this.getval(objkey)
        const objval = objkey
          ? objdat === 'null'
            ? null
            : objdat || '{}'
          : '{}'
        try {
          const objedval = JSON.parse(objval)
          this.lodash_set(objedval, paths, val)
          issuc = this.setval(JSON.stringify(objedval), objkey)
        } catch (e) {
          const objedval = {}
          this.lodash_set(objedval, paths, val)
          issuc = this.setval(JSON.stringify(objedval), objkey)
        }
      } else {
        issuc = this.setval(val, key)
      }
      return issuc
    }

    getval(key) {
      switch (this.getEnv()) {
        case 'Surge':
        case 'Loon':
        case 'Stash':
        case 'Shadowrocket':
        case 'Egern':
          return $persistentStore.read(key)
        case 'Quantumult X':
          return $prefs.valueForKey(key)
        case 'Node.js':
          this.data = this.loaddata()
          return this.data[key]
        default:
          return (this.data && this.data[key]) || null
      }
    }

    setval(val, key) {
      switch (this.getEnv()) {
        case 'Surge':
        case 'Loon':
        case 'Stash':
        case 'Shadowrocket':
        case 'Egern':
          return $persistentStore.write(val, key)
        case 'Quantumult X':
          return $prefs.setValueForKey(val, key)
        case 'Node.js':
          this.data = this.loaddata()
          this.data[key] = val
          this.writedata()
          return true
        default:
          return (this.data && this.data[key]) || null
      }
    }

    initGotEnv(opts) {
      this.got = this.got ? this.got : require('got')
      this.cktough = this.cktough ? this.cktough : require('tough-cookie')
      this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar()
      if (opts) {
        opts.headers = opts.headers ? opts.headers : {}
        if (opts) {
          opts.headers = opts.headers ? opts.headers : {}
          if (
            undefined === opts.headers.cookie &&
            undefined === opts.headers.Cookie &&
            undefined === opts.cookieJar
          ) {
            opts.cookieJar = this.ckjar
          }
        }
        if (undefined === opts.agent) {
          const agent = this.getProxyAgent(opts.url)
          if (agent) opts.agent = agent
        }
      }
    }

    // 读取 HTTP_PROXY / HTTPS_PROXY / NO_PROXY 环境变量, 依赖 hpagent
    getProxyAgent(url) {
      const env = process.env
      if (undefined === this.proxyAgent) {
        this.proxyAgent = null
        const httpProxy = env.http_proxy || env.HTTP_PROXY
        const httpsProxy = env.https_proxy || env.HTTPS_PROXY
        if (httpProxy || httpsProxy) {
          try {
            const { HttpProxyAgent, HttpsProxyAgent } = require('hpagent')
            this.proxyAgent = {}
            if (httpProxy)
              this.proxyAgent.http = new HttpProxyAgent({ proxy: httpProxy })
            if (httpsProxy)
              this.proxyAgent.https = new HttpsProxyAgent({ proxy: httpsProxy })
          } catch (e) {
            this.proxyAgent = null
            this.log(
              '',
              `❗️${this.name}, 代理未生效!`,
              e.code === 'MODULE_NOT_FOUND'
                ? '请先安装依赖: npm i hpagent'
                : e.message
            )
          }
        }
      }
      if (!this.proxyAgent) return
      const noProxy = env.no_proxy || env.NO_PROXY
      if (noProxy) {
        let hostname, port
        try {
          const u = new URL(String(url))
          hostname = u.hostname
          port = u.port || (u.protocol === 'https:' ? '443' : '80')
        } catch {
          return this.proxyAgent
        }
        const isBypass = noProxy
          .split(/[\s,]+/)
          .filter(Boolean)
          .some((rule) => {
            if (rule === '*') return true
            const [ruleHost, rulePort] = rule.split(':')
            if (rulePort && rulePort !== port) return false
            const domain = ruleHost.replace(/^\*?\./, '')
            return hostname === domain || hostname.endsWith(`.${domain}`)
          })
        if (isBypass) return
      }
      return this.proxyAgent
    }

    get(request, callback = () => {}) {
      if (request.headers) {
        delete request.headers['Content-Type']
        delete request.headers['Content-Length']

        // HTTP/2 全是小写
        delete request.headers['content-type']
        delete request.headers['content-length']
      }
      if (request.params) {
        request.url += '?' + this.queryStr(request.params)
      }
      // followRedirect 禁止重定向
      if (
        typeof request.followRedirect !== 'undefined' &&
        !request['followRedirect']
      ) {
        if (this.isSurge() || this.isLoon()) request['auto-redirect'] = false // Surge & Loon
        if (this.isQuanX())
          request.opts
            ? (request['opts']['redirection'] = false)
            : (request.opts = { redirection: false }) // Quantumult X
      }
      switch (this.getEnv()) {
        case 'Surge':
        case 'Loon':
        case 'Stash':
        case 'Shadowrocket':
        case 'Egern':
        default:
          if (this.isSurge() && this.isNeedRewrite) {
            request.headers = request.headers || {}
            Object.assign(request.headers, { 'X-Surge-Skip-Scripting': false })
          }
          $httpClient.get(request, (err, resp, body) => {
            if (!err && resp) {
              resp.body = body
              resp.statusCode = resp.status ? resp.status : resp.statusCode
              resp.status = resp.statusCode
            }
            callback(err, resp, body)
          })
          break
        case 'Quantumult X':
          if (this.isNeedRewrite) {
            request.opts = request.opts || {}
            Object.assign(request.opts, { hints: false })
          }
          $task.fetch(request).then(
            (resp) => {
              const {
                statusCode: status,
                statusCode,
                headers,
                body,
                bodyBytes
              } = resp
              callback(
                null,
                { status, statusCode, headers, body, bodyBytes },
                body,
                bodyBytes
              )
            },
            (err) => callback((err && err.error) || 'UndefinedError')
          )
          break
        case 'Node.js':
          let iconv = require('iconv-lite')
          this.initGotEnv(request)
          this.got(request)
            .on('redirect', (resp, nextOpts) => {
              try {
                const currentUrl =
                  resp.url ||
                  resp.request?.requestUrl ||
                  resp.request?.options?.url ||
                  nextOpts.url
                const setCookie = resp.headers?.['set-cookie']
                const cookieList = Array.isArray(setCookie)
                  ? setCookie
                  : [setCookie]
                for (const ck of cookieList) {
                  try {
                    if (ck && currentUrl) {
                      this.ckjar.setCookieSync(ck, String(currentUrl))
                    }
                  } catch (e) {
                    this.logErr(e)
                  }
                }
                nextOpts.cookieJar = this.ckjar
              } catch (e) {
                this.logErr(e)
              }
              // this.ckjar.setCookieSync(resp.headers['set-cookie'].map(Cookie.parse).toString())
            })
            .then(
              (resp) => {
                const {
                  statusCode: status,
                  statusCode,
                  headers,
                  rawBody
                } = resp
                const body = iconv.decode(rawBody, this.encoding)
                callback(
                  null,
                  { status, statusCode, headers, rawBody, body },
                  body
                )
              },
              (err) => {
                const { message: error, response: resp } = err
                callback(
                  error,
                  resp,
                  resp && iconv.decode(resp.rawBody, this.encoding)
                )
              }
            )
          break
      }
    }

    post(request, callback = () => {}) {
      const method = request.method
        ? request.method.toLocaleLowerCase()
        : 'post'

      // 如果指定了请求体, 但没指定 `Content-Type`、`content-type`, 则自动生成。
      if (
        request.body &&
        request.headers &&
        !request.headers['Content-Type'] &&
        !request.headers['content-type']
      ) {
        // HTTP/1、HTTP/2 都支持小写 headers
        request.headers['content-type'] = 'application/x-www-form-urlencoded'
      }
      // 为避免指定错误 `content-length` 这里删除该属性，由工具端 (HttpClient) 负责重新计算并赋值
      if (request.headers) {
        delete request.headers['Content-Length']
        delete request.headers['content-length']
      }
      // followRedirect 禁止重定向
      if (
        typeof request.followRedirect !== 'undefined' &&
        !request['followRedirect']
      ) {
        if (this.isSurge() || this.isLoon()) request['auto-redirect'] = false // Surge & Loon
        if (this.isQuanX())
          request.opts
            ? (request['opts']['redirection'] = false)
            : (request.opts = { redirection: false }) // Quantumult X
      }
      switch (this.getEnv()) {
        case 'Surge':
        case 'Loon':
        case 'Stash':
        case 'Shadowrocket':
        case 'Egern':
        default:
          if (this.isSurge() && this.isNeedRewrite) {
            request.headers = request.headers || {}
            Object.assign(request.headers, { 'X-Surge-Skip-Scripting': false })
          }
          $httpClient[method](request, (err, resp, body) => {
            if (!err && resp) {
              resp.body = body
              resp.statusCode = resp.status ? resp.status : resp.statusCode
              resp.status = resp.statusCode
            }
            callback(err, resp, body)
          })
          break
        case 'Quantumult X':
          request.method = method
          if (this.isNeedRewrite) {
            request.opts = request.opts || {}
            Object.assign(request.opts, { hints: false })
          }
          $task.fetch(request).then(
            (resp) => {
              const {
                statusCode: status,
                statusCode,
                headers,
                body,
                bodyBytes
              } = resp
              callback(
                null,
                { status, statusCode, headers, body, bodyBytes },
                body,
                bodyBytes
              )
            },
            (err) => callback((err && err.error) || 'UndefinedError')
          )
          break
        case 'Node.js':
          let iconv = require('iconv-lite')
          this.initGotEnv(request)
          const { url, ..._request } = request
          this.got[method](url, _request).then(
            (resp) => {
              const { statusCode: status, statusCode, headers, rawBody } = resp
              const body = iconv.decode(rawBody, this.encoding)
              callback(
                null,
                { status, statusCode, headers, rawBody, body },
                body
              )
            },
            (err) => {
              const { message: error, response: resp } = err
              callback(
                error,
                resp,
                resp && iconv.decode(resp.rawBody, this.encoding)
              )
            }
          )
          break
      }
    }
    /**
     *
     * 示例:$.time('yyyy-MM-dd qq HH:mm:ss.S')
     *    :$.time('yyyyMMddHHmmssS')
     *    y:年 M:月 d:日 q:季 H:时 m:分 s:秒 S:毫秒
     *    其中y可选0-4位占位符、S可选0-1位占位符，其余可选0-2位占位符
     * @param {string} fmt 格式化参数
     * @param {number} 可选: 根据指定时间戳返回格式化日期
     *
     */
    time(fmt, ts = null) {
      const date = ts ? new Date(ts) : new Date()
      let o = {
        'M+': date.getMonth() + 1,
        'd+': date.getDate(),
        'H+': date.getHours(),
        'm+': date.getMinutes(),
        's+': date.getSeconds(),
        'q+': Math.floor((date.getMonth() + 3) / 3),
        'S': date.getMilliseconds()
      }
      if (/(y+)/.test(fmt))
        fmt = fmt.replace(
          RegExp.$1,
          (date.getFullYear() + '').substr(4 - RegExp.$1.length)
        )
      for (let k in o)
        if (new RegExp('(' + k + ')').test(fmt))
          fmt = fmt.replace(
            RegExp.$1,
            RegExp.$1.length == 1
              ? o[k]
              : ('00' + o[k]).substr(('' + o[k]).length)
          )
      return fmt
    }

    /**
     *
     * @param {Object} options
     * @returns {String} 将 Object 对象 转换成 queryStr: key=val&name=senku
     */
    queryStr(options) {
      let queryString = ''

      for (const key in options) {
        let value = options[key]
        if (value != null && value !== '') {
          if (typeof value === 'object') {
            value = JSON.stringify(value)
          }
          queryString += `${key}=${value}&`
        }
      }
      queryString = queryString.substring(0, queryString.length - 1)

      return queryString
    }

    /**
     * 系统通知
     *
     * > 通知参数: 同时支持 QuanX 和 Loon 两种格式, EnvJs根据运行环境自动转换, Surge 环境不支持多媒体通知
     *
     * 示例:
     * $.msg(title, subt, desc, 'twitter://')
     * $.msg(title, subt, desc, { 'open-url': 'twitter://', 'media-url': 'https://github.githubassets.com/images/modules/open_graph/github-mark.png' })
     * $.msg(title, subt, desc, { 'open-url': 'https://bing.com', 'media-url': 'https://github.githubassets.com/images/modules/open_graph/github-mark.png' })
     *
     * @param {*} title 标题
     * @param {*} subt 副标题
     * @param {*} desc 通知详情
     * @param {*} opts 通知参数
     *
     */
    msg(title = name, subt = '', desc = '', opts = {}) {
      const toEnvOpts = (rawopts) => {
        const { $open, $copy, $media, $mediaMime } = rawopts
        switch (typeof rawopts) {
          case undefined:
            return rawopts
          case 'string':
            switch (this.getEnv()) {
              case 'Surge':
              case 'Stash':
              case 'Egern':
              default:
                return { url: rawopts }
              case 'Loon':
              case 'Shadowrocket':
                return rawopts
              case 'Quantumult X':
                return { 'open-url': rawopts }
              case 'Node.js':
                return undefined
            }
          case 'object':
            switch (this.getEnv()) {
              case 'Surge':
              case 'Stash':
              case 'Shadowrocket':
              case 'Egern':
              default: {
                const options = {}

                // 打开URL
                let openUrl =
                  rawopts.openUrl || rawopts.url || rawopts['open-url'] || $open
                if (openUrl)
                  Object.assign(options, { action: 'open-url', url: openUrl })

                // 粘贴板
                let copy =
                  rawopts['update-pasteboard'] ||
                  rawopts.updatePasteboard ||
                  $copy
                if (copy) {
                  Object.assign(options, { action: 'clipboard', text: copy })
                }

                // 图片通知
                let mediaUrl =
                  rawopts.mediaUrl || rawopts['media-url'] || $media
                if (mediaUrl) {
                  let media = undefined
                  let mime = undefined
                  // http 开头的网络地址
                  if (mediaUrl.startsWith('http')) {
                    //不做任何操作
                  }
                  // 带标识的 Base64 字符串
                  // data:image/png;base64,iVBORw0KGgo...
                  else if (mediaUrl.startsWith('data:')) {
                    const [data] = mediaUrl.split(';')
                    const [, base64str] = mediaUrl.split(',')
                    media = base64str
                    mime = data.replace('data:', '')
                  }
                  // 没有标识的 Base64 字符串
                  // iVBORw0KGgo...
                  else {
                    // https://stackoverflow.com/questions/57976898/how-to-get-mime-type-from-base-64-string
                    const getMimeFromBase64 = (encoded) => {
                      const signatures = {
                        'JVBERi0': 'application/pdf',
                        'R0lGODdh': 'image/gif',
                        'R0lGODlh': 'image/gif',
                        'iVBORw0KGgo': 'image/png',
                        '/9j/': 'image/jpg'
                      }
                      for (var s in signatures) {
                        if (encoded.indexOf(s) === 0) {
                          return signatures[s]
                        }
                      }
                      return null
                    }
                    media = mediaUrl
                    mime = getMimeFromBase64(mediaUrl)
                  }

                  Object.assign(options, {
                    'media-url': mediaUrl,
                    'media-base64': media,
                    'media-base64-mime': $mediaMime ?? mime
                  })
                }

                Object.assign(options, {
                  'auto-dismiss': rawopts['auto-dismiss'],
                  'sound': rawopts['sound']
                })
                return options
              }
              case 'Loon': {
                const options = {}

                let openUrl =
                  rawopts.openUrl || rawopts.url || rawopts['open-url'] || $open
                if (openUrl) Object.assign(options, { openUrl })

                let mediaUrl =
                  rawopts.mediaUrl || rawopts['media-url'] || $media
                if (mediaUrl) Object.assign(options, { mediaUrl })

                console.log(JSON.stringify(options))
                return options
              }
              case 'Quantumult X': {
                const options = {}

                let openUrl =
                  rawopts['open-url'] || rawopts.url || rawopts.openUrl || $open
                if (openUrl) Object.assign(options, { 'open-url': openUrl })

                let mediaUrl =
                  rawopts.mediaUrl || rawopts['media-url'] || $media
                if (mediaUrl) Object.assign(options, { 'media-url': mediaUrl })

                let copy =
                  rawopts['update-pasteboard'] ||
                  rawopts.updatePasteboard ||
                  $copy
                if (copy) Object.assign(options, { 'update-pasteboard': copy })

                console.log(JSON.stringify(options))
                return options
              }
              case 'Node.js':
                return undefined
            }
          default:
            return undefined
        }
      }
      if (!this.isMute) {
        switch (this.getEnv()) {
          case 'Surge':
          case 'Loon':
          case 'Stash':
          case 'Shadowrocket':
          case 'Egern':
          default:
            $notification.post(title, subt, desc, toEnvOpts(opts))
            break
          case 'Quantumult X':
            $notify(title, subt, desc, toEnvOpts(opts))
            break
          case 'Node.js':
            break
        }
      }
      if (!this.isMuteLog) {
        let logs = ['', '==============📣系统通知📣==============']
        logs.push(title)
        subt ? logs.push(subt) : ''
        desc ? logs.push(desc) : ''
        console.log(logs.join('\n'))
        this.logs = this.logs.concat(logs)
      }
    }

    debug(...logs) {
      if (this.logLevels[this.logLevel] <= this.logLevels.debug) {
        if (logs.length > 0) {
          this.logs = [...this.logs, ...logs]
        }
        console.log(
          `${this.logLevelPrefixs.debug}${logs.map((l) => l ?? String(l)).join(this.logSeparator)}`
        )
      }
    }

    info(...logs) {
      if (this.logLevels[this.logLevel] <= this.logLevels.info) {
        if (logs.length > 0) {
          this.logs = [...this.logs, ...logs]
        }
        console.log(
          `${this.logLevelPrefixs.info}${logs.map((l) => l ?? String(l)).join(this.logSeparator)}`
        )
      }
    }

    warn(...logs) {
      if (this.logLevels[this.logLevel] <= this.logLevels.warn) {
        if (logs.length > 0) {
          this.logs = [...this.logs, ...logs]
        }
        console.log(
          `${this.logLevelPrefixs.warn}${logs.map((l) => l ?? String(l)).join(this.logSeparator)}`
        )
      }
    }

    error(...logs) {
      if (this.logLevels[this.logLevel] <= this.logLevels.error) {
        if (logs.length > 0) {
          this.logs = [...this.logs, ...logs]
        }
        console.log(
          `${this.logLevelPrefixs.error}${logs.map((l) => l ?? String(l)).join(this.logSeparator)}`
        )
      }
    }

    log(...logs) {
      if (logs.length > 0) {
        this.logs = [...this.logs, ...logs]
      }
      console.log(logs.map((l) => l ?? String(l)).join(this.logSeparator))
    }

    logErr(err, msg) {
      switch (this.getEnv()) {
        case 'Surge':
        case 'Loon':
        case 'Stash':
        case 'Shadowrocket':
        case 'Egern':
        case 'Quantumult X':
        default:
          this.log('', `❗️${this.name}, 错误!`, msg, err)
          break
        case 'Node.js':
          this.log(
            '',
            `❗️${this.name}, 错误!`,
            msg,
            typeof err.message !== 'undefined' ? err.message : err,
            err.stack
          )
          break
      }
    }

    wait(time) {
      return new Promise((resolve) => setTimeout(resolve, time))
    }

    done(val = {}) {
      const endTime = new Date().getTime()
      const costTime = (endTime - this.startTime) / 1000
      this.log('', `🔔${this.name}, 结束! 🕛 ${costTime} 秒`)
      this.log()
      switch (this.getEnv()) {
        case 'Surge':
        case 'Loon':
        case 'Stash':
        case 'Shadowrocket':
        case 'Egern':
        case 'Quantumult X':
        default:
          $done(val)
          break
        case 'Node.js':
          process.exit(
            this.logs.some(function (e) {
              return e instanceof Error
            })
              ? 1
              : 0
          )
          break
      }
    }
  })(name, opts)
}
