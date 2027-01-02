# Composants et données de tiers

| Élément | Usage | Conditions |
| --- | --- | --- |
| [JSBSim](https://github.com/JSBSim-Team/jsbsim) | dynamique de vol, compilée en WebAssembly | LGPL 2.1 |
| `@0x62/jsbsim-wasm` | paquet qui fournit ce WebAssembly | MIT pour l'enveloppe, LGPL 2.1 pour le binaire |
| `third_party/jsbsim` | avion C172P, moteur et hélice d'origine | voir la note ci-dessous |
| [Three.js](https://threejs.org) | rendu | MIT |
| [d3-celestial](https://github.com/ofrohn/d3-celestial) | position, éclat et couleur des étoiles | BSD 3 clauses, voir `third_party/d3-celestial/LICENSE` |
| [A32NX de FlyByWire Simulations](https://github.com/flybywiresim/aircraft), commit `c395c8c` | tracés et disposition des écrans PFD, ND et ECAM de l'A320, vitesses caractéristiques par masse, police `data/fonts/ECAMFontRegular.ttf` ; code réécrit pour ce jeu, sans les modèles 3D ni aucun élément de Microsoft | GPL 3, © FlyByWire Simulations et ses contributeurs |
| [B612](https://fonts.google.com/specimen/B612) | police, intégrée à la page (`data/fonts`, licence dans `B612-LICENSE.txt`) | SIL OFL 1.1 |
| Copernicus DEM GLO-30 | relief | © DLR e.V. 2010-2014 et © Airbus Defence and Space GmbH 2014-2018, fourni par l'Union européenne et l'ESA, tous droits réservés |
| Sentinel-2 | images du sol | contient des données Copernicus Sentinel modifiées, 2025 et 2026 |
| IGN : RGE ALTI, BD ORTHO, BD TOPO | relief, photos aériennes des aérodromes, voies, aires et bâtiments en France | © IGN, [Licence Ouverte 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/) |
| [OpenStreetMap](https://www.openstreetmap.org/copyright), par [Overture Maps](https://overturemaps.org), version 2026-12-16.0 | voies, points d'arrêt, postes et portes des aérodromes de Provence et de Corse (`data/provence/airports.json`, `data/corse/airports.json`, qui restent sous cette licence) | ODbL 1.0, © les contributeurs d'OpenStreetMap |
| swisstopo : swissALTI3D, SWISSIMAGE | relief et photos aériennes de Sion | © swisstopo, données ouvertes avec mention de la source |
| ESA WorldCover 2021 v200 | nature du sol | CC BY 4.0, © ESA WorldCover project, contient des données Copernicus Sentinel modifiées |
| [OurAirports](https://ourairports.com/data/) | aérodromes et balises | domaine public |
| Base de balises de Robin Peel (X-Plane), fichier `nav.dat` de [FlightGear](https://gitlab.com/flightgear/fgdata), cycle 2013.10 | ILS, radiobornes, portée des balises | GPL 2 ou ultérieure, © 2013 Robin A. Peel |
| [Open-Meteo](https://open-meteo.com) | météo réelle | données CC BY 4.0, usage non commercial du service gratuit |

## Note sur les avions

Le fichier C172P de JSBSim porte la mention « This model is not to be sold ». `aircraft/c172s` en dérive et garde cette condition : **l'avion ne peut pas être vendu**, seul ou avec le jeu. Ces fichiers sont des données à part, hors de la GPLv3 du code. Le modèle n'est pas approuvé par le constructeur.

Les voies de circulation, aires et bâtiments des aérodromes français viennent de la BD TOPO, complétée par OpenStreetMap en Provence et en Corse ; ceux des autres pays ont été tracés à partir des images Sentinel-2. Aucune carte de l'AIP argentin, français, suisse ou italien n'a été recopiée. La composition du balisage lumineux (rampes, PAPI, éclats, intervalles) est relevée dans le texte des AIP français, suisse et italien, section AD 2.14. Le profil en long des altiports est lu dans RGE ALTI ; celui de Courchevel a été comparé à la fiche publique « Altiport » de la DIRCAM (18,7 % publiés, 18,9 % mesurés).

L'A320neo (`aircraft/a320neo`) n'utilise pas le modèle A320 de JSBSim : ses données sont écrites par `tools/make_a320neo.mjs` à partir de valeurs publiées. Il n'est ni approuvé ni soutenu par Airbus, et sa livrée est inventée.
