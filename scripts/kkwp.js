/*
------------------------------------------
@Author: HiYoung
@Date: 2026.12.10
@Description: 夸克网盘每日签到
------------------------------------------
@Refer:
原作者：許諾
原插件：https://github.com/Crack22/loon-plugins/blob/main/loon-quark/QuarkCheckin.plugin
原脚本：https://raw.githubusercontent.com/Crack22/loon-plugins/main/loon-quark/quark_checkin.js
说明：签到接口、参数抓取思路参考原脚本，已改写为 Env.js 结构并精简为单账号
------------------------------------------
@Description:
夸克网盘 每日签到领容量，通知带本次奖励、签到累计容量、网盘总容量/已用/剩余、连续天数

脚本兼容：Loon（其它环境未测）
抓参数：打开一次夸克网盘 App（进签到页）
变量：kkwp_data 格式：[{"query":"kps=xxx&sign=xxx&vcode=xxx","ua":"Mozilla/5.0 ...","userName":"账号1"}]

接口：https://drive-m.quark.cn/1/clouddrive/capacity/growth（旧域名 drive-member 同样兼容）
状态：GET  /info  签到：POST /sign  body {"sign_cyclic":true}
code=0 成功（data.sign_daily_reward 为本次奖励容量，单位字节）；code=44210 今日已签到
签到累计：优先用服务端返回，没有则用本机记录累加（kkwp_data 里的 gain 字段）
容量：总容量/已用/剩余 依次尝试 /1/clouddrive/capacity/info、/1/clouddrive/member，字段名不固定时按关键字扫描
*/
const $ = new Env("夸克网盘签到");
//notify
const notify = $.isNode() ? require('./sendNotify') : '';
const ckName = "kkwp_data";
const userCookie = dedupeList($.toObj($.isNode() ? process.env[ckName] : $.getdata(ckName)) || []);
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
            await user.sign();
            $.succCount++;
        } catch (e) {
            DoubleLog(`⛔️ [${user.userName}] ${e.message || e}`);
        }
    }
    $.title = `共${$.userList.length}个账号,成功${$.succCount}个`;
    //notify
    await sendMsg($.notifyMsg.join("\n"));
}

//用户
class UserInfo {
    constructor(user) {
        //默认属性
        this.index = ++$.userIdx;
        this.query = user.query || "";
        this.user = user;
        this.gain = Number(user.gain) || 0;
        this.userName = user.userName || `账号${this.index}`;
        this.ckStatus = true;
        //请求封装
        this.host = user.host || "drive-m.quark.cn";
        this.baseUrl = `https://${this.host}`;
        this.origin = `https://b.quark.cn`;
        this.headers = {
            'origin': this.origin,
            'referer': `${this.origin}/`,
            'accept': `*/*`,
            'user-agent': user.ua || `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Quark/10.20.5.1093 QKCloud/10.20.5.1093 Mobile`
        };
        this.fetch = async (o) => {
            try {
                if (typeof o === 'string') o = { url: o };
                if (o?.url?.startsWith("/")) o.url = this.baseUrl + o.url;
                const res = await Request({ ...o, headers: o.headers || this.headers, url: o.url, dataType: "json" });
                debug(res, o?.url?.split("?")[0].split('/').pop());
                if (!res || typeof res !== 'object') throw new Error(`无响应`);
                if (res?.code == 401) throw new Error(res?.message || res?.msg || `登录失效`);
                return res;
            } catch (e) {
                this.ckStatus = false;
                throw e;
            }
        }
    }
    //签到状态
    async info() {
        const res = await this.fetch(`/1/clouddrive/capacity/growth/info?__t=${Date.now()}&sign_cyclic=true&${this.query}`);
        if (res?.code != 0 || !res?.data?.cap_sign) throw new Error(res?.message || res?.msg || `状态查询失败，参数可能失效`);
        return res.data;
    }
    //签到
    async userSign() {
        return await this.fetch({ url: `/1/clouddrive/capacity/growth/sign?${this.query}`, type: "post", dataType: "json", body: { sign_cyclic: true } });
    }
    // 网盘容量：总容量 / 已用 / 剩余，字段名不固定时按关键字扫描
    async capacity() {
        let cap = { total: 0, used: 0, free: 0 };
        const paths = ["/1/clouddrive/capacity/info", "/1/clouddrive/member"];
        for (const path of paths) {
            try {
                const res = await this.fetch(`${path}?__t=${Date.now()}&fr=android&${this.query}`);
                cap = mergeCap(cap, scanCap(res?.data));
                if (cap.total && (cap.used || cap.free)) break;
            } catch (e) {
                debug(`${path} 容量读取失败：${e.message || e}`, "capacity");
            }
        }
        if (!cap.total && (cap.used || cap.free)) cap.total = cap.used + cap.free;
        if (!cap.free && cap.total && cap.used) cap.free = cap.total - cap.used;
        return cap.total ? cap : null;
    }
    // 签到 + 结果汇总
    async sign() {
        const d = await this.info();
        const cap = d.cap_sign;
        const dayText = `连续第${cap?.sign_progress ?? 0}天，累计${d?.cap_growth?.cur_total_sign_day ?? 0}天`;
        const apiGain = signTotal(d);
        if (cap?.sign_daily) {
            const sp = await this.capacity().catch(() => null);
            this.report(`今天已经签过啦（${dayText}）`, sp, apiGain || this.gain, !!apiGain);
            return;
        }
        const res = await this.userSign();
        if (res?.code == 0) {
            const reward = Number(res?.data?.sign_daily_reward) || 0;
            const after = await this.info().catch(() => null);
            const afterText = after ? `连续第${after?.cap_sign?.sign_progress ?? 0}天，累计${after?.cap_growth?.cur_total_sign_day ?? 0}天` : dayText;
            // 服务端没给累计值时，用本机记录累加，先记后报
            this.gain += reward;
            this.saveGain();
            const sp = await this.capacity().catch(() => null);
            const apiGain2 = signTotal(after);
            this.report(`签到成功，本次 +${size(reward)}（${afterText}）`, sp, apiGain2 || this.gain, !!apiGain2);
            return;
        }
        if (res?.code == 44210 || `${res?.message || res?.msg || ""}`.indexOf("已签到") >= 0) {
            const sp = await this.capacity().catch(() => null);
            this.report(`今天已经签过啦（${dayText}）`, sp, apiGain || this.gain, !!apiGain);
            return;
        }
        throw new Error(`签到失败（${res?.code ?? "-"} ${res?.message || res?.msg || "没有响应"}），打开一次 App 重新抓下参数`);
    }
    // 本机记录签到累计容量，服务端不给累计值时用它兜底
    saveGain() {
        try {
            this.user.gain = this.gain;
            this.user.gainDate = new Date().toISOString().slice(0, 10);
            $.setjson(userCookie, ckName);
        } catch (e) {
            debug(`累计容量保存失败：${e.message || e}`, "gain");
        }
    }
    // 统一输出：结果 / 签到累计 / 网盘容量
    report(text, sp, gain, fromAPI) {
        DoubleLog(`[${this.userName}] ${text}`);
        if (gain) DoubleLog(`签到累计 +${size(gain)}${fromAPI ? "" : "（本机记录）"}`);
        if (sp) {
            const parts = [`总容量 ${size(sp.total)}`];
            if (sp.used) parts.push(`已用 ${size(sp.used)}`);
            if (sp.free) parts.push(`剩余 ${size(sp.free)}`);
            DoubleLog(`网盘容量 ${parts.join("｜")}`);
        } else {
            DoubleLog(`网盘容量 这次没读到，不影响签到`);
        }
    }
}

/* ------------------------------ 工具区 ------------------------------ */

// 字节转 MB
function mb(v) {
    const n = Number(v);
    return isNaN(n) ? 0 : Math.round(n / 1048576);
}

// 从参数串里取 kps（同一账号这个值稳定）
function kpsOf(query) {
    const m = String(query || "").match(/(?:^|&)kps=([^&]*)/);
    return m ? m[1] : "";
}

// 同一账号的重复条目合并成一条，累计容量取较大值
function dedupeList(list) {
    const out = [];
    for (const item of list || []) {
        if (!item || typeof item !== "object") continue;
        const key = kpsOf(item.query) || item.query;
        const hit = out.findIndex(e => (kpsOf(e.query) || e.query) === key);
        if (hit >= 0) {
            const keep = out[hit];
            out[hit] = {
                ...keep,
                ...item,
                gain: Math.max(Number(keep.gain) || 0, Number(item.gain) || 0),
                userName: keep.userName || item.userName
            };
        } else {
            out.push(item);
        }
    }
    return out;
}

// 服务端给的签到累计容量（字段名不固定，命中返回 0 表示用本机记录）
function signTotal(d) {
    if (!d || typeof d !== "object") return 0;
    const cands = [];
    const walk = (obj, depth) => {
        if (!obj || typeof obj !== "object" || depth > 3) return;
        for (const k of Object.keys(obj)) {
            const v = obj[k];
            if (v && typeof v === "object") { walk(v, depth + 1); continue; }
            const lk = k.toLowerCase();
            if (/(sign|growth)/.test(lk) && /(capacity|size|space|reward)/.test(lk) && !/day|progress|target|daily/.test(lk)) {
                const n = Number(v);
                if (n >= 1048576) cands.push(n);
            }
        }
    };
    walk(d, 0);
    return cands.length ? Math.max(...cands) : 0;
}

// 字节转可读容量
function size(v) {
    const n = Number(v);
    if (!n || isNaN(n)) return "0MB";
    const tb = n / 1099511627776;
    if (tb >= 1) return `${tb.toFixed(2)}TB`;
    const gb = n / 1073741824;
    if (gb >= 1) return `${gb.toFixed(2)}GB`;
    const mbv = n / 1048576;
    if (mbv >= 1) return `${mbv.toFixed(0)}MB`;
    return `${Math.round(n / 1024)}KB`;
}

// 递归扫描返回体，按关键字认容量字段（夸克各接口字段名不统一）
function scanCap(obj, out = { total: 0, used: 0, free: 0 }, depth = 0, inCap = false) {
    if (!obj || typeof obj !== "object" || depth > 4) return out;
    for (const key of Object.keys(obj)) {
        const v = obj[key];
        const k = key.toLowerCase();
        const capKey = /(capacity|size|space|quota|storage)/.test(k);
        if (v && typeof v === "object") {
            scanCap(v, out, depth + 1, inCap || capKey);
            continue;
        }
        const n = Number(v);
        if (!v || isNaN(n) || n < 1048576) continue;
        // 外层是 capacity/size 这类对象时，里面的 total/used/free 也认
        if (!capKey && !(inCap && /^(total|used|use|free|remain|remaining|available|left)/.test(k))) continue;
        if (/(sign|reward|daily)/.test(k)) continue;
        if (/(total|quota|expand|sum)/.test(k)) out.total = out.total || n;
        else if (/(free|remain|available|left|surplus)/.test(k)) out.free = out.free || n;
        else if (/(use|usage)/.test(k)) out.used = out.used || n;
    }
    return out;
}

// 合并多次扫描结果
function mergeCap(a, b) {
    return {
        total: a.total || b.total || 0,
        used: a.used || b.used || 0,
        free: a.free || b.free || 0
    };
}

