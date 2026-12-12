#!/usr/bin/env python3
"""Construit les données géographiques RÉELLES de Jacmel pour la vue 3D.

Sources (ouvertes) :
  - Overture Maps (release ci-dessous) : contour de la commune et sections communales,
    bâtiments (OSM + Microsoft + Google), routes, cours d'eau, occupation du sol (ESA WorldCover).
    Licences : ODbL (données issues d'OSM), CDLA-Permissive 2.0 (autres).
  - Tuiles d'altitude « Terrarium » (AWS Open Data, Mapzen/Linux Foundation) :
    SRTM, GEBCO, etc. Relief et bathymétrie.

Produit :
  - data/jacmel3d.js   : window.JACMEL_3D = {...}  (grilles et géométries compactées en base64)
  - data/commune.json  : corrige la géographie (contour, côte, RN4, rivières, Marbial…) sans
                         toucher aux identifiants utilisés par le jeu.
  Lancer ensuite : node tools/build_data.mjs  (régénère data/commune.js)

Dépendances : python3 -m venv venv && venv/bin/pip install pyarrow shapely numpy pillow
Usage       : venv/bin/python tools/build_real_data.py --cache /chemin/cache
"""
import argparse, base64, heapq, json, math, os, random, sys, time, urllib.request
from collections import defaultdict

import numpy as np
import shapely
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box
from PIL import Image

RELEASE = '2026-11-18.0'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BBOX = (-72.66, 18.165, -72.355, 18.41)          # W, S, E, N (couvre toute la commune)
DEM_Z = 14

# ---------------------------------------------------------------- projection locale (mètres)
META = json.load(open(os.path.join(ROOT, 'data/commune.json'), encoding='utf-8'))
LAT0, LNG0 = META['meta']['center']
KLAT = 111320.0
KLNG = math.cos(math.radians(LAT0)) * 111320.0


def to_xz(lng, lat):
    return (np.asarray(lng) - LNG0) * KLNG, -(np.asarray(lat) - LAT0) * KLAT


def to_ll(x, z):
    return LAT0 - np.asarray(z) / KLAT, LNG0 + np.asarray(x) / KLNG


def geom_xz(g):
    return shapely.transform(g, lambda c: np.column_stack(to_xz(c[:, 0], c[:, 1])))


def b64(arr):
    return base64.b64encode(np.ascontiguousarray(arr).tobytes()).decode('ascii')


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- téléchargements
def fetch_overture(cache):
    import pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.fs as pfs, pyarrow.parquet as pq
    fs = pfs.S3FileSystem(anonymous=True, region='us-west-2')
    W, S, E, N = BBOX
    out = {}
    for theme, typ, cols in [
        ('divisions', 'division_area', ['id', 'names', 'subtype', 'class', 'geometry']),
        ('base', 'water', ['id', 'names', 'subtype', 'class', 'geometry']),
        ('base', 'land_cover', ['id', 'subtype', 'geometry']),
        ('base', 'land', ['id', 'subtype', 'class', 'geometry']),
        ('base', 'infrastructure', ['id', 'names', 'subtype', 'class', 'geometry']),
        ('transportation', 'segment', ['id', 'names', 'subtype', 'class', 'geometry']),
        ('buildings', 'building', ['id', 'geometry']),
    ]:
        p = os.path.join(cache, f'{theme}_{typ}.parquet')
        if not os.path.exists(p):
            log('Overture :', theme, typ, '…')
            d = ds.dataset(f'overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={typ}/', filesystem=fs, format='parquet')
            f = (pc.field('bbox', 'xmin') < E) & (pc.field('bbox', 'xmax') > W) & (pc.field('bbox', 'ymin') < N) & (pc.field('bbox', 'ymax') > S)
            pq.write_table(d.to_table(filter=f, columns=cols), p)
        out[typ] = pq.read_table(p).to_pylist()
        log(f'  {typ}: {len(out[typ])}')
    return out


def tile_x(lon):
    return (lon + 180) / 360 * 2 ** DEM_Z


