/*
 * scene.js — Scènes immersives (illustration + animation par le code).
 * Interface : window.JacmelScene = { has(placeId), open(placeId, api), close() }.
 * Aucune logique de jeu ici : la scène lit l'état via api.state() et appelle
 * api.investigate() pour enquêter. Canvas 2D uniquement, aucun framework.
 *
 * Coordonnées : pixels de l'illustration (1344 × 756). Les sprites regardent
 * vers le bas à gauche ; « flip » les retourne pour aller vers le bas à droite.
 */
(function () {
  'use strict';

  var W = 1344, H = 756;
  var SPRITES_URL = 'assets/scenes/sprites.webp';
  // Atlas généré par tools/build_sprites.py : [x, y, largeur, hauteur]
  var R = {
    taptap_rouge: [0, 0, 225, 190], taptap_bus_turquoise: [227, 0, 225, 190],
    taptap_vert: [454, 0, 227, 190], taptap_bus_bleu: [683, 0, 232, 190],
    moto_rouge_g: [0, 192, 124, 150], moto_bleue_d: [126, 192, 124, 150],
    moto_jaune_g: [252, 192, 124, 150], moto_verte_d: [378, 192, 124, 150],
    madan_sara_1: [504, 192, 55, 150], madan_sara_2: [561, 192, 58, 150],
    passant_1: [621, 192, 65, 150], passante_2: [688, 192, 68, 150]
  };
  // Type d'élément : hauteur relative à un piéton, sens d'origine du sprite
  var KIND = {
    taptap: { h: 1.6, foot: 0.86, shadow: 0.85, speed: [70, 95] },
    moto: { h: 1.18, foot: 0.93, shadow: 0.6, speed: [85, 120] },
    pieton: { h: 1.0, foot: 0.97, shadow: 0.45, speed: [20, 30] }
  };
  var SP = {
    taptap: ['taptap_rouge', 'taptap_bus_turquoise', 'taptap_vert', 'taptap_bus_bleu'],
    motoG: ['moto_rouge_g', 'moto_jaune_g'],   // regardent à gauche
    motoD: ['moto_bleue_d', 'moto_verte_d'],   // regardent à droite
    pieton: ['madan_sara_1', 'madan_sara_2', 'passant_1', 'passante_2']
  };

  // Hauteur d'un piéton (px) selon la profondeur (y) dans l'illustration
  function persH(y) { return Math.max(20, 0.112 * y); }

  // ---------------------------------------------------------------------
  // Scènes
  // ---------------------------------------------------------------------
  var SCENES = {
    marche_fer: {
      title: 'Marché en fer',
      bg: 'assets/scenes/marche_fer.webp',
      credit: 'Illustration générée par IA, inspirée du marché en fer de Jacmel : ce n\'est pas une vue exacte.',
      // Voies : dir 'g' = vers le bas à gauche, 'd' = vers le bas à droite
      lanes: [
        { dir: 'g', veh: true, rate: 0.26, pts: [[1390, 280], [1240, 312], [1140, 350], [1050, 410], [955, 485], [870, 560], [800, 630], [760, 700], [745, 810]] },
        { dir: 'd', veh: true, rate: 0.2, pts: [[-70, 298], [100, 318], [210, 345], [290, 410], [370, 480], [450, 545], [530, 610], [590, 680], [615, 810]] },
        { dir: 'g', veh: false, rate: 0.4, pts: [[1370, 290], [1250, 308], [1150, 334], [1088, 374], [1012, 440], [928, 503], [845, 580], [782, 638], [692, 700], [640, 810]] },
        { dir: 'd', veh: false, rate: 0.38, pts: [[-30, 312], [120, 327], [240, 352], [302, 432], [392, 494], [482, 546], [580, 598], [700, 640], [830, 690], [935, 810]] }
      ],
      // Bâtiments au premier plan, redessinés par-dessus les passants
      masks: [
        [[0, 278], [90, 292], [298, 378], [298, 756], [0, 756]],
        [[1046, 756], [1046, 402], [1064, 388], [1150, 373], [1344, 296], [1344, 756]]
      ],
      lights: [
        [330, 392], [398, 412], [545, 468], [615, 486], [682, 505], [792, 490], [866, 462], [936, 430], [1010, 396], [1062, 368],
        [1126, 332], [402, 588], [322, 522], [990, 592], [985, 632],
        [42, 640], [150, 650], [1196, 660], [1298, 672], [1205, 480], [70, 470],
        [232, 268], [480, 182], [762, 140], [1182, 252], [942, 190], [560, 122], [382, 142], [92, 222], [690, 160], [1250, 140],
        [482, 332], [600, 382], [760, 420], [900, 382], [1000, 332]
      ],
      farLights: [[372, 70], [522, 70], [152, 90], [452, 100], [602, 90], [242, 60], [72, 60], [1062, 80], [312, 82]],
      solarLamps: [[505, 702], [903, 690], [1004, 452], [300, 446], [655, 600]],
      puddles: [[468, 560, 26], [640, 614, 34], [762, 602, 22], [902, 528, 28], [560, 592, 18], [410, 503, 20]],
      trash: [[706, 616], [982, 472], [424, 509], [858, 566]],
      hotspots: [
        { id: 'marchande', x: 588, y: 562, r: 30, label: 'Parler à Man Yvette, marchande', talk: true },
        { id: 'halle', x: 735, y: 255, r: 80, label: 'Le marché en fer' }
      ],
      portrait: 'madan_sara_2'
    }
  };

  // Dialogues du marché (selon l'état du jeu)
  function marcheDialog(api) {
    var S = api.state(), pid = api.problemAt('marche_fer'), pr = pid ? api.problems[pid] : null;
    var inv = !!S.investigated.marche_fer, st = pid ? S.projects[pid].status : 'none';
    var who = 'Man Yvette, marchande de légumes';
    if (!inv) {
      return {
        who: who,
        start: {
          text: '« Bonjou, Majistra ! Ou vin wè mache a ? »<span class="tr">(Bonjour, Monsieur le Maire ! Vous venez voir le marché ?)</span>',
          choices: [['Bonjou, Man Yvette. Kòman biznis la ye ?', 'n1'], ['Je repasserai plus tard.', null]]
        },
        n1: {
          text: '« Pa fasil, Majistra. Pa gen kliyan ankò, labou a twòp. »<span class="tr">(Ce n\'est pas facile. Il n\'y a plus de clients, il y a trop de boue.)</span>' +
            'Quand il pleut, les caniveaux débordent entre les étals, et les déchets ne sont plus ramassés. Pourtant, nous payons nos droits de place chaque jour.',
          choices: [
            [S.inquiries > 0 && !S.over ? '🔎 Me montrer les caniveaux (1 jour d\'enquête)' : 'Plus de jours d\'enquête ce mois-ci : je reviendrai.', S.inquiries > 0 && !S.over ? 'enquete' : null],
            ['Qui devrait ramasser les déchets ?', 'n3'],
            ['Je reviendrai.', null]
          ]
        },
        n3: {
          text: 'En principe, la voirie de la mairie. Mais avec un seul camion souvent en panne, les tas s\'accumulent, et quand il pleut tout part dans les caniveaux.',
          choices: [[S.inquiries > 0 && !S.over ? '🔎 Allons voir les caniveaux (1 jour d\'enquête)' : 'Je reviendrai le mois prochain.', S.inquiries > 0 && !S.over ? 'enquete' : null], ['Merci, Man Yvette.', null]]
        },
        enquete: {
          action: function () { api.investigate('marche_fer'); },
          text: pr ? 'Vous suivez Man Yvette le long des étals : les caniveaux sont pleins de déchets et d\'eau stagnante.<span class="note">📓 Noté dans le Carnet : <b>' + pr.title + '</b>.</span>' +
            '<span class="fact"><b>Le saviez-vous ?</b> ' + pr.fact + '</span>' : 'Votre enquête ne révèle rien d\'urgent.',
          choices: [['« Mèsi, Man Yvette. Nou pral travay sou sa. »', null]]
        }
      };
    }
    if (st === 'done') {
      return { who: who, start: {
        text: '« Gade non, Majistra ! Kanivo yo pwòp, kliyan yo tounen. »<span class="tr">(Regardez, Monsieur le Maire ! Les caniveaux sont propres, les clients sont revenus.)</span>Les madan sara reviennent des mornes avec leurs marchandises : tout le monde y gagne.',
        choices: [['Bon travay, Man Yvette !', null]] } };
    }
    if (st === 'running') {
      return { who: who, start: {
        text: '« Mwen wè travay la kòmanse. Mèsi anpil ! »<span class="tr">(Je vois que les travaux ont commencé. Merci beaucoup !)</span>',
        choices: [['On tient bon, Man Yvette.', null]] } };
    }
    return {
      who: who,
      start: {
        text: '« Majistra, nou toujou ap tann. Lè lapli tonbe, se dlo sal nan mitan machandiz yo. »<span class="tr">(Monsieur le Maire, nous attendons toujours. Quand il pleut, l\'eau sale coule au milieu des marchandises.)</span>' +
          (pr ? '<span class="note">Chantier possible : <b>' + pr.project.name + '</b> (onglet Chantiers).</span>' : ''),
        choices: [['Les marchandes participeraient-elles à un konbit ?', 'k'], ['À bientôt.', null]]
      },
      k: {
        text: '« Wi ! Si lameri pote zouti yo ak manje, n ap la. »<span class="tr">(Oui ! Si la mairie apporte les outils et le repas, nous serons là.)</span>' +
          '<span class="fact"><b>Le saviez-vous ?</b> Le <b>konbit</b> est une tradition haïtienne de travail collectif : la personne qui accueille nourrit les participants. Dans le jeu, il réduit le coût des chantiers qui demandent beaucoup de main-d\'œuvre.</span>',
        choices: [['Mèsi. Nou pral òganize sa.', null]]
      }
    };
  }
  var HALL_INFO = '<b>Le marché en fer</b> est une halle à structure métallique de la fin du XIX<sup>e</sup> siècle, l\'un des repères du centre historique de Jacmel. ' +
    'Endommagé par le séisme de 2010, il a été restauré puis rouvert. Les droits de place payés par les marchandes font partie des rares recettes propres de la commune.';

  // ---------------------------------------------------------------------
  // Moteur
  // ---------------------------------------------------------------------
  var el = null, cv, cx, dpr = 1, scale = 1, ox = 0, oy = 0;
  var cfg, api, placeId, bg, spr, ready = false, raf = 0, lastT = 0, time = 0;
  var lanes = [], agents = [], drops = [], ripples = [], birds = [], clouds = [];
  var night = 0, nightTarget = 0, rain = 0, rainTarget = 0, cycle = false, cycleT = 0;
  var hover = null, dialogOpen = false, mouse = { x: -1, y: -1 };

  function lerp(a, b, t) { return a + (b - a) * t; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

  function prepLane(L) {
    var acc = [0];
    for (var i = 1; i < L.pts.length; i++) {
      var dx = L.pts[i][0] - L.pts[i - 1][0], dy = L.pts[i][1] - L.pts[i - 1][1];
      acc.push(acc[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    return { dir: L.dir, veh: L.veh, rate: L.rate, pts: L.pts, acc: acc, len: acc[acc.length - 1], timer: rnd(0, 3) };
  }
  function posAt(L, s) {
    var a = L.acc, i = 1;
    while (i < a.length - 1 && a[i] < s) i++;
    var t = (s - a[i - 1]) / ((a[i] - a[i - 1]) || 1);
    t = Math.max(0, Math.min(1, t));
    return [lerp(L.pts[i - 1][0], L.pts[i][0], t), lerp(L.pts[i - 1][1], L.pts[i][1], t)];
  }

  function spawn(L, s) {
    var kind, name, flip;
    if (L.veh) {
      var r = Math.random();
      if (L.dir === 'g' && r < 0.45) { kind = 'taptap'; name = pick(SP.taptap); flip = false; }
      else { kind = 'moto'; if (L.dir === 'g') { name = pick(SP.motoG); flip = false; } else { name = pick(SP.motoD); flip = false; } }
      if (L.dir === 'd' && Math.random() < 0.4) { name = pick(SP.motoG); flip = true; }
    } else {
      kind = 'pieton'; name = pick(SP.pieton); flip = L.dir === 'd';
    }
    var K = KIND[kind];
    agents.push({ lane: L, s: s || 0, kind: kind, name: name, flip: flip, v0: rnd(K.speed[0], K.speed[1]) * (kind === 'pieton' && rain > 0.5 ? 1.5 : 1),
      side: kind === 'pieton' ? rnd(-10, 10) : 0, ph: rnd(0, 6.28), v: 0 });
  }

  function density(veh) {
    var S = api.state(), eco = (S.ind && S.ind.economie) || 40;
    var m = 0.55 + eco / 90;
    m *= veh ? (1 - night * 0.45) : (1 - night * 0.6) * (1 - rain * 0.6);
    return m;
  }

  function step(dt) {
    time += dt;
    // transitions jour/nuit et pluie
    if (cycle) { cycleT += dt / 40; nightTarget = 0.5 - 0.5 * Math.cos(cycleT * Math.PI * 2); }
    night += (nightTarget - night) * Math.min(1, dt * (cycle ? 4 : 1.2));
    rain += (rainTarget - rain) * Math.min(1, dt * 1.0);
    // apparitions
    lanes.forEach(function (L) {
      L.timer -= dt * L.rate * density(L.veh);
      if (L.timer <= 0) {
        L.timer = rnd(0.6, 1.6);
        var blocked = agents.some(function (a) { return a.lane === L && a.s < persH(L.pts[0][1]) * 3; });
        if (!blocked) spawn(L, 0);
      }
    });
    // déplacements (avec file d'attente sur la même voie)
    agents.forEach(function (a) {
      var p = posAt(a.lane, a.s), k = persH(p[1]) / persH(700);
      var v = a.v0 * k;
      if (a.lane.veh) {
        var gap = persH(p[1]) * (a.kind === 'taptap' ? 3.2 : 2.2), ahead = null;
        agents.forEach(function (b) { if (b !== a && b.lane === a.lane && b.s > a.s && (!ahead || b.s < ahead.s)) ahead = b; });
        if (ahead && ahead.s - a.s < gap) v = Math.min(v, ahead.v * 0.9);
      }
      a.v = v; a.s += v * dt; a.ph += dt * (a.kind === 'pieton' ? v * 0.22 : 6);
    });
    agents = agents.filter(function (a) { return a.s < a.lane.len; });
    // pluie
    if (rain > 0.05) {
      var want = Math.floor(rain * 420);
      while (drops.length < want) drops.push({ x: rnd(-100, W), y: rnd(-H, H), v: rnd(700, 950), l: rnd(14, 26) });
      if (drops.length > want) drops.length = want;
      drops.forEach(function (d) { d.y += d.v * dt; d.x += d.v * 0.22 * dt; if (d.y > H) { d.y = rnd(-80, 0); d.x = rnd(-200, W); } });
      if (Math.random() < rain * dt * 40) ripples.push({ x: rnd(320, 1000), y: rnd(470, 756), t: 0 });
    } else drops.length = 0;
    ripples.forEach(function (r) { r.t += dt; });
    ripples = ripples.filter(function (r) { return r.t < 0.8; });
    // oiseaux et nuages
    birds.forEach(function (b) { b.x += b.v * dt; b.ph += dt * 9; if (b.x > W + 60) { b.x = -60; b.y = rnd(15, 110); } });
    clouds.forEach(function (c) { c.x += c.v * dt; if (c.x - c.r > W) c.x = -c.r; });
  }

  // ---- Dessin ----
  function drawSprite(a) {
    var p = posAt(a.lane, a.s), r = R[a.name], K = KIND[a.kind];
    var h = persH(p[1]) * K.h, w = h * r[2] / r[3];
    var x = p[0] + a.side, y = p[1];
    var bob = a.kind === 'pieton' ? -Math.abs(Math.sin(a.ph)) * h * 0.035 : Math.sin(a.ph) * h * 0.006;
    var rot = a.kind === 'pieton' ? Math.sin(a.ph) * 0.035 : 0;
    // ombre
    cx.save();
    cx.globalAlpha = 0.28 * (1 - night * 0.6) * (1 - rain * 0.5);
    cx.fillStyle = '#2a2116';
    cx.beginPath();
    cx.ellipse(x + w * 0.1, y, w * K.shadow * 0.5, w * K.shadow * 0.16, 0, 0, Math.PI * 2);
    cx.fill();
    cx.restore();
    // sprite
    cx.save();
    cx.translate(x, y + bob);
    if (rot) cx.rotate(rot);
    if (a.flip) cx.scale(-1, 1);
    cx.drawImage(spr, r[0], r[1], r[2], r[3], -w / 2, -h * K.foot, w, h);
    cx.restore();
    // phares la nuit (avant du véhicule : en bas, côté du sens de marche)
    if (night > 0.35 && a.kind !== 'pieton') {
      var fx = x + (a.lane.dir === 'g' ? -1 : 1) * w * 0.42, fy = y - h * 0.22;
      var gl = cx.createRadialGradient(fx, fy, 0, fx, fy, h * 0.9);
      gl.addColorStop(0, 'rgba(255,240,200,' + (0.55 * night) + ')');
      gl.addColorStop(1, 'rgba(255,240,200,0)');
      cx.save(); cx.globalCompositeOperation = 'lighter'; cx.fillStyle = gl;
      cx.fillRect(fx - h, fy - h, h * 2, h * 2); cx.restore();
    }
  }

  function drawPuddles() {
    var S = api.state(), pid = api.problemAt(placeId);
    var dirty = pid && S.projects[pid].status !== 'done';
    if (!dirty || !cfg.puddles) return;
    var grow = 1 + rain * 0.35;
    cfg.puddles.forEach(function (p, i) {
      cx.save();
      cx.translate(p[0], p[1]); cx.scale(1, 0.32); cx.rotate(-0.5);
      var rr = p[2] * grow, gp = cx.createRadialGradient(0, 0, 0, 0, 0, rr);
      gp.addColorStop(0, 'rgba(78,70,56,' + (0.55 + rain * 0.15) + ')');
      gp.addColorStop(0.7, 'rgba(84,76,60,' + (0.4 + rain * 0.1) + ')');
      gp.addColorStop(1, 'rgba(90,80,64,0)');
      cx.fillStyle = gp; cx.beginPath(); cx.arc(0, 0, rr, 0, Math.PI * 2); cx.fill();
      cx.restore(); cx.save();
      cx.globalAlpha = 0.35; cx.strokeStyle = '#c9d2d8'; cx.lineWidth = 1.2;
      cx.beginPath(); cx.ellipse(p[0] - 3, p[1] - 1, p[2] * 0.6 * grow, p[2] * 0.15 * grow, -0.5, Math.PI * 1.1, Math.PI * 1.7); cx.stroke();
      cx.restore();
    });
    var cols = ['#e8e4dc', '#3d4a6b', '#b8463a', '#2f2f2f', '#d9c27a', '#6d8a5a'];
    cfg.trash.forEach(function (t, j) {
      for (var i = 0; i < 9; i++) {
        var a = (i * 2.4 + j), d = (i % 3) * 3.2;
        cx.fillStyle = cols[(i + j) % cols.length];
        cx.beginPath(); cx.ellipse(t[0] + Math.cos(a) * d * 1.6, t[1] + Math.sin(a) * d * 0.6 - (i > 5 ? 3 : 0), 3.4, 2.4, a, 0, Math.PI * 2); cx.fill();
      }
    });
  }

  function drawSolarLamps(lit) {
    var S = api.state();
    if (!S.projects.p_edh || S.projects.p_edh.status !== 'done') return;
    cfg.solarLamps.forEach(function (p) {
      var h = persH(p[1]) * 2.3;
      if (!lit) {
        cx.strokeStyle = '#3b4148'; cx.lineWidth = Math.max(1.5, h * 0.03);
        cx.beginPath(); cx.moveTo(p[0], p[1]); cx.lineTo(p[0], p[1] - h); cx.lineTo(p[0] + h * 0.14, p[1] - h * 0.98); cx.stroke();
        cx.fillStyle = '#1f3d63'; cx.fillRect(p[0] - h * 0.12, p[1] - h * 1.07, h * 0.24, h * 0.06);
      } else if (night > 0.2) {
        var x = p[0] + h * 0.14, y = p[1] - h * 0.96;
        var g = cx.createRadialGradient(x, y + h * 0.5, 0, x, y + h * 0.5, h * 0.9);
        g.addColorStop(0, 'rgba(235,242,255,' + 0.5 * night + ')'); g.addColorStop(1, 'rgba(235,242,255,0)');
        cx.fillStyle = g; cx.fillRect(x - h, y - h * 0.5, h * 2, h * 2);
      }
    });
  }

  function drawNight() {
    if (night < 0.01) return;
    // teinte : crépuscule orangé puis nuit bleutée
    var d = Math.min(1, night * 2), n = Math.max(0, night * 2 - 1);
    var r = Math.round(lerp(lerp(255, 255, d), 52, n)), g = Math.round(lerp(lerp(255, 196, d), 70, n)), b = Math.round(lerp(lerp(255, 150, d), 125, n));
    cx.save();
    cx.globalCompositeOperation = 'multiply';
    cx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';
    cx.fillRect(0, 0, W, H);
    cx.globalCompositeOperation = 'lighter';
    var on = Math.max(0, (night - 0.3) / 0.7);
    if (on > 0) {
      cfg.lights.forEach(function (p, i) {
        var s = persH(p[1]) * 0.55, fl = 0.85 + 0.15 * Math.sin(time * 7 + i * 3.1);
        var gr = cx.createRadialGradient(p[0], p[1], 0, p[0], p[1], s);
        gr.addColorStop(0, 'rgba(255,190,110,' + 0.6 * on * fl + ')');
        gr.addColorStop(0.35, 'rgba(255,160,80,' + 0.22 * on * fl + ')');
        gr.addColorStop(1, 'rgba(255,150,70,0)');
        cx.fillStyle = gr; cx.fillRect(p[0] - s, p[1] - s, s * 2, s * 2);
      });
      cfg.farLights.forEach(function (p) {
        cx.fillStyle = 'rgba(255,200,130,' + 0.7 * on + ')';
        cx.fillRect(p[0], p[1], 2, 2);
      });
      drawSolarLamps(true);
    }
    cx.restore();
  }

  function drawRain() {
    if (rain < 0.02) return;
    cx.save();
    cx.fillStyle = 'rgba(52,64,80,' + 0.36 * rain + ')';
    cx.fillRect(0, 0, W, H);
    cx.strokeStyle = 'rgba(215,226,240,' + 0.6 * rain + ')';
    cx.lineWidth = 1;
    cx.beginPath();
    drops.forEach(function (d) { cx.moveTo(d.x, d.y); cx.lineTo(d.x + d.l * 0.22, d.y + d.l); });
    cx.stroke();
    cx.strokeStyle = 'rgba(220,230,240,' + 0.5 * rain + ')';
    ripples.forEach(function (r) {
      cx.globalAlpha = 1 - r.t / 0.8;
      cx.beginPath(); cx.ellipse(r.x, r.y, 2 + r.t * 10, (2 + r.t * 10) * 0.3, 0, 0, Math.PI * 2); cx.stroke();
    });
    cx.restore();
  }

  function drawHover() {
    if (!hover || dialogOpen) return;
    var a = 0.5 + 0.3 * Math.sin(time * 5);
    cx.save();
    cx.strokeStyle = 'rgba(255,230,120,' + a + ')'; cx.lineWidth = 3;
    cx.beginPath(); cx.ellipse(hover.x, hover.y + (hover.talk ? 18 : 0), hover.r, hover.r * (hover.talk ? 0.4 : 0.55), 0, 0, Math.PI * 2); cx.stroke();
    cx.restore();
  }

  function drawHints() {
    // invite discrète au-dessus des personnages à qui l'on peut parler
    if (dialogOpen) return;
    cfg.hotspots.forEach(function (h) {
      if (!h.talk) return;
      var y = h.y - 48 + Math.sin(time * 3) * 3;
      cx.save();
      cx.fillStyle = 'rgba(255,253,245,.95)'; cx.strokeStyle = '#7a5b1e'; cx.lineWidth = 1.5;
      cx.beginPath(); cx.arc(h.x, y, 11, 0, Math.PI * 2); cx.fill(); cx.stroke();
      cx.fillStyle = '#7a5b1e'; cx.font = 'bold 13px sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.fillText('…', h.x, y - 2);
      cx.restore();
    });
  }

  function render() {
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.fillStyle = '#10161b'; cx.fillRect(0, 0, cv.width, cv.height);
    cx.setTransform(scale, 0, 0, scale, ox, oy);
    cx.drawImage(bg, 0, 0, W, H);
    // ombres de nuages
    clouds.forEach(function (c) {
      var g = cx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
      g.addColorStop(0, 'rgba(30,30,40,' + 0.10 * (1 - night) + ')'); g.addColorStop(1, 'rgba(30,30,40,0)');
      cx.fillStyle = g; cx.fillRect(c.x - c.r, c.y - c.r, c.r * 2, c.r * 2);
    });
    drawPuddles();
    drawSolarLamps(false);
    agents.slice().sort(function (a, b) { return posAt(a.lane, a.s)[1] - posAt(b.lane, b.s)[1]; }).forEach(drawSprite);
    // premier plan
    cfg.masks.forEach(function (m) {
      cx.save(); cx.beginPath();
      m.forEach(function (p, i) { if (i) cx.lineTo(p[0], p[1]); else cx.moveTo(p[0], p[1]); });
      cx.closePath(); cx.clip(); cx.drawImage(bg, 0, 0, W, H); cx.restore();
    });
    // oiseaux
    if (night < 0.6) {
      cx.save(); cx.strokeStyle = 'rgba(40,40,40,.7)'; cx.lineWidth = 1.4;
      birds.forEach(function (b) {
        var f = Math.sin(b.ph) * 3;
        cx.beginPath(); cx.moveTo(b.x - 6, b.y - f); cx.lineTo(b.x, b.y); cx.lineTo(b.x + 6, b.y - f); cx.stroke();
      });
      cx.restore();
    }
    drawRain();
    drawNight();
    drawHover();
    drawHints();
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    var dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
    if (t - lastT < 30) return;   // ~30 images/s
    lastT = t;
    if (!ready) return;
    step(dt);
    render();
  }

  function resize() {
    if (!el) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var w = el.clientWidth, h = el.clientHeight;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    scale = Math.min(cv.width / W, cv.height / H);
    ox = (cv.width - W * scale) / 2; oy = (cv.height - H * scale) / 2;
  }

  function toImage(e) {
    var b = cv.getBoundingClientRect();
    return [((e.clientX - b.left) * dpr - ox) / scale, ((e.clientY - b.top) * dpr - oy) / scale];
  }
  function hit(p) {
    for (var i = 0; i < cfg.hotspots.length; i++) {
      var h = cfg.hotspots[i], dx = p[0] - h.x, dy = p[1] - h.y;
      if (dx * dx + dy * dy < h.r * h.r) return h;
    }
    return null;
  }

  // ---- Dialogue ----
  var dlg = null, nodes = null;
  function showNode(key) {
    if (!key) { closeDialog(); return; }
    var n = nodes[key];
    if (n.action) { n.action(); n.action = null; }
    var box = el.querySelector('.sc-dialog');
    box.querySelector('.sc-who').textContent = nodes.who;
    box.querySelector('.sc-text').innerHTML = n.text;
    var ch = box.querySelector('.sc-choices');
    ch.innerHTML = '';
    n.choices.forEach(function (c) {
      var b = document.createElement('button');
      b.className = 'sc-choice'; b.textContent = c[0];
      b.addEventListener('click', function (e) { e.stopPropagation(); showNode(c[1]); });
      ch.appendChild(b);
    });
  }
  function openDialog(h) {
    dialogOpen = true;
    var box = el.querySelector('.sc-dialog');
    box.classList.remove('hidden');
    if (h.talk) {
      nodes = marcheDialog(api);
      box.querySelector('.sc-portrait').style.display = '';
      showNode('start');
    } else {
      nodes = { who: h.label, start: { text: HALL_INFO, choices: [['Fermer', null]] } };
      box.querySelector('.sc-portrait').style.display = 'none';
      showNode('start');
    }
  }
  function closeDialog() {
    dialogOpen = false;
    el.querySelector('.sc-dialog').classList.add('hidden');
  }

  function drawPortrait() {
    var c = el.querySelector('.sc-portrait'), g = c.getContext('2d'), r = R[cfg.portrait];
    g.clearRect(0, 0, c.width, c.height);
    // tête et buste : moitié haute du sprite
    var sh = r[3] * 0.5, sw = sh * c.width / c.height;
    g.drawImage(spr, r[0] + r[2] / 2 - sw / 2, r[1], sw, sh, 0, 0, c.width, c.height);
  }

  function setBtn(sel, on) { var b = el.querySelector(sel); if (b) b.classList.toggle('on', on); }

  function build() {
    el = document.createElement('div');
    el.id = 'scene';
    el.innerHTML =
      '<canvas></canvas>' +
      '<div class="sc-top"><div class="sc-title">📍 <b></b> <span>Jacmel</span></div>' +
      '<div class="sc-tools"><button data-sc="night" title="Jour / nuit">🌙 Nuit</button>' +
      '<button data-sc="rain" title="Pluie">🌧️ Pluie</button>' +
      '<button data-sc="cycle" title="Faire défiler la journée">⏱️ Journée</button>' +
      '<button data-sc="close" class="sc-back">✕ Retour à la carte</button></div></div>' +
      '<div class="sc-tip hidden"></div>' +
      '<div class="sc-dialog hidden"><canvas class="sc-portrait" width="84" height="84"></canvas>' +
      '<div class="sc-body"><div class="sc-who"></div><div class="sc-text"></div><div class="sc-choices"></div></div></div>' +
      '<div class="sc-credit"></div>' +
      '<div class="sc-loading">Chargement de la scène…</div>';
    document.body.appendChild(el);
    cv = el.querySelector('canvas');
    cx = cv.getContext('2d');
    el.querySelector('.sc-tools').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var k = b.dataset.sc;
      if (k === 'close') close();
      else if (k === 'night') { cycle = false; nightTarget = nightTarget > 0.5 ? 0 : 1; setBtn('[data-sc=cycle]', false); setBtn('[data-sc=night]', nightTarget > 0.5); }
      else if (k === 'rain') { rainTarget = rainTarget > 0.5 ? 0 : 1; setBtn('[data-sc=rain]', rainTarget > 0.5); }
      else if (k === 'cycle') { cycle = !cycle; cycleT = Math.acos(1 - 2 * night) / (Math.PI * 2); setBtn('[data-sc=cycle]', cycle); setBtn('[data-sc=night]', false); }
    });
    cv.addEventListener('mousemove', function (e) {
      var p = toImage(e); mouse.x = e.clientX; mouse.y = e.clientY;
      hover = hit(p);
      cv.style.cursor = hover && !dialogOpen ? 'pointer' : 'default';
      var tip = el.querySelector('.sc-tip');
      if (hover && !dialogOpen) {
        tip.textContent = hover.label; tip.classList.remove('hidden');
        tip.style.left = (e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 10) + 'px';
      } else tip.classList.add('hidden');
    });
    cv.addEventListener('mouseleave', function () { hover = null; el.querySelector('.sc-tip').classList.add('hidden'); });
    cv.addEventListener('click', function (e) {
      var h = hit(toImage(e));
      if (h) { el.querySelector('.sc-tip').classList.add('hidden'); openDialog(h); }
      else if (dialogOpen) closeDialog();
    });
    window.addEventListener('resize', resize);
    window.addEventListener('keydown', onKey, true);
  }
  function onKey(e) {
    if (!el || el.classList.contains('hidden') || e.key !== 'Escape') return;
    e.stopPropagation();
    if (dialogOpen) closeDialog(); else close();
  }

  function loadImg(src) {
    return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { rej(new Error(src)); }; i.src = src; });
  }

  function open(id, apiObj) {
    cfg = SCENES[id]; if (!cfg) return;
    api = apiObj; placeId = id;
    if (!el) build();
    el.classList.remove('hidden');
    el.querySelector('.sc-title b').textContent = cfg.title;
    el.querySelector('.sc-credit').textContent = cfg.credit;
    closeDialog();
    resize();
    ready = false;
    el.querySelector('.sc-loading').classList.remove('hidden');
    Promise.all([loadImg(cfg.bg), spr ? Promise.resolve(spr) : loadImg(SPRITES_URL)]).then(function (im) {
      bg = im[0]; spr = im[1];
      drawPortrait();
      lanes = cfg.lanes.map(prepLane);
      agents = []; drops = []; ripples = [];
      birds = []; for (var i = 0; i < 5; i++) birds.push({ x: rnd(0, W), y: rnd(15, 110), v: rnd(25, 45), ph: rnd(0, 6) });
      clouds = []; for (var j = 0; j < 3; j++) clouds.push({ x: rnd(0, W), y: rnd(200, 650), r: rnd(260, 420), v: rnd(6, 12) });
      // saison cyclonique : averse possible à l'arrivée
      var S = api.state(), cm = ((S.month - 1) % 12) + 1;
      rainTarget = rain = (cm >= 6 && cm <= 11 && Math.random() < 0.3) ? 1 : 0;
      night = nightTarget = 0; cycle = false;
      setBtn('[data-sc=rain]', rainTarget > 0.5); setBtn('[data-sc=night]', false); setBtn('[data-sc=cycle]', false);
      // pré-remplir les rues
      for (var k = 0; k < 600; k++) step(0.05);
      ready = true;
      el.querySelector('.sc-loading').classList.add('hidden');
      lastT = 0;
      if (!raf) raf = requestAnimationFrame(frame);
    }).catch(function (e) {
      el.querySelector('.sc-loading').textContent = 'Impossible de charger la scène (' + e.message + ').';
    });
  }

  function close() {
    if (!el) return;
    el.classList.add('hidden');
    cancelAnimationFrame(raf); raf = 0; ready = false;
    if (api && api.onClose) api.onClose();
  }

  window.JacmelScene = {
    has: function (id) { return !!SCENES[id]; },
    open: open,
    close: close,
    // pour les tests
    _debug: function () { return { agents: agents.length, night: night, rain: rain, dialog: dialogOpen }; }
  };
})();
