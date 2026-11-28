---
name: music-kit
description: Compose original instrumental music note by note and produce a finished WAV and Ogg Vorbis file with music-kit, a standalone command-line tool (SoundFont instruments, no server or app needed), or generate music from a text prompt with its ACE-Step 1.5 commands. Covers designing a recognizable theme, harmony and form in a score file, building it, reading the level tables and checks, loops, and AI takes and covers. Use this whenever the user asks to compose, write, make or generate music, a theme, a soundtrack, a jingle, ambient or background music, or a loop for a game or video, or to change or extend a piece made this way, even if they only say "make a track for X". Not for sound effects, songs you would have to sing, or editing recorded audio.
---

# music-kit

music-kit is a folder with a command-line tool. The kit's folder is the one that holds `bin/music.mjs`: this skill lives in `<kit>/skill/`, one level down from it, and is reached through the links `<kit>/.claude/skills/music-kit/` and `<kit>/.agents/skills/music-kit/` (three levels down); when it was copied elsewhere, the path is in `kit-path.txt` beside this file. Below, `music` means `node <kit>/bin/music.mjs`.

It does two things:

- **Composing (the default).** You write the music yourself, note by note, as a small JavaScript score. The kit plays each part on sampled (SoundFont) instruments, mixes them, and checks the result by measurement.
- **AI generation (only when asked).** `music ai generate` asks ACE-Step 1.5, a music model running on this machine, for audio from a text prompt. Read `references/ai-generation.md` first.

Compose by default. When a composed piece was re-voiced by ACE-Step, all three results were judged much worse than the composition. Don't hand a composition to the model to "improve" it unless the user asks.

You can't hear the result. Everything you know about it comes from the score, measurements and tables, so the user's ears are the only real review. Say so when you hand a piece over, and never describe how it sounds as if you had listened.

Run `music doctor` once at the start. If something is missing, `music setup` installs it (`music setup --ai` adds ACE-Step: a download of several GB, so ask first).

## 1. Settle the brief

A piece of music has many properties the user cares about and few they think to state. Before composing, ask about whatever the request leaves open (with AskUserQuestion when you have it), and don't fill gaps with assumptions:

