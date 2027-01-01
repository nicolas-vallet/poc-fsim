# Faire évoluer le simulateur

## Livrer une version

1. Le code nouveau part sur une branche par sujet, créée depuis `main` : `feature/region-alpes`, `feature/graphismes`, `docs/...`. Rien n'est poussé directement sur `main`.
2. Dès qu'une version est générée, elle est poussée et sa pull request est créée, ou actualisée si elle existe déjà. Sa description dit ce qui change, ce qui a été testé, ce qui ne l'a pas été, et donne le lien vers la version à essayer.
3. Nico essaie cette version en conditions réelles.
4. La pull request est intégrée à `main` seulement après son accord explicite.

`main` contient donc toujours la dernière version acceptée.

## Avant de pousser

```sh
npm ci
npm run build     # dist/index.html, moins de 16 Mio pour rester publiable en artefact
npm test
```

- Ouvrir le jeu et vérifier au moins un décollage, une finale et la zone modifiée.
- Ne pas affaiblir un essai pour le faire passer. Un écart avec le manuel de l'avion se corrige dans `tools/make_c172s.mjs`, ou s'explique.
- `dist/` et `node_modules/` ne sont pas versionnés.
- Ni `eval` ni `new Function` dans la page : l'artefact les interdit.
- Toute donnée ou tout composant nouveau est inscrit dans [THIRD_PARTY.md](THIRD_PARTY.md), avec sa licence.

## Ajouter une région

Le terrain ne connaît pas de région : il lit `data/catalog.json`. Il faut ajouter les sources dans `tools/build_data.py`, puis les aérodromes et balises dans `data/airports.json` et `data/navaids.json`.

Ces points sont encore figés sur Salta et sont à rendre propres à chaque région :

| Fichier | Point figé |
| --- | --- |
| `tools/build_data.py`, `tools/scenes.json` | noms de tuiles de l'hémisphère sud et de l'ouest, liste des scènes Sentinel-2 |
| `src/geo.js` | origine du repère local, échelle des longitudes, déclinaison magnétique |
| `src/main.js` | situations de départ, altitude de référence (1 243 m), heure locale |
| `src/weather.js` | climat mensuel, fuseau, coordonnées de la météo réelle |
| `src/world/world.js` | altitude de référence de la base des nuages |
| `src/world/scenery.js` | centre-ville et zone sèche |
| `src/ui/menu.js`, `src/index.html`, `src/cockpit/cockpit.js` | textes |
