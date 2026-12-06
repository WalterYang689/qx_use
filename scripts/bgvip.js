/**
 * bgvip 抓 CK + 每日查询 VIP 等级
 * 自维护脚本，仅适配 Loon
 */

const CONFIG = {
  name: 'bgvip',

  // 查询接口
  apiUrl: 'https://appapi.gm816.com:8443/v1/user/overview/userinfo',
  // 抓 CK 时命中的正则（接口本身）
  captureUrl: /^https:\/\/appapi\.gm816\.com:8443\/v1\/user\/overview\/userinfo/,

  // 本地存储
  storeToken: 'bgvip_token',
  storeKeyName: 'bgvip_token_key',

  // 返回判断：成功 code 为 "00000"
  okCode: '00000',
};

// 抓 CK 时按这些名字找登录态，大小写不敏感，第一个命中即用
const TOKEN_HEADERS = [
  'token',
  'authorization',
  'x-token',
  'access-token',
  'accesstoken',
  'x-access-token',
  'auth',
];

// ---------------------------------------------------------------- 基础
const isRequest = typeof $request !== 'undefined';

function log(msg) {
  if (typeof $loon !== 'undefined') console.log(`[${CONFIG.name}] ${msg}`);
}

function read(key) {
  try {
    return $persistentStore.read(key);
  } catch (e) {
    return null;
  }
}

function write(key, val) {
  try {
    return $persistentStore.write(String(val), key);
  } catch (e) {
    return false;
  }
}

function notify(title, subtitle, body, opts) {
  try {
    if (opts) $notification.post(title, subtitle, body, opts);
    else $notification.post(title, subtitle, body);
  } catch (e) {
    log(`通知失败：${e}`);
  }
}

function done() {
  if (typeof $done === 'function') $done({});
}

function http(opts) {
  return new Promise((resolve, reject) => {
    $httpClient.get(opts, (err, resp, data) => {
      if (err) return reject(new Error(String(err)));
      resolve({ status: resp.status || resp.statusCode, body: data });
    });
  });
}

function pick(obj, path) {
  let cur = obj;
  const keys = path.split('.');
  for (let i = 0; i < keys.length; i += 1) {
    if (cur == null) return undefined;
    cur = cur[keys[i]];
  }
  return cur;
}

// ---------------------------------------------------------------- 抓 CK
function capture() {
  const url = ($request && $request.url) || '';
  if (!CONFIG.captureUrl.test(url)) return done();

  const headers = $request.headers || {};
  const names = Object.keys(headers);
  let keyName = null;
  for (let i = 0; i < TOKEN_HEADERS.length; i += 1) {
    const hit = names.find((n) => n.toLowerCase() === TOKEN_HEADERS[i]);
    if (hit) {
      keyName = hit;
      break;
    }
  }

  if (!keyName) {
    notify(CONFIG.name, 'CK 抓取失败', `没认出登录态字段，实际头：${names.join(', ').slice(0, 120)}`);
    log(`headers: ${names.join(',')}`);
    return done();
  }

  const token = headers[keyName];
  if (!token) return done();

  if (read(CONFIG.storeToken) === token && read(CONFIG.storeKeyName) === keyName) {
    log('登录态未变化');
    return done();
  }
  write(CONFIG.storeToken, token);
  write(CONFIG.storeKeyName, keyName);
  notify(CONFIG.name, 'CK 获取成功', `字段 ${keyName} 已写入本地存储`, {
    'update-pasteboard': token,
  });
  done();
}

// ---------------------------------------------------------------- 查询
async function query() {
  const token = read(CONFIG.storeToken);
  const keyName = read(CONFIG.storeKeyName) || 'token';
  if (!token) {
    notify(CONFIG.name, '查询失败', '没有 CK，先开「获取CK」进 App 抓一次');
    return done();
  }

  const headers = {};
  headers[keyName] = token;
  headers.Accept = 'application/json';

  let res;
  try {
    res = await http({ url: CONFIG.apiUrl, headers });
  } catch (e) {
    notify(CONFIG.name, '请求异常', String(e.message || e));
    return done();
  }

  let data;
  try {
    data = JSON.parse(res.body);
  } catch (e) {
    notify(CONFIG.name, '解析异常', `返回不是 JSON（HTTP ${res.status}）`);
    return done();
  }

  if (String(data.code) !== CONFIG.okCode) {
    notify(CONFIG.name, '查询失败', `${data.msg || '未知错误'}（code ${data.code}）`);
    return done();
  }

  const level = pick(data, 'data.userInfo.vipLevel');
  const desc = pick(data, 'data.userInfo.vipLevelDesc');
  const nick = pick(data, 'data.displayName') || '';

  if (level === undefined || level === null) {
    notify(CONFIG.name, '查询异常', '返回里没有 data.userInfo.vipLevel');
    return done();
  }

  notify(CONFIG.name, `${nick ? nick + ' · ' : ''}VIP ${level}`, desc || '已获取当前等级');

  // 等级不符预期时单独提醒，按需改阈值
  const expect = 4;
  if (Number(level) !== expect) {
    notify(CONFIG.name, '等级变动', `当前 VIP ${level}，预期 ${expect}`);
  }
  done();
}

// ---------------------------------------------------------------- 入口
if (isRequest) {
  capture();
} else {
  query();
}