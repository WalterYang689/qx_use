/*
灰太狼霸王餐 · v1.1.4
作者：@WalterYang
更新时间：2026-12-11

更新内容
v1.1.4  2026-12-11  提示文案统一：首次抓取提示「凭证已保存」，同账号再抓提示「凭证已更新」，术语统一为「凭证」，报错与标题表述同步优化
v1.1.3  2026-12-11  抓 CK 提示改为单行书面表述，出错通知措辞缓和
v1.1.2  2026-12-11  输出格式对齐仓库其他脚本：账号名只占首行，各维度独立一行，状态行带 ✅/✨
v1.1.1  2026-12-11  账号信息一账号一段，账号名只在首行
v1.1.0  2026-12-11  签到后输出 VIP 剩余天数与到期时间、余额、可提现、累计提现、累计收益
v1.0.0  2026-12-10  按 HAR 逆向接口，每日签到 + 会员/余额通知

使用说明：打开 App 进「我的」页面，凭证自动存 hshtl_data，随后可关闭「获取CK」
*/
const $ = new Env("灰太狼霸王餐");
//notify
const notify = $.isNode() ? require('./sendNotify') : '';
const ckName = "hshtl_data";
const userCookie = $.toObj($.isNode() ? process.env[ckName] : $.getdata(ckName)) || [];
//用户多账号配置
$.userIdx = 0, $.userList = [], $.notifyMsg = [];
//成功个数
$.succCount = 0;
//debug
$.is_debug = ($.isNode() ? process.env.IS_DEDUG : $.getdata('is_debug')) || 'false';

//------------------------------------------
async function main() {
    for (let user of $.userList) {
        try {
            const signLine = await user.sign();
            await user.account(signLine);
            $.succCount++;
        } catch (e) {
            DoubleLog(`⛔️ [${user.userName}] ${e.message || e}`);
        }
    }
    $.title = `${$.userList.length} 个账号 ｜ 成功 ${$.succCount} 个`;
    //notify
    await sendMsg($.notifyMsg.join("\n"));
}

