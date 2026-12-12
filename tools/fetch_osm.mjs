// Récupère les vraies données OpenStreetMap de Jacmel via l'API Overpass et met à
// jour data/commune.json SANS casser les identifiants utilisés par le jeu.
//
// Usage : node tools/fetch_osm.mjs [--endpoint https://overpass-api.de/api/interpreter] [--dry]
//
// Stratégie :
//  - limites communales : relation administrative "Jacmel" (remplace l'enveloppe approx.)
//  - routes principales (primary/secondary/tertiary/trunk) : fusionnées par nom/ref
//  - cours d'eau (river/stream) : fusionnés par nom
//  - lieux (écoles, santé, marché, port, mairie...) : un lieu déjà connu du jeu est
//    reconnu par son nom (MATCH ci-dessous) et voit ses coordonnées corrigées ;
//    les autres sont ajoutés avec un id "osm_<type>_<n>".
//  - zones, énergie et économie (couches de jeu) sont conservées telles quelles.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const endpoint = args.includes('--endpoint') ? args[args.indexOf('--endpoint') + 1]
  : 'https://overpass-api.de/api/interpreter';
const dry = args.includes('--dry');

// Boîte englobante de la commune (sud, ouest, nord, est)
const BBOX = '18.215,-72.625,18.365,-72.48';

const QUERY = `
[out:json][timeout:90];
(
  relation["boundary"="administrative"]["name"="Jacmel"](${BBOX});
)->.limite;
.limite out geom;
(
  way["highway"~"^(trunk|primary|secondary|tertiary)$"](${BBOX});
  way["waterway"~"^(river|stream)$"](${BBOX});
  nwr["amenity"~"^(school|college|university|hospital|clinic|doctors|marketplace|townhall|bank|place_of_worship)$"](${BBOX});
  nwr["healthcare"](${BBOX});
  nwr["harbour"](${BBOX});
  nwr["landuse"="harbour"](${BBOX});
  nwr["aeroway"="aerodrome"](${BBOX});
  nwr["power"="plant"](${BBOX});
);
out center geom;
`;

// Correspondance nom OSM → id de jeu
const MATCH = [
  [/march[ée].*fer|iron market/i, 'marche_fer'],
  [/h[ôo]tel de ville|mairie/i, 'mairie'],
  [/saint[- ]michel/i, 'hopital'],
  [/pinchinat/i, 'lycee_pinchinat'],
  [/upsej|universit[ée].*sud[- ]est/i, 'upsej'],
  [/cath[ée]drale/i, 'cathedrale'],
  [/cin[ée] institute/i, 'cine_institute'],
  [/fosaj/i, 'fosaj'],
  [/a[ée]roport|airport/i, 'aeroport'],
  [/wharf|port de jacmel/i, 'port'],
  [/marbial/i, 'cs_marbial'],
];

const r5 = (x) => Math.round(x * 1e5) / 1e5;

// Douglas-Peucker simple (tolérance en degrés, ~0.0002 ≈ 20 m)
function simplify(pts, tol = 0.0002) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let maxD = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], a, b);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= tol) return [a, b];
  return simplify(pts.slice(0, idx + 1), tol).slice(0, -1).concat(simplify(pts.slice(idx), tol));
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1];
  return Math.sqrt(x * x + y * y);
}
const geom = (g) => simplify(g.map((p) => [r5(p.lat), r5(p.lon)]));

function poiType(t) {
  if (t.amenity === 'marketplace') return 'market';
  if (t.amenity === 'townhall') return 'townhall';
  if (/school|college|university/.test(t.amenity || '')) return 'school';
  if (/hospital|clinic|doctors/.test(t.amenity || '') || t.healthcare) return 'health';
  if (t.amenity === 'bank') return 'bank';
  if (t.amenity === 'place_of_worship') return 'church';
  if (t.harbour || t.landuse === 'harbour') return 'port';
  if (t.aeroway) return 'airport';
  if (t.power === 'plant') return 'energy';
  return 'other';
}

// Assemble les segments d'une relation (membres "outer") en un anneau.
function ringFromRelation(rel) {
  const segs = rel.members.filter((m) => m.type === 'way' && m.geometry && m.role !== 'inner')
    .map((m) => m.geometry.map((p) => [p.lat, p.lon]));
  if (!segs.length) return null;
  const ring = segs.shift();
  const eq = (p, q) => Math.abs(p[0] - q[0]) < 1e-7 && Math.abs(p[1] - q[1]) < 1e-7;
  while (segs.length) {
    const end = ring[ring.length - 1];
    const i = segs.findIndex((s) => eq(s[0], end) || eq(s[s.length - 1], end));
    if (i < 0) break;
    const s = segs.splice(i, 1)[0];
    ring.push(...(eq(s[0], end) ? s.slice(1) : s.reverse().slice(1)));
  }
  return simplify(ring.map(([a, b]) => [r5(a), r5(b)]), 0.0005);
}

