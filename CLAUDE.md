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
- **Budget performance 3D** (GPU intégré, 4 Go de RAM) :
  - bâtiments fixes **fusionnés en un seul maillage** (sélection au clic par plage
    de triangles) ; maisons, arbres, véhicules, lampadaires en `InstancedMesh` ;
  - matériaux Lambert/Basic (Phong « flat » pour le terrain), **pas d'ombres
    portées**, pas de post-traitement ;
  - `pixelRatio` ≤ 1,25, ~30 images/s maximum, pause onglet caché, rendu à la
    demande quand l'animation est coupée ;
  - textures générées sur canvas (aucune image à télécharger) ;
  - viser < 60 appels de dessin et < 250 000 triangles (actuellement ~37 / ~195 000).
- **Projection 3D** : GPS → mètres → distance compressée autour du centre
  historique (centre agrandi, mornes rapprochés). C'est une représentation
  **stylisée** : ne pas en tirer de distances réelles.
- Pas d'images lourdes : icônes en CSS/emoji. Pas d'ombres/flous CSS coûteux.
- Fichiers :
  ```
  index.html        structure de l'interface
  style.css         styles (sobres, lisibles en 1366×768)
  game.js           logique du jeu, interface, choix et chargement de la vue
  view3d.js         vue 3D isométrique (Three.js)
  view2d.js         vue 2D de repli (Leaflet + Canvas 2D)
  data/commune.json données géographiques allégées (source de vérité)
  data/commune.js   copie de commune.json pour l'ouverture en file:// (générée)
  tools/            scripts Node (Overpass → commune.json, json → js)
  lib/three/        Three.js r147 (repli local du CDN)
  lib/leaflet/      Leaflet embarqué (vue 2D)
  ```
- `data/commune.json` reste **purement géographique et descriptif**. Le contenu
  de jeu (problèmes cachés, chantiers, événements) est dans `game.js`, relié aux
  lieux par leur `id`.
- Après toute modification de `data/commune.json`, régénérer `data/commune.js` :
  `node tools/build_data.mjs`.
- Sauvegarde dans `localStorage` (clé `jacmel_save_v1` ; vue préférée : `jacmel_vue`).
- Coordonnées : `[lat, lng]`, arrondies à 5 décimales.

## 5. Conventions

- Code et commentaires en français ou anglais simple ; identifiants en anglais
  court ou français sans accents.
- Indicateurs bornés entre 0 et 100 : `vie`, `securite`, `capital`, `economie`,
  `confiance`.
- Tester dans un navigateur via un serveur local :
  `python3 -m http.server 8000` puis http://localhost:8000
