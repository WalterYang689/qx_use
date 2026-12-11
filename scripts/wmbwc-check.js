/*
歪麦霸王餐 · 自检 v1.1.0
作者：@WalterYang
更新时间：2026-12-11

更新内容
v1.1.0  2026-12-11  增加最近一次命中记录，能直接看出插件有没有触发、业务请求里有没有 token
v1.0.0  2026-12-11  手动运行，查看已存账号与凭证状态

使用说明：Loon → 脚本 列表里点「歪麦自检」运行，只读存储，不改任何数据
*/
(function () {
    const read = key => {
        try { return JSON.parse($persistentStore.read(key) || "null"); } catch (e) { return null; }
    };
    const list = read("wmbwc_data");
    const last = read("wmbwc_last");
    const users = Array.isArray(list) ? list : [];

    //uid 缩写：20230721041426-a387766ddc_user → a387766ddc
    const uidOf = u => {
        const s = `${u || ""}`.replace(/_user$/i, "").trim();
        if (!s) return "";
        const tail = s.split("-").pop() || s;
        return tail.length > 10 ? tail.slice(-10) : tail;
    };

    const lines = users.map((u, i) => {
        const id = uidOf(u.userId) || (u.mobile ? `${`${u.mobile}`.slice(0, 3)}****${`${u.mobile}`.slice(7)}` : "uid 待补全");
        const token = u.token ? `token ${`${u.token}`.slice(0, 4)}…` : "token 缺失";
        const src = u.src ? ` ｜ ${`${u.src}`.replace(/\.waimaimingtang\.com$/, "")}` : "";
        return `${i + 1}. ${id} ｜ ${token}${src}`;
    });

    const hit = last && last.at
        ? `最近命中 ${`${last.host}`.replace(/\.waimaimingtang\.com$/, "")}${last.path} ｜ ${last.token ? "带 token" : "无 token"}`
        : "最近命中 无（插件没触发过脚本）";

    $notification.post(
        "歪麦霸王餐 自检 v1.1.0",
        `${users.length} 个账号`,
        [lines.length ? lines.join("\n") : "存储里没有账号", hit].join("\n")
    );
    $done();
})();