#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 作者：@WalterYang · https://github.com/WalterYang689/stash
"""App Store 图标批量下载器（默认输出 iOS 圆角图标，512×512）

命名规则：<英文缩写/拼音首字母>_<appId>.png
去重规则：按 appId 判断，已存在则跳过（--force 强制重下）。

拼音首字母借助 macOS 自带的 CFStringTransform（首次运行会用 swiftc 编译一次小工具，
之后缓存在 ~/Library/Caches/appstore_icon/）。没有 swiftc 时退化为英文 slug。

用法：
  python3 appstore_icon.py 微信 抖音                 # 逐个确认候选
  python3 appstore_icon.py --yes 微信 抖音            # 直接取最佳匹配
  python3 appstore_icon.py --size 1024 微信          # 1024 圆角图
  python3 appstore_icon.py --square 微信             # 不切角，出原始方图
  python3 appstore_icon.py --force 微信              # 忽略已存在，强制重下
  python3 appstore_icon.py --check ~/Documents/github/stash/icon 微信
  python3 appstore_icon.py --id 414478124
  python3 appstore_icon.py --url 'https://apps.apple.com/cn/app/id414478124'
"""

import argparse
import glob
import json
import os
import re
import struct
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import zlib

UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15"
API = "https://itunes.apple.com"
CACHE = os.path.expanduser("~/Library/Caches/appstore_icon")
HERE = os.path.dirname(os.path.abspath(__file__))

PY_HELPER_SRC = '''
import Foundation
for s in CommandLine.arguments.dropFirst() {
    let latin = s.applyingTransform(.toLatin, reverse: false) ?? s
    let plain = latin.folding(options: [.diacriticInsensitive], locale: Locale(identifier: "en_US"))
    print(plain.unicodeScalars.filter { $0.isASCII }.map(String.init).joined())
}
'''


# ---------------------------------------------------------------- 网络
def http_json(url, retries=3):
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.2 * (i + 1))
    raise RuntimeError(f"请求失败：{url}｜{last}")


def http_get(url, retries=3):
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
            if len(data) < 1000:
                raise RuntimeError("返回内容过小，可能不是图片")
            return data
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.2 * (i + 1))
    raise RuntimeError(f"下载失败：{url}｜{last}")


def with_size(url, size):
    """把 CDN 地址末尾的 512x512bb.png 换成目标尺寸。"""
    new, n = re.subn(
        r"/\d+x\d+(bb)?\.(png|jpg|jpeg|webp)$", f"/{size}x{size}bb.png", url, flags=re.I
    )
    if n == 0:
        new = re.sub(r"\.(jpg|jpeg|webp)$", ".png", url, flags=re.I)
    return new


# ---------------------------------------------------------------- 拼音 → 缩写
def _pinyin_helper():
    """返回可用的拼音转换程序路径，必要时编译一次并缓存。"""
    exe = os.path.join(CACHE, "pinyin")
    if os.path.exists(exe):
        return exe
    if not (os.path.exists("/usr/bin/swiftc") or os.path.exists("/usr/bin/swift")):
        return None
    try:
        os.makedirs(CACHE, exist_ok=True)
        src = os.path.join(CACHE, "pinyin.swift")
        with open(src, "w", encoding="utf-8") as f:
            f.write(PY_HELPER_SRC)
        print("  · 首次运行，正在编译拼音小工具（约 20 秒，只需一次）…")
        subprocess.run(
            ["/usr/bin/swiftc", "-O", src, "-o", exe],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=180,
        )
        return exe if os.path.exists(exe) else None
    except Exception:  # noqa: BLE001
        return None


def pinyin_of(names):
    """批量转成不带声调的拼音，返回与输入等长的列表；失败时原样返回。"""
    exe = _pinyin_helper()
    if not exe or not names:
        return list(names)
    try:
        out = subprocess.run(
            [exe] + list(names), capture_output=True, text=True, timeout=30
        ).stdout.splitlines()
        if len(out) == len(names):
            return out
    except Exception:  # noqa: BLE001
        pass
    return list(names)


def abbr_of(name, alias=None):
    """英文名取词首字母，中文名取拼音首字母。"""
    if alias and name in alias:
        return alias[name]
    src = (name or "").strip()
    if not src:
        return "app"
    roman = pinyin_of([src])[0]
    toks = [t for t in re.split(r"[^A-Za-z0-9]+", roman) if t]
    if not toks:
        return "app"
    has_cjk = bool(re.search(r"[\u4e00-\u9fff]", src))
    if has_cjk or len(toks) >= 2:
        a = "".join(t[0] for t in toks).lower()
    else:
        a = toks[0].lower()
    return a[:12] or "app"


