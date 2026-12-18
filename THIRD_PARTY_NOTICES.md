# Third-Party Notices

Este archivo consolida los créditos y licencias de los recursos de terceros usados en la vista 3D. La licencia del proyecto es MIT; los recursos abajo son CC0/OFL según se declara en su documentación original.

## Fuentes y modelos 3D

# Créditos de Oficina 3D · paso 2A

- **Universal Base Characters (Standard)** y **Universal Animation Library (Standard)**, Quaternius. Las fichas oficiales declaran «Free to use in personal, educational and commercial projects. (CC0 License)». Los ZIP incluyen «CC0 1.0 Universal (CC0 1.0) Public Domain Dedication». Se descargaron de las publicaciones de Quaternius en itch.io, enlazadas desde su sitio.
  - https://quaternius.com/packs/universalbasecharacters.html
  - https://quaternius.com/packs/universalanimationlibrary.html
  - https://quaternius.itch.io/universal-base-characters
  - https://quaternius.itch.io/universal-animation-library
- **Furniture Pack 1.0**, Kenney. La ficha de Kenney declara «Creative Commons CC0». La descarga es la publicación original de la cuenta del autor en OpenGameArt, conservada con su licencia «License: (Creative Commons Zero, CC0)».
  - https://kenney.nl/assets/furniture-kit
  - https://opengameart.org/content/furniture-kit
- **Space Station Kit 1.0**, Kenney. La página oficial del autor declara «License: Creative Commons CC0» y el archivo `License.txt` del paquete incluye: «License: (Creative Commons Zero, CC0) http://creativecommons.org/publicdomain/zero/1.0/ — You can use this content for personal, educational, and commercial purposes. Support by crediting 'Kenney' or 'www.kenney.nl' (this is not a requirement)».
  - https://kenney.nl/assets/space-station-kit
- **Space Kit 2.0**, Kenney. La página oficial del autor declara «License: Creative Commons CC0» y el archivo `License.txt` del paquete incluye: «License: (Creative Commons Zero, CC0) http://creativecommons.org/publicdomain/zero/1.0/ — This content is free to use in personal, educational and commercial projects. Support us by crediting Kenney or www.kenney.nl (this is not mandatory)».
  - https://kenney.nl/assets/space-kit
- **City Kit Commercial (2.1)**, Kenney. La página oficial del autor declara «License: Creative Commons CC0» y el archivo `License.txt` del paquete incluye: «License: (Creative Commons Zero, CC0) http://creativecommons.org/publicdomain/zero/1.0/ — You can use this content for personal, educational, and commercial purposes».
  - https://kenney.nl/assets/city-kit-commercial
- **Nature Kit (2.1)**, Kenney. La página oficial del autor declara «License: Creative Commons CC0» y el archivo `License.txt` del paquete incluye: «License: (Creative Commons Zero, CC0) http://creativecommons.org/publicdomain/zero/1.0/ — This content is free to use in personal, educational and commercial projects».
  - https://kenney.nl/assets/nature-kit
- https://creativecommons.org/publicdomain/zero/1.0/

## Archivos usados

| Fuente | SHA-256 del ZIP original |
|---|---|
| Universal Base Characters Standard (`quaternius-characters.zip`) | `fdbf1804c90dfc1ea03e992bff7da2dfd1a79318e13270a660180f9308455f40` |
| Universal Animation Library Standard (`quaternius-animations.zip`) | `cc73fc4e495b82958207316596317a3f40b9fa38065bde1027937452da537724` |
| Furniture Pack 1.0 (`kenney-furniture.zip`) | `68afa4e6dc8a53942379fb47f1e84ec735d46b77bb1c1ceb968e245693dde067` |
| Space Station Kit 1.0 (`kenney-space-station.zip`) | `215e79bd5415cff93665183390f0343ed9acf87780306331013b78520170c6d8` |
| Space Kit 2.0 (`kenney-space-kit.zip`) | `d5d7cdf2635ed5a43a9187deaf409b6f47484e402321128341d3c3698e9ef4d9` |
| City Kit Commercial 2.1 (`kenney-city-commercial.zip`) | `f8b09b081c2bb88bcc126e2dec1cb40fd0dad7e7e591b6c26aaefe96fb35276b` |
| Nature Kit 2.1 (`kenney-nature-kit.zip`) | `fa7974a0d342bfe63c38664ba9f8ec1a4aab8ea25f099bdc56870e33588c4d9d` |

