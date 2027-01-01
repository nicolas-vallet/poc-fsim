# Composants et données de tiers

| Élément | Usage | Conditions |
| --- | --- | --- |
| [JSBSim](https://github.com/JSBSim-Team/jsbsim) | dynamique de vol, compilée en WebAssembly | LGPL 2.1 |
| `@0x62/jsbsim-wasm` | paquet qui fournit ce WebAssembly | MIT pour l'enveloppe, LGPL 2.1 pour le binaire |
| `third_party/jsbsim` | avion C172P, moteur et hélice d'origine | voir la note ci-dessous |
| [Three.js](https://threejs.org) | rendu | MIT |
| [B612](https://fonts.google.com/specimen/B612) | police, chargée depuis Google Fonts | SIL OFL 1.1 |
| Copernicus DEM GLO-30 | relief | © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par l'Union européenne et l'ESA, tous droits réservés |
| Sentinel-2 | images du sol | contient des données Copernicus Sentinel modifiées, 2025 et 2026 |
| ESA WorldCover 2021 v200 | nature du sol | CC BY 4.0, © ESA WorldCover project, contient des données Copernicus Sentinel modifiées |
| [OurAirports](https://ourairports.com/data/) | aérodromes et balises | domaine public |
| [Open-Meteo](https://open-meteo.com) | météo réelle | données CC BY 4.0, usage non commercial du service gratuit |

## Note sur l'avion

Le fichier C172P de JSBSim porte la mention « This model is not to be sold ». `aircraft/c172s` en dérive et garde cette condition : **l'avion ne peut pas être vendu**, seul ou avec le jeu. Ces fichiers sont des données à part, hors de la GPLv3 du code. Le modèle n'est pas approuvé par le constructeur.

Les voies de circulation, aires et bâtiments des aérodromes ont été tracés à partir des images Sentinel-2. Aucune carte de l'AIP argentin, français, suisse ou italien n'a été recopiée. Le profil en long de la piste de Courchevel (134 m à 12,5 %, 280 m à 18,7 %, 122 m à 0,45 %) vient de la fiche publique « Altiport » de la DIRCAM.
