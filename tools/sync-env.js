/*
Env.js 同步工具 · v1.0.0
作者：@WalterYang
更新时间：2026-12-11

从 chavyleung/scripts 拉取最新 Env.js，和仓库备份比对：
- 上游有更新 → 覆盖 lib/env/Env.js 并刷新 meta
- 上游没更新 → 保持现状
- 拉取失败 → 直接用本地备份，不中断

用法
node tools/sync-env.js                 只同步备份
node tools/sync-env.js --build <head.js> <out.js>   头部脚本 + 最新 Env 合成完整脚本
node tools/sync-env.js --inject <file.js>           替换脚本里旧的 Env 段
*/
const fs = require("fs");
const path = require("path");
const https = require("https");
const crypto = require("crypto");

const Root = path.resolve(__dirname, "..");
const EnvDir = path.join(Root, "lib", "env");
const EnvFile = path.join(EnvDir, "Env.js");
const MetaFile = path.join(EnvDir, "meta.json");
const Upstream = "https://raw.githubusercontent.com/chavyleung/scripts/master/Env.js";
const ApiCommit = "https://api.github.com/repos/chavyleung/scripts/commits?path=Env.js&per_page=1";

const MARK = "function Env(";

function fetchText(url, depth = 0) {
    return new Promise((resolve, reject) => {
        if (depth > 3) return reject(new Error("重定向次数过多"));
        https.get(url, { headers: { "User-Agent": "sync-env" } }, res => {
            if ([301, 302, 307, 308].includes(res.statusCode)) {
                res.resume();
                return resolve(fetchText(res.headers.location, depth + 1));
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`HTTP ${res.statusCode}`));
            }
            let data = "";
            res.setEncoding("utf8");
            res.on("data", c => data += c);
            res.on("end", () => resolve(data));
        }).on("error", reject);
    });
}

const sha256 = text => crypto.createHash("sha256").update(text).digest("hex");
const readOr = (file, fallback = "") => fs.existsSync(file) ? fs.readFileSync(file, "utf8") : fallback;
const write = (file, text) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
};
const stat = text => ({ bytes: Buffer.byteLength(text), lines: text.split("\n").length });

async function upstreamCommit() {
    try {
        const list = JSON.parse(await fetchText(ApiCommit));
        return list?.[0] ? { sha: list[0].sha.slice(0, 7), date: list[0].commit.committer.date.slice(0, 10) } : {};
    } catch (e) {
        return {};
    }
}

//同步：返回可用的 Env 源码
async function syncEnv() {
    const local = readOr(EnvFile);
    let remote = "";
    try {
        remote = (await fetchText(Upstream)).trim() + "\n";
    } catch (e) {
        console.log(`⚠️ 上游拉取失败（${e.message}），使用本地备份`);
    }

    if (remote && !remote.includes(MARK)) {
        console.log("⚠️ 上游内容不像 Env.js，使用本地备份");
        remote = "";
    }

    if (remote && remote !== local) {
        const commit = await upstreamCommit();
        write(EnvFile, remote);
        write(MetaFile, JSON.stringify({
            source: Upstream,
            sha256: sha256(remote),
            ...stat(remote),
            upstreamCommit: commit.sha || "",
            upstreamDate: commit.date || "",
            updatedAt: new Date().toISOString().slice(0, 10)
        }, null, 2) + "\n");
        console.log(`✅ Env.js 已更新 ${commit.sha ? `（上游 ${commit.sha}）` : ""}${local ? "" : "，首次备份"}`);
        return remote;
    }

    if (!local) throw new Error("本地没有 Env.js 备份，且上游拉取失败");
    console.log(remote ? "✅ Env.js 已是最新，使用本地备份" : "✅ 使用本地备份");
    return local;
}

//头部脚本 + Env 合成完整脚本
function build(headFile, outFile) {
    const head = readOr(headFile);
    if (!head) throw new Error(`找不到 ${headFile}`);
    if (head.includes(`\n${MARK}`)) throw new Error("头部脚本里已经带了 Env，不要重复拼接");
    const env = readOr(EnvFile);
    write(outFile, head.replace(/\s*$/, "\n") + "\n" + env);
    console.log(`✅ 已生成 ${outFile}`);
}

//替换已有脚本里的 Env 段
function inject(file) {
    const src = readOr(file);
    if (!src) throw new Error(`找不到 ${file}`);
    const at = src.indexOf(MARK);
    if (at < 0) throw new Error(`${path.relative(Root, file)} 里没有 Env 段`);
    const head = src.slice(0, at).replace(/\s*$/, "\n");
    write(file, head + readOr(EnvFile));
    console.log(`✅ 已刷新 ${path.relative(Root, file)} 的 Env 段`);
}

(async () => {
    const [, , flag, a, b] = process.argv;
    await syncEnv();
    if (flag === "--build") {
        if (!a || !b) throw new Error("用法：--build <head.js> <out.js>");
        build(a, b);
    } else if (flag === "--inject") {
        if (!a) throw new Error("用法：--inject <file.js>");
        inject(a);
    }
})().catch(e => {
    console.error(`⛔️ ${e.message}`);
    process.exit(1);
});