//用户
class UserInfo {
    constructor(user) {
        //默认属性
        this.index = ++$.userIdx;
        this.token = user.token || "";
        this.userId = user.userId || "";
        this.userName = user.userName || `账号${this.index}`;
        this.ckStatus = true;
        //请求封装
        this.baseUrl = `https://app.szhsbwc.top/admin.php/api`;
        this.headers = {
            'content-type': `application/json; charset=utf-8`,
            'accept': `*/*`,
            'accept-language': `zh-CN,zh-Hans;q=0.9`,
            'device-type': `Ios`,
            'platform-type': `app`,
            'user-agent': `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Html5Plus/1.0 (Immersed/20) uni-app`,
            'token': this.token
        };
        this.fetch = async (o) => {
            try {
                if (typeof o === 'string') o = { url: o };
                if (o?.url?.startsWith("/")) o.url = this.baseUrl + o.url
                if (o.body && typeof o.body !== 'string') o.body = Base64.encode($.toStr(o.body))
                const res = await Request({ ...o, headers: o.headers || this.headers, url: o.url, dataType: "json" })
                const data = Decode(res)
                debug(data, o?.url?.substring(o?.url?.lastIndexOf('/') + 1));
                if (data?.code == 401) throw new Error(data?.msg || `登录状态已失效，重新抓一次凭证`);
                return data;
            } catch (e) {
                this.ckStatus = false;
                throw e;
            }
        }
    }
    //查询签到状态
    async signLog() {
        const res = await this.fetch(`/User/sign_log?yearmonth=${yearMonth()}`);
        if (res?.code != 200) throw new Error(res?.msg || `签到状态没查到，稍后再试`);
        return res?.data;
    }
    //签到
    async userSign() {
        return await this.fetch({ url: `/User/user_sign`, type: "post", dataType: "json", body: { type: 1 } });
    }
    //签到 + 结果汇总
    async sign() {
        const st = await this.signLog();
        if (String(st?.today) === "1") return `✨ 今日已签到，连续 ${st?.signnum ?? 0} 天`;
        const res = await this.userSign();
        if (res?.code == 200) return `✅ 签到成功，连续 ${res?.data?.mum ?? st?.signnum ?? 0} 天`;
        if (`${res?.msg}`.indexOf("已签到") >= 0) return `✨ 今日已签到，连续 ${st?.signnum ?? 0} 天`;
        throw new Error(res?.msg || `签到没成功，稍后再试`);
    }
    //会员与账户信息（签到后输出，一个账号一段）
    async account(signLine) {
        const [info, total] = [await this.fetch(`/User/index`), await this.fetch({ url: `/User/get_total`, type: "post", dataType: "json", body: {} })];
        const d = info?.data || {}, t = total?.data || {};
        if ($.is_debug === "true") debug(d, "User/index"), debug(t, "User/get_total");

        const balance = num(d.balance ?? t.balance);
        // App「我的」页里「余额」和「可提现」两个卡片都取 balance（t.withdra = e.data.balance）
        const cash = pick([num(t.withdra), num(t.withdrawable), num(d.withdrawable), num(d.can_withdraw), num(t.can_withdraw), balance]);
        const profit = num(pick([t.total_profit, d.total_profit, d.profit]));
        const withdraw = pick([num(t.total_withdraw), num(t.total_withdra), num(t.withdraw_total), num(t.cash_total), num(d.total_withdraw), num(d.withdraw_total), num(d.withdra)]);
        // 服务端没给累计提现时，按「累计收益 - 余额」兜底（余额即未提现部分）
        const totalWithdraw = !isNaN(withdraw) ? withdraw : (!isNaN(profit) && !isNaN(balance) ? Math.max(profit - balance, 0) : NaN);

        DoubleLog(`[${this.userName}] ${signLine}`);
        const vip = vipText(d);
        if (vip) DoubleLog(vip);
        DoubleLog(`余额 ${money(balance)} ｜ 可提现 ${money(cash)} ｜ 累计提现 ${money(totalWithdraw)}`);
        const extra = [];
        const reduce = num(pick([t.total_reduce, d.total_reduce]));
        const commission = num(pick([t.total_commission, d.total_commission]));
        if (!isNaN(reduce)) extra.push(`返现 ${money(reduce)}`);
        if (!isNaN(commission)) extra.push(`佣金 ${money(commission)}`);
        if (Number(t.red_num) > 0) extra.push(`红包 ${t.red_num} 个`);
        DoubleLog(`累计收益 ${money(profit)}${extra.length ? `（${extra.join(" ｜ ")}）` : ""}`);
    }
}

/* ------------------------------ 工具区 ------------------------------ */

// 会员到期：优先用服务端给的 expire_date，否则按 expire_time 换算，同时给出剩余天数
function vipText(d) {
    const ts = Number(d?.expire_time) > 0 ? Number(d.expire_time) * 1000 : 0;
    const rawDate = `${d?.expire_date || ""}`.trim().replace(/(\d{2}:\d{2}):\d{2}$/, "$1");
    const date = rawDate || (ts ? $.time("yyyy-MM-dd HH:mm", ts) : "");
    if (!date) return "";
    if (!ts) return `VIP ${date} 到期`;
    const left = Math.round((ts - Date.now()) / 86400000);
    if (left < 0) return `VIP 已过期 ｜ ${date}`;
    return left > 0 ? `VIP 剩 ${left} 天 ｜ ${date} 到期` : `VIP 剩不到 1 天 ｜ ${date} 到期`;
}

// 依次取第一个存在的字段值
function pick(list) {
    for (const v of list) if (v !== undefined && v !== null && v !== "" && !(typeof v === "number" && isNaN(v))) return v;
    return undefined;
}

function num(v) {
    const n = Number(v);
    return v === undefined || v === null || v === "" || isNaN(n) ? NaN : n;
}

function money(v) {
    return isNaN(v) ? "0.00" : Number(v).toFixed(2);
}

function yearMonth() {
    return $.time("yyyy-MM");
}

// 响应体是 base64(JSON)，先按 JSON 试，再解码
function Decode(res) {
    if (!res) return null;
    if (typeof res !== "string") return res;
    const obj = $.toObj(res);
    if (obj) return obj;
    const text = Base64.decode(res.trim());
    return $.toObj(text) || null;
}

