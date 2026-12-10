#!/usr/bin/env python3
"""根目录入口：GitHub Actions 调用此文件，实际逻辑在 tools/sync_icon_json.py"""
import os
import runpy

runpy.run_path(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "tools", "sync_icon_json.py"),
    run_name="__main__",
)
