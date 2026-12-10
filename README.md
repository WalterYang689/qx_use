# HiYoung 自用配置

自用备份，随手改，不保证可用。

## 目录

- `loon/` 插件（.lpx）
- `icon/` 图标，命名 `缩写_appid.png`
- `App-Icon.json` 图标库订阅，由脚本生成
- 另附取图标、同步 json 的小脚本

## 插件

共 7 个自用签到插件，凭证只存在本机，不采集不上传。

点「快捷安装」会自动打开 Loon 并弹安装确认（手机端有效，电脑端点了没反应，改用名称里的地址手动添加）。

| 图标 | 插件 | 功能 | 版本 | 快捷安装 | 脚本 |
| :---: | --- | --- | :---: | :---: | :---: |
| <img src="https://raw.githubusercontent.com/WalterYang689/qx_use/main/icon/hshtl_1597723177.png" width="30" height="30" alt="灰太狼霸王餐"> | [灰太狼霸王餐](https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/hshtl.lpx) | 鸿食灰太狼每日签到 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fqx_use%2Fmain%2Floon%2Fhshtl.lpx) | [脚本](https://raw.githubusercontent.com/WalterYang689/qx_use/main/scripts/hshtl.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/qx_use/main/icon/kkwp_6755949705.png" width="30" height="30" alt="夸克网盘签到"> | [夸克网盘签到](https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/kkwp.lpx) | 夸克网盘每日签到，通知带奖励与网盘容量 | `v1.3.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fqx_use%2Fmain%2Floon%2Fkkwp.lpx) | [脚本](https://raw.githubusercontent.com/WalterYang689/qx_use/main/scripts/kkwp.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/qx_use/main/icon/xxyx_1623308434.png" width="30" height="30" alt="晓晓优选"> | [晓晓优选](https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/xxyx.lpx) | 晓晓优选每日签到 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fqx_use%2Fmain%2Floon%2Fxxyx.lpx) | [脚本](https://gist.githubusercontent.com/Sliverkiss/991a81be1fc8cf2a1937432be68f5521/raw/xxyx.js) |
| <img src="https://raw.githubusercontent.com/WalterYang689/qx_use/main/icon/wmbwc_1594005716.png" width="30" height="30" alt="歪麦霸王餐"> | [歪麦霸王餐](https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/wmbwc.lpx) | 歪麦霸王餐每日签到领券 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fqx_use%2Fmain%2Floon%2Fwmbwc.lpx) | [脚本](https://gist.githubusercontent.com/Sliverkiss/49a9ffb2169a2becc33bf4fdbf6eb99a/raw/wmbwc.js) |
| <img src="https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/haidilao.png" width="30" height="30" alt="海底捞签到"> | [海底捞签到](https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/hdl.lpx) | 海底捞小程序每日签到 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fqx_use%2Fmain%2Floon%2Fhdl.lpx) | [脚本](https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/miniprogram/haidilao/haidilao.js) |
| <img src="https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/miniso.png" width="30" height="30" alt="名创优品签到"> | [名创优品签到](https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/mcyp.lpx) | 名创优品小程序每日签到 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fqx_use%2Fmain%2Floon%2Fmcyp.lpx) | [脚本](https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/miniprogram/miniso/miniso.js) |
| <img src="https://raw.githubusercontent.com/MaYIHEI/pin/refs/heads/main/app/sgcc.png" width="30" height="30" alt="网上国网签到"> | [网上国网签到](https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/wsgw.lpx) | 网上国网每日登录签到 | `v1.0.1` | [快捷安装](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FWalterYang689%2Fqx_use%2Fmain%2Floon%2Fwsgw.lpx) | [脚本](https://raw.githubusercontent.com/MaYIHEI/paperclip/refs/heads/main/app/sgcc/sgcc.js) |

<sub>「脚本」列指向实际执行的 JS：自己写的在本仓库 `scripts/`，借用的保留原作者地址。</sub>

## 图标

图标库地址：

```text
https://raw.githubusercontent.com/WalterYang689/qx_use/main/App-Icon.json
```

push 后由 Actions 重建 json。

### 一键更新全部图标

图标会随节日、版本换图（美团黄底、淘宝 12.12、支付宝 AI…），用这个一条命令全部拉齐：

```bash
python3 update_all_icons.py            # 更新全部 + 重建 App-Icon.json
python3 update_all_icons.py --dry-run  # 只看哪些会变，不写盘
python3 update_all_icons.py --only mt zfb   # 只更新指定缩写或 appId
```

纯本地脚本，不走 Actions；跑完自己 `git add icon && git commit && git push` 即可（push 后 Actions 会重建 json）。

脚本按 `icon/` 里的文件名取 appId，逐个查 App Store（国区优先、美区兜底），重新切 512 圆角，和本地逐字节比对：
一致的跳过，源图变了就原地覆盖，**文件名保持不变**所以 `App-Icon.json` 里的链接不会失效。

- `appstore_icon.py` 下载新图标（命名 `缩写_appid.png`，别名见 `aliases.json`）
- `update_all_icons.py` 一键刷新已有图标
- `sync_icon_json.py` 扫描 `icon/` 生成 `App-Icon.json`

![](https://profile-counter.glitch.me/WalterYang689/count.svg)