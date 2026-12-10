#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 作者：@WalterYang · https://github.com/WalterYang689/stash
"""一键更新 icon/ 目录里全部图标的 App Store 官方源图。

逻辑：
  1. 扫描 icon/，按 <缩写>_<appId>.png 取出 appId（兼容旧的 _512 / _square 后缀）
  2. 逐个 iTunes lookup（国区优先、美区兜底），取最新 artworkUrl512
  3. 重新切 512×512 iOS 圆角，与本地文件逐字节比对
     - 一致：不动（不产生空提交）
     - 不一致 / 尺寸不是 512：覆盖原文件，文件名保持不变
  4. 结束后自动跑 sync_icon_json.py 重建 App-Icon.json

用法：
  python3 update_all_icons.py                 # 更新全部 + 同步 json
  python3 update_all_icons.py --dry-run       # 只看哪些会变，不写盘
  python3 update_all_icons.py --no-sync       # 只更新图，不动 App-Icon.json
  python3 update_all_icons.py --only qne mt   # 只更新指定缩写/appId
  python3 update_all_icons.py --size 1024     # 换尺寸（默认 512）
"""

import argparse
import os
import re
import subprocess
import sys
import time

import appstore_icon as ai

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
ICON_DIR = os.path.join(ROOT, "icon")
SYNC = os.path.join(HERE, "sync_icon_json.py")

IMG_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
# <缩写>_<appId>，尾部允许 _512 / _square 等历史后缀
FILE_RE = re.compile(r"^(.+?)_(\d{6,})(?:_.+)?$")
REGIONS = ("cn", "us")


def collect(icon_dir):
    """返回 [(文件名, 缩写, appId)]，无 appId 的文件跳过。"""
    if not os.path.isdir(icon_dir):
        print(f"✗ 图标目录不存在：{icon_dir}")
        return []
    items, skipped = [], []
    for fn in sorted(os.listdir(icon_dir)):
        path = os.path.join(icon_dir, fn)
        if not os.path.isfile(path) or os.path.splitext(fn)[1].lower() not in IMG_EXTS:
            continue
        m = FILE_RE.match(os.path.splitext(fn)[0])
        if not m:
            skipped.append(fn)
            continue
        items.append((fn, m.group(1), m.group(2)))
    if skipped:
        print(f"⏭ 无 App ID、无法查源图，已跳过：{'、'.join(skipped)}")
    return items


def lookup(app_id):
    """国区优先、美区兜底，返回 (结果, 区域) 或 (None, None)。"""
    for region in REGIONS:
        try:
            results = ai.lookup(app_id, region)
        except Exception as e:  # noqa: BLE001
            print(f"    ⚠️  {region.upper()} 查询异常：{e}")
            continue
        if results:
            return results[0], region
    return None, None


def render(art_url, size):
    """下载并切成圆角 PNG，返回 bytes。"""
    data = ai.http_get(ai.with_size(art_url, size))
    w, h, rgba = ai.decode_png(data)
    if (w, h) != (size, size):
        print(f"    ⚠️  源图尺寸 {w}×{h}，非 {size}×{size}（CDN 未提供该尺寸）")
    ai.squircle(w, h, rgba)
    return ai.encode_png(w, h, rgba)


def main():
    ap = argparse.ArgumentParser(description="一键更新 icon/ 里全部图标")
    ap.add_argument("--icon-dir", default=ICON_DIR, help="图标目录，默认 ./icon")
    ap.add_argument("--size", type=int, default=512, choices=[512, 1024], help="边长，默认 512")
    ap.add_argument("--only", nargs="*", default=[], help="只更新指定缩写或 appId")
    ap.add_argument("--dry-run", action="store_true", help="只检测变化，不写盘")
    ap.add_argument("--no-sync", action="store_true", help="跳过 App-Icon.json 重建")
    args = ap.parse_args()

    icon_dir = args.icon_dir if os.path.isabs(args.icon_dir) else os.path.join(HERE, args.icon_dir)
    size = args.size
    items = collect(icon_dir)
    if not items:
        print("没有可更新的图标")
        return 1

    if args.only:
        want = {s.casefold() for s in args.only}
        items = [it for it in items if it[1].casefold() in want or it[2] in want]
        if not items:
            print("--only 没有匹配到任何图标")
            return 1

    updated, same, failed = [], [], []
    print(f"共 {len(items)} 个图标，目标 {size}×{size}，区域 CN→US\n")

    for fn, abbr, app_id in items:
        path = os.path.join(icon_dir, fn)
        print(f"▶ {fn}")
        r, region = lookup(app_id)
        if not r:
            print("  ✗ 国区/美区都查不到该 App ID")
            failed.append(fn)
            continue

        src = r.get("artworkUrl512") or r.get("artworkUrl100") or ""
        if not src:
            print("  ✗ 结果里没有封面图字段")
            failed.append(fn)
            continue

        try:
            new = render(src, size)
        except Exception as e:  # noqa: BLE001
            print(f"  ✗ {e}")
            failed.append(fn)
            continue

        try:
            with open(path, "rb") as f:
                old = f.read()
        except Exception:  # noqa: BLE001
            old = b""

        dim = ai.png_size(path)
        dim_ok = dim == (size, size)
        if old == new and dim_ok:
            print(f"  ✓ 无变化（{region.upper()}，{r.get('trackName')}）")
            same.append(fn)
        else:
            reason = "尺寸不符" if not dim_ok else "源图已更新"
            if args.dry_run:
                print(f"  ◇ 需更新（{reason}，{region.upper()}，{r.get('trackName')}）")
            else:
                with open(path, "wb") as f:
                    f.write(new)
                print(f"  ✓ 已更新 {fn}（{len(new) / 1024:.1f} KB，{reason}，{region.upper()}）")
            updated.append(fn)
        time.sleep(0.3)

    print("\n" + "=" * 60)
    verb = "待更新" if args.dry_run else "已更新"
    print(f"{verb} {len(updated)}｜未变 {len(same)}｜失败 {len(failed)}")
    for fn in updated:
        print(f"  * {fn}")
    if failed:
        print("  失败：" + "、".join(failed))

    if args.dry_run or args.no_sync:
        return 0 if not failed else 2

    if not updated:
        print("图标全部最新，跳过 App-Icon.json 重建")
        return 0

    print("\n▶ 重建 App-Icon.json")
    code = subprocess.call([sys.executable, SYNC], cwd=ROOT)
    if code != 0:
        print("  ⚠️  sync_icon_json.py 返回非 0，请检查")
    return 0 if not failed else 2


if __name__ == "__main__":
    sys.exit(main())