def load_alias():
    path = os.path.join(HERE, "aliases.json")
    if os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as f:
                return {str(k): str(v) for k, v in json.load(f).items()}
        except Exception:  # noqa: BLE001
            print(f"  ⚠️  aliases.json 解析失败，已忽略")
    return {}


# ---------------------------------------------------------------- PNG 读写
def _paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def decode_png(data):
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise RuntimeError("不是 PNG 数据")
    pos, idat, plte = 8, b"", b""
    w = h = bd = ct = inter = 0
    while pos < len(data):
        (ln,) = struct.unpack(">I", data[pos : pos + 4])
        typ = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + ln]
        pos += 12 + ln
        if typ == b"IHDR":
            w, h, bd, ct, _comp, _filt, inter = struct.unpack(">IIBBBBB", chunk)
        elif typ == b"IDAT":
            idat += chunk
        elif typ == b"PLTE":
            plte = chunk
        elif typ == b"IEND":
            break
    if bd != 8 or inter != 0:
        raise RuntimeError(f"暂不支持该 PNG（位深 {bd}，隔行 {inter}）")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ct]
    bpp = channels
    stride = w * channels
    raw = zlib.decompress(idat)
    out = bytearray()
    prev = bytearray(stride)
    i = 0
    for _y in range(h):
        f = raw[i]
        i += 1
        line = bytearray(raw[i : i + stride])
        i += stride
        if f == 1:
            for x in range(bpp, stride):
                line[x] = (line[x] + line[x - bpp]) & 255
        elif f == 2:
            for x in range(stride):
                line[x] = (line[x] + prev[x]) & 255
        elif f == 3:
            for x in range(stride):
                a = line[x - bpp] if x >= bpp else 0
                line[x] = (line[x] + ((a + prev[x]) >> 1)) & 255
        elif f == 4:
            for x in range(stride):
                a = line[x - bpp] if x >= bpp else 0
                c = prev[x - bpp] if x >= bpp else 0
                line[x] = (line[x] + _paeth(a, prev[x], c)) & 255
        out += line
        prev = line

    rgba = bytearray(w * h * 4)
    if ct == 6:
        rgba[:] = out
    elif ct == 2:
        for p in range(w * h):
            rgba[p * 4 : p * 4 + 3] = out[p * 3 : p * 3 + 3]
            rgba[p * 4 + 3] = 255
    elif ct == 0:
        for p in range(w * h):
            v = out[p]
            rgba[p * 4 : p * 4 + 4] = bytes((v, v, v, 255))
    elif ct == 4:
        for p in range(w * h):
            v, a = out[p * 2], out[p * 2 + 1]
            rgba[p * 4 : p * 4 + 4] = bytes((v, v, v, a))
    elif ct == 3:
        for p in range(w * h):
            j = out[p] * 3
            rgba[p * 4 : p * 4 + 4] = bytes((plte[j], plte[j + 1], plte[j + 2], 255))
    return w, h, rgba


def encode_png(w, h, rgba):
    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw += rgba[y * stride : (y + 1) * stride]

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


# ---------------------------------------------------------------- 圆角蒙版
def squircle(w, h, rgba, n=5.0, ss=4):
    """按超椭圆 |x|^n + |y|^n = 1 切角，垂直 4× 超采样做抗锯齿。"""
    c = w / 2.0
    for y in range(h):
        cov = [0.0] * w
        for k in range(ss):
            yn = ((y + (k + 0.5) / ss) / h) * 2 - 1
            t = 1.0 - abs(yn) ** n
            xb = (t ** (1.0 / n)) if t > 0 else 0.0
            xd = xb * c
            for x in range(w):
                d0 = abs(x - c)
                d1 = abs(x + 1 - c)
                lo, hi = (d0, d1) if d0 < d1 else (d1, d0)
                v = (hi if hi < xd else xd) - lo
                if v <= 0:
                    continue
                cov[x] += 1.0 if v > 1 else v
        row = y * w * 4
        for x in range(w):
            f = cov[x] / ss
            if f >= 0.999:
                continue
            idx = row + x * 4 + 3
            rgba[idx] = int(rgba[idx] * f + 0.5)
    return rgba