Los GLB incluyen las dos mallas adultas Superhero (femenina y masculina), el rig y cinco peinados del paquete Standard. Se quitaron las texturas de exportación para usar materiales y ropa por color en la escena. Los objetos de rol, gafas, pasador, detalles de ropa, arquitectura e iluminación son geometría propia. Solo se encontró una ficha individual aprobada, la de Kira. Para el resto, pelo y ropa son propuestas del paso 2A a partir de su papel y acento.

Las bases vienen sin clips. Del GLB de la biblioteca se aislaron pistas de `Idle_Loop`, `Walk_Loop`, `Sitting_Enter`, `Sitting_Idle_Loop`, `Sitting_Exit`, `Interact` y `PickUp_Table`. En 2A la salida de silla se resuelve con el fundido hacia caminata. La biblioteca comprobada no contiene clips específicos de teclear, dormir, apoyarse en la barandilla o manipular cada objeto. La escena añade el tecleo, las miradas y el descanso por código y adapta los gestos genéricos disponibles.

## Ajustes del paso 2B

Se reutilizan las mallas CC0 descargadas del canal de Quaternius descrito arriba. La geometría del torso pierde volumen en pecho y espalda y cada personaje tiene una anchura, altura y profundidad propias. Se mantienen el rig, los peinados y los acentos ya aprobados. El tecleo calcula la posición de los brazos a partir del teclado y de la postura sentada. Los objetos nuevos del laboratorio y las vistas de la ciudad se dibujan en código.

## Ajustes del paso 2C

Se restauró la superficie original de las mallas de Quaternius. Las proporciones del rig distinguen las complexiones. El material dibuja el cuello de cada prenda sin mover vértices. Los objetos de las rutinas, los movimientos de manos y postura, la gata y su cojín, la mesa de orquestación y la proyección de luz del ventanal se crearon en código. Se reutiliza el clip CC0 `Idle_Loop` de la biblioteca citada arriba.

## Tipografía (SIL OFL 1.1)

Las fuentes servidas localmente en `web/public/fonts/` (con el texto íntegro de su licencia en `web/public/fonts/LICENSE-OFL.txt`) se distribuyen bajo la **SIL Open Font License 1.1**:

- **UnifrakturMaguntia** — Copyright (c) 2010 j. 'mach' wust (nombre de fuente reservado `UnifrakturMaguntia`) y Copyright (c) 2009 Peter Wiegel; originada en `branding-caos/fonts` (`web/public/fonts/unifrakturmaguntia.woff2`), utilizada en el rótulo gótico `caos` y el monograma.
- **EB Garamond** — Copyright 2017 The EB Garamond Project Authors (Georg Duffner y Octavio Pardo; `web/public/fonts/ebgaramond.woff2`), utilizada en títulos y voz humana de la interfaz de escena.
- **JetBrains Mono** — Copyright 2020 The JetBrains Mono Project Authors (`web/public/fonts/jetbrainsmono.woff2`), utilizada en contadores, estados y lecturas técnicas.

## Piloto central y laboratorio tecnológico horneado (paso 4A y paso 4B · Checkpoint 1)