- **Use and length:** what it is for, how long, and whether it starts and ends with fades, ends on its own, or loops without a seam.
- **Character:** mood, pace, how much it should draw attention (a background piece and a title theme are built differently).
- **Sound:** the instruments or kind of sound. Offer concrete palettes from the installed instruments (`music instruments <word>` lists them by part of a name or by family; names follow the SoundFont's spelling).
- **Theme:** whether one recognizable melody should run through it, and how often it should be heard.
- **Key, meter and tempo:** offer them as a choice only when the user is likely to care (a waltz, "something in a minor key"); otherwise choose, and say what you chose.
- **References:** when the user names an existing piece, ask whether they want its traits (key, texture, the way its voices relate) or something closer. Default to a new melody with the reference's traits, and don't quote an existing melody that isn't in the public domain.
- **Where it goes:** the folder for the piece. Music files are large, so keep them out of git repositories unless the user says otherwise. Check the project's notes or memory for a music workspace before asking.

When the brief and the composing method disagree, the brief wins.

## 2. Write the score

Each piece is a folder with a `piece.mjs` in it; `music new <folder> --title "Name"` makes a small working one to replace. Read `references/composing.md` before writing: it holds the method for a theme people recognize, the harmony under it, a form that keeps a piece alive, and velocity ranges and balance that work. `<kit>/examples/ukrainian-anthem/piece.mjs` (the national anthem of Ukraine for three violins and a cello) is a complete piece and a good starting point to adapt: a tune stored bar by bar with its harmony, inner voices chosen by voice-leading, a repeated refrain and a held ending (it is in 4/4, so its helper functions assume 16 steps per bar).

```js
export default function compose({ Score, midi, chord, scale }) {
	const score = new Score({
		title: 'Theme', bpm: 60, bars: 150,          // 4/4; a step is a sixteenth note
		scale: scale('G'),                            // or pitch classes: [7, 9, 11, 0, 2, 4, 6]
		mix: { fadeIn: 12, fadeOut: 12, lufs: -18 },  // the build's defaults for this piece
	})
	score.lane('lead', { instrument: 'Mandolin', volume: 1, pan: -0.4, delay: 0.55, lowpass: 14000, highpass: 120 })
	score.lane('pad', { instrument: 'Warm Pad', volume: 0.5, lowpass: 7000, highpass: 60 })

	score.section('Theme', ['G', 'D', 'Em', 'C'], (bar, name, i) => {          // one entry per bar
		score.line('lead', bar, [[0, 74, 6], [6, 79, 2], [8, 78, 8]], 0.8)     // [step, MIDI pitch, steps], velocity
		score.chord('pad', bar, 0, chord(name).pitches(3), 17, 0.4)            // lane, bar, step, pitches, steps, velocity
		score.put('lead', bar, 12, midi('D5'), 4, 0.6)                         // one note
	})
	return score
}
```

- **Length is arithmetic.** A bar lasts `stepsPerBar × 15 / bpm` seconds, and the piece lasts `bars` of them plus `ringOut`. Choose tempo and bar count so the length the user asked for comes out exactly. The build refuses a score whose sections don't add up to `bars`.
- **Meter:** `stepsPerBar` is 16 for 4/4, 12 for 3/4. `step` and `steps` may be fractions, so a triplet eighth is `4/3` steps; for a whole piece in triplet feel, write 12/8 as 12 steps per bar and raise `bpm` by half.
- **A lane is one instrument's part.** Two instruments of the same kind (two mandolins answering each other) are two lanes. Lane options are listed in `references/engine.md`; the ones every lane needs are `instrument`, `volume`, `pan`, and the two filters.
- **Give every lane a `lowpass` just above what the instrument needs:** about 3 kHz for a bass, 7 kHz for pads and strings, 9 kHz for voices, 10–14 kHz for plucked and bright instruments, none for percussion. The user asked for this after hearing noise in the first piece: it keeps whatever the samples carry above the instrument's own range out of the mix. Set `highpass` a little under the lane's lowest note.
- **Don't know an instrument?** `music probe "<name>"` prints its level, how fast it speaks, whether a held note sustains or decays, and how long it rings, across its range. Samples differ in loudness by several dB at the same velocity.
- **Ending without a fade-out:** set `ringOut` to 3–5 seconds and hold the last notes into it (a note may run past the last bar).
- **Helpers:** `midi('F#4')` gives a pitch number, `chord('Em7')` a chord's tones (`.pitches(octave)`, `.bass`, `.root`), `scale('E', 'minor')` a key's pitch classes.

## 3. Build

```bash
music build <piece folder>
```

One command plays every lane, mixes, writes `final/<title>.wav` (24-bit) and `final/<title>.ogg` beside it (Ogg Vorbis, for games and the web), and prints the form, the pitch review, the lane levels and the checks; a 10-minute piece with seven instruments takes about 15 seconds, so iterate freely. It also writes `build/<title>.mid` (the notes as a MIDI file), `build/build.json` (everything it measured) and appends what it printed to `logs/build.log`. It exits with code 1 when a check warns.

Mix settings come from the score's `mix` and can be overridden on the command line:

| In `mix` | Flag | Default | Meaning |
| --- | --- | --- | --- |
| `fadeIn`, `fadeOut` | `--fade-in`, `--fade-out` | 0 | Seconds of smooth fade. A few milliseconds are always applied so an edge can't click. |
| `loop` | `--loop` | off | A seamless loop: no fades, and the notes still ringing at the end wrap round to the start. |
| `lufs` | `--lufs` | −18 | Loudness target (LUFS). Calm background music and the anthem example sit at −18. |
| `peak` | `--peak` | −1 | Peak ceiling in dBFS. The gain is held back when the target would pass it; nothing is limited or compressed. |
| `bits` | `--bits` | 24 | 24-bit PCM. 16 is dithered; 32 is float. |
| `oggQuality` | `--ogg-quality` | 6 | Vorbis quality, −1 to 10. 6 is near-transparent for music (calm, sparse pieces average about 130 kbps); 3 to 4 when size matters more. |
| `lowpass` | `--lowpass` | off | A low-pass over the whole mix, in Hz. |
| `length` | `--length` | the score's | Force the length in seconds. |
| `out` | `--out` | `final/<title>.wav` | Output file, relative to the piece's folder. The `.ogg` is written beside it with the same name. |
| `stems` | `--stems` | off | Also write each lane as `build/stems/<lane>.wav` (32-bit float), for mixing elsewhere. |

**Finishing touches belong in the score:** `score.finish(callback)` gets the finished mix after levels, fades and loudness are set, and returns what is written; the checks then run on that. Its audio has `channels`, `sampleRate`, `seconds` and helpers; `audio.withSilence({ start, end })` adds seconds of silence before and after the music (the anthem example starts with 2 s). Because it runs after measuring, it changes no level, fade or section time. Don't add silence to a loop: it would be heard on every repeat.

```js
score.finish((audio) => audio.withSilence({ start: 2 }))
```

## 4. Check by measurement

Fix every warning or be able to say why it doesn't apply (`music check <file.wav>` runs the checks on any file). They exist because of faults the user heard in the first piece that no measurement had been looking for:

- **A glitch at the very start:** a short stretch at either end dominated by sound above 4 kHz that the music beside it doesn't have. Start the piece on soft-attack instruments (the pad, the bass) and bring bright or noisy-attack ones in after the fade-in has risen.
- **Hiss:** what is left above 12 kHz in the darkest tenth of the piece.
- Also: clipping, silent gaps of 2 s or more, an abrupt start, an end that is cut off while still sounding, a signal offset from zero, left and right out of balance, and a loop seam that jumps.

The checks say nothing about the music itself, and a piece can pass them all with its melody buried. So read the tables as well:

- **The form:** does the theme come when the brief says, and do the note counts thin and swell where you meant them to?
- **The pitch review:** each lane's range and every note outside the scale. Nothing else catches a wrong number in a note table, so account for each note it lists. Drum kits are left out (their pitches choose drums).
- **Lane levels by section:** each lane's loudness against the loudest lane. In every section, find the lane that carries the melody and compare it with the lanes accompanying it. The anthem example's balance is a reference: the first violin with the tune at 0, the two inner violins −4 to −7, the cello −3 to −6, in every section. Two earlier references for other textures: under a sustained pad at 0, a plucked lead reads about −5, a second plucked voice or broken chords −9 to −11, wordless voices −4 to −9, a soft pulse −13 to −20. A plucked lead reads lower than a sustained bed and is still clearly heard; what matters is that it sits 4 to 6 dB above the accompaniment of its own kind. Fix a buried lead with lane `volume` first, then velocities.

## 5. Keep a record and hand over

Write `<piece>/NOTES.md`, short: the user's request in their words and their answers to your questions; the piece in a few tables (key, tempo, the theme's notes, the sections with their times, the lanes and instruments); the command that built it and the kit's version (the build prints it); the check results; and the line that nobody has listened to it yet. This is what lets the user, or a later session, change the piece instead of starting again.

When you report, lead with where the file is and what to listen for, and be plain about the limits: you couldn't hear it, so whether the theme is memorable, the balance pleasant and the instruments convincing is the user's call. Ask them to tell you what they hear, in any words. Feedback such as "the start glitches" or "there's noise in the background" is how the checks came to exist: find the cause in the audio, fix it, and say what it was.

Don't delete or overwrite a finished file the user has heard when making a new version: write the new one beside it (`--out final/<name>-v2.wav`, which also gives `<name>-v2.ogg`) so they can compare.

## Reference files

- `references/composing.md`: the composing method. Read before writing a score.
- `references/engine.md`: how the kit makes sound, every lane option, adding SoundFonts, and what to do when a build fails.
- `references/ai-generation.md`: ACE-Step commands, prompts, covers, and what the model is and isn't good for. Read before any `music ai` command.
- `<kit>/examples/ukrainian-anthem/piece.mjs`: a complete score, the national anthem of Ukraine for a string quartet (about 1:50).
