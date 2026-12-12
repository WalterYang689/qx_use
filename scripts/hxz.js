/*
花小猪打车签到
作者：@WalterYang
更新时间：2026-12-12

更新内容
2026-12-12  上线：每日签到，查询花花币余额；凭证按 uid 映射存储，uid 作键、token 及附带参数作值

使用说明：打开花小猪 App 进「会员中心 / 签到」页，凭证自动存 hxz_data，随后可关闭「获取CK」
*/
const $ = new Env("花小猪打车签到");
const notify = $.isNode() ? require("./sendNotify") : "";
const CkName = "hxz_data";

/* ------------------------------ 常量 ------------------------------ */

const App = {
    baseUrl: "https://dop.hongyibo.com.cn",
    ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.81(0x1800512a) NetType/4G Language/zh_CN miniProgram/wxd98a20e429ce834b",
    referer: "https://prod.huaxz.cn/"
};

//接口路径集中管理
const Api = {
    list: "/growth-member/api/activity_center/list",
    execute: "/growth-member/api/activity_center/sign/execute",
    userIndex: "/gt-maw/psg_biz_member_center/open/v1/user_index"
};

/* ------------------------------ 运行态 ------------------------------ */

const ctx = {
    users: [],
    lines: [],
    success: 0,
    saved: loadStore(),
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

class User {
    constructor(key, raw, index) {
        this.index = index;
        this.uid = key || "";
        this.token = raw.token || "";
        this.openId = raw.openId || "";
        this.xpsid = raw.xpsid || "";
        this.xoid = raw.xoid || "";
        this.dchn = raw.dchn || "P8Db3nx";
        this.xenv = raw.xenv || "kfwxmp";
        this.xpsid_root = raw.xpsid_root || "";
        this.xpsid_from = raw.xpsid_from || "";
        this.city_id = raw.city_id || 250;
        this.lng = raw.lng || "";
        this.lat = raw.lat || "";
        this.ckStatus = true;
    }

    get headers() {
        return {
            "user-agent": App.ua,
            "referer": App.referer,
            "origin": App.referer.replace(/\/$/, ""),
            "content-type": "application/json;charset=utf-8",
            "accept": "application/json, text/plain, */*"
        };
    }

    //GET 查询参数（与抓包保持一致）
    queryParams() {
        return {
            prod_key: "kf-vip-level",
            xpsid: this.xpsid,
            dchn: this.dchn,
            xoid: this.xoid,
            xenv: this.xenv,
            xspm_from: "none.none.none.none",
            xpsid_root: this.xpsid_root,
            xpsid_from: this.xpsid_from,
            xpsid_share: "",
            nginx_cors: "false",
            env_scene: "mini",
            token: this.token,
            city_id: this.city_id,
            lng: this.lng,
            lat: this.lat,
            client_type: 2,
            activity_name: "sign_info"
        };
    }

    //POST 公共参数，extra 为各接口专属字段
    bodyParams(extra = {}) {
        const envInner = JSON.stringify({
            dchn: this.dchn,
            newTicket: this.token,
            userAgent: App.ua,
            fromChannel: "2",
            newAppid: "130006",
            openId: this.openId,
            openIdType: "1",
            isHitButton: false,
            isOpenWeb: true,
            timeCost: 1
        });
        return Object.assign({
            xbiz: "",
            prod_key: "kf-vip-level",
            xpsid: this.xpsid,
            dchn: this.dchn,
            xoid: this.xoid,
            xenv: this.xenv,
            xspm_from: "none.none.none.none",
            xpsid_root: this.xpsid_root,
            xpsid_from: this.xpsid_from,
            xpsid_share: "",
            nginx_cors: false,
            env_scene: "mini",
            token: this.token,
            city_id: this.city_id,
            lng: this.lng,
            lat: this.lat,
            client_type: 2
        }, extra, { env: envInner });
    }

    async call({ path, method = "GET", body }) {
        const opt = {
            url: App.baseUrl + path,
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
        const res = parseResp(resp?.body) || resp?.body;
        debugLog(path.split("?")[0].split("/").pop(), res);
        if (!res || typeof res !== "object") throw new Error("接口没有返回内容，稍后再试");
        if (Number(res.errno) === 20001) {
            this.ckStatus = false;
            throw new Error(res.errmsg || "登录状态已失效，重新抓一次凭证");
        }
        return res;
    }

    //查询签到活动与今日状态
    async getList() {
        const query = $.queryStr(this.queryParams());
        const res = await this.call({ path: `${Api.list}?${query}`, method: "GET" });
        const act = res?.data?.sign_info?.sign_detail?.sign_activity;
        if (!act) throw new Error(res?.errmsg || "签到信息没查到，稍后再试");
        return act;
    }

    //执行签到，返回奖励列表
    async sign(act) {
        const body = this.bodyParams({
            activity_id: act.activity_id,
            turn_id: act.activity_turn_id || 1,
            grid_id: 1
        });
        const res = await this.call({ path: Api.execute, method: "POST", body });
        if (Number(res.errno) !== 0) throw new Error(res?.errmsg || "签到没成功，稍后再试");
        return Array.isArray(res?.data?.sign_reward) ? res.data.sign_reward : [];
    }

    //查询花花币余额
    async getBalance() {
        const body = this.bodyParams({ app_version: "", is_onload: 0, access_key_id: 28 });
        const res = await this.call({ path: Api.userIndex, method: "POST", body });
        return Number(res?.data?.coin_num) || 0;
    }

    //完整流程：查状态 → 签到 → 查余额
    async run() {
        const act = await this.getList();
        const statuses = act.sign_status || [];
        const today = statuses[(act.current_track || 1) - 1] || statuses[0] || {};
        const signed = [1, 3].includes(Number(today.sign_current_status));

        const lines = [];
        let reward = 0;
        if (signed) {
            lines.push(`${icon("sign")} 签到：今日已签过`);
        } else {
            const rewards = await this.sign(act);
            reward = rewards.reduce((n, r) => n + (Number(r?.reward_info?.amount) || 0), 0);
            lines.push(`${icon("done")} 签到成功：+${reward} 花花币`);
        }

        const balance = await this.getBalance();
        lines.push(`${icon("coin")} 花花币余额：${balance}`);

        if (ctx.lines.length) emit("");
        emit(`${icon("account")} [${accountName(this)}]`);
        for (const line of lines) emit(line);
        if (!this.ckStatus) throw new Error("凭证已失效，重新抓一次");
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
    vip: "👑",
    expire: "⏳",
    status: "📅",
    tip: "💡",
    key: "🔑",
    result: "🎯"
};

function icon(name) {
    return ICON[`${name}`] || ICON.info;
}
/* --- 通知图标 end --- */

/* ------------------------------ 抓凭证 ------------------------------ */

async function saveCredential() {
    if (typeof $request !== "undefined" && $request.method === "OPTIONS") return;

    const url = typeof $request !== "undefined" ? $request.url : "";
    const q = parseQuery(url);
    const rawBody = typeof $request !== "undefined" ? ($request.body || "") : "";
    const bodyObj = parseResp(rawBody) || {};
    const respObj = parseResp(typeof $response !== "undefined" ? ($response.body || "") : "") || {};
    const respData = respObj?.data && typeof respObj.data === "object" ? respObj.data : respObj;

    const token = decodeOnce(q.token || bodyObj.token || respObj.ticket || respObj.token || "");
    if (!token) throw new Error("没拿到凭证，确认 MITM 已开启并重进签到页");

    const uid = respData?.uid || "";
    const entry = {
        token,
        openId: (parseJson(bodyObj.env) || {}).openId || "",
        xpsid: q.xpsid || bodyObj.xpsid || "",
        xoid: q.xoid || bodyObj.xoid || "",
        dchn: q.dchn || bodyObj.dchn || "P8Db3nx",
        xenv: q.xenv || bodyObj.xenv || "kfwxmp",
        xpsid_root: q.xpsid_root || bodyObj.xpsid_root || "",
        xpsid_from: q.xpsid_from || bodyObj.xpsid_from || "",
        city_id: q.city_id || bodyObj.city_id || 250,
        lng: q.lng || bodyObj.lng || "",
        lat: q.lat || bodyObj.lat || ""
    };

    //定位已有记录：uid 优先，token 兜底；匹配不上才新增
    let key = uid ? Object.keys(ctx.saved).find(k => k === uid) : null;
    if (!key) key = Object.keys(ctx.saved).find(k => ctx.saved[k]?.token === token);
    const isUpdate = !!key;

    if (uid) {
        const old = (key && ctx.saved[key]) || {};
        ctx.saved[uid] = mergeEntry(old, entry);
        if (key && key !== uid) delete ctx.saved[key];
    } else {
        if (!key) key = `token:${token}`;
        ctx.saved[key] = mergeEntry(ctx.saved[key] || {}, entry);
    }
    $.setjson(ctx.saved, CkName);

    const displayUid = uid || (key && !String(key).startsWith("token:") ? key : "");
    const tip = [
        `${icon("account")} 账号：${displayUid ? maskUid(displayUid) : "账号1"}`,
        Object.keys(ctx.saved).length > 1 ? `${icon("summary")} 共 ${Object.keys(ctx.saved).length} 个账号` : "",
        `${icon("info")} 抓完可关「获取CK」`
    ].filter(Boolean).join("\n");
    $.msg($.name, isUpdate ? `${icon("success")} 凭证已更新` : `${icon("success")} 凭证已保存`, tip);
}

/* ------------------------------ 工具 ------------------------------ */

function accountName(user) {
    if (user.uid && !String(user.uid).startsWith("token:")) return maskUid(user.uid);
    return `账号${user.index || 1}`;
}

//UID 脱敏：前 4 位 + **** + 后 4 位
function maskUid(uid) {
    const s = String(uid || "");
    if (s.length <= 8) return s;
    return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

//读取凭证：对象映射 { uid: { token, ... } }；兼容旧版数组格式
function loadStore() {
    const parsed = parseJson($.isNode() ? process.env[CkName] : $.getdata(CkName)) || {};
    if (Array.isArray(parsed)) {
        const obj = {};
        for (const item of parsed) {
            if (!item || !item.token) continue;
            obj[item.uid || `token:${item.token}`] = item;
        }
        return obj;
    }
    return parsed && typeof parsed === "object" ? parsed : {};
}

//合并凭证：空值不覆盖已有内容
function mergeEntry(old, entry) {
    const out = { ...old };
    for (const k of Object.keys(entry)) {
        if (entry[k] !== "" && entry[k] != null) out[k] = entry[k];
        else if (!out[k]) out[k] = entry[k];
    }
    return out;
}

function parseJson(text) {
    try { return JSON.parse(text); } catch (e) { return null; }
}

function parseQuery(url) {
    const out = {};
    if (!url) return out;
    const qs = url.split("?")[1] || "";
    for (const pair of qs.split("&")) {
        if (!pair) continue;
        const idx = pair.indexOf("=");
        const k = idx > -1 ? pair.slice(0, idx) : pair;
        const v = idx > -1 ? pair.slice(idx + 1) : "";
        out[decodeOnce(k)] = decodeOnce(v);
    }
    return out;
}

function decodeOnce(s) {
    const str = `${s || ""}`;
    if (!str.includes("%")) return str;
    try { return decodeURIComponent(str); } catch (e) { return str; }
}

//响应可能是明文 JSON，也可能是 base64 包裹的 JSON，两种都兼容
function parseResp(text) {
    if (!text) return null;
    const t = String(text).trim();
    try { return JSON.parse(t); } catch (e) {}
    if (/^[A-Za-z0-9+/=\r\n]+$/.test(t)) {
        try { return JSON.parse(utf8Decode(base64Dec(t))); } catch (e) {}
    }
    return null;
}

function base64Dec(str) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const clean = str.replace(/[^A-Za-z0-9+/]/g, "");
    const bytes = [];
    let val = 0, bits = 0;
    for (const c of clean) {
        val = (val << 6) | chars.indexOf(c);
        bits += 6;
        if (bits >= 8) { bytes.push((val >>> (bits - 8)) & 255); bits -= 8; }
    }
    return bytes;
}

function utf8Decode(bytes) {
    let out = "", i = 0;
    while (i < bytes.length) {
        const b = bytes[i];
        if (b < 0x80) { out += String.fromCharCode(b); i++; }
        else if (b < 0xE0) { out += String.fromCharCode(((b & 31) << 6) | (bytes[i + 1] & 63)); i += 2; }
        else if (b < 0xF0) { out += String.fromCharCode(((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 3; }
        else { i++; }
    }
    return out;
}

/* ------------------------------ 启动 ------------------------------ */

(async () => {
    if (typeof $request !== "undefined") {
        await saveCredential();
        return;
    }
    const keys = Object.keys(ctx.saved);
    if (!keys.length) throw new Error("还没拿到凭证，打开花小猪进会员中心/签到页抓一次");
    $.log(`\n[信息] 检测到 ${keys.length} 个账号\n`);
    ctx.users = keys.map((k, i) => new User(k, ctx.saved[k], i + 1));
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
