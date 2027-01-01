# Chicxulub Impact

The Chicxulub impact 66 million years ago, seen from the ground and from space.

Live: https://pteroscillator.github.io/chicxulub/

Status: experimental, work in progress (v0.x). Things will change, and some may break.

Three qualities, chosen at the start or later in the side panel:

- Light: pictures made in advance from the 3D view (in `light/`) and blended into each other. For older computers and phones; no looking around and no zoom.
- Standard: the 3D view at a lower resolution.
- High: the 3D view at full resolution, with the landscapes on the ground in 3D (not on phones). Heavy on the graphics card: for a recent computer.

A short speed test suggests one of them. Standard and High need WebGL 2.

Sound: at Albion, in High, not on phones. The engine and the mixes are in `sound/sounds.js`, the recordings in the other files of `sound/`, loaded after START.

The view is a reconstruction: no one observed the impact, and all values are estimates. The sources are listed on the page itself (`sources.html`).

License: MIT, see `LICENSE`. It covers the code of this app, not the third-party data below.

## Third-party code

The shapes of the clouds are adapted from Cloudscape (https://github.com/Fishypants/cloudscape), MIT License, Copyright (c) 2026 Michael Cook; the full notice stands in the code of `index.html`.

## Third-party data

`paleomap.js`: the map of 66 million years ago used in the space views (it also shows in the pictures `light/leo-*` and `light/geo-*`), made from the PALEOMAP PaleoDEMs: Scotese, C. R. and Wright, N. 2018, PALEOMAP Paleodigital Elevation Models (PaleoDEMS) for the Phanerozoic, PALEOMAP Project, https://doi.org/10.5281/zenodo.5460860. Licence CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Changed: the elevation of the Cretaceous-Paleogene boundary map reduced to 8 bits, the crater filled, and the map rotated into the page's frame.

`sound/`: 17 recordings, shortened. 15 are Creative Commons 0 from Freesound, and two of a real forest fire are in the public domain (National Park Service, Jennifer Jerrett). Authors and links: `sources.html`.
