/* Jacmel : Bâtir ensemble — vue 2D (Leaflet + Canvas 2D).
 * Vue de repli quand WebGL n'est pas disponible, ou sur demande (bouton « Vue 2D »).
 * Même interface que view3d.js : init, refreshPlace, refreshAll, setLayers, setAnim, focus, recenter.
 */
(function () {
  'use strict';

  var ctx = null, map, markers = {}, zoneShapes = {}, thematic = {};
  function st() { return ctx.state(); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function icon(id) {
    return L.divIcon({ className: 'poi-icon', iconSize: [30, 30], iconAnchor: [15, 15], html: ctx.markerHTML(id) });
  }

  // =====================================================================
  // Carte Leaflet
  // =====================================================================

  function buildMap() {
    var m = ctx.data.meta;
    map = L.map('map', {
      preferCanvas: true, minZoom: 11, maxZoom: 18, zoomControl: true,
      maxBounds: L.latLngBounds(m.bounds).pad(0.4)
    }).setView(m.center, m.zoom);

    var tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© contributeurs <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);
    var tileErrors = 0, tileOk = false;
    tiles.on('tileload', function () { tileOk = true; });
    tiles.on('tileerror', function () {
      if (++tileErrors === 6 && !tileOk) {
        document.getElementById('map-hint').innerHTML = "Fond de carte indisponible (hors ligne) — les données de la commune restent affichées.";
      }
    });

    // --- Fond : limites, routes, zones ---
    L.polygon(ctx.data.boundary.coords, {
      color: '#c8102e', weight: 2, dashArray: '6 6', fill: false, interactive: false
    }).addTo(map);

    var roadStyle = {
      primary: { color: '#e8a33a', weight: 5, opacity: 0.75 },
      secondary: { color: '#f0c060', weight: 4, opacity: 0.7 },
      urban: { color: '#9a8f80', weight: 3, opacity: 0.55 },
      track: { color: '#a0815a', weight: 2.5, opacity: 0.7, dashArray: '4 5' }
    };
    ctx.data.roads.forEach(function (r) {
      L.polyline(r.coords, Object.assign({ interactive: true }, roadStyle[r.type] || roadStyle.urban))
        .bindTooltip(r.name, { sticky: true, className: 'poi-tip' }).addTo(map);
    });

    var zoneStyle = {
      flood: { color: '#1f78d1', weight: 1.5, fillOpacity: 0.08 },
      rural: { color: '#4f8a3a', weight: 1.5, fillOpacity: 0.06, dashArray: '5 5' },
      heritage: { color: '#8a5a2b', weight: 1.5, fillOpacity: 0.07 }
    };
    ctx.data.zones.forEach(function (z) {
      var shape = L.polygon(z.coords, zoneStyle[z.kind] || zoneStyle.heritage).addTo(map);
      shape.on('click', function () { ctx.onPlaceClick(z.id); });
      shape.bindTooltip(z.name, { sticky: true, className: 'poi-tip' });
      zoneShapes[z.id] = shape;
    });

    // --- Calques thématiques ---
    thematic.eau = buildWaterLayer();
    thematic.energie = buildEnergyLayer();
    thematic.eco = buildEcoLayer();

    // --- Lieux (marqueurs DOM légers) ---
    Object.keys(ctx.places).forEach(function (id) {
      var p = ctx.places[id];
      var mk = L.marker([p.lat, p.lng], { icon: icon(id), riseOnHover: true, keyboard: true, title: p.name });
      mk.on('click', function () { ctx.onPlaceClick(id); });
      mk.bindTooltip(p.name, { direction: 'top', offset: [0, -14], className: 'poi-tip' });
      mk.addTo(map);
      markers[id] = mk;
    });

  }

  function buildWaterLayer() {
    var g = L.layerGroup();
    ctx.data.waterways.forEach(function (w) {
      var river = w.type === 'river';
      L.polyline(w.coords, {
        color: river ? '#1f78d1' : '#4aa3e8', weight: river ? 5 : 3, opacity: 0.85,
        dashArray: river ? null : '6 4'
      }).bindTooltip(w.name, { sticky: true, className: 'poi-tip' }).addTo(g);
    });
    ctx.data.zones.filter(function (z) { return z.kind === 'flood'; }).forEach(function (z) {
      L.polygon(z.coords, { color: '#1f78d1', weight: 0, fillColor: '#1f78d1', fillOpacity: 0.28, interactive: false }).addTo(g);
    });
    ctx.data.pois.filter(function (p) { return p.type === 'water'; }).forEach(function (p) {
      L.circle([p.lat, p.lng], { radius: 180, color: '#1f78d1', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(g);
    });
    return g;
  }

  function buildEnergyLayer() {
    var g = L.layerGroup(), E = ctx.data.energy;
    E.coverage.forEach(function (c) {
      L.circle(c.center, { radius: c.radius, color: '#e0a100', weight: 1, fillColor: '#ffd34d', fillOpacity: 0.22 })
        .bindTooltip(c.name, { sticky: true, className: 'poi-tip' }).addTo(g);
    });
    E.offgrid.forEach(function (c) {
      L.circle(c.center, { radius: c.radius, color: '#555', weight: 1, dashArray: '4 6', fillColor: '#333', fillOpacity: 0.1 })
        .bindTooltip(c.name, { sticky: true, className: 'poi-tip' }).addTo(g);
    });
    E.grid.forEach(function (l) {
      L.polyline(l.coords, { color: '#e0a100', weight: 3, opacity: 0.9, dashArray: '2 6' })
        .bindTooltip(l.name, { sticky: true, className: 'poi-tip' }).addTo(g);
    });
    return g;
  }

  function buildEcoLayer() {
    var g = L.layerGroup(), EC = ctx.data.economy;
    EC.hubs.forEach(function (h) {
      L.circle(h.center, { radius: 120 + 380 * h.weight, color: '#2e9b55', weight: 1, fillColor: '#2e9b55', fillOpacity: 0.18 })
        .bindTooltip(h.name + ' — pôle économique', { sticky: true, className: 'poi-tip' }).addTo(g);
    });
    EC.flows.forEach(function (f) {
      var coords = flowCoords(f);
      if (coords) {
        L.polyline(coords, { color: '#2e9b55', weight: 2, opacity: 0.6 })
          .bindTooltip(f.name, { sticky: true, className: 'poi-tip' }).addTo(g);
      }
    });
    return g;
  }
  function flowCoords(f) {
    if (f.coords) return f.coords;
    var r = ctx.data.roads.filter(function (x) { return x.id === f.path; })[0];
    return r ? r.coords.slice().concat([[18.2347, -72.5349]]) : null;
  }

  // =====================================================================
  // Animations Canvas 2D
  // =====================================================================

  var Anim = {
    canvas: null, ctx: null, enabled: true, zooming: false, last: 0, dash: 0,
    vehicles: [], flows: [], waters: [], grids: [], dpr: 1
  };

  // Chemin mesuré (mètres) pour interpoler une position le long d'une polyligne
  function makePath(coords) {
    var cum = [0], k = 111320, kl = Math.cos(coords[0][0] * Math.PI / 180) * 111320;
    for (var i = 1; i < coords.length; i++) {
      var dy = (coords[i][0] - coords[i - 1][0]) * k, dx = (coords[i][1] - coords[i - 1][1]) * kl;
      cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    return { coords: coords, cum: cum, len: cum[cum.length - 1] };
  }
  function pointAt(path, s) {
    var c = path.cum, i = 1;
    while (i < c.length - 1 && c[i] < s) i++;
    var a = path.coords[i - 1], b = path.coords[i];
    var t = (s - c[i - 1]) / ((c[i] - c[i - 1]) || 1);
    return { lat: a[0] + (b[0] - a[0]) * t, lng: a[1] + (b[1] - a[1]) * t, a: a, b: b };
  }

  function initAnim() {
    var pane = map.createPane('animPane');
    pane.style.zIndex = 450;
    pane.style.pointerEvents = 'none';
    Anim.canvas = L.DomUtil.create('canvas', 'anim-canvas', pane);
    Anim.ctx = Anim.canvas.getContext('2d');
    Anim.dpr = Math.min(window.devicePixelRatio || 1, 1.5); // limite le coût sur écrans HiDPI

    // Véhicules : nombre par route, couleurs vives des tap-taps
    var perRoad = { rn4: 9, route_marigot: 5, route_bainet: 4, av_barranquilla: 2, rue_commerce: 2, bord_de_mer: 2, route_marbial: 2, route_bassin_bleu: 1 };
    var colors = ['#e63946', '#f4a300', '#1d5fa8', '#2a9d8f', '#8e44ad', '#ff6f3c'];
    ctx.data.roads.forEach(function (r) {
      var n = perRoad[r.id] || 0;
      if (!n) return;
      var path = makePath(r.coords);
      for (var i = 0; i < n; i++) {
        Anim.vehicles.push({
          path: path, s: Math.random() * path.len, dir: Math.random() < 0.5 ? 1 : -1,
          speed: rnd(22, 48) * (r.type === 'track' ? 0.6 : 1), color: colors[(Math.random() * colors.length) | 0],
          moto: Math.random() < 0.3, rank: Math.random()
        });
      }
    });
    ctx.data.economy.flows.forEach(function (f) {
      var coords = flowCoords(f);
      if (!coords) return;
      var path = makePath(coords);
      var color = { import: '#00c853', agri: '#e0b800', sea: '#00b0ff', tourism: '#ff6d00' }[f.kind] || '#2e9b55';
      for (var i = 0; i < 6; i++) Anim.flows.push({ path: path, s: (i / 6) * path.len, speed: rnd(60, 90), color: color });
    });
    Anim.waters = ctx.data.waterways.map(function (w) { return { coords: w.coords, river: w.type === 'river' }; });
    Anim.grids = ctx.data.energy.grid.map(function (l) { return makePath(l.coords); });
    Anim.sparks = [];
    Anim.grids.forEach(function (p) { for (var i = 0; i < 3; i++) Anim.sparks.push({ path: p, s: Math.random() * p.len }); });

    map.on('zoomstart', function () { Anim.zooming = true; Anim.canvas.style.display = 'none'; });
    map.on('zoomend', function () { Anim.zooming = false; Anim.canvas.style.display = Anim.enabled ? '' : 'none'; });
    map.on('resize', resizeCanvas);
    resizeCanvas();
    requestAnimationFrame(frame);
  }

  function resizeCanvas() {
    var size = map.getSize();
    Anim.canvas.width = size.x * Anim.dpr;
    Anim.canvas.height = size.y * Anim.dpr;
    Anim.canvas.style.width = size.x + 'px';
    Anim.canvas.style.height = size.y + 'px';
  }

  function frame(t) {
    requestAnimationFrame(frame);
    if (!Anim.enabled || Anim.zooming || document.hidden) { Anim.last = t; return; }
    if (t - Anim.last < 33) return;                 // ~30 images/s maximum
    var dt = Math.min((t - Anim.last) / 1000, 0.1);
    Anim.last = t;

    var ctx = Anim.ctx, size = map.getSize(), z = map.getZoom();
    L.DomUtil.setPosition(Anim.canvas, map.containerPointToLayerPoint([0, 0]));
    ctx.setTransform(Anim.dpr, 0, 0, Anim.dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    Anim.dash = (Anim.dash + dt * 18) % 1000;

    // Flux d'eau : tirets qui descendent vers la mer
    if (st().layers.eau) {
      ctx.save();
      ctx.lineCap = 'round';
      Anim.waters.forEach(function (w) {
        ctx.beginPath();
        w.coords.forEach(function (c, i) {
          var p = map.latLngToContainerPoint(c);
          if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
        });
        ctx.setLineDash(w.river ? [3, 14] : [2, 10]);
        ctx.lineDashOffset = -Anim.dash * (w.river ? 1.4 : 1);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = w.river ? 2 : 1.5;
        ctx.stroke();
      });
      ctx.restore();
    }

    // Énergie : impulsions le long des lignes EDH
    if (st().layers.energie) {
      ctx.fillStyle = '#ffdd33';
      ctx.strokeStyle = '#b07d00';
      Anim.sparks.forEach(function (sp) {
        sp.s = (sp.s + 140 * dt) % sp.path.len;
        var q = pointAt(sp.path, sp.s), p = map.latLngToContainerPoint([q.lat, q.lng]);
        ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 6.283); ctx.fill(); ctx.stroke();
      });
    }

    // Économie : marchandises qui convergent vers le marché
    if (st().layers.eco) {
      Anim.flows.forEach(function (f) {
        f.s += f.speed * dt * (0.5 + st().ind.economie / 100);
        if (f.s > f.path.len) f.s -= f.path.len;
        var q = pointAt(f.path, f.s), p = map.latLngToContainerPoint([q.lat, q.lng]);
        if (p.x < -10 || p.y < -10 || p.x > size.x + 10 || p.y > size.y + 10) return;
        ctx.fillStyle = f.color;
        ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(p.x - 3, p.y - 3, 6, 6);
      });
    }

    // Tap-taps et motos. Leur nombre suit l'économie locale.
    var share = 0.45 + st().ind.economie / 100 * 0.55;
    var scale = z >= 16 ? 1.6 : z >= 15 ? 1.25 : z >= 14 ? 1 : 0.75;
    Anim.vehicles.forEach(function (v) {
      v.s += v.speed * v.dir * dt;
      if (v.s > v.path.len) { v.s = v.path.len; v.dir = -1; }
      if (v.s < 0) { v.s = 0; v.dir = 1; }
      if (v.rank > share) return;
      var q = pointAt(v.path, v.s);
      var p = map.latLngToContainerPoint([q.lat, q.lng]);
      if (p.x < -20 || p.y < -20 || p.x > size.x + 20 || p.y > size.y + 20) return;
      var pa = map.latLngToContainerPoint(q.a), pb = map.latLngToContainerPoint(q.b);
      var ang = Math.atan2(pb.y - pa.y, pb.x - pa.x) + (v.dir < 0 ? Math.PI : 0);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.translate(0, 3 * scale);      // circulation à droite
      if (v.moto) {
        ctx.fillStyle = '#222';
        ctx.fillRect(-3 * scale, -1 * scale, 6 * scale, 2 * scale);
      } else {
        var w = 11 * scale, h = 6 * scale;
        ctx.fillStyle = v.color;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = '#fff';                         // toit / bâche
        ctx.fillRect(-w / 2 + 1.5 * scale, -h / 2 + 1 * scale, w * 0.45, h - 2 * scale);
        ctx.fillStyle = '#222';                         // pare-brise
        ctx.fillRect(w / 2 - 2.2 * scale, -h / 2 + 1 * scale, 1.4 * scale, h - 2 * scale);
      }
      ctx.restore();
    });
  }


  function setLayers(layers) {
    ['eau', 'energie', 'eco'].forEach(function (k) {
      var on = !!layers[k];
      if (on && !map.hasLayer(thematic[k])) thematic[k].addTo(map);
      if (!on && map.hasLayer(thematic[k])) map.removeLayer(thematic[k]);
    });
  }

  window.JacmelView2D = {
    name: '2d',
    init: function (c) {
      ctx = c;
      buildMap();
      initAnim();
      setLayers(st().layers);
      return Promise.resolve();
    },
    refreshPlace: function (id) { if (markers[id]) markers[id].setIcon(icon(id)); },
    refreshAll: function () { Object.keys(markers).forEach(function (id) { markers[id].setIcon(icon(id)); }); },
    setLayers: setLayers,
    setAnim: function (on) {
      Anim.enabled = on;
      if (Anim.canvas) Anim.canvas.style.display = on ? '' : 'none';
    },
    focus: function (id) {
      var p = ctx.places[id];
      map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 16), { duration: 0.6 });
    },
    recenter: function () { map.flyTo(ctx.data.meta.center, ctx.data.meta.zoom, { duration: 0.6 }); }
  };
})();
