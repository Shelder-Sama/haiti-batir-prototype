"""Planches de sprites (fond vert ou magenta) -> atlas assets/scenes/sprites.webp + données de scene.js.

Usage : python3 tools/build_sprites.py <dossier des planches> <dossier de sortie> [scene.js]
Dépendances : numpy, pillow.

Chaque planche est une grille 2 × 2 (cases en haut à gauche, haut droite, bas gauche, bas droite).
Pour chaque vue on indique : nom, type (taptap, moto, pieton, ane), sens de marche à l'écran
(g = vers le bas à gauche, d = vers le bas à droite, hg = vers le haut à gauche, hd = vers le haut
à droite) et txt = True si la vue porte des inscriptions (elle ne sera jamais retournée en miroir).

Le script détoure, étalonne les couleurs, puis MESURE sur chaque vue le contact au sol :
roues (deux points de contact visibles), pente de l'axe, emprise au sol, phares/feux. Les mesures
sont exprimées dans le repère « axe bas-gauche / haut-droite » (vues g et hd) ; les vues d et hg
sont mesurées après miroir. Avec un 3e argument, le bloc ATLAS de scene.js est réécrit.
"""
import json, os, re, sys
import numpy as np
from PIL import Image

SHEETS = [
    ('3.webp', [('taptap_rouge', 'taptap', 'g', True), ('taptap_bus_turquoise', 'taptap', 'g', True),
                None, ('taptap_bus_bleu', 'taptap', 'g', True)]),
    ('4.webp', [('moto_rouge_g', 'moto', 'g', False), ('moto_bleue_d', 'moto', 'd', False),
                ('moto_jaune_g', 'moto', 'g', False), None]),
    ('5.png', [('madan_sara_1', 'pieton', 'g', False), ('madan_sara_2', 'pieton', 'g', False),
               ('passant_1', 'pieton', 'g', False), ('passante_2', 'pieton', 'g', False)]),
    ('6.webp', [None, None, ('taptap_rouge_dos', 'taptap', 'hd', True), None]),
    ('7.webp', [('taptap_vert_g', 'taptap', 'g', True), ('taptap_vert_d', 'taptap', 'd', True),
                ('taptap_vert_hg', 'taptap', 'hg', True), ('taptap_vert_hd', 'taptap', 'hd', True)]),
    ('8.webp', [None, None, ('bus_turquoise_dos', 'taptap', 'hd', True), None]),
    ('9.webp', [None, None, ('bus_bleu_hg', 'taptap', 'hg', True), ('bus_bleu_hd', 'taptap', 'hd', True)]),
    ('10.webp', [('moto_charbon_g', 'moto', 'g', False), ('moto_charbon_d', 'moto', 'd', False),
                 ('moto_charbon_hg', 'moto', 'hg', False), ('moto_charbon_hd', 'moto', 'hd', False)]),
    ('11.webp', [('moto_bananes_g', 'moto', 'g', False), ('moto_bananes_d', 'moto', 'd', False),
                 ('moto_bananes_hg', 'moto', 'hg', False), ('moto_bananes_hd', 'moto', 'hd', False)]),
    ('12.webp', [('moto_ecolier_g', 'moto', 'g', False), ('moto_ecolier_d', 'moto', 'd', False),
                 ('moto_ecolier_hg', 'moto', 'hg', False), ('moto_ecolier_hd', 'moto', 'hd', False)]),
    ('13.webp', [('moto_verte_g', 'moto', 'g', False), ('moto_verte_d', 'moto', 'd', False), None, None]),
    ('14.png', [None, None, ('madan_sara_dos', 'pieton', 'hd', False), None]),
    ('15.webp', [('ane_g', 'ane', 'g', False), None, ('ane_hd', 'ane', 'hd', False), None]),
]
HEIGHT = {'taptap': 190, 'moto': 150, 'pieton': 150, 'ane': 150}


def key(q):
    """Détourage : fond vert pur ou magenta pur (détecté sur le coin)."""
    q = q.astype(np.float32)
    r, g, b = q[..., 0], q[..., 1], q[..., 2]
    c = q[2, 2]
    if c[1] > c[0] and c[1] > c[2]:          # fond vert
        dom = g - np.maximum(r, b)
        hard = g > 1.8 * np.maximum(r, b) + 20
        m = np.maximum(r, b)
        a = np.clip((130 - dom) / 40.0, 0, 1)
        a[hard] = 0
        q[..., 1] = np.where((a < 1) | (dom > 25), np.minimum(g, m + 25), g)
    else:                                     # fond magenta
        dom = np.minimum(r, b) - g
        hard = np.minimum(r, b) > 1.8 * g + 20
        a = np.clip((130 - dom) / 40.0, 0, 1)
        a[hard] = 0
        lim = g + 25
        sp = (a < 1) | (dom > 25)
        q[..., 0] = np.where(sp, np.minimum(r, lim + (r - b).clip(0)), r)
        q[..., 2] = np.where(sp, np.minimum(b, lim), b)
    return np.dstack([q, a * 255]).clip(0, 255).astype(np.uint8)


def grade(rgba):
    """Rapproche les couleurs de l'illustration (moins saturé, plus chaud)."""
    a = rgba.astype(np.float32)
    rgb = a[..., :3]
    lum = (rgb * [0.299, 0.587, 0.114]).sum(-1, keepdims=True)
    rgb = lum + (rgb - lum) * 0.86
    rgb = 128 + (rgb - 128) * 0.93
    rgb = rgb * [1.02, 0.99, 0.93]
    return np.dstack([rgb.clip(0, 255), a[..., 3:]]).astype(np.uint8)


