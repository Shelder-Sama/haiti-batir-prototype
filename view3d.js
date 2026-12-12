/* Jacmel : Bâtir ensemble — vue 3D isométrique stylisée (Three.js r147, script classique).
 *
 * Même interface que view2d.js : init(ctx), refreshPlace(id), refreshAll(), setLayers(layers),
 * setAnim(on), focus(id), recenter(). Aucune logique de jeu ici : la vue lit l'état via ctx.
 *
 * Budget performance (PC 4 Go de RAM, GPU intégré) :
 *  - tous les bâtiments fixes sont fusionnés en UN maillage (1 appel de dessin) ;
 *  - maisons, arbres, véhicules, lampadaires = InstancedMesh ;
 *  - matériaux Lambert (éclairage par sommet) ; terrain en Phong « flat » ;
 *  - pas d'ombres portées, pixelRatio ≤ 1,25, 30 images/s maximum, pause onglet caché ;
 *  - rendu à la demande quand l'animation est coupée.
 *
 * Projection : les coordonnées GPS sont converties en mètres puis « compressées » autour du
 * centre historique (le centre est agrandi, les mornes lointains rapprochés) pour qu'un seul
 * diorama montre toute la commune. 1 unité de scène ≈ 10 m au centre-ville. Nord = −z.
 */
