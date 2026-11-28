# Night Desk - asset licences

Every third-party asset shipped in the build is listed here (`security.md` requires it). Add a row before adding an asset.

## Fonts

All fonts are self-hosted as woff2 in `src/theme/fonts/`. No font request goes to a third party. Each licence text sits beside the files.

| Family | Weights | Used for | Source | Licence | Licence file |
|---|---|---|---|---|---|
| Bodoni Moda | 500, 700 | Headings, plates, small capitals (`--nd-font-display`) | Fontsource 5.3.0 package `@fontsource/bodoni-moda` | SIL Open Font License 1.1 | `src/theme/fonts/OFL-bodoni-moda.txt` |
| Newsreader | 400, 600 | Body and controls (`--nd-font-ui`) | Fontsource 5.3.0 package `@fontsource/newsreader` | SIL Open Font License 1.1 | `src/theme/fonts/OFL-newsreader.txt` |
| IBM Plex Mono | 400, 600 | Ledger entries and booking codes (`--nd-font-mono`) | Fontsource 5.3.0 package `@fontsource/ibm-plex-mono` | SIL Open Font License 1.1 | `src/theme/fonts/OFL-ibm-plex-mono.txt` |
| Night Desk Blood Script | 400 | The lead guest's name signed in blood (`--nd-font-script`) | A subset of Meddon, renamed | SIL Open Font License 1.1 | `src/theme/fonts/OFL-meddon.txt` |

The OFL allows a modified, renamed subset of a font under the same licence. The Meddon subset is renamed for that reason.

## Sound

No audio file is shipped. Every cue (`door-knock`, `key-jingle`, `pen-scratch`, `hand-slap`, `thumb-press`, `door-tap`, `coin-drop`) and the ambient bed are synthesised in the browser with the Web Audio API from oscillators and generated noise (`src/sound/`). Nothing is sampled.

## Images and illustration

No photograph, logo or raster image is committed. The hall, the doors, the raked marks, the blood, the ferry and the Deed are drawn with CSS, SVG and canvas code in this repository. Hotel photographs appear at runtime only, from the partner API, and are never stored in the repo or in fixtures.

## Icons and favicon

None from a third party.
