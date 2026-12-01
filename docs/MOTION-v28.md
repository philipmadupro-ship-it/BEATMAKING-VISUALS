# MOTION v28: the polish pass ("less movement, more intention")

Applies to the **player** look (the store / promo film). Other looks keep their v27 defaults.

## What was wrong (diagnosed on the Night Shift 16:9 render)
| Symptom | Source | Fix (cue path or code) |
|---|---|---|
| A mouse cursor on almost every frame, click rings, click sounds | `cursor.on` defaulted on for the player | `cursor.on: false` in the generated sheet; `render.mjs` drops the click sounds when the cursor is off |
| The whole frame pulses on every kick | `fx.punch` 0.014 camera zoom per kick | `fx.punch: 0` |
| Camera moves snap away and then creep in | `spring` ease (critically damped step, w 9): peak speed at 11 % of the move | new `glide` ease (minimum-jerk quintic: speed and acceleration 0 at both ends) on every player camera key |
| Radial smear when the camera passes through the cover (intro cut, outro zoom) | `streak()` copies at full strength | cue `fx.streak` scales the smear; player 0.22 |
| Everything outside the focused window goes to mush | depth of field 6-7 px (+5 px behind the sphere card) | cue `fx.dofAmt` scales it; player 0.4 |
| Background type columns jump sideways on kicks | `drawEditorial` jolts | cue `ground.jolt: false` |
| Green / white negative bar near the end breaks the plum identity | `fx.invert` clip on the first drop phrase | not generated any more (opt back in with `meta.negative: true`) |
| Orange / yellow in the hero cover and the sphere tiles | Rubedo `thermal` fry palette | re-mapped to plum / violet / magenta / pink-white |
| Muddy double exposure while the outro zooms into the cover | the portal cross-dissolve | cue `outro.portal: false` for the promo; the finishing pass hands over with a paper rip |

## The motion language
- Camera: wide -> push into one window (3 beats, `glide`) -> hold 2 beats -> back to wide (2 beats, `glide`). One move at a time, nothing on the kick.
- Panels: the v25 critically damped reveal (no overshoot), container first, content one 32nd later.
- Text: typed (64th notes), never scaled or smeared.
- Effects budget: halation 0.16, built-in grain, plus the finishing pass below. No invert, no glitch, no RGB split.

## Finishing pass (`motion/tools/finish.py`, FFmpeg only)
The producer's own media, composited once after the render (licensed files: pass paths, never commit them):
- **Light burn** at the intro -> lab cut (we pass through the cover art): the burn's luminance re-lit in Rubedo magenta, screened at 0.35, fading out.
- **Paper rip** as the loop hand-off: the zoom lands on the cover art, the print tears away onto the sphere (frame 0).
- **Grain plate** (a dark VHS noise plate) made neutral grey and grain-merged at low strength over the whole film.

Not used, on purpose: the ANALOG clips (cream / sepia / blue, off-palette), the VHS on-screen-display plates (REWIND / PLAY text), the blue flash, and the title PSDs (templates for other artists' titles).

## Render
```
node motion/render.mjs --beat audio/night-shift.wav --look player --stage rubedo --aspect 16:9 --len 15 \
  --title "NIGHT SHIFT" --start-bar 1 --set outro.portal=false --out out/night-shift-169-film.mp4
python3 motion/tools/finish.py --in out/night-shift-169-film.mp4 --out out/night-shift-169-final.mp4 \
  --burn ".../Burn2_ColorBurn.mov" --burn-at <cut s> --rip ".../04 TR.mp4" --rip-at <end - 0.47 s> --grain ".../VHS_10.mov"
```