export function merge(base, osm) {
  const out = structuredClone(base);
  const els = osm.elements || [];
  const stats = { boundary: false, roads: 0, waterways: 0, poisUpdated: 0, poisAdded: 0 };

  const rel = els.find((e) => e.type === 'relation' && e.tags && e.tags.boundary === 'administrative');
  if (rel) {
    const ring = ringFromRelation(rel);
    if (ring && ring.length > 3) {
      out.boundary = { name: 'Commune de Jacmel (OSM)', coords: ring };
      stats.boundary = true;
    }
  }

  // Routes et cours d'eau regroupés par nom
  const groups = {};
  for (const e of els) {
    if (e.type !== 'way' || !e.geometry || !e.tags) continue;
    const kind = e.tags.highway ? 'road' : e.tags.waterway ? 'water' : null;
    if (!kind) continue;
    const key = kind + ':' + (e.tags.ref || e.tags.name || ('#' + e.id));
    (groups[key] = groups[key] || { kind, tags: e.tags, parts: [] }).parts.push(geom(e.geometry));
  }
  const roads = [], waters = [];
  for (const [key, g] of Object.entries(groups)) {
    if (!g.tags.name && !g.tags.ref) continue; // on ne garde que les axes nommés
    // les tronçons sont gardés séparément (pas de jointure risquée)
    g.parts.forEach((coords, i) => {
      const id = 'osm_' + key.replace(/[^a-z0-9]+/gi, '_').toLowerCase() + (g.parts.length > 1 ? '_' + i : '');
      if (g.kind === 'road') {
        const type = /trunk|primary/.test(g.tags.highway) ? 'primary' : g.tags.highway === 'secondary' ? 'secondary' : 'urban';
        roads.push({ id, name: g.tags.name || g.tags.ref, ref: g.tags.ref, type, coords });
      } else {
        waters.push({ id, name: g.tags.name, type: g.tags.waterway === 'river' ? 'river' : 'ravine', coords });
      }
    });
  }
  if (roads.length) {
    // On conserve les axes du jeu (les tap-taps les utilisent) et on ajoute ceux d'OSM.
    out.roads = base.roads.concat(roads);
    stats.roads = roads.length;
  }
  if (waters.length) {
    out.waterways = base.waterways.concat(waters);
    stats.waterways = waters.length;
  }

  // Lieux
  const counters = {};
  for (const e of els) {
    if (!e.tags || e.type === 'relation' && e.tags.boundary) continue;
    if (e.tags.highway || e.tags.waterway) continue;
    const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
    if (lat == null) continue;
    const name = e.tags.name || '';
    const type = poiType(e.tags);
    const match = MATCH.find(([re]) => re.test(name));
    const known = match && out.pois.find((p) => p.id === match[1]);
    if (known) {
      known.lat = r5(lat); known.lng = r5(lng); delete known.approx; known.osm = e.type + '/' + e.id;
      stats.poisUpdated++;
    } else if (name && type !== 'other') {
      counters[type] = (counters[type] || 0) + 1;
      out.pois.push({ id: 'osm_' + type + '_' + counters[type], type, name, lat: r5(lat), lng: r5(lng),
        competence: '', desc: '', osm: e.type + '/' + e.id });
      stats.poisAdded++;
    }
  }

  out.meta.source = 'OpenStreetMap via API Overpass (© contributeurs OpenStreetMap, ODbL), fusionné avec la base du jeu.';
  out.meta.generated = new Date().toISOString().slice(0, 10);
  return { data: out, stats };
}

async function main() {
  const base = JSON.parse(readFileSync(join(root, 'data/commune.json'), 'utf8'));
  console.log('Requête Overpass →', endpoint);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'jacmel-batir-prototype/0.1' },
    body: 'data=' + encodeURIComponent(QUERY),
  });
  if (!res.ok) throw new Error('Overpass HTTP ' + res.status);
  const osm = await res.json();
  const { data, stats } = merge(base, osm);
  console.log('Résultat :', stats);
  if (dry) return;
  writeFileSync(join(root, 'data/commune.json'), JSON.stringify(data, null, 1));
  console.log('data/commune.json mis à jour. Lancez ensuite : node tools/build_data.mjs');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error('Échec :', e.message); process.exit(1); });
}
