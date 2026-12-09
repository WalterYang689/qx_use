/**
 * 灰太狼霸王餐（鸿食灰太狼）每日签到
 * 作者：HiYoung
 * 接口：https://app.szhsbwc.top/admin.php/api
 *
 * 两种运行方式：
 *   1) 抓 token：App 内打开「我的」页，命中 User/index 时把请求头 token 存到本机
 *   2) 定时签到：查 User/sign_log，今天没签到就 POST User/user_sign
 *
 * 注意：该站点请求体与响应体都是 base64(JSON)，这里自己编解码，不依赖运行环境
 */

const API = "https://app.szhsbwc.top/admin.php/api";
const STORE_KEY = "hshtl_token";
const NAME = "灰太狼霸王餐";
const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Html5Plus/1.0 (Immersed/20) uni-app";

/* ---------------- base64 ---------------- */

const B64C = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toBytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff) {
      const c2 = str.charCodeAt(++i);
      c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return out;
}

function fromBytes(bytes) {
  let s = "";
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i++];
    if (b < 0x80) {
      s += String.fromCharCode(b);
    } else if (b < 0xe0) {
      s += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if (b < 0xf0) {
      s += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    } else {
      let cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
      cp -= 0x10000;
      s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return s;
}

function b64encode(str) {
  const bytes = toBytes(str);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : -1;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : -1;
    out += B64C[b0 >> 2];
    out += B64C[((b0 & 0x03) << 4) | (b1 >= 0 ? b1 >> 4 : 0)];
    out += b1 >= 0 ? B64C[((b1 & 0x0f) << 2) | (b2 >= 0 ? b2 >> 6 : 0)] : "=";
    out += b2 >= 0 ? B64C[b2 & 0x3f] : "=";
  }
  return out;
}

function b64decode(str) {
  const s = String(str).replace(/[^A-Za-z0-9+/=]/g, "");
  const bytes = [];
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "=") break;
    const v = B64C.indexOf(ch);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buf >> bits) & 0xff);
    }
  }
  return fromBytes(bytes);
}

/* ---------------- 工具 ---------------- */

function getHeader(headers, name) {
  if (!headers) return "";
  const want = name.toLowerCase();
  for (const k in headers) {
    if (k.toLowerCase() === want) return headers[k];
  }
  return "";
}

function parseBody(text) {
  if (!text) return {};
  const t = String(text).trim();
  if (t.charAt(0) === "{") {
    try {
      return JSON.parse(t);
    } catch (e) {
      /* 继续按 base64 试 */
    }
  }
  try {
    return JSON.parse(b64decode(t));
  } catch (e) {
    return { code: -1, msg: "响应解析失败" };
  }
}

function msgOf(r) {
  if (!r) return "无响应";
  if (r.msg) return r.msg;
  if (r.error) return r.error;
  return "未知错误";
}

function pad(n) {
  return n < 10 ? "0" + n : String(n);
}

function yearMonth() {
  const d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1);
}

function notify(subtitle, body) {
  $notification.post(NAME, subtitle, body);
  $done();
}

function request(method, path, body, token, cb) {
  const opt = {
    url: API + path,
    headers: {
      "content-type": "application/json; charset=utf-8",
      accept: "*/*",
      "accept-language": "zh-CN,zh-Hans;q=0.9",
      "device-type": "Ios",
      "platform-type": "app",
      "user-agent": UA,
      token: token,
    },
    timeout: 20,
  };
  if (method === "POST") opt.body = b64encode(JSON.stringify(body || {}));
  const fn = method === "GET" ? $httpClient.get : $httpClient.post;
  fn(opt, function (err, resp, data) {
    if (err) {
      cb({ code: -1, msg: String(err) });
      return;
    }
    cb(parseBody(data));
  });
}

/* ---------------- 入口 ---------------- */

if (typeof $request !== "undefined") {
  captureToken();
} else {
  checkin();
}

function captureToken() {
  const token = getHeader($request && $request.headers, "token");
  if (!token) {
    notify("未抓到 token", "请在 App 内打开一次「我的」页面");
    return;
  }
  const old = $persistentStore.read(STORE_KEY);
  $persistentStore.write(token, STORE_KEY);
  if (old === token) {
    $done();
    return;
  }
  notify("更新token成功", "已存本机，可以把「获取CK」关掉了");
}

function checkin() {
  const token = $persistentStore.read(STORE_KEY);
  if (!token) {
    notify("未获取 token", "先打开「获取CK」，进 App 的「我的」页面抓一次");
    return;
  }

  request("GET", "/User/sign_log?yearmonth=" + yearMonth(), null, token, function (r) {
    if (!r || r.code !== 200) {
      notify("查询签到状态失败", msgOf(r));
      return;
    }
    const d = r.data || {};
    if (String(d.today) === "1") {
      summary(token, "今日已签到", d.signnum);
      return;
    }
    request("POST", "/User/user_sign", { type: 1 }, token, function (r2) {
      if (!r2 || r2.code !== 200) {
        const m = msgOf(r2);
        if (m.indexOf("已签到") >= 0) {
          summary(token, "今日已签到", d.signnum);
          return;
        }
        summary(token, "签到失败", d.signnum, m);
        return;
      }
      const d2 = r2.data || {};
      summary(token, "签到成功", d2.mum || d.signnum);
    });
  });
}

/* ---------------- 账户信息 ---------------- */

function money(v) {
  const n = Number(v);
  return isNaN(n) ? String(v == null ? "0.00" : v) : n.toFixed(2);
}

function fmtTime(ts) {
  const sec = Number(ts);
  if (!sec) return "";
  const d = new Date(sec * 1000);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function vipText(info) {
  let left = "";
  if (info.expire_time) {
    const days = Math.ceil((Number(info.expire_time) * 1000 - Date.now()) / 86400000);
    left = days > 0 ? "剩 " + days + " 天" : "已过期";
  }
  const raw = info.expire_date || "";
  const date = raw ? raw.split(" ")[0] : fmtTime(info.expire_time);
  if (!left && !date) return "";
  if (!left) return "VIP " + date + " 到期";
  return "VIP " + left + (date ? "，" + date + " 到期" : "");
}

function summary(token, title, signnum, err) {
  request("GET", "/User/index", null, token, function (u) {
    const info = u && u.code === 200 && u.data ? u.data : {};
    request("POST", "/User/get_total", {}, token, function (t) {
      const tot = t && t.code === 200 && t.data ? t.data : {};
      const lines = [];
      if (err) lines.push("原因：" + err);
      if (signnum) lines.push("连续签到 " + signnum + " 天");
      const vip = vipText(info);
      if (vip) lines.push(vip);
      lines.push("余额 " + money(info.balance) + "（可提现）");
      lines.push(
        "累计收益 " + money(tot.total_profit != null ? tot.total_profit : info.profit) + "，红包 " + (tot.red_num != null ? tot.red_num : 0) + " 个"
      );
      const commission = Number(info.profit);
      if (!isNaN(commission) && commission > 0) lines.push("佣金 " + money(commission));
      notify(title, lines.join("\n"));
    });
  });
}