# ---------------------------------------------------------------- 检索
def search(term, country, limit=8):
    q = urllib.parse.urlencode(
        {"term": term, "country": country, "entity": "software", "limit": limit}
    )
    return http_json(f"{API}/search?{q}").get("results", [])


def lookup(app_id, country):
    q = urllib.parse.urlencode({"id": app_id, "country": country})
    return http_json(f"{API}/lookup?{q}").get("results", [])


def fmt(r):
    name = r.get("trackName", "?")
    seller = r.get("sellerName") or r.get("artistName") or "?"
    return f"{name} — {seller} (ID {r.get('trackId')})"


def norm(s):
    return re.sub(r"[\s\-_·:：|]+", "", (s or "")).casefold()


def choose(results, term, auto):
    if not results:
        return None
    q = norm(term)
    if auto or len(results) == 1:
        if not auto:
            print(f"  ✓ 唯一匹配：{fmt(results[0])}")
        return results[0]

    exact = [r for r in results if norm(r.get("trackName")) == q]
    if exact:
        print(f"  ✓ 名称完全匹配：{fmt(exact[0])}")
        return exact[0]

    # 「淘宝-万能的淘宝！」「哔哩哔哩-弹幕番剧…」这类：主名之后跟的是分隔符或口号
    primary = [
        r
        for r in results
        if term.strip()
        and re.match(
            r"^" + re.escape(term.strip()) + r"(?![0-9A-Za-z\u4e00-\u9fff])",
            r.get("trackName") or "",
            re.I,
        )
    ]
    if primary:
        print(f"  ✓ 主名称匹配：{fmt(primary[0])}")
        return primary[0]

    if q and not any(q in norm(r.get("trackName")) for r in results):
        print(f"  ⚠️  没有名称完全一致的 App，「{term}」可能在该区域未上架")

    print(f"  搜索「{term}」有 {len(results)} 个结果，需要你确认：")
    for i, r in enumerate(results, 1):
        print(f"    {i}. {fmt(r)}")
    while True:
        try:
            s = input("  输入序号下载（回车=1，s=跳过，q=退出）：").strip().lower()
        except EOFError:
            return None
        if s in ("q", "quit"):
            sys.exit(0)
        if s == "s":
            return None
        if s == "":
            return results[0]
        if s.isdigit() and 1 <= int(s) <= len(results):
            return results[int(s) - 1]
        print("  序号无效，请重试。")


def png_size(path):
    """读 PNG 头里的宽高，读不到返回 None。"""
    try:
        with open(path, "rb") as f:
            head = f.read(33)
        if head[:8] == b"\x89PNG\r\n\x1a\n" and head[12:16] == b"IHDR":
            return struct.unpack(">II", head[16:24])
    except Exception:  # noqa: BLE001
        pass
    return None


def report_skip(hit, size):
    wh = png_size(hit)
    dim = f"{wh[0]}×{wh[1]}" if wh else "尺寸未知"
    print(f"  ⏭ 已存在，跳过：{hit}（{dim}）")
    if wh and wh[0] != size:
        print(f"     ⚠️  已有的是 {wh[0]}，与本次请求的 {size} 不同；要覆盖请加 --force")


def existing(app_id, dirs):
    """按 appId 找已下载文件（兼容旧的 xxx_<id>_512.png 命名）。"""
    pats = [f"*_{app_id}.png", f"*_{app_id}_[0-9]*.png"]
    for d in dirs:
        base = os.path.expanduser(d)
        for pat in pats:
            for f in sorted(glob.glob(os.path.join(base, pat))):
                return f
    return None


