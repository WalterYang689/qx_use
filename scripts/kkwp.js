/*
夸克网盘签到
作者：@WalterYang
更新时间：2026-12-12

更新内容
2026-12-12 09:02  错误与无凭证通知接入 sendNotify，账号间加串行间隔，空参数过滤，调试变量名修正
2026-12-12 03:27  通知图标统一走调色板，凭证提示逐行展示；同账号参数轮换不再重复建号
2026-12-11 15:22  凭证提示统一措辞，账号标识改用 UID
2026-12-10 21:09  上线：每日签到，通知展示本次奖励、签到累计与网盘容量

使用说明：打开 App 进「签到」页，凭证自动存 kkwp_data，随后可关闭「获取CK」
参考：@許諾 https://github.com/Crack22/loon-plugins/tree/main/loon-quark
*/
const $ = new Env("夸克网盘签到");
const notify = $.isNode() ? require("./sendNotify") : "";
const CkName = "kkwp_data";

/* ------------------------------ 常量 ------------------------------ */

const App = {
    host: "drive-m.quark.cn",
    origin: "https://b.quark.cn",
    ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Quark/10.20.5.1093 QKCloud/10.20.5.1093 Mobile"
};

//接口路径集中管理，query 里是账号鉴权参数
const Api = {
    growthInfo: query => `/1/clouddrive/capacity/growth/info?__t=${Date.now()}&sign_cyclic=true&${query}`,
    growthSign: query => `/1/clouddrive/capacity/growth/sign?${query}`,
    capacityInfo: query => `/1/clouddrive/capacity/info?__t=${Date.now()}&fr=android&${query}`,
    member: query => `/1/clouddrive/member?__t=${Date.now()}&fr=android&${query}`
};

/* ------------------------------ 运行态 ------------------------------ */

const ctx = {
    users: [],
    lines: [],
    success: 0,
    saved: dedupeList(parseJson($.isNode() ? process.env[CkName] : $.getdata(CkName)) || []),
    debug: `${($.isNode() ? process.env.IS_DEBUG : $.getdata("is_debug")) || "false"}` === "true"
};

/* ------------------------------ 主流程 ------------------------------ */

async function run(users) {
    for (const user of users) {
        try {
            await user.sign();
            ctx.success++;
        } catch (e) {
            if (ctx.lines.length) emit("");
            emit(`${icon("account")} [${accountName(user)}]`);
            emit(`${icon("sad")} 签到失败：${e?.message || e}`);
        }
        await $.wait(1500 + Math.random() * 1500);
    }
    const fail = users.length - ctx.success;
    $.title = `${icon("summary")} 共 ${users.length} 个账号 ｜ ${icon("success")} 成功 ${ctx.success} 个` + (fail ? ` ｜ ${icon("fail")} 失败 ${fail} 个` : "");
    await sendMsg(ctx.lines.join("\n"));
}

/* ------------------------------ 账号 ------------------------------ */

class UserInfo {
    constructor(raw, index) {
        this.raw = raw;                       //落盘对象，saveGain 会写回
        this.query = raw.query || "";
        this.gain = Number(raw.gain) || 0;
        this.userName = raw.userName || `账号${index}`;
        this.baseUrl = `https://${raw.host || App.host}`;
    }

    get headers() {
        return {
            "content-type": "application/json;charset=UTF-8",
            "origin": App.origin,
            "referer": `${App.origin}/`,
            "accept": "*/*",
            "user-agent": this.raw.ua || App.ua
        };
    }

    async call({ path, method = "GET", body }) {
        const opt = { url: this.baseUrl + path, method, headers: this.headers, timeout: 10000 };
        if (body !== undefined) opt.body = typeof body === "string" ? body : $.toStr(body);

        let resp;
        try {
            resp = method.toUpperCase() === "POST" ? await $.http.post(opt) : await $.http.get(opt);
        } catch (e) {
            throw new Error(`${e}`);
        }
        const res = parseJson(resp?.body) || resp?.body;
        debugLog(path.split("?")[0].split("/").pop(), res);
        if (!res || typeof res !== "object") throw new Error("接口没有返回内容，稍后再试");
        if (res?.code === 401) throw new Error(res?.message || res?.msg || "登录状态已失效，重新抓一次凭证");
        return res;
    }

