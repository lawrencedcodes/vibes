#!/usr/bin/env python3
"""Optimize raw AI-generated JPGs into compact progressive JPEGs via sips + jpegtran."""

import os
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(ROOT, "assets", "images_raw")
OPT_DIR = os.path.join(ROOT, "assets", "images_opt")

SPECS = {
    "portrait_sankofa": (288, 288, 74),
    "portrait_griot": (288, 288, 74),
    "portrait_oshun9": (288, 288, 74),
    "portrait_anansi": (288, 288, 74),
    "portrait_malakor": (288, 288, 74),
    "tile_citadel": (256, 256, 70),
    "tile_plains": (256, 256, 70),
    "tile_jungle": (256, 256, 70),
    "tile_caldera": (256, 256, 70),
}


def find_jpegtran():
    for path in ("/opt/homebrew/bin/jpegtran", shutil.which("jpegtran")):
        if path and os.path.exists(path):
            return path
    return None


def main():
    os.makedirs(OPT_DIR, exist_ok=True)
    jpegtran = find_jpegtran()
    total_bytes = 0
    missing = []

    with tempfile.TemporaryDirectory() as tmpdir:
        for name, (h, w, quality) in SPECS.items():
            src = os.path.join(RAW_DIR, f"{name}.jpg")
            if not os.path.exists(src):
                missing.append(src)
                continue

            tmp_jpg = os.path.join(tmpdir, f"{name}.jpg")
            out_jpg = os.path.join(OPT_DIR, f"{name}.jpg")

            subprocess.run(
                [
                    "/usr/bin/sips",
                    "-z", str(h), str(w),
                    "-s", "format", "jpeg",
                    "-s", "formatOptions", str(quality),
                    src,
                    "--out", tmp_jpg,
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )

            if jpegtran:
                with open(out_jpg, "wb") as f_out:
                    subprocess.run(
                        [jpegtran, "-copy", "none", "-optimize", "-progressive", tmp_jpg],
                        check=True,
                        stdout=f_out,
                    )
            else:
                shutil.copy2(tmp_jpg, out_jpg)

            sz = os.path.getsize(out_jpg)
            total_bytes += sz
            print(f"  {name}.jpg: {sz / 1024:.1f} KB ({w}x{h} q={quality})")

    if missing:
        raise FileNotFoundError(f"Missing raw images: {missing}")

    print(f"Total optimized images: {len(SPECS)} files, {total_bytes / 1024:.1f} KB raw (~{total_bytes * 4 / 3 / 1024:.1f} KB b64)")


if __name__ == "__main__":
    main()
