/*
晓晓优选签到
作者：@WalterYang
更新时间：2026-12-12

更新内容
2026-12-12 09:02  错误与无凭证通知接入 sendNotify，账号间加串行间隔，空凭证过滤，调试变量名修正
2026-12-12 03:27  通知图标统一走调色板，凭证提示逐行展示
2026-12-11 16:48  接管脚本并加能量宝箱；支持多账号，任务串行执行
2026-12-05 21:23  接入插件，脚本改走本仓库 raw 直链

使用说明：打开 App 进「我的」页面，凭证自动存 xxyx_data，随后可关闭「获取CK」
参考：@Sliverkiss https://gist.github.com/Sliverkiss/991a81be1fc8cf2a1937432be68f5521
*/
const $ = new Env("晓晓优选签到");
const notify = $.isNode() ? require("./sendNotify") : "";
const CkName = "xxyx_data";

/* ------------------------------ 常量 ------------------------------ */

const App = {
    baseUrl: "https://xxyx-client-api.xiaoxiaoyouxuan.com",
    ua: "XiaoXiaoYouXuan/30710 CFNetwork/3896.200.61 Darwin/27.2.0"
};

//接口路径集中管理
const Api = {
    panel: "/client/energy/mall/v2/info",
    energy: "/client/energy/mall/getUserEnergy",
    userInfo: "/my",
    signIn: "/client/energy/mall/v2/signIn",
    taskList: "/client/energy/mall/getTaskList",
    completeTask: taskId => `/client/energy/mall/completeTask/${taskId}`
};

//任务串行执行时的随机间隔（毫秒）
const TaskGap = { min: 2000, max: 5000 };

/* ------------------------------ 运行态 ------------------------------ */

const ctx = {
    users: [],
    lines: [],
    success: 0,
    saved: dedupeById(parseJson($.isNode() ? process.env[CkName] : $.getdata(CkName)) || []),
    debug: `${($.isNode() ? process.env.IS_DEBUG : $.getdata("is_debug")) || "false"}` === "true"
};

/* ------------------------------ 主流程 ------------------------------ */