def tile_y(lat):
    return (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * 2 ** DEM_Z


class DEM:
    """Mosaïque de tuiles Terrarium, échantillonnage bilinéaire."""
    def __init__(self, cache):
        W, S, E, N = BBOX
        self.x0, self.x1 = int(tile_x(W)), int(tile_x(E))
        self.y0, self.y1 = int(tile_y(N)), int(tile_y(S))
        d = os.path.join(cache, 'dem')
        os.makedirs(d, exist_ok=True)
        rows = []
        for y in range(self.y0, self.y1 + 1):
            row = []
            for x in range(self.x0, self.x1 + 1):
                p = os.path.join(d, f'{DEM_Z}_{x}_{y}.png')
                if not os.path.exists(p):
                    urllib.request.urlretrieve(f'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{DEM_Z}/{x}/{y}.png', p)
                a = np.asarray(Image.open(p).convert('RGB')).astype(np.float64)
                row.append(a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768)
            rows.append(np.hstack(row))
        self.h = np.vstack(rows)
        log('Relief : mosaïque', self.h.shape, 'min', round(self.h.min()), 'max', round(self.h.max()))

    def sample(self, lat, lng):
        px = (tile_x(np.asarray(lng)) - self.x0) * 256 - 0.5
        py = (tile_y(np.asarray(lat)) - self.y0) * 256 - 0.5
        px = np.clip(px, 0, self.h.shape[1] - 1.001)
        py = np.clip(py, 0, self.h.shape[0] - 1.001)
        i, j = np.floor(px).astype(int), np.floor(py).astype(int)
        tx, ty = px - i, py - j
        h = self.h
        return (h[j, i] * (1 - tx) + h[j, i + 1] * tx) * (1 - ty) + (h[j + 1, i] * (1 - tx) + h[j + 1, i + 1] * tx) * ty


# ---------------------------------------------------------------- utilitaires géométriques
def names(r):
    n = r.get('names') or {}
    return n.get('primary') or ''


def largest_polygon(g):
    if g.geom_type == 'Polygon':
        return g
    if g.geom_type == 'MultiPolygon':
        return max(g.geoms, key=lambda p: p.area)
    return None


def lines_of(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type == 'LineString':
        return [g]
    if g.geom_type in ('MultiLineString', 'GeometryCollection'):
        return [x for x in g.geoms if x.geom_type == 'LineString']
    if g.geom_type in ('Polygon', 'MultiPolygon'):
        return lines_of(g.boundary)
    return []


def ll_coords(line_xz, tol=0):
    """Ligne en mètres → [[lat, lng], …] arrondis à 5 décimales (format commune.json)."""
    g = line_xz.simplify(tol) if tol else line_xz
    c = np.asarray(g.coords)
    lat, lng = to_ll(c[:, 0], c[:, 1])
    return [[round(float(a), 5), round(float(b), 5)] for a, b in zip(lat, lng)]


def pack_lines(items):
    """[(code, code2, coords_xz)] → offsets/classes Uint32/Uint8 + Int16 (m) en base64."""
    pts, offs, cls, cls2 = [], [], [], []
    for c, c2, coords in items:
        offs.append(len(pts) // 2)
        for x, z in coords:
            pts += [int(round(x)), int(round(z))]
        cls.append(c)
        cls2.append(c2)
    offs.append(len(pts) // 2)
    return {'n': len(items), 'off': b64(np.array(offs, np.uint32)), 'cls': b64(np.array(cls, np.uint8)),
            'cls2': b64(np.array(cls2, np.uint8)), 'pts': b64(np.clip(np.array(pts, np.int32), -32767, 32767).astype(np.int16))}


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True, help='dossier de cache des téléchargements (hors du dépôt)')
    ap.add_argument('--no-commune', action='store_true', help='ne pas modifier data/commune.json')
    args = ap.parse_args()
    os.makedirs(args.cache, exist_ok=True)
    random.seed(42)
    t0 = time.time()

    ov = fetch_overture(args.cache)
    dem = DEM(args.cache)

    # --- divisions : commune, sections, terre ferme
    commune = sections = land = None
    secs = []
    for r in ov['division_area']:
        n, g = names(r), shapely.from_wkb(r['geometry'])
        if r['subtype'] == 'localadmin' and n == 'Commune Jacmel':
            commune = largest_polygon(g)
        elif r['subtype'] == 'neighborhood':
            secs.append((n, g))
    # trait de côte détaillé : polygones « land » d'Overture (dérivés des côtes OSM)
    lands = [shapely.from_wkb(r['geometry']) for r in ov['land'] if r['subtype'] == 'land' and r['class'] in ('land', 'island')]
    land = shapely.union_all(lands) if lands else None
    assert commune is not None and land is not None, 'commune ou terre introuvable'
    commune_xz = geom_xz(commune)
    sections = [(n, largest_polygon(geom_xz(g))) for n, g in secs
                if commune.contains(largest_polygon(g).representative_point())]
    log('Sections communales :', ', '.join(n for n, _ in sections))
    land_clip = land.intersection(box(*BBOX).buffer(0.02))
    land_xz = geom_xz(land_clip)
    cb = commune_xz.bounds
    log(f'Commune : {commune_xz.area / 1e6:.0f} km², emprise x {cb[0]:.0f}..{cb[2]:.0f} z {cb[1]:.0f}..{cb[3]:.0f}')

    # --- occupation du sol (polygones, en mètres)
    LC = {'forest': 1, 'shrub': 2, 'grass': 3, 'crop': 4, 'barren': 5, 'urban': 6, 'wetland': 7, 'mangrove': 7}
    lcpolys = [(LC.get(r['subtype'], 3), geom_xz(shapely.from_wkb(r['geometry']))) for r in ov['land_cover']]

    # --- grilles de relief
    def grid(x0, x1, z0, z1, step):
        xs = np.arange(x0, x1 + 0.1, step)
        zs = np.arange(z0, z1 + 0.1, step)
        X, Z = np.meshgrid(xs, zs)
        X, Z = X.ravel(), Z.ravel()
        lat, lng = to_ll(X, Z)
        h = dem.sample(lat, lng)
        onland = shapely.contains_xy(land_xz, X, Z)
        sea = ~onland
        if sea.any():
            d = shapely.distance(shapely.points(X[sea], Z[sea]), land_xz.boundary)
            hs = -(0.6 + np.minimum(d, 2500) * 0.025)
            h[sea] = np.maximum(np.minimum(h[sea], hs), -250)
        h[onland] = np.maximum(h[onland], 0.4)
        lc = np.full(X.shape, 3, np.uint8)
        lc[sea] = 8
        for code, poly in lcpolys:
            bx = poly.bounds
            m = (X >= bx[0]) & (X <= bx[2]) & (Z >= bx[1]) & (Z <= bx[3]) & onland
            if m.any():
                inside = shapely.contains_xy(poly, X[m], Z[m])
                idx = np.nonzero(m)[0][inside]
                lc[idx] = code
        return {'x0': float(xs[0]), 'z0': float(zs[0]), 'step': step, 'nx': len(xs), 'nz': len(zs),
                'h': b64(np.clip(np.round(h * 10), -32000, 32000).astype(np.int16)), 'lc': b64(lc)}, h, X, Z

    M = 1200
    cx0 = math.floor((cb[0] - M) / 100) * 100
    cx1 = math.ceil((cb[2] + M) / 100) * 100
    cz0 = math.floor((cb[1] - M) / 100) * 100
    cz1 = math.ceil((cb[3] + 2500) / 100) * 100
    coarse, hc, Xc, Zc = grid(cx0, cx1, cz0, cz1, 100)
    fine, hf, Xf, Zf = grid(-2600, 2600, -3000, 1000, 20)
    log(f'Grilles : commune {coarse["nx"]}×{coarse["nz"]} (100 m), ville {fine["nx"]}×{fine["nz"]} (20 m)')

    # --- eau
    rivers, water_areas = [], []
    WCLS = {'river': 0, 'stream': 1, 'canal': 2, 'drain': 2}
    river_names = []
    for r in ov['water']:
        g = shapely.from_wkb(r['geometry'])
        sub, cl = r['subtype'], r['class']
        if g.geom_type in ('LineString', 'MultiLineString') and cl in WCLS:
            n = names(r)
            if n and n not in river_names:
                river_names.append(n)
            ni = river_names.index(n) + 1 if n else 0
            for ln in lines_of(geom_xz(g)):
                ln = ln.simplify(3)
                rivers.append((WCLS[cl], min(ni, 255), list(ln.coords)))
        elif g.geom_type in ('Polygon', 'MultiPolygon') and sub in ('river', 'water', 'pond', 'lake', 'reservoir') :
            for p in (g.geoms if g.geom_type == 'MultiPolygon' else [g]):
                pp = geom_xz(p).simplify(3)
                if pp.area > 200:
                    water_areas.append((0, 0, list(pp.exterior.coords)))
    log(f'Eau : {len(rivers)} tronçons, {len(water_areas)} surfaces')

    # --- routes
    RCLS = {'primary': 0, 'secondary': 1, 'tertiary': 2, 'residential': 3, 'unclassified': 4, 'living_street': 3,
            'service': 5, 'track': 6, 'path': 7, 'footway': 7, 'steps': 7}
    SPEED = {0: 1.0, 1: 0.9, 2: 0.8, 3: 0.55, 4: 0.6, 5: 0.4, 6: 0.35}
    roads, road_names, segs = [], [], []
    for r in ov['segment']:
        if r['subtype'] != 'road' or r['class'] not in RCLS:
            continue
        c = RCLS[r['class']]
        g = geom_xz(shapely.from_wkb(r['geometry']))
        n = names(r)
        if n and n not in road_names:
            road_names.append(n)
        ni = road_names.index(n) + 1 if n else 0
        coords = list(g.simplify(1.5).coords)
        roads.append((c, min(ni, 255), coords))
        if c <= 6:
            segs.append((c, n, list(g.coords)))
    log(f'Routes : {len(roads)} tronçons')

    # graphe routier pour les itinéraires
    nodes, adj = {}, defaultdict(list)

    def nid(p):
        k = (round(p[0] * 2), round(p[1] * 2))
        if k not in nodes:
            nodes[k] = (p[0], p[1])
        return k
    for c, n, coords in segs:
        for i in range(len(coords) - 1):
            a, b = nid(coords[i]), nid(coords[i + 1])
            if a == b:
                continue
            L = math.dist(coords[i], coords[i + 1])
            w = L / SPEED.get(c, 0.5)
            seg = [coords[i], coords[i + 1]]
            adj[a].append((b, w, seg, c, n))
            adj[b].append((a, w, seg[::-1], c, n))
    # plus grande composante connexe (évite les tronçons isolés)
    comp, best = {}, None
    for k0 in nodes:
        if k0 in comp:
            continue
        stack, members = [k0], []
        comp[k0] = k0
        while stack:
            u = stack.pop()
            members.append(u)
            for v, *_ in adj[u]:
                if v not in comp:
                    comp[v] = k0
                    stack.append(v)
        if best is None or len(members) > len(best):
            best = members
    node_keys = best
    node_xy = np.array([nodes[k] for k in node_keys])
    log(f'Graphe routier : {len(node_keys)} nœuds connectés sur {len(nodes)}')

    def nearest_node(x, z, maxc=None):
        d = np.hypot(node_xy[:, 0] - x, node_xy[:, 1] - z)
        return node_keys[int(np.argmin(d))]

    def route(a, b):
        dist, prev = {a: 0}, {}
        pq = [(0, a)]
        while pq:
            d, u = heapq.heappop(pq)
            if u == b:
                break
            if d > dist.get(u, 1e18):
                continue
            for v, w, coords, c, n in adj[u]:
                nd = d + w
                if nd < dist.get(v, 1e18):
                    dist[v] = nd
                    prev[v] = (u, coords, n)
                    heapq.heappush(pq, (nd, v))
        if b not in prev:
            return None, []
        out, nm, u = [], [], b
        while u != a:
            p, coords, n = prev[u]
            out = [coords[0]] + out if out else list(coords)
            nm.append(n)
            u = p
        return LineString(out), nm

    # --- lieux du jeu (POI) et repères réels
    pois = {p['id']: p for p in META['pois']}

    def poi_xz(pid):
        p = pois[pid]
        x, z = to_xz(p['lng'], p['lat'])
        return float(x), float(z)

    # Marbial : cœur du bourg = zone la plus dense en bâtiments de la 5e section
    bld = ov['building']
    bgeo = shapely.from_wkb([r['geometry'] for r in bld])
    bgeo = np.array([largest_polygon(g) for g in bgeo], dtype=object)
    ok = np.array([g is not None for g in bgeo])
    bgeo = geom_xz(bgeo[ok])
    bc = shapely.centroid(bgeo)
    bx, bz = shapely.get_x(bc), shapely.get_y(bc)
    sec = {n: p for n, p in sections}

    def densest(poly, cell=300):
        m = shapely.contains_xy(poly, bx, bz)
        if not m.any():
            c = poly.representative_point()
            return c.x, c.y
        H, xe, ze = np.histogram2d(bx[m], bz[m], bins=[max(1, int((poly.bounds[2] - poly.bounds[0]) / cell)),
                                                      max(1, int((poly.bounds[3] - poly.bounds[1]) / cell))])
        i, j = np.unravel_index(np.argmax(H), H.shape)
        cx, cz = (xe[i] + xe[i + 1]) / 2, (ze[j] + ze[j + 1]) / 2
        mm = m & (np.hypot(bx - cx, bz - cz) < cell)
        return float(bx[mm].mean()), float(bz[mm].mean())
    marbial_sec = next((p for n, p in sections if 'Marbial' in n), None)
    montagne_sec = next((p for n, p in sections if 'La Montagne' in n), None)
    mbx, mbz = densest(marbial_sec) if marbial_sec else poi_xz('marbial')
    log(f'Bourg de Marbial ≈ {to_ll(mbx, mbz)}')

    # Bassin Bleu : bassins nommés (Bassin Clair, Bassin Palmiste…)
    bassins = [geom_xz(shapely.from_wkb(r['geometry'])) for r in ov['water'] if names(r).startswith('Bassin ')]
    bassin_xz = None
    if bassins:
        c = shapely.centroid(shapely.union_all([shapely.centroid(b) for b in bassins]))
        bassin_xz = (c.x, c.y)

    # Corrections des lieux mal placés (positions approximatives d'origine)
    moved = {}
    if marbial_sec is not None:
        moved['marbial'] = (mbx, mbz)
        moved['cs_marbial'] = (mbx + 140, mbz + 60)
        moved['ecole_marbial'] = (mbx - 150, mbz - 80)
    if montagne_sec is not None:
        mx, mz = densest(montagne_sec)
        moved['dispensaire_montagne'] = (mx, mz)
    if bassin_xz:
        moved['bassin_bleu'] = bassin_xz
    for pid, (x, z) in moved.items():
        lat, lng = to_ll(x, z)
        pois[pid]['lat'], pois[pid]['lng'] = round(float(lat), 5), round(float(lng), 5)

    # --- ancrage des bâtiments emblématiques sur de vraies emprises
    area = shapely.area(bgeo)
    obb = shapely.oriented_envelope(bgeo)
    ANCHOR = {  # type → (rayon de recherche m, surface mini m²)
        'market': (130, 300), 'church': (120, 250), 'townhall': (110, 200), 'health': (140, 150),
        'school': (140, 200), 'energy': (160, 150), 'water': (120, 80), 'bank': (80, 120), 'culture': (80, 100),
    }
    NOMODEL = {'village'}
    DEFAULT_R = {'square': 24, 'port': 14, 'tourism': 14, 'transport': 20, 'airport': 30}
    tree = shapely.STRtree(bgeo)
    removed = np.zeros(len(bgeo), bool)
    anchors = {}

    def obb_params(g):
        c = np.asarray(g.exterior.coords)[:4]
        e1, e2 = c[1] - c[0], c[2] - c[1]
        l1, l2 = np.hypot(*e1), np.hypot(*e2)
        e = e1 if l1 >= l2 else e2
        return max(l1, l2), min(l1, l2), math.atan2(-e[1], e[0])

    def road_angle(x, z):
        best, ang = 1e9, 0.0
        for c, n, coords in segs:
            if c > 4:
                continue
            for i in range(len(coords) - 1):
                (ax, az), (bx_, bz_) = coords[i], coords[i + 1]
                if abs(ax - x) > 80 and abs(bx_ - x) > 80:
                    continue
                d = LineString([coords[i], coords[i + 1]]).distance(Point(x, z))
                if d < best:
                    best, ang = d, math.atan2(-(bz_ - az), bx_ - ax)
        return ang if best < 60 else 0.0

    # infrastructures réelles : piste et aire de l'aéroport, wharfs
    infra = {'runway': [], 'taxiway': [], 'apron': [], 'pier': []}
    for r in ov['infrastructure']:
        if r['class'] in infra:
            g = geom_xz(shapely.from_wkb(r['geometry']))
            infra[r['class']].append(g)
    runway = infra['runway'][0] if infra['runway'] else None

    used = set()
    for pid, p in pois.items():
        t = p['type']
        x, z = poi_xz(pid)
        if t in NOMODEL:
            continue
        a = None
        if t in ANCHOR and not (t == 'health' and pid != 'hopital') and not (t == 'school' and pid == 'ecole_marbial'):
            R, amin = ANCHOR[t]
            cand = [i for i in tree.query(Point(x, z).buffer(R)) if area[i] >= amin and i not in used]
            if cand:
                i = max(cand, key=lambda k: area[k] - 0.5 * math.hypot(bx[k] - x, bz[k] - z))
                L, Wd, ang = obb_params(obb[i])
                a = {'x': round(float(bx[i]), 1), 'z': round(float(bz[i]), 1), 'l': round(L, 1), 'w': round(Wd, 1), 'a': round(ang, 3)}
                used.add(i)
                zone = obb[i].buffer(3)
        if a is None:
            a = {'x': round(x, 1), 'z': round(z, 1), 'a': round(road_angle(x, z), 3)}
            zone = Point(x, z).buffer(DEFAULT_R.get(t, 16))
            if t == 'airport' and runway is not None:
                zone = zone.union(runway.buffer(30))
                for ap in infra['apron']:
                    zone = zone.union(ap.buffer(5))
                c0, c1 = runway.coords[0], runway.coords[-1]
                a['a'] = round(math.atan2(-(c1[1] - c0[1]), c1[0] - c0[0]), 3)
            if t == 'port':
                for pr in infra['pier']:
                    zone = zone.union(pr.buffer(4))
        anchors[pid] = a
        for i in tree.query(zone):
            if shapely.intersects(bgeo[i], zone):
                removed[i] = True
    log(f'Lieux ancrés sur une vraie emprise : {sum(1 for a in anchors.values() if "l" in a)} / {len(anchors)} ; bâtiments retirés : {removed.sum()}')

    # --- bâtiments : emprises détaillées en ville, boîtes orientées ailleurs
    inside = shapely.contains_xy(commune_xz.buffer(600), bx, bz) & ~removed
    dist = np.hypot(bx, bz)
    heritage = Polygon([to_xz(c[1], c[0]) for c in next(zz['coords'] for zz in META['zones'] if zz['id'] == 'zone_centre_historique')])
    in_her = shapely.contains_xy(heritage, bx, bz)
    R_DET = 1700
    det_hdr, det_pts, rur = [], [], []
    rng = np.random.default_rng(7)
    for i in np.nonzero(inside)[0]:
        g, A = bgeo[i], area[i]
        if A < 6:
            continue
        r = rng.random(4)
        town = dist[i] < 2200
        # étages : pas de donnée de hauteur dans Overture pour Jacmel → estimation
        if A < 35:
            fl = 1
        elif A < 120:
            fl = 2 if (in_her[i] and r[0] < 0.55) or (town and r[0] < 0.18) else 1
        elif A < 350:
            fl = 2 if r[0] < (0.75 if town else 0.3) else 1
        else:
            fl = 3 if town and r[0] < 0.35 else 2
        L, Wd, ang = obb_params(obb[i])
        fill = A / max(L * Wd, 1)
        tin = r[1] < (0.62 if in_her[i] else (0.42 if town else 0.72))
        roof = 0 if not tin else (1 if fill > 0.78 and A < 260 else 2)   # 0 béton plat, 1 tôle 2 pans, 2 tôle plate
        wall = int(r[2] * 16)
        rcol = int(r[3] * 8)
        flags = fl | (roof << 2) | (int(in_her[i]) << 4)
        if dist[i] < R_DET:
            gs = g.simplify(0.35)
            gs = largest_polygon(gs) if gs.geom_type != 'Polygon' else gs
            c = np.asarray(gs.exterior.coords)[:-1] if gs is not None else []
            if len(c) < 3 or len(c) > 30:
                c = np.asarray(obb[i].exterior.coords)[:-1]
            det_hdr += [len(c), flags, wall, rcol]
            det_pts += list(np.round(c.ravel() * 4).astype(int))
        else:
            rur += [int(round(bx[i])), int(round(bz[i])), int(min(L, 60) * 4), int(min(Wd, 60) * 4),
                    int(((ang % math.pi) / math.pi) * 255) & 255, flags | (wall << 8) & 0]
    det_hdr = np.array(det_hdr, np.uint8)
    det_pts = np.clip(np.array(det_pts, np.int64), -32767, 32767).astype(np.int16)
    rur = np.array(rur, np.int64).reshape(-1, 6)
    rural = {'n': len(rur), 'xz': b64(rur[:, :2].astype(np.int16)), 'wl': b64(np.clip(rur[:, 2:4], 0, 255).astype(np.uint8)),
             'a': b64(rur[:, 4].astype(np.uint8))}
    log(f'Bâtiments : {len(det_hdr) // 4} emprises détaillées (< {R_DET} m), {len(rur)} maisons rurales')

    # --- itinéraires (véhicules et flux)
    mk = nearest_node(*poi_xz('marche_fer'))
    routes = []

    def add_route(rid, kind, a, b):
        ln, nm = route(a, b)
        if ln is None or ln.length < 200:
            log('  itinéraire impossible :', rid)
            return None
        routes.append({'id': rid, 'kind': kind, 'p': [int(round(v)) for xy in ln.simplify(2).coords for v in xy]})
        return ln, nm
    keyset = set(node_keys)
    rn4_nodes = [k for k in node_keys if any('Nationale' in (n or '') for *_, n in adj[k])
                 and commune_xz.contains(Point(*nodes[k]))]
    res = {}
    if rn4_nodes:
        north = min(rn4_nodes, key=lambda k: nodes[k][1])
        res['rn4'] = add_route('rn4', 'import', north, mk)
    res['marbial'] = add_route('marbial', 'agri', nearest_node(mbx, mbz), mk)
    res['airport'] = add_route('airport', 'tourism', nearest_node(*poi_xz('aeroport')), nearest_node(*poi_xz('place_toussaint')))
    res['port'] = add_route('port', 'sea', nearest_node(*poi_xz('port')), mk)
    main_nodes = [k for k in node_keys if commune_xz.buffer(-200).contains(Point(*nodes[k]))
                  and any(c <= 1 for _, _, _, c, _ in adj[k])]
    if main_nodes:
        west = min(main_nodes, key=lambda k: nodes[k][0])
        east = max(main_nodes, key=lambda k: nodes[k][0])
        res['west'] = add_route('west', 'road', west, mk)
        res['east'] = add_route('east', 'road', east, mk)
    town_nodes = [k for k in node_keys if math.hypot(*nodes[k]) < 1500 and any(c <= 3 for _, _, _, c, _ in adj[k])]
    rnd = random.Random(3)
    nloop = 0
    for _ in range(80):
        if nloop >= 10:
            break
        a, b = rnd.sample(town_nodes, 2)
        if math.dist(nodes[a], nodes[b]) > 700 and add_route(f'ville{nloop}', 'town', a, b):
            nloop += 1
    log(f'Itinéraires : {len(routes)}')

    # --- contours et côte
    def ring(poly, tol):
        return [[int(round(x)), int(round(z))] for x, z in poly.simplify(tol).exterior.coords]
    coast_lines = [ln for ln in lines_of(land_xz.boundary.intersection(box(cx0, cz0, cx1, cz1)))
                   if ln.length > 300]
    out = {
        'meta': {
            'origin': [LAT0, LNG0], 'release': RELEASE, 'generated': time.strftime('%Y-%m-%d'),
            'sources': ['Overture Maps ' + RELEASE + ' (OpenStreetMap ODbL, Microsoft & Google bâtiments, ESA WorldCover)',
                        'Tuiles d\'altitude Terrarium (AWS Open Data / Mapzen : SRTM, GEBCO…)'],
            'notes': ['Hauteurs des bâtiments estimées (aucune donnée de hauteur disponible).',
                      'Bathymétrie proche du rivage simplifiée.']
        },
        'coarse': coarse, 'fine': fine,
        'commune': ring(commune_xz, 25),
        'sections': [{'name': n, 'ring': ring(p, 40), 'label': [int(p.representative_point().x), int(p.representative_point().y)]}
                     for n, p in sections],
        'coast': [[[int(round(x)), int(round(z))] for x, z in ln.simplify(8).coords] for ln in coast_lines],
        'rivers': pack_lines(rivers), 'riverNames': river_names,
        'waterAreas': pack_lines(water_areas),
        'roads': pack_lines(roads), 'roadNames': road_names,
        'bDetail': {'n': len(det_hdr) // 4, 'hdr': b64(det_hdr), 'pts': b64(det_pts)},
        'bRural': rural,
        'anchors': anchors,
        'infra': {
            'runway': [[int(round(v)) for xy in g.coords for v in xy] for g in infra['runway']],
            'taxiway': [[int(round(v)) for xy in g.coords for v in xy] for g in infra['taxiway']],
            'apron': [ring(g, 1) for g in infra['apron'] if g.geom_type == 'Polygon'],
            'pier': [[[round(x, 1), round(z, 1)] for x, z in g.simplify(0.5).exterior.coords] for g in infra['pier'] if g.geom_type == 'Polygon'],
        },
        'routes': routes,
    }
    js = '// Généré par tools/build_real_data.py — ne pas modifier à la main.\nwindow.JACMEL_3D = ' + json.dumps(out, separators=(',', ':'), ensure_ascii=False) + ';\n'
    open(os.path.join(ROOT, 'data/jacmel3d.js'), 'w', encoding='utf-8').write(js)
    log(f'data/jacmel3d.js : {len(js) / 1e6:.2f} Mo')

    if not args.no_commune:
        update_commune(commune_xz, coast_lines, segs, ov, res, pois, marbial_sec, (mbx, mbz), out)
    log(f'Terminé en {time.time() - t0:.0f} s')


def update_commune(commune_xz, coast_lines, segs, ov, res, pois, marbial_sec, marbial_xz, out):
    """Corrige data/commune.json avec la géographie réelle (identifiants inchangés)."""
    C = META
    C['meta']['source'] = ('Overture Maps ' + RELEASE + ' (OpenStreetMap ODbL, Microsoft/Google, ESA WorldCover) et relief Terrarium, '
                           'via tools/build_real_data.py ; zones de jeu et quelques lieux approximatifs (champ approx).')
    C['meta']['generated'] = time.strftime('%Y-%m-%d')
    C['meta']['regenerate'] = 'venv/bin/python tools/build_real_data.py --cache <dossier> puis node tools/build_data.mjs'
    C['meta']['notes'] = [
        'Contour de la commune, trait de côte, RN4, avenue Baranquilla, Grande Rivière et Gosseline : géométries réelles (Overture/OSM).',
        'Les lieux marqués approx: true ont une position approximative (à vérifier sur le terrain).',
        'Les zones inondables et le centre historique sont des zones de jeu tracées à la main.',
        'Les ravines urbaines de Bas-Ville et de l\'Ouest sont indicatives.']
    b = commune_xz.bounds
    s, w = to_ll(b[0], b[3])
    n, e = to_ll(b[2], b[1])
    C['meta']['bounds'] = [[round(float(s), 4), round(float(w), 4)], [round(float(n), 4), round(float(e), 4)]]
    C['boundary'] = {'name': 'Commune de Jacmel (limites Overture / OSM)', 'coords': [[round(float(la), 5), round(float(lo), 5)]
                     for la, lo in zip(*to_ll(*np.asarray(commune_xz.simplify(60).exterior.coords).T))]}
    if coast_lines:
        main = max(coast_lines, key=lambda l: l.intersection(commune_xz.buffer(3000)).length)
        C['coastline'] = {'name': 'Littoral (Overture / OSM)', 'coords': ll_coords(main, 40)}

    def merged(pred, src):
        ls = [LineString(c) for cl, n, c in src if pred(n or '')]
        if not ls:
            return None
        m = shapely.line_merge(MultiLineString(ls))
        return max(lines_of(m), key=lambda l: l.length)
    wsegs = []
    for r in ov['water']:
        g = shapely.from_wkb(r['geometry'])
        if g.geom_type in ('LineString', 'MultiLineString'):
            for ln in lines_of(geom_xz(g)):
                wsegs.append((0, names(r), list(ln.coords)))
    upd = {
        'grande_riviere': merged(lambda n: n.lower().startswith('grande rivière de jacmel'), wsegs),
        'gosseline': merged(lambda n: 'gosseline' in n.lower(), wsegs),
    }
    for wv in C['waterways']:
        g = upd.get(wv['id'])
        if g is not None:
            wv['coords'] = ll_coords(g, 15)
            wv.pop('approx', None)
    rupd = {'rn4': merged(lambda n: 'Nationale' in n, segs), 'av_barranquilla': merged(lambda n: 'Baranquilla' in n, segs)}
    for key, rid in [('marbial', 'route_marbial'), ('east', 'route_marigot'), ('west', 'route_bainet')]:
        if res.get(key):
            rupd[rid] = res[key][0]
    rnames = {'av_barranquilla': 'Avenue Baranquilla'}
    if res.get('west'):
        nm = [x for x in res['west'][1] if x]
        if nm:
            rnames['route_bainet'] = max(set(nm), key=nm.count) + ' (vers l\'ouest)'
    if res.get('east'):
        nm = [x for x in res['east'][1] if x]
        if nm:
            rnames['route_marigot'] = max(set(nm), key=nm.count) + ' (vers l\'est)'
    for rd in C['roads']:
        g = rupd.get(rd['id'])
        if g is not None:
            rd['coords'] = ll_coords(g, 12)
            rd.pop('approx', None)
        if rd['id'] in rnames:
            rd['name'] = rnames[rd['id']]
    # lieux déplacés
    for p in C['pois']:
        q = pois[p['id']]
        if (q['lat'], q['lng']) != (p['lat'], p['lng']):
            p['lat'], p['lng'], p['approx'] = q['lat'], q['lng'], True
    # zone des mornes = section communale de Marbial
    if marbial_sec is not None:
        for z in C['zones']:
            if z['id'] == 'zone_mornes':
                z['name'] = 'Mornes de Marbial (5e section communale)'
                z['coords'] = [[round(float(la), 5), round(float(lo), 5)]
                               for la, lo in zip(*to_ll(*np.asarray(marbial_sec.simplify(120).exterior.coords).T))][:-1]
                z.pop('approx', None)
    mla, mlo = to_ll(*marbial_xz)
    for h in C['economy']['hubs']:
        if h['id'] == 'hub_marbial':
            h['center'] = [round(float(mla), 5), round(float(mlo), 5)]
    rmap = {r['id']: r for r in out['routes']}
    for f in C['economy']['flows']:
        key = {'flux_marbial': 'marbial', 'flux_port': 'port', 'flux_tourisme': 'airport'}.get(f['id'])
        if key and key in rmap:
            p = rmap[key]['p']
            f['coords'] = ll_coords(LineString(list(zip(p[0::2], p[1::2]))), 20)
    for o in C['energy']['offgrid']:
        o['center'] = [round(float(mla), 5), round(float(mlo), 5)]
        o['radius'] = 6000
    open(os.path.join(ROOT, 'data/commune.json'), 'w', encoding='utf-8').write(compact_json(C) + '\n')
    log('data/commune.json mis à jour')


def compact_json(o, ind=''):
    """JSON indenté, mais listes de nombres / de coordonnées sur une ligne."""
    nxt = ind + '  '
    if isinstance(o, dict):
        if not o:
            return '{}'
        return '{\n' + ',\n'.join(nxt + json.dumps(k, ensure_ascii=False) + ': ' + compact_json(v, nxt) for k, v in o.items()) + '\n' + ind + '}'
    if isinstance(o, list):
        if all(not isinstance(v, (dict, list)) for v in o) or all(isinstance(v, list) and all(not isinstance(w, (dict, list)) for w in v) for v in o):
            return json.dumps(o, ensure_ascii=False, separators=(',', ':'))
        return '[\n' + ',\n'.join(nxt + compact_json(v, nxt) for v in o) + '\n' + ind + ']'
    return json.dumps(o, ensure_ascii=False)


if __name__ == '__main__':
    main()