def main():
    ap = argparse.ArgumentParser(description="批量下载 App Store 图标（默认 iOS 圆角，512×512）")
    ap.add_argument("names", nargs="*", help="App 名称，可多个")
    ap.add_argument("--id", action="append", default=[], help="App ID，可重复传")
    ap.add_argument("--url", action="append", default=[], help="App Store 链接，可重复传")
    ap.add_argument("--size", type=int, default=512, choices=[512, 1024], help="边长，默认 512")
    ap.add_argument("--out", default="icons", help="输出目录，默认 ./icons")
    ap.add_argument("--check", action="append", default=[], help="额外检查的目录，可重复传")
    ap.add_argument("--country", default="cn", help="首选区域，默认 cn")
    ap.add_argument("--fallback", default="us", help="兜底区域，默认 us；传 none 关闭")
    ap.add_argument("--square", action="store_true", help="不切圆角，输出原始方图")
    ap.add_argument("--force", action="store_true", help="忽略已存在，强制重新下载")
    ap.add_argument("--yes", "-y", action="store_true", help="不交互，直接取最佳匹配")
    ap.add_argument("--limit", type=int, default=8, help="候选数量，默认 8")
    args = ap.parse_args()

    for u in args.url:
        m = re.search(r"/id(\d{6,})", u) or re.search(r"[?&]id=(\d{6,})", u)
        if m:
            args.id.append(m.group(1))
        else:
            print(f"⚠️  链接里没找到 App ID，已忽略：{u}")

    if not (args.names or args.id):
        ap.print_help()
        sys.exit(1)

    os.makedirs(args.out, exist_ok=True)
    alias = load_alias()
    # 默认顺带查一下仓库的 icon 目录，避免和历史图标重复
    repo_icon = os.path.join(os.path.dirname(os.path.dirname(HERE)), "icon")
    if not args.check and os.path.isdir(repo_icon):
        args.check.append(repo_icon)
    dirs = [args.out] + list(args.check)
    regions = [args.country] + ([args.fallback] if args.fallback.lower() != "none" else [])
    todo = [("name", n) for n in args.names] + [("id", i) for i in args.id]
    ok, skipped, failed = [], [], []

    for kind, value in todo:
        print(f"\n▶ {value}")
        if kind == "id":
            hit = existing(value, dirs)
            if hit and not args.force:
                report_skip(hit, args.size)
                skipped.append(value)
                continue

        picked = None
        for idx, region in enumerate(regions):
            results = lookup(value, region) if kind == "id" else search(value, region, args.limit)
            if not results:
                print(f"  区域 {region.upper()}：无结果")
                continue
            if idx > 0:
                print(f"  ⚠️  国区未找到，已切到 {region.upper()} 区域搜索（{len(results)} 个结果）")
            picked = choose(results, value if kind == "name" else "", args.yes)
            if picked:
                picked["_region"] = region
                break
            print(f"  区域 {region.upper()}：已跳过")

        if not picked:
            print("  ✗ 未选定，跳过")
            failed.append(value)
            continue

        app_id = picked.get("trackId")
        hit = None if args.force else existing(app_id, dirs)
        if hit:
            report_skip(hit, args.size)
            skipped.append(value)
            continue

        src = picked.get("artworkUrl512") or picked.get("artworkUrl100") or ""
        if not src:
            print("  ✗ 该结果没有封面图字段")
            failed.append(value)
            continue

        base = value if kind == "name" else picked.get("trackName", value)
        abbr = abbr_of(base, alias)
        suffix = "" if not args.square else "_square"
        path = os.path.join(args.out, f"{abbr}_{app_id}{suffix}.png")
        try:
            data = http_get(with_size(src, args.size))
            if not args.square:
                w, h, rgba = decode_png(data)
                squircle(w, h, rgba)
                data = encode_png(w, h, rgba)
            with open(path, "wb") as f:
                f.write(data)
            shape = "方图" if args.square else "圆角"
            print(
                f"  ✓ 已保存 {path}（{len(data)/1024:.1f} KB，{shape}，"
                f"{picked['_region'].upper()}，实际 App：{picked.get('trackName')}）"
            )
            ok.append((picked.get("trackName"), app_id, picked["_region"], path))
        except Exception as e:  # noqa: BLE001
            print(f"  ✗ {e}")
            failed.append(value)
        time.sleep(0.4)

    print("\n" + "=" * 60)
    print(
        f"新增 {len(ok)}｜已存在 {len(skipped)}｜失败 {len(failed)}"
        f"｜{args.size}×{args.size}｜目录 {os.path.abspath(args.out)}"
    )
    if args.check:
        print("  同时检查：" + "、".join(os.path.abspath(os.path.expanduser(d)) for d in args.check))
    for name, aid, region, path in ok:
        print(f"  + {os.path.basename(path)}  ←  {name} ({region.upper()})")
    if skipped:
        print("  跳过：" + "、".join(skipped))
    if failed:
        print("  失败：" + "、".join(failed))
    return 0 if ok or skipped else 2


if __name__ == "__main__":
    sys.exit(main())