async function run(users) {
    for (const user of users) {
        try {
            await user.run();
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
        this.token = raw.token || raw;
        this.userId = raw.userId || "";
        this.mobile = raw.mobile || "";
        this.userName = raw.userName || "";
        this.ckStatus = true;
    }

    get headers() {
        return {
            "xx-platform": "ios",
            "xx-version": "30710",
            "xx-device-manufacture": "Apple",
            "user-agent": App.ua,
            "xx-token": this.token,
            "content-type": "application/json;charset=utf-8",
            "xx-time": `${Date.now()}`
        };
    }

    async call({ path, method = "GET", body }) {
        const opt = {
            url: path.startsWith("/") ? App.baseUrl + path : path,
            method,
            headers: this.headers,
            timeout: 10000
        };
        if (body !== undefined) opt.body = typeof body === "string" ? body : $.toStr(body);

        let resp;
        try {
            resp = method.toUpperCase() === "POST" ? await $.http.post(opt) : await $.http.get(opt);
        } catch (e) {
            this.ckStatus = false;
            throw new Error(`${e}`);
        }
        const res = parseJson(resp?.body) || resp?.body;
        debugLog(path.split("?")[0].split("/").pop(), res);
        if (!res || typeof res !== "object") throw new Error("接口没有返回内容，稍后再试");
        if (Number(res.code) === 401) {
            this.ckStatus = false;
            throw new Error(res.msg || "登录状态已失效，重新抓一次凭证");
        }
        return res;
    }

    async getInfo() {
        const res = await this.call({ path: Api.panel });
        if (Number(res.code) !== 200 || !res.data) throw new Error(res.msg || "签到面板没查到，稍后再试");
        return res.data;
    }

    async getEnergy() {
        const res = await this.call({ path: Api.energy });
        if (Number(res.code) !== 200) throw new Error(res.msg || "能量没查到，稍后再试");
        return Number(res?.data?.energy) || 0;
    }

    async getUserInfo() {
        const res = await this.call({ path: Api.userInfo });
        return res?.data || {};
    }

    //每日签到（v2，返回里带宝箱 box）
    async signIn() {
        const res = await this.call({ path: Api.signIn, method: "POST", body: {} });
        if (Number(res.code) !== 200 || !res.data) throw new Error(res.msg || "签到没成功，稍后再试");
        return res.data;
    }

    async getTaskList() {
        const res = await this.call({ path: Api.taskList });
        return Array.isArray(res?.data) ? res.data : [];
    }

    async completeTask(taskId) {
        const res = await this.call({ path: Api.completeTask(taskId), method: "POST", body: { taskId, platform: "ios" } });
        return Number(res?.code) === 200;
    }

    //完整流程：签到 → 宝箱 → 任务 → 汇总
    async run() {
        const energyBefore = await this.getEnergy();
        let panel = await this.getInfo();
        let today = (panel.calendars || []).find(e => Number(e.isToday) === 1) || {};
        let sign = null;
        let signLines = [];

        if (Number(panel.todaySignIn) === 1) {
            signLines = [`${icon("sign")} 签到：今日已签过`];
        } else {
            sign = await this.signIn();
            const base = Number(sign.baseEnergy) || 0;
            const extra = Number(sign.milestoneEnergy) || 0;
            signLines = [`${icon("done")} 签到成功：+${sign.totalEnergy ?? base + extra} 克能量`];
            if (extra > 0) signLines.push(`${icon("gift")} 里程碑加成：+${extra} 克（基础 ${base} 克）`);
            //签到完再拿一次面板，宝箱状态以后端为准
            panel = await this.getInfo();
            today = (panel.calendars || []).find(e => Number(e.isToday) === 1) || today;
        }

        const boxLine = this.dealBox(sign, panel, today);
        const taskLines = await this.doTask();

        const energyAfter = await this.getEnergy();
        const userInfo = await this.getUserInfo();
        const nick = userInfo?.nick?.trim() || this.userName;
        const tagUser = { userName: nick, mobile: this.mobile || userInfo?.mobile || "", userId: this.userId };
        const taskDesc = taskLines.desc;
        const days = panel.continuousDays ?? sign?.continuousDays ?? 0;
        const lines = [
            `${icon("energy")} 能量：${energyAfter} 克（本次 +${energyAfter - energyBefore}）`,
            ...signLines,
            ...this.accountLines(userInfo, days),
            boxLine,
            taskDesc ? `${icon("task")} 任务：${taskDesc}` : ""
        ].filter(Boolean);
        if (ctx.lines.length) emit("");
        emit(`${icon("account")} [${accountName(tagUser)}]`);
        for (const line of lines) emit(line);
        if (!this.ckStatus) throw new Error("凭证已失效，重新抓一次");
    }

    //做任务（分享 / 观看视频），已完成的不再执行，全部串行
    async doTask() {
        const lines = [];
        const tasks = await this.getTaskList();
        let autoTotal = 0, autoDone = 0;
        //串行执行：所有待执行次数先算出来，用来判断最后一次不用再等
        let callsLeft = tasks.reduce((n, t) => {
            if (![2, 3].includes(Number(t.taskType)) || Number(t.isCompleted) === 1) return n;
            const left = Number(t.dailyCount || 0) - Number(t.completedTimes || 0);
            return n + (left > 0 ? left : 0);
        }, 0);

        log(`\n[任务] 共 ${tasks.length} 个任务`);
        for (const task of tasks) {
            const type = Number(task.taskType);
            const name = task.taskName;
            const done = Number(task.completedTimes || 0);
            const total = Number(task.dailyCount || 0);

            if (type === 1) {
                log(`[任务] ${name}：签到已在第一步处理，跳过`);
                continue;
            }
            //邀请、下单这类脚本做不了
            if (![2, 3].includes(type)) {
                log(`[任务] ${name}：需要手动完成，跳过`);
                continue;
            }
            autoTotal++;
            if (Number(task.isCompleted) === 1 || (total > 0 && done >= total)) {
                log(`[任务] ${name}：今天已完成（${done}/${total}），跳过`);
                autoDone++;
                continue;
            }

            const remain = total - done;
            log(`[任务] ${name}：进度 ${done}/${total}，还差 ${remain} 次`);
            let ok = 0;
            for (let i = 0; i < remain; i++) {
                const success = await this.completeTask(task.taskId);
                if (success) ok++;
                callsLeft--;
                log(`[任务] ${name} 第 ${i + 1}/${remain} 次：${success ? "成功" : "失败"}`);
                if (callsLeft > 0) {
                    const gap = TaskGap.min + Math.floor(Math.random() * (TaskGap.max - TaskGap.min + 1));
                    log(`[任务] 串行等待 ${(gap / 1000).toFixed(1)} 秒`);
                    await $.wait(gap);
                }
            }
            lines.push(`${name} ${done + ok}/${total}`);
        }

        const desc = lines.length
            ? lines.join("、")
            : (autoTotal > 0 && autoDone === autoTotal ? "已全部完成" : "");
        return { desc };
    }

    //账户概览（/my 与签到面板里的字段）
    accountLines(userInfo, days) {
        const lines = [];
        const score = userInfo?.availableScore;
        const cash = userInfo?.totalCashBackAmount;
        const orders = userInfo?.orderNum;
        if (score !== undefined && score !== null && score !== "") lines.push(`${icon("cash")} 可提现积分：${score}`);
        if (Number(cash) > 0) lines.push(`${icon("money")} 累计返现：${cash} 元`);
        if (Number(orders) > 0) lines.push(`${icon("package")} 累计订单：${orders} 单`);
        if (Number(days) > 0) lines.push(`${icon("streak")} 签到天数：${days} 天`);
        return lines;
    }

    //能量宝箱：满签第 7 天，开箱结果由签到接口的 box 字段返回
    dealBox(sign, panel, today) {
        const box = sign?.box;
        if (box && (typeof box !== "object" || Object.keys(box).length)) {
            return `${icon("box")} 宝箱：开启成功，${this.parseBox(box)}`;
        }
        if (Number(panel.boxObtained) === 1) return `${icon("box")} 宝箱：今天已开过`;
        if (Number(today.isBoxDay) === 1) {
            const why = Number(panel.hasBrokenStreak) === 1 ? "本轮连签中断，没满 7 天" : "签到接口没返回开箱结果，去 App「签到」页点一下宝箱";
            return `${icon("box")} 宝箱：今天是宝箱日，没开出奖励（${why}）`;
        }
        const day = Number(panel.currentDayIndex) || 0;
        return `${icon("box")} 宝箱：本轮第 ${day % 7 || 7}/7 天，满签第 7 天开`;
    }

    //把 box 里的奖励翻成一句话
    parseBox(box) {
        if (typeof box !== "object") return `${box}`;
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

/* ------------------------------ 展示 ------------------------------ */

function log(text) {
    $.log(text);
}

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
    const body = parseJson(typeof $response !== "undefined" ? $response?.body : "") || {};
    if (!body?.data?.mobile) throw new Error("不在「我的」页面，这次没拿到凭证");
    if (!header["xx-token"]) throw new Error("没拿到凭证，确认 MITM 已开启");

    const uid = String(body?.data?.identityId || "");
    const byId = ctx.saved.find(e => String(e.userId || "") === uid);
    const old = byId || (ctx.saved.length === 1 ? ctx.saved[0] : null);
    const isUpdate = !!old;

    //服务端不下发昵称，占位名不入库，标识由手机号/UID 兜底
    const next = {
        userId: body?.data?.identityId || "",
        token: header["xx-token"],
        mobile: body?.data?.mobile || "",
        userName: ""
    };

    if (old) Object.assign(old, next);
    else ctx.saved.push(next);
    $.setjson(ctx.saved, CkName);

    const tip = [
        `${icon("account")} 账号：${accountName(next)}`,
        ctx.saved.length > 1 ? `${icon("summary")} 共 ${ctx.saved.length} 个账号` : "",
        `${icon("info")} 抓完可关「获取CK」`
    ].filter(Boolean).join("\n");
    $.msg($.name, isUpdate ? `${icon("success")} 凭证已更新` : `${icon("success")} 凭证已保存`, tip);
}

/* ------------------------------ 工具 ------------------------------ */

//账户标识：手机号(脱敏) → 昵称/username → UID(前后截取脱敏)，任一非空即用；都没有才兜底账号N
function accountName(user) {
    const phone = maskPhone(user.mobile);
    if (phone) return phone;
    if (user.userName && !/^账号\d+$/.test(user.userName)) return user.userName;
    if (user.userId) return maskUid(user.userId);
    return user.userName || `账号${user.index || 1}`;
}

function maskPhone(phone) {
    const s = String(phone || "");
    if (/^\d{11}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
    return s;
}

//UID 脱敏：前 4 位 + **** + 后 4 位
function maskUid(uid) {
    const s = String(uid || "");
    if (s.length <= 8) return s;
    return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

//同一账号合并成一条：过滤无凭证脏记录，userId 空值归一，占位名视为空
function dedupeById(list) {
    const out = [];
    for (const item of list || []) {
        if (!item || typeof item !== "object") continue;
        if (!item.token) continue;
        const uid = String(item.userId || "");
        const hit = out.findIndex(e => String(e.userId || "") === uid);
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

function lowerKeys(obj) {
    if (!obj) return {};
    return Object.keys(obj).reduce((acc, k) => (acc[k.toLowerCase()] = obj[k], acc), {});
}

/* ------------------------------ 启动 ------------------------------ */

(async () => {
    if (typeof $request !== "undefined") {
        await saveCredential();
        return;
    }
    if (!ctx.saved?.length) throw new Error("还没拿到凭证，打开 App 进「我的」页面抓一次");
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
