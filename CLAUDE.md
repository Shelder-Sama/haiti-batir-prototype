# CLAUDE.md — Règles du projet « Jacmel : Bâtir ensemble »

Jeu éducatif de gestion territoriale. Le joueur incarne le maire de la commune de
**Jacmel** (département du Sud-Est, Haïti). Ce fichier fixe les règles que tout
contributeur (humain ou IA) doit respecter.

---

## 1. Réalisme institutionnel haïtien

Le jeu doit refléter le fonctionnement **réel** d'une commune haïtienne. Ne jamais
inventer une compétence que la mairie n'a pas.

- **Gouvernance communale** : la Constitution de 1987 prévoit un Conseil municipal
  de trois membres (maire principal + deux maires adjoints), élu pour 4 ans. Dans
  les faits, faute d'élections, de nombreuses communes sont dirigées par des
  **agents intérimaires** nommés par l'Exécutif. Les **sections communales** sont
  administrées par les CASEC (conseil) et les ASEC (assemblée).
- **Tutelle** : le Ministère de l'Intérieur et des Collectivités Territoriales
  (**MICT**). Les comptes sont contrôlés par la Cour supérieure des comptes et du
  contentieux administratif (**CSCCA**). Un emprunt communal suppose l'aval de la
  tutelle.
- **Recettes communales réalistes** : transfert du FGDCT (Fonds de gestion et de
  développement des collectivités territoriales), CFPB (Contribution foncière des
  propriétés bâties, perçue par la DGI pour le compte des communes), patente,
  droits de place au marché, droits de stationnement. Les budgets sont **très
  serrés** et la masse salariale absorbe l'essentiel des recettes.
- **Compétences partagées — respecter qui fait quoi** :
  | Domaine | Acteur principal | Rôle possible de la mairie |
  |---|---|---|
  | Santé (hôpitaux) | MSPP | appui, plaidoyer, énergie, accès |
  | Écoles publiques | MENFP | appui (sanitaires, cantines, entretien) |
  | Eau potable | DINEPA / CTE (loi-cadre de 2009) | kiosques, CAEPA, fuites locales |
  | Électricité | EDH | éclairage public, solaire communal |
  | Port | APN | aire de débarquement, plaidoyer |
  | Aéroport | AAN | aucun (information seulement) |
  | Risques | DPC ; le maire préside le Comité communal de protection civile | curage, alerte, abris |
