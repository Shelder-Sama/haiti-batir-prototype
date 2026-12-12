/* Jacmel : Bâtir ensemble — vue 3D isométrique de la VRAIE Jacmel (Three.js r147, script classique).
 *
 * Même interface que view2d.js : init(ctx), refreshPlace(id), refreshAll(), setLayers(layers),
 * setAnim(on), focus(id), recenter(). Aucune logique de jeu ici : la vue lit l'état via ctx.
 *
 * Données : data/jacmel3d.js (généré par tools/build_real_data.py) — relief réel (Terrarium/SRTM,
 * bathymétrie), occupation du sol (ESA WorldCover), emprises réelles des bâtiments, routes, rivières,
 * côte (OpenStreetMap via Overture Maps). Échelle réelle : 1 unité = 1 mètre, x vers l'est, z vers le sud.
 * Hauteurs des bâtiments : estimées (aucune donnée de hauteur n'existe pour Jacmel).
 *
 * Budget performance (PC 4 Go de RAM, GPU intégré) :
 *  - relief en 2 grilles (100 m pour la commune, 20 m pour la ville) ;
 *  - bâtiments de la ville fusionnés par tuiles (quelques appels de dessin, découpage par la caméra) ;
 *  - maisons rurales et arbres générés par tuiles de 1,5 km autour de la caméra seulement (streaming),
 *    et nuage de points pour les maisons rurales en vue lointaine ;
 *  - matériaux Lambert, ombres douces uniquement en vue rapprochée (qualité haute), carte d'ombres
 *    recalculée seulement quand la caméra bouge ; pixelRatio ≤ 1,25 ; ~30 images/s ; pause onglet caché.
 */
