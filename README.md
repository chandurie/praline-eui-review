# Solar Orbiter EUI observing sequences

Every Solar Orbiter EUI Level 2 observing sequence in the released PRALINE inventory, with a generated six-product polar candidate catalogue and one-click loading into JHelioviewer.

The site is live at <https://chandurie.github.io/praline-eui-review/>.

## Credit

**EUI team, Royal Observatory of Belgium (ROB/SIDC).**
Built and maintained by Chandrashekhar Kalugodu (<chandrashekhar.kalugodu@observatory.be>), as part of
[PRALINE](https://gitlab-as.oma.be/sidcpublic/praline_gift_box/-/wikis/home) — PolaR imaging of the Sun At high Latitude IN Euv.

PRALINE is data driven and focussed on the unique EUV images taken at
unprecedented latitudes by the EUI telescopes on Solar Orbiter.

## What is in here

| Path | What it is |
| ---- | ---------- |
| `eui_SequenceWeb/` | EUI sequences and polar candidates |
| `eui_PolarVantageWeb/` | Polar vantage |
| `index.html` | The front page linking both browsers |
| `robots.txt`, `sitemap.xml`, `404.html`, `_headers` | Host files |

It covers **3634 observing sequences**, **824 polar candidates**
and **843429 EUI Level 2 frames**. Built 2026-12-01T23:27:11+00:00.

Every URL in the tree is relative, so it can be served from a domain root or
from a sub-path without rebuilding.

## This repository is generated — do not edit it here

Nothing in this tree is written by hand. It is assembled by
`scripts/EUI_WebSitePublish.py` in the EUI sequence inventory repository and
copied here with `rsync`; the next publish overwrites whatever is edited
here. Page text, styling and layout live in that repository under `web/`,
and the tables and figures are produced by its pipeline.

To contribute a change, work there and republish. Write to chandrashekhar.kalugodu@observatory.be for
access.

## Opening a sequence in JHelioviewer

With JHelioviewer running, the browser hands a sequence to it over SAMP in
Firefox, Chrome and Edge; Chrome asks once for local network access. Safari
cannot do Web SAMP, and every state is also a plain `.jhv` file that can be
downloaded and opened directly.

## Licences

- **Code** — MIT.
- **Derived catalogue** (the sequence inventory, the polar candidate
  catalogue and the tables published with them) —
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Underlying data** — Solar Orbiter/EUI Level 2 products, covered by
  neither: see [Data policy, citation &
  acknowledgements](https://www.sidc.be/EUI/data/latest_release_notes.html) in the EUI release notes.
  Solar Orbiter is a mission of international cooperation between ESA and
  NASA, operated by ESA. The EUI instrument was built by a consortium led by
  the Centre Spatial de Liège, the Royal Observatory of Belgium
  (ROB/SIDC), UCL/MSSL and IAS, with funding from BELSPO/PRODEX,
  the UK Space Agency, CNES and DLR.
- **`samp.js`** — CC0, Mark Taylor; see each bundle's
  `assets/LICENSE-samp.txt`.

The catalogue is a research product, not an official mission data release.

## How to cite

> Chandrashekhar Kalugodu, EUI team, Royal Observatory of Belgium.
> *Solar Orbiter EUI observing sequences.* https://chandurie.github.io/praline-eui-review/
