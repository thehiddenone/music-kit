# How music-kit makes sound

## The chain

1. **Instruments** are the presets of every SoundFont (`.sf2`, `.sf3`, `.dls`) in `<kit>/soundfonts/`. `music setup` downloads GeneralUser GS into it (287 presets: pianos, guitars, strings, winds, brass, pads, ethnic instruments, drum kits). To add more, copy a SoundFont file into that folder; its presets appear in `music instruments` with the file's name as the ID prefix. Check a SoundFont's license before using it in something the user will publish.
2. **Each note is synthesized on its own** by spessasynth_core (a SoundFont synthesizer library) and added into its lane at its time, level and pan. Identical notes are synthesized once. Rendering is exact and repeatable: the same score gives the same samples.
3. **Each lane** then gets its echo and its two filters, is measured, and is summed into the mix.
4. **The mix** gets fades, then one gain that brings it to the loudness target without passing the peak ceiling. Nothing is compressed or limited, and everything is 32-bit float until the file is written.

Consequences worth knowing:

- Notes don't interact. There is no legato, pitch bend, sustain pedal or crescendo inside a note; a swell is written as notes of rising velocity, or left to the instrument (a pad's slow attack).
- A drum kit's sounds don't cut each other off (an open hi-hat isn't choked by a closed one).
- The synthesizer's own reverb is part of each note, at the amount the instrument's preset asks for unless the lane sets `reverb`.

## Lane options

| Option | Default | Meaning |
| --- | --- | --- |
| `instrument` | (required) | A name, part of a name if only one instrument matches, or an ID from `music instruments`. |
| `volume` | 1 | The lane's level. May go above 1 for an instrument whose samples are soft. |
| `pan` | 0 | −1 (left) to 1 (right). |
| `delay` | 0 | 0–1: one echo three steps (a dotted eighth in 4/4) later, at 0.38 × this. |
| `echo` | none | `{ steps, level, feedback }` for any other echo: `steps` later at `level` (0–1); with `feedback: true` each echo echoes again, fading by `level` every time. Replaces `delay`. |
| `lowpass`, `highpass` | 0 (off), 20 | Filters in Hz: 24 dB per octave above `lowpass`, 12 below `highpass`. |
| `touch` | false | See below. |
| `reverb`, `chorus` | the preset's own | 0–1: how much of the synthesizer's reverb and chorus. `reverb: 0` is dry. |
| `tail` | until silent | Seconds a note may ring after its end. Unset, a note rings until it has died away (at most 12 s). |
| `humanize` | none | `{ timing: 0.01, velocity: 0.08 }`: random offsets in seconds and as a share of velocity, so repeated notes aren't identical. Seeded by the score's `seed`, so every build gives the same result. |

### Velocity: `touch`

- **`touch: false` (the default):** every note is played at full strength and its level is scaled by its velocity. Velocity changes loudness only, in proportion: 0.5 is half as loud as 1 (−6 dB). The anthem example is made this way, and the velocity ranges in `composing.md` assume it.
- **`touch: true`:** velocity is how hard the instrument is struck. Soft notes are darker as well as quieter, which is more lifelike on pianos, guitars and drums, but level falls much faster (roughly with velocity squared: 0.5 is about −12 dB), so use higher velocities (0.6–1) and settle the balance from the level table.

### Reproducing a render that cuts notes off

`tail` cuts every note off that many seconds after its end, which matches renderers that do the same: a lane with `tail: 1.8` (`tail: 1.2` for a drum kit) and `touch: false` reproduces a render made that way to within 55 dB. Without `tail`, notes ring out naturally, which is the better default.

## Score options

`new Score({ title, bpm, bars, stepsPerBar = 16, ringOut = 0, sampleRate = 44100, scale, mix, seed = 1 })`. `sampleRate` may be 48000 when the destination wants it. `score.put`, `score.line`, `score.chord` and `score.section` add notes; `score.summary()` and `score.review()` return the tables the build prints.

## When a build fails

- **"no instrument is called …":** run `music instruments <word>` and use a listed name or ID. Names follow the SoundFont's spelling ("Celeste", not "celesta"), so search by part of a word or by family. A name that matches several needs the ID.
- **"The sections hold N bars, but the score has M":** the sections' bar counts must add up to `bars`.
- **"a note at bar B, step S is outside the piece":** a note starts before bar 0 or after the last bar. Notes may *end* after the last bar (into `ringOut`), not start there.
- **"The synthesizer library is missing", "The Ogg encoder … is not installed" or "No SoundFont":** run `music setup` (a kit updated with `git pull` may need it for a new dependency).
- **A lane is far quieter than the rest** in the level table: its instrument's samples are soft. Raise the lane's `volume`.
- **Out of memory** on a very long piece: the build holds two stereo buffers the length of the piece (about 100 MB per minute at 44.1 kHz). Set `NODE_OPTIONS=--max-old-space-size=8192`.

## Other outputs

- `final/<title>.ogg`, always, beside the WAV: Ogg Vorbis made from the same mix (the floats, before the WAV's 24 bits), with exactly as many samples, so a loop stays a loop. Vorbis is lossy and can move peaks by a few hundredths of a dB, which the −1 dBFS ceiling leaves room for. The checks measure the WAV only. `--ogg-quality` (−1 to 10, default 6) sets its quality.
- `build/<title>.mid`: the notes, tempo and instruments as a standard MIDI file, for a notation program or a DAW. The mix isn't in it. `--no-midi` skips it.
- `--stems`: each lane as its own WAV, as mixed (filtered, at the lane's level) but before the final gain. They sum to the mix before fades.

## Where things are

`<kit>/bin/music.mjs` is the command line; `lib/score.mjs` the score, `lib/synth.mjs` the instruments, `lib/build.mjs` the mix, `lib/check.mjs` the checks, `lib/ogg.mjs` the Ogg encoder, `lib/ace.mjs` ACE-Step. `config.json` beside `package.json` is optional: `{ "soundfonts": "<folder>", "aceStep": { ... } }`. The kit's `README.md` covers installing it on another machine.