const Base64 = {
    chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
    encode(str) {
        const bytes = [];
        for (let i = 0; i < str.length; i++) {
            let c = str.charCodeAt(i);
            if (c < 0x80) bytes.push(c);
            else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
            else if (c >= 0xd800 && c <= 0xdbff) {
                const c2 = str.charCodeAt(++i);
                c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
                bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
            } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
        }
        let out = "";
        for (let i = 0; i < bytes.length; i += 3) {
            const b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : -1, b2 = i + 2 < bytes.length ? bytes[i + 2] : -1;
            out += this.chars[b0 >> 2];
            out += this.chars[((b0 & 0x03) << 4) | (b1 >= 0 ? b1 >> 4 : 0)];
            out += b1 >= 0 ? this.chars[((b1 & 0x0f) << 2) | (b2 >= 0 ? b2 >> 6 : 0)] : "=";
            out += b2 >= 0 ? this.chars[b2 & 0x3f] : "=";
        }
        return out;
    },
    decode(str) {
        const s = `${str}`.replace(/[^A-Za-z0-9+/=]/g, "");
        const bytes = [];
        let buf = 0, bits = 0;
        for (let i = 0; i < s.length; i++) {
            const ch = s[i];
            if (ch === "=") break;
            const v = this.chars.indexOf(ch);
            if (v < 0) continue;
            buf = (buf << 6) | v;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                bytes.push((buf >> bits) & 0xff);
            }
        }
        let out = "", i = 0;
        while (i < bytes.length) {
            const b = bytes[i++];
            if (b < 0x80) out += String.fromCharCode(b);
            else if (b < 0xe0) out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
            else if (b < 0xf0) out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
            else {
                let cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
                cp -= 0x10000;
                out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
            }
        }
        return out;
    }
};

// 获取Cookie
async function getCookie() {
    if ($request && $request.method === 'OPTIONS') return;
    const header = ObjectKeys2LowerCase($request.headers) ?? {};
    const body = Decode($response?.body) ?? {};

    if (!header["token"]) throw new Error("这次没拿到凭证，进「我的」页面再刷一次");

    const data = body?.data ?? {};
    const newData = {
        "userId": data?.id ?? header["token"].slice(0, 8),
        "token": header["token"],
        "userName": data?.desen_mobile || data?.mobile || `账号${userCookie.length + 1}`
    }

    const index = userCookie.findIndex(e => e.userId == newData.userId);
    const isUpdate = index >= 0;
    isUpdate ? userCookie[index] = newData : userCookie.push(newData);

    $.setjson(userCookie, ckName);
    const tip = [`账号 ${newData.userName}`, userCookie.length > 1 ? `共 ${userCookie.length} 个账号` : "", "可关闭「获取CK」"].filter(Boolean).join(" ｜ ");
    $.msg($.name, isUpdate ? "✅ 凭证已更新" : "✅ 凭证已保存", tip);
}


//主程序执行入口
!(async () => {
    try {
        if (typeof $request != "undefined") {
            await getCookie();
        } else {
            await checkEnv();
            await main();
        }
    } catch (e) {
        throw e;
    }
})()
    .catch((e) => { $.logErr(e), $.msg($.name, `⛔️ 这次没跑通`, e.message || e) })
    .finally(async () => {
        $.done({ ok: 1 });
    });

/** ---------------------------------固定不动区域----------------------------------------- */async function sendMsg(a, e) { a && ($.isNode() ? await notify.sendNotify($.name, a) : $.msg($.name, $.title || "", a, e)) }
function DoubleLog(o) { o && ($.log(`${o}`), $.notifyMsg.push(`${o}`)) };
async function checkEnv() { try { if (!userCookie?.length) throw new Error("还没拿到凭证，打开 App 进「我的」页面抓一次"); $.log(`\n[信息] 检测到 ${userCookie?.length ?? 0} 个账号\n`), $.userList.push(...userCookie.map((o => new UserInfo(o))).filter(Boolean)) } catch (o) { throw o } }
function debug(g, e = "debug") { "true" === $.is_debug && ($.log(`\n-----------${e}------------\n`), $.log("string" == typeof g ? g : $.toStr(g) || `debug error => t=${g}`), $.log(`\n-----------${e}------------\n`)) }
//From xream's ObjectKeys2LowerCase
function ObjectKeys2LowerCase(obj) { return !obj ? {} : Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])) };
//From sliverkiss's Request
async function Request(t) { "string" == typeof t && (t = { url: t }); try { if (!t?.url) throw new Error("[URL][错误] 缺少url"); let { url: o, type: e, headers: r = {}, body: s, params: a, dataType: n = "form", resultType: u = "data" } = t; const p = e ? e?.toLowerCase() : "body" in t ? "post" : "get", c = o.concat("post" === p ? "?" + $.queryStr(a) : ""), i = t.timeout ? $.isSurge() ? t.timeout / 1e3 : t.timeout : 1e4; "json" === n && (r["Content-Type"] = "application/json;charset=UTF-8"); const y = "string" == typeof s ? s : (s && "form" == n ? $.queryStr(s) : $.toStr(s)), l = { ...t, ...t?.opts ? t.opts : {}, url: c, headers: r, ..."post" === p && { body: y }, ..."get" === p && a && { params: a }, timeout: i }, m = $.http[p.toLowerCase()](l).then((t => "data" == u ? $.toObj(t.body) || t.body : $.toObj(t) || t)).catch((t => $.log(`[${p.toUpperCase()}][错误] ${t}\n`))); return Promise.race([new Promise(((t, o) => setTimeout((() => o("当前请求已超时")), i))), m]) } catch (t) { console.log(`[${p.toUpperCase()}][错误] ${t}\n`) } }
//From chavyleung's Env.js
// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; "POST" === e && (s = this.post); const i = new Promise(((e, i) => { s.call(this, t, ((t, s, o) => { t ? i(t) : e(s) })) })); return t.timeout ? ((t, e = 1e3) => Promise.race([t, new Promise(((t, s) => { setTimeout((() => { s(new Error("请求超时")) }), e) }))]))(i, t.timeout) : i } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.logLevels = { debug: 0, info: 1, warn: 2, error: 3 }, this.logLevelPrefixs = { debug: "[调试] ", info: "[信息] ", warn: "[警告] ", error: "[错误] " }, this.logLevel = "info", this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null, ...s) { try { return JSON.stringify(t, ...s) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, i) => e(i))) })) } runScript(t, e) { return new Promise((s => { let i = this.getdata("@chavy_boxjs_userCfgs.httpapi"); i = i ? i.replace(/\n/g, "").trim() : i; let o = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); o = o ? 1 * o : 20, o = e && e.timeout ? e.timeout : o; const [r, a] = i.split("@"), n = { url: `http://${a}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: o }, headers: { "X-Key": r, Accept: "*/*" }, policy: "DIRECT", timeout: o }; this.post(n, ((t, e, i) => s(i))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), i = !s && this.fs.existsSync(e); if (!s && !i) return {}; { const i = s ? t : e; try { return JSON.parse(this.fs.readFileSync(i)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), i = !s && this.fs.existsSync(e), o = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, o) : i ? this.fs.writeFileSync(e, o) : this.fs.writeFileSync(t, o) } } lodash_get(t, e, s) { const i = e.replace(/\[(\d+)\]/g, ".$1").split("."); let o = t; for (const t of i) if (o = Object(o)[t], void 0 === o) return s; return o } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, i) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[i + 1]) >> 0 == +e[i + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, i] = /^@(.*?)\.(.*?)$/.exec(t), o = s ? this.getval(s) : ""; if (o) try { const t = JSON.parse(o); e = t ? this.lodash_get(t, i, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, i, o] = /^@(.*?)\.(.*?)$/.exec(e), r = this.getval(i), a = i ? "null" === r ? null : r || "{}" : "{}"; try { const e = JSON.parse(a); this.lodash_set(e, o, t), s = this.setval(JSON.stringify(e), i) } catch (e) { const r = {}; this.lodash_set(r, o, t), s = this.setval(JSON.stringify(r), i) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.cookie && void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar))) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, i) => { !t && s && (s.body = i, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, i) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: i, headers: o, body: r, bodyBytes: a } = t; e(null, { status: s, statusCode: i, headers: o, body: r, bodyBytes: a }, r, a) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: i, statusCode: o, headers: r, rawBody: a } = t, n = s.decode(a, this.encoding); e(null, { status: i, statusCode: o, headers: r, rawBody: a, body: n }, n) }), (t => { const { message: i, response: o } = t; e(i, o, o && s.decode(o.rawBody, this.encoding)) })); break } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, i) => { !t && s && (s.body = i, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, i) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: i, headers: o, body: r, bodyBytes: a } = t; e(null, { status: s, statusCode: i, headers: o, body: r, bodyBytes: a }, r, a) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let i = require("iconv-lite"); this.initGotEnv(t); const { url: o, ...r } = t; this.got[s](o, r).then((t => { const { statusCode: s, statusCode: o, headers: r, rawBody: a } = t, n = i.decode(a, this.encoding); e(null, { status: s, statusCode: o, headers: r, rawBody: a, body: n }, n) }), (t => { const { message: s, response: o } = t; e(s, o, o && i.decode(o.rawBody, this.encoding)) })); break } } time(t, e = null) { const s = e ? new Date(e) : new Date; let i = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in i) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? i[e] : ("00" + i[e]).substr(("" + i[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let i = t[s]; null != i && "" !== i && ("object" == typeof i && (i = JSON.stringify(i)), e += `${s}=${i}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", i = "", o = {}) { const r = t => { const { $open: e, $copy: s, $media: i, $mediaMime: o } = t; switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: { const r = {}; let a = t.openUrl || t.url || t["open-url"] || e; a && Object.assign(r, { action: "open-url", url: a }); let n = t["update-pasteboard"] || t.updatePasteboard || s; if (n && Object.assign(r, { action: "clipboard", text: n }), i) { let t, e, s; if (i.startsWith("http")) t = i; else if (i.startsWith("data:")) { const [t] = i.split(";"), [, o] = i.split(","); e = o, s = t.replace("data:", "") } else { e = i, s = (t => { const e = { JVBERi0: "application/pdf", R0lGODdh: "image/gif", R0lGODlh: "image/gif", iVBORw0KGgo: "image/png", "/9j/": "image/jpg" }; for (var s in e) if (0 === t.indexOf(s)) return e[s]; return null })(i) } Object.assign(r, { "media-url": t, "media-base64": e, "media-base64-mime": o ?? s }) } return Object.assign(r, { "auto-dismiss": t["auto-dismiss"], sound: t.sound }), r } case "Loon": { const s = {}; let o = t.openUrl || t.url || t["open-url"] || e; o && Object.assign(s, { openUrl: o }); let r = t.mediaUrl || t["media-url"]; return i?.startsWith("http") && (r = i), r && Object.assign(s, { mediaUrl: r }), console.log(JSON.stringify(s)), s } case "Quantumult X": { const o = {}; let r = t["open-url"] || t.url || t.openUrl || e; r && Object.assign(o, { "open-url": r }); let a = t["media-url"] || t.mediaUrl; i?.startsWith("http") && (a = i), a && Object.assign(o, { "media-url": a }); let n = t["update-pasteboard"] || t.updatePasteboard || s; return n && Object.assign(o, { "update-pasteboard": n }), console.log(JSON.stringify(o)), o } case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, i, r(o)); break; case "Quantumult X": $notify(e, s, i, r(o)); break; case "Node.js": break }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), i && t.push(i), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } debug(...t) { this.logLevels[this.logLevel] <= this.logLevels.debug && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.debug}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } info(...t) { this.logLevels[this.logLevel] <= this.logLevels.info && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.info}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } warn(...t) { this.logLevels[this.logLevel] <= this.logLevels.warn && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.warn}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } error(...t) { this.logLevels[this.logLevel] <= this.logLevels.error && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.error}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.map((t => t ?? String(t))).join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, e, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, e, void 0 !== t.message ? t.message : t, t.stack); break } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }