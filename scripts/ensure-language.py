#!/usr/bin/env python3
"""Install the shared language selector on the library and infographic pages."""

import argparse
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MARKER = "<!-- infographics-language v1 -->"
BLOCK = re.compile(r"[ \t]*" + re.escape(MARKER) + r"\s*<script [^>]+></script>\r?\n")
HEAD_END = re.compile(r"^[ \t]*</head\s*>", re.I | re.M)
REDIRECT = re.compile(r'<meta\s+http-equiv=["\']refresh["\']', re.I)
SKIP = {".git", ".github", "node_modules", "reports"}


def pages():
    for folder, dirs, files in os.walk(ROOT):
        dirs[:] = sorted(d for d in dirs if d not in SKIP and not d.startswith("."))
        for name in sorted(files):
            if name.lower().endswith(".html"):
                page = Path(folder) / name
                with page.open(encoding="utf-8", newline="") as stream:
                    source = stream.read()
                if not REDIRECT.search(source):
                    yield page, source


def with_language(page, source):
    head = HEAD_END.search(source)
    if not head:
        raise ValueError(f"{page.relative_to(ROOT)}: missing </head>")
    nl = "\r\n" if "\r\n" in source else "\n"
    asset = Path(os.path.relpath(ROOT / "assets" / "language.js", page.parent)).as_posix()
    if not asset.startswith("../"):
        asset = "./" + asset
    key = page.relative_to(ROOT).with_suffix("").as_posix()
    block = f'{MARKER}{nl}<script async src="{asset}" data-page="{key}"></script>{nl}'
    source = BLOCK.sub("", source)
    head = HEAD_END.search(source)
    return source[:head.start()] + block + source[head.start():]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Report missing or outdated markup without changing files.")
    args = parser.parse_args()
    count = 0
    for page, source in pages():
        expected = with_language(page, source)
        if source != expected:
            count += 1
            print(f"{'Outdated' if args.check else 'Updated'}: {page.relative_to(ROOT)}")
            if not args.check:
                with page.open("w", encoding="utf-8", newline="") as stream:
                    stream.write(expected)
    print(f"Language markup changes: {count}")
    return int(args.check and count > 0)


if __name__ == "__main__":
    raise SystemExit(main())
