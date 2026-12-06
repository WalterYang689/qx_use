/**
 * bgvip VIP 等级改写
 * 只改客户端收到的响应，不动服务端
 */

function readArgument() {
  const args = {};
  const raw = typeof $argument !== 'undefined' && $argument ? String($argument) : '';
  raw.split('&').forEach((kv) => {
    const i = kv.indexOf('=');
    if (i > 0) args[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  });
  return args;
}

const args = readArgument();
const level = Number(args.vip_level || 4) || 4;

function done(payload) {
  if (typeof $done === 'function') $done(payload || {});
}

try {
  const body = ($response && $response.body) || '';
  const obj = JSON.parse(body);

  if (String(obj.code) !== '00000' || !obj.data || !obj.data.userInfo) {
    done({});
  } else {
    obj.data.userInfo.vipLevel = level;
    obj.data.userInfo.vipLevelDesc = `vip等级为${level}`;
    done({ body: JSON.stringify(obj) });
  }
} catch (e) {
  done({});
}