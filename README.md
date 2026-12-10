# WalterYang 自用配置

自用备份，随手改，不保证可用。

## 目录

- `loon/` 插件（.lpx）
- `scripts/` 插件用到的 JS
- `icon/` 图标，命名 `缩写_appid.png`
- `tools/icon/` 图标维护脚本（`appstore_icon.py` 抓图、`update_all_icons.py` 批量更新、`sync_icon_json.py` 重建 json）与配置（`aliases.json`、`icon-names.json`）
- `App-Icon.json` 图标库订阅，由工具生成

## 插件

共 7 个自用签到插件，凭证只存在本机，不采集不上传。

点「快捷安装」会自动打开 Loon 并弹安装确认（手机端有效，电脑端点了没反应，改用名称里的地址手动添加）。

| 图标 | 插件 | 功能 | 版本 | 快捷安装 | 脚本 |
| :---: | --- | --- | :---: | :---: | :---: |
| <img src="https://raw.githubusercontent.com/WalterYang689/stash/main/icon/hshtl_1597723177.png" width="30" height="30" alt="灰太狼霸王餐"> | 灰太狼霸王餐 | 鸿食灰太狼每日签到 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fstash%2Fmain%2Floon%2Fhshtl.lpx) | [脚本](https://raw.githubusercontent.com/WalterYang689/stash/main/scripts/hshtl.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/stash/main/icon/kkwp_6755949705.png" width="30" height="30" alt="夸克网盘签到"> | 夸克网盘签到 | 夸克网盘每日签到，通知带奖励与网盘容量 | `v1.3.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fstash%2Fmain%2Floon%2Fkkwp.lpx) | [脚本](https://raw.githubusercontent.com/WalterYang689/stash/main/scripts/kkwp.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/stash/main/icon/xxyx_1623308434.png" width="30" height="30" alt="晓晓优选"> | 晓晓优选 | 晓晓优选每日签到 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fstash%2Fmain%2Floon%2Fxxyx.lpx) | [脚本](https://gist.githubusercontent.com/Sliverkiss/991a81be1fc8cf2a1937432be68f5521/raw/xxyx.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/stash/main/icon/wmbwc_1594005716.png" width="30" height="30" alt="歪麦霸王餐"> | 歪麦霸王餐 | 歪麦霸王餐每日签到领券 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fstash%2Fmain%2Floon%2Fwmbwc.lpx) | [脚本](https://gist.githubusercontent.com/Sliverkiss/49a9ffb2169a2becc33bf4fdbf6eb99a/raw/wmbwc.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/stash/main/icon/hdl_553115181.png" width="30" height="30" alt="海底捞签到"> | 海底捞签到 | 海底捞小程序每日签到 | `v1.0.2` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fstash%2Fmain%2Floon%2Fhdl.lpx) | [脚本](https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/miniprogram/haidilao/haidilao.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/stash/main/icon/mcyp_6468981157.png" width="30" height="30" alt="名创优品签到"> | 名创优品签到 | 名创优品小程序每日签到 | `v1.0.2` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fstash%2Fmain%2Floon%2Fmcyp.lpx) | [脚本](https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/miniprogram/miniso/miniso.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/stash/main/icon/wsgw_1438998315.png" width="30" height="30" alt="网上国网签到"> | 网上国网签到 | 网上国网每日登录签到 | `v1.0.2` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fstash%2Fmain%2Floon%2Fwsgw.lpx) | [脚本](https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sgcc/sgcc.js) |

<sub>「脚本」列指向实际执行的 JS：自己写的在本仓库 `scripts/`，借用的保留原作者地址。</sub>

## 图标

收录 App Store 国区免费榜前 100、艾瑞 2026-10 独立设备数前 60，外加电商与视频类常用 App，去重后 145 个，命名 `<缩写>_<appId>.png`。

图标库地址：

```text
https://raw.githubusercontent.com/WalterYang689/stash/main/App-Icon.json
```

push 后由 Actions 重建 json。

![](https://profile-counter.glitch.me/WalterYang689/count.svg)