- **Mécanismes de financement** : prêt bancaire (taux élevés, ~18 %/an, aval de
  tutelle), appel **transparent** à la diaspora (fonds affectés à un chantier
  précis, budget publié), **konbit** (travail collectif traditionnel : l'hôte
  nourrit les participants ; réservé aux chantiers à forte intensité de
  main-d'œuvre).
- **Monnaie** : la gourde (HTG). Montants plausibles pour une commune de cette
  taille ; ne pas exagérer les budgets.

## 2. Réalisme socio-économique et géographique

- Données géographiques **réelles** (OpenStreetMap) dans `data/commune.json`.
  Lorsqu'une donnée est approximative, le signaler dans le champ `approx: true`
  ou dans `meta.notes`. Ne jamais présenter une approximation comme exacte.
- Réalités à représenter : saison cyclonique (1er juin – 30 novembre),
  inondations des ravines, déforestation des mornes, déchets solides, accès
  intermittent à l'électricité, coût de l'eau, rôle des *madan sara* et du
  marché, tap-taps, transferts de la diaspora, carnaval et artisanat de Jacmel
  (papier mâché), patrimoine du centre historique, insécurité sur l'axe routier
  vers Port-au-Prince.
- Les problèmes ont des **causes systémiques** (moyens, coordination,
  gouvernance) — jamais une « faute » de la population.

## 3. Ton pédagogique et respectueux

- Langue : **français**, avec du **créole haïtien** quand c'est naturel
  (konbit, tap-tap, madan sara, lakou…). Ne jamais tourner le créole en dérision.
- Pas de misérabilisme, pas de clichés, pas de « sauveur extérieur ». Haïti est
  montrée comme une société avec ses ressources, ses savoirs et ses institutions.
- Chaque problème découvert apporte un encart **« Le saviez-vous ? »** factuel.
  Les faits doivent être vérifiables ; en cas de doute, formuler prudemment ou
  retirer le fait.
- Les choix ont des **compromis** (dette, entretien, confiance) : pas de bonne
  réponse unique.

## 4. Architecture technique (ultra-légère)

Cible : PC de **4 Go de RAM**, navigateur ordinaire, connexion faible.

- **JavaScript vanilla** (ES2017, scripts classiques, pas de modules à compiler), HTML, CSS.
  **Aucun framework** (pas de React/Vue/Phaser), pas de bundler, pas de build
  obligatoire. Le jeu doit s'ouvrir aussi en `file://`.
- **Vue principale : 3D isométrique avec Three.js r147** (dernière version livrée en
  script classique + `examples/js/controls/OrbitControls.js` pour `MapControls`).
  Chargée depuis le CDN jsDelivr, avec **repli automatique** sur la copie locale
  `lib/three/` (connexion faible ou hors ligne). Ne pas passer à une version
  « modules uniquement » sans revoir le chargement en `file://`.
- **Vue de repli : carte 2D Leaflet 1.9.4** (`lib/leaflet/`, embarqué) + Canvas 2D,
  utilisée si WebGL est indisponible ou si le joueur clique « Vue 2D ».
- Les deux vues exposent la **même interface** (`init(ctx)`, `refreshPlace(id)`,
  `refreshAll()`, `setLayers(layers)`, `setAnim(on)`, `focus(id)`, `recenter()`).
  Elles ne contiennent **aucune logique de jeu** : elles lisent l'état via `ctx`.
- **Vue 3D fidèle à la vraie Jacmel, à l'échelle réelle** (1 unité = 1 m, x vers l'est,
  z vers le sud, origine = `meta.center`). Données de `data/jacmel3d.js` :
  relief réel (tuiles Terrarium : SRTM + bathymétrie), occupation du sol (ESA WorldCover),
  emprises réelles des bâtiments, routes, rivières, côte, piste de l'aéroport, wharfs
  (OpenStreetMap / Microsoft / Google via Overture Maps). **Les hauteurs des bâtiments
  sont estimées** (aucune donnée de hauteur n'existe pour Jacmel) : le dire si on en parle.
  Les lieux du jeu sont posés sur la vraie emprise la plus proche (`anchors`) ;
  les modèles des bâtiments emblématiques restent schématiques.
- **Attribution obligatoire** (licence ODbL d'OpenStreetMap) : la mention affichée en
  bas de la vue 3D ne doit pas être retirée.
- **Budget performance 3D** (GPU intégré, 4 Go de RAM) :
  - relief en 2 grilles (100 m commune, 20 m ville) découpées en tuiles ;
  - bâtiments de la ville fusionnés par tuiles de 1 km (14 500 emprises) ;
    lieux du jeu fusionnés en **un seul maillage** (sélection au clic par plage de triangles) ;
  - maisons rurales (77 600) et arbres **générés par tuiles de 1,5 km autour de la
    caméra seulement** (streaming), nuage de points en vue lointaine ;
  - matériaux Lambert/Basic, **pas de carte d'ombres temps réel** : ombres portées
    « cuites » au sol (projection des emprises selon le soleil), pas de post-traitement ;
  - sRGB + tone mapping ACES, ciel en dégradé, brume légère ;
  - `pixelRatio` ≤ 1,25 (≤ 1 en qualité légère), ~30 images/s maximum, pause onglet
    caché, rendu à la demande quand l'animation est coupée ;
  - bouton « Qualité haute / légère » (clé `jacmel_qualite`) : densité de végétation
    et rayon de streaming ;
  - textures générées sur canvas (aucune image à télécharger) ;
  - viser < 80 appels de dessin et < 1 million de triangles affichés
    (mesuré : ~45 / ~600 000 en vue d'accueil, ~70 / ~900 000 au pire) ;
  - données 3D : ~2,1 Mo (chargées une fois) ; mémoire JS ~80 Mo.
- **Scènes immersives** (`scene.js`, chargé à la demande depuis la fiche d'un lieu :
  « Se rendre sur place ») : une illustration fixe (générée par IA) animée par le code en
  Canvas 2D (tap-taps, motos, piétons sur des trajets tracés, jour/nuit, pluie, éclairage),
  avec des personnages cliquables dont le dialogue déclenche l'enquête du jeu (`api.investigate`).
  Aucune logique de jeu dans `scene.js`. Images dans `assets/scenes/` : un fond WebP par scène
  (1344 × 756) et un atlas `sprites.webp` produit par `tools/build_sprites.py` (détourage du fond
  vert ou magenta, étalonnage des couleurs). Planches 2 × 2 « 4 vues » (avant bas-gauche, avant
  bas-droite, dos haut-gauche, dos haut-droite) déclarées dans `SHEETS` ; le script **mesure** sur
  chaque vue l'emprise au sol, les contacts des roues, la pente de l'axe et les phares, et réécrit le
  bloc `// <atlas>` de `scene.js` (ne pas l'éditer à la main). Circulation à double sens, à droite ;
  une vue portant des inscriptions n'est jamais retournée en miroir. Le sprite est cisaillé pour suivre la pente de la route, avec ombre de contact, ombre portée vers la droite
  (sens des ombres de l'illustration) et assombrissement dans l'ombre des bâtiments (carte
  `shade` produite par `tools/build_shade_map.py`). Toujours afficher la mention « illustration générée par IA, pas une vue exacte » et relire
  chaque image : pas de clichés, pas de misérabilisme, pas de visage de personne réelle.
- Pas d'images lourdes : icônes en CSS/emoji (sauf les illustrations des scènes, ~300 Ko chacune).
  Pas d'ombres/flous CSS coûteux.
- Fichiers :
  ```
  index.html        structure de l'interface
  style.css         styles (sobres, lisibles en 1366×768)
  game.js           logique du jeu, interface, choix et chargement de la vue
  view3d.js         vue 3D isométrique (Three.js)
  view2d.js         vue 2D de repli (Leaflet + Canvas 2D)
  scene.js          scènes immersives (illustration + animation Canvas 2D)
  assets/scenes/    fonds des scènes (WebP) et atlas des personnages/véhicules
  data/commune.json données géographiques allégées (source de vérité du jeu)
  data/commune.js   copie de commune.json pour l'ouverture en file:// (générée)
  data/jacmel3d.js  géographie détaillée pour la vue 3D (générée, ne pas éditer)
  tools/            build_sprites.py (planches fond vert → atlas des scènes),
                    build_shade_map.py (carte d'ombre d'une scène),
                    build_real_data.py (Overture + relief → jacmel3d.js et
                    corrections de commune.json), build_data.mjs (json → js),
                    fetch_osm.mjs (ancienne voie Overpass)
  lib/three/        Three.js r147 (repli local du CDN)
  lib/leaflet/      Leaflet embarqué (vue 2D)
  ```
- `data/commune.json` reste **purement géographique et descriptif**. Le contenu
  de jeu (problèmes cachés, chantiers, événements, voix des citoyens `DEMANDS` /
  `PRAISE` / `MOOD` / `REACT`, dilemmes `DILEMMAS`, causes systémiques `WHY` et faits
  réels `REAL_FACTS` du bilan) est dans `game.js`, relié aux lieux par leur `id`.
  Un dilemme offre 2 à 3 options sans bonne réponse unique, avec effets immédiats
  et différés (`later`) ; les paroles d'habitants sont génériques (jamais une
  personne réelle), le créole est toujours accompagné d'une traduction.
- Après toute modification de `data/commune.json`, régénérer `data/commune.js` :
  `node tools/build_data.mjs`.
- Régénérer les données réelles (Python 3 + `pyarrow shapely numpy pillow`, accès
  anonyme au bucket public Overture sur S3 et aux tuiles Terrarium d'AWS Open Data) :
  `python3 tools/build_real_data.py --cache <dossier hors du dépôt>` puis
  `node tools/build_data.mjs`. Le script corrige aussi `commune.json` (contour réel,
  côte, RN4, rivières, Marbial dans la 5e section) sans toucher aux `id` du jeu.
- Sauvegarde dans `localStorage` (clé `jacmel_save_v1` ; vue préférée : `jacmel_vue` ;
  qualité 3D : `jacmel_qualite`).
- Coordonnées : `[lat, lng]`, arrondies à 5 décimales.

## 5. Conventions

- Code et commentaires en français ou anglais simple ; identifiants en anglais
  court ou français sans accents.
- Indicateurs bornés entre 0 et 100 : `vie`, `securite`, `capital`, `economie`,
  `confiance`.
- Tester dans un navigateur via un serveur local :
  `python3 -m http.server 8000` puis http://localhost:8000
