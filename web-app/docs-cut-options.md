# Where the studio's options are in U2C Cut

Select a U2C look clip (or nothing, when the sequence uses a look) and Properties shows its options. The row at the top of the panel jumps between groups. Click a block on the timeline to edit that cue.

| Studio | In Cut |
|---|---|
| Quick setup: intro, camera, text, colours | Properties, same controls from the same table (`src/ui/quick.js`) |
| Look, stage, camera preset, saved presets, new variation | Look group. Saving a new preset is in the studio |
| Layers (show and hide) | Layers group |
| Cover images | Covers, under Layers |
| Every word on screen | Words, under Text |
| Every property (inspector) | Advanced, under All. Sets a constant value |
| Camera, text and effect cues, push or cut, timing, text position and style | Timeline rows; click a block |
| Effects | The "+" on the Effects row |
| Markers | Timeline toolbar and Markers group |
| Loudness, loop-safe, voice tag, click and lab sounds | Audio group |
| Format, both formats, length, frame rate, quality, draft, motion blur, review | Export group |
| Beat: BPM, key, bar 1 | Project panel |
| Keyframe lanes, curve graph, key patterns, colour keyframes | Studio only ("In Studio" button) |
| Voice lab, intro voice take, own lab sound recordings, MPC | Studio only |
| Batch queue, cue sheet files, video layer | Studio only |
| Named projects, history list, command palette, A/B compare, caption and tag generator, tap tempo, viewer guides, preview resolution | Studio only, no button yet. Cut keeps one project |

"Open in Studio" carries the beat and look settings over, and the studio's "Cut" button brings them back.