    async info() {
        const res = await this.call({ path: Api.growthInfo(this.query) });
        if (res?.code !== 0 || !res?.data?.cap_sign) throw new Error(res?.message || res?.msg || "签到状态没查到，可能凭证已失效，重新抓一次");
        return res.data;
    }

    async userSign() {
        return await this.call({ path: Api.growthSign(this.query), method: "POST", body: { sign_cyclic: true } });
    }

    //网盘容量：总容量 / 已用 / 剩余，字段名不固定时按关键字扫描
    async capacity() {
        let cap = { total: 0, used: 0, free: 0 };
        const paths = ["capacityInfo", "member"];
        for (const name of paths) {
            try {
                const res = await this.call({ path: Api[name](this.query) });
                cap = mergeCap(cap, scanCap(res?.data));
                if (cap.total && (cap.used || cap.free)) break;
            } catch (e) {
                debugLog("capacity", `${name} 容量读取失败：${e?.message || e}`);
            }
        }
        if (!cap.total && (cap.used || cap.free)) cap.total = cap.used + cap.free;
        if (!cap.free && cap.total && cap.used) cap.free = cap.total - cap.used;
        return cap.total ? cap : null;
    }

    //签到 + 结果汇总
    async sign() {
        const d = await this.info();
        const cap = d.cap_sign;
        const dayLines = [
            `${icon("streak")} 连续签到：第 ${cap?.sign_progress ?? 0} 天`,
            `${icon("calendar")} 累计签到：${d?.cap_growth?.cur_total_sign_day ?? 0} 天`
        ];
        const apiGain = signTotal(d);

        if (cap?.sign_daily) {
            const sp = await this.capacity().catch(() => null);
            this.report([`${icon("sign")} 签到：今日已签过`].concat(dayLines), sp, apiGain || this.gain, !!apiGain);
            return;
        }

        const res = await this.userSign();
        if (res?.code === 0) {
            const reward = Number(res?.data?.sign_daily_reward) || 0;
            const after = await this.info().catch(() => null);
            const afterLines = after
                ? [`${icon("streak")} 连续签到：第 ${after?.cap_sign?.sign_progress ?? 0} 天`, `${icon("calendar")} 累计签到：${after?.cap_growth?.cur_total_sign_day ?? 0} 天`]
                : dayLines;
            //服务端没给累计值时，用本机记录累加，先记后报
            this.gain += reward;
            this.saveGain();
            const sp = await this.capacity().catch(() => null);
            const apiGain2 = signTotal(after);
            this.report([`${icon("done")} 签到成功`, `${icon("gift")} 本次奖励：+${size(reward)}`].concat(afterLines), sp, apiGain2 || this.gain, !!apiGain2);
            return;
        }

        const msg = `${res?.message || res?.msg || ""}`;
        if (res?.code === 44210 || msg.includes("已签到")) {
            const sp = await this.capacity().catch(() => null);
            this.report([`${icon("sign")} 签到：今日已签过`].concat(dayLines), sp, apiGain || this.gain, !!apiGain);
            return;
        }
        throw new Error(`签到没成功（${res?.code ?? "-"} ${res?.message || res?.msg || "没有返回内容"}），打开一次 App 重新抓凭证`);
    }

    //本机记录签到累计容量，服务端不给累计值时用它兜底
    saveGain() {
        try {
            this.raw.gain = this.gain;
            this.raw.gainDate = new Date().toISOString().slice(0, 10);
            $.setjson(ctx.saved, CkName);
        } catch (e) {
            debugLog("gain", `累计容量保存失败：${e?.message || e}`);
        }
    }