// 获取参数：从 growth 请求 URL 里剥掉 __t、sign_cyclic，只留鉴权参数
async function getCookie() {
    if ($request && $request.method === 'OPTIONS') return;
    const header = ObjectKeys2LowerCase($request.headers) ?? {};
    const url = $request.url || "";
    const host = (url.match(/^https?:\/\/([^\/?#]+)/) || [])[1] || "";
    const q = url.split("?")[1] || "";
    if (!q) throw new Error("这次请求里没带签到参数，换个签到页面再试一次");

    const clean = q.split("&").filter(e => {
        return e && e.indexOf("__t=") !== 0 && e.indexOf("sign_cyclic=") !== 0;
    }).join("&");
    if (!clean) throw new Error("这次请求里没带签到参数，换个签到页面再试一次");

    const kps = kpsOf(clean);
    // 按完整参数 → kps → 单账号兜底 的顺序认人，避免参数轮换后被记成新账号
    let old = userCookie.find(e => e.query === clean)
        || (kps ? userCookie.find(e => kpsOf(e.query) === kps) : null)
        || (userCookie.length === 1 ? userCookie[0] : null);
    const newData = {
        "query": clean,
        "ua": header["user-agent"] || "",
        "host": host || old?.host || "drive-m.quark.cn",
        "userName": old?.userName || `账号${userCookie.length + 1}`
    };
    // 参数和 UA 都没变就不重复通知，免得每次打开 App 都弹一条
    const same = old && old.ua === newData.ua;

    if (old) {
        old.query = newData.query;
        old.ua = newData.ua;
        old.host = newData.host;
    } else {
        userCookie.push(newData);
    }

    $.setjson(userCookie, ckName);
    if (same) {
        $.log(`[${newData.userName}] 签到参数未变化，已跳过重复通知`);
        return;
    }
    $.msg(
        `夸克网盘签到`,
        `✅ ${newData.userName} 参数已拿到`,
        [
            `之后${cronDesc()}自动签到，不用再手动开 App`,
            `这次是第 ${userCookie.length} 个账号`,
            `确认能签到后，把「获取CK」开关关掉更省流量`
        ].join("\n")
    );
}

// 把 cron 翻成人话：30 9 * * * → 每天 09:30
function cronDesc() {
    let c = "";
    try { c = String(($argument && $argument.cron_time) || "").trim(); } catch (e) { c = ""; }
    const p = c.split(/\s+/);
    if (p.length === 5 && p[2] === "*" && p[3] === "*" && p[4] === "*" && /^\d+$/.test(p[0]) && /^\d+$/.test(p[1])) {
        return `每天 ${p[1].padStart(2, "0")}:${p[0].padStart(2, "0")}`;
    }
    return c ? `按设定时间（${c}）` : "每天 09:30";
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
    .catch((e) => { $.logErr(e), $.msg($.name, `⛔️ 运行出错`, e.message || e) })
    .finally(async () => {
        $.done({ ok: 1 });
    });

/** ---------------------------------固定不动区域----------------------------------------- */async function sendMsg(a, e) { a && ($.isNode() ? await notify.sendNotify($.name, a) : $.msg($.name, $.title || "", a, e)) }
function DoubleLog(o) { o && ($.log(`${o}`), $.notifyMsg.push(`${o}`)) };
async function checkEnv() { try { if (!userCookie?.length) throw new Error("还没拿到签到参数，先打开一次夸克网盘 App 进签到页"); $.setjson(userCookie, ckName), $.log(`\n[信息] 检测到 ${userCookie?.length ?? 0} 个账号\n`), $.userList.push(...userCookie.map((o => new UserInfo(o))).filter(Boolean)) } catch (o) { throw o } }
function debug(g, e = "debug") { "true" === $.is_debug && ($.log(`\n-----------${e}------------\n`), $.log("string" == typeof g ? g : $.toStr(g) || `debug error => t=${g}`), $.log(`\n-----------${e}------------\n`)) }
//From xream's ObjectKeys2LowerCase
function ObjectKeys2LowerCase(obj) { return !obj ? {} : Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])) };
//From sliverkiss's Request
async function Request(t) { "string" == typeof t && (t = { url: t }); try { if (!t?.url) throw new Error("[URL][错误] 缺少url"); let { url: o, type: e, headers: r = {}, body: s, params: a, dataType: n = "form", resultType: u = "data" } = t; const p = e ? e?.toLowerCase() : "body" in t ? "post" : "get", c = o.concat("post" === p ? "?" + $.queryStr(a) : ""), i = t.timeout ? $.isSurge() ? t.timeout / 1e3 : t.timeout : 1e4; "json" === n && (r["Content-Type"] = "application/json;charset=UTF-8"); const y = "string" == typeof s ? s : (s && "form" == n ? $.queryStr(s) : $.toStr(s)), l = { ...t, ...t?.opts ? t.opts : {}, url: c, headers: r, ..."post" === p && { body: y }, ..."get" === p && a && { params: a }, timeout: i }, m = $.http[p.toLowerCase()](l).then((t => "data" == u ? $.toObj(t.body) || t.body : $.toObj(t) || t)).catch((t => $.log(`[${p.toUpperCase()}][错误] ${t}\n`))); return Promise.race([new Promise(((t, o) => setTimeout((() => o("当前请求已超时")), i))), m]) } catch (t) { console.log(`[${p.toUpperCase()}][错误] ${t}\n`) } }
//From chavyleung's Env.js
// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; "POST" === e && (s = this.post); const i = new Promise(((e, i) => { s.call(this, t, ((t, s, o) => { t ? i(t) : e(s) })) })); return t.timeout ? ((t, e = 1e3) => Promise.race([t, new Promise(((t, s) => { setTimeout((() => { s(new Error("请求超时")) }), e) }))]))(i, t.timeout) : i } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.logLevels = { debug: 0, info: 1, warn: 2, error: 3 }, this.logLevelPrefixs = { debug: "[调试] ", info: "[信息] ", warn: "[警告] ", error: "[错误] " }, this.logLevel = "info", this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null, ...s) { try { return JSON.stringify(t, ...s) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, i) => e(i))) })) } runScript(t, e) { return new Promise((s => { let i = this.getdata("@chavy_boxjs_userCfgs.httpapi"); i = i ? i.replace(/\n/g, "").trim() : i; let o = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); o = o ? 1 * o : 20, o = e && e.timeout ? e.timeout : o; const [r, a] = i.split("@"), n = { url: `http://${a}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: o }, headers: { "X-Key": r, Accept: "*/*" }, policy: "DIRECT", timeout: o }; this.post(n, ((t, e, i) => s(i))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), i = !s && this.fs.existsSync(e); if (!s && !i) return {}; { const i = s ? t : e; try { return JSON.parse(this.fs.readFileSync(i)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), i = !s && this.fs.existsSync(e), o = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, o) : i ? this.fs.writeFileSync(e, o) : this.fs.writeFileSync(t, o) } } lodash_get(t, e, s) { const i = e.replace(/\[(\d+)\]/g, ".$1").split("."); let o = t; for (const t of i) if (o = Object(o)[t], void 0 === o) return s; return o } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, i) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[i + 1]) >> 0 == +e[i + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, i] = /^@(.*?)\.(.*?)$/.exec(t), o = s ? this.getval(s) : ""; if (o) try { const t = JSON.parse(o); e = t ? this.lodash_get(t, i, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, i, o] = /^@(.*?)\.(.*?)$/.exec(e), r = this.getval(i), a = i ? "null" === r ? null : r || "{}" : "{}"; try { const e = JSON.parse(a); this.lodash_set(e, o, t), s = this.setval(JSON.stringify(e), i) } catch (e) { const r = {}; this.lodash_set(r, o, t), s = this.setval(JSON.stringify(r), i) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.cookie && void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar))) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, i) => { !t && s && (s.body = i, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, i) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: i, headers: o, body: r, bodyBytes: a } = t; e(null, { status: s, statusCode: i, headers: o, body: r, bodyBytes: a }, r, a) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: i, statusCode: o, headers: r, rawBody: a } = t, n = s.decode(a, this.encoding); e(null, { status: i, statusCode: o, headers: r, rawBody: a, body: n }, n) }), (t => { const { message: i, response: o } = t; e(i, o, o && s.decode(o.rawBody, this.encoding)) })); break } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, i) => { !t && s && (s.body = i, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, i) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: i, headers: o, body: r, bodyBytes: a } = t; e(null, { status: s, statusCode: i, headers: o, body: r, bodyBytes: a }, r, a) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let i = require("iconv-lite"); this.initGotEnv(t); const { url: o, ...r } = t; this.got[s](o, r).then((t => { const { statusCode: s, statusCode: o, headers: r, rawBody: a } = t, n = i.decode(a, this.encoding); e(null, { status: s, statusCode: o, headers: r, rawBody: a, body: n }, n) }), (t => { const { message: s, response: o } = t; e(s, o, o && i.decode(o.rawBody, this.encoding)) })); break } } time(t, e = null) { const s = e ? new Date(e) : new Date; let i = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in i) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? i[e] : ("00" + i[e]).substr(("" + i[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let i = t[s]; null != i && "" !== i && ("object" == typeof i && (i = JSON.stringify(i)), e += `${s}=${i}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", i = "", o = {}) { const r = t => { const { $open: e, $copy: s, $media: i, $mediaMime: o } = t; switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: { const r = {}; let a = t.openUrl || t.url || t["open-url"] || e; a && Object.assign(r, { action: "open-url", url: a }); let n = t["update-pasteboard"] || t.updatePasteboard || s; if (n && Object.assign(r, { action: "clipboard", text: n }), i) { let t, e, s; if (i.startsWith("http")) t = i; else if (i.startsWith("data:")) { const [t] = i.split(";"), [, o] = i.split(","); e = o, s = t.replace("data:", "") } else { e = i, s = (t => { const e = { JVBERi0: "application/pdf", R0lGODdh: "image/gif", R0lGODlh: "image/gif", iVBORw0KGgo: "image/png", "/9j/": "image/jpg" }; for (var s in e) if (0 === t.indexOf(s)) return e[s]; return null })(i) } Object.assign(r, { "media-url": t, "media-base64": e, "media-base64-mime": o ?? s }) } return Object.assign(r, { "auto-dismiss": t["auto-dismiss"], sound: t.sound }), r } case "Loon": { const s = {}; let o = t.openUrl || t.url || t["open-url"] || e; o && Object.assign(s, { openUrl: o }); let r = t.mediaUrl || t["media-url"]; return i?.startsWith("http") && (r = i), r && Object.assign(s, { mediaUrl: r }), console.log(JSON.stringify(s)), s } case "Quantumult X": { const o = {}; let r = t["open-url"] || t.url || t.openUrl || e; r && Object.assign(o, { "open-url": r }); let a = t["media-url"] || t.mediaUrl; i?.startsWith("http") && (a = i), a && Object.assign(o, { "media-url": a }); let n = t["update-pasteboard"] || t.updatePasteboard || s; return n && Object.assign(o, { "update-pasteboard": n }), console.log(JSON.stringify(o)), o } case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, i, r(o)); break; case "Quantumult X": $notify(e, s, i, r(o)); break; case "Node.js": break }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), i && t.push(i), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } debug(...t) { this.logLevels[this.logLevel] <= this.logLevels.debug && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.debug}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } info(...t) { this.logLevels[this.logLevel] <= this.logLevels.info && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.info}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } warn(...t) { this.logLevels[this.logLevel] <= this.logLevels.warn && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.warn}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } error(...t) { this.logLevels[this.logLevel] <= this.logLevels.error && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.error}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.map((t => t ?? String(t))).join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, e, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, e, void 0 !== t.message ? t.message : t, t.stack); break } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }