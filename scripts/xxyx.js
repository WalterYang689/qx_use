/*
晓晓优选签到 · v1.0.8
作者：@WalterYang
更新时间：2026-12-11

更新内容
v1.0.8  2026-12-11  提示文案统一：首次抓取提示「凭证已保存」，同账号再抓提示「凭证已更新」，术语统一为「凭证」，报错与标题表述同步优化
v1.0.7  2026-12-11  抓 CK 提示改为单行书面表述，出错通知措辞缓和
v1.0.6  2026-12-11  任务严格串行执行，每次请求之间随机等待 2-5 秒
v1.0.5  2026-12-11  任务严格串行执行，每次请求之间随机等待 5-8 秒
v1.0.4  2026-12-11  任务逐个打日志（进度、每次成败、跳过原因），已完成的直接跳过不再请求
v1.0.3  2026-12-11  通知规整为账户、签到、宝箱三行，任务并到签到行
v1.0.2  2026-12-11  通知改为可提现积分、累计返现、累计单量、签到天数，去掉累计红包
v1.0.1  2026-12-11  接管脚本；签到改用 v2 接口，新增能量宝箱开箱通知与账户积分、返现汇总
v1.0.0  2026-12-11  接管脚本；签到改用 v2 接口，新增能量宝箱（boxObtained / isBoxDay / box）开箱结果通知

使用说明：打开 App 进「我的」页面，凭证自动存 xxyx_data，随后可关闭「获取CK」
参考：@Sliverkiss https://gist.github.com/Sliverkiss/991a81be1fc8cf2a1937432be68f5521
*/
const $ = new Env("晓晓优选签到");
//notify
const notify = $.isNode() ? require('./sendNotify') : '';
const ckName = "xxyx_data";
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
            await user.run();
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
        this.token = user.token || user;
        this.userId = user.userId;
        this.userName = user.userName || `账号${this.index}`;
        this.avatar = user.avatar;
        this.ckStatus = true;
        //请求封装
        this.baseUrl = `https://xxyx-client-api.xiaoxiaoyouxuan.com`;
        this.headers = {
            'xx-platform': `ios`,
            'xx-version': `30710`,
            'xx-device-manufacture': `Apple`,
            'user-agent': `XiaoXiaoYouXuan/30710 CFNetwork/3896.200.61 Darwin/27.2.0`,
            'xx-token': this.token,
            'content-type': `application/json;charset=utf-8`
        };
        this.fetch = async (o) => {
            try {
                if (typeof o === 'string') o = { url: o };
                if (o?.url?.startsWith("/")) o.url = this.baseUrl + o.url;
                o.headers = { ...this.headers, 'xx-time': `${Date.now()}`, ...(o.headers || {}) };
                const res = await Request({ ...o, dataType: "json" });
                debug(res, o?.url?.split("?")[0].split('/').pop());
                if (!res || typeof res !== 'object') throw new Error(`接口没有返回内容，稍后再试`);
                if (res.code == 401) throw new Error(res.msg || `登录状态已失效，重新抓一次凭证`);
                return res;
            } catch (e) {
                this.ckStatus = false;
                throw e;
            }
        }
    }
    //今日签到面板
    async getInfo() {
        const res = await this.fetch(`/client/energy/mall/v2/info`);
        if (res.code != 200 || !res.data) throw new Error(res.msg || `签到面板没查到，稍后再试`);
        return res.data;
    }
    //能量余额
    async getEnergy() {
        const res = await this.fetch(`/client/energy/mall/getUserEnergy`);
        if (res.code != 200) throw new Error(res.msg || `能量没查到，稍后再试`);
        return Number(res?.data?.energy) || 0;
    }
    //用户信息
    async getUserInfo() {
        const res = await this.fetch(`/my`);
        return res?.data || {};
    }
    //每日签到（v2，返回里带宝箱 box）
    async signIn() {
        const res = await this.fetch({ url: `/client/energy/mall/v2/signIn`, type: "post", body: {} });
        if (res.code != 200 || !res.data) throw new Error(res.msg || `签到没成功，稍后再试`);
        return res.data;
    }
    //任务列表
    async getTaskList() {
        const res = await this.fetch(`/client/energy/mall/getTaskList`);
        return Array.isArray(res?.data) ? res.data : [];
    }
    //做任务
    async completeTask(taskId) {
        const res = await this.fetch({ url: `/client/energy/mall/completeTask/${taskId}`, type: "post", body: { taskId: taskId, platform: "ios" } });
        return res?.code == 200;
    }
    //完整流程
    async run() {
        const energyBefore = await this.getEnergy();
        let panel = await this.getInfo();
        let today = (panel.calendars || []).find(e => e.isToday == 1) || {};
        let sign = null;
        let signLine = "";

        //1、签到
        if (panel.todaySignIn == 1) {
            signLine = `签到：今天已签过`;
        } else {
            sign = await this.signIn();
            const base = Number(sign.baseEnergy) || 0;
            const extra = Number(sign.milestoneEnergy) || 0;
            signLine = `签到：今日 +${sign.totalEnergy ?? base + extra} 克` +
                (extra > 0 ? `（基础 ${base} + 里程碑 ${extra}）` : "");
            //签到完再拿一次面板，宝箱状态以后端为准
            panel = await this.getInfo();
            today = (panel.calendars || []).find(e => e.isToday == 1) || today;
        }

        //2、能量宝箱
        const boxLine = this.dealBox(sign, panel, today);

        //3、做任务（分享 / 观看视频），已完成的不再执行
        const taskLines = [];
        let tasks = await this.getTaskList();
        let autoTotal = 0, autoDone = 0;
        //串行执行：所有待执行次数先算出来，用来判断最后一次不用再等
        let callsLeft = tasks.reduce((n, t) => {
            if (![2, 3].includes(Number(t.taskType)) || t.isCompleted == 1) return n;
            const left = Number(t.dailyCount || 0) - Number(t.completedTimes || 0);
            return n + (left > 0 ? left : 0);
        }, 0);
        $.log(`\n[任务] 共 ${tasks.length} 个任务`);
        for (const task of tasks) {
            const type = Number(task.taskType);
            const name = task.taskName;
            const done = Number(task.completedTimes || 0);
            const total = Number(task.dailyCount || 0);
            //签到在第一步已处理
            if (type === 1) {
                $.log(`[任务] ${name}：签到已在第一步处理，跳过`);
                continue;
            }
            //邀请、下单这类脚本做不了
            if (![2, 3].includes(type)) {
                $.log(`[任务] ${name}：需要手动完成，跳过`);
                continue;
            }
            autoTotal++;
            if (task.isCompleted == 1 || (total > 0 && done >= total)) {
                $.log(`[任务] ${name}：今天已完成（${done}/${total}），跳过`);
                autoDone++;
                continue;
            }
            const remain = total - done;
            $.log(`[任务] ${name}：进度 ${done}/${total}，还差 ${remain} 次`);
            let ok = 0;
            for (let i = 0; i < remain; i++) {
                const success = await this.completeTask(task.taskId);
                if (success) ok++;
                callsLeft--;
                $.log(`[任务] ${name} 第 ${i + 1}/${remain} 次：${success ? "成功" : "失败"}`);
                if (callsLeft > 0) {
                    const gap = 2000 + Math.floor(Math.random() * 3001);
                    $.log(`[任务] 串行等待 ${(gap / 1000).toFixed(1)} 秒`);
                    await $.wait(gap);
                }
            }
            taskLines.push(`${name} ${done + ok}/${total}`);
        }

        //4、汇总
        const energyAfter = await this.getEnergy();
        const userInfo = await this.getUserInfo();
        const nick = userInfo?.nick?.trim() || this.userName;
        const taskDesc = taskLines.length
            ? ` ｜ 任务 ${taskLines.join("、")}`
            : (autoTotal > 0 && autoDone === autoTotal ? " ｜ 任务 已全部完成" : "");
        const days = panel.continuousDays ?? sign?.continuousDays ?? 0;
        const lines = [
            this.accountLine(userInfo, days),
            `${signLine}${taskDesc}`,
            boxLine
        ].filter(Boolean);
        DoubleLog(`[${nick}] 能量 ${energyAfter} 克（+${energyAfter - energyBefore}）\n${lines.join("\n")}`);
        if (!this.ckStatus) throw new Error(`凭证已失效，重新抓一次`);
    }
    //账户概览（/my 与签到面板里的字段）
    accountLine(userInfo, days) {
        const parts = [];
        const score = userInfo?.availableScore;
        const cash = userInfo?.totalCashBackAmount;
        const orders = userInfo?.orderNum;
        if (score !== undefined && score !== null && score !== "") parts.push(`可提现积分 ${score}`);
        if (Number(cash) > 0) parts.push(`累计返现 ${cash} 元`);
        if (Number(orders) > 0) parts.push(`累计订单 ${orders} 单`);
        if (Number(days) > 0) parts.push(`签到天数 ${days} 天`);
        return parts.length ? `账户：${parts.join(" ｜ ")}` : "";
    }
    //能量宝箱：满签第 7 天，开箱结果由签到接口的 box 字段返回
    dealBox(sign, panel, today) {
        const box = sign?.box;
        if (box && (typeof box !== 'object' || Object.keys(box).length)) {
            return `宝箱：开启成功，${this.parseBox(box)}`;
        }
        if (panel.boxObtained == 1) return `宝箱：今天已开过`;
        if (today.isBoxDay == 1) {
            const why = panel.hasBrokenStreak == 1 ? `本轮连签中断，没满 7 天` : `签到接口没返回开箱结果，去 App「签到」页点一下宝箱`;
            return `宝箱：今天是宝箱日，没开出奖励（${why}）`;
        }
        const day = Number(panel.currentDayIndex) || 0;
        return `宝箱：本轮第 ${day % 7 || 7}/7 天，第 7 天满签后开`;
    }
    //把 box 里的奖励翻成一句话
    parseBox(box) {
        if (typeof box !== 'object') return `${box}`;
        const pick = (...keys) => {
            for (const k of keys) if (box[k] !== undefined && box[k] !== null && box[k] !== "") return box[k];
            return null;
        };
        const energy = pick("energy", "energyValue", "boxEnergy", "totalEnergy");
        const red = pick("redAmount", "amount", "redPacketAmount", "cash");
        const name = pick("rewardName", "name", "couponDesc", "prizeName");
        const parts = [];
        if (energy !== null) parts.push(`+${energy} 克能量`);
        if (red !== null && Number(red) > 0) parts.push(`+${red} 元晓晓红包`);
        if (name) parts.push(`${name}`);
        return parts.length ? parts.join("，") : $.toStr(box);
    }
}

