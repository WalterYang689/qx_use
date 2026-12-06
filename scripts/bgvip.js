/*************************************

项目名称：bgvip VIP 等级
脚本作者：HiYoung
更新日期：2026-12-06
使用声明：自用，不对外分发

[rewrite_local]
^https?:\/\/.+\/v1\/user\/overview\/userinfo url script-response-body https://raw.githubusercontent.com/WalterYang689/qx_use/main/scripts/bgvip.js

[mitm]
hostname = appapi.gm816.com

*************************************/

var body = JSON.parse($response.body);

body.data.userInfo.vipLevel = 4; // VIP 等级
body.data.userInfo.vipLevelDesc = "vip等级为4"; // 等级说明，跟着上面一起改

$done({ body: JSON.stringify(body) });