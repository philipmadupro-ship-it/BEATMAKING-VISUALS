# Host API (v1)

U2C Studio can be **hosted**: framed by the U2C Beatstore dashboard as an add-on today, by a DAW plugin shell tomorrow. A host never reaches into Studio's DOM or internals. It uses this surface, and Studio keeps it working across refactors. Source: `src/host.js`. Test: `tests/host-api.mjs`.

```js
window.u2cHost = {
  version: 1,
  loadBeat(fileOrBlob, name = 'beat.wav'),   // Promise<boolean>: true when it decoded, false when it could not be read
  setCover(blob, name = 'cover'),            // Promise<true>: the image becomes cover slot 0 (the beat's cover)
  onExport(fn),                              // fn({ blob, name, kind }) for every export; returns the unsubscribe
};
```

## Events (on `window`)
| Event | `detail` | When |
|---|---|---|
| `u2c:ready` | `{ version }` | Studio is up **and has loaded its demo beat**. `window.u2cHost` exists from this moment. |
| `u2c:export` | `{ blob, name, kind }` | Every file Studio hands to the browser (`src/export/save.js`), before the download. `kind` is `video` (mp4 / webm / mov), `cues` (a `*.cues.json` sheet) or `file`. It never blocks or changes the download. |

Why `u2c:ready` waits for the demo: Studio boots with a demo beat. A host that loaded the producer's beat first would have it replaced by the demo a moment later, so the host API appears only after the demo is in.

## Rules
- **Additive only within v1.** New methods and events may appear; none changes meaning. A breaking change is a new `version`, and `u2c:ready` says which one is running so a host can refuse politely.
- **Local first.** Everything here works with no network. What a host does with an export (send it to a cloud, queue a render) is the host's business and always optional.
- **A host is trusted by being the page that frames Studio** (same origin); Studio does not authenticate it. Permission to touch a store's data is decided by that store's server, never by this API.

## Who uses it
The U2C Beatstore add-on (`src/lib/addons/studio-bridge` in the beatstore repo): loads the track's beat and cover with `loadBeat` / `setCover`, listens with `onExport`, and offers "Send to store". Against a Studio build without the host API (older than v1) the bridge falls back to Studio's file inputs and its download click, so nothing breaks while the two sides are updated at different times.
