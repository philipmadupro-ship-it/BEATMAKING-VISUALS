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

## displays/
| File | What | Ideas |
|---|---|---|
| `chrome-type-poster.jpg` | A "Black Fashion Event" chrome-type poster: huge liquid-chrome serif letters with spiky terminals and star glints, a figure woven between the letter layers, a cool grey-blue ground, hairline rules, and small corner labels (top left / centre / right, bottom centre). | (1) Depth by **interleaving**: the hero sits between the letter layers, some letters in front and some behind. It could work for the title card around the logo chain. (2) Chrome type built from the `brand.js METAL` ramp, kept greyscale (it already passes Nigredo). (3) The hairline-plus-four-corner-label frame matches the v11 HUD. (4) Its star glints belong to the anti-cliché list: do not copy them. |

## gradients/
| File | What | Ideas |
|---|---|---|
| `Gradient_Map_Pack.grd` | A Photoshop gradient file (`8BGR`) holding 181 gradients, all named "Custom". | Gradient maps can tone covers and footage per stage. To use them, export the colour stops to a JSON lookup table first, then check each stage: it gets one ground, one ink and one accent, and Nigredo has to stay R=G=B. Never load the .grd at render time. |
