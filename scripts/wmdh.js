/*
歪麦霸王餐兑换
作者：@WalterYang
更新时间：2026-12-12

更新内容
2026-12-12 09:02  错误与无凭证通知接入 sendNotify，调试变量名修正
2026-12-12 08:37  请求层改 Promise 风格 $.http，通知接入 sendNotify，修复回调卡住，兼容 Node / 青龙环境
2026-12-12 03:27  通知图标统一走调色板，兑换结果去掉重复前缀
2026-12-11 23:50  上线：周三口令兑换，结果以服务端业务层为准，通知附会员到期

使用说明：凭证由歪麦插件「获取CK」保存；兑换口令在插件「兑换口令」项填写，口令变化时更新
*/
const $ = new Env("歪麦霸王餐兑换");
const notify = $.isNode() ? require("./sendNotify") : "";
const CkName = "wmbwc_data";

/* ------------------------------ 常量 ------------------------------ */

const App = {
    version: "1.1.175",
    baseV2: "https://wmapp-api-v2.waimaimingtang.com/api" //加密接口
};

const Api = {
    exchange: "/bwc/waimaimt-web-bwc/exchangeActivity/exchange",
    member: "/bwc/member/info"
};

//App 客户端内置的一对 RSA 密钥：请求密钥用公钥包裹，响应密钥用私钥解开
const RSA_PUB = "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDc1awKURsvACHORUhbbrebf3xuSy2v2DLO0wUP3Wh9ehWdrq2B3TiwHJpvl7jP2VZNvPjdjFLQ8J+X3KcqierF8RinhfPEhYDWF91BqExMKzg7BJJC+IOiW8OFFKrWRGudWzC9N2Dtm6/WvAyCnB0apEdN385qExv6nXzoVnEuAQIDAQAB";
const RSA_PRI = "MIICdwIBADANBgkqhkiG9w0BAQEFAASCAmEwggJdAgEAAoGBAJcDOP6tHa3CyPBkOSs18kKdvwvQ3yniGOrXOiBx4gojn7skzjJZqLlECI7bIXLElADQm82saferyHZegxYdxIKnOM4H0ECH6BmuXlhY7Q6LA85wFAttIYpbJUKfPYQI8Wuz/wm4KurZY1IibemKGzaOeSHhseeSBgno2eNSbXzjAgMBAAECgYAsazE/kBIzwyCxvPkn4aVRvO6t/hE2U5/6q7YYRwcy7kmUlX3lR4Qegol147TR+kqCdtntRHKi/C9pyeELB1R+mf9r34/yZnz8DjQHo7/UmZq3Fqew9p5FtmZq2d+EDWcwhfm8B3NJdBPtNAcuq4PcxzPYcICoW/2xW1M5pWbV4QJBAM4U5SQtOIW+6UXTi75djP9qIqy1WcuFmbugmLRodogkn5MTKph0S6cFoRdR9SCofzQp0jHYuro7PkVr8Wgj3zECQQC7l4BPD88SK+rl4N6WgP/i3AW0RfwWq3yL3Kren3teyVh0+xcp0Lfuw+5fEvEK9AwGkhaXW8zAw4o4c2PjxiBTAkEAkjkHQT0I3vVQBWiNvhwY4F3Jjqv6s8rvAs93qoJ4oC8EPtIZpiTWTQNUgvx3Jp4H69ZEu3OhQmSo0Y8+sfrJ8QJAGe4oM0WJJwbhEmOSARXVySMGutONtAiCT8bx65H5+LE2Q/1NR19tfViiA4xXu17epq3c55Et7VtaKNFydlK1twJBAIFWaFIv0VvQaYv8ykYcb3RDtFKMehhSZ7tGe4WJ1lSGtA9J6f7ZEAOKH3SbOYfRvfT+7pSrQYdYBJvp+SxvSUg=";

const DEFAULT_CODE = "歪麦周三霸王日";

