# U2C Cut templates: what each new format is based on

Researched 2026-12-26 (web search and page reads; TikTok tag pages refuse automated reading and were not used).

**Read this first.** No source measures beatmaker videos by format. The strongest numbers come from one
analytics vendor (Virlo), are about all niches or all music videos, and are not broken down by producers.
The templates are reasonable bets to test, not proven formulas. Post them, compare your own watch time and
comments, and keep what works.

## Sources

| # | Source | What it is | Strength |
|---|---|---|---|
| S1 | [Virlo: TikTok video formats](https://virlo.ai/tiktok-formats) | Vendor database, 325,167 TikTok and Instagram videos posted 6 Oct to 16 Nov 2026. "Breakout" = 2x the account's usual views. Before-and-after 27.5 %, split screen 20.2 % (all niches) | Vendor, current, large, not music-specific |
| S2 | [Virlo: music ideas](https://virlo.ai/tiktok-ideas/music) | Same vendor, 11,653 music videos. Median breakout length 28 s. "Challenge" 42.1 % breakout, but only 119 videos from 5 breakout accounts | Vendor, current, small for the challenge figure |
| S3 | [Virlo: split screen](https://virlo.ai/tiktok-formats/split-screen) | Comparison hooks 35.5 % (all niches). Music: 50 % but only 89 videos and 2 accounts | Vendor, the music figure is too small to rely on |
| S4 | [Okayplayer: TikTok sample videos](https://www.okayplayer.com/music/tiktok-hip-hop-samples.html) | Editorial: producers play the original, then the track that samples it or their flip; series with many episodes | Journalism, but from 2021 |
| S5 | [Know Your Meme: open verse challenge](https://knowyourmeme.com/memes/open-verse-challenge) | A beat is left open and others Duet a verse on it; documented cases with millions of views | Well documented, mostly 2021-2022 |
| S6 | [Okayplayer: beatmaking videos](https://www.okayplayer.com/originals/beatmaking-videos-hip-hop-the-cave-kenny-beats-kiefer.html) | Editorial: people watch process (builds, breakdowns, competitions), not only the finished beat | Journalism, 2019, qualitative |
| S7 | [Splice: beat videos that go viral](https://splice.com/blog/?p=39805) | March 2026. Says a plain waveform screen recording is outdated; the format detail is in a video that was not readable | Vendor blog, weak |

## The six new formats

| Template (`id`) | Format | Hook (first frame) | Payoff (on the drop) | Evidence |
|---|---|---|---|---|
| Sample Flip (`flip`) | Before / after: black-and-white card, then full colour | THE SAMPLE / wait for the flip | THE FLIP, punched cuts | S4 (format), S1 (before-and-after). Medium |
| Guess the Sample (`guess`) | Extreme close-up pulling back in four steps, with a countdown | GUESS THE SAMPLE | Full picture, "comment your guess" | S4 (audiences engage with naming samples). Weak: no source measures a guessing format |
| Who Cooked (`versus`) | Split screen, one half lit at a time, then both | A / B, "who cooked harder?" | Both halves live, "comment A or B" | S3 (comparison hooks). Medium-weak for music |
| Stem Stack (`stems`) | A checklist fills while cuts go 8, 4, 2, 1 beats; progress bar | + melody | ALL OF IT | S6 (process videos). Weak: no source for this exact layout |
| Rate the Drop (`rate`) | Filling bar, 4-3-2-1 count, score request | "rate this drop 1-10" | "your score?" | S2 (challenge). Weak: rating bait itself is unmeasured |
| Your Bars (`bars16`) | Open beat for a rapper: footage on top, bar counter and beat dots below | "open beat. your turn" | Cuts start punching | S5. Strongest format evidence here, but dated |

The existing templates (cookup, dropswitch, splitcam, typebeat, photodump, fourup, lyrics, four U2C looks)
are unchanged.

## Added 2026-12-28: open on the result, and the new year

| Template (`id`) | Hook | Payoff | Evidence |
|---|---|---|---|
| Drop First (`dropfirst`) | The drop plays first, sound and picture | "back in 3 bars" count, then the drop again | [BeatVids](https://www.beatvids.com/blog/how-to-go-viral-on-tiktok-as-a-music-producer) and [Feedtracks](https://feedtracks.com/blog/tiktok-for-beatmakers-how-to-go-viral-and-sell-more-beats): open on sound and show the result early. Vendor advice, no data |
| 2026 Wrapped (`wrapped`) | "my 2026 in beats" | "2027 loading", then "which one is yours?" | [Virlo trends](https://virlo.ai/trends), read 2026-12-28: travel "Wrapped" recaps rising. Not music-specific |
| 2027 Wish (`wish`) | "what's your wish for 2027?" | Three answers, then "comment yours" | Virlo trends: the 2027 wish sound and text edit, 213 creators in 7 days. Not music-specific |

The last two go stale in mid January. Every line is editable; the labels and answers are placeholders, so make them true
before posting.

Drop First is the one template that moves audio: `peek` in the project plays the drop's first bar under beats 0-4
(`app.js` buildMix). The timeline's waveform still shows the original order.

## Shared rules in all six

- Every clip and title is placed in beats. Cuts are hard. Dimmed halves are a held state, not a fade.
- The drop is the payoff. If the section starts on the drop (or has none inside it), the middle bar line is used.
- Loop: the last beat is the opening picture and titles again, taken from just before the opening in point.
- Titles are ordinary editable text. `{bar}`, `{bars}`, `{left}` and `{beat}` count from the title's own span.

## What you must check before posting

- **The audio is your one beat.** Sample Flip and Stem Stack cannot solo the sample or the stems. Sample Flip
  assumes the part before the drop is the sample (or add a clip and raise its volume so the original is heard);
  Stem Stack's layer names are placeholders, rename or retime them to match the arrangement.
- Do not say "the sample" or "guess the sample" about a beat that has none.
- Rate the Drop works without footage (the U2C scope look sits in the middle card).

## How a template is laid out

- `lead`: bars of build before the drop that the template asks for (4 for flip, guess, versus, stems, fourup; 2 for rate;
  1 for the rest). `defaultSection(track, sec, lead)` keeps at most half the section for it.
- Every title has a `role` (`hook`, `sub`, `chip`, `cta`), so the app can keep your words when you switch templates. The
  progress bar and beat dots have none.
- Sizes are pixels on a 1080 px frame: hooks 84 to 110, supporting lines 54 or more, captions 84.
- Text styles: `box`, `pill`, `outline`, `clean`, `native` (plain app text), `editorial` (usually with `align: 'left'`,
  where `x` is the left edge) and `hand` (Caveat).
- A caption that would sit on a title moves above or below it, inside 15 to 78 % of the height.
