# HiYoung 自用配置

自用的 Loon 插件与 App 图标库，仅供本人备份，不建议对外分发。

## 目录结构

```text
loon/            Loon 插件（.lpx）
scripts/         插件引用的脚本
icon/            App 图标（缩写_appid.png）
App-Icon.json    图标库订阅文件，由脚本生成
icon-names.json  图标中文名映射，由脚本生成
aliases.json     App 名别名映射，供图标命名使用
appstore_icon.py 从 App Store 抓取并命名图标
sync_icon_json.py 扫描 icon/ 重建 App-Icon.json
```

## 插件

| 插件 | 说明 | 开关 |
| --- | --- | --- |
| `loon/bgvip.lpx` | bgvip 账号信息改写，仅本地显示 | 需 MITM |
| `loon/xxyx.lpx` | 晓晓优选每日签到 | 获取CK / 定时任务 |
| `loon/wmbwc.lpx` | 歪麦霸王餐每日签到领券 | 获取CK / 定时任务 |

签到类插件中的 CK 只保存在本机，没有 CK 无法使用；脚本来自原作者 gist，直连拉不动时把插件内地址换成镜像。

导入方式：Loon → 配置 → 插件 → 添加，粘贴对应 raw 链接即可：

```text
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/xxyx.lpx
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/wmbwc.lpx
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/bgvip.lpx
```

## 图标库

Loon 中把图标库地址填为：

```text
https://raw.githubusercontent.com/WalterYang689/qx_use/main/App-Icon.json
```

图标命名规则为 `缩写_appid.png`，新增图标：

```bash
python3 appstore_icon.py --out icon 应用名
python3 appstore_icon.py --out icon --url 'https://apps.apple.com/cn/app/id414478124'
python3 sync_icon_json.py
```

push 到 main 后 GitHub Actions 会自动重建 `App-Icon.json` 与 `icon-names.json`。

## 访问量

![](https://profile-counter.glitch.me/WalterYang689/count.svg)