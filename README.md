# Simulateur de vol : Alpes, Provence, Corse et Salta

Simulateur de vol réaliste dans une page web. Un **Cessna 172S** à aiguilles et un **Airbus A320neo** à écrans volent de la **Provence** à la **Corse**, par-dessus la mer, dans les **Alpes du Nord** (Annecy, Mont-Blanc, Courchevel, Chambéry, Genève, Sion, Aoste) ou autour de **Salta**, dans le nord-ouest argentin. L'avion et la région se choisissent dans l'onglet Départ : décollage, montée, croisière, tour de piste, approche, atterrissage et bilan au toucher.

Ne convient pas à l'entraînement réel ni à la navigation.

## Construire et jouer

Il faut Node.js 20 ou plus.

```sh
npm ci
npm run build     # écrit dist/index.html (environ 3 Mio) et dist/data/<région>/
npm run build -- --complet     # ajoute dist/simulateur-complet.html, toutes les régions en un fichier ; --complet=mediterranee : Provence et Corse seules
npm test
```

Ouvre `dist/index.html` dans un navigateur récent, sur un ordinateur avec une bonne carte graphique. La page charge les données de la région choisie depuis `dist/data`, à garder à côté d'elle ; cela marche aussi sans serveur. Seule la météo réelle (Open-Meteo) demande le réseau.

Quand le jeu est publié comme artefact Claude, la page n'a pas le droit de joindre Open-Meteo. Elle prend alors le temps habituel du mois et de l'heure, le dit, et accepte un METAR collé.

## Commandes du Cessna

| Touche | Action |
| --- | --- |
| Flèches | manche (bas pour cabrer) |
| A, D | palonnier (touches Q et D en AZERTY) |
| F1, F4 | gaz : coupés, à fond |
| F2, F3 | gaz : réduire, augmenter |
| F5, F8 | volets : rentrés, sortis au maximum |
| F6, F7 | volets : rentrer, sortir d'un cran |
| T | compenser à l'effort actuel |
| Début, Fin | compensateur de profondeur |
| B, P | freins, frein de parc |
| J, K | appauvrir, enrichir le mélange |
| S | démarreur |
| Y | manche à la souris |
| 1 à 7, C | regards dans le cockpit (5 : les radios, 6 : le GPS, 7 : le pilote automatique), vue extérieure |
| M | carte et plan de vol |
| L | éclairage du cockpit, à chaque appui : éteint, instruments seuls, instruments et cabine, éteint |
| Z | pilote automatique : engager, débrayer |
| G, H | fiche de phase ; chiffres (dans le cockpit) ou instruments (en vue extérieure) |
| R, Espace, Échap | recommencer, pause, options |

## Commandes de l'A320neo

| Touche | Action |
| --- | --- |
| Flèches | manche latéral. Lâché, l'avion garde sa pente et son inclinaison. Un appui bref donne un petit ordre |
| F1, F4 | manettes au ralenti, à TO GA. Au sol et au ralenti, F1 encore : inversion de poussée |
| F2, F3 | reculer, avancer les manettes, avec arrêt à chaque cran (ralenti, CL, FLX MCT, TO GA) |
| F5 à F8 | becs et volets : rentrés, un cran de moins, un cran de plus, FULL |
| E, X, U | train, aérofreins (armer, sortir, rentrer), freinage automatique |
| Z, N, O | pilote automatique, automanette, approche (APPR) |
| V | échelle de l'écran de navigation |
| A, D, B, P | palonnier, freins, frein de parc |
| 1 à 8 | devant, écrans, gauche, droite, pédestal, ECAM, panneau du pilote automatique, plafond |

Les autres touches (C, M, L, G, H, R, Espace, Échap, Y) sont communes aux deux avions. À la souris : molette sur un bouton pour le tourner (Maj : dix fois plus vite), clic pour le pousser (laisser faire les ordinateurs), Maj + clic pour le tirer.

Sur Mac, maintenir `fn` avec F1 à F8, ou activer « Utiliser les touches F1, F2, etc. comme des touches de fonction standard » dans les réglages du clavier.

