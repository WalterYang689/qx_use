/*
通知图标同步工具 · v1.0.0
作者：@WalterYang
更新时间：2026-12-12

把 lib/notify/palette.js 里的「通知图标」区块刷进 scripts/*.js，
脚本里用「通知图标 start / end」两个标记包裹，整段替换。

用法
node tools/sync-emoji.js              刷全部脚本
node tools/sync-emoji.js scripts/a.js  只刷指定脚本
*/
const fs = require("fs");
const path = require("path");

const Root = path.resolve(__dirname, "..");
const Source = path.join(Root, "lib", "notify", "palette.js");
const START = "/* --- 通知图标 start --- */";
const END = "/* --- 通知图标 end --- */";

function block() {
    const text = fs.readFileSync(Source, "utf8");
    const a = text.indexOf(START);
    const b = text.indexOf(END);
    if (a < 0 || b < 0) throw new Error("palette.js 缺少 start/end 标记");
    return text.slice(a, b + END.length);
}

function inject(file, chunk) {
    let text = fs.readFileSync(file, "utf8");
    const a = text.indexOf(START);
    const b = text.indexOf(END);
    if (a >= 0 && b > a) {
        text = text.slice(0, a) + chunk + text.slice(b + END.length);
    } else {
        //首次注入：放到「工具」或「抓凭证」分区前，都没有就放在启动段前
        const anchor = /\/\* -+ (工具|抓凭证|兑换结果) -+ \*\//.exec(text);
        const at = anchor ? anchor.index : text.lastIndexOf("/* ------------------------------ 启动");
        if (at < 0) throw new Error(`${file} 找不到插入位置`);
        text = text.slice(0, at) + chunk + "\n\n" + text.slice(at);
    }
    fs.writeFileSync(file, text);
    console.log(`✓ ${path.relative(Root, file)}`);
}

const chunk = block();
const args = process.argv.slice(2);
const files = args.length ? args : fs.readdirSync(path.join(Root, "scripts")).filter(f => f.endsWith(".js")).map(f => path.join(Root, "scripts", f));
for (const f of files) inject(path.resolve(f), chunk);
