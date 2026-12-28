# Where the studio's options are in U2C Cut

Cut keeps its layout: project on the left, preview in the middle, Properties on the right, timeline along the bottom.

- **Properties** has tabs: Look, Camera, Text, Colour, Layers, Audio, Export, Project, All. It shows the look's options when a U2C look clip, or nothing, is selected. Click a block on the timeline to edit that cue.
- **Clips / Keys** (timeline header) swaps the clip lanes for the studio's keyframe timeline; Properties becomes the studio's inspector there.
- **Search** (Ctrl/Cmd+Shift+K or `/`) finds every command and every property.

| Studio | In Cut |
|---|---|
| Quick setup: intro, camera, text, colours | Properties, same controls from the same table (`src/ui/quick.js`) |
| Look, stage, camera preset, new variation | Look tab |
| Quick presets; save, rename, update, delete, import, export your own; "use for new videos" | Look tab, Presets (the studio's own module, same storage) |
| Shot order: reorder, change window, add, remove, shuffle | Camera tab, Shot order |
| Cover images; cover treatments | Look / Layers, Covers |
| Layers (show and hide) | Layers tab; lock, solo and mute per track in the Keys view |
| Every word on screen | Text tab, Words |
| Every property (inspector), any property animated | Keys view: inspector in Properties, diamond adds a key, "+ Track" |
| Keyframe lanes, curve graph, easing, key patterns, colour keyframes, copy / paste / duplicate keys, quantise, magnet, 1/16 snap, insert and delete bar, loop in and out | Keys view toolbar, and the studio's keys (listed under "?") |
| Move and resize windows and text pop-ups on the preview | Click one on the preview: drag, handles, arrows (Shift = 10), Hide, Reset place, Properties |
| Camera, text and effect cues; effects library | Timeline rows; the "+" on each row |
| Markers, YouTube chapters | Timeline header, Markers group, Project tab > Files |
| Cue sheet import and export; rebuild from analysis | Project tab > Files |
| Loudness, loop-safe, voice tag, click and lab sounds | Audio tab |
| Voice lab (ElevenLabs inside claude.ai, otherwise Copy prompt), intro voice take, your own stove / room / glass recordings, MPC pads | Audio tab, Voice |
| Video layer (screen recording) | Layers tab, Video layer; shows as a corner picture on the U2C Player, or choose whole frame / waveform / hero |
| Metadata card: date, tags, bit depth, sample rate, size, duration | Project tab > Metadata |
| Title, caption, description and tags generator | Project tab > Post text |
| Format, both formats, length, frame rate, quality, draft, motion blur, review (with "Edit words") | Export tab |
| Batch queue, delivery presets, looks x lengths, file name template | Project tab > Batch |
| Named projects: save, save as, open, duplicate, rename, delete, `.u2cproj` in and out | Projects button, Ctrl/Cmd+S. New asks to save first. Studio files open in Cut and the other way round |
| History list | Project tab > History |
| Command palette, shortcuts help | Search button, "?" |
| A / B compare, guides, preview resolution, loop, volume, fullscreen, filmstrip, loop check | Row under the preview (loop check: Project tab > Files) |
| Audio while dragging the ruler | Drag the ruler |
| BPM, key, bar 1, tap tempo | Project panel |

## Not in Cut, and why

| Studio | Why |
|---|---|
| DAW window layer, live Record, live meters from the DAW | Needs the DAW plugin's screen capture and audio bridge; a browser page has neither |
| Reverse shuttle on J | Cut's J steps back one bar (a key the timeline already uses) |
| Locking a window against preview dragging | Cut stores look settings without the studio's lock list. Track locks in the Keys view work |
| Video "Hero card" target on the U2C Player | The player's renderer draws no video cell there (same in the studio); the other three targets work |
| Preview zoom to 100%, motion blur in the preview | Not built. Fullscreen and Full resolution are there; exports do have motion blur |

"Open in Studio" carries the beat and look settings over, and the studio's "Cut" button brings them back.