//用户信息走 H5 那套签名，能直接拿到会员到期时间，不用等抓凭证
const UserInfoApi = {
    url: "https://wmapp-api.waimaimingtang.com/api/api/v2/user/api_user_info_one",
    signKey: "asdf545asdf4545d",
    h5Key: "jnd674751fh6fkgu",
    appVersion: "1.1.175"
};

/* ------------------------------ 运行态 ------------------------------ */

const ctx = {
    lines: [],
    success: 0,
    saved: dedupeById(parseJson($.isNode() ? process.env[CkName] : $.getdata(CkName)) || []),
    debug: `${($.isNode() ? process.env.IS_DEBUG : $.getdata("is_debug")) || "false"}` === "true"
};

/* ------------------------------ 主流程 ------------------------------ */

//当前口令：插件设置里填的优先，没填用默认
function currentCode() {
    const argCode = (typeof $argument !== "undefined" && $argument?.exchange_code) || "";
    return (`${argCode}` || "").trim() || DEFAULT_CODE;
}

//周三口令兑换，串行间隔 2-5 秒
async function run(users) {
    const code = currentCode();
    let fail = 0;
    for (const user of users) {
        try {
            const r = await user.exchange(code);
            r.ok ? ctx.success++ : fail++;
            emit("");
            emit(`${icon("account")} [${accountName(user)}]`);
            emit(`${icon("result")} 兑换结果：${stripIcon(r.text)}`);
            for (const line of memberLines(user, await user.member(), await user.userInfo())) emit(line);
        } catch (e) {
            fail++;
            emit("");
            emit(`${icon("account")} [${accountName(user)}]`);
            emit(`${icon("sad")} 兑换失败：${e?.message || e}`);
        }
        await $.wait(2000 + Math.random() * 3000);
    }
    const summary = `${icon("key")} 口令：${code}　${icon("summary")} 共 ${users.length} 个账号 ｜ ${icon("success")} 成功 ${ctx.success} 个` + (fail ? ` ｜ ${icon("fail")} 失败 ${fail} 个` : "");
    const body = ctx.lines.join("\n");
    $.isNode() ? await notify.sendNotify($.name, `${summary}\n${body}`) : $.msg($.name, summary, body);
}

/* ------------------------------ 账号 ------------------------------ */

class UserInfo {
    constructor(raw, index) {
        this.token = raw.token || "";
        this.userId = raw.userId || "";
        this.cityCode = raw.cityCode || "";
        this.innerUid = `${raw.innerUid || ""}`;
        this.openid = `${raw.openid || ""}`;
        this.vipEnd = `${raw.vipEnd || ""}`;
        this.vipType = `${raw.vipType || ""}`;
        this.mobile = raw.mobile || "";
        this.city = raw.city || "";
        this.userName = raw.userName || "";
        this.deviceId = raw.deviceId || uuid();
    }

    get headers() {
        return {
            "content-type": "application/json;charset=UTF-8",
            "accept": "*/*",
            "application": "app",
            "apiversion": "1",
            "appversion": App.version,
            "system": "iOS",
            "x-device-type": "iOS",
            "x-device-id": this.deviceId,
            "city": encodeURIComponent(this.city),
            "waimai-accept-encoding": "gzip",
            "token": this.token
        };
    }

    //统一走加密接口，只抛网络层错误，业务结果交给调用方展示
    async call(path, payload = {}) {
        const res = await callEncrypted(path, payload, this.headers);
        debugLog(path.split("/").pop(), { code: res?.code, msg: res?.msg });
        if (res && typeof res === "object" && `${res.code ?? ""}` === "" && (res.error || res.status >= 500)) {
            throw new Error(`服务端异常：${res.error || res.status}`);
        }
        if (!res || typeof res !== "object") throw new Error("接口没有返回可读内容，稍后再试");
        if (!Object.keys(res).length) throw new Error("接口返回为空，稍后再试");
        return res;
    }