Les boutons du tableau de bord se manient à la souris. Joystick et manette se règlent dans Options, Commandes.

## Airbus A320neo

`src/aircraft/a320/` contient tout l'avion. Le modèle de vol (`aircraft/a320neo`, écrit par `tools/make_a320neo.mjs`) est le nôtre : masses, dimensions, poussées et consommations publiées de l'A320-251N, réglé sur les vitesses caractéristiques. Il tourne dans JSBSim, comme le Cessna.

La voilure (`wings.js`) est taillée dans un seul profil : becs, volets, ailerons, aérofreins et gouvernes de l'empennage sont des morceaux de ce profil, articulés sur leur vraie charnière, et `test/wings.test.mjs` vérifie qu'aucun ne dépasse rentré, ni ne s'écarte ou ne traverse l'aile sorti. Les formes de la cabine sont dans `cabin.js`, et `fuse.js` réunit ce qui ne bouge pas pour soulager la carte graphique. Le paysage est calculé avec un budget fixe de pixels, le cockpit à la pleine résolution de l'écran (`fit()` dans `main.js`).

- `fctl.js` : commandes de vol électriques en loi normale (facteur de charge et taux de roulis commandés, compensation automatique, protections d'incidence, d'assiette, d'inclinaison et de vitesse, mode d'arrondi), aérofreins, freinage automatique.
- `autoflight.js` : directeur de vol, pilote automatique et automanette (SRS, CLB, OP CLB, DES, V/S, ALT, NAV, HDG, LOC, G/S, LAND, FLARE, ROLL OUT, remise des gaz, A.FLOOR).
- `pfd.js`, `nd.js`, `ecam.js` : écrans dessinés d'après l'A32NX de FlyByWire Simulations. `warn.js` : hauteurs annoncées, proximité du sol, alarmes.
- `cockpit.js`, `airframe.js`, `sound.js`, `hands.js`, `craft.js` : cockpit, cellule, sons, touches, départs et fiches.

## Finesse variable selon les régions

Le moteur ne connaît aucune région. Chacune a son dossier `data/<région>` : `region.json` (origine du repère, heure, climat, neige, départs), `catalog.json`, `airports.json` et `navaids.json`. Dans le catalogue, chaque source déclare sa couche (relief, image, nature du sol), son emprise, sa finesse, sa priorité et sa licence. Sous chaque point, la source de plus haute priorité gagne, avec un fondu aux bords, et le découpage du terrain va plus ou moins profond selon ce qui existe. 

| Région | Zones fines | Ailleurs dans la région |
| --- | --- | --- |
| Alpes du Nord, 150 × 167 km | relief à 5 m et photo aérienne à 2,5 m autour de 11 aérodromes (Annecy, Chambéry, Courchevel, Méribel, Megève, L'Alpe d'Huez, Annemasse, Albertville, Le Versoud, Challes, Sion) ; relief à 15 m et image à 10 m : Mont-Blanc, Annecy, Chambéry, Tarentaise ; relief à 15 m et image à 15 m : Oisans ; image à 10 m : Genève | relief à 60 m, image à 37 m |
| Provence et Côte d'Azur, 240 × 204 km | relief à 5 m et photo aérienne à 2,5 m autour de Nice, Marseille, Avignon, Cannes, La Môle, Le Castellet, Aix, Gap, Cuers et Barcelonnette ; relief à 5 m et image à 10 m autour de Hyères, Istres, Salon et Le Luc, que l'IGN floute ; zones intermédiaires : Nice, Marseille, Verdon, Toulon, Saint-Tropez, Ubaye, Durance, Mercantour, Ventoux | relief à 73 m |
| Corse, 145 × 248 km | relief à 5 m et photo aérienne à 2,5 m autour d'Ajaccio, Bastia, Calvi, Figari, Propriano et Corte ; image à 10 m à Solenzara ; zones intermédiaires : Ajaccio, Balagne, Corte, Bastia, sud de l'île | voir `catalog.json` |
| Salta, 177 × 244 km | relief à 30 m et image à 10 m : Salta | relief à 139 m, image à 58 m |

