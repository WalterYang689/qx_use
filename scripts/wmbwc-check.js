/*
歪麦霸王餐 · 自检 v1.0.3
作者：@WalterYang
更新时间：2026-12-11

更新内容
v1.0.3  2026-12-11  标题与正文都带版本号，一眼看出 Loon 是否在用最新脚本
v1.0.2  2026-12-11  显示脚本版本号
v1.0.1  2026-12-11  显示每条凭证的来源域名与是否有手机号
v1.0.0  2026-12-11  手动运行，查看已存账号与凭证状态，用来判断插件与脚本是否正常加载

使用说明：Loon → 脚本 列表里点「歪麦自检」运行，只用来看状态，不改任何数据
*/
(function () {
    const raw = $persistentStore.read("wmbwc_data");
    let list = [];
    try { list = JSON.parse(raw || "[]"); } catch (e) { list = []; }
    if (!Array.isArray(list)) list = [];

    const mask = s => {
        const t = `${s || ""}`;
        if (/^\d{11}$/.test(t)) return `${t.slice(0, 3)}****${t.slice(7)}`;
        return t.length > 8 ? `${t.slice(0, 4)}****${t.slice(-4)}` : t;
    };

    const lines = list.map((u, i) => {
        const id = u.mobile ? mask(u.mobile) : (u.userId ? mask(u.userId) : "无标识");
        const token = u.token ? `${`${u.token}`.slice(0, 4)}…(${`${u.token}`.length} 位)` : "缺失";
        const src = u.src ? ` ｜ 来源 ${u.src}` : "";
        const phone = `${u.mobile || ""}` ? "" : " ｜ 无手机号";
        return `${i + 1}. ${id} ｜ token ${token}${src}${phone}`;
    });

    $notification.post(
        "歪麦霸王餐 自检 v1.0.3",
        `${list.length} 个账号`,
        [lines.length ? lines.join("\n") : "存储里没有账号，说明还没抓到凭证", "脚本 v1.0.3"].join("\n")
    );
    $done();
})();