    async exchange(code = currentCode()) {
        const res = await this.call(Api.exchange, {
            exchangeCode: code,
            serviceNoStr: "api_exchange_code",
            city: this.city
        });
        return exchangeResult(res);
    }

    //实时用户信息（含会员到期），失败返回空对象
    async userInfo() {
        try {
            return await fetchUserInfo(this);
        } catch (e) {
            debugLog("userInfo", e?.message || e);
            return {};
        }
    }

    //会员状态：查不到不影响兑换结果
    async member() {
        try {
            const res = await this.call(Api.member, {});
            return res?.data || {};
        } catch (e) {
            debugLog("member", e?.message || e);
            return {};
        }
    }
}

/* ------------------------------ 请求层 ------------------------------ */

//加密接口：AES 加密请求体，RSA 包裹 AES 密钥，响应按返回头里的密钥解开
async function callEncrypted(path, payload, headers) {
    const key = randStr(32);
    const wrap = B64.encode(Rsa.encrypt(Text.utf8(B64.encode(Text.utf8(key))), "pub"));
    const cipher = Aes.encrypt(Text.utf8(JSON.stringify(payload)), key);
    const body = B64.encode(cipher);   //与签到脚本一致：密文只套一层 base64

    const res = await rawRequest({
        method: "POST",
        url: App.baseV2 + path,
        headers: { ...headers, "encrypt-key": wrap },
        body
    });

    const text = responseText(res);
    const respKey = res.headers["encrypt-key"];
    if (!respKey) return unwrap(parseJson(text) ?? text);

    //响应密钥要按原始字节用，转成字符串再编码会破坏 32 字节密钥
    const keyBytes = B64.decode(Text.fromUtf8(Rsa.decrypt(B64.decode(respKey), "pri")));
    const parsed = parseJson(text);
    if (parsed && typeof parsed.data === "string") {
        parsed.data = unwrap(parseJson(Aes.decrypt(peelB64(parsed.data), keyBytes)));
        return unwrap(parsed);
    }
    return unwrap(parseJson(Aes.decrypt(peelB64(text), keyBytes)));
}

async function rawRequest({ method = "GET", url, headers = {}, body }) {
    const opt = { url, headers };
    if (body !== undefined) opt.body = body;
    let resp;
    try {
        resp = method.toUpperCase() === "POST" ? await $.http.post(opt) : await $.http.get(opt);
    } catch (e) {
        throw new Error(`${e}`);
    }
    const lower = {};
    Object.keys(resp?.headers || {}).forEach(k => lower[k.toLowerCase()] = resp.headers[k]);
    return { status: resp?.status || resp?.statusCode || 0, headers: lower, body: resp?.body ?? "" };
}

function responseText(res) {
    const body = res?.body;
    return `${typeof body === "object" && body ? JSON.stringify(body) : body ?? ""}`.trim();
}

//响应体可能是双层 base64：先剥一层再交给 AES
function peelB64(text) {
    let t = `${text ?? ""}`.trim();
    if (!t || !/^[A-Za-z0-9+/=\s]+$/.test(t)) return t;
    try {
        const inner = Text.fromUtf8(B64.decode(t));
        if (/^[A-Za-z0-9+/=]+$/.test(inner) && inner.length % 4 === 0) return inner;
    } catch (e) { }
    return t;
}

//接口有的包两层 JSON 字符串，逐层解开
function unwrap(value) {
    let cur = value;
    for (let i = 0; i < 3 && typeof cur === "string"; i++) {
        const next = parseJson(cur);
        if (!next || typeof next !== "object") break;
        cur = next;
    }
    return cur;
}

/* ------------------------------ 用户信息 ------------------------------ */

