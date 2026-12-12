"""Planches de sprites sur fond vert -> atlas assets/scenes/sprites.webp (scene.js).

Usage : python3 tools/build_sprites.py <dossier des planches 3.webp 4.webp 5.png> <dossier de sortie>
Dépendances : numpy, pillow.
"""
import sys, json, numpy as np
from PIL import Image
src = sys.argv[1]; out = sys.argv[2]
def key(path, names):
    im = np.asarray(Image.open(path).convert('RGB')).astype(np.float32)
    H, W, _ = im.shape
    res = []
    for qi, name in enumerate(names):
        if not name: continue
        y0 = (qi // 2) * H // 2; x0 = (qi % 2) * W // 2
        q = im[y0:y0 + H // 2, x0:x0 + W // 2].copy()
        r, g, b = q[..., 0], q[..., 1], q[..., 2]
        dom = g - np.maximum(r, b)
        # alpha: pure background has dom ~ 200+; keep objects
        a = np.clip((130 - dom) / 40.0, 0, 1)
        m = np.maximum(r, b)
        q[..., 1] = np.where((a < 1) | (dom > 25), np.minimum(g, m + 25), g)
        rgba = np.dstack([q, a * 255]).clip(0, 255).astype(np.uint8)
        ys, xs = np.where(rgba[..., 3] > 20)
        rgba = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        res.append((name, Image.fromarray(rgba, 'RGBA')))
    return res
items = []
items += key(src + '/3.webp', ['taptap_rouge', 'taptap_bus_turquoise', 'taptap_vert', 'taptap_bus_bleu'])
items += key(src + '/4.webp', ['moto_rouge_g', 'moto_bleue_d', 'moto_jaune_g', 'moto_verte_d'])
items += key(src + '/5.png', ['madan_sara_1', 'madan_sara_2', 'passant_1', 'passante_2'])
# étalonnage : rapprocher les couleurs de l'illustration (moins saturé, plus chaud)
def grade(im):
    a = np.asarray(im).astype(np.float32)
    rgb, al = a[..., :3], a[..., 3:]
    lum = (rgb * [0.299, 0.587, 0.114]).sum(-1, keepdims=True)
    rgb = lum + (rgb - lum) * 0.86            # saturation
    rgb = 128 + (rgb - 128) * 0.93            # contraste
    rgb = rgb * [1.02, 0.99, 0.93]            # teinte chaude
    return Image.fromarray(np.dstack([rgb.clip(0, 255), al]).astype(np.uint8), 'RGBA')
items = [(n, grade(im)) for n, im in items]
# downscale to max height 150 (vehicles 190)
packed = []
for n, im in items:
    s = (190 if n.startswith('taptap') else 150) / im.height
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    packed.append((n, im))
W = 1024; x = y = 0; rowh = 0; rects = {}
for n, im in packed:
    if x + im.width > W: x = 0; y += rowh + 2; rowh = 0
    rects[n] = [x, y, im.width, im.height]; x += im.width + 2; rowh = max(rowh, im.height)
atlas = Image.new('RGBA', (W, y + rowh))
for n, im in packed: atlas.paste(im, tuple(rects[n][:2]))
atlas.save(out + '/sprites.webp', 'WEBP', quality=88, method=6)
json.dump(rects, open(out + '/rects.json', 'w'))
# preview on checker
chk = Image.new('RGBA', atlas.size, (200, 60, 200, 255)); chk.alpha_composite(atlas); chk.convert('RGB').save(out + '/preview.png')
print(rects, atlas.size)