Le relief français vient de l'IGN (RGE ALTI), celui de Sion de swisstopo, le reste du modèle mondial Copernicus. Les images viennent de Sentinel-2 : 24 juillet 2026 pour les Alpes, 2 juillet pour la Provence, 31 juillet et 7 août pour la Corse, et les photos aériennes des aérodromes sont accordées à ses couleurs. Hors de l'été, une limite de la neige moyenne, calculée d'après la date, blanchit le relief : ce n'est pas l'enneigement du jour.

Une région au bord de la mer déclare ses côtés ouverts sur le large (`open`, par exemple `"s"` ou `"nsew"`) : la mer y continue sans fin. Toucher l'eau est un accident.

### Plusieurs cartes, une seule région

`data/mediterranee` réunit la Provence et la Corse : `parts` nomme les régions qu'elle assemble, et son propre catalogue n'ajoute qu'un fond commun de 2,6 Mo, de Marseille à la Toscane et au nord de la Sardaigne (relief à 240 m environ). Les données de la Provence et de la Corse ne sont ni copiées ni modifiées. Le repère est centré entre les deux ; les distances est-ouest s'y écartent de 3 % au plus du réel. Le temps réel est celui de la rive la plus proche.

`src/world/stream.js` ne garde en mémoire que ce qui est à portée : les fonds à moins de 75 km de l'avion, les zones fines à moins de 32 km. Le reste arrive en vol, par tranches de quelques millisecondes, et repart une fois dépassé.

### Mer et bateaux

Aucune image de la mer n'est enregistrée (`src/world/sea.js`). La distance à la côte est mesurée sur le vrai trait de côte, et le fond descend plus ou moins vite selon que la côte est plate ou raide : c'est une estimation, pas une carte marine. La lumière est absorbée à l'aller et au retour, sur du sable ou des herbiers, d'où le turquoise près du bord et le bleu profond au large. La surface additionne six trains de vagues réglés par le vent, avec risées, traînées lisses, moutons, ressac, reflet du ciel, des nuages, du soleil et de la lune.

Les bateaux (`src/world/boats.js`) sont calculés d'après l'heure : ferries et cargos sur les routes `lanes` de `region.json`, voiliers, vedettes et pêcheurs près des côtes. Chacun a son sillage et, la nuit, les feux du règlement (rouge à bâbord, vert à tribord, blancs de tête de mât et de poupe) visibles selon leur secteur. Les routes sont plausibles ; ni compagnies ni horaires ne sont réels.

### Grands aéroports

Nice, Marseille, Hyères, Avignon, Cannes, Ajaccio, Bastia, Calvi et Figari sont relevés en détail : bâtiments à leur vrai contour et à leur vraie hauteur, voies nommées, points d'arrêt avec leurs marques et leurs panneaux, postes de stationnement, avions garés (dessinés par nous, sans vraie compagnie), seuils décalés. La carte (M), agrandie, en montre le plan avec les noms.

`tools/fetch_overture.py` lit OpenStreetMap, `tools/build_coast_airports.py` y joint l'AIP et les postes relevés sur photo, puis `tools/build_airports.py <région>` ajoute revêtements, bâtiments et profils de l'IGN. Champs : `major`, `taxi` (`name`), `holds`, `stands`, `gates`, et par extrémité de piste `disp`, la distance du seuil décalé en mètres.