def measure(alpha, kind, mirrored):
    """Contact au sol, en fractions de largeur/hauteur, repère « axe bas-gauche / haut-droite »."""
    m = alpha > 140
    if mirrored:
        m = m[:, ::-1]
    h, w = m.shape
    bottom = np.array([np.where(m[:, i])[0].max() if m[:, i].any() else -1 for i in range(w)], float)
    if kind in ('pieton', 'ane'):
        low = bottom > h * (0.9 if kind == 'pieton' else 0.8)
        xs = np.where(low)[0]
        cxm = (xs.min() + xs.max()) / 2 if kind == 'ane' else xs.mean()
        return {'a': [round(float(cxm) / w, 3), 0.955], 'foot': round(float(xs.max() - xs.min()) / w, 3)}
    ia = int(np.argmax(bottom))                                  # roue la plus basse (à gauche)
    # autre roue visible : point de l'enveloppe basse vu depuis la 1re roue (pente montante minimale),
    # pour ne pas confondre avec un repose-pied ou un pot d'échappement
    lo = ia + int(0.3 * w)
    xs = np.arange(lo, w); ok = bottom[lo:] >= 0
    rise = (bottom[ia] - bottom[lo:]) / np.maximum(xs - ia, 1)
    rise[~ok] = 1e9
    ib = int(xs[int(np.argmin(rise))]) if len(xs) else w - 1
    A = np.array([ia, bottom[ia]]); B = np.array([ib, bottom[ib]])
    L = B - A; n = float(np.hypot(*L))
    wide = 1.0 if kind == 'taptap' else 0.14
    Wv = np.array([-0.57, -0.32]) * n * wide                     # vers le côté opposé (haut-gauche)
    A0 = A - 0.16 * L; B0 = B + 0.12 * L
    quad = [A0, B0, B0 + Wv, A0 + Wv]
    cen = np.mean(quad, axis=0)
    wheels = [A, B] + ([A + 0.8 * Wv, B + 0.8 * Wv] if kind == 'taptap' else [])
    if kind == 'taptap':
        lamps = [A + np.array([-0.53, -0.34]) * n, A + np.array([-0.23, -0.21]) * n]
    else:
        lamps = [A + np.array([-0.05, -0.8]) * n]
    f = lambda p: [round(float(p[0]) / w, 3), round(float(p[1]) / h, 3)]
    return {'a': f(cen), 'sl': round(float(-L[1] / max(L[0], 1)), 3), 'L': round(n / h, 3),
            'q': [f(p) for p in quad], 'wh': [f(p) for p in wheels], 'lp': [f(p) for p in lamps]}


def main():
    src, out = sys.argv[1], sys.argv[2]
    items = []
    for fn, views in SHEETS:
        path = os.path.join(src, fn)
        if not os.path.exists(path):
            print('absent :', fn); continue
        im = np.asarray(Image.open(path).convert('RGB'))
        H, W, _ = im.shape
        for qi, v in enumerate(views):
            if not v: continue
            name, kind, dr, txt = v
            q = im[(qi // 2) * H // 2:(qi // 2 + 1) * H // 2, (qi % 2) * W // 2:(qi % 2 + 1) * W // 2]
            rgba = key(q)
            ys, xs = np.where(rgba[..., 3] > 20)
            rgba = grade(rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
            img = Image.fromarray(rgba, 'RGBA')
            s = HEIGHT[kind] / img.height
            img = img.resize((round(img.width * s), HEIGHT[kind]), Image.LANCZOS)
            mir = dr in ('d', 'hg')
            meta = {'k': kind, 'dir': dr, 'rear': dr in ('hg', 'hd'), 'txt': txt, 'm': mir}
            meta.update(measure(np.asarray(img)[..., 3], kind, mir))
            items.append((name, img, meta))
    # rangement en étagères
    AW = 1024; x = y = rowh = 0; atlas_meta = {}
    for name, img, meta in items:
        if x + img.width > AW: x = 0; y += rowh + 2; rowh = 0
        meta['r'] = [x, y, img.width, img.height]
        atlas_meta[name] = meta
        x += img.width + 2; rowh = max(rowh, img.height)
    atlas = Image.new('RGBA', (AW, y + rowh))
    for name, img, meta in items:
        atlas.paste(img, tuple(meta['r'][:2]))
    os.makedirs(out, exist_ok=True)
    atlas.save(os.path.join(out, 'sprites.webp'), 'WEBP', quality=86, method=6)
    js = 'var ATLAS = ' + json.dumps(atlas_meta, separators=(',', ':')).replace('},"', '},\n    "') + ';'
    open(os.path.join(out, 'atlas.js.txt'), 'w').write(js)
    chk = Image.new('RGBA', atlas.size, (200, 60, 200, 255)); chk.alpha_composite(atlas)
    chk.convert('RGB').save(os.path.join(out, 'preview.png'))
    if len(sys.argv) > 3:
        p = sys.argv[3]; s = open(p, encoding='utf-8').read()
        s2 = re.sub(r'// <atlas>.*?// </atlas>', '// <atlas> (généré par tools/build_sprites.py)\n  ' + js + '\n  // </atlas>', s, flags=re.S)
        assert s2 != s or '// <atlas>' in s, 'marqueurs // <atlas> absents de ' + p
        open(p, 'w', encoding='utf-8').write(s2)
    print(len(items), 'vues, atlas', atlas.size)


if __name__ == '__main__':
    main()
