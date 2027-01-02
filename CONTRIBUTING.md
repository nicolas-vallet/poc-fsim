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
npm run build     # dist/index.html et dist/data : 32 Mio au plus par fichier, 64 Mio en tout pour un artefact
npm test
```

- Ouvrir le jeu et vérifier au moins un décollage, une finale et la zone modifiée.
- Ne pas affaiblir un essai pour le faire passer. Un écart avec le manuel de l'avion se corrige dans `tools/make_c172s.mjs`, ou s'explique.
- `dist/` et `node_modules/` ne sont pas versionnés.
- Ni `eval` ni `new Function` dans la page : l'artefact les interdit.
- Toute donnée ou tout composant nouveau est inscrit dans [THIRD_PARTY.md](THIRD_PARTY.md), avec sa licence.

## Ajouter une région

Chaque région a son dossier `data/<région>` ; rien n'est plus figé sur Salta dans le code. Les étapes sont dans le [README](README.md#finesse-variable-selon-les-régions).

| Fichier | Contenu |
| --- | --- |
| `tools/build_data.py`, `tools/scenes-<région>.json` | sources (couche, emprise, finesse, priorité) et scènes Sentinel-2 |
| `data/<région>/region.json` | origine du repère, heure, climat, neige, déclinaison, villes, textes, départs ; pour réunir des régions, `parts`, et `lanes` pour les routes des navires |
| `data/<région>/airports.json`, `navaids.json` | aérodromes, et balises (écrites par `tools/build_navaids.py`) |
| `data/regions.json` | liste des régions, la première s'ouvre par défaut |

Une petite zone contenue dans une zone fine porte `nested` dans le catalogue : elle ne sert qu'aux tuiles qui y tiennent en entier. L'immatriculation peinte sur la planche de bord reste argentine dans toutes les régions.
