#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 作者：@WalterYang · https://github.com/WalterYang689/stash
"""扫描 icon/ 目录，生成 Loon 图标库格式的 App-Icon.json。

输出格式（对齐 sooyaaabo/IconLibrary 的 App-Icon.json）：
    {
      "name": "WalterYang 图标库",
      "description": "@WalterYang · 147 个图标 · 2026-12-10 23:00",
      "icons": [ {"name": "微博", "url": "https://raw.githubusercontent.com/.../icon/wb_350962117.png"} ]
    }

图标文件命名：<缩写>_<appId>.png
兼容旧命名：<缩写>_<appId>_<尺寸>.png、<缩写>_<appId>_square.png。

name 解析优先级：
  1. icon-names.json 缓存（appId -> 中文名，纳入版本管理，可人工编辑修正）
  2. iTunes lookup 实时查询 trackName（国区，失败兜底美区），清洗为中文主名
  3. 文件名缩写（查询失败且无缓存时的兜底）

幂等：icons 列表（name+url）无变化时不重写 App-Icon.json，description 更新时间也保持不变（--force 可强制重写），
避免 GitHub Actions 产生空提交；icon-names.json 仅在有新增/变更时写回。

用法：
  python3 sync_icon_json.py                      # 扫描 icon/ 并生成根目录 App-Icon.json
  python3 sync_icon_json.py --refresh            # 忽略缓存，重新查询 App Store 名称
  python3 sync_icon_json.py --branch dev         # 自定义 raw URL 分支（默认 main）
  python3 sync_icon_json.py --base-url https://example.com/icon/   # 完全自定义 URL 前缀
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
ICON_DIR = os.path.join(ROOT, "icon")
OUT_JSON = os.path.join(ROOT, "App-Icon.json")
NAMES_JSON = os.path.join(HERE, "icon-names.json")

REPO = "WalterYang689/stash"
BRANCH = "main"
DEFAULT_BASE_URL = f"https://raw.githubusercontent.com/{REPO}/{BRANCH}/icon/"
LIB_NAME = "WalterYang 图标库"
AUTHOR = "@WalterYang"

IMG_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
)
CST = timezone(timedelta(hours=8))

# <缩写>_<appId>，appId 为 6 位以上数字；尾部允许 _512 / _square 等后缀
FILE_RE = re.compile(r"^(.+)_(\d{6,})(?:_.+)?$")


# ---------------------------------------------------------------- 基础 IO
def load_json(path, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:  # noqa: BLE001
        print(f"  ⚠️  读取 {os.path.basename(path)} 失败，按默认值处理：{e}")
        return default


def save_json(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=4)
        f.write("\n")


# ---------------------------------------------------------------- App Store 名称
def lookup_track_name(app_id, retries=2):
    """按 appId 查询 App Store 名称，国区优先、美区兜底；失败返回空串。"""
    for region in ("cn", "us"):
        url = f"https://itunes.apple.com/lookup?id={app_id}&country={region}"
        for i in range(retries):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=15) as r:
                    data = json.loads(r.read().decode("utf-8", "replace"))
                results = data.get("results") or []
                if results:
                    return (results[0].get("trackName") or "").strip()
            except Exception:  # noqa: BLE001
                time.sleep(0.8 * (i + 1))
    return ""


def clean_name(track_name):
    """把 App Store 完整名清洗为中文主名：去括号副标题、去连字符后的 slogan、去尾部标点。"""
    s = (track_name or "").strip()
    if not s:
        return ""
    # 去掉中英文括号及其内容，如「中国移动（手机营业厅）」->「中国移动」
    s = re.sub(r"[（(][^（）()]*[）)]", "", s)
    # 连字符/破折号后通常是 slogan，如「哔哩哔哩-弹幕番剧直播高清视频」->「哔哩哔哩」
    s = re.split(r"[-–—]", s, maxsplit=1)[0]
    s = s.strip(" ：:，,。.!！?？\t\r\n")
    return s or track_name.strip()


# ---------------------------------------------------------------- 主流程
def parse_args():
    ap = argparse.ArgumentParser(description="扫描 icon/ 生成 Loon 图标库格式 App-Icon.json")
    ap.add_argument("--icon-dir", default=ICON_DIR, help="图标目录，默认 ./icon")
    ap.add_argument("--out", default=OUT_JSON, help="输出 JSON 路径，默认 ./App-Icon.json")
    ap.add_argument("--names", default=NAMES_JSON, help="appId->中文名 缓存路径，默认 ./icon-names.json")
    ap.add_argument("--repo", default=REPO, help="GitHub 仓库 owner/repo，默认 WalterYang689/stash")
    ap.add_argument("--branch", default=BRANCH, help="raw URL 分支，默认 main")
    ap.add_argument("--base-url", default="", help="完全自定义图标 URL 前缀，传入后忽略 --repo/--branch")
    ap.add_argument("--refresh", action="store_true", help="忽略缓存重新查询 App Store 名称")
    ap.add_argument("--force", action="store_true", help="icons 无变化也强制重写（改 description 时用）")
    return ap.parse_args()


def main():
    args = parse_args()
    icon_dir = args.icon_dir if os.path.isabs(args.icon_dir) else os.path.join(HERE, args.icon_dir)
    out_path = args.out if os.path.isabs(args.out) else os.path.join(HERE, args.out)
    names_path = args.names if os.path.isabs(args.names) else os.path.join(HERE, args.names)
    base_url = args.base_url or f"https://raw.githubusercontent.com/{args.repo}/{args.branch}/icon/"

    if not os.path.isdir(icon_dir):
        print(f"✗ 图标目录不存在：{icon_dir}")
        return 1

    cache = load_json(names_path, {})
    if not isinstance(cache, dict):
        cache = {}
    cache_dirty = False

    files = sorted(
        f for f in os.listdir(icon_dir)
        if os.path.isfile(os.path.join(icon_dir, f))
        and os.path.splitext(f)[1].lower() in IMG_EXTS
    )

    icons = []
    for fn in files:
        stem = os.path.splitext(fn)[0]
        m = FILE_RE.match(stem)
        app_id = m.group(2) if m else None
        abbr = m.group(1) if m else stem

        name = ""
        if app_id:
            if app_id in cache and not args.refresh:
                name = str(cache[app_id])
            else:
                track = lookup_track_name(app_id)
                if track:
                    name = clean_name(track)
                    if cache.get(app_id) != name:
                        cache[app_id] = name
                        cache_dirty = True
                    print(f"  · {fn} -> {name}（{track}）")
                elif app_id in cache:
                    name = str(cache[app_id])
                else:
                    name = abbr
                    print(f"  ⚠️  {fn} 未查到名称且无缓存，回退为缩写：{name}")
        else:
            # 无 appId 的图标（TestFlight / 安卓应用等）：允许用文件名在缓存里手工登记中文名
            name = str(cache.get(stem) or stem)

        icons.append({"name": name, "url": base_url + urllib.parse.quote(fn)})

    # 缓存写回（首次运行或有变更）
    if cache_dirty or not os.path.exists(names_path):
        save_json(names_path, cache)
        print(f"  ✓ 名称缓存已更新：{os.path.relpath(names_path, HERE)}（{len(cache)} 条）")

    payload = {
        "name": LIB_NAME,
        "description": f"{AUTHOR} · {len(icons)} 个图标 · {datetime.now(CST):%Y-%m-%d %H:%M}",
        "icons": icons,
    }

    old = load_json(out_path, None)
    if not args.force and isinstance(old, dict) and old.get("icons") == icons:
        print(f"✓ icons 列表无变化（{len(icons)} 条），跳过 {os.path.basename(out_path)} 写入")
    else:
        save_json(out_path, payload)
        print(f"✓ 已写入 {os.path.relpath(out_path, HERE)}（{len(icons)} 条）")

    return 0


if __name__ == "__main__":
    sys.exit(main())