La composición estática horneada (`web/public/prueba3d/piloto/`) integra modelos CC0 de **Furniture Pack 1.0**, **Space Station Kit 1.0** y **Space Kit 2.0** de Kenney (acreditados arriba con sus citas de licencia y hashes SHA-256) junto con texturas PBR e iluminación HDRI de **Poly Haven**. Poly Haven declara «Our assets are all licensed as CC0» en su [página oficial de licencia](https://polyhaven.com/license). Las fichas de [Slate Floor](https://polyhaven.com/a/slate_floor) de Dimitrios Savva, [Blue Metal Plate](https://polyhaven.com/a/blue_metal_plate) de Rob Tuytel y [Studio Small 08](https://polyhaven.com/a/studio_small_08) de Sergej Majboroda indican «CC0 License». Se descargaron en sus variantes 1K del CDN oficial que publica la API de Poly Haven.

| Archivo de origen | SHA-256 |
|---|---|
| `slate_floor_diff_1k.jpg` | `ca47f5ba941cca29af7c7c16f7c6e7a8ba9dbdeb440e26c7a166d2f3bae9ace5` |
| `slate_floor_nor_gl_1k.jpg` | `428be8ac8b4a389624eacfce2072754536949eca4323e7fd6ab0a5b5eb49ed7c` |
| `slate_floor_rough_1k.jpg` | `795037d7945b75410cbfc4a8af9088a53ec0efdff7eacf53701da22c16298b42` |
| `blue_metal_plate_diff_1k.jpg` | `a0162bffce47d4a35613a12af22571b28c18412dc5805cbb69eac343554ef750` |
| `blue_metal_plate_nor_gl_1k.jpg` | `970f0273c9e2e3b4fc8338bfd58a28c413b70ac4d1734d9dc8a136724bde56e6` |
| `blue_metal_plate_rough_1k.jpg` | `37168cf57144db28dd0743dab47fbebc09147fac919d5e2b5610b069c0b13a46` |
| `studio_small_08_1k.hdr` | `f6a989f89432eb4eee3191364a9c1ceed195c4ec3544173a3c04fd96cb91d0ba` |

### Modelos CC0 extraídos e integrados por `web/tools/lab-bake/run.py`
- De `kenney-furniture.zip`: `computerMouse.obj`, `speakerSmall.obj`, `books.obj`, `laptop.obj`, `computerScreen.obj`, `loungeSofa.obj`, `loungeChairRelax.obj`, `loungeChair.obj`, `tableCoffeeGlass.obj`, `lampRoundTable.obj`, `sideTable.obj`, `rugRounded.obj`.
- De `kenney-space-station.zip`: `computer-system.obj`, `computer-wide.obj`, `computer-screen.obj`, `computer.obj`, `container-tall.obj`, `container-wide.obj`, `container-flat.obj`, `display-wall-wide.obj`, `display-wall.obj`, `pipe.obj`, `pipe-bend.obj`, `pipe-ring.obj`, `rail-narrow.obj`, `table-display.obj`, `table-display-small.obj`, `table-display-planet.obj`, `table-inset.obj`, `table-inset-small.obj`, `structure-panel.obj`, `wall-detail.obj`, `floor-panel.obj`.
- De `kenney-space-kit.zip`: `machine_generator.obj`, `machine_generatorLarge.obj`, `machine_barrel.obj`, `machine_wireless.obj`, `machine_wirelessCable.obj`, `desk_computer.obj`, `desk_computerCorner.obj`, `desk_computerScreen.obj`, `pipe_ring.obj`, `pipe_straight.obj`, `pipe_cornerRound.obj`, `satelliteDish_detailed.obj`.
- De `kenney-nature-kit.zip`: `tree_palmDetailedShort.obj`, `plant_bushDetailed.obj`, `plant_bushLarge.obj`, `grass_leafsLarge.obj`, `plant_flatTall.obj`.
- De `kenney-city-commercial.zip`: `building-skyscraper-a.obj`, `building-skyscraper-b.obj`, `building-skyscraper-c.obj`, `building-skyscraper-d.obj`, `building-skyscraper-e.obj`, `building-a.obj`, `building-d.obj`, `building-h.obj` (exportados a `ciudad.gltf` para instanciado de rascacielos).

Las URL de descarga verificadas están en [origen.json](../../tools/lab-bake/origen.json).

## Fuentes tipográficas



Las fuentes incluidas usan SIL Open Font License; véase `web/public/fonts/LICENSE-OFL.txt` y `caos_harness/web/dist/fonts/LICENSE-OFL.txt`.



## Ilustraciones locales



Las dos ilustraciones generadas con OpenAI citadas en `web/src/assets/CREDITOS.md` tienen licencia de redistribución no verificada. No están versionadas en git (`git ls-files` comprobado en `longhorizon-v1`) y no forman parte de la compilación pública, que usa `oficina-plano.svg` bajo MIT.
