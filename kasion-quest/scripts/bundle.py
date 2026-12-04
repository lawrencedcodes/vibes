#!/usr/bin/env python3
"""Bundle optimized images, Kaelo SVG portrait, and 32 M4A audio clips into sankofas-edge.html."""

import base64
import json
import os
import re
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG_DIR = os.path.join(ROOT, "assets", "images_opt")
M4A_DIR = os.path.join(ROOT, "assets", "audio_m4a")
SVG_KAELO = os.path.join(ROOT, "src", "portrait_kaelo.svg")
TEMPLATE = os.path.join(ROOT, "src", "game_template.html")
OUTPUT = os.path.join(ROOT, "sankofas-edge.html")

MAX_BYTES = int(1.98 * 1024 * 1024)  # 2,076,180 bytes


def b64_uri(path: str, mime: str) -> str:
    with open(path, "rb") as f:
        return f"data:{mime};base64,{base64.b64encode(f.read()).decode('ascii')}"


def main():
    baked_images = {}
    for fname in sorted(os.listdir(IMG_DIR)):
        if fname.endswith(".jpg"):
            key = fname[:-4]
            baked_images[key] = b64_uri(os.path.join(IMG_DIR, fname), "image/jpeg")

    baked_images["portrait_kaelo"] = b64_uri(SVG_KAELO, "image/svg+xml")

    baked_audio = {}
    for fname in sorted(os.listdir(M4A_DIR)):
        if fname.endswith(".m4a"):
            key = fname[:-4]
            baked_audio[key] = b64_uri(os.path.join(M4A_DIR, fname), "audio/mp4")

    assert len(baked_images) == 10, f"Expected 10 BAKED_IMAGES, got {len(baked_images)}"
    assert len(baked_audio) == 32, f"Expected 32 BAKED_AUDIO, got {len(baked_audio)}"

    with open(TEMPLATE, "r", encoding="utf-8") as f:
        tpl = f.read()

    token = "/*__BAKED_ASSETS__*/"
    assert token in tpl, f"Missing {token} in {TEMPLATE}"

    inject = (
        f"const BAKED_IMAGES = {json.dumps(baked_images, separators=(',', ':'))};\n  "
        f"const BAKED_AUDIO = {json.dumps(baked_audio, separators=(',', ':'))};"
    )
    out_html = tpl.replace(token, inject, 1)

    with open(OUTPUT, "w", encoding="utf-8") as f:
        f.write(out_html)

    sz = os.path.getsize(OUTPUT)
    mb = sz / (1024 * 1024)
    print(f"Bundled {OUTPUT}: {sz:,} bytes ({mb:.3f} MB)")
    print(f"  BAKED_IMAGES: {len(baked_images)} entries")
    print(f"  BAKED_AUDIO:  {len(baked_audio)} entries")

    assert sz < MAX_BYTES, f"Bundle size {sz} exceeds 1.98 MB cap ({MAX_BYTES})"

    # Check zero external http:// or https:// asset URLs (excluding W3C SVG namespace URI)
    ext_urls = [u for u in re.findall(r"https?://[^\s'\"<>]+", out_html) if u != "http://www.w3.org/2000/svg"]
    assert not ext_urls, f"Found external URLs: {ext_urls}"
    print("  External URL check: 0 external http/https asset URLs")

    # Extract <script> and validate syntax with node --check
    m = re.search(r"<script>([\s\S]*)</script>", out_html)
    assert m, "Missing <script> block"
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tf:
        tf.write(m.group(1))
        tmp_js = tf.name
    try:
        subprocess.run(["node", "--check", tmp_js], check=True)
        print("  node --check: PASS")
    finally:
        os.remove(tmp_js)


if __name__ == "__main__":
    main()
