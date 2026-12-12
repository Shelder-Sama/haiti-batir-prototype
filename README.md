# Jacmel : Bâtir ensemble

Jeu éducatif de gestion territoriale, ultra-léger (HTML + CSS + JavaScript vanilla).
Vue 3D isométrique de la **vraie Jacmel** (relief, bâtiments, routes et rivières réels) avec Three.js, et carte 2D Leaflet en repli pour les machines sans WebGL.
Vous incarnez le maire de la commune de **Jacmel** (Sud-Est, Haïti).

## Lancer le jeu

```bash
python3 -m http.server 8000
```

puis ouvrez http://localhost:8000. On peut aussi ouvrir `index.html` directement (les données sont alors lues depuis `data/commune.js` et `data/jacmel3d.js`).
Three.js est chargé depuis le CDN jsDelivr, ou depuis `lib/three/` si le CDN est injoignable : le jeu fonctionne hors ligne.

**Vue 3D** : glisser pour déplacer, clic droit pour pivoter, molette pour zoomer (au doigt : 1 doigt déplace, 2 doigts pivotent et zooment).
Le bouton 🎯 recentre sur le centre historique ; « Vue 2D » bascule vers la carte Leaflet (plus légère), dont le fond OpenStreetMap demande une connexion.
Le bouton « Qualité haute / légère » allège la végétation pour les petits PC. Dézoomez pour voir toute la commune et ses 11 sections communales.

**Scènes immersives** : dans la fiche du marché en fer, « 🚶 Se rendre sur place » ouvre une scène animée
(circulation, madan sara, nuit, pluie). Parlez à Man Yvette pour enquêter. Les illustrations sont générées par IA et
ne sont pas des vues exactes de Jacmel.

## Comment jouer

1. **Enquêter** : cliquez sur les lieux marqués **?** (3 jours d'enquête par mois). Les problèmes cachés rejoignent le **Carnet du Maire**.
2. **Agir** : après 3 découvertes, lancez des chantiers depuis l'onglet **Chantiers**.
3. **Financer** : prêt bancaire (aval de la tutelle, ≈18 %/an), appel transparent à la diaspora (fonds affectés), konbit citoyen (−40 % de coût sur les chantiers à forte main-d'œuvre).
4. **Fin du mois** : recettes (FGDCT, CFPB, patente, marché), salaires, entretien, événements (saison cyclonique, carnaval, pénuries…).
5. **Écouter et trancher** : les habitants réagissent à vos décisions et chaque mois (onglet **💬 Voix** ; leurs plaintes
   signalent aussi des problèmes pas encore découverts). La plupart des mois, une **décision difficile** vous attend
   (arriérés de salaires, école du MENFP sur un terrain communal, ouragan, marchandes sur la chaussée, extraction de sable…) :
   pas de bonne réponse unique, et certaines conséquences arrivent des mois plus tard.
6. **Bilan de fin de mandat** : ce qui a été fait, ce qu'en disent les habitants, vos grandes décisions, ce qui reste
   à faire et pourquoi (moyens, compétences de l'État), et des faits réels sur les communes haïtiennes.

Calques : 💧 Eau & risques d'inondation (zones inondables en surbrillance), ⚡ Énergie (vue de nuit : quartiers desservis, délestages,
sections rurales au kérosène), 🧺 Flux économiques (pôles lumineux, marchandises des mornes et de la RN4 vers le marché). Mandat de 24 mois.

Les chantiers terminés se voient dans la scène : lampadaires solaires, panneaux sur l'hôpital, reboisement des mornes, zones inondables sécurisées.

## Données

- `data/jacmel3d.js` (vue 3D, ~2,1 Mo) : relief réel (tuiles d'altitude Terrarium, SRTM et bathymétrie, AWS Open Data),
  occupation du sol (ESA WorldCover), 14 500 emprises de bâtiments en ville et 77 600 maisons dans les sections rurales,
  routes, rivières, côte, piste de l'aéroport et wharfs (© contributeurs OpenStreetMap, ODbL ; Microsoft et Google
  pour une partie des bâtiments ; le tout via Overture Maps). **Les hauteurs des bâtiments sont estimées.**
- `data/commune.json` (logique du jeu, vue 2D) : lieux, zones, réseau électrique, flux économiques. Le contour de la commune,
  la côte, la RN4, la Grande Rivière, la Gosseline et la section de Marbial y sont réels ; les lieux marqués `approx: true`
  et les zones de jeu (zones inondables, centre historique) sont approximatifs.

Régénération (Python 3 avec `pyarrow shapely numpy pillow`) :

```bash
python3 tools/build_real_data.py --cache ../cache-jacmel
```

```bash
node tools/build_data.mjs
```

Règles du projet : voir [CLAUDE.md](CLAUDE.md).
