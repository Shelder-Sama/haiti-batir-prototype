# Jacmel : Bâtir ensemble

Jeu éducatif de gestion territoriale, ultra-léger (HTML + CSS + JavaScript vanilla).
Vue 3D isométrique stylisée avec Three.js, et carte 2D Leaflet en repli pour les machines sans WebGL.
Vous incarnez le maire de la commune de **Jacmel** (Sud-Est, Haïti).

## Lancer le jeu

```bash
python3 -m http.server 8000
```

puis ouvrez http://localhost:8000. On peut aussi ouvrir `index.html` directement (les données sont alors lues depuis `data/commune.js`).
Three.js est chargé depuis le CDN jsDelivr, ou depuis `lib/three/` si le CDN est injoignable : le jeu fonctionne hors ligne.

**Vue 3D** : glisser pour déplacer, clic droit pour pivoter, molette pour zoomer (au doigt : 1 doigt déplace, 2 doigts pivotent et zooment).
Le bouton 🎯 recentre sur le centre historique ; « Vue 2D » bascule vers la carte Leaflet (plus légère), dont le fond OpenStreetMap demande une connexion.

## Comment jouer

1. **Enquêter** : cliquez sur les lieux marqués **?** (3 jours d'enquête par mois). Les problèmes cachés rejoignent le **Carnet du Maire**.
2. **Agir** : après 3 découvertes, lancez des chantiers depuis l'onglet **Chantiers**.
3. **Financer** : prêt bancaire (aval de la tutelle, ≈18 %/an), appel transparent à la diaspora (fonds affectés), konbit citoyen (−40 % de coût sur les chantiers à forte main-d'œuvre).
4. **Fin du mois** : recettes (FGDCT, CFPB, patente, marché), salaires, entretien, événements (saison cyclonique, carnaval, pénuries…).

Calques : 💧 Eau & risques d'inondation (zones inondables en surbrillance), ⚡ Énergie (vue de nuit : quartiers desservis, délestages,
sections rurales au kérosène), 🧺 Flux économiques (pôles lumineux, marchandises des mornes et de la RN4 vers le marché). Mandat de 24 mois.

Les chantiers terminés se voient dans la scène : lampadaires solaires, panneaux sur l'hôpital, reboisement des mornes, zones inondables sécurisées.

## Données

`data/commune.json` contient les données géographiques allégées. L'API Overpass étant inaccessible lors de la génération,
le fichier a été reconstitué à partir des lieux réels (positions approximatives signalées par `approx: true`).
Pour le régénérer depuis OpenStreetMap :

```bash
node tools/fetch_osm.mjs
```

```bash
node tools/build_data.mjs
```

Règles du projet : voir [CLAUDE.md](CLAUDE.md).
