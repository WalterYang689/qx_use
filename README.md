# HiYoung 自用配置

自用备份，随手改，不保证可用。

## 目录

- `loon/` 插件（.lpx）
- `icon/` 图标，命名 `缩写_appid.png`
- `App-Icon.json` 图标库订阅，由脚本生成
- 另附取图标、同步 json 的小脚本

## 插件

Loon → 插件 → 添加，粘对应地址：

```text
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/xxyx.lpx
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/wmbwc.lpx
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/wsgw.lpx
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/zgyd.lpx
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/hdl.lpx
https://raw.githubusercontent.com/WalterYang689/qx_use/main/loon/mcyp.lpx
```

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

不想用命令行：GitHub → Actions → **Update All App Icons** → Run workflow，跑完自动提交。

脚本按 `icon/` 里的文件名取 appId，逐个查 App Store（国区优先、美区兜底），重新切 512 圆角，和本地逐字节比对：
一致的跳过，源图变了就原地覆盖，**文件名保持不变**所以 `App-Icon.json` 里的链接不会失效。

- `appstore_icon.py` 下载新图标（命名 `缩写_appid.png`，别名见 `aliases.json`）
- `update_all_icons.py` 一键刷新已有图标
- `sync_icon_json.py` 扫描 `icon/` 生成 `App-Icon.json`

![](https://profile-counter.glitch.me/WalterYang689/count.svg)