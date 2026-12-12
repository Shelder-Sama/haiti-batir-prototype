# Jacmel : Bâtir ensemble

Jeu éducatif de gestion territoriale, ultra-léger (HTML + CSS + JavaScript vanilla, Leaflet embarqué, Canvas 2D).
Vous incarnez le maire de la commune de **Jacmel** (Sud-Est, Haïti).

## Lancer le jeu

```bash
python3 -m http.server 8000
```

puis ouvrez http://localhost:8000. On peut aussi ouvrir `index.html` directement (les données sont alors lues depuis `data/commune.js`).
Le fond de carte OpenStreetMap demande une connexion ; sans elle, les données de la commune restent affichées.

## Comment jouer

1. **Enquêter** : cliquez sur les lieux marqués **?** (3 jours d'enquête par mois). Les problèmes cachés rejoignent le **Carnet du Maire**.
2. **Agir** : après 3 découvertes, lancez des chantiers depuis l'onglet **Chantiers**.
3. **Financer** : prêt bancaire (aval de la tutelle, ≈18 %/an), appel transparent à la diaspora (fonds affectés), konbit citoyen (−40 % de coût sur les chantiers à forte main-d'œuvre).
4. **Fin du mois** : recettes (FGDCT, CFPB, patente, marché), salaires, entretien, événements (saison cyclonique, carnaval, pénuries…).

Calques : 💧 Eau & risques d'inondation, ⚡ Énergie, 🧺 Flux économiques. Mandat de 24 mois.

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
