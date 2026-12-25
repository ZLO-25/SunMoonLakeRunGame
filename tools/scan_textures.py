"""Ground, road, wall and bark textures from Poly Haven scans (CC0), matched to the game's palette.

Each scan keeps its own detail but is shifted to the mean colour the scene was graded with, which
make_textures.py's painted versions set.  python tools/scan_textures.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

from make_textures import fbm

ROOT = Path(__file__).resolve().parents[1]
SRC, OUT = ROOT / "tools/.cache/polyhaven_tex", ROOT / "public/tex"
# name: scan, mean sRGB colour, how much of the scan's own contrast to keep, size
SCANS = {
    "asphalt": ("asphalt_04", (56, 56, 57), 1.25, 1024), "litter": ("forest_leaves_03", (77, 64, 40), 1.0, 1024),
    "grass": ("forrest_ground_01", (66, 75, 34), 1.0, 1024), "cut": ("forest_ground_04", (112, 96, 74), 1.0, 1024),
    "bark": ("tree_bark_03", (85, 78, 64), 1.0, 1024), "wall": ("worn_mossy_plasterwall", (128, 125, 114), 1.0, 1024),
    "rubble": ("rock_wall_13", (104, 98, 86), .8, 1024), "mosswall": ("stone_wall_05", (92, 91, 78), 1.0, 1024),
}


def scan(name):
    return np.asarray(Image.open(SRC / f"{name}_Diffuse.jpg").convert("RGB").resize((1024, 1024), Image.LANCZOS), np.float32) / 255


for name, (source, mean, keep, size) in SCANS.items():
    a = scan(source)
    m = a.mean((0, 1))
    grey = a.mean(2, keepdims=True)
    a = (a - m) * keep * (np.mean(mean) / 255 / m.mean()) + np.array(mean) / 255
    if name in ("rubble", "mosswall"):  # moss creeps over the stones
        damp = fbm(1024, 9, 2, 30, 1.2) * .7 + fbm(1024, 11, 16, 256, .6) * .5
        k = np.clip((damp - (.78 if name == "rubble" else .44)) * 4, 0, .88)[..., None]
        moss = scan("concrete_moss") * np.array([.92, .80, 1.1]) * (.75 + .5 * fbm(1024, 4, 20, 160, 1.)[..., None]) * (.55 + .45 * a.mean(2, keepdims=True) / a.mean())
        a = a * (1 - k) + moss * k
    if name == "litter":
        a = a * (1 + .25 * (fbm(1024, 3, 2, 12, 1.)[..., None] - .5))
    Image.fromarray(np.uint8(np.clip(a, 0, 1) * 255)).resize((size, size), Image.LANCZOS).save(OUT / f"{name}.jpg", quality=88)
    if name != "cut":  # bare earth on steep banks is drawn without relief
        Image.open(SRC / f"{source}_nor_gl.jpg").convert("RGB").resize((size, size), Image.LANCZOS).save(OUT / f"{name}_n.jpg", quality=88)
    print(name, source, (OUT / f"{name}.jpg").stat().st_size)