// 获取Cookie
async function getCookie() {
    try {
        if ($request && $request.method === 'OPTIONS') return;
        const header = ObjectKeys2LowerCase($request.headers) ?? {};
        const body = $.toObj($response.body) ?? {};

        if (!body?.data?.mobile) throw new Error("不在「我的」页面，这次没拿到凭证");

        if (!header["xx-token"]) throw new Error("没拿到凭证，确认 MITM 已开启");

        const newData = {
            "userId": body?.data?.identityId,
            "token": header["xx-token"],
            "userName": body?.data?.mobile
        }

        const index = userCookie.findIndex(e => e.userId == newData.userId);
        const isUpdate = index > -1;
        isUpdate ? userCookie[index] = newData : userCookie.push(newData);

        $.setjson(userCookie, ckName);
        const tip = [`账号 ${newData.userName}`, userCookie.length > 1 ? `共 ${userCookie.length} 个账号` : "", "可关闭「获取CK」"].filter(Boolean).join(" ｜ ");
        $.msg($.name, isUpdate ? "✅ 凭证已更新" : "✅ 凭证已保存", tip);
    } catch (e) {
        throw e;
    }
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

/** ---------------------------------固定不动区域----------------------------------------- */
//prettier-ignore
async function sendMsg(a, e) { a && ($.isNode() ? await notify.sendNotify($.name, a) : $.msg($.name, $.title || "", a, e)) }
function DoubleLog(o) { o && ($.log(`${o}`), $.notifyMsg.push(`${o}`)) };
async function checkEnv() { try { if (!userCookie?.length) throw new Error("还没拿到 token，先打开晓晓优选 App 进「我的」页面"); $.log(`\n[信息] 检测到 ${userCookie?.length ?? 0} 个账号\n`), $.userList.push(...userCookie.map((o => new UserInfo(o))).filter(Boolean)) } catch (o) { throw o } }
function debug(g, e = "debug") { "true" === $.is_debug && ($.log(`\n-----------${e}------------\n`), $.log("string" == typeof g ? g : $.toStr(g) || `debug error => t=${g}`), $.log(`\n-----------${e}------------\n`)) }
//From xream's ObjectKeys2LowerCase
function ObjectKeys2LowerCase(obj) { return !obj ? {} : Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])) };
//From sliverkiss's Request
async function Request(t) { "string" == typeof t && (t = { url: t }); try { if (!t?.url) throw new Error("[URL][错误] 缺少url"); let { url: o, type: e, headers: r = {}, body: s, params: a, dataType: n = "form", resultType: u = "data" } = t; const p = e ? e?.toLowerCase() : "body" in t ? "post" : "get", c = o.concat("post" === p ? "?" + $.queryStr(a) : ""), i = t.timeout ? $.isSurge() ? t.timeout / 1e3 : t.timeout : 15000; "json" === n && (r["Content-Type"] = "application/json;charset=UTF-8"); const y = "string" == typeof s ? s : (s && "form" == n ? $.queryStr(s) : $.toStr(s)), l = { ...t, ...t?.opts ? t.opts : {}, url: c, headers: r, ..."post" === p && { body: y }, ..."get" === p && a && { params: a }, timeout: i }, m = $.http[p.toLowerCase()](l).then((t => "data" == u ? $.toObj(t.body) || t.body : $.toObj(t) || t)).catch((t => $.log(`[${p.toUpperCase()}][错误] ${t}\n`))); return Promise.race([new Promise(((t, o) => setTimeout((() => o("当前请求已超时")), i))), m]) } catch (t) { console.log(`[${p.toUpperCase()}][错误] ${t}\n`) } }
//From chavyleung's Env.js
// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; "POST" === e && (s = this.post); const i = new Promise(((e, i) => { s.call(this, t, ((t, s, o) => { t ? i(t) : e(s) })) })); return t.timeout ? ((t, e = 1e3) => Promise.race([t, new Promise(((t, s) => { setTimeout((() => { s(new Error("请求超时")) }), e) }))]))(i, t.timeout) : i } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.logLevels = { debug: 0, info: 1, warn: 2, error: 3 }, this.logLevelPrefixs = { debug: "[调试] ", info: "[信息] ", warn: "[警告] ", error: "[错误] " }, this.logLevel = "info", this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null, ...s) { try { return JSON.stringify(t, ...s) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, i) => e(i))) })) } runScript(t, e) { return new Promise((s => { let i = this.getdata("@chavy_boxjs_userCfgs.httpapi"); i = i ? i.replace(/\n/g, "").trim() : i; let o = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); o = o ? 1 * o : 20, o = e && e.timeout ? e.timeout : o; const [r, a] = i.split("@"), n = { url: `http://${a}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: o }, headers: { "X-Key": r, Accept: "*/*" }, policy: "DIRECT", timeout: o }; this.post(n, ((t, e, i) => s(i))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), i = !s && this.fs.existsSync(e); if (!s && !i) return {}; { const i = s ? t : e; try { return JSON.parse(this.fs.readFileSync(i)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), i = !s && this.fs.existsSync(e), o = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, o) : i ? this.fs.writeFileSync(e, o) : this.fs.writeFileSync(t, o) } } lodash_get(t, e, s) { const i = e.replace(/\[(\d+)\]/g, ".$1").split("."); let o = t; for (const t of i) if (o = Object(o)[t], void 0 === o) return s; return o } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, i) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[i + 1]) >> 0 == +e[i + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, i] = /^@(.*?)\.(.*?)$/.exec(t), o = s ? this.getval(s) : ""; if (o) try { const t = JSON.parse(o); e = t ? this.lodash_get(t, i, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, i, o] = /^@(.*?)\.(.*?)$/.exec(e), r = this.getval(i), a = i ? "null" === r ? null : r || "{}" : "{}"; try { const e = JSON.parse(a); this.lodash_set(e, o, t), s = this.setval(JSON.stringify(e), i) } catch (e) { const r = {}; this.lodash_set(r, o, t), s = this.setval(JSON.stringify(r), i) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.cookie && void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar))) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, i) => { !t && s && (s.body = i, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, i) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: i, headers: o, body: r, bodyBytes: a } = t; e(null, { status: s, statusCode: i, headers: o, body: r, bodyBytes: a }, r, a) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: i, statusCode: o, headers: r, rawBody: a } = t, n = s.decode(a, this.encoding); e(null, { status: i, statusCode: o, headers: r, rawBody: a, body: n }, n) }), (t => { const { message: i, response: o } = t; e(i, o, o && s.decode(o.rawBody, this.encoding)) })); break } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, i) => { !t && s && (s.body = i, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, i) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: o, headers: r, body: a, bodyBytes: n } = t; e(null, { status: s, statusCode: o, headers: r, body: a, bodyBytes: n }, a, n) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let i = require("iconv-lite"); this.initGotEnv(t); const { url: o, ...r } = t; this.got[s](o, r).then((t => { const { statusCode: s, statusCode: o, headers: r, rawBody: a } = t, n = i.decode(a, this.encoding); e(null, { status: s, statusCode: o, headers: r, rawBody: a, body: n }, n) }), (t => { const { message: s, response: o } = t; e(s, o, o && i.decode(o.rawBody, this.encoding)) })); break } } time(t, e = null) { const s = e ? new Date(e) : new Date; let i = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in i) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? i[e] : ("00" + i[e]).substr(("" + i[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let i = t[s]; null != i && "" !== i && ("object" == typeof i && (i = JSON.stringify(i)), e += `${s}=${i}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", i = "", o = {}) { const r = t => { const { $open: e, $copy: s, $media: i, $mediaMime: o } = t; switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: { const r = {}; let a = t.openUrl || t.url || t["open-url"] || e; a && Object.assign(r, { action: "open-url", url: a }); let n = t["update-pasteboard"] || t.updatePasteboard || s; if (n && Object.assign(r, { action: "clipboard", text: n }), i) { let t, e, s; if (i.startsWith("http")) t = i; else if (i.startsWith("data:")) { const [t] = i.split(";"), [, o] = i.split(","); e = o, s = t.replace("data:", "") } else { e = i, s = (t => { const e = { JVBERi0: "application/pdf", R0lGODdh: "image/gif", R0lGODlh: "image/gif", iVBORw0KGgo: "image/png", "/9j/": "image/jpg" }; for (var s in e) if (0 === t.indexOf(s)) return e[s]; return null })(i) } Object.assign(r, { "media-url": t, "media-base64": e, "media-base64-mime": o ?? s }) } return Object.assign(r, { "auto-dismiss": t["auto-dismiss"], sound: t.sound }), r } case "Loon": { const s = {}; let o = t.openUrl || t.url || t["open-url"] || e; o && Object.assign(s, { openUrl: o }); let r = t.mediaUrl || t["media-url"]; return i?.startsWith("http") && (r = i), r && Object.assign(s, { mediaUrl: r }), console.log(JSON.stringify(s)), s } case "Quantumult X": { const o = {}; let r = t["open-url"] || t.url || t.openUrl || e; r && Object.assign(o, { "open-url": r }); let a = t["media-url"] || t.mediaUrl; i?.startsWith("http") && (a = i), a && Object.assign(o, { "media-url": a }); let n = t["update-pasteboard"] || t.updatePasteboard || s; return n && Object.assign(o, { "update-pasteboard": n }), console.log(JSON.stringify(o)), o } case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, i, r(o)); break; case "Quantumult X": $notify(e, s, i, r(o)); break; case "Node.js": break }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), i && t.push(i), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } debug(...t) { this.logLevels[this.logLevel] <= this.logLevels.debug && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.debug}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } info(...t) { this.logLevels[this.logLevel] <= this.logLevels.info && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.info}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } warn(...t) { this.logLevels[this.logLevel] <= this.logLevels.warn && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.warn}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } error(...t) { this.logLevels[this.logLevel] <= this.logLevels.error && (t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(`${this.logLevelPrefixs.error}${t.map((t => t ?? String(t))).join(this.logSeparator)}`)) } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.map((t => t ?? String(t))).join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, e, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, e, void 0 !== t.message ? t.message : t, t.stack); break } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }