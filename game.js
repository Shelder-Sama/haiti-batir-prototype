/* Jacmel : Bâtir ensemble — prototype jouable.
 * JS vanilla. Rendu : vue 3D isométrique (view3d.js, Three.js) ou carte 2D de repli
 * (view2d.js, Leaflet + Canvas 2D). Voir CLAUDE.md pour les règles du projet.
 *
 * Organisation du fichier :
 *   1. Contenu de jeu (indicateurs, problèmes cachés, informations, événements)
 *   2. État et sauvegarde
 *   3. Données et choix de la vue (3D ou 2D), marqueurs, calques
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
  // 1 bis. VOIX DES CITOYENS ET DILEMMES
  // Paroles d'habitants (génériques, aucune personne réelle). Créole avec
  // traduction "fr". Ton : critique, éloge ou demande — jamais moqueur.
  // =====================================================================

  // Demande d'habitants tant qu'un problème n'est pas réglé (même caché : c'est un indice).
  var DEMANDS = {
    p_marche: { who: 'une marchande du Marché de fer', t: 'Lè lapli tonbe, nou vann pye nan labou.', fr: 'Quand il pleut, on vend les pieds dans la boue.' },
    p_embouchure: { who: 'un agriculteur de la plaine', t: 'Les berges reculent chaque année. À la prochaine crue, mon jardin partira avec la rivière.' },
    p_basville: { who: 'un habitant de Bas-Ville', t: 'La ravine est pleine de fatras. À la prochaine averse, l’eau entrera encore chez nous.' },
    p_mornes: { who: 'un membre du CASEC', t: 'Sans arbres, les mornes descendent dans la rivière. Il faut aider les planteurs, pas seulement leur interdire de couper.' },
    p_hopital: { who: 'une sage-femme de l’hôpital', t: 'On accouche encore à la lumière du téléphone quand le générateur s’arrête.' },
    p_edh: { who: 'un commerçant du centre', t: 'Le soir, les rues sont noires. Les clients rentrent tôt, alors on ferme tôt.' },
    p_dinepa: { who: 'un père de famille', t: 'On achète l’eau du camion alors que les tuyaux fuient dans la rue.' },
    p_lycee: { who: 'une élève du lycée', t: 'Pa gen twalèt, nou oblije tounen lakay.', fr: 'Il n’y a pas de toilettes, on est obligées de rentrer à la maison.' },
    p_gare: { who: 'un chauffeur de tap-tap', t: 'Donnez-nous un endroit pour stationner et nous paierons notre place.' },
    p_fiscal: { who: 'un propriétaire du centre', t: 'Je veux bien payer la CFPB, mais je veux voir ce que la mairie en fait.' },
    p_patrimoine: { who: 'un guide de Jacmel', t: 'Les visiteurs adorent les vieilles maisons à balcons, mais personne ne leur raconte leur histoire.' },
    p_artisans: { who: 'un artisan du papier mâché', t: 'Nos masques sont admirés au carnaval, puis plus rien le reste de l’année.' },
    p_upsej: { who: 'une jeune diplômée', t: 'J’ai mon diplôme, mais pour travailler je devrai partir à Port-au-Prince ou à l’étranger.' },
    p_ecole_marbial: { who: 'un directeur d’école à Marbial', t: 'Timoun yo pa ka aprann ak vant vid.', fr: 'Les enfants ne peuvent pas apprendre le ventre vide.' },
    p_port: { who: 'un pêcheur du wharf', t: 'On décharge dans les vagues, sans quai ni glace. Une partie du poisson se perd.' },
    p_cs_marbial: { who: 'une agente de santé communautaire', t: 'Les vaccins doivent rester au froid. Sans réfrigérateur fiable, on refait le trajet à pied.' }
  };

  // Réaction quand le chantier correspondant est terminé.
  var PRAISE = {
    p_marche: { who: 'une madan sara', t: 'Mache a pwòp, kliyan yo tounen.', fr: 'Le marché est propre, les clients reviennent.' },
    p_embouchure: { who: 'une habitante de la plaine basse', t: 'Pour la première fois, la rivière est restée dans son lit pendant les grosses pluies.' },
    p_basville: { who: 'le comité de quartier de Bas-Ville', t: 'Les bacs sont là et le camion passe. Maintenant, il faut que ça dure.' },
    p_mornes: { who: 'un planteur des mornes', t: 'Les rampes retiennent la terre, et les jeunes arbres fruitiers ont pris.' },
    p_hopital: { who: 'une infirmière', t: 'Kouran an pa koupe ankò nan matènite a.', fr: 'Le courant ne coupe plus à la maternité.' },
    p_edh: { who: 'une étudiante', t: 'Avec les lampadaires, on rentre du cours du soir sans avoir peur.' },
    p_dinepa: { who: 'une mère de famille', t: 'Le kiosque est à deux rues, et le seau coûte moins cher qu’avant.' },
    p_lycee: { who: 'un professeur du lycée', t: 'Les élèves restent toute la journée maintenant. Ça se voit sur l’assiduité, surtout chez les filles.' },
    p_gare: { who: 'un chauffeur de tap-tap', t: 'Gen plas pou nou kounye a, lari a respire.', fr: 'On a une place maintenant, la rue respire.' },
    p_fiscal: { who: 'un commerçant', t: 'Les reçus sont clairs et le budget est affiché. Ça donne envie de payer.' },
    p_patrimoine: { who: 'un guide', t: 'Avec les panneaux et le point d’accueil, des visiteurs restent une nuit de plus.' },
    p_artisans: { who: 'une artisane', t: 'La vitrine vend toute l’année, même loin du carnaval.' },
    p_upsej: { who: 'un stagiaire à la mairie', t: 'Je fais mon stage au service technique. J’apprends, et je reste à Jacmel.' },
    p_ecole_marbial: { who: 'une mère à Marbial', t: 'La cantine achète aux planteurs du coin : les enfants mangent et nous vendons.' },
    p_port: { who: 'un pêcheur', t: 'Avec l’aire de débarquement, le poisson arrive frais au marché.' },
    p_cs_marbial: { who: 'une agente de santé', t: 'Le réfrigérateur solaire tient. On vaccine à Marbial même.' }
  };

  // Ce qui empêche, dans la réalité, de régler chaque problème (bilan de fin de mandat).
  var WHY = {
    p_marche: 'la collecte des déchets demande un budget récurrent (camions, agents) que les droits de place seuls ne couvrent pas',
    p_embouchure: 'un curage durable demande des engins, des ingénieurs et l’appui de l’État, au-delà des moyens d’une commune',
    p_basville: 'tant que la collecte des déchets reste irrégulière, les ravines se rebouchent',
    p_mornes: 'le reboisement prend des années et suppose d’offrir d’autres revenus aux familles qui vivent du charbon de bois',
    p_hopital: 'l’hôpital relève du MSPP : la commune peut appuyer, pas décider seule',
    p_edh: 'le réseau électrique relève de l’EDH ; la commune n’agit que sur l’éclairage public',
    p_dinepa: 'le réseau d’eau relève de la DINEPA ; la commune coordonne et plaide',
    p_lycee: 'les écoles publiques relèvent du MENFP ; la commune ne peut qu’appuyer',
    p_gare: 'une gare suppose un terrain, des travaux et un accord avec les syndicats de chauffeurs',
    p_fiscal: 'sans registre à jour, une partie de la CFPB (perçue par la DGI) n’est jamais collectée',
    p_patrimoine: 'le patrimoine demande des savoir-faire et des financements spécialisés',
    p_artisans: 'les artisans ont besoin de débouchés toute l’année, pas seulement au carnaval',
    p_upsej: 'les emplois qualifiés dépendent de l’économie de toute la région',
    p_ecole_marbial: 'les cantines dépendent de programmes nationaux et de partenaires aux financements irréguliers',
    p_port: 'le port relève de l’APN ; la commune n’aménage que ses abords',
    p_cs_marbial: 'le centre de santé relève du MSPP, et son accès dépend des routes rurales'
  };

  // Humeur générale (choisie selon la confiance et la situation).
  var MOOD = {
    low: [
      { who: 'un chauffeur de moto-taxi', t: 'Meri a pale anpil, men nou pa wè anyen.', fr: 'Le maire parle beaucoup, mais on ne voit rien.' },
      { who: 'une marchande', t: 'On paie nos droits de place. Et après ?' },
      { who: 'un jeune du quartier', t: 'Tout moun pwomèt, pèsonn pa fè.', fr: 'Tout le monde promet, personne ne fait.' }
    ],
    mid: [
      { who: 'un instituteur', t: 'Il y a du mouvement à la mairie. On attend de voir les résultats.' },
      { who: 'une couturière', t: 'Ce n’est pas facile pour la mairie avec si peu d’argent. Mais il faut choisir les bonnes priorités.' },
      { who: 'un retraité', t: 'On verra à la saison des pluies si les choses ont vraiment changé.' }
    ],
    high: [
      { who: 'une marchande', t: 'Meri a vin wè nou, li koute nou.', fr: 'Le maire est venu nous voir, il nous a écoutés.' },
      { who: 'un Jacmélien de Montréal', t: 'Budget publié, photos du chantier : enfin de la transparence.' },
      { who: 'une enseignante', t: 'On ne règle pas tout, mais on sait ce que fait la mairie et pourquoi.' }
    ],
    broke: [{ who: 'un agent de voirie de la mairie', t: 'Nou pa touche depi de mwa.', fr: 'Nous ne sommes pas payés depuis deux mois.' }],
    flood: [{ who: 'une habitante de la plaine basse', t: 'Dlo a monte nan kay la ankò. Nou pèdi matla ak liv timoun yo.', fr: 'L’eau est encore montée dans la maison. Nous avons perdu les matelas et les livres des enfants.' }],
    dry: [{ who: 'un habitant de Bas-Ville', t: 'Il a plu fort et l’eau est passée. Les travaux ont servi.' }]
  };

  // Réactions aux décisions du maire.
  var REACT = {
    launch: [
      { who: 'un habitant', t: 'Un chantier qui démarre, c’est bien. On jugera à la fin.' },
      { who: 'un ingénieur à la retraite', t: 'Pensez à l’entretien : un ouvrage sans budget d’entretien ne dure pas.' }
    ],
    loan: [
      { who: 'une enseignante', t: 'Emprunter à 18 % par an, c’est cher. J’espère que ça en vaut la peine.' },
      { who: 'un commerçant', t: 'Dèt se chay. Men si travay la fèt, se pa lajan pèdi.', fr: 'La dette est un fardeau. Mais si le travail se fait, ce n’est pas de l’argent perdu.' }
    ],
    diaspora: [{ who: 'un Jacmélien de Miami', t: 'Je contribue, à condition de voir les photos et les factures du chantier.' }],
    konbit: [{ who: 'un ancien du quartier', t: 'Men anpil, chay pa lou.', fr: 'Beaucoup de mains, la charge n’est pas lourde (proverbe).' }]
  };

  // Dilemmes : une situation la plupart des mois, sans bonne réponse unique.
  // Option : label, hint, cost (HTG), fx (indicateurs), rev / upkeep (montants mensuels
  // permanents), later [{in: mois, fx, money, text, cls}], voice, req() → raison de refus,
  // run() → résultat aléatoire {text, fx, money, later, voice, cls}.
  var DILEMMAS = [
    {
      id: 'salaires', cond: function () { return S.month >= 3; },
      title: 'Les agents communaux réclament leurs arriérés',
      text: 'Le syndicat des employés de la mairie vient vous voir : une partie du personnel (voirie, marché, état civil) attend trois mois de salaire, hérités de l’administration précédente. Ils menacent de faire grève. Or cet argent devait servir à lancer un chantier promis aux habitants.',
      fact: 'Dans beaucoup de communes haïtiennes, la masse salariale absorbe l’essentiel des recettes. Quand le transfert de l’État arrive en retard, les salaires des agents municipaux sont souvent les premiers touchés.',
      opts: [
        { label: 'Payer tous les arriérés', cost: 450000, hint: 'Le personnel reprend le travail, mais le trésor fond.',
          fx: { confiance: 2, vie: 1 },
          voice: { who: 'une agente de l’état civil', t: 'Mèsi. Kounye a nou ka travay tèt poze.', fr: 'Merci. Maintenant nous pouvons travailler l’esprit tranquille.' } },
        { label: 'Payer la moitié, avec un échéancier pour le reste', cost: 225000, hint: 'Un compromis : il faudra tenir parole dans trois mois.',
          later: [{ in: 3, money: -225000, fx: { confiance: 1 }, text: 'Deuxième tranche des arriérés de salaires versée, comme promis au syndicat.' }],
          voice: { who: 'le délégué syndical', t: 'On accepte l’échéancier. Mais on comptera les jours.' } },
        { label: 'Garder l’argent pour le chantier', cost: 0, hint: 'Le chantier reste possible, mais une grève est probable.',
          fx: { confiance: -3 },
          later: [{ in: 1, fx: { vie: -2, economie: -1 }, money: -60000, cls: 'bad', text: '⚠️ Grève des agents communaux : le marché n’est plus nettoyé et la collecte des droits de place ralentit.' }],
          voice: { who: 'un balayeur de rue', t: 'Yo mande nou travay san lajan ?', fr: 'On nous demande de travailler sans être payés ?' } }
      ]
    },
    {
      id: 'ministere', cond: function () { return S.month >= 4; },
      title: 'Le MENFP propose une école… sur votre terrain',
      text: 'La direction départementale de l’Éducation (MENFP) peut financer une école fondamentale publique à Jacmel. Condition : la commune fournit le terrain et prend en charge le gardiennage et le petit entretien. Le seul terrain communal disponible était prévu pour un futur marché agricole.',
      fact: 'Les écoles publiques relèvent du MENFP. Mais un bâtiment sans budget d’entretien se dégrade vite : la question « qui paie l’entretien ? » doit être réglée avant la première pierre.',
      opts: [
        { label: 'Accepter et céder le terrain', cost: 0, upkeep: 20000, hint: 'Une école de plus, et un coût permanent pour la commune.',
          fx: { capital: 4, confiance: 1 },
          voice: { who: 'une mère de famille', t: 'Une école publique près de chez nous ! Mes enfants n’auront plus à traverser la ville.' } },
        { label: 'Négocier une convention qui partage l’entretien', cost: 0, hint: 'Plus équilibré, mais le ministère peut choisir une autre commune.',
          run: function () {
            if (Math.random() < 0.55) return { text: 'Le MENFP étudie votre proposition de convention. Réponse dans deux mois.',
              later: [{ in: 2, fx: { capital: 4, confiance: 1 }, upkeep: 8000, cls: 'good', text: '✅ Convention signée avec le MENFP : l’État assure les gros travaux, la commune le gardiennage. L’école sera construite.' }],
              voice: { who: 'un conseiller pédagogique', t: 'Une convention claire, c’est une école qui durera.' } };
            return { text: 'Le MENFP juge la convention trop lourde à négocier : l’école sera construite dans une autre commune du département.', fx: { confiance: -1 },
              voice: { who: 'un parent d’élève', t: 'On a perdu l’école pour une histoire de papiers ?' }, cls: 'bad' };
          } },
        { label: 'Refuser et garder le terrain pour le marché agricole', cost: 0, hint: 'Le terrain reste libre pour l’économie locale ; des parents seront déçus.',
          fx: { confiance: -1, economie: 1 },
          voice: { who: 'un parent d’élève', t: 'Une école refusée… Il faudra nous expliquer pourquoi.' } }
      ]
    },
    {
      id: 'cyclone', prio: true, cond: function () { var c = calMonth(S.month); return c >= 8 && c <= 10; },
      title: 'Un ouragan approche du Sud-Est',
      text: function () {
        var n = unresolvedFlood().length;
        return 'Le Centre national de météorologie annonce un ouragan qui pourrait toucher le Sud-Est d’ici 48 heures. Sa trajectoire reste incertaine. Comme président du Comité communal de protection civile, vous devez décider avec la DPC. ' +
          (n ? '<b>' + n + ' zone(s) à risque</b> ne sont pas encore protégées.' : 'Vos ouvrages de protection devraient limiter les dégâts.');
      },
      fact: 'Le maire préside le Comité communal de protection civile. Évacuer coûte cher et bouleverse la vie des familles : si l’ouragan dévie, on le reprochera. Ne pas évacuer peut coûter des vies. C’est l’un des choix les plus difficiles d’un élu local.',
      opts: [
        { label: 'Évacuation préventive des zones basses', cost: 250000, hint: 'Transport, abris dans les écoles, repas. Coûteux, et peut-être « pour rien ».',
          run: function () {
            var n = unresolvedFlood().length;
            if (Math.random() < 0.55) {
              S.stats.storms++;
              return { cls: 'good', text: '🌀 L’ouragan a frappé la côte sud. Les familles évacuées sont saines et sauves ; les dégâts matériels restent importants.',
                fx: { confiance: 4, vie: -0.5 * n, economie: -0.5 * n },
                voice: { who: 'une habitante relogée dans une école', t: 'Nou pèdi kèk bagay, men nou la, nou tout vivan.', fr: 'Nous avons perdu des affaires, mais nous sommes là, tous vivants.' } };
            }
            return { text: 'L’ouragan a dévié vers le large. Les familles rentrent chez elles ; certains trouvent que la mairie a dépensé pour rien.', fx: { confiance: -2 },
              voice: { who: 'un commerçant', t: 'Tout ce dérangement pour une pluie…' } };
          } },
        { label: 'Alerte seulement : radio, haut-parleurs, relais des CASEC', cost: 40000, hint: 'Chacun décide de partir ou non. Peu coûteux, risqué si l’ouragan frappe.',
          run: function () {
            var n = unresolvedFlood().length;
            if (Math.random() < 0.55) {
              S.stats.storms++;
              return { cls: 'bad', text: '🌀 L’ouragan a frappé. Beaucoup de familles sont parties à temps grâce à l’alerte, mais d’autres ont été surprises par la montée des eaux.',
                fx: { vie: -1 - 1.2 * n, securite: -1, economie: -0.5 * n, confiance: -1 }, money: -60000 * n,
                voice: { who: 'un pêcheur', t: 'On a entendu l’alerte à la radio, mais où aller avec les enfants ?' } };
            }
            return { text: 'L’ouragan a dévié vers le large. L’alerte a été bien relayée par les radios et les CASEC.', fx: { confiance: 1 },
              voice: { who: 'une animatrice de radio locale', t: 'L’alerte est passée partout, jusque dans les mornes.' } };
          } },
        { label: 'Attendre que la trajectoire se confirme', cost: 0, hint: 'Rien à payer aujourd’hui. Si l’ouragan frappe, il sera trop tard pour évacuer.',
          run: function () {
            var n = unresolvedFlood().length;
            if (Math.random() < 0.55) {
              S.stats.storms++;
              return { cls: 'bad', text: '🌀 L’ouragan a frappé sans évacuation préalable. Les secours ont dû intervenir dans l’urgence, de nuit.',
                fx: { vie: -2 - 2 * n, securite: -2, economie: -n, confiance: -5 }, money: -100000 * Math.max(1, n),
                voice: { who: 'une habitante de la plaine basse', t: 'Poukisa yo pa t avèti nou pi bonè ?', fr: 'Pourquoi ne nous a-t-on pas prévenus plus tôt ?' } };
            }
            return { text: 'L’ouragan a dévié vers le large. Cette fois, l’attente n’a rien coûté.',
              voice: { who: 'un membre du Comité de protection civile', t: 'On a eu de la chance. La prochaine fois, il faudra décider plus tôt.' } };
          } }
      ]
    },
    {
      id: 'marchandes', cond: function () { return S.month >= 2; },
      title: 'Les étals débordent sur la chaussée',
      text: 'Autour du Marché de fer, de plus en plus de marchandes s’installent sur la chaussée, faute de place. Les tap-taps ne passent plus, les chauffeurs protestent et les boutiquiers se plaignent. Les marchandes, elles, n’ont pas d’autre endroit pour vendre.',
      fact: 'La mairie gère les marchés publics et y perçoit les droits de place. Les associations de marchandes sont des interlocutrices organisées : un déplacement imposé sans solution se termine souvent par un retour… au même endroit.',
      opts: [
        { label: 'Dégager la chaussée avec la police municipale', cost: 0, hint: 'La circulation reprend, au prix de la colère des marchandes.',
          fx: { economie: -2, confiance: -4, securite: 1 },
          voice: { who: 'une marchande', t: 'Yo kraze tab mwen. Ki kote pou m vann kounye a ?', fr: 'Ils ont cassé ma table. Où vais-je vendre maintenant ?' } },
        { label: 'Négocier un nouvel espace avec l’association des marchandes', cost: 150000, hint: 'Plus lent et plus cher, mais durable.',
          fx: { confiance: 2 },
          later: [{ in: 2, fx: { economie: 2, securite: 1 }, cls: 'good', text: 'Le nouvel espace de vente est aménagé avec l’association des marchandes : la chaussée se libère.' }],
          voice: { who: 'la présidente de l’association des marchandes', t: 'Pour une fois, on nous a demandé notre avis.' } },
        { label: 'Tolérer pour l’instant', cost: 0, hint: 'Aucun conflit aujourd’hui ; le problème grossit.',
          fx: { economie: 1, securite: -1 },
          later: [{ in: 2, fx: { vie: -1, confiance: -1 }, cls: 'bad', text: 'Les embouteillages autour du marché empirent ; un accident blesse un motard.' }],
          voice: { who: 'un chauffeur de tap-tap', t: 'Il faut une heure pour traverser le marché !' } }
      ]
    },
    {
      id: 'donateur', cond: function () { return S.month >= 5; },
      title: 'Une association de la diaspora veut offrir une fontaine',
      text: 'Une association de Jacméliens de New York offre 500 000 HTG pour une fontaine monumentale sur une place du centre, avec une plaque à son nom. Vos services techniques auraient préféré cet argent pour le drainage des quartiers bas, moins visible.',
      fact: 'De nombreuses associations de la diaspora soutiennent leur ville d’origine (écoles, dispensaires, fêtes patronales). Un accord écrit sur l’usage des fonds et des comptes rendus réguliers protègent les deux parties.',
      opts: [
        { label: 'Accepter la fontaine', cost: 0, upkeep: 5000, hint: 'Un beau symbole, un donateur fier… et un entretien à prévoir.',
          fx: { economie: 1, confiance: 1 },
          voice: { who: 'le président de l’association', t: 'Nous sommes fiers de laisser une trace dans notre ville natale.' } },
        { label: 'Proposer de financer plutôt le drainage', cost: 0, hint: 'Plus utile, mais l’association peut refuser.',
          run: function () {
            if (Math.random() < 0.5) {
              var target = unresolvedFlood().filter(function (pid) { return S.projects[pid].status === 'none'; })[0];
              if (target) { S.projects[target].fund += 400000; S.projects[target].fundAge = 0; }
              else S.treasury += 400000;
              return { cls: 'good', fx: { confiance: 2 },
                text: 'L’association accepte : 400 000 HTG affectés ' + (target ? 'au chantier « ' + PROBLEMS[target].project.name + ' »' : 'aux travaux de drainage') + ', avec un rapport public.',
                voice: { who: 'une membre de l’association', t: 'Moins visible qu’une fontaine, mais nos familles vivent dans ces quartiers.' } };
            }
            return { fx: { confiance: -1 }, text: 'L’association décline : « ce n’est pas le projet que nos membres ont financé ».',
              voice: { who: 'le président de l’association', t: 'Nous voulions offrir quelque chose de beau à Jacmel.' } };
          } },
        { label: 'Refuser poliment', cost: 0, hint: 'Vous gardez la maîtrise des priorités, mais vous froissez un partenaire.',
          fx: { confiance: -1 } }
      ]
    },
    {
      id: 'casec', cond: function () { return S.month >= 3; },
      title: 'La route de Marbial ou la rue du centre ?',
      text: 'Le CASEC de Marbial demande de réparer la route rurale coupée par les pluies : les planteurs n’arrivent plus à descendre leurs produits au marché. Au même moment, les commerçants du centre-ville réclament la réfection d’une rue défoncée. Vous ne pouvez financer qu’un seul chantier.',
      fact: 'Les sections communales rurales sont administrées par un <b>CASEC</b> (Conseil d’administration de la section communale) et une <b>ASEC</b> (Assemblée de la section communale), élus. Une grande partie des habitants de la commune vit hors de la ville.',
      opts: [
        { label: 'Réparer la route de Marbial', cost: 400000, hint: 'Les mornes respirent ; le centre-ville grogne.',
          fx: { economie: 2, vie: 1 },
          voice: { who: 'un membre du CASEC de Marbial', t: 'Wout la louvri, pwodwi yo ka desann.', fr: 'La route est ouverte, les produits peuvent descendre.' } },
        { label: 'Refaire la rue du centre', cost: 400000, hint: 'Visible et apprécié en ville ; les sections rurales se sentent oubliées.',
          fx: { economie: 1, confiance: 2 },
          later: [{ in: 2, fx: { confiance: -2, economie: -1 }, cls: 'bad', text: 'Des planteurs de Marbial protestent : « la commune s’arrête-t-elle aux limites de la ville ? »' }],
          voice: { who: 'un commerçant du centre', t: 'Enfin une rue praticable devant nos boutiques.' } },
        { label: 'Réparation provisoire en konbit avec le CASEC', cost: 120000, hint: 'Peu coûteux, mais la route ne tiendra pas longtemps.',
          req: function () { return S.ind.confiance < 40 ? 'Confiance trop faible pour mobiliser un konbit (40 requis)' : null; },
          fx: { economie: 1, confiance: 1 },
          later: [{ in: 4, fx: { economie: -1 }, cls: 'event', text: 'Les pluies ont de nouveau abîmé la route de Marbial réparée en konbit : il faudra un vrai chantier.' }],
          voice: { who: 'une planteuse de Marbial', t: 'Nou travay ansanm, men fòk leta vin fè l byen.', fr: 'Nous avons travaillé ensemble, mais il faudra que l’État vienne la faire correctement.' } }
      ]
    },
    {
      id: 'carnaval', prio: true, cond: function () { var c = calMonth(S.month); return c === 12 || c === 1; },
      title: 'Le comité du carnaval demande votre appui',
      text: 'Le comité du carnaval demande une contribution de la mairie pour les chars, la sonorisation et la sécurité. Le carnaval fait vivre artisans, couturières, musiciens et petits commerces. Mais chaque gourde donnée manquera ailleurs.',
      fact: 'Le carnaval de Jacmel est connu bien au-delà d’Haïti pour ses masques et costumes en papier mâché, fabriqués par des artisans locaux pendant des mois.',
      opts: [
        { label: 'Contribuer pleinement', cost: 450000, hint: 'Un grand carnaval, plus de visiteurs… et moins pour les chantiers.',
          fx: { confiance: 2 },
          laterFn: function () { return [{ in: monthsUntil(2), fx: { economie: 3 }, money: 150000, cls: 'good', text: 'Grâce à l’appui de la mairie, le carnaval attire davantage de visiteurs : retombées supplémentaires.' }]; },
          voice: { who: 'un artisan du carnaval', t: 'Kanaval la pral bèl ane sa a !', fr: 'Le carnaval sera beau cette année !' } },
        { label: 'Contribution modeste, avec des sponsors locaux', cost: 150000, hint: 'Le carnaval a lieu, plus modeste ; les entreprises locales s’affichent.',
          fx: { confiance: 1 },
          laterFn: function () { return [{ in: monthsUntil(2), fx: { economie: 1 }, text: 'Carnaval soutenu par la mairie et des entreprises locales.' }]; },
          voice: { who: 'une couturière', t: 'Ce sera plus simple cette année, mais on défilera.' } },
        { label: 'Ne rien donner cette année', cost: 0, hint: 'L’argent reste pour les chantiers ; le carnaval sera réduit.',
          fx: { confiance: -3 },
          laterFn: function () { return [{ in: monthsUntil(2), fx: { economie: -1 }, cls: 'event', text: 'Carnaval plus modeste cette année, faute de moyens.' }]; },
          voice: { who: 'un musicien', t: 'Jacmel sans carnaval, ce n’est plus Jacmel.' } }
      ]
    },
    {
      id: 'embauche', cond: function () { return S.month >= 4; },
      title: 'Des emplois à la mairie pour des proches ?',
      text: 'Des notables influents de la commune demandent que la mairie embauche quinze de leurs proches. Le chômage des jeunes est réel, et refuser vous coûtera des appuis. Mais la masse salariale dévore déjà le budget.',
      fact: 'Les comptes des communes sont contrôlés par la <b>CSCCA</b>. Une masse salariale qui gonfle laisse moins d’argent pour les services et les chantiers ; recruter sur concours pour des postes techniques renforce au contraire la mairie.',
      opts: [
        { label: 'Embaucher les quinze personnes', cost: 0, upkeep: 75000, hint: 'Des soutiens satisfaits, un coût permanent.',
          fx: { confiance: 2 },
          later: [{ in: 6, fx: { confiance: -3 }, cls: 'bad', text: 'Un contrôle relève des embauches sans fiche de poste à la mairie. La presse locale s’en empare.' }],
          voice: { who: 'un notable', t: 'Vous savez reconnaître vos amis.' } },
        { label: 'Ouvrir un concours pour quatre postes techniques', cost: 0, upkeep: 30000, rev: 25000, hint: 'Moins de postes, mais des compétences : la collecte s’améliore.',
          fx: { capital: 2, confiance: -1 },
          voice: { who: 'une jeune comptable', t: 'J’ai réussi le concours de la mairie, sans piston !' } },
        { label: 'Refuser', cost: 0, hint: 'Le budget est préservé ; vous perdez des appuis.',
          fx: { confiance: -2 },
          voice: { who: 'un notable', t: 'On se souviendra de qui nous a aidés…' } }
      ]
    },
    {
      id: 'ong', cond: function () { return S.month >= 3; },
      title: 'Une ONG veut construire des latrines, à sa façon',
      text: 'Une ONG internationale propose de construire des latrines et des points d’eau dans deux quartiers, entièrement financés et réalisés par elle, en trois mois. Elle a son propre plan et ne prévoit ni la DINEPA ni la mairie pour la gestion après son départ.',
      fact: 'La loi-cadre de 2009 confie l’eau potable et l’assainissement à la <b>DINEPA</b>. Après le séisme de 2010, beaucoup d’ouvrages construits sans plan d’entretien ni coordination avec les autorités locales ont cessé de fonctionner après la fin des projets.',
      opts: [
        { label: 'Laisser faire', cost: 0, hint: 'Rapide et gratuit ; et après le départ de l’ONG ?',
          fx: { vie: 2, confiance: -1 },
          later: [{ in: 6, fx: { vie: -2, confiance: -1 }, cls: 'bad', text: 'L’ONG est partie ; personne n’entretient ses points d’eau, deux sont déjà hors service.' }],
          voice: { who: 'un habitant', t: 'Des latrines tout de suite, c’est toujours ça. Mais qui viendra les vider ?' } },
        { label: 'Exiger une convention avec la mairie et la DINEPA', cost: 0, hint: 'Des ouvrages durables, si l’ONG accepte de prendre le temps.',
          run: function () {
            if (Math.random() < 0.7) return { text: 'L’ONG accepte de revoir son plan avec la DINEPA et un comité de quartier. Les travaux prendront plus de temps.',
              later: [{ in: 3, fx: { vie: 3, confiance: 2 }, cls: 'good', text: '✅ Les ouvrages de l’ONG sont livrés avec un comité de gestion et un plan d’entretien signé avec la DINEPA.' }],
              voice: { who: 'une technicienne de la DINEPA', t: 'Enfin un projet qui pense à l’après.' } };
            return { fx: { vie: -1 }, text: 'L’ONG juge les délais trop longs et part travailler dans une autre commune.',
              voice: { who: 'une habitante', t: 'Ils sont partis… et nous n’avons toujours pas de latrines.' } };
          } },
        { label: 'Refuser', cost: 0, hint: 'Pas d’ouvrage orphelin… mais pas d’ouvrage du tout.',
          fx: { confiance: -1 } }
      ]
    },
    {
      id: 'sable', cond: function () { return S.month >= 3 && !done('p_embouchure'); },
      title: 'Extraction de sable dans la rivière',
      text: 'Des dizaines de travailleurs extraient du sable dans le lit de la Grande Rivière de Jacmel pour les chantiers de la ville. C’est leur gagne-pain, mais les berges s’effondrent et le risque d’inondation augmente.',
      fact: 'Le sable de rivière alimente la construction et fait vivre de nombreux travailleurs, mais son extraction non encadrée fragilise les berges. L’exploitation des carrières est réglementée au niveau national (Bureau des mines et de l’énergie) ; la mairie peut prendre des arrêtés et organiser, avec les services de l’État.',
      opts: [
        { label: 'Interdire par arrêté municipal', cost: 0, hint: 'Les berges respirent ; des familles perdent leur revenu.',
          fx: { economie: -2, confiance: -3, securite: 1 },
          later: [{ in: 4, fx: { vie: 1 }, cls: 'good', text: 'Les berges se stabilisent depuis l’arrêt de l’extraction.' }],
          voice: { who: 'un extracteur de sable', t: 'Se sab la ki nouri pitit mwen.', fr: 'C’est le sable qui nourrit mes enfants.' } },
        { label: 'Encadrer : zones autorisées et comité des extracteurs', cost: 80000, rev: 15000, hint: 'Une redevance modeste, des berges mieux protégées ; il faudra contrôler.',
          fx: { confiance: 1 },
          later: [{ in: 3, fx: { vie: 1 }, cls: 'good', text: 'Les zones d’extraction balisées épargnent les berges les plus fragiles.' }],
          voice: { who: 'le porte-parole des extracteurs', t: 'Des règles claires, on peut les respecter si on nous laisse travailler.' } },
        { label: 'Laisser faire', cost: 0, hint: 'Pas de conflit ; la rivière, elle, n’attend pas.',
          fx: { economie: 1 },
          later: [{ in: 3, fx: { vie: -2, securite: -1 }, cls: 'bad', text: 'Un pan de berge s’effondre près d’un jardin de la plaine : l’extraction continue sans règle.' }] }
      ]
    },
    {
      id: 'fgdct', prio: true, cond: function () { return S.fgdctArrears > 0; },
      title: 'Le transfert de l’État n’est pas arrivé',
      text: function () {
        return 'Le transfert du FGDCT (' + fmt(S.fgdctArrears) + ') n’est pas arrivé. Les fournisseurs (carburant, matériaux) attendent d’être payés et le personnel s’inquiète pour la fin du mois.';
      },
      fact: 'Le FGDCT est alimenté par des taxes nationales et réparti entre les collectivités. Ses versements dépendent de la trésorerie de l’État central et peuvent arriver en retard, alors que la plupart des communes en dépendent fortement.',
      opts: [
        { label: 'Aller plaider à Port-au-Prince auprès du MICT', cost: 35000, hint: 'Un voyage coûteux sur une route peu sûre ; résultat incertain.',
          run: function () {
            if (Math.random() < 0.5) {
              var a = S.fgdctArrears; S.treasury += a; S.fgdctArrears = 0;
              return { cls: 'good', fx: { confiance: 1 }, text: 'Votre démarche aboutit : le MICT débloque le transfert en retard (' + fmt(a) + ').',
                voice: { who: 'un agent de la mairie', t: 'Le maire est allé chercher l’argent lui-même. Ça compte.' } };
            }
            return { text: 'On vous reçoit poliment au ministère, mais le Trésor public n’a pas encore les fonds. Le transfert arrivera « dès que possible ».' };
          } },
        { label: 'Retarder le paiement des fournisseurs', cost: 0, hint: 'Les commerçants locaux font crédit… et s’en souviendront.',
          fx: { confiance: -1, economie: -1 },
          voice: { who: 'un fournisseur de matériaux', t: 'Je fais crédit à la mairie, mais moi aussi j’ai des employés.' } },
        { label: 'Expliquer publiquement la situation (radio, affichage)', cost: 5000, hint: 'La transparence ne paie pas les factures, mais elle évite les rumeurs.',
          fx: { confiance: 1 },
          voice: { who: 'une auditrice de radio', t: 'Au moins, on sait pourquoi ça bloque.' } }
      ]
    },
    {
      id: 'dechets', cond: function () { return S.month >= 2; },
      title: 'Le camion de ramassage est en panne',
      text: 'Le seul camion de ramassage des ordures de la mairie est en panne. Les déchets s’accumulent dans les rues et finiront dans les ravines à la première pluie.',
      fact: 'La gestion des déchets solides est l’une des tâches les plus visibles des mairies. Les déchets jetés dans les ravines bouchent l’écoulement et aggravent les inondations.',
      opts: [
        { label: 'Réparer le vieux camion', cost: 180000, hint: 'Efficace tout de suite ; le camion est vieux.',
          fx: { vie: 1 },
          later: [{ in: 8, fx: { vie: -1 }, money: -60000, cls: 'event', text: 'Nouvelle panne du vieux camion de ramassage : réparation d’urgence.' }],
          voice: { who: 'un chauffeur de la voirie', t: 'Il roule, mais il faudra un jour un vrai camion.' } },
        { label: 'Louer des camions à une entreprise privée (6 mois)', cost: 0, hint: '40 000 HTG par mois pendant six mois ; un service régulier.',
          fx: { vie: 2 },
          laterFn: function () { var l = []; for (var i = 1; i <= 6; i++) l.push({ in: i, money: -40000 }); return l; },
          voice: { who: 'une habitante', t: 'Le camion passe deux fois par semaine, à heure fixe. On sort les poubelles au bon moment.' } },
        { label: 'Journées de propreté avec les comités de quartier', cost: 30000, hint: 'Mobilisateur et peu coûteux, mais sans camion les tas reviennent.',
          req: function () { return S.ind.confiance < 40 ? 'Confiance trop faible pour mobiliser les quartiers (40 requis)' : null; },
          fx: { vie: 1, confiance: 2 },
          later: [{ in: 2, fx: { vie: -1 }, cls: 'event', text: 'Sans camion, les tas d’ordures reviennent après les journées de propreté.' }],
          voice: { who: 'un jeune du comité de quartier', t: 'On a nettoyé toute la rue en une matinée !' } }
      ]
    }
  ];

  // Ce que chaque joueur devrait retenir sur les communes haïtiennes (bilan).
  var REAL_FACTS = [
    'Les communes haïtiennes dépendent fortement du transfert de l’État (FGDCT), qui arrive parfois en retard ; leurs recettes propres (CFPB, patente, droits de place) restent faibles.',
    'La Constitution de 1987 prévoit un Conseil municipal élu de trois membres pour quatre ans. Faute d’élections, beaucoup de communes ont été dirigées par des agents intérimaires nommés par l’Exécutif.',
    'Santé, écoles, eau, électricité, port : ces services relèvent surtout de l’État central (MSPP, MENFP, DINEPA, EDH, APN). Le maire coordonne, plaide et cofinance.',
    'Les communes sont sous la tutelle du MICT, et leurs comptes sont contrôlés par la CSCCA.',
    'Dans les sections communales rurales, le CASEC et l’ASEC sont les relais de proximité de la population.'
  ];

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
      log: [], over: false, layers: { eau: true, energie: false, eco: false },
      voices: [], unread: 0, dilemma: null, usedDilemmas: [], choices: [], later: [],
      extraRev: 0, extraUpkeep: 0,
      stats: { konbit: 0, diaspora: 0, loans: 0, fgdctLate: 0, floods: 0, floodsHeld: 0, storms: 0, broke: 0 }
    };
  }
  // Complète une sauvegarde ancienne avec les champs ajoutés depuis.
  function upgrade(st) {
    var def = newState();
    Object.keys(def).forEach(function (k) { if (st[k] === undefined) st[k] = def[k]; });
    Object.keys(def.stats).forEach(function (k) { if (st.stats[k] === undefined) st.stats[k] = 0; });
    return st;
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
      return upgrade(st);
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
  // 3. DONNÉES ET VUE (3D Three.js, ou 2D Leaflet en repli)
  // =====================================================================
  // La vue est un module séparé (view3d.js ou view2d.js) qui expose la même
  // interface : init(ctx), refreshPlace(id), refreshAll(), setLayers(layers),
  // setAnim(on), focus(id), recenter(). Toute la logique de jeu reste ici.

  var View = null;
  var VIEW_KEY = 'jacmel_vue';

  function loadData() {
    // fetch() fonctionne via un serveur local ; en file://, on se rabat sur data/commune.js
    return fetch('data/commune.json')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function () {
        return loadScript('data/commune.js').then(function () {
          if (!window.COMMUNE_DATA) throw new Error('données vides');
          return window.COMMUNE_DATA;
        });
      });
  }

  function loadScript(src, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script'), done = false;
      var timer = timeoutMs ? setTimeout(function () { if (!done) { done = true; reject(new Error('délai dépassé : ' + src)); } }, timeoutMs) : null;
      s.src = src;
      s.onload = function () { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      s.onerror = function () { if (!done) { done = true; clearTimeout(timer); reject(new Error('échec : ' + src)); } };
      document.head.appendChild(s);
    });
  }
  function loadCSS(href) {
    var l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = href;
    document.head.appendChild(l);
  }

  // Three.js r147 : dernière version livrée en script classique (fonctionne en file://,
  // sans compilation). Chargée depuis le CDN, avec repli sur la copie locale lib/three/.
  var THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.147.0/';
  function loadThree() {
    if (window.THREE && window.THREE.MapControls) return Promise.resolve();
    return loadScript(THREE_CDN + 'build/three.min.js', 8000)
      .then(function () { return loadScript(THREE_CDN + 'examples/js/controls/OrbitControls.js', 8000); })
      .catch(function () {
        return (window.THREE ? Promise.resolve() : loadScript('lib/three/three.min.js'))
          .then(function () { return window.THREE.MapControls ? null : loadScript('lib/three/OrbitControls.js'); });
      });
  }

  function webglAvailable() {
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }

  function wantedView() {
    var q = /[?&]vue=(2d|3d)/.exec(location.search);
    if (q) return q[1];
    try { return localStorage.getItem(VIEW_KEY) || '3d'; } catch (e) { return '3d'; }
  }

  function loadView() {
    function load2D() {
      loadCSS('lib/leaflet/leaflet.css');
      return loadScript('lib/leaflet/leaflet.js')
        .then(function () { return loadScript('view2d.js'); })
        .then(function () { return window.JacmelView2D; });
    }
    if (wantedView() === '2d' || !webglAvailable()) return load2D();
    return loadThree()
      .then(function () { return window.JACMEL_3D ? null : loadScript('data/jacmel3d.js', 30000); })
      .then(function () { return loadScript('view3d.js'); })
      .then(function () { return window.JacmelView3D; })
      .catch(function (e) {
        console.warn('Vue 3D indisponible, repli sur la carte 2D :', e.message);
        return load2D();
      });
  }

  function viewContext() {
    return {
      data: DATA, places: PLACES, glyph: GLYPH, problems: PROBLEMS,
      state: function () { return S; },
      placeStatus: placeStatus,
      problemAt: problemAt,
      markerHTML: markerHTML,
      onPlaceClick: function (id) { openPlace(id); }
    };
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

  function placeStatus(id) {
    var pid = problemAt(id);
    if (!S.investigated[id]) return 'unknown';
    if (!pid) return 'clear';
    var st = S.projects[pid].status;
    if (st === 'done') return 'solved';
    if (st === 'running') return 'running';
    return 'found';
  }
  // Marqueur HTML partagé par les deux vues (pastille + statut d'enquête)
  function markerHTML(id) {
    var p = PLACES[id], st = placeStatus(id);
    var badge = { unknown: '?', clear: '✓', found: '!', running: '…', solved: '✓' }[st];
    var cls = 'poi ' + (st === 'unknown' ? 'pulse' : st === 'running' ? 'found' : st);
    return '<div class="' + cls + '">' + (GLYPH[p.kind] || '📍') + '<span class="st">' + badge + '</span></div>';
  }
  function refreshMarker(id) { if (View) View.refreshPlace(id); }

  function syncLayers() {
    ['eau', 'energie', 'eco'].forEach(function (k) {
      var cb = document.querySelector('input[data-layer="' + k + '"]');
      if (cb) cb.checked = !!S.layers[k];
    });
    if (View) View.setLayers(S.layers);
    renderLegend();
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
      S.stats.konbit++;
      applyEffects({ confiance: 4, vie: 1 });
      addLog('🤝 <b>Konbit</b> lancé : « ' + pr.name + ' ». Les habitants apportent leurs bras, la mairie fournit outils et repas.', 'good');
    } else {
      addLog('🏗️ Chantier lancé : « ' + pr.name + ' » (' + fmt(cost) + (fromFund ? ', dont ' + fmt(fromFund) + ' de la diaspora' : '') + ').', '');
    }
    refreshMarker(PROBLEMS[pid].where);
    addVoice(pick(konbit ? REACT.konbit : REACT.launch), konbit ? 'pos' : '', true);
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
    addVoice(pick(REACT.diaspora), 'ask', true);
    closeModal(); renderAll(); save();
  }

  // ---- Voix des citoyens ----
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function addVoice(v, tone, showToast) {
    if (!v) return;
    S.voices.unshift({ m: S.month, who: v.who, t: v.t, fr: v.fr || '', tone: tone || '' });
    if (S.voices.length > 60) S.voices.length = 60;
    S.unread++;
    if (showToast) toast('💬 « ' + v.t + ' »<br><small>— ' + v.who + '</small>');
  }
  function voiceHTML(v) {
    return '<span class="q">« ' + v.t + ' »</span>' + (v.fr ? '<span class="fr">' + v.fr + '</span>' : '') +
      '<span class="who">— ' + v.who + '</span>';
  }
  // Chaque mois : une demande liée à un problème non réglé (les problèmes encore
  // cachés donnent ainsi des indices) et l'humeur générale de la commune.
  function monthlyVoices(ev) {
    var open = Object.keys(PROBLEMS).filter(function (pid) {
      return S.projects[pid].status === 'none' && pid !== S.lastDemand;
    });
    if (open.length) {
      var bag = [];
      open.forEach(function (pid) { for (var i = 0; i < PROBLEMS[pid].sev; i++) bag.push(pid); });
      var pid = pick(bag);
      S.lastDemand = pid;
      addVoice(DEMANDS[pid], 'ask');
    }
    var c = S.ind.confiance;
    var pool = ev.flood ? MOOD.flood : ev.floodHeld ? MOOD.dry : S.treasury < 0 ? MOOD.broke :
      c < 35 ? MOOD.low : c > 60 ? MOOD.high : MOOD.mid;
    var tone = (pool === MOOD.high || pool === MOOD.dry) ? 'pos' : (pool === MOOD.mid ? '' : 'neg');
    var fresh = pool.filter(function (v) { return v.t !== S.lastMood; });
    var v = pick(fresh.length ? fresh : pool);
    S.lastMood = v.t;
    addVoice(v, tone);
  }

  // ---- Dilemmes ----
  function monthsUntil(cm) { return ((cm - calMonth(S.month) + 12) % 12) || 12; }
  function dilemmaKey(d) {
    if (d.id === 'carnaval') return d.id + '@' + Math.floor((S.month + 10) / 12);   // une fois par carnaval
    if (d.prio) return d.id + '@' + Math.floor((S.month - 1) / 12);                // une fois par an
    return d.id;                                                                     // une fois par mandat
  }
  function dilemmaById(id) { return DILEMMAS.filter(function (d) { return d.id === id; })[0] || null; }
  function pickDilemma() {
    if (S.over || S.month < 2) return null;
    var elig = DILEMMAS.filter(function (d) { return S.usedDilemmas.indexOf(dilemmaKey(d)) < 0 && d.cond(); });
    if (!elig.length) return null;
    var prio = elig.filter(function (d) { return d.prio; });
    if (prio.length) return pick(prio).id;
    return Math.random() < 0.7 ? pick(elig).id : null;
  }
  function optReason(o) {
    var r = o.req ? o.req() : null;
    if (r) return r;
    if (o.cost && o.cost > S.treasury) return 'Trésor insuffisant (' + fmt(o.cost) + ' nécessaires)';
    return null;
  }
  function openDilemma() {
    var d = dilemmaById(S.dilemma);
    if (!d) return;
    var allBlocked = true;
    var opts = d.opts.map(function (o, i) {
      var r = optReason(o);
      if (!r) allBlocked = false;
      return '<button class="choice" data-dilemma="' + i + '" ' + (r ? 'disabled' : '') + '><b>' + o.label + '</b><small>' +
        (o.cost ? 'Coût : ' + fmt(o.cost) + ' · ' : '') + (o.upkeep ? 'Engagement : ' + fmt(o.upkeep) + '/mois · ' : '') +
        o.hint + (r ? ' · ⚠️ ' + r : '') + '</small></button>';
    }).join('');
    if (allBlocked) opts += '<button class="choice" data-dilemma="-1"><b>Reporter la décision, faute de moyens</b><small>Personne n’est satisfait, mais la commune ne peut rien engager.</small></button>';
    openModal('<p class="kicker">⚖️ Décision du mois — ' + dateLabel(S.month) + '</p><h3>' + d.title + '</h3>' +
      '<p>' + (typeof d.text === 'function' ? d.text() : d.text) + '</p>' +
      '<div class="fact"><b>Le saviez-vous ?</b> ' + d.fact + '</div>' +
      '<p class="small muted">Il n’y a pas de bonne réponse unique : chaque choix a un prix, parfois plus tard.</p>' + opts);
  }
  function chooseDilemma(i) {
    var d = dilemmaById(S.dilemma);
    if (!d || S.over) return;
    var o = i < 0 ? { label: 'Décision reportée faute de moyens', hint: '', fx: { confiance: -1 } } : d.opts[i];
    if (!o) return;
    var reason = i < 0 ? null : optReason(o);
    if (reason) { toast(reason); return; }
    S.dilemma = null;
    S.usedDilemmas.push(dilemmaKey(d));
    S.treasury -= o.cost || 0;
    applyEffects(o.fx);
    if (o.rev) S.extraRev += o.rev;
    if (o.upkeep) S.extraUpkeep += o.upkeep;
    var later = (o.later || []).concat(o.laterFn ? o.laterFn() : []);
    var res = o.run ? o.run() : null;
    if (res) {
      applyEffects(res.fx);
      if (res.money) S.treasury += res.money;
      later = later.concat(res.later || []);
    }
    later.forEach(function (l) {
      S.later.push({ m: S.month + l.in, fx: l.fx || null, money: l.money || 0, upkeep: l.upkeep || 0, text: l.text || '', cls: l.cls || '' });
    });
    var trust = ((o.fx || {}).confiance || 0) + ((((res && res.fx) || {}).confiance) || 0);
    var voice = (res && res.voice) || o.voice;
    if (voice) addVoice(voice, trust > 0 ? 'pos' : trust < 0 ? 'neg' : '');
    S.choices.push({ m: S.month, title: d.title, label: o.label });
    addLog('⚖️ <b>' + d.title + '</b> — votre décision : ' + o.label + (o.cost ? ' (' + fmt(o.cost) + ')' : '') + '.' +
      (res && res.text ? '<br>' + res.text : ''), (res && res.cls) || 'event');
    save();
    renderAll();
    openModal('<p class="kicker">Décision — ' + dateLabel(S.month) + '</p><h3>' + d.title + '</h3>' +
      '<p><b>Votre choix :</b> ' + o.label + '.</p>' +
      (res && res.text ? '<p>' + res.text + '</p>' : '') +
      (voice ? '<div class="voice ' + (trust > 0 ? 'pos' : trust < 0 ? 'neg' : '') + '">' + voiceHTML(voice) + '</div>' : '') +
      (later.some(function (l) { return l.text; }) ? '<p class="small muted">Certaines conséquences se feront sentir dans les prochains mois.</p>' : '') +
      '<div class="row"><button class="btn solid" data-close="1">Continuer</button></div>');
  }

  // ---- Fin du mois ----
  function endMonth() {
    if (S.over) { showEnd(); return; }
    if (S.dilemma) { openDilemma(); toast('Une décision vous attend avant de terminer le mois.'); return; }
    S.prev = Object.assign({}, S.ind);
    var cm = calMonth(S.month);
    var lines = [];
    var collect = 0.7 + S.ind.confiance / 200;  // la confiance améliore le civisme fiscal

    // Recettes
    var fg = BUDGET.fgdct;
    if (Math.random() < 0.15) {
      S.fgdctArrears += fg; fg = 0;
      S.stats.fgdctLate++;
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
    var local = Math.round((BUDGET.cfpb + BUDGET.patente + BUDGET.marche + bonusRev + S.extraRev) * collect);
    lines.push(['Transfert FGDCT', fg]);
    lines.push(['Taxes locales (CFPB, patente, marché…)', local]);

    // Événements
    var ev = monthEvent(cm);
    if (ev.money) lines.push([ev.moneyLabel, ev.money]);

    // Suites différées des décisions (dilemmes)
    var laterMoney = 0, laterTexts = [];
    S.later = S.later.filter(function (l) {
      if (l.m > S.month) return true;
      laterMoney += l.money || 0;
      applyEffects(l.fx || {});
      if (l.upkeep) S.extraUpkeep += l.upkeep;
      if (l.text) laterTexts.push(l);
      return false;
    });
    if (laterMoney) lines.push(['Suites de vos décisions', laterMoney]);

    // Dépenses
    lines.push(['Salaires du personnel communal', -BUDGET.salaires]);
    lines.push(['Fonctionnement', -BUDGET.fonctionnement]);
    if (upkeep) lines.push(['Entretien des ouvrages', -upkeep]);
    if (S.extraUpkeep) lines.push(['Engagements récurrents (décisions)', -S.extraUpkeep]);
    var ds = debtService();
    if (ds) lines.push(['Remboursement des prêts', -ds]);

    var net = lines.reduce(function (a, l) { return a + l[1]; }, 0);
    S.treasury += net;
    S.loans.forEach(function (l) { l.left--; });
    S.loans = S.loans.filter(function (l) { return l.left > 0; });

    // Prêt en attente
    if (S.pendingLoan) {
      S.loans.push({ principal: S.pendingLoan, payment: loanPayment(S.pendingLoan), left: LOAN_MONTHS });
      S.stats.loans++;
      addVoice(pick(REACT.loan), 'neg');
      S.treasury += S.pendingLoan;
      addLog('🏦 Prêt accordé : ' + fmt(S.pendingLoan) + ' versés. ' + LOAN_MONTHS + ' mensualités de ' + fmt(loanPayment(S.pendingLoan)) + '.', 'good');
      S.pendingLoan = 0;
    }

    // Diaspora
    if (S.campaign) {
      var pid = S.campaign.pid, pr = PROBLEMS[pid].project;
      var raised = Math.round(pr.cost * diasporaRate() * rnd(0.85, 1.1) / 1000) * 1000;
      S.projects[pid].fund += raised;
      S.stats.diaspora += raised;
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
        addVoice(PRAISE[pid], 'pos');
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
    laterTexts.forEach(function (l) { addLog(l.text, l.cls || 'event'); });
    if (ev.flood) S.stats.floods++;
    if (ev.floodHeld) S.stats.floodsHeld++;

    if (S.treasury < 0) {
      addLog("🚨 Trésor négatif : les salaires sont payés en retard. La confiance chute.", 'bad');
      applyEffects({ confiance: -4 });
      S.stats.broke++;
    }
    monthlyVoices(ev);

    S.month++;
    S.inquiries = INQUIRIES_PER_MONTH;
    if (S.month > MANDATE_MONTHS) S.over = true;
    S.dilemma = pickDilemma();
    save();
    renderAll();
    if (View) View.refreshAll();
    switchTab('journal');
    if (S.over) showEnd();
    else if (ev.popup) openModal(ev.popup + (S.dilemma ? '<div class="row"><button class="btn solid" data-opendilemma="1">Continuer</button></div>' : ''));
    else if (S.dilemma) openDilemma();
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
          cls: 'good', effects: { confiance: 3, securite: 1 }, floodHeld: true };
      }
      var n = bad.length * (storm ? 1.5 : 1);
      var names = bad.map(function (pid) { return PROBLEMS[pid].title.toLowerCase(); }).join(', ');
      var cost = Math.round(120000 * n);
      var discoveredBad = bad.filter(function (pid) { return S.discovered.indexOf(pid) >= 0; }).length;
      var hint = discoveredBad < bad.length ? ' Certaines causes n\'ont pas encore été identifiées : enquêtez !' : '';
      return {
        text: (storm ? '🌀 <b>Tempête tropicale</b>' : '🌧️ <b>Pluies torrentielles</b>') + ' : inondations dans les quartiers bas. Causes aggravantes : ' + names + '. Intervention d\'urgence du Comité communal de protection civile.' + hint,
        cls: 'bad', effects: { vie: -0.6 * n, economie: -0.5 * n, securite: -0.3 * n }, flood: true,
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
    renderVoices();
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

  function renderVoices() {
    var el = $('#tab-voix');
    if (el.classList.contains('active')) S.unread = 0;
    var head = S.dilemma && !S.over ? '<div class="pending-dilemma">⚖️ Une décision vous attend. <button class="btn solid" data-opendilemma="1">Décider</button></div>' : '';
    el.innerHTML = head + (S.voices.length ? S.voices.map(function (v) {
      return '<div class="voice ' + v.tone + '"><div class="when">' + dateLabel(Math.min(v.m, MANDATE_MONTHS)) + '</div>' + voiceHTML(v) + '</div>';
    }).join('') : '<div class="empty">Les habitants ne se sont pas encore exprimés. Leurs réactions arriveront au fil de vos décisions et des mois.</div>');
    var b = $('#badge-voix');
    b.textContent = S.unread;
    b.style.display = S.unread ? '' : 'none';
  }

  function renderLegend() {
    var items = [];
    if (S.layers.eau) items.push(['#1f78d1', 'Rivières'], ['#4aa3e8', 'Ravines'], ['rgba(31,120,209,.4)', 'Zones inondables']);
    if (S.layers.energie) items.push(['#ffd34d', 'Desserte EDH intermittente'], ['#999', 'Hors réseau'], ['#e0a100', 'Lignes électriques']);
    if (S.layers.eco) items.push(['#16a34a', 'Pôles économiques'], ['#00c853', 'Approvisionnement (RN4)'], ['#ffd600', 'Produits agricoles des mornes'], ['#00b0ff', 'Débarquement au wharf'], ['#ff6d00', 'Visiteurs']);
    $('#legend').innerHTML = items.map(function (i) { return '<div><i style="background:' + i[0] + '"></i>' + i[1] + '</div>'; }).join('');
  }

  function switchTab(name) {
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('active', t.dataset.tab === name); });
    document.querySelectorAll('.tab-body').forEach(function (b) { b.classList.toggle('active', b.id === 'tab-' + name); });
    if (name === 'voix' && S) { S.unread = 0; renderVoices(); save(); }
  }

  // ---- Modales ----
  function openModal(html, wide) {
    $('#modal .modal-box').classList.toggle('wide', !!wide);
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
    if (SCENE_PLACES[id]) html += '<div class="row"><button class="btn scene-btn" data-scene="' + id + '">🚶 Se rendre sur place</button>' +
      '<span class="small muted" style="align-self:center">Parlez aux habitants pour enquêter.</span></div>';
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

  // ---- Scènes immersives (scene.js, chargé à la demande) ----
  var SCENE_PLACES = { marche_fer: true };
  function openScene(id) {
    var go = function () {
      closeModal();
      if (View) View.setAnim(false);   // la carte se met en pause derrière la scène
      window.JacmelScene.open(id, {
        state: function () { return S; },
        problemAt: problemAt,
        problems: PROBLEMS,
        investigate: function (pl) { investigate(pl); },
        onClose: function () { if (View) View.setAnim($('#toggle-anim').checked); }
      });
    };
    if (window.JacmelScene) go();
    else loadScript('scene.js', 15000).then(go).catch(function () { toast('Impossible de charger la scène.'); });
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
      '<p><b>4. Écoutez et tranchez.</b> Les habitants réagissent à vos décisions (onglet 💬 <b>Voix</b>), et la plupart des mois une <b>décision difficile</b> vous attend : il n\'y a pas de bonne réponse unique.</p>' +
      '<div class="fact"><b>Le saviez-vous ?</b> La mairie ne fait pas tout : santé (MSPP), écoles (MENFP), eau (DINEPA), électricité (EDH), port (APN)… Un bon maire sait coordonner, plaider et cofinancer.</div>' +
      '<div class="row"><button class="btn solid" data-close="1">Commencer le mandat</button></div>');
  }

  // ---- Bilan de fin de mandat ----
  function showEnd() {
    var avg = INDICATORS.reduce(function (a, i) { return a + S.ind[i.k]; }, 0) / INDICATORS.length;
    var all = Object.keys(PROBLEMS);
    var doneList = all.filter(done);
    var running = all.filter(function (pid) { return S.projects[pid].status === 'running'; });
    var openFound = S.discovered.filter(function (pid) { return !done(pid); });
    var hidden = all.filter(function (pid) { return S.discovered.indexOf(pid) < 0; });
    var c = S.ind.confiance;

    var verdict = avg >= 60 ? 'Un mandat remarquable : la commune a changé de visage.' :
      avg >= 45 ? 'Un mandat solide : des progrès visibles, même si beaucoup reste à faire.' :
        'Un mandat difficile : les contraintes ont pesé lourd.';
    var mood = c >= 60 ? 'Les habitants vous font largement confiance : beaucoup vous soutiendraient pour un nouveau mandat.' :
      c >= 45 ? 'Les avis sont partagés : on reconnaît des efforts, on attend davantage.' :
        'La confiance s’est érodée : les habitants ont eu du mal à voir des résultats.';

    // Paroles d'habitants : éloges des chantiers réalisés, demande la plus pressante, humeur générale
    var quotes = [];
    doneList.slice().sort(function () { return Math.random() - 0.5; }).slice(0, 2).forEach(function (pid) { quotes.push([PRAISE[pid], 'pos']); });
    var worst = openFound.concat(hidden).filter(function (pid) { return S.projects[pid].status !== 'running'; })
      .sort(function (a, b) { return PROBLEMS[b].sev - PROBLEMS[a].sev; })[0];
    if (worst) quotes.push([DEMANDS[worst], 'ask']);
    quotes.push([pick(c < 35 ? MOOD.low : c > 60 ? MOOD.high : MOOD.mid), c < 35 ? 'neg' : c > 60 ? 'pos' : '']);

    var indRows = INDICATORS.map(function (i) {
      var d = Math.round(S.ind[i.k]) - i.start;
      return '<tr><td>' + i.label + '</td><td>' + i.start + ' → ' + Math.round(S.ind[i.k]) +
        ' <span class="' + (d >= 0 ? 'up' : 'down') + '">(' + (d > 0 ? '+' : '') + d + ')</span></td></tr>';
    }).join('');

    var doneHTML = doneList.length ? '<ul>' + doneList.map(function (pid) {
      return '<li>' + PROBLEMS[pid].project.name + (S.projects[pid].konbit ? ' <span class="tag sev1">konbit</span>' : '') + '</li>';
    }).join('') + '</ul>' : '<p>Aucun chantier achevé pendant le mandat.</p>';
    if (running.length) doneHTML += '<p class="small">En cours à la fin du mandat : ' + running.map(function (pid) { return PROBLEMS[pid].project.name; }).join(' ; ') + '.</p>';

    var choicesHTML = S.choices.length ? '<ul>' + S.choices.map(function (ch) {
      return '<li><span class="muted">' + dateLabel(ch.m) + '</span> — ' + ch.title + ' : <b>' + ch.label + '</b></li>';
    }).join('') + '</ul>' : '<p>Aucune décision difficile n’a été tranchée.</p>';

    var openHTML = openFound.filter(function (pid) { return S.projects[pid].status !== 'running'; }).map(function (pid) {
      return '<li><b>' + PROBLEMS[pid].title + '</b> : ' + WHY[pid] + '.</li>';
    }).join('');
    openHTML = openHTML ? '<ul>' + openHTML + '</ul>' : '<p>Tous les problèmes identifiés ont été traités ou sont en chantier.</p>';
    if (hidden.length) openHTML += '<p><b>' + hidden.length + ' problème(s) n’ont jamais été identifiés</b> : ' +
      hidden.map(function (pid) { return PROBLEMS[pid].title.toLowerCase(); }).join(' ; ') +
      '. Ils ont pourtant pesé chaque mois sur la commune : enquêter, c’est déjà gouverner.</p>';

    var st = S.stats;
    var html = '<p class="kicker">Fin du mandat — ' + dateLabel(1) + ' → ' + dateLabel(MANDATE_MONTHS) + '</p>' +
      '<h3>Bilan de votre mandat</h3><p><b>' + verdict + '</b></p>' +
      '<h4>Ce que disent les habitants</h4><p>' + mood + '</p>' +
      quotes.map(function (q) { return q[0] ? '<div class="voice ' + q[1] + '">' + voiceHTML(q[0]) + '</div>' : ''; }).join('') +
      '<h4>Les indicateurs de la commune</h4><table class="kv">' + indRows + '</table>' +
      '<h4>Ce qui a été fait</h4>' + doneHTML +
      '<table class="kv"><tr><td>Konbits organisés</td><td>' + st.konbit + '</td></tr>' +
      '<tr><td>Fonds réunis auprès de la diaspora</td><td>' + fmt(st.diaspora) + '</td></tr>' +
      '<tr><td>Prêts bancaires contractés</td><td>' + st.loans + '</td></tr></table>' +
      '<h4>Vos grandes décisions</h4>' + choicesHTML +
      '<h4>Ce qui reste à faire, et pourquoi</h4>' + openHTML +
      '<h4>Les finances</h4><table class="kv">' +
      '<tr><td>Trésor final</td><td>' + fmt(S.treasury) + '</td></tr>' +
      '<tr><td>Dette restante</td><td>' + fmt(remainingDebt()) + '</td></tr>' +
      '<tr><td>Mois où le transfert de l’État (FGDCT) est arrivé en retard</td><td>' + st.fgdctLate + '</td></tr>' +
      '<tr><td>Mois avec un trésor négatif (salaires en retard)</td><td>' + st.broke + '</td></tr>' +
      '<tr><td>Inondations subies / fortes pluies sans dégâts majeurs</td><td>' + st.floods + ' / ' + st.floodsHeld + '</td></tr></table>' +
      '<div class="fact"><b>Et dans la vraie vie ?</b><ul>' + REAL_FACTS.map(function (f) { return '<li>' + f + '</li>'; }).join('') + '</ul></div>' +
      '<div class="ok-box"><b>Vous étiez à la place du maire.</b> Pendant ' + MANDATE_MONTHS + ' mois, vous avez dû choisir avec un budget serré, ' +
      'des compétences partagées avec l’État et des habitants qui attendent des résultats. Ce qui n’a pas été réglé ne tient pas à un manque de bonne volonté, ' +
      'mais aux moyens, à la coordination entre institutions et au temps. La prochaine fois que vous jugerez un élu, vous saurez quelles questions poser : ' +
      '<i>quel budget ? qui est compétent ? qui paiera l’entretien ?</i></div>' +
      '<div class="row"><button class="btn solid" data-newgame="1">Nouveau mandat</button><button class="btn" data-close="1">Revoir la carte</button></div>';
    openModal(html, true);
  }

  function bindUI() {
    $('#btn-month').addEventListener('click', endMonth);
    $('#btn-help').addEventListener('click', showIntro);
    $('#btn-new').addEventListener('click', function () {
      openModal('<h3>Recommencer ?</h3><p>La partie en cours sera effacée.</p><div class="row"><button class="btn solid" data-newgame="1">Oui, nouveau mandat</button><button class="btn" data-close="1">Annuler</button></div>');
    });
    $('#btn-recenter').addEventListener('click', function () { if (View) View.recenter(); });
    $('#btn-view').addEventListener('click', function () {
      var next = View && View.name === '3d' ? '2d' : '3d';
      try { localStorage.setItem(VIEW_KEY, next); } catch (e) { /* ignore */ }
      location.href = location.pathname;  // recharge sans paramètre ?vue=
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
      if (View) View.setAnim(e.target.checked);
    });
    $('#modal').addEventListener('click', function (e) { if (e.target.id === 'modal') closeModal(); });
    document.querySelector('.modal-close').addEventListener('click', closeModal);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

    // Délégation d'événements pour tous les boutons générés (modales et panneaux)
    document.body.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || b.disabled) return;
      var d = b.dataset;
      if (d.scene) openScene(d.scene);
      else if (d.investigate) investigate(d.investigate);
      else if (d.launch) launchProject(d.launch, false);
      else if (d.konbit) launchProject(d.konbit, true);
      else if (d.loan) requestLoan(+d.loan);
      else if (d.campaign) startCampaign(d.campaign);
      else if (d.dilemma) chooseDilemma(+d.dilemma);
      else if (d.opendilemma) openDilemma();
      else if (d.goto) { closeModal(); switchTab(d.goto); }
      else if (d.fly) { if (View) View.focus(d.fly); }
      else if (d.close) closeModal();
      else if (d.newgame) { S = newState(); save(); if (View) View.refreshAll(); syncLayers(); renderAll(); closeModal(); showIntro(); }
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
      bindUI();
      if (!saved) addLog('🏛️ Prise de fonctions à l\'Hôtel de ville de Jacmel. Trésor disponible : ' + fmt(S.treasury) + '.', '');
      renderAll();
      if (!saved) showIntro();
      document.getElementById('map').innerHTML = '<div class="loading">Chargement de la commune…</div>';
      return loadView().then(function (v) {
        document.getElementById('map').innerHTML = '';
        View = v;
        return View.init(viewContext());
      }).then(function () {
        syncLayers();
        View.setAnim($('#toggle-anim').checked);
        $('#btn-view').textContent = View.name === '3d' ? 'Vue 2D' : 'Vue 3D';
        $('#btn-view').title = View.name === '3d' ? 'Passer à la carte 2D (plus léger)' : 'Passer à la vue 3D isométrique';
        $('#btn-recenter').classList.remove('hidden');
        if (View.name === '3d') $('#map-controls-hint').classList.remove('hidden');
      });
    }).catch(function (err) {
      document.getElementById('map').innerHTML = '<div style="padding:30px">Impossible de charger les données de la commune (' + err.message +
        ').<br>Lancez un serveur local : <code>python3 -m http.server 8000</code> puis ouvrez http://localhost:8000</div>';
    });
  }

  // Exposé pour le débogage et les tests automatisés
  window.JacmelGame = { state: function () { return S; }, endMonth: function () { endMonth(); }, investigate: function (id) { investigate(id); }, problems: PROBLEMS,
    choose: function (i) { chooseDilemma(i); }, dilemmas: DILEMMAS, showEnd: function () { showEnd(); } };

  start();
})();