Pour ajouter une région : ajouter ses sources dans `tools/build_data.py` et ses scènes dans `tools/scenes-<région>.json`, lancer `npm run data -- <région>`, écrire les trois autres fichiers (pour un aérodrome français, `tools/build_airports.py` reprend voies, aires, bâtiments et profil des altiports dans la BD TOPO de l'IGN), puis la nommer dans `data/regions.json`. `npm test` vérifie la cohérence des pistes, du relief et des départs (Python 3 avec `rasterio`, `numpy`, `Pillow` et `shapely`).

## Rendu

Une image est faite dans cet ordre : ombres du soleil, monde extérieur, nuages, ombres de contact, cockpit, mesure de la lumière, éblouissement, courbe de film.

- **Lumière** : ombres portées en trois cartes de portée croissante, ombres de contact dehors et dans la cabine, exposition réglée sur la lumière mesurée.
- **Sol** : image agrandie sans gros pixels, roche et herbe proches, rues dans les zones bâties, rivières et lacs animés, neige.
- **Décor** : arbres par essence, maisons à toit en pente, herbe autour de l'avion. Une source de nature du sol peut déclarer `flora` et `habitat` (`andes` par défaut, `alpes`, `provence` ou `corse`).
- **Nuit** : les 5 000 étoiles visibles à l'œil nu, à leur vraie place, et la Voie lactée. Feux de position par secteur, anticollision et éclats ; ils s'allument seuls au crépuscule.
- **Cockpit** : matières usées, cadrans sous verre, voyants d'alarme, pare-soleil, gouttes de pluie qui déforment le paysage.

Options, Qualité règle la finesse des ombres, la quantité d'herbe et la résolution. Le réglage automatique, actif par défaut, change de niveau selon la fluidité.

## Balisage lumineux

Chaque feu a sa couleur, son faisceau et sa place : bords blancs puis jaunes sur les 600 derniers mètres (le tiers d'une piste courte), seuil vert, extrémité rouge, axe, rampe d'approche, éclats de seuil, PAPI, bleu sur les voies. De nuit, les feux de bord éclairent un peu la piste et ses marques. Leur intensité baisse moins vite avec la distance que la loi physique, pour rester lisible à l'écran : c'est un choix, pas une mesure.

`airports.json` déclare ce qui existe. Par piste : `lights`, `papi`, `edge` (intervalle des feux de bord, 60 m par défaut), `centre` (intervalle des feux d'axe). Par extrémité : `approach` (`["cat1", 900]`, `["simple", 420]`, ou `[]` pour aucune ; sans rien, la piste principale en a une simple de 420 m), `bars` (barres de seuil), `flash` (éclats), `touchdown` (zone de toucher), `papi` (angle, sinon `glide`), `papiBoth` (PAPI des deux côtés), `disp` (seuil décalé : bords rouges avant lui). `papi: 0` : pas de PAPI de ce côté.

| Aérodrome | Source |
| --- | --- |
| Annecy, Chambéry | AIP France, AD 2 (2026) |
| Nice, Marseille, Hyères, Avignon, Cannes, Ajaccio, Bastia, Calvi, Figari | AIP France, AD 2 (2026) ; longueur de la rampe de Nice illisible, 420 m supposés |
| Sion | AIP Suisse, AD 2 LSGS, édition non vérifiée |
| Aoste | AIP Italie, AD 2 LIMW (2020) |
| Genève, Annemasse, Salta, Jujuy | supposé d'après la catégorie de la piste et l'ILS, à vérifier |

## Radionavigation

| Instrument | Ce qui est simulé |
| --- | --- |
| VOR (NAV 1, NAV 2) | radial, ±10° pleine échelle, TO et FROM, cône de silence, légères ondulations |
| ILS (NAV 1, avec plan) | axe réglé à 210 m de large au seuil, plan propre à chaque terrain, drapeaux, faisceau arrière, faux plan au triple de l'angle |
| DME | distance oblique, vitesse, délai d'accrochage, NAV 1, HOLD ou NAV 2 |
| ADF | NDB, erreur en virage, flottement de nuit et en limite de portée, mode ANT |
| Radiobornes | voyants O, M, I et leurs tonalités |

Le relief entre la balise et l'avion affaiblit le signal (diffraction sur arête, UIT-R P.526) : au fond d'une vallée, une balise disparaît, et revient en montant. Molette sur une radio : fréquence d'attente ; clic : permuter. Le bouton rond à droite de chaque radio fait entendre l'indicatif en morse. L'onglet Radionav des options liste les balises de la région et les accorde d'un clic.

Les balises sont faites par `tools/build_navaids.py`. Les ILS de Provence et de Corse viennent de l'AIP 2026, sauf ceux des bases militaires ; les autres, d'une base de 2013 corrigée en partie ; l'ILS d'Annecy n'y est pas, car la fiche officielle de 2026 n'en mentionne plus.

## Carte et plan de vol

Touche M. La carte s'ouvre à côté de la vue, le vol continue. Relief teinté par altitude, aérodromes, pistes, balises, faisceaux d'ILS, trace de l'avion.

- Clic sur une balise ou un aérodrome : une fiche, avec un bouton par radio (NAV 1, NAV 2, ADF, DME). Un ILS règle aussi la route.
- « Tracer un plan » : chaque clic ajoute un point. Glisser un point le déplace, glisser un segment y insère un point.
- Sous la carte : route magnétique, distance, durée et relief maximal de chaque segment (1,5 km de part et d'autre), profil du terrain, altitude prévue.
- « GPS sur NAV 1 » : l'aiguille de NAV 1 et le pilote automatique suivent le plan. Le bouton NAV/GPS du tableau de bord et la touche CDI du GPS font la même chose.
- Le plan est commun à la carte et au GPS du cockpit : tracé sur l'une, il se vole avec l'autre.

## GPS du cockpit

En haut de la pile radio, d'après les récepteurs intégrés de classe GNS 530 : il réunit COM 1, NAV 1 (VLOC) et le GPS. Touche 6 pour le regarder de près. Molette sur l'écran : échelle ou choix dans une liste ; clic sur l'écran : page suivante.

| Page ou touche | Contenu |
| --- | --- |
| NAV | rose, écart de route, relèvement, virage à faire, route suivante, plan de descente |
| MAP | carte mobile sur le vrai relief, route en haut ou nord en haut (MENU), 1 à 50 NM, pistes, balises, plan ; CLR l'allège |
| TERRAIN | relief en rouge s'il dépasse l'avion (à 100 ft près), en jaune à moins de 1000 ft dessous |
| NRST | aérodromes les plus proches |
| D▸ | route directe vers un point du plan, un aérodrome ou une balise |
| FPL | plan de vol : ENT vole un segment, CLR supprime, MENU inverse |
| PROC | finale de 5 NM vers une piste, avec plan de descente sur l'aiguille de NAV 1 |
| VNAV | vitesse verticale et moment de la descente vers une altitude choisie |
| OBS | route choisie avec le bouton OBS de NAV 1, sans passer au point suivant |
| CDI, MSG | source de l'aiguille de NAV 1 ; messages |

L'échelle de l'aiguille vaut 2 NM en route, 1 NM à moins de 30 NM d'un bout du plan, 0,3 NM en finale. En mode APR, le pilote automatique suit l'axe puis le plan de descente, jusqu'à 4,5°. Une alerte TERRAIN, puis PULL UP, prévient d'un relief à moins de 60 s puis 30 s devant ; elle se tait près des pistes.

La finale est un alignement géométrique sur la piste, pas une procédure publiée : les obstacles ne sont pas vérifiés. La réception des satellites est parfaite, et la radio COM reste muette.

## Pilote automatique

Le boîtier est au tableau de bord, sous le GPS, visible en vue normale. Ses touches se cliquent, son bouton rond se tourne à la molette ; touche 7 pour le regarder de près. Son afficheur s'éteint si MASTER ou AVIONICS est coupé. En vue extérieure, le même afficheur est dans le bandeau d'instruments.

Modèle à deux axes d'après le KAP 140 du Cessna 172S : ROL, HDG, NAV, APR, REV, VS, ALT, GS, altitude choisie avec alerte, calage propre, compensateur automatique, essai interne à la mise sous tension. Inclinaison de 20° au plus, interception à 45°.

Comme le vrai, il ne connaît pas la vitesse : le pilote garde les gaz, et un ordre de montée trop fort mène au décrochage. En NAV, APR ou REV sur une balise, mettre le repère de cap sur la route pendant que HDG clignote (5 s). Sur le plan de vol, il tourne seul aux points. Un effort sur le manche l'emporte tant qu'il dure ; Z, le bouton rouge du manche ou le compensateur le débrayent. Limites du manuel : 70 à 140 kt, volets 10° au plus, débrayer sous 200 ft sol en approche et 800 ft ailleurs.

Le comportement vient du guide du pilote du KAP 140. Les gains, les vitesses de servo et les seuils de capture sont réglés par essais, faute de valeurs publiées. Le suivi automatique du plan correspond à un GPS avec guidage en roulis, une option sur l'avion réel.

## Organisation

| Dossier | Contenu |
| --- | --- |
| `src/fdm` | JSBSim en WebAssembly, 120 pas par seconde |
| `src/world` | terrain, ciel, nuages, décor, pistes, pluie |
| `src/nav` | balises, masquage par le relief, récepteurs VOR, LOC, plan, DME, ADF, radiobornes, GPS |
| `src/cockpit` | cellule, tableau de bord, cadrans |
| `src/autopilot.js`, `src/nav/plan.js` | pilote automatique, plan de vol et guidage |
| `src/ui` | options, carte, instruments en vue extérieure |
| `src/weather.js`, `src/flight.js` | météo, phases de vol, bilan |
| `aircraft/c172s` | avion généré par `tools/make_c172s.mjs` à partir du C172P de JSBSim |
| `data` | terrain, images, aérodromes et balises préparés |

## Ce qui est vérifié, et ce qui ne l'est pas

`npm test` compare l'avion au manuel du C172S, à 2 550 lb en atmosphère standard : montée 730 ft/min au niveau de la mer et 380 ft/min à 8 000 ft, palier 126 kt et 122 kt, plané d'environ 850 ft/min à 68 kt.

Le pilote automatique est essayé sur ce même modèle de vol : virage et cap, capture d'altitude, plan à trois segments par vent de travers, VOR, ILS de Genève et de Chambéry jusqu'à 200 ft, finale GPS de Genève 22 jusqu'à 200 ft.

Limites connues :

- Le roulement au décollage mesuré est plus long que celui du manuel. Le décollage et l'arrondi restent à juger par un pilote.
- La fluidité n'a pas été mesurée sur une vraie carte graphique. En rendu logiciel, une image coûte 5 à 8 % de plus qu'avant la refonte des graphismes.
- Ni radio avec le contrôle, ni trafic, ni collision avec les arbres et les maisons.
- Hors du cadre de données, le paysage se répète, sauf du côté du large. Au-delà du fond commun de la Méditerranée, seule la mer continue. Ligurie, Toscane et Sardaigne n'ont qu'un paysage grossier, sans aérodrome.
- Les avions garés ne bougent pas et se traversent. Les postes ont été relevés sur photo, leurs noms sont partiels. Aux aérodromes militaires, seuls piste, voies et bâtiments existent.
- Pistes en pente : JSBSim ne connaît qu'un sol horizontal. La traction du poids vers le bas et l'assiette au sol sont ajoutées ; l'angle d'attaque au roulage reste celui d'un sol plat.
- Côté suisse et italien, hors de Sion, le relief reste celui du modèle mondial à 30 m. Les voies et bâtiments de Genève, Sion et Aoste sont tracés sur image, donc approximatifs.
- Hors des aérodromes, les maisons et les arbres sont placés d'après la nature du sol : ce ne sont pas les vrais bâtiments.
- À charger : environ 35 Mio pour les Alpes, 54 pour la Provence, 27 pour la Corse, 9 pour Salta. `npm run build -- --complet=provence,corse` fait un fichier unique avec ces seules régions.
- A320neo : ni pannes, ni lois de pilotage dégradées, ni circuits hydraulique, électrique et pneumatique, ni saisie au MCDU, ni TCAS, ni choix des masses. Les phares n'éclairent pas le sol. Pas d'autre aérodrome que ceux qui ont 1 900 m de piste en dur.

## Feuille de route

1. Région des Alpes, et amélioration des graphismes. Ces deux sujets passent en premier.
2. Autres avions : l'A320neo est là, à approfondir (systèmes, MCDU). Ensuite, DHC-6 Twin Otter.
3. Extension au reste du monde, région par région.

Chaque version arrive par une pull request, intégrée à `main` après essai réel : voir [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Code sous GPLv3 ou ultérieure, voir [LICENSE](LICENSE). Les données et composants de tiers gardent leurs conditions : voir [THIRD_PARTY.md](THIRD_PARTY.md).
