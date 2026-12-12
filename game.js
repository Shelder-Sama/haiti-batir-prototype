/* Jacmel : Bâtir ensemble — prototype jouable.
 * JS vanilla + Leaflet + Canvas 2D. Voir CLAUDE.md pour les règles du projet.
 *
 * Organisation du fichier :
 *   1. Contenu de jeu (indicateurs, problèmes cachés, informations, événements)
 *   2. État et sauvegarde
 *   3. Carte Leaflet (fond, lieux, calques thématiques)
 *   4. Animations Canvas (tap-taps, flux d'eau, flux économiques)
 *   5. Mécaniques (enquête, chantiers, financements, fin de mois)
 *   6. Interface (tableau de bord, carnet, chantiers, journal, modales)
 */
(function () {
  'use strict';

  // =====================================================================
  // 1. CONTENU DE JEU
  // =====================================================================

  var START_YEAR = 2027;
  var MANDATE_MONTHS = 24;
  var INQUIRIES_PER_MONTH = 3;
  var PROBLEMS_TO_UNLOCK = 3;
  var SAVE_KEY = 'jacmel_save_v1';
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet',
    'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  var INDICATORS = [
    { k: 'vie', label: 'Conditions de vie', start: 35, color: '#1f78d1' },
    { k: 'securite', label: 'Sécurité', start: 40, color: '#7a4fb3' },
    { k: 'capital', label: 'Capital humain', start: 38, color: '#d0632a' },
    { k: 'economie', label: 'Économie locale', start: 33, color: '#2e9b55' },
    { k: 'confiance', label: 'Confiance citoyenne', start: 45, color: '#c8102e' }
  ];
  var IND_LABEL = {};
  INDICATORS.forEach(function (i) { IND_LABEL[i.k] = i.label; });

  // Budget communal mensuel (HTG). Ordres de grandeur volontairement modestes :
  // la masse salariale absorbe l'essentiel des recettes, comme dans la réalité.
  var BUDGET = {
    start: 2400000,
    fgdct: 520000,      // transfert de l'État (FGDCT), parfois en retard
    cfpb: 90000,        // contribution foncière des propriétés bâties
    patente: 60000,
    marche: 70000,      // droits de place
    salaires: 560000,
    fonctionnement: 80000
  };

  var LAYER_NAMES = { eau: 'Eau & risques', energie: 'Énergie', eco: 'Économie' };

  // Problèmes cachés. "where" = id d'un lieu ou d'une zone de data/commune.json.
  // drain = effet mensuel tant que le problème n'est pas résolu (même s'il est caché).
  var PROBLEMS = {
    p_marche: {
      where: 'marche_fer', layer: 'eco', sev: 3,
      title: 'Caniveaux bouchés et déchets autour du marché',
      text: "Les eaux usées stagnent entre les étals, les déchets ne sont plus ramassés. Les acheteurs évitent le marché, les marchandes perdent leur clientèle et le risque de maladies hydriques augmente.",
      voice: '« Pa gen kliyan ankò, labou a twòp. » — une marchande',
      fact: "Les <b>droits de place</b> payés par les marchandes sont l'une des rares recettes propres de la commune. Les <i>madan sara</i>, commerçantes grossistes, relient les campagnes aux villes : un marché sain fait vivre toute une chaîne.",
      drain: { vie: -0.4, economie: -0.4 },
      project: { name: 'Assainissement du marché et collecte des déchets', cost: 850000, months: 2, konbit: true,
        effects: { vie: 5, economie: 6, confiance: 3 }, rev: 40000, upkeep: 15000 }
    },
    p_embouchure: {
      where: 'zone_embouchure', layer: 'eau', sev: 3, flood: true,
      title: 'Lit de la Grande Rivière encombré',
      text: "Sédiments et extraction de sable non encadrée ont rehaussé le lit et fragilisé les berges. À chaque forte pluie, la rivière déborde vers les jardins et les maisons de la plaine basse.",
      voice: '« Chak sezon siklòn, nou pè larivyè a. » — un agriculteur',
      fact: "La saison cyclonique dure du <b>1er juin au 30 novembre</b>. Le maire préside le <b>Comité communal de protection civile</b>, qui coordonne alerte, évacuation et abris avec la Direction de la protection civile (DPC).",
      drain: { vie: -0.3, securite: -0.3 },
      project: { name: 'Curage du lit et protection des berges en gabions', cost: 2600000, months: 3, konbit: false,
        effects: { vie: 4, securite: 6, economie: 2 }, rev: 0, upkeep: 10000 }
    },
    p_basville: {
      where: 'zone_basville', layer: 'eau', sev: 2, flood: true,
      title: 'Ravine urbaine obstruée par les déchets',
      text: "Bouteilles, sachets et gravats bouchent la ravine qui traverse Bas-Ville. À la première averse, l'eau remonte dans les rues commerçantes et les maisons anciennes.",
      voice: '« Lè lapli tonbe, dlo antre nan kay nou. » — une habitante',
      fact: "Faute de collecte régulière, une grande partie des déchets solides finit dans les ravines. Curer ne suffit pas : il faut aussi des <b>points de collecte</b> de quartier et un ramassage régulier.",
      drain: { vie: -0.3 },
      project: { name: 'Curage de la ravine et bacs à ordures de quartier', cost: 550000, months: 1, konbit: true,
        effects: { vie: 4, securite: 2, confiance: 2 }, rev: 0, upkeep: 10000 }
    },
    p_mornes: {
      where: 'zone_mornes', layer: 'eau', sev: 3, flood: true,
      title: 'Déforestation et érosion en amont',
      text: "Sur les pentes déboisées, la pluie emporte la terre fertile. Les récoltes baissent dans les mornes, et les sédiments descendent jusqu'à la ville où ils bouchent rivière et ravines.",
      voice: '« Tè a ap desann nan larivyè. » — un membre du CASEC',
      fact: "Le <b>bois de feu et le charbon de bois</b> restent une source d'énergie majeure pour la cuisine des ménages haïtiens. La ville et la montagne sont liées : protéger les versants, c'est protéger les quartiers bas.",
      drain: { economie: -0.3 },
      project: { name: 'Reboisement et rampes anti-érosives avec les CASEC', cost: 750000, months: 3, konbit: true,
        effects: { economie: 3, vie: 2, confiance: 3 }, rev: 0, upkeep: 0 }
    },
    p_hopital: {
      where: 'hopital', layer: 'energie', sev: 3,
      title: "Coupures d'électricité à l'hôpital",
      text: "Le courant du réseau est intermittent et le générateur consomme un diesel cher et parfois introuvable. La chaîne du froid des vaccins et la maternité sont menacées pendant les coupures.",
      voice: '« Kouran an ale, nou travay ak limyè telefòn. » — une infirmière',
      fact: "L'hôpital relève du <b>MSPP</b> : la mairie ne le gère pas, mais elle peut cofinancer et plaider. Selon la Banque mondiale, <b>moins d'un Haïtien sur deux</b> a accès à l'électricité.",
      drain: { vie: -0.4, capital: -0.2 },
      project: { name: "Appui solaire pour la chaîne du froid et la maternité (avec le MSPP)", cost: 3200000, months: 3, konbit: false,
        effects: { vie: 6, capital: 4, confiance: 2 }, rev: 0, upkeep: 0 }
    },
    p_edh: {
      where: 'edh', layer: 'energie', sev: 2,
      title: 'Réseau vétuste et rues plongées dans le noir',
      text: "Le réseau ne fournit que quelques heures de courant par jour et les branchements informels se multiplient. Le soir, les grands axes sont sombres : commerces fermés tôt, sentiment d'insécurité.",
      voice: '« Aswè, pèsonn pa vle mache nan lari a. » — un commerçant',
      fact: "<b>EDH</b> est l'entreprise publique d'électricité : la commune ne produit pas l'électricité. En revanche, l'<b>éclairage des rues</b> est une action communale, et des lampadaires solaires ne dépendent ni du carburant ni du réseau.",
      drain: { securite: -0.4, economie: -0.2 },
      project: { name: 'Éclairage public solaire sur les axes principaux', cost: 1900000, months: 2, konbit: false,
        effects: { securite: 8, economie: 3, vie: 2 }, rev: 0, upkeep: 12000 }
    },
    p_dinepa: {
      where: 'dinepa', layer: 'eau', sev: 2,
      title: "Fuites sur le réseau d'eau potable",
      text: "Des fuites font chuter la pression : plusieurs quartiers n'ont plus d'eau au robinet et achètent l'eau aux camions-citernes, bien plus cher.",
      voice: '« Nou achte dlo kamyon chak semèn. » — un père de famille',
      fact: "Depuis la <b>loi-cadre de 2009</b>, l'eau potable relève de la <b>DINEPA</b> et de ses Centres techniques d'exploitation (CTE). En zone rurale, des comités locaux (CAEPA) gèrent les points d'eau : la commune peut les appuyer.",
      drain: { vie: -0.4 },
      project: { name: "Réparation des fuites et kiosques d'eau communaux (avec la DINEPA)", cost: 1400000, months: 2, konbit: false,
        effects: { vie: 6, economie: 2 }, rev: 25000, upkeep: 8000 }
    },
    p_lycee: {
      where: 'lycee_pinchinat', layer: 'eau', sev: 2,
      title: "Lycée sans toilettes fonctionnelles ni eau",
      text: "Les blocs sanitaires sont hors service et il n'y a pas d'eau. Beaucoup d'élèves, en particulier des filles, manquent des jours de classe.",
      voice: '« Pa gen twalèt, kèk fi pa vin lekòl. » — une enseignante',
      fact: "Les écoles publiques relèvent du <b>MENFP</b>. Le manque de toilettes et d'eau propre est une cause connue d'absentéisme des filles : de petits travaux ont un grand effet sur la scolarité.",
      drain: { capital: -0.4 },
      project: { name: 'Blocs sanitaires et citerne de récupération des eaux de pluie', cost: 950000, months: 2, konbit: true,
        effects: { capital: 6, vie: 2, confiance: 2 }, rev: 0, upkeep: 5000 }
    },
    p_gare: {
      where: 'gare_routiere', layer: 'eco', sev: 2,
      title: 'Tap-taps stationnés sur la chaussée',
      text: "Aucune gare routière organisée : bus et tap-taps chargent sur la route, créant embouteillages et accidents. Aucun droit de stationnement n'est perçu.",
      voice: '« Pa gen plas pou kanpe, se lari a ki estasyon. » — un chauffeur',
      fact: "Les <b>tap-taps</b>, camionnettes peintes à la main, assurent l'essentiel du transport. Depuis 2021, la route vers Port-au-Prince traverse des zones contrôlées par des gangs, ce qui ralentit et renchérit l'approvisionnement du Sud-Est.",
      drain: { economie: -0.3, securite: -0.2 },
      project: { name: "Gare routière aménagée avec droits de stationnement", cost: 1600000, months: 3, konbit: false,
        effects: { economie: 5, securite: 3 }, rev: 60000, upkeep: 15000 }
    },
    p_fiscal: {
      where: 'mairie', layer: 'eco', sev: 3,
      title: 'Registre fiscal obsolète',
      text: "Le rôle de la contribution foncière n'a pas été mis à jour depuis des années : la plupart des maisons construites depuis ne sont pas recensées. La commune vit presque uniquement des transferts de l'État.",
      voice: '« Nou pa janm wè sa lajan taks la fè. » — un propriétaire',
      fact: "La <b>CFPB</b> (contribution foncière des propriétés bâties) est un impôt communal perçu par la <b>DGI</b> pour le compte des communes. Pour qu'elle soit acceptée, la population doit voir à quoi elle sert.",
      drain: { confiance: -0.2 },
      project: { name: 'Recensement fiscal et adressage des propriétés', cost: 650000, months: 2, konbit: false,
        effects: { economie: 1, confiance: 1 }, rev: 140000, upkeep: 0 }
    },
    p_patrimoine: {
      where: 'zone_centre_historique', layer: 'eco', sev: 1,
      title: 'Patrimoine fragilisé, accueil touristique inexistant',
      text: "Les maisons à balcons de fer se dégradent, aucun panneau n'explique leur histoire et les visiteurs ne trouvent ni plan ni guide. Le potentiel touristique profite peu aux habitants.",
      voice: '« Touris yo pase, men yo pa rete. » — un guide',
      fact: "Reconstruite après le grand <b>incendie de 1896</b>, Jacmel conserve un ensemble unique de maisons de négociants à colonnes et balcons de fer forgé. Son centre historique est inscrit sur la <b>liste indicative de l'UNESCO</b>.",
      drain: {},
      project: { name: 'Signalétique patrimoniale et accueil touristique communal', cost: 1200000, months: 2, konbit: false,
        effects: { economie: 5, capital: 1 }, rev: 45000, upkeep: 10000 }
    },
    p_artisans: {
      where: 'fosaj', layer: 'eco', sev: 1,
      title: 'Artisans du papier mâché sans débouchés',
      text: "Les artisans fabriquent des masques et objets en papier mâché réputés, mais vendent surtout pendant le carnaval, à bas prix, à des intermédiaires.",
      voice: '« Apre kanaval, pa gen moun ki achte. » — un artisan',
      fact: "Le <b>carnaval de Jacmel</b> est célèbre pour ses masques et costumes en papier mâché. Une coopérative permet aux artisans de vendre toute l'année et de négocier de meilleurs prix.",
      drain: {},
      project: { name: "Coopérative d'artisans et vitrine du carnaval", cost: 550000, months: 2, konbit: false,
        effects: { economie: 4, capital: 2, confiance: 1 }, rev: 15000, upkeep: 0 }
    },
    p_upsej: {
      where: 'upsej', layer: 'eco', sev: 1,
      title: 'Les jeunes diplômés quittent la commune',
      text: "Faute de stages et de premiers emplois, les diplômés partent vers Port-au-Prince ou l'étranger. La mairie manque elle-même d'ingénieurs et de gestionnaires.",
      voice: '« Mwen fini etid mwen, men pa gen travay isit. » — une diplômée',
      fact: "Les transferts de la diaspora représentent <b>environ un cinquième du PIB</b> d'Haïti. Ils font vivre de nombreuses familles — mais garder les compétences sur place est aussi un enjeu de développement.",
      drain: { capital: -0.2 },
      project: { name: 'Programme de stages à la mairie et dans les services communaux', cost: 400000, months: 1, konbit: false,
        effects: { capital: 5, confiance: 2 }, rev: 0, upkeep: 20000 }
    },
    p_ecole_marbial: {
      where: 'ecole_marbial', layer: 'eco', sev: 2,
      title: 'Élèves qui arrivent le ventre vide',
      text: "Beaucoup d'enfants marchent longtemps sans avoir mangé. La concentration et la fréquentation baissent, surtout en période de soudure avant les récoltes.",
      voice: '« Timoun yo vin lekòl grangou. » — un directeur d\'école',
      fact: "Acheter les produits de la cantine aux agriculteurs de la section, c'est nourrir les élèves <b>et</b> faire circuler l'argent localement. Le Programme national de cantines scolaires (PNCS) encourage ces achats locaux.",
      drain: { capital: -0.3 },
      project: { name: 'Cantine scolaire avec produits locaux (avec le PNCS)', cost: 500000, months: 2, konbit: false,
        effects: { capital: 5, economie: 2, vie: 2 }, rev: 0, upkeep: 25000 }
    },
    p_port: {
      where: 'port', layer: 'eco', sev: 2,
      title: 'Débarquement informel au wharf',
      text: "Les marchandises des bateaux de cabotage sont débarquées sans aire aménagée : pertes, accidents, et aucune recette pour la commune sur l'espace public utilisé.",
      voice: '« Nou dechaje nan dlo a, san okenn pwoteksyon. » — un débardeur',
      fact: "Le port relève de l'<b>Autorité portuaire nationale (APN)</b>, pas de la mairie : elle peut aménager l'espace public voisin et plaider. Au XIXe siècle, Jacmel exportait beaucoup de café vers l'Europe.",
      drain: { economie: -0.2 },
      project: { name: "Aire de débarquement communale et plaidoyer auprès de l'APN", cost: 1100000, months: 2, konbit: false,
        effects: { economie: 4, securite: 1 }, rev: 30000, upkeep: 8000 }
    },
    p_cs_marbial: {
      where: 'cs_marbial', layer: 'energie', sev: 2,
      title: 'Vaccins sans réfrigérateur fiable',
      text: "Le centre de santé n'est pas raccordé au réseau. Les vaccins doivent être apportés le jour même depuis la ville, et les campagnes de vaccination sont souvent reportées.",
      voice: '« Lè chemen an koupe, vaksen yo pa rive. » — une agente de santé',
      fact: "Les <b>réfrigérateurs solaires</b> à accumulation de froid permettent de conserver les vaccins sans réseau ni carburant : une solution adaptée aux sections rurales.",
      drain: { vie: -0.2, capital: -0.2 },
      project: { name: 'Réfrigérateur et panneaux solaires pour le centre de santé', cost: 600000, months: 1, konbit: false,
        effects: { vie: 4, capital: 3 }, rev: 0, upkeep: 0 }
    }
  };

  // Lieux sans problème caché : l'enquête apporte une information.
  var CLEAR_INFO = {
    cathedrale: "Églises et associations religieuses gèrent de nombreuses écoles et œuvres sociales : ce sont des partenaires de la commune, pas des services municipaux.",
    place_toussaint: "La place porte le nom de <b>Toussaint Louverture</b>, figure majeure de la Révolution haïtienne. C'est aussi de Jacmel que <b>Simón Bolívar</b> repartit fin 1816, avec l'appui du président Pétion, pour son expédition vers l'Amérique du Sud.",
    aeroport: "L'aéroport relève de l'<b>AAN</b> : la mairie n'y a aucune compétence. Savoir ce qui n'est pas de son ressort fait aussi partie du métier de maire.",
    banque: "Les maisons de transfert voient passer l'argent envoyé par la <b>diaspora</b> : pour beaucoup de familles, c'est un revenu essentiel. Une diaspora qui a confiance peut aussi financer des projets collectifs.",
    promenade: "Le front de mer, réaménagé au début des années 2010, est devenu un espace public très fréquenté. Entretenir un espace existant coûte moins cher que le reconstruire.",
    bassin_bleu: "Site naturel emblématique. Un tourisme local organisé avec les habitants de la section peut leur procurer des revenus, à condition de protéger les bassins.",
    cyvadier: "Petite crique à l'est de la ville. Le tourisme balnéaire reste modeste mais crée des emplois locaux (restauration, guides, artisanat).",
    cine_institute: "Former des jeunes aux métiers de l'image crée des emplois et permet de raconter Haïti à travers les regards haïtiens.",
    dispensaire_montagne: "Le dispensaire fonctionne, mais son accès dépend d'un chemin de terre souvent coupé par les pluies : la voirie rurale est aussi une question de santé.",
    marbial: "Les sections communales sont administrées par un <b>CASEC</b> (conseil) et une <b>ASEC</b> (assemblée). Pour agir ici, le maire travaille avec eux."
  };

  var GLYPH = {
    townhall: '🏛️', market: '🧺', church: '⛪', square: '🌳', port: '⚓', tourism: '🏖️',
    health: '🏥', school: '🏫', culture: '🎭', energy: '⚡', water: '🚰', transport: '🚐',
    airport: '✈️', bank: '🏦', village: '🏡', flood: '🌊', rural: '🌱', heritage: '🏚️'
  };

  // =====================================================================
  // 2. ÉTAT ET SAUVEGARDE
  // =====================================================================

  var DATA = null;          // contenu de data/commune.json
  var PLACES = {};          // id → lieu (POI ou zone) {id,name,kind,lat,lng,desc,competence}
  var S = null;             // état de la partie

  function newState() {
    var ind = {};
    INDICATORS.forEach(function (i) { ind[i.k] = i.start; });
    var projects = {};
    Object.keys(PROBLEMS).forEach(function (id) {
      projects[id] = { status: 'none', monthsLeft: 0, fund: 0, fundAge: 0, konbit: false, paid: 0 };
    });
    return {
      month: 1, treasury: BUDGET.start, ind: ind, prev: Object.assign({}, ind),
      inquiries: INQUIRIES_PER_MONTH, investigated: {}, discovered: [], projects: projects,
      loans: [], pendingLoan: 0, campaign: null, lastKonbit: -99, fgdctArrears: 0,
      log: [], over: false, layers: { eau: true, energie: false, eco: false }
    };
  }

  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* stockage indisponible */ }
  }
  function load() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      var st = JSON.parse(raw);
      if (!st || !st.projects) return null;
      // Ajoute les problèmes éventuellement apparus depuis la sauvegarde
      Object.keys(PROBLEMS).forEach(function (id) {
        if (!st.projects[id]) st.projects[id] = { status: 'none', monthsLeft: 0, fund: 0, fundAge: 0, konbit: false, paid: 0 };
      });
      return st;
    } catch (e) { return null; }
  }

  // =====================================================================
  // Utilitaires
  // =====================================================================

  function $(sel) { return document.querySelector(sel); }
  function fmt(n) { return Math.round(n).toLocaleString('fr-FR') + ' HTG'; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function dateLabel(m) {
    var i = (m - 1) % 12;
    var name = MONTHS[i];
    return name.charAt(0).toUpperCase() + name.slice(1) + ' ' + (START_YEAR + Math.floor((m - 1) / 12));
  }
  function calMonth(m) { return ((m - 1) % 12) + 1; } // 1 = janvier
  function problemAt(placeId) {
    for (var id in PROBLEMS) if (PROBLEMS[id].where === placeId) return id;
    return null;
  }
  function effectsHTML(eff, rev, upkeep) {
    var parts = [];
    Object.keys(eff || {}).forEach(function (k) {
      var v = eff[k];
      if (!v) return;
      parts.push(IND_LABEL[k] + ' <b class="' + (v > 0 ? 'up' : 'down') + '">' + (v > 0 ? '+' : '') + v + '</b>');
    });
    if (rev) parts.push('Recettes <b class="up">+' + fmt(rev) + '/mois</b>');
    if (upkeep) parts.push('Entretien <b class="down">−' + fmt(upkeep) + '/mois</b>');
    return parts.join(' · ');
  }
  function applyEffects(eff, mult) {
    mult = mult || 1;
    Object.keys(eff || {}).forEach(function (k) {
      S.ind[k] = clamp(S.ind[k] + eff[k] * mult, 0, 100);
    });
  }
  function addLog(html, cls) {
    S.log.unshift({ m: S.month, html: html, cls: cls || '' });
    if (S.log.length > 120) S.log.length = 120;
  }
  function toast(msg) {
    var t = $('#toast');
    t.innerHTML = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.add('hidden'); }, 3200);
  }
  function phaseIsAction() { return S.discovered.length >= PROBLEMS_TO_UNLOCK; }

  // =====================================================================
  // 3. CARTE LEAFLET
  // =====================================================================

  var map, markers = {}, zoneShapes = {}, thematic = {};

  function loadData() {
    // fetch() fonctionne via un serveur local ; en file://, on se rabat sur data/commune.js
    return fetch('data/commune.json')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function () {
        return new Promise(function (resolve, reject) {
          if (window.COMMUNE_DATA) return resolve(window.COMMUNE_DATA);
          var s = document.createElement('script');
          s.src = 'data/commune.js';
          s.onload = function () { window.COMMUNE_DATA ? resolve(window.COMMUNE_DATA) : reject(new Error('données vides')); };
          s.onerror = function () { reject(new Error('data/commune.js introuvable')); };
          document.head.appendChild(s);
        });
      });
  }

  function indexPlaces() {
    DATA.pois.forEach(function (p) {
      PLACES[p.id] = { id: p.id, name: p.name, kind: p.type, lat: p.lat, lng: p.lng, desc: p.desc,
        competence: p.competence, approx: !!p.approx };
    });
    DATA.zones.forEach(function (z) {
      var c = centroid(z.coords);
      PLACES[z.id] = { id: z.id, name: z.name, kind: z.kind, lat: c[0], lng: c[1], desc: z.desc,
        competence: z.kind === 'rural' ? 'Commune / CASEC' : 'Commune', zone: true, approx: !!z.approx };
    });
  }
  function centroid(coords) {
    var la = 0, ln = 0;
    coords.forEach(function (c) { la += c[0]; ln += c[1]; });
    return [la / coords.length, ln / coords.length];
  }

  function buildMap() {
    var m = DATA.meta;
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
        $('#map-hint').innerHTML = "Fond de carte indisponible (hors ligne) — les données de la commune restent affichées.";
      }
    });

    // --- Fond : limites, routes, zones ---
    L.polygon(DATA.boundary.coords, {
      color: '#c8102e', weight: 2, dashArray: '6 6', fill: false, interactive: false
    }).addTo(map);

    var roadStyle = {
      primary: { color: '#e8a33a', weight: 5, opacity: 0.75 },
      secondary: { color: '#f0c060', weight: 4, opacity: 0.7 },
      urban: { color: '#9a8f80', weight: 3, opacity: 0.55 },
      track: { color: '#a0815a', weight: 2.5, opacity: 0.7, dashArray: '4 5' }
    };
    DATA.roads.forEach(function (r) {
      L.polyline(r.coords, Object.assign({ interactive: true }, roadStyle[r.type] || roadStyle.urban))
        .bindTooltip(r.name, { sticky: true, className: 'poi-tip' }).addTo(map);
    });

    var zoneStyle = {
      flood: { color: '#1f78d1', weight: 1.5, fillOpacity: 0.08 },
      rural: { color: '#4f8a3a', weight: 1.5, fillOpacity: 0.06, dashArray: '5 5' },
      heritage: { color: '#8a5a2b', weight: 1.5, fillOpacity: 0.07 }
    };
    DATA.zones.forEach(function (z) {
      var shape = L.polygon(z.coords, zoneStyle[z.kind] || zoneStyle.heritage).addTo(map);
      shape.on('click', function () { openPlace(z.id); });
      shape.bindTooltip(z.name, { sticky: true, className: 'poi-tip' });
      zoneShapes[z.id] = shape;
    });

    // --- Calques thématiques ---
    thematic.eau = buildWaterLayer();
    thematic.energie = buildEnergyLayer();
    thematic.eco = buildEcoLayer();

    // --- Lieux (marqueurs DOM légers) ---
    Object.keys(PLACES).forEach(function (id) {
      var p = PLACES[id];
      var mk = L.marker([p.lat, p.lng], { icon: placeIcon(id), riseOnHover: true, keyboard: true, title: p.name });
      mk.on('click', function () { openPlace(id); });
      mk.bindTooltip(p.name, { direction: 'top', offset: [0, -14], className: 'poi-tip' });
      mk.addTo(map);
      markers[id] = mk;
    });

    syncLayers();
  }

  function buildWaterLayer() {
    var g = L.layerGroup();
    DATA.waterways.forEach(function (w) {
      var river = w.type === 'river';
      L.polyline(w.coords, {
        color: river ? '#1f78d1' : '#4aa3e8', weight: river ? 5 : 3, opacity: 0.85,
        dashArray: river ? null : '6 4'
      }).bindTooltip(w.name, { sticky: true, className: 'poi-tip' }).addTo(g);
    });
    DATA.zones.filter(function (z) { return z.kind === 'flood'; }).forEach(function (z) {
      L.polygon(z.coords, { color: '#1f78d1', weight: 0, fillColor: '#1f78d1', fillOpacity: 0.28, interactive: false }).addTo(g);
    });
    DATA.pois.filter(function (p) { return p.type === 'water'; }).forEach(function (p) {
      L.circle([p.lat, p.lng], { radius: 180, color: '#1f78d1', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(g);
    });
    return g;
  }

  function buildEnergyLayer() {
    var g = L.layerGroup(), E = DATA.energy;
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
    var g = L.layerGroup(), EC = DATA.economy;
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
    var r = DATA.roads.filter(function (x) { return x.id === f.path; })[0];
    return r ? r.coords.slice().concat([[18.2347, -72.5349]]) : null;
  }

  function syncLayers() {
    ['eau', 'energie', 'eco'].forEach(function (k) {
      var on = !!S.layers[k];
      if (on && !map.hasLayer(thematic[k])) thematic[k].addTo(map);
      if (!on && map.hasLayer(thematic[k])) map.removeLayer(thematic[k]);
      var cb = document.querySelector('input[data-layer="' + k + '"]');
      if (cb) cb.checked = on;
    });
    renderLegend();
  }

  function placeStatus(id) {
    var pid = problemAt(id);
    if (!S.investigated[id]) return 'unknown';
    if (!pid) return 'clear';
    var st = S.projects[pid].status;
    if (st === 'done') return 'solved';
    if (st === 'running') return 'running';
    return 'found';
  }
  function placeIcon(id) {
    var p = PLACES[id], st = placeStatus(id);
    var badge = { unknown: '?', clear: '✓', found: '!', running: '…', solved: '✓' }[st];
    var cls = 'poi ' + (st === 'unknown' ? 'pulse' : st === 'running' ? 'found' : st);
    return L.divIcon({
      className: 'poi-icon', iconSize: [30, 30], iconAnchor: [15, 15],
      html: '<div class="' + cls + '">' + (GLYPH[p.kind] || '📍') + '<span class="st">' + badge + '</span></div>'
    });
  }
  function refreshMarker(id) { if (markers[id]) markers[id].setIcon(placeIcon(id)); }

  // =====================================================================
  // 4. ANIMATIONS CANVAS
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
    DATA.roads.forEach(function (r) {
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
    DATA.economy.flows.forEach(function (f) {
      var coords = flowCoords(f);
      if (!coords) return;
      var path = makePath(coords);
      var color = { import: '#2e9b55', agri: '#7cb342', sea: '#1b8bb4', tourism: '#d35400' }[f.kind] || '#2e9b55';
      for (var i = 0; i < 6; i++) Anim.flows.push({ path: path, s: (i / 6) * path.len, speed: rnd(60, 90), color: color });
    });
    Anim.waters = DATA.waterways.map(function (w) { return { coords: w.coords, river: w.type === 'river' }; });
    Anim.grids = DATA.energy.grid.map(function (l) { return makePath(l.coords); });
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
    if (S.layers.eau) {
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
    if (S.layers.energie) {
      ctx.fillStyle = '#ffdd33';
      ctx.strokeStyle = '#b07d00';
      Anim.sparks.forEach(function (sp) {
        sp.s = (sp.s + 140 * dt) % sp.path.len;
        var q = pointAt(sp.path, sp.s), p = map.latLngToContainerPoint([q.lat, q.lng]);
        ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 6.283); ctx.fill(); ctx.stroke();
      });
    }

    // Économie : marchandises qui convergent vers le marché
    if (S.layers.eco) {
      Anim.flows.forEach(function (f) {
        f.s += f.speed * dt * (0.5 + S.ind.economie / 100);
        if (f.s > f.path.len) f.s -= f.path.len;
        var q = pointAt(f.path, f.s), p = map.latLngToContainerPoint([q.lat, q.lng]);
        if (p.x < -10 || p.y < -10 || p.x > size.x + 10 || p.y > size.y + 10) return;
        ctx.fillStyle = f.color;
        ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(p.x - 3, p.y - 3, 6, 6);
      });
    }

    // Tap-taps et motos. Leur nombre suit l'économie locale.
    var share = 0.45 + S.ind.economie / 100 * 0.55;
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

  // =====================================================================
  // 5. MÉCANIQUES
  // =====================================================================

  function investigate(id) {
    if (S.over) return;
    if (S.investigated[id]) return;
    if (S.inquiries <= 0) { toast("Plus de jours d'enquête ce mois-ci. Passez au mois suivant."); return; }
    S.inquiries--;
    S.investigated[id] = true;
    var pid = problemAt(id);
    if (pid) {
      S.discovered.push(pid);
      addLog('🔎 Enquête à <b>' + PLACES[id].name + '</b> : ' + PROBLEMS[pid].title + '.', '');
      if (S.discovered.length === PROBLEMS_TO_UNLOCK) {
        addLog("📋 Votre carnet est assez fourni : la <b>phase d'action</b> commence. Vous pouvez lancer des chantiers.", 'good');
        setTimeout(function () { toast("Phase d'action débloquée : ouvrez l'onglet Chantiers."); }, 400);
      }
    } else {
      addLog('🔎 Enquête à <b>' + PLACES[id].name + '</b> : rien d\'alarmant.', '');
    }
    refreshMarker(id);
    save();
    renderAll();
    openPlace(id);
  }

  function launchCost(pid, konbit) {
    var pr = PROBLEMS[pid].project;
    return konbit ? Math.round(pr.cost * 0.6 + pr.cost * 0.04) : pr.cost; // −40 % de coût, +4 % pour nourrir le konbit
  }

  function canLaunch(pid, konbit) {
    var st = S.projects[pid], pr = PROBLEMS[pid].project;
    if (S.over) return 'Mandat terminé';
    if (!phaseIsAction()) return 'Découvrez au moins ' + PROBLEMS_TO_UNLOCK + ' problèmes';
    if (st.status !== 'none') return 'Déjà lancé';
    if (konbit) {
      if (!pr.konbit) return 'Chantier non adapté au konbit';
      if (S.ind.confiance < 40) return 'Confiance trop faible (40 requis)';
      if (S.month - S.lastKonbit < 2) return 'Les habitants ont besoin de souffler (1 konbit tous les 2 mois)';
    }
    var need = launchCost(pid, konbit) - st.fund;
    if (need > S.treasury) return 'Trésor insuffisant (manque ' + fmt(need - S.treasury) + ')';
    return null;
  }

  function launchProject(pid, konbit) {
    var reason = canLaunch(pid, konbit);
    if (reason) { toast(reason); return; }
    var st = S.projects[pid], pr = PROBLEMS[pid].project;
    var cost = launchCost(pid, konbit);
    var fromFund = Math.min(st.fund, cost);
    st.fund -= fromFund;
    S.treasury -= (cost - fromFund);
    st.paid = cost;
    st.status = 'running';
    st.konbit = !!konbit;
    st.monthsLeft = konbit ? Math.max(1, pr.months - 1) : pr.months;
    if (konbit) {
      S.lastKonbit = S.month;
      applyEffects({ confiance: 4, vie: 1 });
      addLog('🤝 <b>Konbit</b> lancé : « ' + pr.name + ' ». Les habitants apportent leurs bras, la mairie fournit outils et repas.', 'good');
    } else {
      addLog('🏗️ Chantier lancé : « ' + pr.name + ' » (' + fmt(cost) + (fromFund ? ', dont ' + fmt(fromFund) + ' de la diaspora' : '') + ').', '');
    }
    refreshMarker(PROBLEMS[pid].where);
    save();
    renderAll();
    closeModal();
  }

  // ---- Prêt bancaire ----
  var LOAN_RATE = 0.015, LOAN_MONTHS = 12;
  function loanPayment(p) { return Math.round(p * LOAN_RATE / (1 - Math.pow(1 + LOAN_RATE, -LOAN_MONTHS))); }
  function baseRevenue() { return BUDGET.fgdct + BUDGET.cfpb + BUDGET.patente + BUDGET.marche; }
  function debtService() { return S.loans.reduce(function (a, l) { return a + l.payment; }, 0); }
  function remainingDebt() { return S.loans.reduce(function (a, l) { return a + l.payment * l.left; }, 0); }

  function requestLoan(amount) {
    if (S.pendingLoan) { toast('Une demande est déjà en cours auprès de la tutelle.'); return; }
    var pay = loanPayment(amount);
    if (debtService() + pay > baseRevenue() * 0.35) {
      addLog("🏦 La tutelle (MICT) refuse l'emprunt de " + fmt(amount) + " : les remboursements dépasseraient 35 % des recettes ordinaires.", 'bad');
      closeModal(); renderAll(); save();
      toast('Emprunt refusé par la tutelle : capacité de remboursement insuffisante.');
      return;
    }
    S.pendingLoan = amount;
    addLog('🏦 Demande de prêt de ' + fmt(amount) + ' transmise à la banque et à la tutelle (MICT). Décision le mois prochain.', '');
    closeModal(); renderAll(); save();
  }

  // ---- Appel à la diaspora ----
  var CAMPAIGN_FEE = 40000;
  function diasporaRate() { return clamp(0.15 + S.ind.confiance / 120, 0.2, 0.75); }
  function startCampaign(pid) {
    if (S.campaign) { toast('Un appel est déjà en cours.'); return; }
    if (S.treasury < CAMPAIGN_FEE) { toast('Trésor insuffisant pour publier la campagne.'); return; }
    S.treasury -= CAMPAIGN_FEE;
    S.campaign = { pid: pid };
    applyEffects({ confiance: 2 });
    addLog('🌎 Appel à la diaspora pour « ' + PROBLEMS[pid].project.name + ' ». Le budget détaillé du chantier est publié pour garantir la transparence.', 'good');
    closeModal(); renderAll(); save();
  }

  // ---- Fin du mois ----
  function endMonth() {
    if (S.over) { showEnd(); return; }
    S.prev = Object.assign({}, S.ind);
    var cm = calMonth(S.month);
    var lines = [];
    var collect = 0.7 + S.ind.confiance / 200;  // la confiance améliore le civisme fiscal

    // Recettes
    var fg = BUDGET.fgdct;
    if (Math.random() < 0.15) {
      S.fgdctArrears += fg; fg = 0;
      addLog("⏳ Le transfert du FGDCT n'est pas arrivé ce mois-ci : retard de trésorerie de l'État central.", 'event');
    } else if (S.fgdctArrears) {
      fg += S.fgdctArrears; S.fgdctArrears = 0;
    }
    var bonusRev = 0, upkeep = 0;
    Object.keys(S.projects).forEach(function (pid) {
      if (S.projects[pid].status === 'done') {
        bonusRev += PROBLEMS[pid].project.rev || 0;
        upkeep += PROBLEMS[pid].project.upkeep || 0;
      }
    });
    var local = Math.round((BUDGET.cfpb + BUDGET.patente + BUDGET.marche + bonusRev) * collect);
    lines.push(['Transfert FGDCT', fg]);
    lines.push(['Taxes locales (CFPB, patente, marché…)', local]);

    // Événements
    var ev = monthEvent(cm);
    if (ev.money) lines.push([ev.moneyLabel, ev.money]);

    // Dépenses
    lines.push(['Salaires du personnel communal', -BUDGET.salaires]);
    lines.push(['Fonctionnement', -BUDGET.fonctionnement]);
    if (upkeep) lines.push(['Entretien des ouvrages', -upkeep]);
    var ds = debtService();
    if (ds) lines.push(['Remboursement des prêts', -ds]);

    var net = lines.reduce(function (a, l) { return a + l[1]; }, 0);
    S.treasury += net;
    S.loans.forEach(function (l) { l.left--; });
    S.loans = S.loans.filter(function (l) { return l.left > 0; });

    // Prêt en attente
    if (S.pendingLoan) {
      S.loans.push({ principal: S.pendingLoan, payment: loanPayment(S.pendingLoan), left: LOAN_MONTHS });
      S.treasury += S.pendingLoan;
      addLog('🏦 Prêt accordé : ' + fmt(S.pendingLoan) + ' versés. ' + LOAN_MONTHS + ' mensualités de ' + fmt(loanPayment(S.pendingLoan)) + '.', 'good');
      S.pendingLoan = 0;
    }

    // Diaspora
    if (S.campaign) {
      var pid = S.campaign.pid, pr = PROBLEMS[pid].project;
      var raised = Math.round(pr.cost * diasporaRate() * rnd(0.85, 1.1) / 1000) * 1000;
      S.projects[pid].fund += raised;
      S.projects[pid].fundAge = 0;
      addLog('🌎 La diaspora a répondu : <b>' + fmt(raised) + '</b> réunis pour « ' + pr.name + ' ». Ces fonds sont affectés à ce seul chantier.', 'good');
      S.campaign = null;
    }
    // Fonds diaspora non utilisés : la confiance s'érode
    Object.keys(S.projects).forEach(function (pid) {
      var st = S.projects[pid];
      if (st.fund > 0 && st.status === 'none') {
        st.fundAge++;
        if (st.fundAge === 3) addLog('⚠️ Les donateurs de la diaspora demandent quand commencera « ' + PROBLEMS[pid].project.name + ' ».', 'event');
        if (st.fundAge >= 4) { applyEffects({ confiance: -2 }); }
      }
    });

    // Chantiers en cours
    Object.keys(S.projects).forEach(function (pid) {
      var st = S.projects[pid];
      if (st.status !== 'running') return;
      st.monthsLeft--;
      if (st.monthsLeft <= 0) {
        st.status = 'done';
        var pr = PROBLEMS[pid].project;
        applyEffects(pr.effects);
        addLog('✅ Chantier terminé : « ' + pr.name + ' ». ' + effectsHTML(pr.effects, pr.rev, pr.upkeep), 'good');
        refreshMarker(PROBLEMS[pid].where);
      }
    });

    // Problèmes non résolus (visibles ou cachés) : lente dégradation
    Object.keys(PROBLEMS).forEach(function (pid) {
      if (S.projects[pid].status !== 'done') applyEffects(PROBLEMS[pid].drain, 0.25);
    });
    applyEffects({ confiance: -0.2 });  // les habitants attendent des résultats
    applyEffects(ev.effects || {});

    // Rapport mensuel
    var rows = lines.map(function (l) {
      return '<tr><td>' + l[0] + '</td><td>' + (l[1] >= 0 ? '+' : '') + fmt(l[1]) + '</td></tr>';
    }).join('');
    addLog('<b>Bilan de ' + dateLabel(S.month) + '</b> — solde ' + (net >= 0 ? '+' : '') + fmt(net) +
      '<table>' + rows + '</table>', net >= 0 ? '' : 'bad');
    if (ev.text) addLog(ev.text, ev.cls || 'event');

    if (S.treasury < 0) {
      addLog("🚨 Trésor négatif : les salaires sont payés en retard. La confiance chute.", 'bad');
      applyEffects({ confiance: -4 });
    }

    S.month++;
    S.inquiries = INQUIRIES_PER_MONTH;
    if (S.month > MANDATE_MONTHS) S.over = true;
    save();
    renderAll();
    switchTab('journal');
    if (S.over) showEnd();
    else if (ev.popup) openModal(ev.popup);
  }

  function unresolvedFlood() {
    return Object.keys(PROBLEMS).filter(function (pid) {
      return PROBLEMS[pid].flood && S.projects[pid].status !== 'done';
    });
  }
  function done(pid) { return S.projects[pid].status === 'done'; }

  function monthEvent(cm) {
    var r = Math.random();
    // Saison cyclonique : juin → novembre, pic août-octobre
    if (cm >= 6 && cm <= 11 && r < (cm >= 8 && cm <= 10 ? 0.55 : 0.35)) {
      var bad = unresolvedFlood();
      var storm = bad.length >= 2 && Math.random() < 0.3;
      if (!bad.length) {
        return { text: "🌧️ Fortes pluies sur la commune. Les ravines curées et les berges protégées ont tenu : pas d'inondation majeure. Les habitants le remarquent.",
          cls: 'good', effects: { confiance: 3, securite: 1 } };
      }
      var n = bad.length * (storm ? 1.5 : 1);
      var names = bad.map(function (pid) { return PROBLEMS[pid].title.toLowerCase(); }).join(', ');
      var cost = Math.round(120000 * n);
      var discoveredBad = bad.filter(function (pid) { return S.discovered.indexOf(pid) >= 0; }).length;
      var hint = discoveredBad < bad.length ? ' Certaines causes n\'ont pas encore été identifiées : enquêtez !' : '';
      return {
        text: (storm ? '🌀 <b>Tempête tropicale</b>' : '🌧️ <b>Pluies torrentielles</b>') + ' : inondations dans les quartiers bas. Causes aggravantes : ' + names + '. Intervention d\'urgence du Comité communal de protection civile.' + hint,
        cls: 'bad', effects: { vie: -0.6 * n, economie: -0.5 * n, securite: -0.3 * n },
        money: -cost, moneyLabel: "Dépenses d'urgence (inondations)",
        popup: storm ? '<p class="kicker">Alerte cyclonique</p><h3>🌀 Tempête tropicale sur le Sud-Est</h3><p>Les rivières sont sorties de leur lit. Les familles de la plaine basse et de Bas-Ville ont été relogées dans les écoles.</p><div class="fact"><b>Le saviez-vous ?</b> La prévention (curage, reboisement, protection des berges) coûte bien moins cher que la réponse aux catastrophes. ' + hint + '</div>' : null
      };
    }
    if (cm === 2) {
      var tour = done('p_patrimoine'), art = done('p_artisans');
      var gain = 80000 + (tour ? 70000 : 0) + (art ? 40000 : 0);
      return {
        text: '🎭 <b>Carnaval de Jacmel</b> ! Masques en papier mâché, défilés et visiteurs venus de tout le pays et de la diaspora.' +
          (tour || art ? ' Vos investissements culturels et touristiques augmentent les retombées.' : ' Avec un meilleur accueil touristique, les retombées pourraient être plus fortes.'),
        cls: 'good', effects: { economie: 2 + (tour ? 1 : 0), confiance: 1 }, money: gain, moneyLabel: 'Retombées du carnaval (taxes, places)'
      };
    }
    if (cm === 10) {
      var ok = done('p_lycee');
      return { text: '🎒 Rentrée scolaire. ' + (ok ? 'Le lycée accueille ses élèves dans de bonnes conditions sanitaires.' : 'Les familles s\'endettent pour les frais scolaires, et certaines écoles manquent d\'eau et de toilettes.'),
        effects: ok ? { capital: 1 } : { capital: -1 } };
    }
    if (r < 0.12) {
      var solar = done('p_hopital');
      return { text: '⛽ <b>Pénurie de carburant</b> : le transport ralentit, les générateurs s\'arrêtent.' + (solar ? ' Grâce au solaire, l\'hôpital continue de fonctionner.' : ' L\'hôpital fonctionne au ralenti.'),
        effects: solar ? { economie: -2 } : { economie: -2, vie: -1 } };
    }
    if (r < 0.22) {
      return { text: '🚧 La route nationale vers Port-au-Prince est perturbée par l\'insécurité. Les produits importés arrivent moins vite et plus cher au marché.',
        effects: { economie: -2, securite: -1 } };
    }
    if (cm === 12 || cm === 7) {
      return { text: '✈️ Période de vacances : des membres de la diaspora rendent visite à leur famille et regardent ce qui a changé dans la commune.',
        effects: { economie: 1, confiance: S.discovered.length && Object.keys(S.projects).some(done) ? 1 : -1 } };
    }
    return { text: null };
  }

  // =====================================================================
  // 6. INTERFACE
  // =====================================================================

  function renderAll() {
    renderTop();
    renderMeters();
    renderFinance();
    renderCarnet();
    renderChantiers();
    renderJournal();
  }

  function renderTop() {
    $('#date').textContent = dateLabel(Math.min(S.month, MANDATE_MONTHS)) + (S.over ? ' (fin)' : '');
    var t = $('#treasury');
    t.textContent = fmt(S.treasury);
    t.style.color = S.treasury < 300000 ? '#ffd0d6' : '';
    $('#debt').textContent = remainingDebt() ? fmt(remainingDebt()) : '—';
    var ph = $('#phase');
    ph.textContent = phaseIsAction() ? 'Action' : 'Enquête ' + S.discovered.length + '/' + PROBLEMS_TO_UNLOCK;
    ph.className = 'phase' + (phaseIsAction() ? ' action' : '');
    $('#inquiries').textContent = S.inquiries + ' / ' + INQUIRIES_PER_MONTH;
    $('#btn-month').textContent = S.over ? 'Bilan du mandat' : 'Fin du mois ▸';
    $('#badge-carnet').textContent = S.discovered.length;
    var left = Object.keys(PLACES).filter(function (id) { return !S.investigated[id]; }).length;
    $('#map-hint').innerHTML = left ? 'Cliquez sur les lieux marqués <b>?</b> pour enquêter (' + left + ' restants) — dézoomez pour voir les sections rurales.' : 'Tous les lieux ont été visités.';
  }

  function renderMeters() {
    $('#meters').innerHTML = INDICATORS.map(function (i) {
      var v = S.ind[i.k], d = Math.round((v - S.prev[i.k]) * 10) / 10;
      var delta = d ? '<span class="delta ' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲' : '▼') + Math.abs(d) + '</span>' : '';
      return '<div class="meter"><div class="meter-head"><span>' + i.label + '</span><span><span class="val">' + Math.round(v) + '</span>' + delta + '</span></div>' +
        '<div class="bar"><i style="width:' + v + '%;background:' + i.color + '"></i></div></div>';
    }).join('');
  }

  function renderFinance() {
    var parts = [];
    if (S.loans.length) parts.push('Prêts : ' + S.loans.length + ' en cours, ' + fmt(debtService()) + '/mois');
    if (S.pendingLoan) parts.push('Prêt de ' + fmt(S.pendingLoan) + ' en attente');
    if (S.campaign) parts.push('Appel diaspora en cours');
    var kb = 2 - (S.month - S.lastKonbit);
    if (kb > 0) parts.push('Prochain konbit possible dans ' + kb + ' mois');
    $('#finance-status').innerHTML = parts.join('<br>');
    $('#lever-diaspora').disabled = !!S.campaign || S.over;
    $('#lever-loan').disabled = S.over;
    $('#lever-konbit').disabled = S.over;
  }

  function sevTag(sev) {
    return '<span class="tag sev' + sev + '">' + ['', 'Gravité faible', 'Gravité moyenne', 'Gravité forte'][sev] + '</span>';
  }

  function renderCarnet() {
    var el = $('#tab-carnet');
    if (!S.discovered.length) {
      el.innerHTML = '<div class="empty">📓 Votre carnet est vide.<br><br>Parcourez la commune : cliquez sur les lieux marqués <b>?</b> sur la carte pour enquêter auprès des habitants et des services.<br><br>Découvrez <b>' + PROBLEMS_TO_UNLOCK + ' problèmes</b> pour pouvoir lancer vos premiers chantiers.</div>';
      return;
    }
    el.innerHTML = S.discovered.map(function (pid) {
      var p = PROBLEMS[pid], st = S.projects[pid], place = PLACES[p.where];
      var status = st.status === 'done' ? '<span class="tag sev1">Résolu</span>' : st.status === 'running' ? '<span class="tag fund">Chantier en cours</span>' : '';
      return '<div class="entry ' + p.layer + (st.status === 'done' ? ' done' : '') + '">' +
        '<h4>' + p.title + '</h4><div class="where">📍 ' + place.name + ' · ' + LAYER_NAMES[p.layer] + '</div>' +
        '<div class="tags">' + sevTag(p.sev) + status + '</div>' +
        '<p>' + p.text + '</p>' +
        '<div class="row"><button class="btn" data-fly="' + p.where + '">Voir sur la carte</button>' +
        (st.status === 'none' ? '<button class="btn solid" data-goto="chantiers">Chantier possible →</button>' : '') + '</div></div>';
    }).join('');
  }

  function renderChantiers() {
    var el = $('#tab-chantiers');
    if (!S.discovered.length) {
      el.innerHTML = '<div class="empty">🏗️ Aucun chantier identifié pour l\'instant.<br>Enquêtez d\'abord sur le terrain.</div>';
      return;
    }
    var head = phaseIsAction() ? '' : '<div class="empty" style="padding:8px">🔒 Encore ' + (PROBLEMS_TO_UNLOCK - S.discovered.length) + ' problème(s) à découvrir avant de lancer des chantiers.</div>';
    var order = { running: 0, none: 1, done: 2 };
    var list = S.discovered.slice().sort(function (a, b) { return order[S.projects[a].status] - order[S.projects[b].status]; });
    el.innerHTML = head + list.map(function (pid) {
      var p = PROBLEMS[pid], pr = p.project, st = S.projects[pid];
      var tags = '<span class="tag">' + fmt(pr.cost) + '</span><span class="tag">' + pr.months + ' mois</span>';
      if (pr.konbit) tags += '<span class="tag sev1">Konbit possible</span>';
      if (st.fund > 0) tags += '<span class="tag fund">Diaspora : ' + fmt(st.fund) + '</span>';
      if (S.campaign && S.campaign.pid === pid) tags += '<span class="tag fund">Appel en cours…</span>';
      var body = '<p class="effects">' + effectsHTML(pr.effects, pr.rev, pr.upkeep) + '</p>';
      if (st.status === 'running') {
        var total = st.konbit ? Math.max(1, pr.months - 1) : pr.months;
        var pct = Math.round((1 - st.monthsLeft / total) * 100);
        body += '<div class="progress"><i style="width:' + pct + '%"></i></div><div class="small muted">' +
          (st.konbit ? '🤝 En konbit · ' : '') + 'Encore ' + st.monthsLeft + ' mois</div>';
      } else if (st.status === 'done') {
        body += '<div class="small" style="color:var(--ok)">✅ Terminé</div>';
      } else {
        var r1 = canLaunch(pid, false), r2 = pr.konbit ? canLaunch(pid, true) : 'x';
        var need = Math.max(0, pr.cost - st.fund);
        body += '<div class="row">' +
          '<button class="btn solid" data-launch="' + pid + '" ' + (r1 ? 'disabled title="' + r1 + '"' : '') + '>Lancer (' + fmt(need) + ')</button>' +
          (pr.konbit ? '<button class="btn konbit" data-konbit="' + pid + '" ' + (r2 ? 'disabled title="' + r2 + '"' : '') + '>🤝 En konbit (' + fmt(Math.max(0, launchCost(pid, true) - st.fund)) + ')</button>' : '') +
          '</div>' + (r1 && phaseIsAction() ? '<div class="small muted">' + r1 + '</div>' : '');
      }
      return '<div class="entry ' + p.layer + (st.status === 'done' ? ' done' : '') + '"><h4>' + pr.name + '</h4>' +
        '<div class="where">📍 ' + PLACES[p.where].name + '</div><div class="tags">' + tags + '</div>' + body + '</div>';
    }).join('');
  }

  function renderJournal() {
    var el = $('#tab-journal');
    if (!S.log.length) { el.innerHTML = '<div class="empty">Le journal de la mairie est vide.</div>'; return; }
    el.innerHTML = S.log.map(function (l) {
      return '<div class="log ' + l.cls + '"><div class="when">' + dateLabel(Math.min(l.m, MANDATE_MONTHS)) + '</div>' + l.html + '</div>';
    }).join('');
  }

  function renderLegend() {
    var items = [];
    if (S.layers.eau) items.push(['#1f78d1', 'Rivières'], ['#4aa3e8', 'Ravines'], ['rgba(31,120,209,.4)', 'Zones inondables']);
    if (S.layers.energie) items.push(['#ffd34d', 'Desserte EDH intermittente'], ['#999', 'Hors réseau'], ['#e0a100', 'Lignes électriques']);
    if (S.layers.eco) items.push(['#2e9b55', 'Pôles et flux économiques'], ['#7cb342', 'Produits agricoles'], ['#d35400', 'Visiteurs']);
    $('#legend').innerHTML = items.map(function (i) { return '<div><i style="background:' + i[0] + '"></i>' + i[1] + '</div>'; }).join('');
  }

  function switchTab(name) {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.tab === name); });
    document.querySelectorAll('.tab-body').forEach(function (b) { b.classList.toggle('active', b.id === 'tab-' + name); });
  }

  // ---- Modales ----
  function openModal(html) {
    $('#modal-content').innerHTML = html;
    $('#modal').classList.remove('hidden');
  }
  function closeModal() { $('#modal').classList.add('hidden'); }

  function openPlace(id) {
    var p = PLACES[id], pid = problemAt(id), inv = S.investigated[id];
    var html = '<p class="kicker">' + (p.zone ? 'Zone' : 'Lieu') + ' · Compétence : ' + (p.competence || '—') + '</p>' +
      '<h3>' + (GLYPH[p.kind] || '📍') + ' ' + p.name + '</h3>' +
      '<p>' + (p.desc || '') + '</p>' +
      (p.approx ? '<p class="small muted">Position approximative.</p>' : '');
    if (!inv) {
      html += '<div class="row"><button class="btn solid" data-investigate="' + id + '" ' + (S.inquiries <= 0 || S.over ? 'disabled' : '') + '>🔎 Enquêter (1 jour d\'enquête)</button>' +
        '<span class="small muted" style="align-self:center">' + S.inquiries + ' jour(s) restant(s) ce mois-ci</span></div>';
    } else if (pid) {
      var pr = PROBLEMS[pid], st = S.projects[pid];
      html += '<div class="problem-box"><b>' + pr.title + '</b><p>' + pr.text + '</p><p><i>' + pr.voice + '</i></p></div>' +
        '<div class="fact"><b>Le saviez-vous ?</b> ' + pr.fact + '</div>' +
        '<p class="small"><b>Chantier possible :</b> ' + pr.project.name + ' — ' + fmt(pr.project.cost) + ', ' + pr.project.months + ' mois' + (pr.project.konbit ? ', konbit possible' : '') + '.</p>' +
        '<p class="effects">' + effectsHTML(pr.project.effects, pr.project.rev, pr.project.upkeep) + '</p>' +
        '<div class="row">' + (st.status === 'none' ? '<button class="btn solid" data-goto="chantiers">Voir les chantiers</button>' :
          st.status === 'running' ? '<span class="tag fund">Chantier en cours — encore ' + st.monthsLeft + ' mois</span>' : '<span class="tag sev1">✅ Problème résolu</span>') + '</div>';
    } else {
      html += '<div class="ok-box">Votre enquête ne révèle pas de problème urgent ici.</div>' +
        (CLEAR_INFO[id] ? '<div class="fact"><b>Le saviez-vous ?</b> ' + CLEAR_INFO[id] + '</div>' : '');
    }
    openModal(html);
  }

  function openLoan() {
    var opts = [1000000, 2500000, 5000000].map(function (a) {
      var pay = loanPayment(a), ok = debtService() + pay <= baseRevenue() * 0.35;
      return '<button class="choice" data-loan="' + a + '" ' + (S.pendingLoan ? 'disabled' : '') + '><b>' + fmt(a) + '</b>' +
        '<small>' + LOAN_MONTHS + ' mensualités de ' + fmt(pay) + ' · coût total des intérêts : ' + fmt(pay * LOAN_MONTHS - a) +
        (ok ? '' : ' · ⚠️ risque de refus de la tutelle') + '</small></button>';
    }).join('');
    openModal('<p class="kicker">Levier de financement</p><h3>🏦 Prêt bancaire</h3>' +
      '<p>Une banque commerciale peut avancer des fonds à la commune, à un taux d\'environ <b>1,5 % par mois (≈18 %/an)</b>, remboursable sur 12 mois. Les fonds arrivent le mois suivant, après l\'avis de la tutelle.</p>' +
      '<div class="fact"><b>Le saviez-vous ?</b> Une commune ne peut pas s\'endetter librement : l\'emprunt suppose l\'accord du <b>Ministère de l\'Intérieur et des Collectivités Territoriales (MICT)</b>. Ici, la tutelle refuse si les remboursements dépassent 35 % des recettes ordinaires (' + fmt(baseRevenue() * 0.35) + '/mois).</div>' +
      '<table class="kv"><tr><td>Remboursements actuels</td><td>' + fmt(debtService()) + '/mois</td></tr><tr><td>Dette restante</td><td>' + fmt(remainingDebt()) + '</td></tr></table>' +
      opts);
  }

  function openDiaspora() {
    var cands = S.discovered.filter(function (pid) { return S.projects[pid].status === 'none' && !S.projects[pid].fund; });
    var rate = diasporaRate();
    var list = cands.length ? cands.map(function (pid) {
      var pr = PROBLEMS[pid].project;
      return '<button class="choice" data-campaign="' + pid + '"><b>' + pr.name + '</b><small>Coût ' + fmt(pr.cost) +
        ' · collecte estimée ≈ ' + fmt(pr.cost * rate * 0.85) + ' – ' + fmt(pr.cost * rate * 1.1) + '</small></button>';
    }).join('') : '<div class="empty">Aucun chantier éligible. Découvrez des problèmes sur le terrain : la diaspora finance des projets <b>précis</b>, pas un budget général.</div>';
    openModal('<p class="kicker">Levier de financement</p><h3>🌎 Appel transparent à la Diaspora</h3>' +
      '<p>La mairie publie le budget détaillé d\'un chantier et invite les Jacméliens de l\'extérieur (Montréal, Miami, New York, Paris…) à contribuer. Les fonds sont <b>affectés</b> à ce chantier uniquement.</p>' +
      '<table class="kv"><tr><td>Frais de campagne (publication, transferts)</td><td>' + fmt(CAMPAIGN_FEE) + '</td></tr>' +
      '<tr><td>Part du coût couverte (selon la confiance)</td><td>≈ ' + Math.round(rate * 100) + ' %</td></tr></table>' +
      '<div class="fact"><b>Le saviez-vous ?</b> Les transferts de la diaspora pèsent environ un cinquième du PIB d\'Haïti. La transparence (budget publié, photos du chantier, comptes rendus) est la clé de la confiance — et des fonds reçus mais non utilisés l\'abîment vite.</div>' +
      list);
  }

  function openKonbit() {
    var cands = S.discovered.filter(function (pid) { return PROBLEMS[pid].project.konbit && S.projects[pid].status === 'none'; });
    var list = cands.length ? cands.map(function (pid) {
      var pr = PROBLEMS[pid].project, reason = canLaunch(pid, true);
      return '<button class="choice" data-konbit="' + pid + '" ' + (reason ? 'disabled' : '') + '><b>' + pr.name + '</b><small>' +
        fmt(Math.max(0, launchCost(pid, true) - S.projects[pid].fund)) + ' au lieu de ' + fmt(pr.cost) + ' · ' + Math.max(1, pr.months - 1) + ' mois' +
        (reason ? ' · ' + reason : '') + '</small></button>';
    }).join('') : '<div class="empty">Aucun chantier adapté au konbit dans votre carnet. Les chantiers à forte main-d\'œuvre (curage, reboisement, assainissement, petits bâtiments) s\'y prêtent.</div>';
    openModal('<p class="kicker">Levier de financement</p><h3>🤝 Konbit citoyen</h3>' +
      '<p>Le <b>konbit</b> est une tradition paysanne haïtienne de travail collectif : voisins et familles unissent leurs bras pour un chantier, et l\'hôte offre le repas, souvent au son des tambours. Appliqué à un chantier communal, il réduit les coûts de <b>40 %</b> et la durée d\'un mois.</p>' +
      '<table class="kv"><tr><td>Confiance requise</td><td>40 (actuelle : ' + Math.round(S.ind.confiance) + ')</td></tr><tr><td>Fréquence</td><td>1 konbit tous les 2 mois</td></tr><tr><td>Repas et outils fournis par la mairie</td><td>+4 % du coût</td></tr></table>' +
      '<div class="fact"><b>Le saviez-vous ?</b> Le konbit ne remplace pas les engins ni les ingénieurs : on ne cure pas une grande rivière à la pelle. Il convient aux travaux à forte main-d\'œuvre, organisés avec les comités de quartier et les CASEC.</div>' +
      list);
  }

  function showIntro() {
    openModal('<p class="kicker">Prise de fonctions — ' + dateLabel(1) + '</p><h3>Bienvenue, Madame / Monsieur le Maire</h3>' +
      '<p>Vous venez de prendre la tête de la commune de <b>Jacmel</b>, chef-lieu du département du Sud-Est : une ville de patrimoine et de carnaval, ouverte sur la mer, entourée de mornes agricoles.</p>' +
      '<p><b>1. Enquêtez.</b> Les lieux marqués <b>?</b> cachent peut-être des problèmes. Vous disposez de ' + INQUIRIES_PER_MONTH + ' jours d\'enquête par mois. Chaque découverte rejoint votre <b>Carnet du Maire</b>.</p>' +
      '<p><b>2. Agissez.</b> Après ' + PROBLEMS_TO_UNLOCK + ' découvertes, lancez des chantiers. Le trésor est maigre : mobilisez le <b>prêt bancaire</b>, l\'<b>appel transparent à la diaspora</b> ou le <b>konbit citoyen</b>.</p>' +
      '<p><b>3. Anticipez.</b> La saison cyclonique (juin–novembre) frappe les quartiers mal protégés. Activez le calque 💧 pour voir les risques.</p>' +
      '<div class="fact"><b>Le saviez-vous ?</b> La mairie ne fait pas tout : santé (MSPP), écoles (MENFP), eau (DINEPA), électricité (EDH), port (APN)… Un bon maire sait coordonner, plaider et cofinancer.</div>' +
      '<div class="row"><button class="btn solid" data-close="1">Commencer le mandat</button></div>');
  }

  function showEnd() {
    var avg = INDICATORS.reduce(function (a, i) { return a + S.ind[i.k]; }, 0) / INDICATORS.length;
    var solved = Object.keys(S.projects).filter(done).length;
    var verdict = avg >= 60 ? 'Un mandat remarquable : la commune a changé de visage.' :
      avg >= 45 ? 'Un mandat solide : des progrès visibles, même si beaucoup reste à faire.' :
        'Un mandat difficile : les contraintes ont pesé lourd. Que feriez-vous autrement ?';
    openModal('<p class="kicker">Fin du prototype — ' + MANDATE_MONTHS + ' mois</p><h3>Bilan de votre mandat</h3>' +
      '<table class="kv">' + INDICATORS.map(function (i) { return '<tr><td>' + i.label + '</td><td>' + Math.round(S.ind[i.k]) + ' / 100</td></tr>'; }).join('') +
      '<tr><td>Problèmes découverts</td><td>' + S.discovered.length + ' / ' + Object.keys(PROBLEMS).length + '</td></tr>' +
      '<tr><td>Chantiers réalisés</td><td>' + solved + '</td></tr><tr><td>Trésor final</td><td>' + fmt(S.treasury) + '</td></tr>' +
      '<tr><td>Dette restante</td><td>' + fmt(remainingDebt()) + '</td></tr></table>' +
      '<p><b>' + verdict + '</b></p>' +
      '<div class="fact"><b>À retenir :</b> enquêter avant d\'agir, prévenir plutôt que réparer, rendre des comptes pour mériter la confiance, et coordonner avec l\'État et les habitants.</div>' +
      '<div class="row"><button class="btn solid" data-newgame="1">Nouveau mandat</button><button class="btn" data-close="1">Revoir la carte</button></div>');
  }

  function bindUI() {
    $('#btn-month').addEventListener('click', endMonth);
    $('#btn-help').addEventListener('click', showIntro);
    $('#btn-new').addEventListener('click', function () {
      openModal('<h3>Recommencer ?</h3><p>La partie en cours sera effacée.</p><div class="row"><button class="btn solid" data-newgame="1">Oui, nouveau mandat</button><button class="btn" data-close="1">Annuler</button></div>');
    });
    $('#lever-loan').addEventListener('click', openLoan);
    $('#lever-diaspora').addEventListener('click', openDiaspora);
    $('#lever-konbit').addEventListener('click', openKonbit);
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { switchTab(t.dataset.tab); });
    });
    document.querySelectorAll('input[data-layer]').forEach(function (cb) {
      cb.addEventListener('change', function () { S.layers[cb.dataset.layer] = cb.checked; syncLayers(); save(); });
    });
    $('#toggle-anim').addEventListener('change', function (e) {
      Anim.enabled = e.target.checked;
      if (Anim.canvas) Anim.canvas.style.display = Anim.enabled ? '' : 'none';
    });
    $('#modal').addEventListener('click', function (e) { if (e.target.id === 'modal') closeModal(); });
    document.querySelector('.modal-close').addEventListener('click', closeModal);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

    // Délégation d'événements pour tous les boutons générés (modales et panneaux)
    document.body.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || b.disabled) return;
      var d = b.dataset;
      if (d.investigate) investigate(d.investigate);
      else if (d.launch) launchProject(d.launch, false);
      else if (d.konbit) launchProject(d.konbit, true);
      else if (d.loan) requestLoan(+d.loan);
      else if (d.campaign) startCampaign(d.campaign);
      else if (d.goto) { closeModal(); switchTab(d.goto); }
      else if (d.fly) { var p = PLACES[d.fly]; map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 15), { duration: 0.6 }); }
      else if (d.close) closeModal();
      else if (d.newgame) { S = newState(); save(); Object.keys(markers).forEach(refreshMarker); syncLayers(); renderAll(); closeModal(); showIntro(); }
    });
  }

  // =====================================================================
  // Démarrage
  // =====================================================================

  function start() {
    loadData().then(function (data) {
      DATA = data;
      indexPlaces();
      var saved = load();
      S = saved || newState();
      buildMap();
      initAnim();
      bindUI();
      renderAll();
      if (!saved) {
        addLog('🏛️ Prise de fonctions à l\'Hôtel de ville de Jacmel. Trésor disponible : ' + fmt(S.treasury) + '.', '');
        renderJournal();
        showIntro();
      }
    }).catch(function (err) {
      document.getElementById('map').innerHTML = '<div style="padding:30px">Impossible de charger les données de la commune (' + err.message +
        ').<br>Lancez un serveur local : <code>python3 -m http.server 8000</code> puis ouvrez http://localhost:8000</div>';
    });
  }

  // Exposé pour le débogage et les tests automatisés
  window.JacmelGame = { state: function () { return S; }, endMonth: function () { endMonth(); }, investigate: function (id) { investigate(id); }, problems: PROBLEMS };

  start();
})();
