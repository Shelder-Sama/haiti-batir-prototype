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
  // Atlas des vues, généré par tools/build_sprites.py (ne pas éditer à la main).
  // Pour chaque vue : r = [x, y, l, h] dans sprites.webp, k = type, dir = sens de marche à l'écran
  // (g bas-gauche, d bas-droite, hg haut-gauche, hd haut-droite), rear = vue de dos, txt = porte
  // des inscriptions (jamais retournée), m = mesurée en miroir. Contact au sol mesuré sur l'image,
  // dans le repère « axe bas-gauche / haut-droite » : a = centre de l'emprise au sol, sl = pente de
  // l'axe, L = empattement / hauteur, q = emprise, wh = contacts des roues, lp = phares ou feux.
  // <atlas> (généré par tools/build_sprites.py)
  var ATLAS = {"taptap_rouge":{"k":"taptap","dir":"g","rear":false,"txt":true,"m":false,"a":[0.416,0.776],"sl":0.457,"L":0.608,"q":[[0.263,1.035],[0.86,0.712],[0.568,0.517],[-0.029,0.841]],"wh":[[0.338,0.995],[0.804,0.742],[0.104,0.839],[0.57,0.587]],"lp":[[0.066,0.788],[0.22,0.867]],"r":[0,0,225,190]},
    "taptap_bus_turquoise":{"k":"taptap","dir":"g","rear":false,"txt":true,"m":false,"a":[0.422,0.773],"sl":0.467,"L":0.61,"q":[[0.271,1.036],[0.865,0.706],[0.573,0.511],[-0.021,0.841]],"wh":[[0.345,0.995],[0.81,0.737],[0.111,0.839],[0.576,0.581]],"lp":[[0.073,0.787],[0.227,0.867]],"r":[227,0,226,190]},
    "taptap_bus_bleu":{"k":"taptap","dir":"g","rear":false,"txt":true,"m":false,"a":[0.423,0.766],"sl":0.477,"L":0.624,"q":[[0.274,1.038],[0.862,0.694],[0.572,0.494],[-0.016,0.838]],"wh":[[0.348,0.995],[0.807,0.726],[0.116,0.835],[0.575,0.567]],"lp":[[0.078,0.783],[0.231,0.864]],"r":[455,0,233,190]},
    "moto_rouge_g":{"k":"moto","dir":"g","rear":false,"txt":false,"m":false,"a":[0.395,0.864],"sl":0.414,"L":0.628,"q":[[-0.024,1.032],[0.875,0.725],[0.814,0.696],[-0.084,1.004]],"wh":[[0.089,0.993],[0.79,0.753]],"lp":[[0.051,0.491]],"r":[690,0,124,150]},
    "moto_bleue_d":{"k":"moto","dir":"d","rear":false,"txt":false,"m":true,"a":[0.384,0.867],"sl":0.407,"L":0.619,"q":[[-0.03,1.031],[0.857,0.732],[0.798,0.704],[-0.09,1.003]],"wh":[[0.081,0.993],[0.774,0.76]],"lp":[[0.043,0.498]],"r":[816,0,124,150]},
    "moto_jaune_g":{"k":"moto","dir":"g","rear":false,"txt":false,"m":false,"a":[0.399,0.861],"sl":0.42,"L":0.636,"q":[[-0.025,1.033],[0.884,0.717],[0.822,0.689],[-0.086,1.004]],"wh":[[0.089,0.993],[0.798,0.747]],"lp":[[0.05,0.484]],"r":[0,192,124,150]},
    "madan_sara_1":{"k":"pieton","dir":"g","rear":false,"txt":false,"m":false,"a":[0.463,0.955],"foot":0.63,"r":[126,192,54,150]},
    "madan_sara_2":{"k":"pieton","dir":"g","rear":false,"txt":false,"m":false,"a":[0.409,0.955],"foot":0.632,"r":[182,192,57,150]},
    "passant_1":{"k":"pieton","dir":"g","rear":false,"txt":false,"m":false,"a":[0.336,0.955],"foot":0.297,"r":[241,192,64,150]},
    "passante_2":{"k":"pieton","dir":"g","rear":false,"txt":false,"m":false,"a":[0.311,0.955],"foot":0.227,"r":[307,192,66,150]},
    "taptap_rouge_dos":{"k":"taptap","dir":"hd","rear":true,"txt":true,"m":false,"a":[0.511,0.699],"sl":0.478,"L":0.805,"q":[[0.36,1.05],[0.955,0.606],[0.661,0.348],[0.066,0.793]],"wh":[[0.434,0.995],[0.899,0.647],[0.199,0.789],[0.664,0.441]],"lp":[[0.161,0.721],[0.316,0.826]],"r":[375,192,297,190]},
    "taptap_vert_g":{"k":"taptap","dir":"g","rear":false,"txt":true,"m":false,"a":[0.42,0.765],"sl":0.472,"L":0.629,"q":[[0.266,1.038],[0.873,0.694],[0.574,0.493],[-0.032,0.837]],"wh":[[0.342,0.995],[0.816,0.726],[0.103,0.834],[0.577,0.565]],"lp":[[0.064,0.781],[0.222,0.863]],"r":[674,192,228,190]},
    "taptap_vert_d":{"k":"taptap","dir":"d","rear":false,"txt":true,"m":true,"a":[0.427,0.767],"sl":0.481,"L":0.619,"q":[[0.276,1.038],[0.872,0.694],[0.578,0.496],[-0.018,0.84]],"wh":[[0.351,0.995],[0.816,0.726],[0.116,0.836],[0.581,0.568]],"lp":[[0.077,0.784],[0.232,0.865]],"r":[0,384,228,190]},
    "taptap_vert_hg":{"k":"taptap","dir":"hg","rear":true,"txt":true,"m":true,"a":[0.509,0.698],"sl":0.471,"L":0.815,"q":[[0.357,1.05],[0.956,0.606],[0.661,0.345],[0.061,0.79]],"wh":[[0.431,0.995],[0.9,0.647],[0.195,0.786],[0.664,0.439]],"lp":[[0.157,0.718],[0.312,0.824]],"r":[230,384,299,190]},
    "taptap_vert_hd":{"k":"taptap","dir":"hd","rear":true,"txt":true,"m":false,"a":[0.509,0.698],"sl":0.471,"L":0.815,"q":[[0.357,1.05],[0.956,0.606],[0.661,0.345],[0.061,0.79]],"wh":[[0.431,0.995],[0.9,0.647],[0.195,0.786],[0.664,0.439]],"lp":[[0.157,0.718],[0.312,0.824]],"r":[531,384,299,190]},
    "bus_turquoise_dos":{"k":"taptap","dir":"hd","rear":true,"txt":true,"m":false,"a":[0.508,0.726],"sl":0.476,"L":0.735,"q":[[0.358,1.045],[0.949,0.641],[0.658,0.406],[0.067,0.81]],"wh":[[0.432,0.995],[0.894,0.679],[0.199,0.807],[0.661,0.491]],"lp":[[0.161,0.745],[0.315,0.84]],"r":[0,576,273,190]},
    "bus_bleu_hg":{"k":"taptap","dir":"hg","rear":true,"txt":true,"m":true,"a":[0.506,0.731],"sl":0.48,"L":0.718,"q":[[0.36,1.044],[0.937,0.647],[0.652,0.417],[0.075,0.815]],"wh":[[0.432,0.995],[0.883,0.684],[0.204,0.811],[0.655,0.5]],"lp":[[0.167,0.751],[0.317,0.844]],"r":[275,576,273,190]},
    "bus_bleu_hd":{"k":"taptap","dir":"hd","rear":true,"txt":true,"m":false,"a":[0.504,0.726],"sl":0.476,"L":0.735,"q":[[0.355,1.045],[0.945,0.641],[0.654,0.406],[0.063,0.81]],"wh":[[0.429,0.995],[0.89,0.679],[0.195,0.807],[0.657,0.491]],"lp":[[0.158,0.745],[0.311,0.84]],"r":[550,576,273,190]},
    "moto_charbon_g":{"k":"moto","dir":"g","rear":false,"txt":false,"m":false,"a":[0.392,0.864],"sl":0.414,"L":0.628,"q":[[-0.023,1.032],[0.868,0.725],[0.807,0.696],[-0.083,1.004]],"wh":[[0.088,0.993],[0.784,0.753]],"lp":[[0.05,0.491]],"r":[825,576,125,150]},
    "moto_charbon_d":{"k":"moto","dir":"d","rear":false,"txt":false,"m":true,"a":[0.396,0.864],"sl":0.409,"L":0.634,"q":[[-0.025,1.032],[0.876,0.725],[0.816,0.696],[-0.085,1.003]],"wh":[[0.088,0.993],[0.792,0.753]],"lp":[[0.05,0.486]],"r":[0,768,125,150]},
    "moto_charbon_hg":{"k":"moto","dir":"hg","rear":true,"txt":false,"m":true,"a":[0.474,0.843],"sl":0.438,"L":0.699,"q":[[0.056,1.038],[0.953,0.68],[0.892,0.648],[-0.005,1.007]],"wh":[[0.168,0.993],[0.869,0.713]],"lp":[[0.13,0.434]],"r":[127,768,137,150]},
    "moto_charbon_hd":{"k":"moto","dir":"hd","rear":true,"txt":false,"m":false,"a":[0.478,0.843],"sl":0.442,"L":0.692,"q":[[0.064,1.038],[0.952,0.68],[0.891,0.649],[0.004,1.007]],"wh":[[0.175,0.993],[0.869,0.713]],"lp":[[0.137,0.439]],"r":[266,768,137,150]},
    "moto_bananes_g":{"k":"moto","dir":"g","rear":false,"txt":false,"m":false,"a":[0.395,0.864],"sl":0.414,"L":0.628,"q":[[-0.024,1.032],[0.875,0.725],[0.814,0.696],[-0.084,1.004]],"wh":[[0.089,0.993],[0.79,0.753]],"lp":[[0.051,0.491]],"r":[405,768,124,150]},
    "moto_bananes_d":{"k":"moto","dir":"d","rear":false,"txt":false,"m":true,"a":[0.395,0.864],"sl":0.414,"L":0.628,"q":[[-0.024,1.032],[0.875,0.725],[0.814,0.696],[-0.084,1.004]],"wh":[[0.089,0.993],[0.79,0.753]],"lp":[[0.051,0.491]],"r":[531,768,124,150]},
    "moto_bananes_hg":{"k":"moto","dir":"hg","rear":true,"txt":false,"m":true,"a":[0.493,0.847],"sl":0.432,"L":0.69,"q":[[0.085,1.037],[0.96,0.687],[0.9,0.656],[0.025,1.006]],"wh":[[0.194,0.993],[0.878,0.72]],"lp":[[0.157,0.441]],"r":[657,768,139,150]},
    "moto_bananes_hd":{"k":"moto","dir":"hd","rear":true,"txt":false,"m":false,"a":[0.493,0.847],"sl":0.432,"L":0.69,"q":[[0.085,1.037],[0.96,0.687],[0.9,0.656],[0.025,1.006]],"wh":[[0.194,0.993],[0.878,0.72]],"lp":[[0.157,0.441]],"r":[798,768,139,150]},
    "moto_ecolier_g":{"k":"moto","dir":"g","rear":false,"txt":false,"m":false,"a":[0.395,0.864],"sl":0.414,"L":0.628,"q":[[-0.024,1.032],[0.875,0.725],[0.814,0.696],[-0.084,1.004]],"wh":[[0.089,0.993],[0.79,0.753]],"lp":[[0.051,0.491]],"r":[0,920,124,150]},
    "moto_ecolier_d":{"k":"moto","dir":"d","rear":false,"txt":false,"m":true,"a":[0.395,0.864],"sl":0.414,"L":0.628,"q":[[-0.024,1.032],[0.875,0.725],[0.814,0.696],[-0.084,1.004]],"wh":[[0.089,0.993],[0.79,0.753]],"lp":[[0.051,0.491]],"r":[126,920,124,150]},
    "moto_ecolier_hg":{"k":"moto","dir":"hg","rear":true,"txt":false,"m":true,"a":[0.488,0.843],"sl":0.433,"L":0.705,"q":[[0.075,1.038],[0.962,0.68],[0.901,0.648],[0.015,1.007]],"wh":[[0.186,0.993],[0.879,0.713]],"lp":[[0.148,0.43]],"r":[252,920,140,150]},
    "moto_ecolier_hd":{"k":"moto","dir":"hd","rear":true,"txt":false,"m":false,"a":[0.482,0.847],"sl":0.436,"L":0.684,"q":[[0.079,1.037],[0.944,0.687],[0.886,0.657],[0.02,1.006]],"wh":[[0.187,0.993],[0.863,0.72]],"lp":[[0.15,0.446]],"r":[394,920,139,150]},
    "moto_verte_g":{"k":"moto","dir":"g","rear":false,"txt":false,"m":false,"a":[0.395,0.864],"sl":0.414,"L":0.628,"q":[[-0.024,1.032],[0.875,0.725],[0.814,0.696],[-0.084,1.004]],"wh":[[0.089,0.993],[0.79,0.753]],"lp":[[0.051,0.491]],"r":[535,920,124,150]},
    "moto_verte_d":{"k":"moto","dir":"d","rear":false,"txt":false,"m":true,"a":[0.395,0.864],"sl":0.414,"L":0.628,"q":[[-0.024,1.032],[0.875,0.725],[0.814,0.696],[-0.084,1.004]],"wh":[[0.089,0.993],[0.79,0.753]],"lp":[[0.051,0.491]],"r":[661,920,124,150]},
    "madan_sara_dos":{"k":"pieton","dir":"hd","rear":true,"txt":false,"m":false,"a":[0.35,0.955],"foot":0.545,"r":[787,920,55,150]},
    "ane_g":{"k":"ane","dir":"g","rear":false,"txt":false,"m":false,"a":[0.366,0.955],"foot":0.597,"r":[844,920,176,150]},
    "ane_hd":{"k":"ane","dir":"hd","rear":true,"txt":false,"m":false,"a":[0.414,0.955],"foot":0.814,"r":[0,1072,145,150]}};
  // </atlas>
  // Types : h = hauteur relative à un piéton, L = empattement de référence (taille constante
  // d'une vue à l'autre), speed = vitesse (px/s au premier plan)
  var KIND = {
    taptap: { h: 1.6, L: 0.61, speed: [70, 95] },
    moto: { h: 1.18, L: 0.63, speed: [85, 120] },
    pieton: { h: 1.0, speed: [20, 30] },
    ane: { h: 1.0, speed: [13, 18] }
  };
  var SUNV = [0.62, 0.2];   // direction des ombres portées dans l'illustration (vers la droite)
  var BODY_H = { taptap: 0.5, moto: 0.55 };   // hauteur du corps (ombre portée), en hauteurs de sprite
  // Les sens d et hg sont le miroir de g et hd
  function mirrorDir(d) { return d === 'd' || d === 'hg'; }
  function isWalker(k) { return k === 'pieton' || k === 'ane'; }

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
      // Voies : axes des rues, dans le sens g (bas-gauche) ou d (bas-droite). rev = la même rue
      // parcourue dans l'autre sens (vers le haut). off = décalage à droite du sens de marche
      // (en hauteurs de piéton) : on roule à droite, les deux sens ne se chevauchent pas.
      lanes: [
        { id: 'rue_est', dir: 'g', veh: true, rate: 0.22, off: 0.22, pts: [[1400, 278], [1240, 312], [1150, 352], [1085, 420], [960, 520], [850, 600], [700, 690], [620, 745], [570, 800]] },
        { id: 'rue_est', dir: 'g', rev: true, veh: true, rate: 0.15, off: 0.22, pts: [[1400, 278], [1240, 312], [1150, 352], [1085, 420], [960, 520], [850, 600], [700, 690], [620, 745], [570, 800]] },
        { id: 'rue_ouest', dir: 'd', veh: true, rate: 0.17, off: 0.22, pts: [[-80, 296], [100, 318], [210, 345], [285, 405], [400, 495], [520, 580], [640, 665], [740, 735], [830, 800]] },
        { id: 'rue_ouest', dir: 'd', rev: true, veh: true, rate: 0.12, off: 0.22, pts: [[-80, 296], [100, 318], [210, 345], [285, 405], [400, 495], [520, 580], [640, 665], [740, 735], [830, 800]] },
        { dir: 'g', veh: false, rate: 0.36, off: 0.15, pts: [[1370, 290], [1250, 308], [1150, 334], [1088, 374], [1012, 440], [928, 503], [845, 580], [782, 638], [692, 700], [640, 810]] },
        { dir: 'g', rev: true, veh: false, rate: 0.2, off: 0.15, pts: [[1370, 290], [1250, 308], [1150, 334], [1088, 374], [1012, 440], [928, 503], [845, 580], [782, 638], [692, 700], [640, 810]] },
        { dir: 'd', veh: false, rate: 0.34, off: 0.15, pts: [[-30, 312], [120, 327], [240, 352], [302, 432], [392, 494], [482, 546], [580, 598], [700, 640], [830, 690], [935, 810]] },
        { dir: 'd', rev: true, veh: false, rate: 0.2, off: 0.15, pts: [[-30, 312], [120, 327], [240, 352], [302, 432], [392, 494], [482, 546], [580, 598], [700, 640], [830, 690], [935, 810]] }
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
      portrait: 'madan_sara_2',
      // ombre au sol (tools/build_shade_map.py) : 112 × 63, 0 = soleil, 255 = ombre
      shade: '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'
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

  var REV = { g: 'hd', d: 'hg' };
  function prepLane(L) {
    var src = L.rev ? L.pts.slice().reverse() : L.pts, dir = L.rev ? REV[L.dir] : L.dir, off = L.off || 0;
    // décalage vers la droite du sens de marche (normale à droite : (-ty, tx), y vers le bas)
    var pts = src.map(function (p, i) {
      var a = src[Math.max(0, i - 1)], b = src[Math.min(src.length - 1, i + 1)];
      var tx = b[0] - a[0], ty = b[1] - a[1], n = Math.sqrt(tx * tx + ty * ty) || 1, o = off * persH(p[1]);
      return [p[0] - ty / n * o, p[1] + tx / n * o];
    });
    var acc = [0];
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i][0] - pts[i - 1][0], dy = pts[i][1] - pts[i - 1][1];
      acc.push(acc[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    return { dir: dir, mir: mirrorDir(dir), rear: dir === 'hg' || dir === 'hd', veh: L.veh, rate: L.rate, pts: pts, acc: acc,
      len: acc[acc.length - 1], timer: rnd(0, 3), cross: [] };
  }
  function posAt(L, s) {
    var a = L.acc, i = 1;
    while (i < a.length - 1 && a[i] < s) i++;
    var t = (s - a[i - 1]) / ((a[i] - a[i - 1]) || 1);
    t = Math.max(0, Math.min(1, t));
    return [lerp(L.pts[i - 1][0], L.pts[i][0], t), lerp(L.pts[i - 1][1], L.pts[i][1], t)];
  }
  // Pente de la route à l'écran (dy / |dx|) autour de s, lissée sur ±25 px
  function slopeAt(L, s) {
    var p = posAt(L, Math.max(0, s - 25)), q = posAt(L, Math.min(L.len, s + 25));
    var dx = q[0] - p[0], dy = q[1] - p[1];
    if (Math.abs(dx) < 1) dx = dx < 0 ? -1 : 1;
    var sl = L.mir ? dy / dx : -dy / dx;
    return Math.max(-0.2, Math.min(1.1, sl));
  }
  // Croisements entre voies de véhicules (pour céder le passage)
  function findCrossings() {
    var vl = lanes.filter(function (L) { return L.veh; });
    for (var i = 0; i < vl.length; i++) for (var j = i + 1; j < vl.length; j++) {
      var A = vl[i], B = vl[j];
      for (var u = 1; u < A.pts.length; u++) for (var v = 1; v < B.pts.length; v++) {
        var p = A.pts[u - 1], r = [A.pts[u][0] - p[0], A.pts[u][1] - p[1]];
        var q = B.pts[v - 1], t = [B.pts[v][0] - q[0], B.pts[v][1] - q[1]];
        var den = r[0] * t[1] - r[1] * t[0]; if (Math.abs(den) < 1e-6) continue;
        var ta = ((q[0] - p[0]) * t[1] - (q[1] - p[1]) * t[0]) / den, tb = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / den;
        if (ta < 0 || ta > 1 || tb < 0 || tb > 1) continue;
        var sa = A.acc[u - 1] + ta * (A.acc[u] - A.acc[u - 1]), sb = B.acc[v - 1] + tb * (B.acc[v] - B.acc[v - 1]);
        A.cross.push({ s: sa, other: B, os: sb, y: p[1] + ta * r[1] });
        B.cross.push({ s: sb, other: A, os: sa, y: p[1] + ta * r[1] });
      }
    }
  }

  // Ombre au sol de l'illustration (0 soleil … 1 ombre) à un point de l'image
  var shadeMap = null;
  function decodeShade(b64) {
    var bin = atob(b64), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }
  function shadeAt(x, y) {
    if (!shadeMap) return 0;
    var gx = Math.max(0, Math.min(111, Math.floor(x / W * 112))), gy = Math.max(0, Math.min(62, Math.floor(y / H * 63)));
    return shadeMap[gy * 112 + gx] / 255;
  }

  // Vues utilisables pour une voie : même face (avant / dos) ; une vue à inscriptions
  // seulement dans son propre sens (pas de texte en miroir)
  function viewsFor(kind, L) {
    return Object.keys(ATLAS).filter(function (n) {
      var v = ATLAS[n];
      return v.k === kind && v.rear === L.rear && (!v.txt || v.dir === L.dir);
    });
  }
  function spawn(L, s) {
    var kind, r = Math.random();
    if (L.veh) kind = r < (L.rear ? 0.4 : 0.45) ? 'taptap' : 'moto';
    else kind = r < 0.08 ? 'ane' : 'pieton';
    var names = viewsFor(kind, L);
    if (!names.length) { kind = L.veh ? 'moto' : 'pieton'; names = viewsFor(kind, L); }
    if (!names.length) return;
    var name = pick(names), K = KIND[kind], s0 = s || 0;
    var v0 = rnd(K.speed[0], K.speed[1]) * (kind === 'pieton' && rain > 0.5 ? 1.5 : 1);
    var p0 = posAt(L, s0);
    agents.push({ lane: L, s: s0, kind: kind, name: name, G: ATLAS[name], v0: v0, v: v0 * 0.8, wait: 0, force: 0,
      side: isWalker(kind) ? rnd(-8, 8) : 0, ph: rnd(0, 6.28), sl: slopeAt(L, s0), sh: shadeAt(p0[0], p0[1]), dust: 0 });
  }

  function density(veh) {
    var S = api.state(), eco = (S.ind && S.ind.economie) || 40;
    var m = 0.55 + eco / 90;
    m *= veh ? (1 - night * 0.45) : (1 - night * 0.6) * (1 - rain * 0.6);
    return m;
  }

  // Doit-il céder le passage au croisement ? (premier arrivé, premier passé)
  function mustYield(a, len) {
    var cs = a.lane.cross;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i], d = c.s - a.s;
      if (d < len * 0.4 || d > len * 2.6) continue;           // trop loin, ou déjà engagé
      for (var j = 0; j < agents.length; j++) {
        var b = agents[j];
        if (b.lane !== c.other) continue;
        var db = c.os - b.s;
        if (db > -len * 0.9 && (db < len * 0.4 || db < d)) return Math.max(0, d - len * 0.9);
      }
    }
    return -1;
  }

  var dust = [];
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
        var blocked = agents.some(function (a) { return a.lane === L && a.s < persH(L.pts[0][1]) * 3.5; });
        if (!blocked) spawn(L, 0);
      }
    });
    // déplacements : file d'attente, priorité au croisement, accélération douce
    agents.forEach(function (a) {
      var p = posAt(a.lane, a.s), ph = persH(p[1]), k = ph / persH(700);
      var target = a.v0 * k;
      if (a.lane.veh) {
        var len = ph * (a.kind === 'taptap' ? 2.6 : 1.6), ahead = null;
        agents.forEach(function (b) { if (b !== a && b.lane === a.lane && b.s > a.s && (!ahead || b.s < ahead.s)) ahead = b; });
        if (ahead) {
          var gap = ahead.s - a.s - ph * (ahead.kind === 'taptap' ? 2.2 : 1.4) - len * 0.5;
          if (gap < len) target = Math.min(target, Math.max(0, ahead.v * (gap / len)));
        }
        var y = a.force > 0 ? -1 : mustYield(a, len);
        if (y >= 0) target = Math.min(target, y * 1.5);
        // sécurité : après 5 s d'attente, il passe (évite tout blocage à plusieurs)
        a.wait = target < 2 ? a.wait + dt : 0;
        if (a.wait > 5) { a.force = 2.5; a.wait = 0; }
        if (a.force > 0) a.force -= dt;
      }
      var acc = target > a.v ? 1.2 : 4;                         // freine plus vite qu'il n'accélère
      a.v += (target - a.v) * Math.min(1, dt * acc);
      a.s += a.v * dt;
      a.ph += dt * (isWalker(a.kind) ? a.v * 0.22 : a.v * 0.08);
      a.sl += (slopeAt(a.lane, a.s) - a.sl) * Math.min(1, dt * 3);
      a.sh += (shadeAt(p[0], p[1]) - a.sh) * Math.min(1, dt * 6);
      // poussière soulevée par les roues arrière (sol sec seulement)
      if (!isWalker(a.kind) && rain < 0.3 && a.v > 8) {
        a.dust += dt * a.v * (a.kind === 'taptap' ? 0.09 : 0.05);
        while (a.dust > 1) {
          a.dust -= 1;
          var gm = geom(a), G = a.G, rw = G.wh[G.rear ? 0 : 1];   // roue arrière
          var w0 = local(a, rw[0], rw[1], gm.w, gm.h, gm.p);
          var q = posAt(a.lane, a.s + 10), back = q[0] > p[0] ? -1 : 1;
          dust.push({ x: w0[0] + rnd(-3, 3), y: w0[1] - 2, vx: back * rnd(4, 12), vy: rnd(-6, -2), r: ph * 0.05, g: ph * 0.22, t: 0, life: rnd(0.9, 1.5) });
        }
      }
    });
    agents = agents.filter(function (a) { return a.s < a.lane.len; });
    dust.forEach(function (d) { d.t += dt; d.x += d.vx * dt; d.y += d.vy * dt; });
    dust = dust.filter(function (d) { return d.t < d.life; });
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

  // ---- Géométrie d'un élément ----
  // Le sprite est dessiné dans le repère « regarde à gauche » (miroir si la voie va à droite),
  // puis cisaillé verticalement pour que son axe suive la pente de la route : les verticales
  // restent verticales et les roues restent sur la chaussée.
  function shearOf(a) { return isWalker(a.kind) ? 0 : Math.max(-0.5, Math.min(0.35, a.G.sl - a.sl)); }
  function local(a, nx, ny, w, h, p) {
    var G = a.G, u = (nx - G.a[0]) * w, v = (ny - G.a[1]) * h + shearOf(a) * u;
    return [p[0] + a.side + (a.lane.mir ? -u : u), p[1] + v];
  }
  // Taille : hauteur selon la profondeur ; pour les véhicules, corrigée par l'empattement mesuré
  // pour qu'une même voiture garde sa taille de face comme de dos
  function geom(a) {
    var p = posAt(a.lane, a.s), r = a.G.r, K = KIND[a.kind], h = persH(p[1]) * K.h;
    if (K.L && a.G.L) h *= Math.sqrt(K.L / a.G.L);
    return { p: p, r: r, h: h, w: h * r[2] / r[3] };
  }

  // Enveloppe convexe (chaîne monotone) : emprise ∪ emprise projetée = ombre portée
  function hull(pts) {
    pts = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    function cr(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    var lo = [], up = [], i;
    for (i = 0; i < pts.length; i++) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], pts[i]) <= 0) lo.pop(); lo.push(pts[i]); }
    for (i = pts.length - 1; i >= 0; i--) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], pts[i]) <= 0) up.pop(); up.push(pts[i]); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }

  // ---- Dessin ----
  function shadowStrength() { return (1 - night * 0.75) * (1 - rain * 0.55); }

  function drawGroundShadow(a) {
    var g = geom(a), G = a.G, st = shadowStrength(), sh = a.sh;
    var cast = st * (1 - sh * 1.2);                     // à l'ombre d'un bâtiment : pas d'ombre portée
    cx.save();
    cx.fillStyle = '#21180e';
    if (G.q) {
      var q = G.q.map(function (c) { return local(a, c[0], c[1], g.w, g.h, g.p); });
      // ombre portée : union de l'emprise translatée vers le soleil
      if (cast > 0.02) {
        var L = BODY_H[a.kind] * g.h, sx = SUNV[0] * L, sy = SUNV[1] * L;
        cx.globalAlpha = 0.26 * cast;
        var hp = hull(q.concat(q.map(function (c) { return [c[0] + sx, c[1] + sy]; })));
        cx.beginPath();
        hp.forEach(function (c, i) { if (i) cx.lineTo(c[0], c[1]); else cx.moveTo(c[0], c[1]); });
        cx.closePath(); cx.fill();
      }
      // occlusion sous le véhicule : emprise légèrement agrandie, deux passes douces
      var cxm = 0, cym = 0; q.forEach(function (c) { cxm += c[0] / 4; cym += c[1] / 4; });
      [[1.18, 0.16], [1.0, 0.26]].forEach(function (f) {
        cx.globalAlpha = f[1] * Math.max(0.35, st);
        cx.beginPath();
        q.forEach(function (c, i) { var x = cxm + (c[0] - cxm) * f[0], y = cym + (c[1] - cym) * f[0]; if (i) cx.lineTo(x, y); else cx.moveTo(x, y); });
        cx.closePath(); cx.fill();
      });
    } else if (cast > 0.02) {
      // piéton, âne : ombre portée allongée vers le soleil
      var f0 = local(a, G.a[0], G.a[1], g.w, g.h, g.p), Lp = 0.4 * g.h, fw = Math.max(0.25, G.foot || 0.4) * g.w;
      cx.globalAlpha = 0.22 * cast;
      cx.beginPath();
      cx.ellipse(f0[0] + SUNV[0] * Lp * 0.5, f0[1] + SUNV[1] * Lp * 0.5, Lp * 0.55 + fw * 0.3, fw * 0.3, Math.atan2(SUNV[1], SUNV[0]), 0, Math.PI * 2);
      cx.fill();
    }
    // contact des roues / des pieds : taches sombres et nettes
    cx.globalAlpha = 0.5 * Math.max(0.45, st);
    if (G.wh) G.wh.forEach(function (c) {
      var wp = local(a, c[0], c[1], g.w, g.h, g.p), rr = g.h * 0.045;
      cx.beginPath(); cx.ellipse(wp[0], wp[1] - rr * 0.1, rr * 1.3, rr * 0.45, 0, 0, Math.PI * 2); cx.fill();
    });
    else {
      var fp = local(a, G.a[0], G.a[1], g.w, g.h, g.p), fw2 = Math.max(0.25, G.foot || 0.4) * g.w * 0.55;
      cx.beginPath(); cx.ellipse(fp[0], fp[1] + g.h * 0.01, fw2, g.h * 0.025, 0, 0, Math.PI * 2); cx.fill();
    }
    cx.restore();
  }

  var tmp = null, tcx = null;
  function drawSprite(a) {
    var g = geom(a), G = a.G, r = g.r, w = g.w, h = g.h, x = g.p[0] + a.side, y = g.p[1];
    var walk = isWalker(a.kind);
    var bob = walk ? -Math.abs(Math.sin(a.ph)) * h * 0.03 : Math.sin(a.ph * 2.3) * h * 0.004;
    // sprite pré-assombri s'il passe dans l'ombre d'un bâtiment
    var src = spr, sx = r[0], sy = r[1], sw = r[2], shh = r[3];
    var dark = Math.min(0.5, a.sh * 0.62) + rain * 0.12;
    if (dark > 0.03) {
      if (!tmp) { tmp = document.createElement('canvas'); tmp.width = 256; tmp.height = 200; tcx = tmp.getContext('2d'); }
      tcx.globalCompositeOperation = 'source-over';
      tcx.clearRect(0, 0, sw + 2, shh + 2);
      tcx.drawImage(spr, r[0], r[1], sw, shh, 0, 0, sw, shh);
      tcx.globalCompositeOperation = 'source-atop';
      tcx.fillStyle = 'rgba(28,34,52,' + dark + ')';
      tcx.fillRect(0, 0, sw, shh);
      src = tmp; sx = 0; sy = 0;
    }
    cx.save();
    cx.translate(x, y + bob);
    if (a.lane.mir) cx.scale(-1, 1);                      // repère « axe bas-gauche / haut-droite »
    var c = shearOf(a);
    if (c) cx.transform(1, c, 0, 1, 0, 0);
    if (walk) cx.rotate(Math.sin(a.ph) * 0.03);
    if (G.m) { cx.scale(-1, 1); cx.drawImage(src, sx, sy, sw, shh, -(1 - G.a[0]) * w, -G.a[1] * h, w, h); }
    else cx.drawImage(src, sx, sy, sw, shh, -G.a[0] * w, -G.a[1] * h, w, h);
    cx.restore();
  }

  // Phares la nuit (dessinés après l'assombrissement, sinon ils deviennent bleus)
  // Point caché derrière un bâtiment du premier plan ?
  function hidden(x, y) {
    return cfg.masks.some(function (m) {
      var inside = false;
      for (var i = 0, j = m.length - 1; i < m.length; j = i++) {
        if ((m[i][1] > y) !== (m[j][1] > y) && x < (m[j][0] - m[i][0]) * (y - m[i][1]) / (m[j][1] - m[i][1]) + m[i][0]) inside = !inside;
      }
      return inside;
    });
  }
  function drawHeadlights(a) {
    var g = geom(a), G = a.G, w = g.w, h = g.h;
    if (night <= 0.35 || !G.lp || hidden(g.p[0], g.p[1])) return;
    cx.save(); cx.globalCompositeOperation = 'lighter';
    var col = G.rear ? '255,60,40' : '255,244,210', rr = h * (G.rear ? 0.16 : 0.35), al = (G.rear ? 0.6 : 0.5) * night;
    G.lp.forEach(function (l) {
      var f = local(a, l[0], l[1], w, h, g.p);
      var gl = cx.createRadialGradient(f[0], f[1], 0, f[0], f[1], rr);
      gl.addColorStop(0, 'rgba(' + col + ',' + al + ')'); gl.addColorStop(1, 'rgba(' + col + ',0)');
      cx.fillStyle = gl; cx.fillRect(f[0] - rr, f[1] - rr, rr * 2, rr * 2);
    });
    if (!G.rear) {
      // flaque de lumière sur la route, devant le véhicule
      var p0 = posAt(a.lane, a.s), p1 = posAt(a.lane, a.s + h * 0.9), pr = h * 0.75;
      var gp = cx.createRadialGradient(p1[0], p1[1], 0, p1[0], p1[1], pr);
      gp.addColorStop(0, 'rgba(255,230,180,' + (0.2 * night) + ')'); gp.addColorStop(1, 'rgba(255,230,180,0)');
      cx.fillStyle = gp;
      cx.beginPath(); cx.ellipse(p1[0], p1[1], pr, pr * 0.45, Math.atan2(p1[1] - p0[1], p1[0] - p0[0]), 0, Math.PI * 2); cx.fill();
    }
    cx.restore();
  }

  function drawDust() {
    if (!dust.length) return;
    cx.save();
    dust.forEach(function (d) {
      var k = d.t / d.life, rr = d.r + (d.g - d.r) * k;
      cx.globalAlpha = 0.2 * (1 - k) * (1 - night * 0.7);
      cx.fillStyle = '#d8c3a0';
      cx.beginPath(); cx.ellipse(d.x, d.y - k * 4, rr, rr * 0.6, 0, 0, Math.PI * 2); cx.fill();
    });
    cx.restore();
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
    var cols = ['#8d8576', '#6a6e72', '#a59c8a', '#5c5249', '#9a8d6c', '#7c6f62'];
    cfg.trash.forEach(function (t, j) {
      for (var i = 0; i < 9; i++) {
        var a = (i * 2.4 + j), d = (i % 3) * 3.2;
        cx.fillStyle = cols[(i + j) % cols.length];
        cx.beginPath(); cx.ellipse(t[0] + Math.cos(a) * d * 1.6, t[1] + Math.sin(a) * d * 0.5 - (i > 5 ? 1.5 : 0), 3.6, 1.7, 0, 0, Math.PI * 2); cx.fill();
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
    var sorted = agents.slice().sort(function (a, b) { return posAt(a.lane, a.s)[1] - posAt(b.lane, b.s)[1]; });
    sorted.forEach(drawGroundShadow);   // toutes les ombres d'abord : elles sont au sol
    drawDust();
    sorted.forEach(drawSprite);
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
    if (night > 0.35) sorted.forEach(drawHeadlights);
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
    var c = el.querySelector('.sc-portrait'), g = c.getContext('2d'), r = ATLAS[cfg.portrait].r;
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
      findCrossings();
      shadeMap = cfg.shade ? decodeShade(cfg.shade) : null;
      agents = []; drops = []; ripples = []; dust = [];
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