//用户信息：App 侧报文，body 是 {"json": AES(参数)}，头里带 sign/nonce/timestamp
async function fetchUserInfo(user) {
    if (!user.userId) throw new Error("凭证里没存 userId，重新抓一次凭证");
    const ts = `${Date.now()}`;
    let nonce = "";
    for (let i = 0; i < 6; i++) nonce += Math.floor(9 * Math.random());
    const sign = B64.encode(Aes.encrypt(Text.utf8(ts + nonce), UserInfoApi.signKey));
    const inner = JSON.stringify({
        serviceNoStr: "api_user_info_one",
        userId: user.userId,
        city: user.city || "信阳市"
    });
    const body = JSON.stringify({ json: B64.encode(Aes.encrypt(Text.utf8(inner), UserInfoApi.h5Key)) });
    const res = await rawRequest({
        method: "POST",
        url: UserInfoApi.url,
        headers: {
            "content-type": "application/json;charset=UTF-8",
            "accept": "*/*",
            "application": "app",
            "apiversion": "2",
            "appversion": UserInfoApi.appVersion,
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
    const outer = parseJson(responseText(res));
    const info = parseJson(Aes.decrypt(outer?.data || "", UserInfoApi.h5Key));
    if (!info) throw new Error(`用户信息解析失败（${outer?.code ?? ""}${outer?.message || outer?.msg || ""}）`);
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

/* ------------------------------ 兑换结果 ------------------------------ */

//业务结果可能在外层，也可能在 data 里再包一层；从内往外找第一个带 code 或 msg 的层
function businessLayer(res) {
    const layers = [];
    let cur = res;
    for (let i = 0; i < 4 && cur && typeof cur === "object"; i++) {
        layers.push(cur);
        cur = toObjDeep(cur.data);
    }
    for (let i = layers.length - 1; i >= 0; i--) {
        const l = layers[i];
        const code = l.code ?? l.resultCode;
        const msg = `${l.msg ?? l.message ?? ""}`.trim();
        if (msg || (code !== undefined && code !== null && `${code}`.trim() !== "")) return l;
    }
    return res && typeof res === "object" ? res : {};
}

//服务端“成功”类提示词，其它一律当业务提示照实展示
function isOkMsg(msg) {
    return /成功|success|^ok$|已完成|已领取/i.test(`${msg || ""}`.trim());
}

//只认业务层的 code 和 msg：失败就照服务端原话，成功才看权益字段
function exchangeResult(res) {
    const biz = businessLayer(res);
    const code = `${biz.code ?? biz.resultCode ?? ""}`.trim();
    const msg = `${biz.msg ?? biz.message ?? ""}`.trim();
    const data = normalizeData(pickData(biz));
    const reward = hasReward(data);
    const ok = !code || code === "200" || code === "0";
    if (!ok) return { ok: false, text: `${icon("info")} ${msg || `兑换失败（${code}）`}` };
    //服务端说成功但没给任何兑换内容，多数是活动没开或口令不对，不能报成功
    if (!reward) return { ok: false, text: `${icon("info")} ${msg && !isOkMsg(msg) ? msg : "未返回兑换内容"}` };
    if (msg && !isOkMsg(msg)) return { ok: false, text: `${icon("info")} ${msg}` };
    return { ok: true, text: exchangeRewardLine(data) };
}

/* ------------------------------ 奖励文案 ------------------------------ */

//业务体可能在 data 里再包一层，逐层剥到有内容的对象
function pickData(res) {
    let cur = toObjDeep(res?.data);
    for (let i = 0; i < 3 && cur && typeof cur === "object"; i++) {
        const keys = Object.keys(cur);
        if (keys.length !== 1 || keys[0] !== "data") break;
        cur = toObjDeep(cur.data);
    }
    return cur && typeof cur === "object" ? cur : {};
}

//奖励配置可能藏在 exchangeJsonConfig 各子对象里，值是 JSON 字符串也要能摊平
function normalizeData(data) {
    const base = toObjDeep(data) || {};
    const out = { ...base };
    const cfg = toObjDeep(base.exchangeJsonConfig) || {};
    const groups = ["exchangeOverbear", "exchangeVip", "exchangeTicket", "exchangeRedPackage"];
    for (const g of groups) {
        Object.assign(out, toObjDeep(cfg[g]) || {});
    }
    const nested = ["exchangeResult", "result", "detail", "awardInfo"];
    for (const k of nested) {
        const sub = toObjDeep(base[k]);
        if (sub && typeof sub === "object") Object.assign(out, sub);
    }
    return out;
}

//有没有可展示的权益字段
function hasReward(d) {
    return ["exchangeType", "vipDay", "ticketNumber", "returnMoney", "redPackageMoney"].some(k => d && d[k] !== undefined && d[k] !== null && `${d[k]}` !== "");
}

// exchangeType：1 会员 2 饭票 3 霸王餐 4 多返券；类型缺失时按存在的字段兜底，不打印原始 JSON
function exchangeRewardLine(data) {
    const type = `${data.exchangeType ?? data.type ?? ""}`;
    switch (type) {
        case "1":
            return `${icon("success")} 兑换成功 ｜ 歪麦会员 ${data.vipDay ?? 0} 天`;
        case "2":
            return `${icon("success")} 兑换成功 ｜ 饭票 ${data.ticketNumber ?? 0} 张`;
        case "3":
            return `${icon("success")} 兑换成功 ｜ 【${data.shopName || ""}店】霸王餐一份，金额 ${data.returnMoney ?? 0} 元${data.expiredDate ? `，${data.expiredDate} 后过期` : ""}`;
        case "4":
            return `${icon("success")} 兑换成功 ｜ ${data.redPackageMoney ?? 0} 元多返券 ×${data.redPackageNumber ?? 1}`;
    }
    const parts = [];
    if (data.vipDay) parts.push(`会员 ${data.vipDay} 天`);
    if (data.ticketNumber) parts.push(`饭票 ${data.ticketNumber} 张`);
    if (data.returnMoney) parts.push(`霸王餐 ${data.returnMoney} 元`);
    if (data.redPackageMoney) parts.push(`多返券 ${data.redPackageMoney} 元`);
    if (parts.length) return `${icon("success")} 兑换成功 ｜ ${parts.join("，")}`;
    return `${icon("success")} 兑换成功 ｜ 服务端没返回权益类型`;
}

//JSON 字符串、双层 JSON 字符串都转成对象
function toObjDeep(v) {
    let cur = v;
    for (let i = 0; i < 3 && typeof cur === "string"; i++) {
        const next = parseJson(`${cur}`.trim());
        if (!next) break;
        cur = next;
    }
    return cur;
}

/* ------------------------------ 加密 ------------------------------ */

const Text = {
    utf8(str) {
        const bin = unescape(encodeURIComponent(str));
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    },
    fromUtf8(bytes) {
        let s = "";
        for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
    }
};

const B64 = {
    encode(bytes) {
        let s = "";
        for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        return btoa(s);
    },
    decode(str) {
        const bin = atob(`${str}`.replace(/-/g, "+").replace(/_/g, "/"));
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }
};

//AES-ECB + PKCS7，密钥 16/32 字节都支持
const Aes = (() => {
    const SBOX = new Uint8Array(256), RSBOX = new Uint8Array(256), GEXP = new Uint8Array(512), GLOG = new Uint8Array(256);
    const XTime = a => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
    const Mul = (a, b) => (a && b) ? GEXP[GLOG[a] + GLOG[b]] : 0;

    (() => {
        let x = 1;
        for (let i = 0; i < 255; i++) { GEXP[i] = x; GLOG[x] = i; x ^= XTime(x); }
        for (let i = 255; i < 512; i++) GEXP[i] = GEXP[i - 255];
        const rotl = (v, n) => ((v << n) | (v >> (8 - n))) & 0xff;
        for (let i = 0; i < 256; i++) {
            const b = i ? GEXP[255 - GLOG[i]] : 0;
            const s = (b ^ rotl(b, 1) ^ rotl(b, 2) ^ rotl(b, 3) ^ rotl(b, 4) ^ 0x63) & 0xff;
            SBOX[i] = s, RSBOX[s] = i;
        }
    })();

    function schedule(keyBytes) {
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

    const addKey = (s, ks, r) => { for (let i = 0; i < 16; i++) s[i] ^= ks.w[16 * r + i]; };
    const sub = s => { for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]]; };
    const invSub = s => { for (let i = 0; i < 16; i++) s[i] = RSBOX[s[i]]; };

    function shift(s) {
        let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
        t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
        t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
    }
    function invShift(s) {
        let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
        t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
        t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
    }
    function mix(s) {
        for (let c = 0; c < 4; c++) {
            const i = 4 * c, a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
            s[i] = Mul(a0, 2) ^ Mul(a1, 3) ^ a2 ^ a3;
            s[i + 1] = a0 ^ Mul(a1, 2) ^ Mul(a2, 3) ^ a3;
            s[i + 2] = a0 ^ a1 ^ Mul(a2, 2) ^ Mul(a3, 3);
            s[i + 3] = Mul(a0, 3) ^ a1 ^ a2 ^ Mul(a3, 2);
        }
    }
    function invMix(s) {
        for (let c = 0; c < 4; c++) {
            const i = 4 * c, a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
            s[i] = Mul(a0, 14) ^ Mul(a1, 11) ^ Mul(a2, 13) ^ Mul(a3, 9);
            s[i + 1] = Mul(a0, 9) ^ Mul(a1, 14) ^ Mul(a2, 11) ^ Mul(a3, 13);
            s[i + 2] = Mul(a0, 13) ^ Mul(a1, 9) ^ Mul(a2, 14) ^ Mul(a3, 11);
            s[i + 3] = Mul(a0, 11) ^ Mul(a1, 13) ^ Mul(a2, 9) ^ Mul(a3, 14);
        }
    }
    function encBlock(s, ks) {
        addKey(s, ks, 0);
        for (let r = 1; r < ks.Nr; r++) { sub(s); shift(s); mix(s); addKey(s, ks, r); }
        sub(s); shift(s); addKey(s, ks, ks.Nr);
    }
    function decBlock(s, ks) {
        addKey(s, ks, ks.Nr);
        for (let r = ks.Nr - 1; r > 0; r--) { invShift(s); invSub(s); addKey(s, ks, r); invMix(s); }
        invShift(s); invSub(s); addKey(s, ks, 0);
    }

    return {
        encrypt(plain, keyStr) {
            const ks = schedule(typeof keyStr === "string" ? Text.utf8(keyStr) : keyStr);
            const pad = 16 - (plain.length % 16);
            const buf = new Uint8Array(plain.length + pad);
            buf.set(plain);
            for (let i = plain.length; i < buf.length; i++) buf[i] = pad;
            for (let i = 0; i < buf.length; i += 16) encBlock(buf.subarray(i, i + 16), ks);
            return buf;
        },
        decrypt(cipher, keyStr) {
            const raw = typeof cipher === "string" ? B64.decode(cipher.trim()) : cipher;
            const ks = schedule(typeof keyStr === "string" ? Text.utf8(keyStr) : keyStr);
            const buf = new Uint8Array(raw);
            for (let i = 0; i < buf.length; i += 16) decBlock(buf.subarray(i, i + 16), ks);
            let len = buf.length;
            const pad = buf[len - 1];
            if (pad > 0 && pad <= 16 && pad <= len) len -= pad;
            return Text.fromUtf8(buf.subarray(0, len));
        }
    };
})();

//BigInt 快速幂
const Num = {
    fromBytes(bytes) {
        let r = 0n;
        for (let i = 0; i < bytes.length; i++) r = (r << 8n) | BigInt(bytes[i]);
        return r;
    },
    toBytes(value, len) {
        const out = new Uint8Array(len);
        let v = value;
        for (let i = len - 1; i >= 0; i--) { out[i] = Number(v & 255n); v >>= 8n; }
        return out;
    },
    modPow(base, exp, mod) {
        let r = 1n, b = base % mod, e = exp;
        while (e > 0n) {
            if (e & 1n) r = r * b % mod;
            e >>= 1n;
            b = b * b % mod;
        }
        return r;
    }
};

//DER 只需要取 RSA 的几个大整数
const Asn1 = {
    read(buf, pos) {
        const tag = buf[pos];
        let len = buf[pos + 1], p = pos + 2;
        if (len & 0x80) {
            const n = len & 0x7f;
            len = 0;
            for (let i = 0; i < n; i++) len = (len << 8) | buf[p++];
        }
        return { tag, start: p, end: p + len };
    },
    ints(buf, start, end) {
        const list = [];
        let p = start;
        while (p < end) {
            const node = this.read(buf, p);
            if (node.tag === 0x02) list.push(buf.subarray(node.start, node.end));
            p = node.end;
        }
        return list;
    },
    //SPKI：AlgorithmIdentifier 之后是 BIT STRING 包着的 RSAPublicKey
    publicKey(b64) {
        const buf = B64.decode(b64);
        const outer = this.read(buf, 0);
        const alg = this.read(buf, outer.start);
        const bit = this.read(buf, alg.end);
        const inner = buf.subarray(bit.start + 1, bit.end);
        const ints = this.ints(inner, this.read(inner, 0).start, inner.length);
        return { n: Num.fromBytes(ints[0]), e: Num.fromBytes(ints[1]) };
    },
    //PKCS#8：OCTET STRING 包着的 RSAPrivateKey，n 在第 2 个、d 在第 4 个整数
    privateKey(b64) {
        const buf = B64.decode(b64);
        const outer = this.read(buf, 0);
        const ver = this.read(buf, outer.start);
        const alg = this.read(buf, ver.end);
        const oct = this.read(buf, alg.end);
        const inner = buf.subarray(oct.start, oct.end);
        const ints = this.ints(inner, this.read(inner, 0).start, inner.length);
        return { n: Num.fromBytes(ints[1]), d: Num.fromBytes(ints[3]) };
    }
};

const Keys = (() => {
    const pub = Asn1.publicKey(RSA_PUB);
    const pri = Asn1.privateKey(RSA_PRI);
    const size = key => `${key.n.toString(16)}`.length / 2 | 0;
    return {
        pub: { n: pub.n, e: pub.e, size: size(pub) },
        pri: { n: pri.n, d: pri.d, size: size(pri) }
    };
})();

//RSA PKCS#1 v1.5
const Rsa = {
    encrypt(msg, which) {
        const key = Keys[which];
        const ps = new Uint8Array(key.size - msg.length - 3);
        for (let i = 0; i < ps.length; i++) {
            let v = 0;
            while (!v) v = Math.floor(Math.random() * 255);
            ps[i] = v;
        }
        const em = new Uint8Array(key.size);
        em[1] = 2;
        em.set(ps, 2);
        em[2 + ps.length] = 0;
        em.set(msg, 3 + ps.length);
        return Num.toBytes(Num.modPow(Num.fromBytes(em), key.e, key.n), key.size);
    },
    //跳过 00 02 … 00 的填充，返回正文
    decrypt(cipher, which) {
        const key = Keys[which];
        const em = Num.toBytes(Num.modPow(Num.fromBytes(cipher), key.d, key.n), key.size);
        let i = 2;
        while (i < em.length && em[i] !== 0) i++;
        return em.subarray(i + 1);
    }
};

/* ------------------------------ 展示 ------------------------------ */

function emit(line) {
    const text = `${line ?? ""}`.trim();
    //空串用于分隔账号段落，连续空行只留一个
    if (!text) {
        if (ctx.lines.length && ctx.lines[ctx.lines.length - 1] !== "") ctx.lines.push("");
        return;
    }
    $.log(text);
    ctx.lines.push(text);
}

function debugLog(tag, payload) {
    if (!ctx.debug) return;
    console.log(`[调试] ${tag} ${typeof payload === "string" ? payload : JSON.stringify(payload)}`);
}

/* ------------------------------ 工具 ------------------------------ */

//会员状态：优先实时接口的 vipEndDate，等级名取会员信息接口，凭证快照只兜底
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
    lines.push(`${icon("expire")} 到期时间：${fmtDateTime(expire)}`);
    if (left > 0) lines.push(`${icon("status")} 当前状态：剩余 ${left} 天`);
    else {
        const over = Math.floor((Date.now() - expire) / 86400000);
        lines.push(`${icon("status")} 当前状态：已过期${over > 0 ? ` ${over} 天` : ""}`);
    }
    return lines;
}

//去掉结果自带的前缀图标，避免和「兑换结果」重复
function stripIcon(text) {
    return `${text || ""}`.replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+\s*/, "").replace(/^兑换成功\s*[｜|]\s*/, "").trim();
}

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

//账户标识：openid 脱敏优先（与签到脚本一致），没有才退回 uid 缩写、手机号
function accountName(user) {
    if (user.openid) return maskOpenid(user.openid);
    const id = shortUid(user.userId || user.innerUid);
    if (id) return id;
    if (user.mobile) return maskPhone(user.mobile);
    return `账号${user.index || 1}`;
}

function maskOpenid(openid) {
    const s = `${openid || ""}`;
    return s.length <= 8 ? s : `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function maskPhone(phone) {
    const s = String(phone || "");
    if (/^\d{11}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
    return s;
}

//uid 缩写：去掉 _user 尾巴，取短横线后的末段（20230721041426-a387766ddc_user → a387766ddc）
function shortUid(uid) {
    const s = `${uid || ""}`.replace(/_user$/i, "").trim();
    if (!s) return "";
    const tail = s.split("-").pop() || s;
    return tail.length > 10 ? tail.slice(-10) : tail;
}

//同一账号合并成一条：过滤无凭证脏记录，按 openid 认领，openid 缺失时退回 userId
function dedupeById(list) {
    const out = [];
    const keyOf = e => `${e.openid || ""}` || `${e.userId || ""}`;
    for (const item of list || []) {
        if (!item || typeof item !== "object") continue;
        if (!item.token) continue;
        const key = keyOf(item);
        const hit = out.findIndex(e => keyOf(e) === key);
        if (hit < 0) { item.userName = cleanName(item.userName); out.push(item); continue; }
        const prev = out[hit];
        const merged = { ...prev, ...item };
        merged.userName = cleanName(prev.userName) || cleanName(item.userName);
        out[hit] = merged;
    }
    return out;
}

function cleanName(name) {
    const s = `${name || ""}`.trim();
    return /^账号\d+$/.test(s) ? "" : s;
}

function parseJson(text) {
    try { return JSON.parse(text); } catch (e) { return null; }
}

function randStr(n) {
    const table = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let s = "";
    for (let i = 0; i < n; i++) s += table.charAt(Math.floor(Math.random() * table.length));
    return s;
}

function uuid() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === "x" ? r : (r & 3 | 8)).toString(16).toUpperCase();
    });
}

/* ------------------------------ 启动 ------------------------------ */

(async () => {
    if (typeof $request !== "undefined" || typeof $response !== "undefined") return; //兑换脚本不抓凭证
    const users = ctx.saved.map((raw, i) => new UserInfo(raw, i + 1));
    if (!users.length) {
        const body = `${icon("error")} 没有凭证\n${icon("tip")} 打开 App 进「我的」页面抓一次凭证`;
        $.isNode() ? notify.sendNotify($.name, body) : $.msg($.name, `${icon("error")} 没有凭证`, `${icon("tip")} 打开 App 进「我的」页面抓一次凭证`);
        return;
    }
    await run(users);
})().catch(e => {
    $.logErr(e);
    const body = `${icon("error")} 运行出错：${e?.message || e}`;
    $.isNode() ? notify.sendNotify($.name, body) : $.msg($.name, `${icon("error")} 运行出错`, `${e?.message || e}`);
}).finally(() => $.done());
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
