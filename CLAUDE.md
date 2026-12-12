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

- **JavaScript vanilla** (ES2017, pas de modules à compiler), HTML, CSS.
  **Aucun framework** (pas de React/Vue/Phaser), pas de bundler, pas de build
  obligatoire.
- **Leaflet 1.9.4** embarqué localement dans `lib/leaflet/` (pas de CDN).
  `preferCanvas: true` pour les couches vectorielles.
- **Canvas 2D** pour les animations (véhicules, flux d'eau, flux économiques) :
  un seul canvas dans un pane Leaflet dédié, ~30 images/s maximum, pause
  quand l'onglet est caché ou pendant les zooms.
- Pas d'images lourdes : icônes en CSS/emoji. Pas d'ombres/flous coûteux.
- Fichiers :
  ```
  index.html        structure de l'interface
  style.css         styles (sobres, lisibles en 1366×768)
  game.js           logique du jeu + rendu carte + animations
  data/commune.json données géographiques allégées (source de vérité)
  data/commune.js   copie de commune.json pour l'ouverture en file:// (générée)
  tools/            scripts Node (Overpass → commune.json, json → js)
  lib/leaflet/      Leaflet embarqué
  ```
- `data/commune.json` reste **purement géographique et descriptif**. Le contenu
  de jeu (problèmes cachés, chantiers, événements) est dans `game.js`, relié aux
  lieux par leur `id`.
- Après toute modification de `data/commune.json`, régénérer `data/commune.js` :
  `node tools/build_data.mjs`.
- Sauvegarde dans `localStorage` (clé `jacmel_save_v1`).
- Coordonnées : `[lat, lng]`, arrondies à 5 décimales.

## 5. Conventions

- Code et commentaires en français ou anglais simple ; identifiants en anglais
  court ou français sans accents.
- Indicateurs bornés entre 0 et 100 : `vie`, `securite`, `capital`, `economie`,
  `confiance`.
- Tester dans un navigateur via un serveur local :
  `python3 -m http.server 8000` puis http://localhost:8000