(function () {
  'use strict';

  var T = window.THREE;
  var ctx = null;

  // ------------------------------------------------------------------
  // Projection et utilitaires géométriques
  // ------------------------------------------------------------------
  var LAT0, LNG0, KLAT = 111320, KLNG;
  function sDist(d) {               // distance réelle (m) → distance de scène (m)
    if (d < 600) return d * 1.8;
    if (d < 2000) return 1080 + (d - 600) * 0.9;
    return 2340 + (d - 2000) * 0.2;
  }
  function sDistInv(s) {
    if (s < 1080) return s / 1.8;
    if (s < 2340) return 600 + (s - 1080) / 0.9;
    return 2000 + (s - 2340) / 0.2;
  }
  function proj(lat, lng) {
    var e = (lng - LNG0) * KLNG, n = (lat - LAT0) * KLAT, d = Math.sqrt(e * e + n * n);
    var f = d > 0.01 ? sDist(d) / d : 1.8;
    return { x: e * f / 10, z: -n * f / 10 };
  }
  function unproj(x, z) {
    var e = x * 10, n = -z * 10, s = Math.sqrt(e * e + n * n);
    var f = s > 0.01 ? sDistInv(s) / s : 1 / 1.8;
    return [LAT0 + n * f / KLAT, LNG0 + e * f / KLNG];
  }
  function realDist(lat1, lng1, lat2, lng2) {
    var dy = (lat1 - lat2) * KLAT, dx = (lng1 - lng2) * KLNG;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function projAll(coords) { return coords.map(function (c) { return proj(c[0], c[1]); }); }
  function densify(pts, step) {
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], dx = b.x - a.x, dz = b.z - a.z;
      var n = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dz * dz) / step));
      for (var k = 1; k <= n; k++) out.push({ x: a.x + dx * k / n, z: a.z + dz * k / n });
    }
    return out;
  }
  function segDist(px, pz, a, b) {
    var dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    var t = l2 ? ((px - a.x) * dx + (pz - a.z) * dz) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    var x = a.x + t * dx - px, z = a.z + t * dz - pz;
    return Math.sqrt(x * x + z * z);
  }
  function inPoly(x, z, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  // Pseudo-aléatoire déterministe : la ville est identique à chaque chargement
  var seed = 7;
  function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function noise(x, z) {
    return Math.sin(x * 0.031 + 1.3) * Math.cos(z * 0.027 - 0.7) * 0.6 +
      Math.sin(x * 0.071 + z * 0.053) * 0.3 + Math.sin(x * 0.17 - z * 0.13) * 0.12;
  }

  // ------------------------------------------------------------------
  // État de la vue
  // ------------------------------------------------------------------
  var renderer, scene, camera, controls, wrap, markerLayer, raycaster = new T.Raycaster();
  var hemi, sun, seaMat, foamMat, waterTex, seaTex, glowTex, dotTex;
  var markerEls = {}, landmarkTop = {}, landmarkPos = {};
  var mergedMesh = null, mergedRanges = [];
  var layers = { eau: null, energie: null, eco: null };
  var anim = true, dirty = true, lastT = 0, time = 0, night = 0, nightTarget = 0;
  var tween = null, flickerOn = true, flickerClock = 0;
  var coast = [], waterSegs = [], roadSegs = [], zonePolys = {};
  var vehicles = [], vehMeshes = {};
  var dyn = {};                 // éléments dépendant de l'état du jeu (solaire, lampadaires, arbres…)
  var tmpV = new T.Vector3(), tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpS = new T.Vector3();
  var UP = new T.Vector3(0, 1, 0);
  var GRID_ANGLE = -0.12;       // orientation générale du damier du centre historique

  // ------------------------------------------------------------------
  // Terrain : relief continu de la baie vers les mornes, ravines creusées
  // ------------------------------------------------------------------
  var GX0 = -420, GX1 = 340, GZ0 = -520, GZ1 = 200, CELL = 3, NX, NZ;
  var hBase, hCarv, riverK;     // hauteurs avant/après creusement, intensité « lit de rivière »

  function coastZ(x) {
    if (x <= coast[0].x) return coast[0].z;
    for (var i = 1; i < coast.length; i++) {
      if (x <= coast[i].x) {
        var a = coast[i - 1], b = coast[i];
        return a.z + (b.z - a.z) * (x - a.x) / (b.x - a.x);
      }
    }
    return coast[coast.length - 1].z;
  }
  function baseHeight(x, z) {
    var dn = coastZ(x) - z;                        // > 0 : à l'intérieur des terres
    if (dn < 0) return Math.max(-7, dn * 0.18) - 0.3;
    if (dn < 3) return dn * 0.12;                  // plage
    var t = dn - 3;
    var hills = noise(x, z) * clamp((dn - 25) / 140, 0, 1) * 14;
    return Math.max(0.36, 0.36 + 0.012 * t + 0.00042 * t * t + hills);
  }

  function buildTerrain() {
    NX = Math.round((GX1 - GX0) / CELL) + 1;
    NZ = Math.round((GZ1 - GZ0) / CELL) + 1;
    var n = NX * NZ;
    hBase = new Float32Array(n); hCarv = new Float32Array(n); riverK = new Float32Array(n);
    var i, j, k, x, z;
    for (j = 0; j < NZ; j++) for (i = 0; i < NX; i++) {
      k = j * NX + i; x = GX0 + i * CELL; z = GZ0 + j * CELL;
      hBase[k] = hCarv[k] = baseHeight(x, z);
    }
    // Creusement des rivières et ravines
    waterSegs.forEach(function (s) {
      var w = s.w, i0 = Math.max(0, Math.floor((Math.min(s.a.x, s.b.x) - w - GX0) / CELL)),
        i1 = Math.min(NX - 1, Math.ceil((Math.max(s.a.x, s.b.x) + w - GX0) / CELL)),
        j0 = Math.max(0, Math.floor((Math.min(s.a.z, s.b.z) - w - GZ0) / CELL)),
        j1 = Math.min(NZ - 1, Math.ceil((Math.max(s.a.z, s.b.z) + w - GZ0) / CELL));
      for (var jj = j0; jj <= j1; jj++) for (var ii = i0; ii <= i1; ii++) {
        var kk = jj * NX + ii, d = segDist(GX0 + ii * CELL, GZ0 + jj * CELL, s.a, s.b);
        var q = 1 - d / w;
        if (q <= 0) continue;
        q = q * q * (3 - 2 * q);
        if (q > riverK[kk]) {
          hCarv[kk] = hBase[kk] - s.depth * q;
          riverK[kk] = q;
        }
      }
    });

    var geo = new T.BufferGeometry();
    var pos = new Float32Array(n * 3);
    for (k = 0; k < n; k++) {
      pos[k * 3] = GX0 + (k % NX) * CELL;
      pos[k * 3 + 1] = hCarv[k];
      pos[k * 3 + 2] = GZ0 + Math.floor(k / NX) * CELL;
    }
    var idx = new Uint32Array((NX - 1) * (NZ - 1) * 6), p = 0;
    for (j = 0; j < NZ - 1; j++) for (i = 0; i < NX - 1; i++) {
      var a = j * NX + i, b = a + 1, c = a + NX, d = c + 1;
      idx[p++] = a; idx[p++] = c; idx[p++] = b;
      idx[p++] = b; idx[p++] = c; idx[p++] = d;
    }
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setIndex(new T.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    var mesh = new T.Mesh(geo, new T.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 0 }));
    scene.add(mesh);
    dyn.terrain = geo;
    colorTerrain();
  }

  function sample(arr, x, z) {      // interpolation bilinéaire sur la grille
    var fx = clamp((x - GX0) / CELL, 0, NX - 1.001), fz = clamp((z - GZ0) / CELL, 0, NZ - 1.001);
    var i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, k = j * NX + i;
    return lerp(lerp(arr[k], arr[k + 1], tx), lerp(arr[k + NX], arr[k + NX + 1], tx), tz);
  }
  function heightAt(x, z) { return sample(hCarv, x, z); }
  function baseAt(x, z) { return sample(hBase, x, z); }

  var C_SAND = new T.Color('#e6d3a0'), C_SEABED = new T.Color('#9a9474'), C_BED = new T.Color('#8f8a78'),
    C_LOW = new T.Color('#93c45c'), C_MID = new T.Color('#5d9c3e'), C_HIGH = new T.Color('#3d7432'),
    C_TOWN = new T.Color('#c4bba6'), C_BARE = new T.Color('#a8845a'), C_TMP = new T.Color();

  function colorTerrain() {
    var col = dyn.terrain.attributes.color, arr = col.array;
    var mornes = zonePolys.zone_mornes, reforest = solved('p_mornes');
    for (var k = 0; k < NX * NZ; k++) {
      var x = GX0 + (k % NX) * CELL, z = GZ0 + Math.floor(k / NX) * CELL, h = hCarv[k];
      var dn = coastZ(x) - z, nz = noise(x * 1.7, z * 1.7);
      if (dn < 0) C_TMP.copy(C_SEABED);
      else if (dn < 4 && h < 1) C_TMP.copy(C_SAND);
      else {
        var t = clamp(h / 60, 0, 1);
        if (t < 0.4) C_TMP.copy(C_LOW).lerp(C_MID, t / 0.4); else C_TMP.copy(C_MID).lerp(C_HIGH, (t - 0.4) / 0.6);
        var r = Math.sqrt(x * x + z * z);
        if (r < 150 && dn < 110) C_TMP.lerp(C_TOWN, clamp((150 - r) / 60, 0, 0.7));
        if (mornes && inPoly(x, z, mornes)) C_TMP.lerp(C_BARE, reforest ? 0.12 + 0.1 * nz : 0.55 + 0.25 * nz);
        if (dn < 6) C_TMP.lerp(C_SAND, (6 - dn) / 6 * 0.7);
      }
      if (riverK[k] > 0.35) C_TMP.lerp(C_BED, clamp((riverK[k] - 0.35) * 1.6, 0, 0.85));
      var v = 0.94 + nz * 0.06;
      arr[k * 3] = C_TMP.r * v; arr[k * 3 + 1] = C_TMP.g * v; arr[k * 3 + 2] = C_TMP.b * v;
    }
    col.needsUpdate = true;
  }

  // ------------------------------------------------------------------
  // Textures générées (pas d'images à télécharger)
  // ------------------------------------------------------------------
  function canvasTex(size, draw) {
    var c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
  }
  function makeTextures() {
    seaTex = canvasTex(128, function (g, s) {
      g.fillStyle = '#cfd8dc'; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2;
      for (var i = 0; i < 9; i++) {
        var y = rand() * s, x = rand() * s, l = 14 + rand() * 26;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 3, x + l, y); g.stroke();
      }
    });
    seaTex.repeat.set(70, 70);
    waterTex = canvasTex(64, function (g, s) {
      g.fillStyle = '#d6e4ea'; g.fillRect(0, 0, s, s);
      g.fillStyle = 'rgba(255,255,255,0.95)';
      for (var i = 0; i < 7; i++) g.fillRect(rand() * s, rand() * s, 10 + rand() * 14, 2);
    });
    glowTex = canvasTex(64, function (g, s) {
      var gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    });
    glowTex.wrapS = glowTex.wrapT = T.ClampToEdgeWrapping;
    // Pastille à liseré sombre : lisible sur l'herbe comme sur le sable
    dotTex = canvasTex(64, function (g, s) {
      g.beginPath(); g.arc(s / 2, s / 2, s * 0.36, 0, Math.PI * 2);
      g.fillStyle = '#ffffff'; g.fill();
      g.lineWidth = s * 0.1; g.strokeStyle = 'rgba(20,30,20,0.85)'; g.stroke();
    });
    dotTex.wrapS = dotTex.wrapT = T.ClampToEdgeWrapping;
  }

  // ------------------------------------------------------------------
  // Mer, écume, rivières, routes (rubans posés sur le relief)
  // ------------------------------------------------------------------
  function ribbon(pts, width, yFn, uScale) {
    var n = pts.length, pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx = [], len = 0;
    for (var i = 0; i < n; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      var dx = b.x - a.x, dz = b.z - a.z, l = Math.sqrt(dx * dx + dz * dz) || 1;
      var nx = -dz / l * width / 2, nz = dx / l * width / 2, p = pts[i], y = yFn(p.x, p.z);
      if (i) len += Math.sqrt(Math.pow(p.x - pts[i - 1].x, 2) + Math.pow(p.z - pts[i - 1].z, 2));
      pos.set([p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz], i * 6);
      uv.set([len / uScale, 0, len / uScale, 1], i * 4);
      if (i) { var o = (i - 1) * 2; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function buildSea() {
    seaMat = new T.MeshLambertMaterial({ color: '#2f93c6', map: seaTex, transparent: true, opacity: 0.86 });
    var sea = new T.Mesh(new T.PlaneGeometry(3200, 3200), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(-40, 0, 0);
    sea.renderOrder = 1;
    scene.add(sea);
    var bed = new T.Mesh(new T.PlaneGeometry(3200, 3200), new T.MeshLambertMaterial({ color: '#8f8a6a' }));
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(-40, -7.25, 0);
    scene.add(bed);
    // Écume le long du rivage
    var shore = densify(coast, 2).map(function (p) { return { x: p.x, z: p.z + 1.2 }; });
    foamMat = new T.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false });
    var foam = new T.Mesh(ribbon(shore, 1.6, function () { return 0.05; }, 10), foamMat);
    foam.renderOrder = 2;
    scene.add(foam);
  }

  function buildWater() {
    var mat = new T.MeshLambertMaterial({ color: '#3aa0dc', map: waterTex, transparent: true, opacity: 0.92,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    ctx.data.waterways.forEach(function (w) {
      var river = w.type === 'river', depth = river ? 3 : 1.6;
      var pts = densify(projAll(w.coords), 2);
      var g = ribbon(pts, river ? 5.8 : 2.4, function (x, z) { return Math.max(0.06, heightAt(x, z) + depth * 0.45); }, 12);
      scene.add(new T.Mesh(g, mat));
    });
  }

  var ROAD = {
    primary: { w: 3.2, c: '#5b5b5e' }, secondary: { w: 2.7, c: '#66666a' },
    urban: { w: 2.1, c: '#7a746c' }, track: { w: 1.6, c: '#a5835a' }
  };
  function roadY(x, z) { return Math.max(0.3, baseAt(x, z) + 0.16); }  // hauteur non creusée = ponts sur les ravines
  function buildRoads() {
    var mats = {};
    ctx.data.roads.forEach(function (r) {
      var st = ROAD[r.type] || ROAD.urban;
      mats[r.type] = mats[r.type] || new T.MeshLambertMaterial({ color: st.c, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
      var pts = densify(projAll(r.coords), 2);
      scene.add(new T.Mesh(ribbon(pts, st.w, roadY, 10), mats[r.type]));
    });
  }

  // ------------------------------------------------------------------
  // Bâtiments : géométries unitaires fusionnées en un seul maillage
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
      ball: new T.IcosahedronGeometry(0.5, 0).translate(0, 0.5, 0)
    };
    Object.keys(defs).forEach(function (k) {
      var g = defs[k].index ? defs[k].toNonIndexed() : defs[k];
      g.computeVertexNormals();
      UNIT[k] = { geo: g, pos: g.attributes.position.array, nor: g.attributes.normal.array };
    });
  }

  var merge = { p: [], n: [], c: [] };
  var curPlace = null, curBase = new T.Matrix4(), curTop = 0;
  var _m = new T.Matrix4(), _nm = new T.Matrix3(), _c = new T.Color(), _v = new T.Vector3();

  // Ajoute une pièce (repère local du bâtiment) : y = base de la pièce
  function P(unit, color, x, y, z, sx, sy, sz, ry) {
    var u = UNIT[unit];
    tmpQ.setFromAxisAngle(UP, ry || 0);
    _m.compose(tmpV.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz)).premultiply(curBase);
    _nm.getNormalMatrix(_m);
    _c.set(color);
    for (var i = 0; i < u.pos.length; i += 3) {
      _v.set(u.pos[i], u.pos[i + 1], u.pos[i + 2]).applyMatrix4(_m);
      merge.p.push(_v.x, _v.y, _v.z);
      _v.set(u.nor[i], u.nor[i + 1], u.nor[i + 2]).applyMatrix3(_nm).normalize();
      merge.n.push(_v.x, _v.y, _v.z);
      merge.c.push(_c.r, _c.g, _c.b);
    }
    if (y + sy > curTop) curTop = y + sy;
  }
  // Ouvre un bâtiment à (x,z) : socle sous le bâtiment pour épouser la pente
  function begin(placeId, x, z, rot, fw, fd) {
    var y = heightAt(x, z);
    curPlace = placeId;
    curTop = 0;
    curBase.compose(tmpV.set(x, y, z), tmpQ.setFromAxisAngle(UP, rot || 0), tmpS.set(1, 1, 1));
    mergedRanges.push({ id: placeId, start: merge.p.length / 3, end: 0 });
    if (fw) P('box', '#b8a68a', 0, -3, 0, fw, 3.15, fd);
    return y;
  }
  function end() {
    mergedRanges[mergedRanges.length - 1].end = merge.p.length / 3;
    if (curPlace) {
      var base = new T.Vector3().setFromMatrixPosition(curBase);
      landmarkTop[curPlace] = base.y + curTop;
      landmarkPos[curPlace] = base;
    }
    curPlace = null;
  }

  // Petits éléments réutilisables
  function palmPart(x, z) {
    P('cyl', '#8b6b43', x, 0, z, 0.35, 3.4, 0.35);
    P('cone', '#3f9a45', x, 3.0, z, 3.0, 0.9, 3.0);
    P('ball', '#4caf50', x, 3.1, z, 1.2, 0.8, 1.2);
  }
  function treePart(x, z, s) {
    s = s || 1;
    P('cyl', '#7a5a3a', x, 0, z, 0.35 * s, 1.4 * s, 0.35 * s);
    P('ball', '#4f9a3c', x, 1.1 * s, z, 2.4 * s, 2.2 * s, 2.4 * s);
  }
  function columns(x0, x1, z, h, n, color) {
    for (var i = 0; i < n; i++) P('box', color, lerp(x0, x1, i / (n - 1)), 0, z, 0.35, h, 0.35);
  }
  function flag(x, z, h) {
    P('cyl', '#dddddd', x, 0, z, 0.15, h, 0.15);
    P('box', '#1d5fa8', x + 0.8, h - 1.0, z, 1.5, 0.5, 0.08);   // drapeau haïtien : bleu
    P('box', '#c8102e', x + 0.8, h - 1.5, z, 1.5, 0.5, 0.08);   // et rouge
  }
  function colonialHouse(x, z, w, d, wall, roof, floors) {
    var h = 2.6 * (floors || 1);
    P('box', wall, x, 0, z, w, h, d);
    P('box', '#f3efe6', x, h * 0.48, z + d / 2 + 0.6, w, 0.15, 1.2);        // galerie / balcon
    columns(x - w / 2 + 0.2, x + w / 2 - 0.2, z + d / 2 + 1.1, h * 0.48, 4, '#f3efe6');
    P('pyramid', roof, x, h, z, w + 0.6, 1.6, d + 0.6);
  }

  // Un constructeur par type de lieu (tous en coordonnées locales, façade vers le sud/+z)
  var BUILD = {
    townhall: function () {
      P('box', '#f4f1e8', 0, 0, 0, 9, 4.2, 6);
      P('box', '#f4f1e8', 0, 4.2, 0, 7, 1.0, 5);
      columns(-3.6, 3.6, 3.4, 4.2, 6, '#ffffff');
      P('box', '#ffffff', 0, 4.1, 3.4, 8.2, 0.4, 1.0);
      P('prism', '#5b6e7c', 0, 5.2, 0, 7.4, 1.6, 5.4);
      flag(0, 5.5, 4.5);
    },
    market: function () {    // marché en fer : deux halles vertes à toit rouge + tour centrale
      [-5.6, 5.6].forEach(function (cx) {
        for (var i = 0; i < 4; i++) {
          P('box', '#2f6b4f', cx - 3.9 + i * 2.6, 0, -2.4, 0.35, 3.4, 0.35);
          P('box', '#2f6b4f', cx - 3.9 + i * 2.6, 0, 2.4, 0.35, 3.4, 0.35);
        }
        P('box', '#2f6b4f', cx, 3.2, 0, 8.6, 0.4, 5.4);
        P('prism', '#b7372f', cx, 3.6, 0, 9.0, 1.8, 6.0);
        P('box', '#d9c9a3', cx, 0, 0, 7.6, 0.25, 4.4);              // étals
        for (var k = 0; k < 4; k++) P('box', ['#e9b44c', '#e76f51', '#8ab17d', '#f4a261'][k], cx - 2.8 + k * 1.9, 0.25, 0, 1.2, 0.6, 1.0);
      });
      P('box', '#2f6b4f', 0, 0, 0, 2.6, 7.2, 2.6);
      P('box', '#f4f1e8', 0, 5.4, 1.32, 1.4, 1.4, 0.05);             // horloge
      P('pyramid', '#b7372f', 0, 7.2, 0, 3.2, 2.0, 3.2);
    },
    church: function () {
      P('box', '#efe2c4', 0, 0, -1.5, 6.5, 5.5, 11);
      P('prism', '#8b9096', 0, 5.5, -1.5, 11.4, 2.4, 7, Math.PI / 2);
      P('box', '#efe2c4', 0, 0, 4.6, 3.4, 10, 3.4);
      P('pyramid', '#8b9096', 0, 10, 4.6, 3.8, 3.0, 3.8);
      P('box', '#f5f5f5', 0, 13, 4.6, 0.2, 1.8, 0.2);
      P('box', '#f5f5f5', 0, 13.9, 4.6, 1.0, 0.2, 0.2);
    },
    square: function () {
      P('box', '#6fae4a', 0, 0, 0, 11, 0.25, 11);
      P('box', '#e3d6b8', 0, 0.02, 0, 11, 0.26, 1.4);
      P('box', '#e3d6b8', 0, 0.02, 0, 1.4, 0.26, 11);
      P('box', '#d8d2c4', 0, 0.25, 0, 1.6, 1.2, 1.6);                // socle de la statue
      P('box', '#4b4f54', 0, 1.45, 0, 0.6, 1.6, 0.6);
      treePart(-3.5, -3.5); treePart(3.5, -3.5); treePart(-3.5, 3.5); treePart(3.5, 3.5);
    },
    port: function () {     // wharf : entrepôt et embarcadère sur pilotis vers la mer
      P('box', '#c9b79c', 0, 0, -2, 7, 3.2, 4.5);
      P('prism', '#8b4a2b', 0, 3.2, -2, 7.4, 1.4, 5);
      var y0 = heightAt(landmarkPosTmp.x, landmarkPosTmp.z);
      for (var i = 0; i < 7; i++) {
        P('box', '#5a4632', -1.2, -2 - y0, 2 + i * 3, 0.35, 2.7, 0.35);
        P('box', '#5a4632', 1.2, -2 - y0, 2 + i * 3, 0.35, 2.7, 0.35);
      }
      P('box', '#8a6a48', 0, 0.55 - y0, 10, 3.2, 0.3, 20);
      P('box', '#6d5238', -2.6, 0.55 - y0, 18, 2.2, 0.3, 4);
    },
    tourism: function (id) {
      if (id === 'bassin_bleu') {
        P('box', '#8c8c86', -2, 0, 0, 6, 3.5, 3);
        P('cyl', '#29d0d6', 0, 0.1, 3, 6, 0.3, 4);
        P('cyl', '#29d0d6', -3, 1.6, -0.5, 4, 0.3, 2.6);
        P('box', '#e9fbff', -1.2, 0.3, 1.4, 0.8, 3.2, 0.4);           // cascade
        P('ball', '#6d6d68', 3.5, 0, 1, 2.2, 1.6, 2);
        treePart(-5, 3); treePart(4, -2, 1.2);
        return;
      }
      if (id === 'cyvadier') {
        ['#e63946', '#f4a300', '#2a9d8f'].forEach(function (c, i) {
          P('cyl', '#eeeeee', -3 + i * 3, 0, 1, 0.12, 2, 0.12);
          P('cone', c, -3 + i * 3, 1.8, 1, 2.4, 0.7, 2.4);
        });
        P('box', '#f2d7a6', 0, 0, -3, 5, 2.6, 3);
        P('pyramid', '#8b5a2b', 0, 2.6, -3, 5.6, 1.4, 3.6);
        palmPart(4, -2); palmPart(-5, -1);
        return;
      }
      // Promenade du bord de mer : dallage, lampadaires, bancs, palmiers
      P('box', '#e7dcc6', 0, 0, 0, 22, 0.25, 4);
      for (var i = 0; i < 5; i++) {
        P('cyl', '#3a3a3a', -9 + i * 4.5, 0.25, -1.6, 0.15, 2.6, 0.15);
        P('ball', '#fff3c4', -9 + i * 4.5, 2.8, -1.6, 0.5, 0.5, 0.5);
        P('box', '#2a9d8f', -7 + i * 4.5, 0.25, 1.2, 1.4, 0.45, 0.5);
      }
      palmPart(-11, -2.5); palmPart(-4, -2.6); palmPart(4, -2.6); palmPart(11, -2.5);
    },
    health: function (id) {
      if (id === 'hopital') {
        P('box', '#f7f7f4', 0, 0, 0, 12, 4.4, 7);
        P('box', '#c8102e', 0, 3.6, 3.52, 12, 0.35, 0.05);
        P('box', '#f7f7f4', 4, 0, -5, 4, 3.2, 3);
        P('box', '#e4e4e0', 0, 4.4, 0, 12.2, 0.3, 7.2);
        P('box', '#c8102e', -3, 4.7, 0, 3, 0.12, 0.9);                  // croix rouge sur le toit
        P('box', '#c8102e', -3, 4.7, 0, 0.9, 0.12, 3);
        P('box', '#2f6fb5', 3, 0, 3.6, 3, 2.6, 0.2);                    // entrée des urgences
        return;
      }
      P('box', '#f4f4f0', 0, 0, 0, 5.5, 3, 4.2);
      P('prism', '#3d6fa8', 0, 3, 0, 6, 1.4, 4.8);
      P('box', '#c8102e', 0, 1.8, 2.12, 1.2, 0.35, 0.05);
      P('box', '#c8102e', 0, 1.6, 2.12, 0.35, 0.8, 0.05);
      palmPart(4, 1);
    },
    school: function (id) {
      if (id === 'upsej') {
        P('box', '#e8e2d2', 0, 0, 0, 11, 6.2, 6);
        for (var f = 0; f < 2; f++) P('box', '#7aa5c9', 0, 1.2 + f * 3, 3.02, 9.5, 1.0, 0.05);
        P('prism', '#3f8f5a', 0, 6.2, 0, 11.6, 1.6, 6.6);
        P('box', '#d9c9a3', 0, 0, 6, 11, 0.15, 5);
        treePart(-6, 6); flag(5, 5, 5);
        return;
      }
      var big = id === 'lycee_pinchinat', L = big ? 14 : 8;
      P('box', '#f2c94c', 0, 0, 0, L, 3.4, 4.6);
      P('box', '#f2c94c', -L / 2 + 2, 0, -4, 4, 3.4, 4);
      P('prism', big ? '#2f6fb5' : '#9c4a2f', 0, 3.4, 0, L + 0.6, 1.5, 5.2);
      P('prism', big ? '#2f6fb5' : '#9c4a2f', -L / 2 + 2, 3.4, -4, 4.6, 1.5, 4.4, Math.PI / 2);
      P('box', '#e3d3ae', 1, 0, 5.5, L - 2, 0.12, 5);                   // cour
      flag(L / 2 - 1, 6, 5);
    },
    culture: function (id) {
      if (id === 'cine_institute') {
        P('box', '#3d3d55', 0, 0, 0, 7, 4.5, 5);
        P('box', '#f4a300', 0, 3.4, 2.55, 6, 0.8, 0.1);
        P('box', '#e63946', 0, 0, 2.55, 2, 2.6, 0.1);
        P('prism', '#6a6a7a', 0, 4.5, 0, 7.4, 1.2, 5.4);
        return;
      }
      colonialHouse(0, 0, 6, 5, '#46c3c0', '#b7372f', 2);              // maison à galeries « gingerbread »
      ['#e63946', '#f4a300', '#8e44ad', '#2a9d8f'].forEach(function (c, i) {
        P('ball', c, -2.2 + i * 1.5, 1.2, 3.9, 0.9, 1.0, 0.5);           // masques en papier mâché
      });
    },
    energy: function () {   // centrale thermique EDH
      P('box', '#8d9399', 0, 0, 0, 8, 4.2, 6);
      P('prism', '#6c7277', 0, 4.2, 0, 8.4, 1.2, 6.4);
      P('cyl', '#b5b9bd', -2.5, 4.2, -1.5, 1.1, 6, 1.1);
      P('cyl', '#b5b9bd', 0.5, 4.2, -1.5, 1.1, 6, 1.1);
      P('cyl', '#e8e8e8', 6, 0, -1, 3, 2.6, 3);
      P('cyl', '#e8e8e8', 6, 0, 2.6, 3, 2.6, 3);
      P('box', '#d0b000', -4, 0, 4, 2, 2, 1.4);                          // transformateur
    },
    water: function () {    // réservoir DINEPA
      P('cyl', '#d5e1e6', 0, 0, 0, 7, 4, 7);
      P('cone', '#9fb3bd', 0, 4, 0, 7.4, 1.2, 7.4);
      P('box', '#e8e2d2', 5, 0, 2, 3, 2.4, 2.4);
      P('prism', '#3d6fa8', 5, 2.4, 2, 3.4, 1, 2.8);
    },
    transport: function () {  // aire d'arrêt des tap-taps
      P('box', '#bdb5a5', 0, 0, 0, 12, 0.2, 6);
      for (var i = 0; i < 4; i++) P('box', '#555555', -5 + i * 3.3, 0, -2, 0.3, 3, 0.3);
      P('box', '#b7372f', 0, 3, -2, 12, 0.25, 3);
      P('box', '#e63946', -3, 0.2, 1.6, 3.2, 1.6, 1.6);
      P('box', '#f4a300', 1.5, 0.2, 1.6, 3.2, 1.6, 1.6);
      P('box', '#ffffff', -3, 1.8, 1.6, 2.2, 0.5, 1.5);
      P('box', '#ffffff', 1.5, 1.8, 1.6, 2.2, 0.5, 1.5);
    },
    airport: function () {
      P('box', '#4a4a4d', 0, 0, 6, 70, 0.15, 5);                         // piste
      for (var i = 0; i < 8; i++) P('box', '#f2f2f2', -30 + i * 8.5, 0.15, 6, 3, 0.05, 0.4);
      P('box', '#ece7dc', 0, 0, -2, 9, 3.2, 5);
      P('prism', '#3d6fa8', 0, 3.2, -2, 9.4, 1.2, 5.4);
      P('cyl', '#ece7dc', 7, 0, -2, 2, 7, 2);
      P('cyl', '#7fb7d9', 7, 7, -2, 2.6, 1.4, 2.6);
    },
    bank: function () {
      colonialHouse(0, 0, 7, 5.5, '#f1d1c4', '#5b6e7c', 2);
      P('box', '#2e9b55', 0, 3.2, 3.95, 3, 0.6, 0.08);
    },
    village: function () {     // Marbial : hameau de kay en tôle
      var spots = [[-6, -3], [-1, -6], [4, -4], [-4, 3], [2, 2], [7, 3]];
      spots.forEach(function (s, i) {
        P('box', ['#f2e2c4', '#cde6c2', '#f4c2a1', '#e8e8e8'][i % 4], s[0], 0, s[1], 3.2, 2.2, 2.6);
        P('prism', ['#9aa3a8', '#8b4a2b', '#a8432f'][i % 3], s[0], 2.2, s[1], 3.6, 1.1, 3.0);
      });
      treePart(-8, 4); treePart(9, -3); treePart(0, 7, 1.2);
    }
  };
  var FOOT = {   // emprise (pour le socle et pour écarter les maisons générées)
    townhall: [10, 8], market: [24, 7], church: [8, 15], square: [12, 12], port: [8, 6], tourism: [10, 6],
    health: [9, 7], school: [12, 9], culture: [8, 7], energy: [12, 8], water: [10, 8], transport: [13, 7],
    airport: [12, 7], bank: [8, 8], village: [16, 12]
  };
  var landmarkPosTmp = { x: 0, z: 0 };

  function buildLandmarks() {
    ctx.data.pois.forEach(function (p) {
      var fn = BUILD[p.type];
      if (!fn) return;
      var s = proj(p.lat, p.lng), f = FOOT[p.type] || [8, 8];
      var rot = GRID_ANGLE;
      if (p.type === 'airport') rot = 0.05;
      landmarkPosTmp = s;
      begin(p.id, s.x, s.z, rot, p.type === 'port' || p.type === 'airport' || p.id === 'promenade' ? 0 : f[0], f[1]);
      fn(p.id);
      end();
    });
    // Zones : pas de bâtiment, un repère au centroïde
    ctx.data.zones.forEach(function (z) {
      var poly = zonePolys[z.id], cx = 0, cz = 0;
      poly.forEach(function (p) { cx += p.x; cz += p.z; });
      cx /= poly.length; cz /= poly.length;
      landmarkPos[z.id] = new T.Vector3(cx, heightAt(cx, cz), cz);
      landmarkTop[z.id] = heightAt(cx, cz) + 3;
    });

    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(merge.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(merge.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(merge.c, 3));
    mergedMesh = new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true }));
    scene.add(mergedMesh);
    merge = null;  // libère la mémoire temporaire
  }

  // Éléments qui changent avec l'état du jeu (panneaux solaires…)
  function buildDynamic() {
    var panelMat = new T.MeshLambertMaterial({ color: '#1f3b73' });
    function panels(id, n) {
      var g = new T.Group(), b = landmarkPos[id];
      if (!b) return g;
      for (var i = 0; i < n; i++) {
        var m = new T.Mesh(UNIT.box.geo, panelMat);
        m.scale.set(2.2, 0.15, 1.4);
        m.position.set(b.x + 1 + (i % 3) * 2.5 - 2.5, landmarkTop[id] + 0.1, b.z - 1.5 + Math.floor(i / 3) * 1.8);
        m.rotation.set(-0.35, GRID_ANGLE, 0);
        g.add(m);
      }
      g.visible = false;
      scene.add(g);
      return g;
    }
    dyn.solarHosp = panels('hopital', 6);
    dyn.solarMarbial = panels('cs_marbial', 2);
    dyn.solarLycee = panels('lycee_pinchinat', 0);
  }

  // ------------------------------------------------------------------
  // Maisons générées, palmiers, forêts des mornes
  // ------------------------------------------------------------------
  var WALLS = ['#f4a6a6', '#f7d794', '#9ad0c2', '#a3c4f3', '#f6c1e0', '#c9e4a6', '#ffe0b2', '#ececec', '#b8e0f6', '#f9c784'];
  var ROOFS = ['#a8432f', '#8b4a2b', '#b5651d', '#3d6fa8', '#3f8f5a', '#9aa3a8', '#9aa3a8', '#a8432f'];
  var houses = [];

  function nearestRoad(x, z) {
    var best = 1e9, ang = GRID_ANGLE;
    roadSegs.forEach(function (s) {
      var d = segDist(x, z, s.a, s.b) - s.w / 2;
      if (d < best) { best = d; ang = Math.atan2(-(s.b.z - s.a.z), s.b.x - s.a.x); }
    });
    return { d: best, ang: ang };
  }
  function nearestWater(x, z) {
    var best = 1e9;
    waterSegs.forEach(function (s) { var d = segDist(x, z, s.a, s.b) - s.w * 0.7; if (d < best) best = d; });
    return best;
  }
  function nearLandmark(x, z, margin) {
    for (var id in landmarkPos) {
      if (!ctx.places[id] || ctx.places[id].zone) continue;
      var b = landmarkPos[id], dx = x - b.x, dz = z - b.z, kind = ctx.places[id].kind, f = FOOT[kind] || [8, 8];
      var r = Math.max(f[0], f[1]) / 2 + margin;
      if (id === 'port') { if (Math.abs(dx) < 6 && dz > -6 && dz < 30) return true; continue; }
      if (id === 'promenade') { if (Math.abs(dx) < 13 && Math.abs(dz) < 5) return true; continue; }
      if (id === 'aeroport') { if (Math.abs(dx) < 38 && dz > -8 && dz < 12) return true; continue; }
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  function buildHouses() {
    var heritage = zonePolys.zone_centre_historique;
    var step = 6.2;
    for (var gz = -170; gz < 90; gz += step) for (var gx = -170; gx < 170; gx += step) {
      var x = gx + (rand() - 0.5) * 2.6, z = gz + (rand() - 0.5) * 2.6;
      var r = Math.sqrt(x * x + (z * 0.8) * (z * 0.8));
      var along = Math.abs(x - 22) < 30 && z < -60 && z > -230;   // faubourg le long de la RN4
      var pr = r < 150 ? 1 - Math.pow(r / 150, 1.6) : 0;
      if (along) pr = Math.max(pr, 0.35);
      if (rand() > pr * 0.95) continue;
      var dn = coastZ(x) - z;
      if (dn < 4) continue;
      var h0 = heightAt(x, z);
      if (h0 > 14) continue;
      var road = nearestRoad(x, z);
      if (road.d < 1.6 || nearestWater(x, z) < 1.5 || nearLandmark(x, z, 2.5)) continue;
      var her = heritage && inPoly(x, z, heritage);
      var w = her ? 4 + rand() * 1.5 : 2.6 + rand() * 1.8, d = her ? 3.6 + rand() : 2.4 + rand() * 1.4;
      var floors = her && rand() < 0.6 ? 2 : 1;
      var ang = road.d < 6 ? road.ang : GRID_ANGLE + (rand() < 0.2 ? Math.PI / 2 : 0);
      var ll = unproj(x, z);
      houses.push({ x: x, z: z, y: h0, w: w, d: d, h: (floors === 2 ? 5 : 2.4 + rand() * 0.8), ang: ang,
        wall: WALLS[(rand() * WALLS.length) | 0], roof: ROOFS[(rand() * ROOFS.length) | 0], gallery: her || rand() < 0.15,
        lat: ll[0], lng: ll[1], prio: r + rand() * 50 });
    }
    // Plafond de performance : on garde en priorité les maisons proches du centre
    houses.sort(function (a, b) { return a.prio - b.prio; });
    if (houses.length > 420) houses.length = 420;

    var n = houses.length;
    var walls = new T.InstancedMesh(UNIT.box.geo, new T.MeshLambertMaterial(), n);
    var roofs = new T.InstancedMesh(UNIT.pyramid.geo, new T.MeshLambertMaterial(), n);
    var galN = houses.filter(function (h) { return h.gallery; }).length;
    var gals = new T.InstancedMesh(UNIT.box.geo, new T.MeshLambertMaterial({ color: '#f3efe6' }), Math.max(1, galN));
    var col = new T.Color(), gi = 0;
    houses.forEach(function (h, i) {
      tmpQ.setFromAxisAngle(UP, h.ang);
      tmpM.compose(tmpV.set(h.x, h.y - 1.5, h.z), tmpQ, tmpS.set(h.w, h.h + 1.5, h.d));
      walls.setMatrixAt(i, tmpM); walls.setColorAt(i, col.set(h.wall));
      tmpM.compose(tmpV.set(h.x, h.y + h.h, h.z), tmpQ, tmpS.set(h.w + 0.5, 1.1 + h.w * 0.12, h.d + 0.5));
      roofs.setMatrixAt(i, tmpM); roofs.setColorAt(i, col.set(h.roof));
      if (h.gallery) {
        var ox = -Math.sin(h.ang) * (h.d / 2 + 0.5), oz = -Math.cos(h.ang) * (h.d / 2 + 0.5);
        tmpM.compose(tmpV.set(h.x - ox, h.y + h.h * 0.45, h.z - oz), tmpQ, tmpS.set(h.w, 0.15, 1.0));
        gals.setMatrixAt(gi++, tmpM);
      }
    });
    scene.add(walls); scene.add(roofs); scene.add(gals);
  }

  function instanced(geo, color, list, scaleFn) {
    var m = new T.InstancedMesh(geo, new T.MeshLambertMaterial({ color: color || '#ffffff' }), Math.max(1, list.length));
    var c = new T.Color();
    list.forEach(function (t, i) {
      tmpQ.setFromAxisAngle(UP, t.r || 0);
      var s = scaleFn(t);
      tmpM.compose(tmpV.set(t.x, t.y + (s.dy || 0), t.z), tmpQ, tmpS.set(s.x, s.y, s.z));
      m.setMatrixAt(i, tmpM);
      if (t.c) m.setColorAt(i, c.set(t.c));
    });
    m.count = list.length;
    scene.add(m);
    return m;
  }

  function buildVegetation() {
    // Palmiers : littoral et ville
    var palms = [];
    for (var i = 0; i < 260 && palms.length < 110; i++) {
      var x = -260 + rand() * 520, z, nearCoast = rand() < 0.65;
      z = nearCoast ? coastZ(x) - 3 - rand() * 9 : -150 + rand() * 220;
      if (!nearCoast && Math.sqrt(x * x + z * z) > 160) continue;
      if (nearestRoad(x, z).d < 1.5 || nearestWater(x, z) < 1 || nearLandmark(x, z, 2)) continue;
      if (houses.some(function (h) { return Math.abs(h.x - x) < 2.6 && Math.abs(h.z - z) < 2.6; })) continue;
      palms.push({ x: x, y: heightAt(x, z), z: z, r: rand() * 6, s: 0.8 + rand() * 0.5 });
    }
    instanced(UNIT.cyl.geo, '#8b6b43', palms, function (t) { return { x: 0.35 * t.s, y: 3.6 * t.s, z: 0.35 * t.s }; });
    instanced(UNIT.cone.geo, '#3f9a45', palms, function (t) { return { x: 3.2 * t.s, y: 1.0 * t.s, z: 3.2 * t.s, dy: 3.2 * t.s }; });

    // Forêts et vergers des mornes ; zone de Marbial déboisée (reboisable)
    var mornes = zonePolys.zone_mornes, base = [], extra = [];
    var greens = ['#2f6b2c', '#3d7a32', '#4b8a3a', '#356f30', '#5a9a44'];
    for (var k = 0; k < 9000 && base.length < 1500; k++) {
      var tx = GX0 + 20 + rand() * (GX1 - GX0 - 40), tz = GZ0 + 20 + rand() * (GZ1 - GZ0 - 40);
      var dn = coastZ(tx) - tz;
      if (dn < 30 || Math.sqrt(tx * tx + tz * tz) < 170) continue;
      if (noise(tx * 2.3, tz * 2.3) < -0.25) continue;
      if (nearestWater(tx, tz) < 1 || nearestRoad(tx, tz).d < 1.2 || nearLandmark(tx, tz, 3)) continue;
      var t = { x: tx, y: heightAt(tx, tz) - 0.2, z: tz, c: greens[(rand() * greens.length) | 0], s: 0.8 + rand() * 0.8, r: rand() * 6 };
      if (mornes && inPoly(tx, tz, mornes)) {
        if (rand() < 0.2) base.push(t); else if (rand() < 0.5) extra.push(t);
      } else base.push(t);
    }
    var all = base.concat(extra);
    dyn.forestBase = base.length;
    dyn.forestAll = all.length;
    dyn.forest = instanced(UNIT.cone.geo, null, all, function (t) { return { x: 2.4 * t.s, y: 4.2 * t.s, z: 2.4 * t.s }; });
    // Le reboisement est révélé quand le chantier est terminé
    dyn.forest.count = base.length;
  }

  // ------------------------------------------------------------------
  // Véhicules : tap-taps colorés et motos (InstancedMesh)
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

  function buildVehicles() {
    var perRoad = { rn4: 10, route_marigot: 6, route_bainet: 5, av_barranquilla: 3, rue_commerce: 3, bord_de_mer: 3, route_marbial: 3, route_bassin_bleu: 2 };
    var colors = ['#e63946', '#f4a300', '#1d5fa8', '#2a9d8f', '#8e44ad', '#ff6f3c', '#2e9b55'];
    ctx.data.roads.forEach(function (r) {
      var n = perRoad[r.id] || 0;
      if (!n) return;
      var pts = densify(projAll(r.coords), 1.5).map(function (p) { return { x: p.x, y: roadY(p.x, p.z), z: p.z }; });
      var path = makePath(pts);
      for (var i = 0; i < n; i++) {
        vehicles.push({ path: path, s: rand() * path.len, dir: rand() < 0.5 ? 1 : -1,
          speed: (3 + rand() * 4) * (r.type === 'track' ? 0.6 : 1), color: colors[(rand() * colors.length) | 0],
          moto: rand() < 0.35, rank: rand() });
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
    vehMeshes.cars = cars; vehMeshes.motos = motos;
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
  function updateVehicles(dt) {
    var econ = ctx.state().ind.economie, share = 0.45 + econ / 100 * 0.55;
    var nCar = 0, nMoto = 0;
    vehicles.forEach(function (v) {
      v.s += v.speed * v.dir * dt;
      if (v.s > v.path.len) { v.s = v.path.len; v.dir = -1; }
      if (v.s < 0) { v.s = 0; v.dir = 1; }
      var visible = v.rank <= share;
      var p = pointAt(v.path, v.s), dx = p.dx * v.dir, dz = p.dz * v.dir;
      var yaw = Math.atan2(-dz, dx);
      // circulation à droite : décalage vers la droite du sens de marche
      var q = { x: p.x - dz * 0.75, y: p.y, z: p.z + dx * 0.75 };
      if (!visible) q.y = -50;   // garé hors de vue (garde l'ordre des instances)
      if (v.moto) {
        placeInst(vehMeshes.moto, v.slot, q, yaw, 0, 0.15, 1.2, 0.5, 0.35);
        placeInst(vehMeshes.rider, v.slot, q, yaw, -0.1, 0.6, 0.4, 0.65, 0.4);
        nMoto++;
      } else {
        placeInst(vehMeshes.body, v.slot, q, yaw, 0, 0.15, 2.5, 1.15, 1.25);
        placeInst(vehMeshes.top, v.slot, q, yaw, -0.35, 1.3, 1.5, 0.45, 1.15);
        nCar++;
      }
    });
    ['body', 'top', 'moto', 'rider'].forEach(function (k) { vehMeshes[k].instanceMatrix.needsUpdate = true; });
  }

  // Petits bateaux de pêche qui se balancent devant le wharf
  var boats = [];
  function buildBoats() {
    var b = landmarkPos.port;
    if (!b) return;
    var cols = ['#e63946', '#2a9d8f', '#f4a300', '#1d5fa8'];
    [[-7, 14], [6, 18], [-5, 26], [9, 30]].forEach(function (o, i) {
      var g = new T.Group();
      var hull = new T.Mesh(UNIT.box.geo, new T.MeshLambertMaterial({ color: cols[i] }));
      hull.scale.set(3.4, 0.7, 1.3);
      var bow = new T.Mesh(UNIT.prism.geo, new T.MeshLambertMaterial({ color: '#f1f1f1' }));
      bow.scale.set(1.2, 0.5, 1.1); bow.position.set(-0.6, 0.7, 0);
      g.add(hull); g.add(bow);
      g.position.set(b.x + o[0], 0, b.z + o[1]);
      g.rotation.y = rand() * 3;
      g.userData.phase = rand() * 6;
      scene.add(g);
      boats.push(g);
    });
  }

  // ------------------------------------------------------------------
  // Calques de diagnostic
  // ------------------------------------------------------------------
  function drape(poly, color, opacity, step, lift) {   // surbrillance posée sur le relief, terres émergées seulement
    var minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    poly.forEach(function (p) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); });
    var nx = Math.ceil((maxX - minX) / step) + 1, nz = Math.ceil((maxZ - minZ) / step) + 1;
    var pos = new Float32Array(nx * nz * 3), idx = [];
    for (var j = 0; j < nz; j++) for (var i = 0; i < nx; i++) {
      var x = minX + i * step, z = minZ + j * step, k = (j * nx + i) * 3;
      pos[k] = x; pos[k + 1] = Math.max(0.08, heightAt(x, z)) + lift; pos[k + 2] = z;
      var cx = x + step / 2, cz = z + step / 2;
      if (i < nx - 1 && j < nz - 1 && coastZ(cx) - cz > 0.5 && inPoly(cx, cz, poly)) {
        var a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setIndex(idx);
    var mat = new T.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    var m = new T.Mesh(g, mat);
    m.renderOrder = 3;
    return m;
  }
  function circlePoly(center, radius) {
    var pts = [];
    for (var i = 0; i < 48; i++) {
      var a = i / 48 * Math.PI * 2;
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
      transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    pts.renderOrder = 5;
    pts.frustumCulled = false;
    return pts;
  }

  // --- Eau & risques d'inondation ---
  function buildLayerEau() {
    var g = new T.Group();
    dyn.flood = [];
    ctx.data.zones.filter(function (z) { return z.kind === 'flood'; }).forEach(function (z) {
      var m = drape(zonePolys[z.id], '#1a6dff', 0.5, 2, 0.35);
      m.userData.zone = z.id;
      dyn.flood.push(m);
      g.add(m);
    });
    // Halo lumineux le long des cours d'eau
    var halo = new T.MeshBasicMaterial({ color: '#4fc3ff', transparent: true, opacity: 0.35, depthWrite: false, blending: T.AdditiveBlending });
    dyn.waterHalo = halo;
    ctx.data.waterways.forEach(function (w) {
      var river = w.type === 'river', depth = river ? 3 : 1.6;
      var pts = densify(projAll(w.coords), 2);
      var m = new T.Mesh(ribbon(pts, river ? 11 : 6, function (x, z) { return Math.max(0.1, heightAt(x, z) + depth * 0.5); }, 12), halo);
      m.renderOrder = 4;
      g.add(m);
    });
    // Points d'eau (réservoir) : anneau
    ctx.data.pois.filter(function (p) { return p.type === 'water'; }).forEach(function (p) {
      var s = proj(p.lat, p.lng);
      var ring = new T.Mesh(new T.RingGeometry(7, 8.2, 40), new T.MeshBasicMaterial({ color: '#1f78ff', transparent: true, opacity: 0.8, side: T.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.x, heightAt(s.x, s.z) + 0.5, s.z);
      g.add(ring);
    });
    g.visible = false;
    scene.add(g);
    return g;
  }

  // --- Énergie : nuit, quartiers électrifiés vs dans le noir ---
  function inCoverage(lat, lng) {
    return ctx.data.energy.coverage.some(function (c) { return realDist(lat, lng, c.center[0], c.center[1]) < c.radius; });
  }
  function buildLayerEnergie() {
    var g = new T.Group(), E = ctx.data.energy;
    // Zones desservies (jaune) et hors réseau (gris)
    E.coverage.forEach(function (c) { g.add(drape(circlePoly(c.center, c.radius), '#ffd34d', 0.16, 3, 0.3)); });
    E.offgrid.forEach(function (c) { g.add(drape(circlePoly(c.center, c.radius), '#10151c', 0.25, 7, 0.3)); });
    // Poteaux et câbles EDH
    var poles = [], wireMat = new T.LineBasicMaterial({ color: '#ffcc33', transparent: true, opacity: 0.9 });
    dyn.gridPaths = [];
    E.grid.forEach(function (l) {
      var pts = densify(projAll(l.coords), 7).map(function (p) { return { x: p.x, y: heightAt(p.x, p.z) + 4, z: p.z }; });
      pts.forEach(function (p) { poles.push({ x: p.x, y: p.y - 4, z: p.z }); });
      var lg = new T.BufferGeometry().setFromPoints(pts.map(function (p) { return new T.Vector3(p.x, p.y, p.z); }));
      g.add(new T.Line(lg, wireMat));
      dyn.gridPaths.push(makePath(pts));
    });
    var pm = new T.InstancedMesh(UNIT.cyl.geo, new T.MeshLambertMaterial({ color: '#6b5a48' }), poles.length);
    poles.forEach(function (p, i) { tmpM.compose(tmpV.set(p.x, p.y, p.z), tmpQ.identity(), tmpS.set(0.25, 4, 0.25)); pm.setMatrixAt(i, tmpM); });
    g.add(pm);
    // Impulsions électriques le long des lignes
    dyn.sparks = [];
    dyn.gridPaths.forEach(function (p) { for (var i = 0; i < 4; i++) dyn.sparks.push({ path: p, s: rand() * p.len }); });
    dyn.sparkPts = glowPoints(dyn.sparks.map(function () { return { x: 0, y: 0, z: 0 }; }), '#ffe066', 9);
    g.add(dyn.sparkPts);

    // Fenêtres éclairées : seulement les maisons dans la zone desservie, réseau intermittent (délestage)
    houses.forEach(function (h) { h.cov = inCoverage(h.lat, h.lng); h.conn = h.cov && rand() < 0.62; });
    var lit = houses.filter(function (h) { return h.conn; });
    var kero = houses.filter(function (h) { return !h.conn && rand() < 0.22; });
    var A = [], B = [];
    lit.forEach(function (h) { (rand() < 0.55 ? A : B).push(h); });
    function windows(list, color) {
      var m = new T.InstancedMesh(UNIT.box.geo, new T.MeshBasicMaterial({ color: color }), Math.max(1, list.length));
      list.forEach(function (h, i) {
        tmpQ.setFromAxisAngle(UP, h.ang);
        var ox = Math.sin(h.ang) * (h.d / 2 + 0.03), oz = Math.cos(h.ang) * (h.d / 2 + 0.03);
        tmpM.compose(tmpV.set(h.x + ox, h.y + h.h * 0.35, h.z + oz), tmpQ, tmpS.set(h.w * 0.5, h.h * 0.3, 0.1));
        m.setMatrixAt(i, tmpM);
      });
      m.count = list.length;
      return m;
    }
    dyn.winA = windows(A, '#ffd966'); dyn.winB = windows(B, '#ffd966');
    dyn.winKero = windows(kero, '#a8642a');
    g.add(dyn.winA); g.add(dyn.winB); g.add(dyn.winKero);
    dyn.glowA = glowPoints(A.map(function (h) { return { x: h.x, y: h.y + h.h + 1, z: h.z }; }), '#ffcc55', 18);
    dyn.glowB = glowPoints(B.map(function (h) { return { x: h.x, y: h.y + h.h + 1, z: h.z }; }), '#ffcc55', 18);
    g.add(dyn.glowA); g.add(dyn.glowB);
    // Lampes à kérosène des sections rurales (Marbial, mornes)
    var rural = [];
    for (var i = 0; i < 60; i++) {
      var x = -260 + rand() * 260, z = -460 + rand() * 260;
      if (nearestWater(x, z) > 2) rural.push({ x: x, y: heightAt(x, z) + 1, z: z });
    }
    g.add(glowPoints(rural, '#c46a1f', 6));
    // Bâtiments publics éclairés : groupes stables / intermittents, recalculés selon l'état
    dyn.civicGroup = new T.Group();
    g.add(dyn.civicGroup);

    // Lampadaires solaires (chantier « éclairage public »)
    var lamps = [];
    ['rn4', 'route_marigot', 'av_barranquilla', 'rue_commerce', 'bord_de_mer'].forEach(function (id) {
      var r = ctx.data.roads.filter(function (x) { return x.id === id; })[0];
      if (!r) return;
      densify(projAll(r.coords), 8).forEach(function (p, i) {
        if (Math.sqrt(p.x * p.x + p.z * p.z) > 190) return;
        var side = i % 2 ? 2.2 : -2.2;
        lamps.push({ x: p.x + side, y: roadY(p.x, p.z), z: p.z });
      });
    });
    dyn.lampPosts = instanced(UNIT.cyl.geo, '#4a4a4a', lamps, function () { return { x: 0.18, y: 3.2, z: 0.18 }; });
    dyn.lampHeads = instanced(UNIT.box.geo, '#fff6c8', lamps, function () { return { x: 0.9, y: 0.25, z: 0.5, dy: 3.2 }; });
    dyn.lampGlow = glowPoints(lamps.map(function (l) { return { x: l.x, y: l.y + 3.3, z: l.z }; }), '#fff1a8', 16);
    g.add(dyn.lampGlow);
    g.visible = false;
    scene.add(g);
    return g;
  }

  function rebuildCivicGlows() {
    var grp = dyn.civicGroup;
    if (!grp) return;
    while (grp.children.length) { var c = grp.children.pop(); c.geometry.dispose(); }
    var stable = [], flicker = [];
    ctx.data.pois.forEach(function (p) {
      var b = landmarkPos[p.id];
      if (!b) return;
      var pt = { x: b.x, y: landmarkTop[p.id] + 1, z: b.z };
      var solar = (p.id === 'hopital' && solved('p_hopital')) || (p.id === 'cs_marbial' && solved('p_cs_marbial'));
      if (solar) stable.push(pt);
      else if (inCoverage(p.lat, p.lng)) flicker.push(pt);
    });
    dyn.civicStable = glowPoints(stable, '#fff3b0', 34);
    dyn.civicFlicker = glowPoints(flicker, '#ffcc55', 28);
    grp.add(dyn.civicStable); grp.add(dyn.civicFlicker);
  }

  // --- Flux économiques : pôles lumineux et flux des mornes vers le marché ---
  function buildLayerEco() {
    var g = new T.Group(), EC = ctx.data.economy;
    dyn.hubs = [];
    EC.hubs.forEach(function (h) {
      var s = proj(h.center[0], h.center[1]), y = heightAt(s.x, s.z);
      var r = 4 + 9 * h.weight;
      var ring = new T.Mesh(new T.RingGeometry(r, r + 1.2, 40), new T.MeshBasicMaterial({ color: '#16a34a', transparent: true, opacity: 0.85,
        side: T.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(s.x, y + 0.6, s.z);
      var beam = new T.Mesh(new T.CylinderGeometry(0.8, 0.8, 1, 12, 1, true), new T.MeshBasicMaterial({ color: '#1fbf5f', transparent: true,
        opacity: 0.28, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }));
      var H = 8 + 22 * h.weight;
      beam.scale.y = H;
      beam.position.set(s.x, y + H / 2, s.z);
      g.add(ring); g.add(beam);
      dyn.hubs.push({ ring: ring, beam: beam, w: h.weight });
    });
    var market = ctx.data.pois.filter(function (p) { return p.id === 'marche_fer'; })[0];
    var colors = { import: '#00c853', agri: '#ffd600', sea: '#00b0ff', tourism: '#ff6d00' };
    dyn.flows = [];
    var all = [], cols = [];
    EC.flows.forEach(function (f) {
      var coords = f.coords;
      if (!coords) {
        var r = ctx.data.roads.filter(function (x) { return x.id === f.path; })[0];
        if (!r) return;
        coords = r.coords.concat(market ? [[market.lat, market.lng]] : []);
      }
      var pts = densify(projAll(coords), 2).map(function (p) { return { x: p.x, y: roadY(p.x, p.z) + 3, z: p.z }; });
      var path = makePath(pts), c = new T.Color(colors[f.kind] || '#4cd964');
      var lg = new T.BufferGeometry().setFromPoints(pts.map(function (p) { return new T.Vector3(p.x, p.y, p.z); }));
      g.add(new T.Line(lg, new T.LineBasicMaterial({ color: c, transparent: true, opacity: 0.85 })));
      var n = Math.max(10, Math.round(path.len / 6));
      for (var i = 0; i < n; i++) {
        dyn.flows.push({ path: path, s: i / n * path.len, speed: 12 + rand() * 6 });
        all.push(0, 0, 0); cols.push(c.r, c.g, c.b);
      }
    });
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(all, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
    dyn.flowPts = new T.Points(geo, new T.PointsMaterial({ size: 11, sizeAttenuation: false, map: dotTex, vertexColors: true,
      transparent: true, depthWrite: false, depthTest: false, alphaTest: 0.1 }));
    dyn.flowPts.frustumCulled = false;
    dyn.flowPts.renderOrder = 6;
    g.add(dyn.flowPts);
    g.visible = false;
    scene.add(g);
    return g;
  }

  // ------------------------------------------------------------------
  // Marqueurs cliquables (DOM, au-dessus des bâtiments)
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
  }
  function renderMarker(id) {
    var el = markerEls[id];
    if (el) el.innerHTML = ctx.markerHTML(id) + '<span class="lbl3">' + ctx.places[id].name + '</span>';
  }
  function updateMarkers() {
    var w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    for (var id in markerEls) {
      var b = landmarkPos[id], el = markerEls[id];
      if (!b) { el.style.display = 'none'; continue; }
      tmpV.set(b.x, landmarkTop[id] + 1.5, b.z).project(camera);
      var x = (tmpV.x + 1) / 2 * w, y = (1 - tmpV.y) / 2 * h;
      if (x < -30 || y < -30 || x > w + 30 || y > h + 40) { el.style.display = 'none'; continue; }
      el.style.display = '';
      el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    }
  }

  // ------------------------------------------------------------------
  // Caméra isométrique et interactions
  // ------------------------------------------------------------------
  var FRUSTUM = 75, HOME = { x: 0, z: 18, zoom: 1.35 };
  function buildCamera() {
    var w = wrap.clientWidth || 800, h = wrap.clientHeight || 600, a = w / h;
    camera = new T.OrthographicCamera(-FRUSTUM * a, FRUSTUM * a, FRUSTUM, -FRUSTUM, -2000, 4000);
    camera.position.set(HOME.x + 230, 260, HOME.z + 230);
    camera.zoom = HOME.zoom;
    camera.updateProjectionMatrix();
    controls = new T.MapControls(camera, renderer.domElement);
    controls.target.set(HOME.x, 0, HOME.z);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.screenSpacePanning = false;
    controls.minZoom = 0.3;
    controls.maxZoom = 8;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = 1.2;
    controls.zoomSpeed = 1.1;
    controls.addEventListener('change', function () {
      // garde la cible dans les limites de la commune
      var t = controls.target, cx = clamp(t.x, -380, 300), cz = clamp(t.z, -490, 140);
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
    tween = { t: 0, x0: controls.target.x, z0: controls.target.z, x1: x, z1: z,
      zoom0: camera.zoom, zoom1: zoom, off: camera.position.clone().sub(controls.target) };
  }
  function stepTween(dt) {
    if (!tween) return false;
    tween.t = Math.min(1, tween.t + dt / 0.7);
    var e = tween.t < 0.5 ? 2 * tween.t * tween.t : 1 - Math.pow(-2 * tween.t + 2, 2) / 2;
    controls.target.set(lerp(tween.x0, tween.x1, e), 0, lerp(tween.z0, tween.z1, e));
    camera.position.copy(controls.target).add(tween.off);
    camera.zoom = lerp(tween.zoom0, tween.zoom1, e);
    camera.updateProjectionMatrix();
    if (tween.t >= 1) tween = null;
    return true;
  }

  // Clic sur un bâtiment (sans glisser) → fiche d'enquête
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

  // ------------------------------------------------------------------
  // Jour / nuit et boucle de rendu
  // ------------------------------------------------------------------
  var DAY_SKY = new T.Color('#bfe2f0'), NIGHT_SKY = new T.Color('#0b1626'), SKY = new T.Color();
  var DAY_SEA = new T.Color('#2f93c6'), NIGHT_SEA = new T.Color('#16426b');
  function applyNight(n) {
    hemi.intensity = lerp(0.95, 0.16, n);
    sun.intensity = lerp(0.75, 0.1, n);
    sun.color.setRGB(lerp(1, 0.55, n), lerp(0.97, 0.65, n), lerp(0.9, 1, n));
    renderer.setClearColor(SKY.copy(DAY_SKY).lerp(NIGHT_SKY, n));
    seaMat.color.copy(DAY_SEA).lerp(NIGHT_SEA, n);
    var nightOn = n > 0.5;
    if (markerLayer) markerLayer.classList.toggle('night', nightOn);
  }

  function solved(pid) { var s = ctx.state(); return !!(s && s.projects[pid] && s.projects[pid].status === 'done'); }

  function animate(dt) {
    time += dt;
    seaTex.offset.x = (seaTex.offset.x + dt * 0.01) % 1;
    seaTex.offset.y = (seaTex.offset.y + dt * 0.006) % 1;
    waterTex.offset.x = (waterTex.offset.x - dt * 0.35) % 1;
    foamMat.opacity = 0.3 + 0.18 * Math.sin(time * 1.6);
    boats.forEach(function (b) {
      b.position.y = 0.05 + Math.sin(time * 1.8 + b.userData.phase) * 0.12;
      b.rotation.z = Math.sin(time * 1.3 + b.userData.phase) * 0.06;
    });
    updateVehicles(dt);
    var econ = ctx.state().ind.economie;

    if (layers.eau.visible) {
      dyn.flood.forEach(function (m) {
        var ok = ctx.placeStatus(m.userData.zone) === 'solved';
        m.material.color.set(ok ? '#3ddc84' : '#1a6dff');
        m.material.opacity = ok ? 0.3 : 0.42 + 0.16 * Math.sin(time * 2.4);
      });
      dyn.waterHalo.opacity = 0.25 + 0.12 * Math.sin(time * 1.7);
    }
    if (layers.energie.visible) {
      var pa = dyn.sparkPts.geometry.attributes.position;
      dyn.sparks.forEach(function (sp, i) {
        sp.s = (sp.s + 26 * dt) % sp.path.len;
        var p = pointAt(sp.path, sp.s);
        pa.setXYZ(i, p.x, p.y, p.z);
      });
      pa.needsUpdate = true;
      flickerClock += dt;
      if (flickerClock > 2.6) { flickerClock = 0; flickerOn = !flickerOn; }   // délestage
      dyn.winB.visible = dyn.glowB.visible = flickerOn;
      if (dyn.civicFlicker) dyn.civicFlicker.visible = flickerOn;
    }
    if (layers.eco.visible) {
      var fa = dyn.flowPts.geometry.attributes.position, k = 0.45 + econ / 100;
      dyn.flows.forEach(function (f, i) {
        f.s = (f.s + f.speed * k * dt) % f.path.len;
        var p = pointAt(f.path, f.s);
        fa.setXYZ(i, p.x, p.y + Math.sin(time * 4 + i) * 0.2, p.z);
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
    var moved = controls.update();
    if (moved) dirty = true;
    var transitioning = Math.abs(night - nightTarget) > 0.005;
    if (!anim && !dirty && !tween && !transitioning) { lastT = t; return; }
    if (t - lastT < 33) return;                     // ~30 images/s maximum
    var dt = Math.min((t - lastT) / 1000, 0.1);
    lastT = t;
    if (wrap.clientWidth !== renderer.domElement.clientWidth || wrap.clientHeight !== renderer.domElement.clientHeight) onResize();
    if (stepTween(dt)) dirty = true;
    if (transitioning) { night += (nightTarget - night) * Math.min(1, dt * 4); applyNight(night); }
    if (anim) animate(dt);
    renderer.render(scene, camera);
    updateMarkers();
    dirty = false;
  }

  // ------------------------------------------------------------------
  // Mise à jour selon l'état du jeu
  // ------------------------------------------------------------------
  function refreshState() {
    if (dyn.solarHosp) dyn.solarHosp.visible = solved('p_hopital');
    if (dyn.solarMarbial) dyn.solarMarbial.visible = solved('p_cs_marbial');
    var lamps = solved('p_edh');
    dyn.lampPosts.visible = dyn.lampHeads.visible = lamps;
    dyn.lampGlow.visible = lamps;
    var reforest = solved('p_mornes');
    dyn.forest.count = reforest ? dyn.forestAll : dyn.forestBase;
    if (reforest !== dyn.lastReforest) { dyn.lastReforest = reforest; colorTerrain(); }
    rebuildCivicGlows();
    dyn.flood.forEach(function (m) {
      var ok = ctx.placeStatus(m.userData.zone) === 'solved';
      m.material.color.set(ok ? '#3ddc84' : '#1a6dff');
    });
    dirty = true;
  }

  // ------------------------------------------------------------------
  // Initialisation
  // ------------------------------------------------------------------
  function init(c) {
    ctx = c;
    var m = ctx.data.meta;
    LAT0 = m.center[0]; LNG0 = m.center[1];
    KLNG = Math.cos(LAT0 * Math.PI / 180) * 111320;
    wrap = document.getElementById('map-wrap');
    var host = document.getElementById('map');

    // Données projetées
    var coastSrc = ctx.data.coastline ? ctx.data.coastline.coords : ctx.data.boundary.coords.filter(function (p) { return p[0] < 18.2350; });
    coast = projAll(coastSrc).sort(function (a, b) { return a.x - b.x; });
    ctx.data.waterways.forEach(function (w) {
      var pts = projAll(w.coords), river = w.type === 'river';
      for (var i = 1; i < pts.length; i++) waterSegs.push({ a: pts[i - 1], b: pts[i], w: river ? 7 : 3.5, depth: river ? 3 : 1.6 });
    });
    ctx.data.roads.forEach(function (r) {
      var pts = projAll(r.coords), w = (ROAD[r.type] || ROAD.urban).w;
      for (var i = 1; i < pts.length; i++) roadSegs.push({ a: pts[i - 1], b: pts[i], w: w });
    });
    ctx.data.zones.forEach(function (z) { zonePolys[z.id] = projAll(z.coords); });

    var dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    renderer = new T.WebGLRenderer({ antialias: dpr <= 1, powerPreference: 'default' });
    renderer.setPixelRatio(dpr);
    renderer.domElement.className = 'three';
    host.appendChild(renderer.domElement);
    renderer.setSize(wrap.clientWidth || 800, wrap.clientHeight || 600, false);

    scene = new T.Scene();
    hemi = new T.HemisphereLight('#ffffff', '#6b7f5a', 0.95);
    sun = new T.DirectionalLight('#fff8e6', 0.75);
    sun.position.set(-120, 200, 80);
    scene.add(hemi); scene.add(sun);

    makeTextures();
    makeUnits();
    buildCamera();
    buildTerrain();
    buildSea();
    buildWater();
    buildRoads();
    buildLandmarks();
    buildDynamic();
    buildHouses();
    buildVegetation();
    buildVehicles();
    buildBoats();
    layers.eau = buildLayerEau();
    layers.energie = buildLayerEnergie();
    layers.eco = buildLayerEco();
    buildMarkers();
    bindPicking();
    refreshState();
    applyNight(0);
    window.addEventListener('resize', onResize);
    onResize();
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
      if (b) flyTo(b.x, b.z, Math.max(camera.zoom, 2.4));
    },
    recenter: function () { flyTo(HOME.x, HOME.z, HOME.zoom); },
    // pour les tests
    _zoom: function (z) { camera.zoom = z; camera.updateProjectionMatrix(); dirty = true; },
    _debug: function () { return { houses: houses.length, vehicles: vehicles.length, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; }
  };
})();