    //统一输出：账号 / 签到结果 / 签到累计 / 网盘容量，一个字段一行
    report(lines, sp, gain, fromAPI) {
        if (ctx.lines.length) emit("");
        emit(`${icon("account")} [${accountName(this)}]`);
        for (const line of [].concat(lines || [])) emit(line);
        if (gain) emit(`${icon("package")} 签到累计：+${size(gain)}${fromAPI ? "" : "（本机记录）"}`);
        if (sp) {
            emit(`${icon("disk")} 总容量：${size(sp.total)}`);
            if (sp.used) emit(`${icon("folder")} 已用：${size(sp.used)}`);
            if (sp.free) emit(`${icon("free")} 剩余：${size(sp.free)}`);
        } else {
            emit(`${icon("package")} 网盘容量：这次没读到，不影响签到`);
        }
    }
}

/* ------------------------------ 展示 ------------------------------ */

function emit(line) {
    const text = `${line}`.trim();
    if (!text) return;
    $.log(text);
    ctx.lines.push(text);
}

async function sendMsg(body) {
    if (!body) return;
    $.isNode() ? await notify.sendNotify($.name, body) : $.msg($.name, $.title || "", body);
}

function debugLog(tag, payload) {
    if (!ctx.debug) return;
    $.log(`\n-----------${tag}------------\n`);
    $.log(typeof payload === "string" ? payload : $.toStr(payload) || `debug error => ${payload}`);
    $.log(`\n-----------${tag}------------\n`);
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

async function saveCredential() {
    if (typeof $request !== "undefined" && $request.method === "OPTIONS") return;

    const header = lowerKeys(typeof $request !== "undefined" ? $request.headers : {});
    const url = typeof $request !== "undefined" ? $request.url || "" : "";
    const host = (url.match(/^https?:\/\/([^/?#]+)/) || [])[1] || "";
    const query = (url.split("?")[1] || "").split("&").filter(e => e && !e.startsWith("__t=") && !e.startsWith("sign_cyclic=")).join("&");
    if (!query) throw new Error("这次请求里没带凭证，换个签到页面再试一次");

    const kps = kpsOf(query);
    //按完整参数 → kps → 单账号兜底 的顺序认人，避免参数轮换后被记成新账号
    const old = ctx.saved.find(e => e.query === query)
        || (kps ? ctx.saved.find(e => kpsOf(e.query) === kps) : null)
        || (ctx.saved.length === 1 ? ctx.saved[0] : null);

    const ua = header["user-agent"] || "";
    //参数和 UA 都没变就不重复通知，免得每次打开 App 都弹一条
    if (old && old.ua === ua) {
        old.query = query;
        old.host = host || old.host || App.host;
        $.setjson(ctx.saved, CkName);
        $.log(`[${old.userName}] 凭证未变化，跳过重复通知`);
        return;
    }

    const isUpdate = !!old;
    const userName = old?.userName || `账号${ctx.saved.length + 1}`;
    const next = { query, ua, host: host || old?.host || App.host, userName };
    if (old) Object.assign(old, next);
    else ctx.saved.push(next);
    $.setjson(ctx.saved, CkName);

    const tip = [
        `${icon("account")} 账号：${accountName(next)}`,
        ctx.saved.length > 1 ? `${icon("summary")} 共 ${ctx.saved.length} 个账号` : "",
        `${icon("task")} 自动签到：${cronDesc()}`,
        `${icon("info")} 抓完可关「获取CK」`
    ].filter(Boolean).join("\n");
    $.msg("夸克网盘签到", isUpdate ? `${icon("success")} 凭证已更新` : `${icon("success")} 凭证已保存`, tip);
}

//把 cron 翻成人话：30 9 * * * → 每天 09:30
function cronDesc() {
    let cron = "";
    try { cron = String((typeof $argument !== "undefined" && $argument?.cron_time) || "").trim(); } catch (e) { cron = ""; }
    const p = cron.split(/\s+/);
    if (p.length === 5 && p[2] === "*" && p[3] === "*" && p[4] === "*" && /^\d+$/.test(p[0]) && /^\d+$/.test(p[1])) {
        return `每天 ${p[1].padStart(2, "0")}:${p[0].padStart(2, "0")}`;
    }
    return cron ? `按设定时间（${cron}）` : "每天 09:30";
}

/* ------------------------------ 工具 ------------------------------ */

function parseJson(text) {
    try { return JSON.parse(text); } catch (e) { return null; }
}

function lowerKeys(obj) {
    if (!obj) return {};
    return Object.keys(obj).reduce((acc, k) => (acc[k.toLowerCase()] = obj[k], acc), {});
}

//从参数串里取 kps（同一账号这个值稳定）
function kpsOf(query) {
    const m = String(query || "").match(/(?:^|&)kps=([^&]*)/);
    return m ? m[1] : "";
}

//账户标识：kps 尾段 4 位优先，无 kps 时兜底账号N
function accountName(user) {
    const kps = kpsOf(user.query);
    if (kps) return `KPS:${kps.slice(-4)}`;
    return user.userName || "账号1";
}

//同一账号的重复条目合并成一条，累计容量取较大值
function dedupeList(list) {
    const out = [];
    for (const item of list || []) {
        if (!item || typeof item !== "object") continue;
        if (!item.query) continue;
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

//服务端给的签到累计容量（字段名不固定，命中返回 0 表示用本机记录）
function signTotal(d) {
    if (!d || typeof d !== "object") return 0;
    const cands = [];
    const walk = (obj, depth) => {
        if (!obj || typeof obj !== "object" || depth > 3) return;
        for (const key of Object.keys(obj)) {
            const v = obj[key];
            if (v && typeof v === "object") { walk(v, depth + 1); continue; }
            const k = key.toLowerCase();
            if (/(sign|growth)/.test(k) && /(capacity|size|space|reward)/.test(k) && !/day|progress|target|daily/.test(k)) {
                const n = Number(v);
                if (n >= 1048576) cands.push(n);
            }
        }
    };
    walk(d, 0);
    return cands.length ? Math.max(...cands) : 0;
}

//字节转可读容量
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

//递归扫描返回体，按关键字认容量字段（夸克各接口字段名不统一）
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
        //外层是 capacity/size 这类对象时，里面的 total/used/free 也认
        if (!capKey && !(inCap && /^(total|used|use|free|remain|remaining|available|left)/.test(k))) continue;
        if (/(sign|reward|daily)/.test(k)) continue;
        if (/(total|quota|expand|sum)/.test(k)) out.total = out.total || n;
        else if (/(free|remain|available|left|surplus)/.test(k)) out.free = out.free || n;
        else if (/(use|usage)/.test(k)) out.used = out.used || n;
    }
    return out;
}

//合并多次扫描结果
function mergeCap(a, b) {
    return {
        total: a.total || b.total || 0,
        used: a.used || b.used || 0,
        free: a.free || b.free || 0
    };
}

/* ------------------------------ 启动 ------------------------------ */

(async () => {
    if (typeof $request !== "undefined") {
        await saveCredential();
        return;
    }
    if (!ctx.saved?.length) throw new Error("还没拿到凭证，先打开一次夸克网盘 App 进签到页");
    $.log(`\n[信息] 检测到 ${ctx.saved.length} 个账号\n`);
    ctx.users = ctx.saved.map((raw, i) => new UserInfo(raw, i + 1));
    await run(ctx.users);
})().catch(e => {
    $.logErr(e);
    const body = `${icon("error")} 这次没跑通：${e?.message || e}`;
    $.isNode() ? notify.sendNotify($.name, body) : $.msg($.name, `${icon("error")} 这次没跑通`, e?.message || e);
}).finally(async () => {
    $.done({ ok: 1 });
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
