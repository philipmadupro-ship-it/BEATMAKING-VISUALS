# Inspiration

References for U2C looks and transitions. **Only this README is committed.** The media are third-party packs (licences unknown or for personal use), and this repository is public, so the files stay local: `inspiration/**` is gitignored. Put new references in the same folders and add a line here.

Use them for ideas only. Rebuild anything you like in code (seeded, on the grid). Never paste the footage into a film: every frame has to come from the beat (house rules in `CLAUDE.md`).

## transitions/ (analog ink wipes, 3840x2160, 29.97 fps)
| File | Length | What it does | How it could fit U2C |
|---|---|---|---|
| `ANALOG_01.mp4` | 17 frames (0.57 s) | Cream blobs with soft, grainy edges against black ink. They grow and merge until the cream floods the whole frame, then a hard cut to black. | A wipe made from a seeded noise field run through a hard threshold. Coverage steps on 16ths across ½ beat and lands on the drop downbeat. |
| `ANALOG_04.mp4` | 12 frames (0.40 s) | A dark hole with an organic edge on a pale blue-grey ground. It widens frame by frame, then a hard cut to black. | An iris that opens into the incoming shot. Nigredo / white version uses greys only. Use it for the push into a window. |
| `ANALOG_10.mp4` | 10 frames (0.33 s) | A torn tan / cream shape like burnt paper in a dark frame. It flares bright for one frame, then jumps to a new torn shape. | A 1-frame flare on the snare plus a torn mask. Citrinitas palette (ground `#24170d`, ink `#ecd9b0`). |

They all share a binary ground with ink, heavy grain (stochastic dither, no blur) and no opacity fades. The coverage reads as hard edges, which is why it fits the no-fades rule. Hold a wipe to ½ beat or less, and only into a drop or a fill (`u2c-camera-cuts`).

| File | Length | What it does | How it could fit U2C |
|---|---|---|---|
| `04_TR.mp4` | 14 frames (0.56 s, 25 fps) | A grey creased-paper sheet torn away in chunks. The edges are bright and fibrous. Black shows through, then one last torn scrap is left. Greyscale. | A paper-tear wipe that removes 1 chunk per 16th and lands on the bar line. It is already grey, so it fits Nigredo / white. The torn edge could be a seeded noise polyline with a 2-3 px light rim. |
| `11_TR.mp4` | 14 frames (0.56 s, 25 fps) | A crumpled grey sheet ripped right to left along one jagged vertical edge with a white fibre rim, ending on black. | A one-direction tear (like a whip) across ½ beat into a drop. The edge moves in 16th steps, with no blur ramp. |

## elements/
| File | What | Ideas |
|---|---|---|
| `RetroCursor3D_Precomp.mp4` | 30 s, 4K, 24 fps, on black: a chunky pixel-art arrow cursor extruded in 3D (white face, dark sides). It turns about its vertical axis and tilts. | The `player` look's cursor (the v19 clicks). Draw it as a stepped-pixel arrow with a 2-3 px extruded side from the `METAL` ramp. A yaw turn could land on a beat before each click (cursor squash, no click ring: `docs/SKILLS-PLAN.md`). Greyscale, so it passes Nigredo. |
| `Paper_Tear_1.mov` | 69 frames (2.9 s, 23.976 fps) with a tear sound: a vertical strip of torn paper edge on black that boils frame to frame. | The torn edge as a mask/border element, re-drawn at a stepped rate (on 2s or on 16ths), with the edge shape seeded per step. Its tear sound is a reference for a synthesised `sfx.py` kind (`tear`); do not use the recording itself. |

## displays/
| File | What | Ideas |
|---|---|---|
| `chrome-type-poster.jpg` | A "Black Fashion Event" chrome-type poster: huge liquid-chrome serif letters with spiky terminals and star glints, a figure woven between the letter layers, a cool grey-blue ground, hairline rules, and small corner labels (top left / centre / right, bottom centre). | (1) Depth by **interleaving**: the hero sits between the letter layers, some letters in front and some behind. It could work for the title card around the logo chain. (2) Chrome type built from the `brand.js METAL` ramp, kept greyscale (it already passes Nigredo). (3) The hairline-plus-four-corner-label frame matches the v11 HUD. (4) Its star glints belong to the anti-cliché list: do not copy them. |

## gradients/
| File | What | Ideas |
|---|---|---|
| `Gradient_Map_Pack.grd` | A Photoshop gradient file (`8BGR`) holding 181 gradients, all named "Custom". | Gradient maps can tone covers and footage per stage. To use them, export the colour stops to a JSON lookup table first, then check each stage: it gets one ground, one ink and one accent, and Nigredo has to stay R=G=B. Never load the .grd at render time. |