(function () {
  'use strict';

  var T = window.THREE;
  T.ColorManagement.legacyMode = false;          // couleurs en espace linéaire, sortie sRGB
  var ctx = null, D3 = null;

  // ------------------------------------------------------------------
  // Utilitaires
  // ------------------------------------------------------------------
  var LAT0, LNG0, KLAT = 111320, KLNG;
  function proj(lat, lng) { return { x: (lng - LNG0) * KLNG, z: -(lat - LAT0) * KLAT }; }
  function projAll(coords) { return coords.map(function (c) { return proj(c[0], c[1]); }); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function dist2(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }
  function realDist(lat1, lng1, lat2, lng2) {
    var dy = (lat1 - lat2) * KLAT, dx = (lng1 - lng2) * KLNG;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function densify(pts, step) {
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], dx = b.x - a.x, dz = b.z - a.z;
      var n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dz * dz) / step));
      for (var k = 1; k <= n; k++) out.push({ x: a.x + dx * k / n, z: a.z + dz * k / n });
    }
    return out;
  }
  function inPoly(x, z, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  }
  function polyBBox(poly) {
    var b = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
    poly.forEach(function (p) { b.x0 = Math.min(b.x0, p.x); b.x1 = Math.max(b.x1, p.x); b.z0 = Math.min(b.z0, p.z); b.z1 = Math.max(b.z1, p.z); });
    return b;
  }
  // hachage déterministe (même ville à chaque chargement)
  function hash(a, b) {
    var h = (a | 0) * 374761393 + (b | 0) * 668265263;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  var seed = 7;
  function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function dec(b64, Type) {
    var bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(u8.buffer);
  }
  function col(hex) { return new T.Color(hex); }   // convertie en linéaire (legacyMode = false)

  // ------------------------------------------------------------------
  // État de la vue
  // ------------------------------------------------------------------
  var renderer, scene, camera, controls, wrap, markerLayer, labelLayer, raycaster = new T.Raycaster();
  var hemi, sun, seaMat, foamMat, waterTex, seaTex, glowTex, dotTex, skyTex, skyCanvas;
  var markerEls = {}, landmarkTop = {}, landmarkPos = {}, sectionEls = [];
  var mergedMesh = null, mergedRanges = [];
  var layers = { eau: null, energie: null, eco: null };
  var anim = true, dirty = true, lastT = 0, time = 0, night = 0, nightTarget = 0;
  var tween = null, flickerOn = true, flickerClock = 0;
  var vehicles = [], vehMeshes = {}, boats = null;
  var dyn = {};
  var tmpV = new T.Vector3(), tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpS = new T.Vector3();
  var UP = new T.Vector3(0, 1, 0);
  var QUALITY = 'haute', shadowMat;
  var worldMat, terrainMat;
  var zonePolys = {}, coverage = [];

  // ------------------------------------------------------------------
  // Relief : deux grilles (commune 100 m, ville 20 m), interpolation identique aux triangles
  // ------------------------------------------------------------------
  var GC, GF;        // { x0, z0, step, nx, nz, h: Float32Array, lc: Uint8Array }
  function decodeGrid(g) {
    var h16 = dec(g.h, Int16Array), h = new Float32Array(h16.length);
    for (var i = 0; i < h.length; i++) h[i] = h16[i] / 10;
    return { x0: g.x0, z0: g.z0, step: g.step, nx: g.nx, nz: g.nz, h: h, lc: dec(g.lc, Uint8Array),
      x1: g.x0 + (g.nx - 1) * g.step, z1: g.z0 + (g.nz - 1) * g.step };
  }
  function triH(G, x, z) {
    var fx = clamp((x - G.x0) / G.step, 0, G.nx - 1.0001), fz = clamp((z - G.z0) / G.step, 0, G.nz - 1.0001);
    var i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, k = j * G.nx + i, H = G.h;
    if (tx + tz <= 1) return H[k] + (H[k + 1] - H[k]) * tx + (H[k + G.nx] - H[k]) * tz;
    var d = H[k + G.nx + 1];
    return d + (H[k + G.nx] - d) * (1 - tx) + (H[k + 1] - d) * (1 - tz);
  }
  function inFine(x, z) { return x >= GF.x0 && x <= GF.x1 && z >= GF.z0 && z <= GF.z1; }
  function heightAt(x, z) { return inFine(x, z) ? triH(GF, x, z) : triH(GC, x, z); }
  function lcAt(x, z) {
    var G = inFine(x, z) ? GF : GC;
    var i = Math.round(clamp((x - G.x0) / G.step, 0, G.nx - 1)), j = Math.round(clamp((z - G.z0) / G.step, 0, G.nz - 1));
    return G.lc[j * G.nx + i];
  }

  // Palette (sRGB) — tons naturels, harmonisés
  var LC_COL = [col('#9fae6a'), col('#3f6a35'), col('#78924d'), col('#9fb06a'), col('#b1aa6a'), col('#b79f7c'), col('#b7aa90'), col('#6e957a')];
  var C_SAND = col('#e2d2a4'), C_ROCK = col('#8f7c62'), C_REFOREST = col('#4a7a3c');
  var SEA_STOPS = [[0, col('#9fe0d0')], [-3, col('#5cc6c4')], [-12, col('#2d9fb6')], [-40, col('#1d6f9e')], [-150, col('#0f3f6a')], [-400, col('#0a2c4f')]];
  var _c = new T.Color(), _c2 = new T.Color();
  function seaColor(h, out) {
    for (var i = 1; i < SEA_STOPS.length; i++) {
      if (h >= SEA_STOPS[i][0]) return out.copy(SEA_STOPS[i - 1][1]).lerp(SEA_STOPS[i][1], (SEA_STOPS[i - 1][0] - h) / (SEA_STOPS[i - 1][0] - SEA_STOPS[i][0]));
    }
    return out.copy(SEA_STOPS[SEA_STOPS.length - 1][1]);
  }

  function gridMesh(G, skipFn, borderFix) {
    var nx = G.nx, nz = G.nz, n = nx * nz;
    if (borderFix) {   // hauteurs du bord de la grille fine alignées sur la grille grossière (pas de fissures)
      for (var j0 = 0; j0 < nz; j0++) for (var i0 = 0; i0 < nx; i0++) {
        if (i0 && j0 && i0 < nx - 1 && j0 < nz - 1) continue;
        G.h[j0 * nx + i0] = triH(GC, G.x0 + i0 * G.step, G.z0 + j0 * G.step);
      }
    }
    var pos = new Float32Array(n * 3);
    for (var k = 0; k < n; k++) {
      pos[k * 3] = G.x0 + (k % nx) * G.step;
      pos[k * 3 + 1] = G.h[k];
      pos[k * 3 + 2] = G.z0 + Math.floor(k / nx) * G.step;
    }
    var idx = [];
    for (var j = 0; j < nz - 1; j++) for (var i = 0; i < nx - 1; i++) {
      if (skipFn && skipFn(G.x0 + i * G.step, G.z0 + j * G.step)) continue;
      var a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setIndex(new T.BufferAttribute(new Uint32Array(idx), 1));
    geo.computeVertexNormals();
    return geo;
  }

  function colorGrid(G, geo) {
    var nx = G.nx, nz = G.nz, arr = geo.attributes.color.array, nor = geo.attributes.normal.array;
    var mornes = zonePolys.zone_mornes, mb = mornes && polyBBox(mornes), reforest = solved('p_mornes');
    var r = Math.max(1, Math.round(60 / G.step));
    for (var k = 0; k < nx * nz; k++) {
      var i = k % nx, j = (k / nx) | 0, h = G.h[k], x = G.x0 + i * G.step, z = G.z0 + j * G.step;
      var lc = G.lc[k];
      if (h < 0 || lc === 8) seaColor(Math.min(h, 0), _c);
      else {
        _c.copy(LC_COL[lc] || LC_COL[0]);
        // reboisement des mornes de Marbial (chantier terminé)
        if (reforest && mb && lc !== 1 && lc !== 6 && x > mb.x0 && x < mb.x1 && z > mb.z0 && z < mb.z1 && inPoly(x, z, mornes)) _c.lerp(C_REFOREST, 0.55);
        // altitude : un peu plus sombre et froid en haut des mornes
        _c.multiplyScalar(1 - clamp(h / 1200, 0, 0.25));
        // pentes fortes : terre et roche
        var ny = nor[k * 3 + 1];
        if (ny < 0.88) _c.lerp(C_ROCK, clamp((0.88 - ny) * 2.2, 0, 0.55));
        // plages : terres basses au contact de la mer
        if (h < 3) {
          var nearSea = false;
          for (var dj = -r; dj <= r && !nearSea; dj++) for (var di = -r; di <= r; di++) {
            var ii = i + di, jj = j + dj;
            if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && G.h[jj * nx + ii] < 0) { nearSea = true; break; }
          }
          if (nearSea) _c.lerp(C_SAND, clamp((3 - h) / 2.2, 0, 0.9));
        }
      }
      var v = 0.95 + 0.1 * hash(Math.round(x / 7), Math.round(z / 7));
      arr[k * 3] = _c.r * v; arr[k * 3 + 1] = _c.g * v; arr[k * 3 + 2] = _c.b * v;
    }
    geo.attributes.color.needsUpdate = true;
  }

  function buildTerrain() {
    terrainMat = new T.MeshLambertMaterial({ vertexColors: true });
    var gc = gridMesh(GC, function (x, z) { return x >= GF.x0 && x + GC.step <= GF.x1 && z >= GF.z0 && z + GC.step <= GF.z1; });
    var gf = gridMesh(GF, null, true);
    dyn.terrain = [[GC, gc], [GF, gf]];
    colorTerrain();
    // découpage en tuiles partageant les mêmes sommets : la caméra élimine ce qui est hors champ
    [[GC, gc, 4], [GF, gf, 2]].forEach(function (t) {
      var G = t[0], g = t[1], n = t[2], idx = g.index.array, tiles = [];
      for (var q = 0; q < n * n; q++) tiles.push([]);
      for (var k = 0; k < idx.length; k += 6) {
        var a = idx[k], ti = Math.min(n - 1, Math.floor((a % G.nx) / (G.nx - 1) * n)), tj = Math.min(n - 1, Math.floor(Math.floor(a / G.nx) / (G.nz - 1) * n));
        var arr = tiles[tj * n + ti];
        for (var e = 0; e < 6; e++) arr.push(idx[k + e]);
      }
      tiles.forEach(function (arr) {
        if (!arr.length) return;
        var sub = new T.BufferGeometry();
        ['position', 'normal', 'color'].forEach(function (nm) { sub.setAttribute(nm, g.attributes[nm]); });
        sub.setIndex(new T.BufferAttribute(new Uint32Array(arr), 1));
        var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, P = g.attributes.position.array;
        for (var k2 = 0; k2 < arr.length; k2++) {
          var v = arr[k2] * 3;
          if (P[v] < x0) x0 = P[v]; if (P[v] > x1) x1 = P[v];
          if (P[v + 1] < y0) y0 = P[v + 1]; if (P[v + 1] > y1) y1 = P[v + 1];
          if (P[v + 2] < z0) z0 = P[v + 2]; if (P[v + 2] > z1) z1 = P[v + 2];
        }
        sub.boundingBox = new T.Box3(new T.Vector3(x0, y0, z0), new T.Vector3(x1, y1, z1));
        sub.boundingSphere = sub.boundingBox.getBoundingSphere(new T.Sphere());
        scene.add(new T.Mesh(sub, terrainMat));
      });
    });
  }
  function colorTerrain() { dyn.terrain.forEach(function (t) { colorGrid(t[0], t[1]); }); }

  // ------------------------------------------------------------------
  // Textures générées (aucune image à télécharger)
  // ------------------------------------------------------------------
  function canvasTex(size, draw, srgb) {
    var c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    if (srgb !== false) t.encoding = T.sRGBEncoding;
    return t;
  }
  function makeTextures() {
    seaTex = canvasTex(256, function (g, s) {
      g.fillStyle = '#dfe9ec'; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2;
      for (var i = 0; i < 26; i++) {
        var y = rand() * s, x = rand() * s, l = 10 + rand() * 30;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 2.5, x + l, y); g.stroke();
      }
    });
    seaTex.repeat.set(500, 500);
    waterTex = canvasTex(64, function (g, s) {
      g.fillStyle = '#d9e8ee'; g.fillRect(0, 0, s, s);
      g.fillStyle = 'rgba(255,255,255,0.95)';
      for (var i = 0; i < 7; i++) g.fillRect(rand() * s, rand() * s, 10 + rand() * 14, 2);
    });
    glowTex = canvasTex(64, function (g, s) {
      var gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.65)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    });
    glowTex.wrapS = glowTex.wrapT = T.ClampToEdgeWrapping;
    dotTex = canvasTex(64, function (g, s) {
      g.beginPath(); g.arc(s / 2, s / 2, s * 0.36, 0, Math.PI * 2);
      g.fillStyle = '#ffffff'; g.fill();
      g.lineWidth = s * 0.1; g.strokeStyle = 'rgba(20,30,20,0.85)'; g.stroke();
    });
    dotTex.wrapS = dotTex.wrapT = T.ClampToEdgeWrapping;
    // ciel : dégradé redessiné selon l'heure (jour / nuit)
    skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4; skyCanvas.height = 256;
    skyTex = new T.CanvasTexture(skyCanvas);
    skyTex.encoding = T.sRGBEncoding;
  }
  var SKY_D = ['#6fa8d8', '#cfe3ee', '#efe6d6'], SKY_N = ['#040a16', '#0e1b30', '#1d2a3c'];
  function paintSky(n) {
    var g = skyCanvas.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
    function mix(i) { return '#' + col(SKY_D[i]).lerp(col(SKY_N[i]), n).getHexString(); }
    gr.addColorStop(0, mix(0)); gr.addColorStop(0.7, mix(1)); gr.addColorStop(1, mix(2));
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    skyTex.needsUpdate = true;
  }

  // ------------------------------------------------------------------
  // Constructeur de géométries fusionnées (indexées, normales par face pour les volumes)
  // ------------------------------------------------------------------
  function GB() { this.p = []; this.n = []; this.c = []; this.i = []; }
  GB.prototype.vert = function (x, y, z, nx, ny, nz, c) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c.r, c.g, c.b);
    return this.p.length / 3 - 1;
  };
  // Face plane convexe (liste de [x,y,z]) : normale calculée (Newell), orientée selon « hint »
  var _n = new T.Vector3();
  GB.prototype.face = function (pts, c, hx, hy, hz) {
    var nx = 0, ny = 0, nz = 0, m = pts.length, k;
    for (k = 0; k < m; k++) {
      var a = pts[k], b = pts[(k + 1) % m];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    var l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (nx * hx + ny * hy + nz * hz < 0) { pts = pts.slice().reverse(); nx = -nx; ny = -ny; nz = -nz; }
    var base = this.p.length / 3;
    for (k = 0; k < m; k++) this.vert(pts[k][0], pts[k][1], pts[k][2], nx, ny, nz, c);
    for (k = 1; k < m - 1; k++) this.i.push(base, base + k, base + k + 1);
  };
  GB.prototype.empty = function () { return this.i.length === 0; };
  GB.prototype.build = function () {
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    var maxI = this.p.length / 3;
    g.setIndex(new T.BufferAttribute(maxI < 65535 ? new Uint16Array(this.i) : new Uint32Array(this.i), 1));
    g.computeBoundingSphere();
    return g;
  };

  // Polygone horizontal (y constant) triangulé, normale vers le haut
  GB.prototype.flat = function (poly, y, c) {
    var v2 = poly.map(function (p) { return new T.Vector2(p[0], p[1]); });
    var tris = T.ShapeUtils.triangulateShape(v2, []);
    var base = this.p.length / 3, self = this;
    poly.forEach(function (p) { self.vert(p[0], y, p[1], 0, 1, 0, c); });
    tris.forEach(function (t) {
      var a = poly[t[0]], b = poly[t[1]], d = poly[t[2]];
      // orientation : sens antihoraire vu du dessus (dans le repère x, −z)
      var cr = (b[0] - a[0]) * (-(d[1] - a[1])) - (-(b[1] - a[1])) * (d[0] - a[0]);
      if (cr > 0) self.i.push(base + t[0], base + t[1], base + t[2]); else self.i.push(base + t[0], base + t[2], base + t[1]);
    });
  };
  // Murs d'un polygone (x,z) entre y0 et y1
  GB.prototype.walls = function (poly, y0, y1, c) {
    var m = poly.length, cx = 0, cz = 0, k;
    for (k = 0; k < m; k++) { cx += poly[k][0]; cz += poly[k][1]; }
    cx /= m; cz /= m;
    var area = 0;
    for (k = 0; k < m; k++) { var a0 = poly[k], b0 = poly[(k + 1) % m]; area += a0[0] * b0[1] - b0[0] * a0[1]; }
    var sgn = area > 0 ? 1 : -1;
    for (k = 0; k < m; k++) {
      var a = poly[k], b = poly[(k + 1) % m], dx = b[0] - a[0], dz = b[1] - a[1];
      // normale extérieure dans le plan (x,z)
      var ox = dz * sgn, oz = -dx * sgn;
      this.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], c, ox, 0, oz);
    }
  };

  // ------------------------------------------------------------------
  // Mer, écume, rivières, routes
  // ------------------------------------------------------------------
  function buildSea() {
    seaMat = new T.MeshPhongMaterial({ color: '#2b86b0', map: seaTex, transparent: true, opacity: 0.5,
      shininess: 70, specular: new T.Color('#4a6470'), depthWrite: false });
    var cx = (GC.x0 + GC.x1) / 2, cz = (GC.z0 + GC.z1) / 2;
    var sea = new T.Mesh(new T.PlaneGeometry(90000, 90000), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(cx, 0, cz);
    sea.renderOrder = 2;
    scene.add(sea);
    // fond marin au-delà des données (évite un vide en vue lointaine)
    var bed = new T.Mesh(new T.PlaneGeometry(90000, 90000), new T.MeshBasicMaterial({ color: seaColor(-400, new T.Color()) }));
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(cx, -260, cz);
    scene.add(bed);
    // écume le long du rivage réel
    foamMat = new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false });
    var gb = new GB(), white = new T.Color(1, 1, 1);
    D3.coast.forEach(function (line) {
      var pts = densify(line.map(function (p) { return { x: p[0], z: p[1] }; }), 10);
      ribbonInto(gb, pts, 7, function () { return 0.12; }, white);
    });
    var foam = new T.Mesh(gb.build(), foamMat);
    foam.renderOrder = 3;
    scene.add(foam);
  }

  // Ruban posé sur le relief (chaque bord suit le terrain)
  function ribbonInto(gb, pts, width, yFn, c) {
    var n = pts.length, base = gb.p.length / 3;
    for (var i = 0; i < n; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      var dx = b.x - a.x, dz = b.z - a.z, l = Math.sqrt(dx * dx + dz * dz) || 1;
      var ox = -dz / l * width / 2, oz = dx / l * width / 2, p = pts[i];
      gb.vert(p.x + ox, yFn(p.x + ox, p.z + oz), p.z + oz, 0, 1, 0, c);
      gb.vert(p.x - ox, yFn(p.x - ox, p.z - oz), p.z - oz, 0, 1, 0, c);
      if (i) { var o = base + (i - 1) * 2; gb.i.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    }
  }
  function linesOf(L) {   // décodage d'un paquet de lignes
    var off = dec(L.off, Uint32Array), cls = dec(L.cls, Uint8Array), cls2 = dec(L.cls2, Uint8Array), pts = dec(L.pts, Int16Array);
    var out = [];
    for (var i = 0; i < L.n; i++) {
      var p = [];
      for (var k = off[i]; k < off[i + 1]; k++) p.push({ x: pts[k * 2], z: pts[k * 2 + 1] });
      out.push({ c: cls[i], c2: cls2[i], pts: p });
    }
    return out;
  }
  function stepFor(p) { return inFine(p.x, p.z) ? 8 : 35; }
  function densifyT(pts) {   // densification adaptée à la grille de relief sous-jacente
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], dx = b.x - a.x, dz = b.z - a.z;
      var n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dz * dz) / stepFor(a)));
      for (var k = 1; k <= n; k++) out.push({ x: a.x + dx * k / n, z: a.z + dz * k / n });
    }
    return out;
  }

  var RIVER_W = [9, 3.5, 2.5], rivers = [];
  function buildWater() {
    rivers = linesOf(D3.rivers);
    var names = D3.riverNames, gbW = new GB(), gbG = new GB();
    var cW = col('#4f9fc4'), cG = col('#bdb19a');
    rivers.forEach(function (r) {
      var nm = r.c2 ? names[r.c2 - 1] : '';
      var w = RIVER_W[r.c] || 3;
      if (/Grande Rivi[eè]re de Jacmel/i.test(nm)) w = 26;
      else if (/Gosseline/i.test(nm)) w = 16;
      else if (/Petite Rivi[eè]re/i.test(nm)) w = 10;
      r.w = w;
      if (r.pts.length < 2) return;
      var pts = densifyT(r.pts);
      if (w >= 9) ribbonInto(gbG, pts, w * 2.4, function (x, z) { return Math.max(0.2, heightAt(x, z) + 0.25); }, cG);   // lit de galets
      ribbonInto(gbW, pts, w, function (x, z) { return Math.max(0.25, heightAt(x, z) + 0.45); }, cW);
    });
    var gMat = new T.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    var g = new T.Mesh(gbG.build(), gMat);
    scene.add(g);
    var wMat = new T.MeshLambertMaterial({ vertexColors: true, map: waterTex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    // coordonnées de texture pour l'écoulement (le long du ruban)
    var w = gbW.build(), pos = w.attributes.position.array, uv = new Float32Array(pos.length / 3 * 2);
    for (var k = 0; k < pos.length / 3; k++) { uv[k * 2] = (pos[k * 3] + pos[k * 3 + 2]) / 25; uv[k * 2 + 1] = k % 2; }
    w.setAttribute('uv', new T.BufferAttribute(uv, 2));
    waterTex.repeat.set(1, 1);
    scene.add(new T.Mesh(w, wMat));
    // plans d'eau
    var gbA = new GB();
    linesOf(D3.waterAreas).forEach(function (a) {
      var poly = a.pts.map(function (p) { return [p.x, p.z]; });
      if (poly.length > 3) poly.pop();
      var y = 1e9;
      a.pts.forEach(function (p) { y = Math.min(y, heightAt(p.x, p.z)); });
      gbA.flat(poly, Math.max(0.2, y + 0.5), cW);
    });
    if (!gbA.empty()) scene.add(new T.Mesh(gbA.build(), wMat));
  }

  var ROAD = [   // largeur (m), couleur
    [9, '#4b4b4e'], [7.5, '#555558'], [6, '#64615c'], [5, '#77716a'], [4.5, '#937d60'], [3.5, '#827b70'], [3, '#9a8262'], [1.6, '#a8916f']];
  var roads = [];
  function buildRoads() {
    roads = linesOf(D3.roads);
    var cols = ROAD.map(function (r) { return col(r[1]); }), tiles = {};
    function tileGB(p) {     // tuiles de 7 km : découpage par la caméra
      var key = Math.floor(p.x / 7000) + "," + Math.floor(p.z / 7000);
      return tiles[key] = tiles[key] || new GB();
    }
    roads.sort(function (a, b) { return b.c - a.c; });   // routes principales dessinées en dernier (au-dessus)
    roads.forEach(function (r) {
      if (r.pts.length < 2) return;
      var st = ROAD[r.c] || ROAD[3], lift = 0.35 + (7 - r.c) * 0.04;
      ribbonInto(tileGB(r.pts[0]), densifyT(r.pts), st[0], function (x, z) { return Math.max(0.3, heightAt(x, z) + lift); }, cols[r.c] || cols[3]);
    });
    var gb = new GB();
    // aéroport : piste, voie de circulation, aire de stationnement (géométries réelles)
    var I = D3.infra || {}, cRun = col('#4a4a4d'), cApr = col('#8d8b86');
    (I.runway || []).forEach(function (l) {
      var pts = [];
      for (var k = 0; k < l.length; k += 2) pts.push({ x: l[k], z: l[k + 1] });
      ribbonInto(gb, densify(pts, 10), 30, function (x, z) { return heightAt(x, z) + 0.6; }, cRun);
      dyn.runway = pts;
    });
    (I.taxiway || []).forEach(function (l) {
      var pts = [];
      for (var k = 0; k < l.length; k += 2) pts.push({ x: l[k], z: l[k + 1] });
      ribbonInto(gb, densify(pts, 10), 15, function (x, z) { return heightAt(x, z) + 0.55; }, cRun);
    });
    (I.apron || []).forEach(function (ring) {
      var poly = ring.slice(0, -1), y = 0;
      poly.forEach(function (p) { y = Math.max(y, heightAt(p[0], p[1])); });
      gb.flat(poly, y + 0.5, cApr);
    });
    var mat = new T.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    tiles.airport = gb;
    dyn.roadTris = 0;
    Object.keys(tiles).forEach(function (k) {
      if (tiles[k].empty()) return;
      scene.add(new T.Mesh(tiles[k].build(), mat));
      dyn.roadTris += tiles[k].i.length / 3;
    });
  }

  // ------------------------------------------------------------------
  // Bâtiments réels : emprises détaillées (ville) et boîtes orientées (rural)
  // ------------------------------------------------------------------
  var WALLS = ['#eadcc2', '#f1e6d2', '#e7c9a7', '#d8bc9c', '#efe9de', '#cfd9c9', '#bfd4cf', '#e6c8c0', '#efd9aa', '#d9c6a8',
    '#cad7e1', '#e2bba2', '#f3efe6', '#d7cfc0', '#bccdb9', '#eadfc9'];
  var WALLS_HER = ['#e9a77e', '#97cfc1', '#f3cd82', '#e5a5a6', '#a9c6e8', '#f0e3c8', '#c8dba0', '#f2b880'];
  var ROOF_FLAT = ['#cfcbc2', '#bdb9af', '#d9d4c8', '#c4c0b6'];
  var ROOF_TIN = ['#98593b', '#86503a', '#a86d4b', '#9aa1a6', '#8b9399', '#3f6f8f', '#a94b3b', '#55805b'];
  var cW = WALLS.map(col), cWH = WALLS_HER.map(col), cRF = ROOF_FLAT.map(col), cRT = ROOF_TIN.map(col);
  var cWallDark = new T.Color();

  // Toit à deux pans sur un quadrilatère (faîtage parallèle au grand côté)
  function gableRoof(gb, q, y, c, cGable) {
    var e0 = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), e1 = Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1]);
    if (e1 > e0) q = [q[1], q[2], q[3], q[0]];
    var s = Math.min(e0, e1), rh = Math.min(3.2, 0.32 * s);
    var r0 = [(q[3][0] + q[0][0]) / 2, y + rh, (q[3][1] + q[0][1]) / 2], r1 = [(q[1][0] + q[2][0]) / 2, y + rh, (q[1][1] + q[2][1]) / 2];
    var cx = (q[0][0] + q[2][0]) / 2, cz = (q[0][1] + q[2][1]) / 2;
    var P0 = [q[0][0], y, q[0][1]], P1 = [q[1][0], y, q[1][1]], P2 = [q[2][0], y, q[2][1]], P3 = [q[3][0], y, q[3][1]];
    var mA = [(P0[0] + P1[0]) / 2 - cx, 1, (P0[2] + P1[2]) / 2 - cz], mB = [(P2[0] + P3[0]) / 2 - cx, 1, (P2[2] + P3[2]) / 2 - cz];
    gb.face([P0, P1, r1, r0], c, mA[0], mA[1], mA[2]);
    gb.face([P2, P3, r0, r1], c, mB[0], mB[1], mB[2]);
    gb.face([P1, P2, r1], cGable, r1[0] - cx, 0, r1[2] - cz);
    gb.face([P3, P0, r0], cGable, r0[0] - cx, 0, r0[2] - cz);
  }
  function addBuilding(gb, poly, flags, wallIdx, roofIdx) {
    var fl = flags & 3 || 1, roof = (flags >> 2) & 3, her = (flags >> 4) & 1;
    var y0 = 1e9, k;
    for (k = 0; k < poly.length; k++) y0 = Math.min(y0, heightAt(poly[k][0], poly[k][1]));
    if (y0 < 0.3) y0 = 0.3;
    var h = fl * 3.0 + (roof === 0 ? 0.5 : 0.2);
    var wc = her ? cWH[wallIdx % cWH.length] : cW[wallIdx % cW.length];
    gb.walls(poly, y0 - 1.5, y0 + h, wc);
    if (roof === 1 && poly.length === 4) {
      cWallDark.copy(wc).multiplyScalar(0.92);
      gableRoof(gb, poly, y0 + h, cRT[roofIdx % cRT.length], cWallDark);
    } else gb.flat(poly, y0 + h, roof === 0 ? cRF[roofIdx % cRF.length] : cRT[roofIdx % cRT.length]);
    return y0 + h;
  }

  var BD = { polys: [], flags: null, wall: null, roof: null, cx: null, cz: null, top: null };
  function decodeDetail() {
    var hdr = dec(D3.bDetail.hdr, Uint8Array), pts = dec(D3.bDetail.pts, Int16Array), n = D3.bDetail.n, o = 0;
    BD.flags = new Uint8Array(n); BD.wall = new Uint8Array(n); BD.roof = new Uint8Array(n);
    BD.cx = new Float32Array(n); BD.cz = new Float32Array(n); BD.r = new Float32Array(n); BD.top = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var m = hdr[i * 4], poly = [], cx = 0, cz = 0;
      for (var k = 0; k < m; k++) { var x = pts[o++] / 4, z = pts[o++] / 4; poly.push([x, z]); cx += x; cz += z; }
      cx /= m; cz /= m;
      var r = 0;
      poly.forEach(function (p) { r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cz)); });
      BD.polys.push(poly); BD.flags[i] = hdr[i * 4 + 1]; BD.wall[i] = hdr[i * 4 + 2]; BD.roof[i] = hdr[i * 4 + 3];
      BD.cx[i] = cx; BD.cz[i] = cz; BD.r[i] = r;
    }
  }
  function buildCityBuildings() {
    // tuiles de 600 m : découpage par la caméra et par la carte d'ombres
    var tiles = {};
    for (var i = 0; i < BD.polys.length; i++) {
      var key = Math.floor(BD.cx[i] / 1000) + ',' + Math.floor(BD.cz[i] / 1000);
      (tiles[key] = tiles[key] || []).push(i);
    }
    dyn.cityMeshes = [];
    var sb = new GB();
    Object.keys(tiles).forEach(function (key) {
      var gb = new GB();
      tiles[key].forEach(function (i) {
        var top = BD.top[i] = addBuilding(gb, BD.polys[i], BD.flags[i], BD.wall[i], BD.roof[i]);
        var g0 = heightAt(BD.cx[i], BD.cz[i]);
        shadowInto(sb, BD.polys[i], Math.max(2.5, top - g0));
      });
      var m = new T.Mesh(gb.build(), worldMat);
      scene.add(m);
      dyn.cityMeshes.push(m);
    });
    scene.add(shadowMesh(sb));
  }

  var BR = null;     // maisons rurales
  function decodeRural() {
    var R = D3.bRural, xz = dec(R.xz, Int16Array), wl = dec(R.wl, Uint8Array), a = dec(R.a, Uint8Array);
    BR = { n: R.n, xz: xz, wl: wl, a: a };
  }
  function ruralPoly(i) {
    var x = BR.xz[i * 2], z = BR.xz[i * 2 + 1], L = Math.max(4, BR.wl[i * 2] / 4), W = Math.max(3, BR.wl[i * 2 + 1] / 4);
    var ang = BR.a[i] / 255 * Math.PI, ux = Math.cos(ang), uz = -Math.sin(ang), vx = -uz, vz = ux;
    var hl = L / 2, hw = W / 2;
    return [[x - ux * hl - vx * hw, z - uz * hl - vz * hw], [x + ux * hl - vx * hw, z + uz * hl - vz * hw],
      [x + ux * hl + vx * hw, z + uz * hl + vz * hw], [x - ux * hl + vx * hw, z - uz * hl + vz * hw]];
  }
  function ruralFlags(i) {
    var r = hash(i, 91);
    return { flags: 1 | ((r < 0.72 ? 1 : 0) << 2), wall: (hash(i, 17) * 16) | 0, roof: (hash(i, 23) * 8) | 0 };
  }
  // nuage de points (vue lointaine)
  function buildRuralPoints() {
    var pos = new Float32Array(BR.n * 3), cc = new Float32Array(BR.n * 3);
    for (var i = 0; i < BR.n; i++) {
      var x = BR.xz[i * 2], z = BR.xz[i * 2 + 1], f = ruralFlags(i);
      pos[i * 3] = x; pos[i * 3 + 1] = heightAt(x, z) + 3; pos[i * 3 + 2] = z;
      var c = ((f.flags >> 2) & 3) === 1 ? cRT[f.roof] : cRF[f.roof & 3];
      cc[i * 3] = c.r; cc[i * 3 + 1] = c.g; cc[i * 3 + 2] = c.b;
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(cc, 3));
    dyn.ruralPts = new T.Points(g, new T.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true }));
    scene.add(dyn.ruralPts);
  }

  // ------------------------------------------------------------------
  // Tuiles chargées autour de la caméra : maisons rurales + végétation selon l'occupation du sol
  // ------------------------------------------------------------------
  var CH = 1500, chunks = {}, chunkIndex = {}, chunkRoads = {}, chunkCity = {}, CX0, CZ0;
  var ICO_V = (function () {
    var t = (1 + Math.sqrt(5)) / 2, v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    return v.map(function (p) { var l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; });
  })();
  var ICO_F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  var GREENS = ['#2f5a2a', '#3a6a31', '#467636', '#55843d', '#3f6b2e', '#5f8a3f'].map(col);
  var C_TRUNK = col('#6b5038'), C_PALM = col('#5f8f3c'), C_PALMT = col('#8a7458');
  // densité d'arbres par classe d'occupation du sol (grille de 30 m)
  var TREE_P = [0.08, 0.85, 0.3, 0.07, 0.16, 0.02, 0.1, 0.3, 0];

  function treeInto(gb, x, y, z, r, hgt, c, seedv) {
    var base = gb.p.length / 3, rot = seedv * 6.28, cs = Math.cos(rot), sn = Math.sin(rot);
    var cy = y + hgt * 0.62;
    for (var k = 0; k < 12; k++) {
      var v = ICO_V[k], vx = v[0] * cs - v[2] * sn, vz = v[0] * sn + v[2] * cs;
      var j = 0.88 + 0.24 * hash(k, seedv * 1e5);
      _c2.copy(c).multiplyScalar(v[1] > 0.3 ? 1.1 : 0.85);
      gb.vert(x + vx * r * j, cy + v[1] * hgt * 0.42 * j, z + vz * r * j, vx, v[1], vz, _c2);
    }
    for (k = 0; k < 60; k++) gb.i.push(base + ICO_F[k]);
  }
  function trunkInto(gb, x, y, z, w, h, c) {
    var q = [[x - w, z - w], [x + w, z - w], [x + w, z + w], [x - w, z + w]];
    gb.walls(q, y - 0.5, y + h, c);
  }
  function palmInto(gb, x, y, z, h, seedv) {
    trunkInto(gb, x, y, z, 0.22, h, C_PALMT);
    var top = y + h, base = gb.p.length / 3, n = 6, rot = seedv * 6.28;
    gb.vert(x, top + 0.3, z, 0, 1, 0, C_PALM);
    for (var k = 0; k < n * 2; k++) {
      var a = rot + k / (n * 2) * Math.PI * 2, rr = k % 2 ? 0.9 : 4.2, yy = k % 2 ? top + 0.2 : top - 1.4;
      gb.vert(x + Math.cos(a) * rr, yy, z + Math.sin(a) * rr, Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3, C_PALM);
    }
    for (k = 0; k < n * 2; k++) gb.i.push(base, base + 1 + (k + 1) % (n * 2), base + 1 + k);
  }

  function prepareChunks() {
    CX0 = GC.x0; CZ0 = GC.z0;
    for (var i = 0; i < BR.n; i++) {
      var key = Math.floor((BR.xz[i * 2] - CX0) / CH) + ',' + Math.floor((BR.xz[i * 2 + 1] - CZ0) / CH);
      (chunkIndex[key] = chunkIndex[key] || []).push(i);
    }
    for (var b = 0; b < BD.polys.length; b++) {
      var kb = Math.floor((BD.cx[b] - CX0) / CH) + ',' + Math.floor((BD.cz[b] - CZ0) / CH);
      (chunkCity[kb] = chunkCity[kb] || []).push(b);
    }
    roads.forEach(function (r) {
      var w = (ROAD[r.c] || ROAD[3])[0];
      for (var k = 1; k < r.pts.length; k++) {
        var a = r.pts[k - 1], c = r.pts[k];
        var i0 = Math.floor((Math.min(a.x, c.x) - CX0) / CH), i1 = Math.floor((Math.max(a.x, c.x) - CX0) / CH);
        var j0 = Math.floor((Math.min(a.z, c.z) - CZ0) / CH), j1 = Math.floor((Math.max(a.z, c.z) - CZ0) / CH);
        for (var ii = i0; ii <= i1; ii++) for (var jj = j0; jj <= j1; jj++) (chunkRoads[ii + ',' + jj] = chunkRoads[ii + ',' + jj] || []).push([a.x, a.z, c.x, c.z, w]);
      }
    });
    rivers.forEach(function (r) {
      for (var k = 1; k < r.pts.length; k++) {
        var a = r.pts[k - 1], c = r.pts[k], key = Math.floor((a.x - CX0) / CH) + ',' + Math.floor((a.z - CZ0) / CH);
        (chunkRoads[key] = chunkRoads[key] || []).push([a.x, a.z, c.x, c.z, (r.w || 3) * 1.5]);
      }
    });
  }

  function buildChunk(ci, cj) {
    var key = ci + ',' + cj, x0 = CX0 + ci * CH, z0 = CZ0 + cj * CH, OC = 5, N = CH / OC;
    var occ = new Uint8Array(N * N);
    function mark(x, z, r) {
      var i0 = Math.max(0, Math.floor((x - r - x0) / OC)), i1 = Math.min(N - 1, Math.floor((x + r - x0) / OC));
      var j0 = Math.max(0, Math.floor((z - r - z0) / OC)), j1 = Math.min(N - 1, Math.floor((z + r - z0) / OC));
      for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) occ[j * N + i] = 1;
    }
    (chunkRoads[key] || []).forEach(function (s) {
      var dx = s[2] - s[0], dz = s[3] - s[1], l = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(l / 4));
      for (var k = 0; k <= n; k++) mark(s[0] + dx * k / n, s[1] + dz * k / n, s[4] / 2 + 1.5);
    });
    (chunkCity[key] || []).forEach(function (b) { mark(BD.cx[b], BD.cz[b], BD.r[b] + 1.5); });
    var gb = new GB(), sb = new GB(), list = chunkIndex[key] || [];
    list.forEach(function (i) {
      var f = ruralFlags(i), poly = ruralPoly(i);
      addBuilding(gb, poly, f.flags, f.wall, f.roof);
      shadowInto(sb, poly, 3.4);
      mark(BR.xz[i * 2], BR.xz[i * 2 + 1], Math.max(BR.wl[i * 2], BR.wl[i * 2 + 1]) / 8 + 2);
    });
    // végétation
    var mornes = zonePolys.zone_mornes, reforest = solved('p_mornes'), S = QUALITY === 'haute' ? 30 : 42;
    for (var gz = z0; gz < z0 + CH; gz += S) for (var gx = x0; gx < x0 + CH; gx += S) {
      var hx = hash(gx, gz), hz = hash(gz + 7, gx - 3);
      var x = gx + hx * S, z = gz + hz * S, lc = lcAt(x, z);
      if (lc === 8) continue;
      var p = TREE_P[lc] || 0;
      if (reforest && mornes && lc !== 1 && lc !== 6 && inPoly(x, z, mornes)) p = Math.min(0.9, p + 0.4);
      var r3 = hash(gx * 3 + 1, gz * 5 + 2);
      if (r3 > p) continue;
      var oi = Math.floor((x - x0) / OC), oj = Math.floor((z - z0) / OC);
      if (occ[oj * N + oi]) continue;
      var y = heightAt(x, z);
      if (y < 0.5) continue;
      var r4 = hash(gx + 11, gz + 13);
      // cocotiers près de la côte et en ville basse, manguiers et arbres feuillus ailleurs
      if ((y < 12 && r4 < 0.55) || (lc === 6 && r4 < 0.3)) {
        var ph = 8 + r4 * 6;
        palmInto(gb, x, y, z, ph, r3);
        blobShadowInto(sb, x, z, 3, ph * 0.9);
      } else {
        var r = 2.6 + r4 * 3.2;
        if (lc === 6 || lc === 4) trunkInto(gb, x, y, z, 0.3, 1.6, C_TRUNK);
        treeInto(gb, x, y, z, r, r * 2.1, GREENS[(r3 * 97 | 0) % GREENS.length], r3);
        blobShadowInto(sb, x, z, r * 0.95, r * 1.25);
      }
    }
    if (gb.empty()) return { mesh: null };
    var m = new T.Mesh(gb.build(), worldMat);
    scene.add(m);
    var sm = sb.empty() ? null : shadowMesh(sb);
    if (sm) scene.add(sm);
    return { mesh: m, shadow: sm, tris: (gb.i.length + sb.i.length) / 3 };
  }
  function disposeChunk(c) {
    [c.mesh, c.shadow].forEach(function (m) { if (m) { scene.remove(m); m.geometry.dispose(); } });
  }
  function resetChunks() { Object.keys(chunks).forEach(function (k) { disposeChunk(chunks[k]); delete chunks[k]; }); }

  function viewH() { return FRUSTUM / camera.zoom; }
  function updateChunks() {
    var H = viewH(), t = controls.target, want = {};
    var hi = QUALITY === 'haute';
    var R = H < (hi ? 1900 : 1200) ? clamp(H * (hi ? 1.15 : 0.9), 700, hi ? 2300 : 1100) : 0;
    if (R) {
      var ci0 = Math.floor((t.x - R - CX0) / CH), ci1 = Math.floor((t.x + R - CX0) / CH);
      var cj0 = Math.floor((t.z - R - CZ0) / CH), cj1 = Math.floor((t.z + R - CZ0) / CH);
      for (var ci = ci0; ci <= ci1; ci++) for (var cj = cj0; cj <= cj1; cj++) {
        var cx = CX0 + (ci + 0.5) * CH, cz = CZ0 + (cj + 0.5) * CH;
        if (dist2(cx, cz, t.x, t.z) < Math.pow(R + CH * 0.5, 2)) want[ci + ',' + cj] = [ci, cj, dist2(cx, cz, t.x, t.z)];
      }
    }
    Object.keys(chunks).forEach(function (k) {
      if (!want[k]) { disposeChunk(chunks[k]); delete chunks[k]; dirty = true; }
    });
    var todo = Object.keys(want).filter(function (k) { return !chunks[k]; }).sort(function (a, b) { return want[a][2] - want[b][2]; });
    if (todo.length) {
      chunks[todo[0]] = buildChunk(want[todo[0]][0], want[todo[0]][1]);
      dirty = true;
    }
    if (dyn.ruralPts) {
      dyn.ruralPts.visible = H > 1300;
      dyn.ruralPts.material.size = H > 6000 ? 1.5 : 2.2;
    }
    return todo.length > 1;
  }

  // ------------------------------------------------------------------
  // Lieux du jeu : modèles détaillés posés sur les vraies emprises
  // ------------------------------------------------------------------
  var UNIT = {};
  function prismGeo() {
    var A = [-.5, 0, -.5], B = [.5, 0, -.5], C = [.5, 0, .5], D = [-.5, 0, .5], E = [-.5, 1, 0], F = [.5, 1, 0];
    var tris = [A, F, B, A, E, F, D, C, F, D, F, E, A, D, E, B, F, C];
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array([].concat.apply([], tris)), 3));
    g.computeVertexNormals();
    return g;
  }
  function makeUnits() {
    var defs = {
      box: new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      prism: prismGeo(),
      pyramid: new T.ConeGeometry(0.7071, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0),
      cyl: new T.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0),
      cone: new T.ConeGeometry(0.5, 1, 7).translate(0, 0.5, 0),
      ball: new T.IcosahedronGeometry(0.5, 1).translate(0, 0.5, 0)
    };
    Object.keys(defs).forEach(function (k) {
      var g = defs[k].index ? defs[k].toNonIndexed() : defs[k];
      g.computeVertexNormals();
      UNIT[k] = { geo: g, pos: g.attributes.position.array, nor: g.attributes.normal.array };
    });
  }

  var merge = { p: [], n: [], c: [] };
  var curPlace = null, curBase = new T.Matrix4(), curTop = 0, curSV = 1, curY = 0;
  var _m = new T.Matrix4(), _nm = new T.Matrix3(), _v = new T.Vector3(), _cc = new T.Color();
  var IDENT = new T.Matrix4();

  // Ajoute une pièce (repère local du bâtiment, 1 unité ≈ 2,5 m) : y = base de la pièce
  function P(unit, color, x, y, z, sx, sy, sz, ry, world) {
    var u = UNIT[unit];
    tmpQ.setFromAxisAngle(UP, ry || 0);
    _m.compose(tmpV.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
    if (!world) _m.premultiply(curBase);
    _nm.getNormalMatrix(_m);
    _cc.set(color);
    for (var i = 0; i < u.pos.length; i += 3) {
      _v.set(u.pos[i], u.pos[i + 1], u.pos[i + 2]).applyMatrix4(_m);
      merge.p.push(_v.x, _v.y, _v.z);
      _v.set(u.nor[i], u.nor[i + 1], u.nor[i + 2]).applyMatrix3(_nm).normalize();
      merge.n.push(_v.x, _v.y, _v.z);
      merge.c.push(_cc.r, _cc.g, _cc.b);
    }
    var top = world ? y + sy - curY : (y + sy) * curSV;
    if (top > curTop) curTop = top;
  }
  function begin(placeId, x, z, rot, s, sv, fw, fd) {
    var y = heightAt(x, z);
    curPlace = placeId; curTop = 0; curSV = sv; curY = y;
    curBase.compose(tmpV.set(x, y, z), tmpQ.setFromAxisAngle(UP, rot || 0), tmpS.set(s, sv, s));
    mergedRanges.push({ id: placeId, start: merge.p.length / 3, end: 0 });
    if (fw) P('box', '#b8a68a', 0, -3, 0, fw, 3.15, fd);
    return y;
  }
  function end() {
    mergedRanges[mergedRanges.length - 1].end = merge.p.length / 3;
    var base = new T.Vector3().setFromMatrixPosition(curBase);
    landmarkTop[curPlace] = base.y + curTop;
    landmarkPos[curPlace] = base;
    curPlace = null;
  }

  function palmPart(x, z) {
    P('cyl', '#8b7458', x, 0, z, 0.25, 3.8, 0.25);
    P('cone', '#4f8a3a', x, 3.4, z, 3.0, 0.8, 3.0);
  }
  function treePart(x, z, s) {
    s = s || 1;
    P('cyl', '#6b5038', x, 0, z, 0.3 * s, 1.2 * s, 0.3 * s);
    P('ball', '#467636', x, 0.9 * s, z, 2.4 * s, 2.0 * s, 2.4 * s);
  }
  function columns(x0, x1, z, h, n, color) {
    for (var i = 0; i < n; i++) P('box', color, lerp(x0, x1, i / (n - 1)), 0, z, 0.3, h, 0.3);
  }
  function flag(x, z, h) {
    P('cyl', '#dddddd', x, 0, z, 0.12, h, 0.12);
    P('box', '#1d5fa8', x + 0.8, h - 1.0, z, 1.5, 0.5, 0.06);   // drapeau haïtien : bleu
    P('box', '#c8102e', x + 0.8, h - 1.5, z, 1.5, 0.5, 0.06);   // et rouge
  }
  function colonialHouse(x, z, w, d, wall, roof, floors) {
    var h = 2.6 * (floors || 1);
    P('box', wall, x, 0, z, w, h, d);
    P('box', '#f3efe6', x, h * 0.48, z + d / 2 + 0.6, w, 0.15, 1.2);        // galerie / balcon
    columns(x - w / 2 + 0.2, x + w / 2 - 0.2, z + d / 2 + 1.1, h * 0.48, 4, '#f3efe6');
    P('pyramid', roof, x, h, z, w + 0.6, 1.4, d + 0.6);
  }

  // Un constructeur par type de lieu (repère local, grand axe = x)
  var BUILD = {
    townhall: function () {   // Hôtel de ville
      P('box', '#f2eee4', 0, 0, 0, 9, 4.2, 6);
      P('box', '#f2eee4', 0, 4.2, 0, 7, 1.0, 5);
      columns(-3.6, 3.6, 3.4, 4.2, 6, '#ffffff');
      P('box', '#ffffff', 0, 4.1, 3.4, 8.2, 0.4, 1.0);
      P('prism', '#6a7a86', 0, 5.2, 0, 7.4, 1.4, 5.4);
      flag(0, 5.5, 4.5);
    },
    market: function () {     // Marché en fer : deux halles métalliques vertes à toit rouge + tour à horloge
      [-5.6, 5.6].forEach(function (cx) {
        for (var i = 0; i < 4; i++) {
          P('box', '#2f6b4f', cx - 3.9 + i * 2.6, 0, -2.4, 0.3, 3.4, 0.3);
          P('box', '#2f6b4f', cx - 3.9 + i * 2.6, 0, 2.4, 0.3, 3.4, 0.3);
        }
        P('box', '#2f6b4f', cx, 3.2, 0, 8.6, 0.35, 5.4);
        P('prism', '#a8382f', cx, 3.55, 0, 9.0, 1.6, 6.0);
        P('box', '#d9c9a3', cx, 0, 0, 7.6, 0.25, 4.4);
        for (var k = 0; k < 4; k++) P('box', ['#e9b44c', '#e76f51', '#8ab17d', '#f4a261'][k], cx - 2.8 + k * 1.9, 0.25, 0, 1.2, 0.6, 1.0);
      });
      P('box', '#2f6b4f', 0, 0, 0, 2.6, 7.2, 2.6);
      P('box', '#f4f1e8', 0, 5.4, 1.32, 1.4, 1.4, 0.05);
      P('pyramid', '#a8382f', 0, 7.2, 0, 3.2, 2.0, 3.2);
    },
    church: function () {     // Cathédrale Saint-Philippe-et-Saint-Jacques
      P('box', '#ece0c6', -1.5, 0, 0, 11, 5.5, 6.5);
      P('prism', '#8b9096', -1.5, 5.5, 0, 11.4, 2.2, 7);
      P('box', '#ece0c6', 4.6, 0, 0, 3.4, 10, 3.4);
      P('pyramid', '#8b9096', 4.6, 10, 0, 3.8, 3.0, 3.8);
      P('box', '#f5f5f5', 4.6, 13, 0, 0.2, 1.8, 0.2);
      P('box', '#f5f5f5', 4.6, 13.9, 0, 0.2, 0.2, 1.0);
    },
    square: function () {     // Place Toussaint-Louverture
      P('box', '#7fae58', 0, 0, 0, 11, 0.25, 11);
      P('box', '#e3d6b8', 0, 0.02, 0, 11, 0.26, 1.4);
      P('box', '#e3d6b8', 0, 0.02, 0, 1.4, 0.26, 11);
      P('box', '#d8d2c4', 0, 0.25, 0, 1.6, 1.0, 1.6);
      P('box', '#4b4f54', 0, 1.25, 0, 0.5, 1.4, 0.5);
      treePart(-3.5, -3.5); treePart(3.5, -3.5); treePart(-3.5, 3.5); treePart(3.5, 3.5);
    },
    port: function () {       // entrepôt du wharf (les jetées réelles sont ajoutées à part)
      P('box', '#c9b79c', 0, 0, 0, 7, 3.0, 4.5);
      P('prism', '#8b4a2b', 0, 3.0, 0, 7.4, 1.2, 5);
    },
    tourism: function (id) {
      if (id === 'bassin_bleu') {   // bassins et cascade
        P('box', '#8c8c86', -2, 0, 0, 6, 3.5, 3);
        P('cyl', '#29c4cc', 0, 0.1, 3, 6, 0.3, 4);
        P('cyl', '#29c4cc', -3, 1.6, -0.5, 4, 0.3, 2.6);
        P('box', '#e9fbff', -1.2, 0.3, 1.4, 0.8, 3.2, 0.4);
        P('ball', '#6d6d68', 3.5, 0, 1, 2.2, 1.6, 2);
        treePart(-5, 3); treePart(4, -2, 1.2);
        return;
      }
      if (id === 'cyvadier') {      // plage : parasols et paillote
        ['#e63946', '#f4a300', '#2a9d8f'].forEach(function (c, i) {
          P('cyl', '#eeeeee', -3 + i * 3, 0, 1, 0.12, 2, 0.12);
          P('cone', c, -3 + i * 3, 1.8, 1, 2.4, 0.7, 2.4);
        });
        P('box', '#f2d7a6', 0, 0, -3, 5, 2.6, 3);
        P('pyramid', '#8b5a2b', 0, 2.6, -3, 5.6, 1.4, 3.6);
        palmPart(4, -2); palmPart(-5, -1);
        return;
      }
      // promenade du bord de mer : dallage, lampadaires, bancs, palmiers
      P('box', '#e7dcc6', 0, 0, 0, 22, 0.25, 4);
      for (var i = 0; i < 5; i++) {
        P('cyl', '#3a3a3a', -9 + i * 4.5, 0.25, -1.6, 0.12, 2.6, 0.12);
        P('ball', '#fff3c4', -9 + i * 4.5, 2.8, -1.6, 0.5, 0.5, 0.5);
        P('box', '#2a9d8f', -7 + i * 4.5, 0.25, 1.2, 1.4, 0.45, 0.5);
      }
      palmPart(-11, -2.5); palmPart(-4, -2.6); palmPart(4, -2.6); palmPart(11, -2.5);
    },
    health: function (id) {
      if (id === 'hopital') {         // Hôpital Saint-Michel
        P('box', '#f7f7f4', 0, 0, 0, 12, 4.4, 7);
        P('box', '#c8102e', 0, 3.6, 3.52, 12, 0.35, 0.05);
        P('box', '#f7f7f4', 4, 0, -5, 4, 3.2, 3);
        P('box', '#e4e4e0', 0, 4.4, 0, 12.2, 0.3, 7.2);
        P('box', '#c8102e', -3, 4.7, 0, 3, 0.12, 0.9);
        P('box', '#c8102e', -3, 4.7, 0, 0.9, 0.12, 3);
        P('box', '#2f6fb5', 3, 0, 3.6, 3, 2.6, 0.2);
        return;
      }
      P('box', '#f4f4f0', 0, 0, 0, 5.5, 3, 4.2);
      P('prism', '#3d6fa8', 0, 3, 0, 6, 1.3, 4.8);
      P('box', '#c8102e', 0, 1.8, 2.12, 1.2, 0.35, 0.05);
      P('box', '#c8102e', 0, 1.6, 2.12, 0.35, 0.8, 0.05);
      palmPart(4, 1);
    },
    school: function (id) {
      if (id === 'upsej') {
        P('box', '#e8e2d2', 0, 0, 0, 11, 6.2, 6);
        for (var f = 0; f < 2; f++) P('box', '#7aa5c9', 0, 1.2 + f * 3, 3.02, 9.5, 1.0, 0.05);
        P('prism', '#3f8f5a', 0, 6.2, 0, 11.6, 1.4, 6.6);
        treePart(-6, 5); flag(5, 4.5, 5);
        return;
      }
      var big = id === 'lycee_pinchinat', L = big ? 12 : 8;
      P('box', '#f2c94c', 0, 0, -1, L, 3.4, 4.2);
      P('box', '#f2c94c', -L / 2 + 2, 0, 2.5, 4, 3.4, 3.6);
      P('prism', big ? '#2f6fb5' : '#9c4a2f', 0, 3.4, -1, L + 0.6, 1.4, 4.8);
      P('prism', big ? '#2f6fb5' : '#9c4a2f', -L / 2 + 2, 3.4, 2.5, 4.4, 1.4, 4.2, Math.PI / 2);
      P('box', '#e3d3ae', 1.5, 0, 2.5, L - 5, 0.12, 3.6);
      flag(L / 2 - 1, 2.5, 5);
    },
    culture: function (id) {
      if (id === 'cine_institute') {
        P('box', '#3d3d55', 0, 0, 0, 7, 4.5, 5);
        P('box', '#f4a300', 0, 3.4, 2.55, 6, 0.8, 0.1);
        P('box', '#e63946', 0, 0, 2.55, 2, 2.6, 0.1);
        P('prism', '#6a6a7a', 0, 4.5, 0, 7.4, 1.1, 5.4);
        return;
      }
      colonialHouse(0, 0, 6, 5, '#46b8b5', '#a8382f', 2);              // maison à galeries
      ['#e63946', '#f4a300', '#8e44ad', '#2a9d8f'].forEach(function (c, i) {
        P('ball', c, -2.2 + i * 1.5, 1.2, 3.9, 0.9, 1.0, 0.5);           // masques en papier mâché
      });
    },
    energy: function () {     // centrale EDH
      P('box', '#8d9399', 0, 0, 0, 8, 4.2, 6);
      P('prism', '#6c7277', 0, 4.2, 0, 8.4, 1.1, 6.4);
      P('cyl', '#b5b9bd', -2.5, 4.2, -1.5, 1.1, 6, 1.1);
      P('cyl', '#b5b9bd', 0.5, 4.2, -1.5, 1.1, 6, 1.1);
      P('cyl', '#e8e8e8', 6, 0, -1, 3, 2.6, 3);
      P('cyl', '#e8e8e8', 6, 0, 2.6, 3, 2.6, 3);
      P('box', '#d0b000', -4, 0, 4, 2, 2, 1.4);
    },
    water: function () {      // réservoir DINEPA
      P('cyl', '#d5e1e6', 0, 0, 0, 7, 4, 7);
      P('cone', '#9fb3bd', 0, 4, 0, 7.4, 1.2, 7.4);
      P('box', '#e8e2d2', 5, 0, 2, 3, 2.4, 2.4);
      P('prism', '#3d6fa8', 5, 2.4, 2, 3.4, 1, 2.8);
    },
    transport: function () {  // gare des tap-taps
      P('box', '#bdb5a5', 0, 0, 0, 12, 0.2, 6);
      for (var i = 0; i < 4; i++) P('box', '#555555', -5 + i * 3.3, 0, -2, 0.25, 3, 0.25);
      P('box', '#a8382f', 0, 3, -2, 12, 0.25, 3);
      P('box', '#e63946', -3, 0.2, 1.6, 3.2, 1.6, 1.6);
      P('box', '#f4a300', 1.5, 0.2, 1.6, 3.2, 1.6, 1.6);
      P('box', '#ffffff', -3, 1.8, 1.6, 2.2, 0.5, 1.5);
      P('box', '#ffffff', 1.5, 1.8, 1.6, 2.2, 0.5, 1.5);
    },
    airport: function () {    // aérogare et tour de contrôle (la piste réelle est tracée avec les routes)
      P('box', '#ece7dc', 0, 0, 0, 9, 3.2, 5);
      P('prism', '#3d6fa8', 0, 3.2, 0, 9.4, 1.1, 5.4);
      P('cyl', '#ece7dc', 7, 0, 0, 2, 7, 2);
      P('cyl', '#7fb7d9', 7, 7, 0, 2.6, 1.4, 2.6);
    },
    bank: function () {
      colonialHouse(0, 0, 7, 5.5, '#f1d1c4', '#5b6e7c', 2);
      P('box', '#2e9b55', 0, 3.2, 3.95, 3, 0.6, 0.08);
    },
    village: null
  };
  var FOOT = {   // emprise du modèle en unités locales (grand axe, petit axe)
    townhall: [9, 6], market: [21, 6], church: [15, 6.5], square: [11, 11], port: [7, 4.5], tourism: [10, 6],
    health: [12, 7], school: [12, 8], culture: [7, 7], energy: [12, 8], water: [10, 8], transport: [12, 6],
    airport: [12, 6], bank: [8, 8]
  };
  var DEFAULT_S = { square: 5.5, transport: 2.8, tourism: 2.6, port: 2.6, airport: 2.6 };

  // Prisme horizontal en coordonnées monde (jetées), ajouté au lieu courant
  function worldPrism(poly, y0, y1, c) {
    var gb = new GB();
    gb.walls(poly, y0, y1, c);
    gb.flat(poly, y1, c);
    // conversion indexé → triangles (format du maillage fusionné)
    for (var k = 0; k < gb.i.length; k++) {
      var v = gb.i[k];
      merge.p.push(gb.p[v * 3], gb.p[v * 3 + 1], gb.p[v * 3 + 2]);
      merge.n.push(gb.n[v * 3], gb.n[v * 3 + 1], gb.n[v * 3 + 2]);
      merge.c.push(gb.c[v * 3], gb.c[v * 3 + 1], gb.c[v * 3 + 2]);
    }
  }

  function buildLandmarks() {
    var A = D3.anchors || {}, lmShadow = [];
    ctx.data.pois.forEach(function (p) {
      var fn = BUILD[p.type], an = A[p.id], s0 = proj(p.lat, p.lng);
      var x = an ? an.x : s0.x, z = an ? an.z : s0.z, rot = an ? an.a : 0;
      if (!fn) {     // pas de modèle (bourg de Marbial : vraies maisons) → simple repère
        landmarkPos[p.id] = new T.Vector3(x, heightAt(x, z), z);
        landmarkTop[p.id] = landmarkPos[p.id].y + 6;
        return;
      }
      var f = FOOT[p.type] || [8, 8], s, sv;
      if (an && an.l) {
        s = clamp(Math.min(an.l / f[0], an.w / f[1]), 1.6, 4.5);
        sv = clamp(s * 0.9, 1.7, 3.2);
      } else { s = DEFAULT_S[p.type] || 2.5; sv = Math.min(s, 2.8); }
      if (p.type === 'airport' && D3.infra && D3.infra.apron && D3.infra.apron.length) {
        // aérogare à côté de l'aire de stationnement réelle
        var ap = D3.infra.apron[0], ax = 0, az = 0;
        ap.forEach(function (q) { ax += q[0]; az += q[1]; });
        x = ax / ap.length + 60; z = az / ap.length;
      }
      var flat = p.type === 'port' || p.type === 'airport' || p.id === 'promenade' || p.type === 'square';
      begin(p.id, x, z, rot, s, sv, flat ? 0 : f[0], flat ? 0 : f[1]);
      fn(p.id);
      if (!flat) {     // ombre au sol du modèle (rectangle de son emprise)
        var cs = Math.cos(rot), sn = Math.sin(rot), hx = f[0] * s / 2, hz = f[1] * s / 2;
        lmShadow.push({ poly: [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(function (q) { return [x + q[0] * cs + q[1] * sn, z - q[0] * sn + q[1] * cs]; }), h: curTop * 0.8 });
      }
      if (p.type === 'port' && D3.infra) {      // jetées réelles du wharf, sur pilotis
        (D3.infra.pier || []).forEach(function (ring) {
          var poly = ring.slice(0, -1);
          worldPrism(poly, 1.2, 2.0, col('#8a6a48'));
          poly.forEach(function (q) { P('box', '#5a4632', q[0], -4, q[1], 0.6, 5.2, 0.6, 0, true); });
        });
      }
      end();
    });
    ctx.data.zones.forEach(function (z) {
      var poly = zonePolys[z.id], cx = 0, cz = 0;
      poly.forEach(function (p) { cx += p.x; cz += p.z; });
      cx /= poly.length; cz /= poly.length;
      landmarkPos[z.id] = new T.Vector3(cx, heightAt(cx, cz), cz);
      landmarkTop[z.id] = heightAt(cx, cz) + 8;
    });
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(merge.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(merge.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(merge.c, 3));
    mergedMesh = new T.Mesh(g, worldMat);
    scene.add(mergedMesh);
    var sb = new GB();
    lmShadow.forEach(function (o) { shadowInto(sb, o.poly, o.h); });
    scene.add(shadowMesh(sb));
    merge = null;
  }

  // Éléments qui changent avec l'état du jeu (panneaux solaires…)
  function buildDynamic() {
    var panelMat = new T.MeshLambertMaterial({ color: '#1f3b73' });
    function panels(id, n) {
      var g = new T.Group(), b = landmarkPos[id];
      if (!b) return g;
      for (var i = 0; i < n; i++) {
        var m = new T.Mesh(UNIT.box.geo, panelMat);
        m.scale.set(4.5, 0.3, 2.8);
        m.position.set(b.x - 6 + (i % 3) * 5.5, landmarkTop[id] + 0.4, b.z - 3 + Math.floor(i / 3) * 3.6);
        m.rotation.set(-0.3, 0, 0);
        g.add(m);
      }
      g.visible = false;
      scene.add(g);
      return g;
    }
    dyn.solarHosp = panels('hopital', 6);
    dyn.solarMarbial = panels('cs_marbial', 3);
  }

  // ------------------------------------------------------------------
  // Végétation de la ville et des abords (tuiles) : voir buildChunk
  // Véhicules : tap-taps et motos sur les itinéraires réels
  // ------------------------------------------------------------------
  function makePath(pts) {
    var cum = [0];
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i].x - pts[i - 1].x, dz = pts[i].z - pts[i - 1].z;
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dz * dz));
    }
    return { pts: pts, cum: cum, len: cum[cum.length - 1] };
  }
  var _pa = { x: 0, y: 0, z: 0, dx: 1, dz: 0 };
  function pointAt(path, s) {
    var c = path.cum, lo = 0, hi = c.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (c[mid] < s) lo = mid; else hi = mid; }
    var a = path.pts[lo], b = path.pts[hi], t = (s - c[lo]) / ((c[hi] - c[lo]) || 1);
    _pa.x = a.x + (b.x - a.x) * t; _pa.y = a.y + (b.y - a.y) * t; _pa.z = a.z + (b.z - a.z) * t;
    var l = (c[hi] - c[lo]) || 1;
    _pa.dx = (b.x - a.x) / l; _pa.dz = (b.z - a.z) / l;
    return _pa;
  }
  var routes = {};
  function routePath(id, lift) {
    var r = routes[id];
    if (!r) return null;
    var pts = [];
    for (var k = 0; k < r.p.length; k += 2) pts.push({ x: r.p[k], z: r.p[k + 1] });
    return makePath(densifyT(pts).map(function (p) { return { x: p.x, y: Math.max(0.5, heightAt(p.x, p.z)) + (lift || 0.5), z: p.z }; }));
  }

  function buildVehicles() {
    var perRoute = { rn4: 14, west: 8, east: 8, marbial: 6, airport: 3, port: 3 };
    var colors = ['#e63946', '#f4a300', '#1d5fa8', '#2a9d8f', '#8e44ad', '#ff6f3c', '#2e9b55'];
    Object.keys(routes).forEach(function (id) {
      var n = perRoute[id] || (routes[id].kind === 'town' ? 3 : 0);
      if (!n) return;
      var path = routePath(id, 0.6);
      for (var i = 0; i < n; i++) {
        vehicles.push({ path: path, s: rand() * path.len, dir: rand() < 0.5 ? 1 : -1, speed: 8 + rand() * 6,
          color: colors[(rand() * colors.length) | 0], moto: rand() < 0.4, rank: rand() });
      }
    });
    vehicles.sort(function (a, b) { return a.rank - b.rank; });
    var cars = vehicles.filter(function (v) { return !v.moto; }), motos = vehicles.filter(function (v) { return v.moto; });
    vehMeshes.body = new T.InstancedMesh(UNIT.box.geo, new T.MeshLambertMaterial(), cars.length);
    vehMeshes.top = new T.InstancedMesh(UNIT.box.geo, new T.MeshLambertMaterial({ color: '#fafafa' }), cars.length);
    vehMeshes.moto = new T.InstancedMesh(UNIT.box.geo, new T.MeshLambertMaterial({ color: '#222222' }), motos.length);
    vehMeshes.rider = new T.InstancedMesh(UNIT.box.geo, new T.MeshLambertMaterial(), motos.length);
    var c = new T.Color();
    cars.forEach(function (v, i) { v.slot = i; vehMeshes.body.setColorAt(i, c.set(v.color)); });
    motos.forEach(function (v, i) { v.slot = i; vehMeshes.rider.setColorAt(i, c.set(v.color)); });
    ['body', 'top', 'moto', 'rider'].forEach(function (k) {
      vehMeshes[k].instanceMatrix.setUsage(T.DynamicDrawUsage);
      vehMeshes[k].frustumCulled = false;
      scene.add(vehMeshes[k]);
    });
    updateVehicles(0);
  }
  function placeInst(mesh, i, p, yaw, lx, ly, sx, sy, sz) {
    var cs = Math.cos(yaw), sn = Math.sin(yaw);
    tmpQ.setFromAxisAngle(UP, yaw);
    tmpM.compose(tmpV.set(p.x + lx * cs, p.y + ly, p.z - lx * sn), tmpQ, tmpS.set(sx, sy, sz));
    mesh.setMatrixAt(i, tmpM);
  }
  var _q = { x: 0, y: 0, z: 0 };
  function updateVehicles(dt) {
    var econ = ctx.state().ind.economie, share = 0.45 + econ / 100 * 0.55, K = 1.3;   // légèrement grossis pour la lisibilité
    vehicles.forEach(function (v) {
      v.s += v.speed * v.dir * dt;
      if (v.s > v.path.len) { v.s = v.path.len; v.dir = -1; }
      if (v.s < 0) { v.s = 0; v.dir = 1; }
      var p = pointAt(v.path, v.s), dx = p.dx * v.dir, dz = p.dz * v.dir, yaw = Math.atan2(-dz, dx);
      _q.x = p.x - dz * 1.8; _q.y = p.y; _q.z = p.z + dx * 1.8;      // circulation à droite
      if (v.rank > share) _q.y = -500;
      if (v.moto) {
        placeInst(vehMeshes.moto, v.slot, _q, yaw, 0, 0.3, 2 * K, 0.9 * K, 0.6 * K);
        placeInst(vehMeshes.rider, v.slot, _q, yaw, -0.2, 1.1 * K, 0.6 * K, 0.9 * K, 0.6 * K);
      } else {
        placeInst(vehMeshes.body, v.slot, _q, yaw, 0, 0.3, 5 * K, 1.9 * K, 2.2 * K);
        placeInst(vehMeshes.top, v.slot, _q, yaw, -0.6 * K, 2.2 * K, 3 * K, 0.7 * K, 2.1 * K);
      }
    });
    ['body', 'top', 'moto', 'rider'].forEach(function (k) { vehMeshes[k].instanceMatrix.needsUpdate = true; });
  }

  // Canots de pêche devant le wharf
  function buildBoats() {
    var piers = (D3.infra && D3.infra.pier) || [], b = landmarkPos.port;
    if (!b) return;
    var spots = [];
    var cx = b.x, cz = b.z + 160;
    for (var i = 0; i < 9; i++) {
      var x = cx - 160 + rand() * 320, z = cz + rand() * 160;
      if (heightAt(x, z) < -1) spots.push({ x: x, z: z, r: rand() * 6, ph: rand() * 6 });
    }
    var cols = ['#e63946', '#2a9d8f', '#f4a300', '#1d5fa8'];
    var hull = new T.InstancedMesh(UNIT.box.geo, new T.MeshLambertMaterial(), spots.length);
    var deck = new T.InstancedMesh(UNIT.box.geo, new T.MeshLambertMaterial({ color: '#f1f1f1' }), spots.length);
    var c = new T.Color();
    spots.forEach(function (s, i) { hull.setColorAt(i, c.set(cols[i % 4])); });
    boats = { hull: hull, deck: deck, spots: spots };
    hull.frustumCulled = deck.frustumCulled = false;
    scene.add(hull); scene.add(deck);
    updateBoats();
  }
  function updateBoats() {
    if (!boats) return;
    boats.spots.forEach(function (s, i) {
      var y = Math.sin(time * 1.8 + s.ph) * 0.15;
      tmpQ.setFromEuler(new T.Euler(Math.sin(time * 1.3 + s.ph) * 0.05, s.r, 0));
      tmpM.compose(tmpV.set(s.x, y - 0.3, s.z), tmpQ, tmpS.set(7, 1.1, 2));
      boats.hull.setMatrixAt(i, tmpM);
      tmpM.compose(tmpV.set(s.x, y + 0.8, s.z), tmpQ, tmpS.set(2.2, 0.6, 1.6));
      boats.deck.setMatrixAt(i, tmpM);
    });
    boats.hull.instanceMatrix.needsUpdate = boats.deck.instanceMatrix.needsUpdate = true;
  }

  // Limite de la commune et sections communales
  function buildBoundary() {
    var pts = densify(D3.commune.map(function (p) { return { x: p[0], z: p[1] }; }), 60);
    var v = pts.map(function (p) { return new T.Vector3(p.x, Math.max(1, heightAt(p.x, p.z)) + 6, p.z); });
    var line = new T.Line(new T.BufferGeometry().setFromPoints(v), new T.LineBasicMaterial({ color: '#fff4c2', transparent: true, opacity: 0.75, fog: false }));
    scene.add(line);
    dyn.boundary = line;
    labelLayer = document.createElement('div');
    labelLayer.id = 'labels3d';
    wrap.appendChild(labelLayer);
    (D3.sections || []).forEach(function (s) {
      var el = document.createElement('div');
      el.className = 'sec3';
      el.textContent = s.name;
      labelLayer.appendChild(el);
      sectionEls.push({ el: el, x: s.label[0], z: s.label[1], y: heightAt(s.label[0], s.label[1]) });
    });
  }

  // ------------------------------------------------------------------
  // Calques de diagnostic
  // ------------------------------------------------------------------
  // Voile posé sur le relief (grille G), cellules retenues par keep(x, z)
  function drapeGrid(G, bbox, keep, color, opacity, lift) {
    var i0 = Math.max(0, Math.floor((bbox.x0 - G.x0) / G.step)), i1 = Math.min(G.nx - 2, Math.ceil((bbox.x1 - G.x0) / G.step));
    var j0 = Math.max(0, Math.floor((bbox.z0 - G.z0) / G.step)), j1 = Math.min(G.nz - 2, Math.ceil((bbox.z1 - G.z0) / G.step));
    var pos = [], idx = [], map = {};
    function v(i, j) {
      var k = j * G.nx + i;
      if (map[k] === undefined) { map[k] = pos.length / 3; pos.push(G.x0 + i * G.step, Math.max(0.3, G.h[k]) + lift, G.z0 + j * G.step); }
      return map[k];
    }
    for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
      var cx = G.x0 + (i + 0.5) * G.step, cz = G.z0 + (j + 0.5) * G.step;
      if (G === GC && inFine(cx, cz)) continue;
      if (!keep(cx, cz, i, j)) continue;
      var a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    var mat = new T.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    var m = new T.Mesh(g, mat);
    m.renderOrder = 4;
    return m;
  }
  function drapePoly(poly, color, opacity) {
    var b = polyBBox(poly), parts = new T.Group();
    var keep = function (x, z) { return heightAt(x, z) > 0.2 && inPoly(x, z, poly); };
    if (b.x0 < GF.x0 || b.x1 > GF.x1 || b.z0 < GF.z0 || b.z1 > GF.z1) parts.add(drapeGrid(GC, b, keep, color, opacity, 2.5));
    parts.add(drapeGrid(GF, b, keep, color, opacity, 1.2));
    return parts;
  }
  function circlePoly(center, radius) {
    var pts = [];
    for (var i = 0; i < 64; i++) {
      var a = i / 64 * Math.PI * 2;
      pts.push(proj(center[0] + Math.sin(a) * radius / KLAT, center[1] + Math.cos(a) * radius / KLNG));
    }
    return pts;
  }
  function glowPoints(list, color, size) {
    var pos = new Float32Array(Math.max(1, list.length) * 3);
    list.forEach(function (p, i) { pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; });
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setDrawRange(0, list.length);
    var pts = new T.Points(g, new T.PointsMaterial({ color: color, size: size, sizeAttenuation: false, map: glowTex,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }));
    pts.renderOrder = 6;
    pts.frustumCulled = false;
    pts.userData.base = size;
    return pts;
  }

  // --- Eau & risques d'inondation ---
  function buildLayerEau() {
    var g = new T.Group();
    // Zones basses exposées (dérivées du relief réel) : < 3,5 m au-dessus de la mer ou du lit d'une rivière proche
    var near = new Float32Array(GF.nx * GF.nz).fill(1e9);
    rivers.forEach(function (r) {
      if ((r.w || 0) < 9) return;
      densify(r.pts, 10).forEach(function (p) {
        if (!inFine(p.x, p.z)) return;
        var bed = heightAt(p.x, p.z), R = 140, ci = Math.round((p.x - GF.x0) / GF.step), cj = Math.round((p.z - GF.z0) / GF.step), rr = Math.ceil(R / GF.step);
        for (var j = Math.max(0, cj - rr); j <= Math.min(GF.nz - 1, cj + rr); j++) for (var i = Math.max(0, ci - rr); i <= Math.min(GF.nx - 1, ci + rr); i++) {
          var k = j * GF.nx + i;
          if (bed < near[k] && dist2(GF.x0 + i * GF.step, GF.z0 + j * GF.step, p.x, p.z) < R * R) near[k] = bed;
        }
      });
    });
    var risk = drapeGrid(GF, { x0: GF.x0, x1: GF.x1, z0: GF.z0, z1: GF.z1 }, function (x, z, i, j) {
      var k = j * GF.nx + i, h = Math.min(GF.h[k], GF.h[k + 1], GF.h[k + GF.nx], GF.h[k + GF.nx + 1]);
      if (h < 0.3) return false;
      return h < 3.5 || (near[k] < 1e8 && h - near[k] < 3.5);
    }, '#5aa9ff', 0.3, 1.0);
    g.add(risk);
    // Zones inondables suivies par le jeu (couleur selon l'état du chantier)
    dyn.flood = [];
    ctx.data.zones.filter(function (z) { return z.kind === 'flood'; }).forEach(function (z) {
      var m = drapePoly(zonePolys[z.id], '#1a5cff', 0.5);
      m.userData.zone = z.id;
      dyn.flood.push(m);
      g.add(m);
    });
    // Halo le long des grandes rivières
    var halo = new T.MeshBasicMaterial({ color: '#4fc3ff', transparent: true, opacity: 0.35, depthWrite: false, blending: T.AdditiveBlending, fog: false });
    dyn.waterHalo = halo;
    var gb = new GB(), white = new T.Color(1, 1, 1);
    rivers.forEach(function (r) {
      if ((r.w || 0) < 9 || r.pts.length < 2) return;
      ribbonInto(gb, densifyT(r.pts), r.w * 3, function (x, z) { return Math.max(0.4, heightAt(x, z) + 1.5); }, white);
    });
    var hm = new T.Mesh(gb.build(), halo);
    hm.renderOrder = 5;
    g.add(hm);
    // Réservoirs et points d'eau
    ctx.data.pois.filter(function (p) { return p.type === 'water'; }).forEach(function (p) {
      var s = landmarkPos[p.id] || proj(p.lat, p.lng);
      var ring = new T.Mesh(new T.RingGeometry(38, 46, 48), new T.MeshBasicMaterial({ color: '#1f78ff', transparent: true, opacity: 0.8, side: T.DoubleSide, fog: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.x, heightAt(s.x, s.z) + 2, s.z);
      g.add(ring);
    });
    g.visible = false;
    scene.add(g);
    return g;
  }

  // --- Énergie : nuit, quartiers électrifiés (réseau EDH intermittent) vs dans le noir ---
  function inCoverage(x, z) {
    return coverage.some(function (c) { return dist2(x, z, c.x, c.z) < c.r * c.r; });
  }
  function buildLayerEnergie() {
    var g = new T.Group(), E = ctx.data.energy;
    E.coverage.forEach(function (c) { g.add(drapePoly(circlePoly(c.center, c.radius), '#ffd34d', 0.12)); });
    E.offgrid.forEach(function (c) { g.add(drapePoly(circlePoly(c.center, c.radius), '#0b1220', 0.3)); });
    // Poteaux et câbles EDH
    var poles = [], wireMat = new T.LineBasicMaterial({ color: '#ffcc33', transparent: true, opacity: 0.9, fog: false });
    dyn.gridPaths = [];
    E.grid.forEach(function (l) {
      var pts = densify(projAll(l.coords), 45).map(function (p) { return { x: p.x, y: heightAt(p.x, p.z) + 9, z: p.z }; });
      pts.forEach(function (p) { poles.push({ x: p.x, y: p.y - 9, z: p.z }); });
      g.add(new T.Line(new T.BufferGeometry().setFromPoints(pts.map(function (p) { return new T.Vector3(p.x, p.y, p.z); })), wireMat));
      dyn.gridPaths.push(makePath(pts));
    });
    var pm = new T.InstancedMesh(UNIT.cyl.geo, new T.MeshLambertMaterial({ color: '#6b5a48' }), Math.max(1, poles.length));
    poles.forEach(function (p, i) { tmpM.compose(tmpV.set(p.x, p.y, p.z), tmpQ.identity(), tmpS.set(0.5, 9, 0.5)); pm.setMatrixAt(i, tmpM); });
    g.add(pm);
    dyn.sparks = [];
    dyn.gridPaths.forEach(function (p) { for (var i = 0; i < 5; i++) dyn.sparks.push({ path: p, s: rand() * p.len }); });
    dyn.sparkPts = glowPoints(dyn.sparks.map(function () { return { x: 0, y: 0, z: 0 }; }), '#ffe066', 10);
    g.add(dyn.sparkPts);

    // Lumières des bâtiments réels : abonnés EDH dans la zone desservie (délestage : deux groupes),
    // lampes à kérosène / petites lampes solaires ailleurs
    var A = [], B = [], kero = [];
    for (var i = 0; i < BD.polys.length; i++) {
      var x = BD.cx[i], z = BD.cz[i], p = { x: x, y: (BD.top[i] || heightAt(x, z) + 4) + 1, z: z }, h = hash(i, 5);
      if (inCoverage(x, z) && h < 0.62) (hash(i, 6) < 0.55 ? A : B).push(p);
      else if (h < 0.75) kero.push(p);
    }
    for (var r = 0; r < BR.n; r += 5) {
      var rx = BR.xz[r * 2], rz = BR.xz[r * 2 + 1];
      kero.push({ x: rx, y: heightAt(rx, rz) + 4, z: rz });
    }
    dyn.glowA = glowPoints(A, '#ffcc66', 9); dyn.glowB = glowPoints(B, '#ffcc66', 9);
    dyn.glowK = glowPoints(kero, '#c4702a', 5);
    g.add(dyn.glowA); g.add(dyn.glowB); g.add(dyn.glowK);
    dyn.civicGroup = new T.Group();
    g.add(dyn.civicGroup);

    // Lampadaires solaires (chantier « éclairage public ») le long des axes principaux de la ville
    var lamps = [];
    roads.forEach(function (rd) {
      if (rd.c > 2) return;
      densify(rd.pts, 40).forEach(function (p, k) {
        if (p.x * p.x + p.z * p.z > 1600 * 1600) return;
        var side = k % 2 ? 5.5 : -5.5;
        lamps.push({ x: p.x + side, y: heightAt(p.x + side, p.z), z: p.z });
      });
    });
    dyn.lampPosts = instancedList(UNIT.cyl.geo, '#4a4a4a', lamps, 0.35, 7, 0.35, 0);
    dyn.lampHeads = instancedList(UNIT.box.geo, '#fff6c8', lamps, 1.6, 0.4, 0.8, 7);
    dyn.lampGlow = glowPoints(lamps.map(function (l) { return { x: l.x, y: l.y + 7.5, z: l.z }; }), '#fff1a8', 12);
    g.add(dyn.lampGlow);
    g.visible = false;
    scene.add(g);
    return g;
  }
  function instancedList(geo, color, list, sx, sy, sz, dy) {
    var m = new T.InstancedMesh(geo, new T.MeshLambertMaterial({ color: color }), Math.max(1, list.length));
    list.forEach(function (t, i) { tmpM.compose(tmpV.set(t.x, t.y + dy, t.z), tmpQ.identity(), tmpS.set(sx, sy, sz)); m.setMatrixAt(i, tmpM); });
    m.count = list.length;
    scene.add(m);
    return m;
  }
  function rebuildCivicGlows() {
    var grp = dyn.civicGroup;
    if (!grp) return;
    while (grp.children.length) { var c = grp.children.pop(); c.geometry.dispose(); }
    var stable = [], flicker = [];
    ctx.data.pois.forEach(function (p) {
      var b = landmarkPos[p.id];
      if (!b) return;
      var pt = { x: b.x, y: landmarkTop[p.id] + 2, z: b.z };
      var solar = (p.id === 'hopital' && solved('p_hopital')) || (p.id === 'cs_marbial' && solved('p_cs_marbial'));
      if (solar) stable.push(pt);
      else if (inCoverage(b.x, b.z)) flicker.push(pt);
    });
    dyn.civicStable = glowPoints(stable, '#fff3b0', 30);
    dyn.civicFlicker = glowPoints(flicker, '#ffcc55', 24);
    grp.add(dyn.civicStable); grp.add(dyn.civicFlicker);
  }

  // --- Flux économiques : pôles et flux le long des itinéraires réels ---
  function buildLayerEco() {
    var g = new T.Group(), EC = ctx.data.economy;
    dyn.hubs = [];
    EC.hubs.forEach(function (h) {
      var s = proj(h.center[0], h.center[1]), y = heightAt(s.x, s.z);
      var r = 40 + 110 * h.weight;
      var ring = new T.Mesh(new T.RingGeometry(r, r + 10, 48), new T.MeshBasicMaterial({ color: '#16a34a', transparent: true, opacity: 0.85,
        side: T.DoubleSide, depthWrite: false, fog: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.x, y + 3, s.z);
      var beam = new T.Mesh(new T.CylinderGeometry(6, 6, 1, 12, 1, true), new T.MeshBasicMaterial({ color: '#1fbf5f', transparent: true,
        opacity: 0.28, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false }));
      var H = 60 + 220 * h.weight;
      beam.scale.y = H;
      beam.position.set(s.x, y + H / 2, s.z);
      g.add(ring); g.add(beam);
      dyn.hubs.push({ ring: ring, beam: beam });
    });
    var colors = { import: '#00c853', agri: '#ffd600', sea: '#00b0ff', tourism: '#ff6d00' };
    var ROUTE_OF = { flux_rn4: 'rn4', flux_marbial: 'marbial', flux_port: 'port', flux_tourisme: 'airport' };
    dyn.flows = [];
    var all = [], cols = [];
    EC.flows.forEach(function (f) {
      var path = routePath(ROUTE_OF[f.id], 8);
      if (!path && f.coords) path = makePath(densifyT(projAll(f.coords)).map(function (p) { return { x: p.x, y: heightAt(p.x, p.z) + 8, z: p.z }; }));
      if (!path) return;
      if (f.id === 'flux_tourisme') path = makePath(path.pts.slice().reverse());
      var c = new T.Color(colors[f.kind] || '#4cd964');
      g.add(new T.Line(new T.BufferGeometry().setFromPoints(path.pts.map(function (p) { return new T.Vector3(p.x, p.y, p.z); })),
        new T.LineBasicMaterial({ color: c, transparent: true, opacity: 0.85, fog: false })));
      var n = clamp(Math.round(path.len / 45), 12, 400);
      for (var i = 0; i < n; i++) {
        dyn.flows.push({ path: path, s: i / n * path.len, speed: 70 + rand() * 30 });
        all.push(0, 0, 0); cols.push(c.r, c.g, c.b);
      }
    });
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(all, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
    dyn.flowPts = new T.Points(geo, new T.PointsMaterial({ size: 10, sizeAttenuation: false, map: dotTex, vertexColors: true,
      transparent: true, depthWrite: false, depthTest: false, alphaTest: 0.1, fog: false }));
    dyn.flowPts.frustumCulled = false;
    dyn.flowPts.renderOrder = 7;
    g.add(dyn.flowPts);
    g.visible = false;
    scene.add(g);
    return g;
  }

  // ------------------------------------------------------------------
  // Marqueurs cliquables (DOM) et étiquettes des sections communales
  // ------------------------------------------------------------------
  function buildMarkers() {
    markerLayer = document.createElement('div');
    markerLayer.id = 'markers3d';
    wrap.appendChild(markerLayer);
    markerLayer.addEventListener('wheel', function (e) {
      e.preventDefault();
      renderer.domElement.dispatchEvent(new WheelEvent('wheel', e));
    }, { passive: false });
    Object.keys(ctx.places).forEach(function (id) {
      var el = document.createElement('div');
      el.className = 'm3';
      el.title = ctx.places[id].name;
      el.addEventListener('click', function (e) { e.stopPropagation(); ctx.onPlaceClick(id); });
      markerLayer.appendChild(el);
      markerEls[id] = el;
      renderMarker(id);
    });
    var attr = document.createElement('div');
    attr.id = 'attrib3d';
    attr.innerHTML = 'Relief : Terrarium/SRTM · Bâtiments, routes, rivières : © contributeurs <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL), Overture Maps, ESA WorldCover · hauteurs estimées';
    wrap.appendChild(attr);
  }
  function renderMarker(id) {
    var el = markerEls[id];
    if (el) el.innerHTML = ctx.markerHTML(id) + '<span class="lbl3">' + ctx.places[id].name + '</span>';
  }
  function screenOf(x, y, z, w, h) {
    tmpV.set(x, y, z).project(camera);
    return { x: (tmpV.x + 1) / 2 * w, y: (1 - tmpV.y) / 2 * h };
  }
  function updateMarkers() {
    var w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight, H = viewH();
    markerLayer.classList.toggle('far', H > 2500);
    for (var id in markerEls) {
      var b = landmarkPos[id], el = markerEls[id];
      if (!b) { el.style.display = 'none'; continue; }
      var s = screenOf(b.x, landmarkTop[id] + 3, b.z, w, h);
      if (s.x < -30 || s.y < -30 || s.x > w + 30 || s.y > h + 40) { el.style.display = 'none'; continue; }
      el.style.display = '';
      el.style.transform = 'translate(' + s.x.toFixed(1) + 'px,' + s.y.toFixed(1) + 'px)';
    }
    var showSec = H > 2200;
    dyn.boundary.visible = H > 1800;
    labelLayer.style.display = showSec ? '' : 'none';
    if (showSec) sectionEls.forEach(function (o) {
      var s = screenOf(o.x, o.y + 40, o.z, w, h);
      o.el.style.transform = 'translate(' + s.x.toFixed(0) + 'px,' + s.y.toFixed(0) + 'px)';
    });
  }

  // ------------------------------------------------------------------
  // Caméra isométrique et interactions
  // ------------------------------------------------------------------
  var FRUSTUM = 1000, CAM_D = 30000, HOME = { x: 60, z: 160, zoom: 1.55 }, LIM;
  function buildCamera() {
    var w = wrap.clientWidth || 800, h = wrap.clientHeight || 600, a = w / h;
    camera = new T.OrthographicCamera(-FRUSTUM * a, FRUSTUM * a, FRUSTUM, -FRUSTUM, 10, 90000);
    var pol = 0.95, az = 0.55;
    camera.position.set(HOME.x + CAM_D * Math.sin(pol) * Math.sin(az), CAM_D * Math.cos(pol), HOME.z + CAM_D * Math.sin(pol) * Math.cos(az));
    camera.zoom = HOME.zoom;
    camera.updateProjectionMatrix();
    controls = new T.MapControls(camera, renderer.domElement);
    controls.target.set(HOME.x, 0, HOME.z);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.screenSpacePanning = false;
    controls.minZoom = FRUSTUM / 16000;
    controls.maxZoom = FRUSTUM / 35;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = 1.22;
    controls.zoomSpeed = 1.2;
    var cb = polyBBox(D3.commune.map(function (p) { return { x: p[0], z: p[1] }; }));
    LIM = { x0: cb.x0 - 1500, x1: cb.x1 + 1500, z0: cb.z0 - 1500, z1: cb.z1 + 3000 };
    controls.addEventListener('change', function () {
      var t = controls.target, cx = clamp(t.x, LIM.x0, LIM.x1), cz = clamp(t.z, LIM.z0, LIM.z1);
      if (cx !== t.x || cz !== t.z) {
        camera.position.x += cx - t.x; camera.position.z += cz - t.z;
        t.x = cx; t.z = cz;
      }
      dirty = true;
    });
    controls.update();
  }
  function onResize() {
    var w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    var a = w / h;
    camera.left = -FRUSTUM * a; camera.right = FRUSTUM * a; camera.top = FRUSTUM; camera.bottom = -FRUSTUM;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  function flyTo(x, z, zoom) {
    var y = Math.max(0, heightAt(x, z));
    tween = { t: 0, x0: controls.target.x, y0: controls.target.y, z0: controls.target.z, x1: x, y1: y, z1: z,
      zoom0: camera.zoom, zoom1: zoom, off: camera.position.clone().sub(controls.target) };
  }
  function stepTween(dt) {
    if (!tween) return false;
    tween.t = Math.min(1, tween.t + dt / 0.8);
    var e = tween.t < 0.5 ? 2 * tween.t * tween.t : 1 - Math.pow(-2 * tween.t + 2, 2) / 2;
    // zoom en arc : on dézoome un peu pendant les longs trajets
    var d = Math.hypot(tween.x1 - tween.x0, tween.z1 - tween.z0), H0 = FRUSTUM / tween.zoom0, H1 = FRUSTUM / tween.zoom1;
    var Hm = Math.max(H0, H1, d * 0.45), H = e < 0.5 ? lerp(H0, Hm, e * 2) : lerp(Hm, H1, (e - 0.5) * 2);
    controls.target.set(lerp(tween.x0, tween.x1, e), lerp(tween.y0, tween.y1, e), lerp(tween.z0, tween.z1, e));
    camera.position.copy(controls.target).add(tween.off);
    camera.zoom = FRUSTUM / H;
    camera.updateProjectionMatrix();
    if (tween.t >= 1) tween = null;
    return true;
  }
  function bindPicking() {
    var down = null, el = renderer.domElement;
    el.addEventListener('pointerdown', function (e) { down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointerup', function (e) {
      if (!down || Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 5 || e.button !== 0) return;
      var r = el.getBoundingClientRect();
      var ndc = new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      var hit = raycaster.intersectObject(mergedMesh, false)[0];
      if (!hit) return;
      var vi = hit.faceIndex * 3;
      for (var i = 0; i < mergedRanges.length; i++) {
        if (vi >= mergedRanges[i].start && vi < mergedRanges[i].end) { ctx.onPlaceClick(mergedRanges[i].id); return; }
      }
    });
  }

  // Ombres portées « cuites » au sol : chaque emprise projetée selon la direction du soleil
  // (aucune carte d'ombres temps réel : lisible à tous les zooms et quasi gratuit pour le GPU)
  var SUN_DIR = new T.Vector3(-0.55, 0.72, 0.28).normalize();
  var SHV = { x: -SUN_DIR.x / SUN_DIR.y, z: -SUN_DIR.z / SUN_DIR.y };
  function hull(pts) {      // enveloppe convexe (chaîne monotone)
    pts.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    function cross(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    var lo = [], up = [], i;
    for (i = 0; i < pts.length; i++) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], pts[i]) <= 0) lo.pop(); lo.push(pts[i]); }
    for (i = pts.length - 1; i >= 0; i--) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], pts[i]) <= 0) up.pop(); up.push(pts[i]); }
    up.pop(); lo.pop();
    return lo.concat(up);
  }
  var C_SH = new T.Color(1, 1, 1);
  function shadowInto(gb, poly, h, lift) {
    var pts = [], k, dx = SHV.x * h, dz = SHV.z * h;
    for (k = 0; k < poly.length; k++) { pts.push([poly[k][0], poly[k][1]]); pts.push([poly[k][0] + dx, poly[k][1] + dz]); }
    var hl = hull(pts);
    if (hl.length < 3) return;
    var base = gb.p.length / 3;
    for (k = 0; k < hl.length; k++) gb.vert(hl[k][0], Math.max(0.3, heightAt(hl[k][0], hl[k][1])) + (lift || 0.8), hl[k][1], 0, 1, 0, C_SH);
    // hull : sens trigonométrique dans (x, z) → horaire vu du dessus : on inverse
    for (k = 1; k < hl.length - 1; k++) gb.i.push(base, base + k + 1, base + k);
  }
  function blobShadowInto(gb, x, z, r, h) {
    var cx = x + SHV.x * h, cz = z + SHV.z * h, base = gb.p.length / 3, n = 7;
    gb.vert(cx, Math.max(0.3, heightAt(cx, cz)) + 0.8, cz, 0, 1, 0, C_SH);
    for (var k = 0; k < n; k++) {
      var a = k / n * Math.PI * 2, px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r * 0.8;
      gb.vert(px, Math.max(0.3, heightAt(px, pz)) + 0.8, pz, 0, 1, 0, C_SH);
    }
    for (k = 0; k < n; k++) gb.i.push(base, base + 1 + (k + 1) % n, base + 1 + k);
  }
  function shadowMesh(gb) {
    var m = new T.Mesh(gb.build(), shadowMat);
    m.renderOrder = 1;
    return m;
  }

  // ------------------------------------------------------------------
  // Jour / nuit et boucle de rendu
  // ------------------------------------------------------------------
  var DAY_SEA = new T.Color('#2b86b0'), NIGHT_SEA = new T.Color('#0d2a45'), FOG_D = new T.Color('#d6e6ee'), FOG_N = new T.Color('#0e1b30');
  function applyNight(n) {
    hemi.intensity = lerp(0.48, 0.08, n);
    sun.intensity = lerp(1.05, 0.06, n);
    sun.color.setRGB(lerp(1, 0.55, n), lerp(0.95, 0.65, n), lerp(0.86, 1, n));
    seaMat.color.copy(DAY_SEA).lerp(NIGHT_SEA, n);
    shadowMat.opacity = 0.42 * (1 - n);
    if (dyn.ruralPts) dyn.ruralPts.material.color.setScalar(lerp(1, 0.22, n));
    scene.fog.color.copy(FOG_D).lerp(FOG_N, n);
    paintSky(n);
    if (markerLayer) markerLayer.classList.toggle('night', n > 0.5);
  }
  function solved(pid) { var s = ctx && ctx.state(); return !!(s && s.projects[pid] && s.projects[pid].status === 'done'); }

  function scaleGlows() {   // taille des lumières proportionnelle au zoom (en pixels)
    var pxm = (renderer.domElement.clientHeight / 2) / viewH();
    [dyn.glowA, dyn.glowB].forEach(function (p) { p.material.size = clamp(16 * pxm, 3, 22); });
    dyn.glowK.material.size = clamp(9 * pxm, 2, 12);
    dyn.lampGlow.material.size = clamp(14 * pxm, 3, 18);
  }

  function animate(dt) {
    time += dt;
    seaTex.offset.x = (seaTex.offset.x + dt * 0.004) % 1;
    seaTex.offset.y = (seaTex.offset.y + dt * 0.0025) % 1;
    waterTex.offset.x = (waterTex.offset.x - dt * 0.3) % 1;
    foamMat.opacity = 0.35 + 0.2 * Math.sin(time * 1.6);
    updateBoats();
    updateVehicles(dt);
    var econ = ctx.state().ind.economie;
    if (layers.eau.visible) {
      dyn.flood.forEach(function (grp) {
        var ok = ctx.placeStatus(grp.userData.zone) === 'solved';
        grp.children.forEach(function (m) {
          m.material.color.set(ok ? '#3ddc84' : '#1a5cff');
          m.material.opacity = ok ? 0.3 : 0.42 + 0.16 * Math.sin(time * 2.4);
        });
      });
      dyn.waterHalo.opacity = 0.25 + 0.12 * Math.sin(time * 1.7);
    }
    if (layers.energie.visible) {
      var pa = dyn.sparkPts.geometry.attributes.position;
      dyn.sparks.forEach(function (sp, i) {
        sp.s = (sp.s + 120 * dt) % sp.path.len;
        var p = pointAt(sp.path, sp.s);
        pa.setXYZ(i, p.x, p.y, p.z);
      });
      pa.needsUpdate = true;
      flickerClock += dt;
      if (flickerClock > 2.6) { flickerClock = 0; flickerOn = !flickerOn; }   // délestage
      dyn.glowB.visible = flickerOn;
      if (dyn.civicFlicker) dyn.civicFlicker.visible = flickerOn;
    }
    if (layers.eco.visible) {
      var fa = dyn.flowPts.geometry.attributes.position, k = 0.45 + econ / 100;
      dyn.flows.forEach(function (f, i) {
        f.s = (f.s + f.speed * k * dt) % f.path.len;
        var p = pointAt(f.path, f.s);
        fa.setXYZ(i, p.x, p.y + Math.sin(time * 4 + i) * 1.5, p.z);
      });
      fa.needsUpdate = true;
      dyn.hubs.forEach(function (h, i) {
        var s = 1 + 0.08 * Math.sin(time * 2 + i);
        h.ring.scale.set(s, s, 1);
        h.beam.material.opacity = 0.2 + 0.12 * Math.sin(time * 2.2 + i);
      });
    }
  }

  function loop(t) {
    requestAnimationFrame(loop);
    if (document.hidden) { lastT = t; return; }
    if (controls.update()) dirty = true;
    var transitioning = Math.abs(night - nightTarget) > 0.005;
    if (!anim && !dirty && !tween && !transitioning && !chunkPending) { lastT = t; return; }
    if (t - lastT < 33) return;                     // ~30 images/s maximum
    var dt = Math.min((t - lastT) / 1000, 0.1);
    lastT = t;
    if (wrap.clientWidth !== renderer.domElement.clientWidth || wrap.clientHeight !== renderer.domElement.clientHeight) onResize();
    if (stepTween(dt)) dirty = true;
    if (transitioning) { night += (nightTarget - night) * Math.min(1, dt * 4); applyNight(night); }
    if (dirty || chunkPending) chunkPending = updateChunks();
    if (anim) animate(dt);
    if (layers.energie && layers.energie.visible) scaleGlows();
    renderer.render(scene, camera);
    updateMarkers();
    dirty = false;
  }
  var chunkPending = true;

  // ------------------------------------------------------------------
  // Mise à jour selon l'état du jeu
  // ------------------------------------------------------------------
  function refreshState() {
    if (dyn.solarHosp) dyn.solarHosp.visible = solved('p_hopital');
    if (dyn.solarMarbial) dyn.solarMarbial.visible = solved('p_cs_marbial');
    var lamps = solved('p_edh');
    dyn.lampPosts.visible = dyn.lampHeads.visible = dyn.lampGlow.visible = lamps;
    var reforest = solved('p_mornes');
    if (reforest !== dyn.lastReforest) {
      if (dyn.lastReforest !== undefined) { colorTerrain(); resetChunks(); chunkPending = true; }
      dyn.lastReforest = reforest;
    }
    rebuildCivicGlows();
    dyn.flood.forEach(function (grp) {
      var ok = ctx.placeStatus(grp.userData.zone) === 'solved';
      grp.children.forEach(function (m) { m.material.color.set(ok ? '#3ddc84' : '#1a5cff'); });
    });
    dirty = true;
  }

  // Bouton de qualité graphique (ombres, densité de végétation) — préférence locale
  function addQualityButton() {
    var tools = document.getElementById('map-tools');
    if (!tools || document.getElementById('btn-quality')) return;
    var b = document.createElement('button');
    b.id = 'btn-quality';
    b.className = 'map-btn';
    b.title = 'Qualité graphique : « haute » ajoute ombres et végétation dense ; « légère » pour les petits PC';
    b.textContent = QUALITY === 'haute' ? '✨ Qualité haute' : '🍃 Qualité légère';
    b.addEventListener('click', function () {
      try { localStorage.setItem('jacmel_qualite', QUALITY === 'haute' ? 'legere' : 'haute'); } catch (e) { /* stockage indisponible */ }
      location.reload();
    });
    tools.insertBefore(b, tools.firstChild);
  }
  function pickQuality() {
    var q = null;
    try { q = localStorage.getItem('jacmel_qualite'); } catch (e) { /* stockage indisponible */ }
    if (q === 'haute' || q === 'legere') return q;
    var mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
    return mem >= 4 && cores >= 4 ? 'haute' : 'legere';
  }

  // ------------------------------------------------------------------
  // Initialisation
  // ------------------------------------------------------------------
  function init(c) {
    ctx = c;
    D3 = window.JACMEL_3D;
    if (!D3) return Promise.reject(new Error('données 3D (data/jacmel3d.js) absentes'));
    LAT0 = D3.meta.origin[0]; LNG0 = D3.meta.origin[1];
    KLNG = Math.cos(LAT0 * Math.PI / 180) * 111320;
    wrap = document.getElementById('map-wrap');
    var host = document.getElementById('map');
    QUALITY = pickQuality();

    GC = decodeGrid(D3.coarse); GF = decodeGrid(D3.fine);
    ctx.data.zones.forEach(function (z) { zonePolys[z.id] = projAll(z.coords); });
    coverage = ctx.data.energy.coverage.map(function (cv) { var p = proj(cv.center[0], cv.center[1]); return { x: p.x, z: p.z, r: cv.radius }; });
    D3.routes.forEach(function (r) { routes[r.id] = r; });

    var dpr = Math.min(window.devicePixelRatio || 1, QUALITY === 'haute' ? 1.25 : 1);
    renderer = new T.WebGLRenderer({ antialias: dpr <= 1, powerPreference: 'default', logarithmicDepthBuffer: false });
    renderer.setPixelRatio(dpr);
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.domElement.className = 'three';
    host.appendChild(renderer.domElement);
    renderer.setSize(wrap.clientWidth || 800, wrap.clientHeight || 600, false);

    scene = new T.Scene();
    makeTextures();
    paintSky(0);
    scene.background = skyTex;
    scene.fog = new T.Fog(FOG_D.clone(), CAM_D - 4000, CAM_D + 42000);
    hemi = new T.HemisphereLight('#e4f0ff', '#8a7d62', 0.62);
    sun = new T.DirectionalLight('#fff1d6', 1.55);
    sun.position.copy(SUN_DIR).multiplyScalar(4000);
    scene.add(hemi); scene.add(sun);
    shadowMat = new T.MeshBasicMaterial({ color: '#1d2a38', transparent: true, opacity: 0.42, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    worldMat = new T.MeshLambertMaterial({ vertexColors: true });

    makeUnits();
    buildCamera();
    buildTerrain();
    buildSea();
    buildWater();
    buildRoads();
    decodeDetail();
    decodeRural();
    buildLandmarks();
    buildCityBuildings();
    buildRuralPoints();
    prepareChunks();
    buildDynamic();
    buildVehicles();
    buildBoats();
    buildBoundary();
    layers.eau = buildLayerEau();
    layers.energie = buildLayerEnergie();
    layers.eco = buildLayerEco();
    buildMarkers();
    bindPicking();
    addQualityButton();
    refreshState();
    applyNight(0);
    window.addEventListener('resize', onResize);
    onResize();
    // premières tuiles autour du centre avant l'affichage
    for (var i = 0; i < 12 && updateChunks(); i++) { /* chargement initial */ }
    requestAnimationFrame(loop);
    return Promise.resolve();
  }

  window.JacmelView3D = {
    name: '3d',
    init: init,
    refreshPlace: function (id) { renderMarker(id); dirty = true; },
    refreshAll: function () { Object.keys(markerEls).forEach(renderMarker); refreshState(); },
    setLayers: function (l) {
      ['eau', 'energie', 'eco'].forEach(function (k) { if (layers[k]) layers[k].visible = !!l[k]; });
      nightTarget = l.energie ? 1 : 0;
      dirty = true;
    },
    setAnim: function (on) { anim = on; dirty = true; },
    focus: function (id) {
      var b = landmarkPos[id];
      if (!b) return;
      var big = ctx.places[id] && ctx.places[id].kind === 'rural';
      flyTo(b.x, b.z, big ? FRUSTUM / 3500 : Math.max(camera.zoom, FRUSTUM / 260));
    },
    recenter: function () { flyTo(HOME.x, HOME.z, HOME.zoom); },
    // pour les tests
    _zoom: function (z) { camera.zoom = z; camera.updateProjectionMatrix(); dirty = true; chunkPending = true; },
    _look: function (x, z, H) { flyTo(x, z, FRUSTUM / H); },
    _debug: function () {
      var n = 0, tris = 0;
      Object.keys(chunks).forEach(function (k) { if (chunks[k].mesh) { n++; tris += chunks[k].tris; } });
      return { chunks: n, chunkTris: tris, roadTris: dyn.roadTris, vehicles: vehicles.length, city: BD.polys.length, rural: BR.n, quality: QUALITY,
        calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, H: viewH() };
    }
  };
})();
