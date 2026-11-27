# Composing method

A method for composing a piece, generalized from pieces that worked. Treat it as a proven starting point, not as limits: change key, meter, palette and form to fit the brief. The kit's example, `<kit>/examples/ukrainian-anthem/piece.mjs` (the national anthem of Ukraine for a string quartet of three violins and a cello), shows much of it in code: a tune stored bar by bar with its harmony, voicing, a form with a repeat, a final chord held into the ring-out, and a balance that keeps the tune on top. Its tune is Verbytsky's (1863); the harmony and the quartet writing are the kit's.

Contents: 1. Plan on paper · 2. The theme · 3. Harmony · 4. Form · 5. Ways of playing · 6. Dynamics and space · 7. Other meters, short pieces, endings · 8. Review without ears

## 1. Plan on paper first

Decide these before writing a note, and put them at the top of the score as a comment:

- **Key, tempo, meter, length.** A bar lasts `stepsPerBar × 15 / bpm` seconds. Pick numbers that make the requested length a whole number of bars: 60 BPM in 4/4 gives 4 s bars, so 600 s is 150 bars.
- **Roles, then instruments.** A piece needs a few roles, each one lane or two:
  - a **lead** that carries the theme, and often a **second voice** of the same kind that answers and shadows it;
  - a **bed**: sustained chords (a pad) and a bass note under them;
  - **air**: something slow and high or soft that comes and goes (wordless voices, a glassy accent);
  - optionally a **pulse**: sparse, quiet percussion.

  The anthem example has only the first two: the first violin is the lead, the second and third violins are the bed, and the cello is the bass. With four like instruments there is no air or pulse to add, so its sections change by loudness, register (the first violin goes up an octave in the last refrain) and how the bed moves (held chords, then quarter-note strokes).
- **Form as a table of sections** with bar counts that add up to the total (section 4).

## 2. The theme

A theme is recognized by its first few notes, so that is where the work goes.

- **A short head with one distinctive move.** Four to seven notes, a rhythm that isn't just even notes, and one leap. The anthem's head works the same way with repeated notes instead of a leap: D5 held (dotted quarter), D5 again three times with a turn C5–D5–Eb5 that lifts to F5, held in the same long-short rhythm, then a step-wise fall. Its leaps come in the tail (Bb4–D5–A4–D5). The long-short rhythm heard twice in two bars is what the ear keeps.
- **Answer it with itself.** Repeat the head's rhythm and shape, lower or with another ending. The anthem plays its first four bars twice, the second time closing on the tonic, then answers with four new bars in the same rhythms. The listener hears the idea twice within a few seconds, which is what makes it stick.
- **An eight-bar phrase:** head, tail, answer, tail, then the same again with different tails, the last one a single long note on the fifth of the scale over the dominant chord. Ending open like this makes every return of the theme feel like an arrival.
- **Leave room.** Half of each two-bar unit is a long note. The second voice, the echo and the listener's memory fill it.
- **Keep it singable:** within about an octave, mostly steps, in a register the lead instrument sounds good in (for plucked and melodic instruments, roughly A4 to G5).
- Write the theme as an array of bars, each a list of `[step, pitch, steps]`, so every section can reuse and transform it.

Prepare the theme's variants as data too: an **under** line (the same rhythm a third or sixth below, bending where needed to fit the chord) and a **slow** line (the head stretched to whole and half notes, for voices or pads).

## 3. Harmony

- **A chord table.** For each chord: a bass pitch, a pad voicing, and five tones to arpeggiate. Voice the pads close together in one register, around G3 to A4, and keep common tones in place from chord to chord, so the bed shifts colour without jumping. The anthem example does this with a function, `innerVoices()`, that picks for each chord the two tones that move least from the previous ones, stay under the tune, and keep the chord's third and seventh heard; its inner violins mostly hold D4 and Bb3. Added ninths and sevenths (G with an A on top, C with a B inside) soften plain triads.
- **A stepwise bass.** Use inversions so the bass walks: G, D/F#, Em, C, G/B, Am, C, then a turn.
- **One chord per bar**, with a two-chord **turn** in the last bar of every eight (Dsus4 to D in G major). Every progression in the piece ends on the same turn, so any section can follow any other.
- **A few progressions by purpose:** the theme's own; a **minor** one starting on the relative minor for contrast; a **still** one that changes chord every two bars; a **falling** one for winding down.

## 4. Form

A long piece stays alive by alternating the familiar with the new and never repeating a section exactly.

- **Alternate** theme sections (A) with interludes (B: other melodic material or only broken chords) and still sections (C: bed, air and fragments). With eight-bar sections at 60 BPM, an A every second section brings the theme back every 64 s.
- **Change one or two things at each return:**
  - who plays it (first lead alone; second lead alone, an octave lower);
  - call and answer (the second voice replies during the lead's long notes);
  - two voices (the under line added);
  - the slow version in the voices while the lead plays it at speed;
  - fragments (just the head, passed between instruments over the still progression);
  - the fullest version (tremolo on long notes, everything in);
  - a thinning version (the pulse drops out halfway).
- **An arc.** Start with the bed alone, state the theme plainly, build to the fullest return about four-fifths of the way through, then settle: a falling interlude, a thinning theme, and an outro that plays the theme once more, quietly and low, and rests on the tonic.
- **Bring the head back in passing.** A still section that plays just the first bar of the theme on another instrument keeps the idea present between full returns. (Not when the brief fixes how many times the theme is heard: then write such passages from the head's rhythm with a different shape.)

Use `score.section(name, progression, (bar, chord, i) => { ... })` for each section; the names and times become the record's structure table.

## 5. Ways of playing

Write small helper functions in the score, one per way an instrument plays, and build sections from them (the anthem example has one, `play()`, that writes a whole bar for all four players, with options for loudness, octave, the inner voices' ranges and a pulse):

- **bed(bar, chord, pad, bass):** all pad notes of the chord for the bar, each one step longer than the bar so chords overlap instead of gapping, plus the bass note.
- **arpeggio(lane, bar, chord, pattern, velocity):** broken chords from the chord's five tones. Keep several patterns: flowing eighths up and down, a wave that skips, a slow one in quarters, and one that plays only the off-beats (it interlocks with another lane's on-beats).
- **voices(bar, chord, velocity):** the pad's top two notes on the voices lane.
- **accent:** one high, long note from the chord every other bar on a glassy instrument with a strong echo.
- **pulse(bar, velocity, full):** a heartbeat, two soft low hits at the start of the bar, with an optional high hit and a faint shaker in fuller sections. On a drum kit each pitch is a different drum (General MIDI numbering: 36 kick, 38 snare, 42 closed hi-hat, 60/61 bongos, 63/64 congas, 70 maracas, 75 claves, 81 triangle).
- **tremolo:** a long note struck again every eighth, each softer, the way plucked instruments sustain.

## 6. Dynamics and space

By default the kit plays every note at the same sample brightness and scales its level by velocity, so velocity is purely loudness: use it for balance and phrasing (a lane with `touch: true` behaves differently, see `engine.md`). The table worked for a lead with a pad, arpeggios, voices and light percussion; the anthem example uses fewer parts: the tune at the section's level (0.55 and 0.65 in the verse, 0.8 in the refrain, 0.95 in the last refrain), the inner violins at 0.75 and 0.7 of it, the cello at 0.85 of it. Samples differ in loudness by several dB from one instrument to the next, so treat the values as a first try and settle the balance from the lane levels the build prints for each section.

| Part | Velocity |
| --- | --- |
| Lead stating the theme | 0.74–0.82 |
| Second voice shadowing or answering | 0.46–0.56 |
| A secondary melody in an interlude | 0.55–0.62 |
| Arpeggios behind a lead | 0.26–0.36 |
| Pad chords | 0.38–0.46 |
| Bass | 0.34–0.52 |
| Voices | 0.16–0.34, up to 0.44 when they carry the slow theme |
| Glass accents | 0.20–0.34 |
| Pulse | 0.20–0.44 |

- **Shape phrases:** the first note of a line at full velocity and the rest at 0.9; on-beat arpeggio notes at full and the others at about 0.8.
- **Lane volume** sets the instrument's place in the mix (the anthem example: first violin 1.0, the other violins 0.8, cello 0.75). When a lead is buried, raise its lane volume (it may go above 1) and lower the bed's, before touching velocities.
- **Pan** two like instruments apart (±0.38) so the ear can follow their conversation; keep bed and bass in the middle.
- **Delay** is one kind of space: one echo, three steps (a dotted eighth) later, whatever the meter. About 0.5 on leads, 0.2–0.4 on pads and voices, 0.8 on sparse high accents, none on bass. `echo` and `reverb` (see `engine.md`) are there when a piece needs another kind of space; the anthem example uses only `reverb` (0.45 on every lane), which suits bowed strings better than an echo.
- **Density is the main dynamic.** What changes a section's intensity is how many lanes play, far more than their velocities. Never have everything playing all the time.
- **Start under the bed.** Open with pad and bass; bring bright or sharp-attack instruments in once the fade-in has risen (see the checks in SKILL.md).

## 7. Other meters, short pieces, endings

- **Other meters.** Set `stepsPerBar` (12 for 3/4) and write the helpers for that bar: the anthem example's `spans()` and `play()` assume 16 steps. In 3/4, a waltz bed is a bass note on the first beat and the chord on the second and third (or one harp note per beat); a two-chord turn gives the first chord two beats and the second one; let the bass hold through the turn instead of striking the same note twice.
- **Short pieces.** The form scales down by shortening the sections around the theme, never the theme. For a piece of a minute or two: a four-bar intro, the theme, an interlude, the theme varied, a short still passage, the theme at its fullest, a short outro. Three hearings of an eight-bar theme is about right; put the fullest one last or second to last.
- **Ending without a fade.** Thin out over the last bars, let the sustained instruments stop first, and end on the tonic with the last plucked or struck notes held a beat or more into the score's `ringOut` (3–4 s). The build reports the level of the last quarter second and warns if the music is still sounding there.
- **Loops.** End the last bar on the turn that leads into the first, and don't thin out: with `loop` the mix wraps the ringing end onto the start, so the seam is just another bar line.

## 8. Review without ears

You can't listen, so check what can be checked before the user spends time on it:

- The form table that the build prints: the theme's returns fall where the brief asks, and note counts per lane rise and fall with the form.
- The pitch review it prints (give the score its `scale`): every note outside the scale is a deliberate exception, and each lane stays in its instrument's range. A wrong number in a note table is a wrong note nobody will catch until the user hears it.
- The melody's long notes are chord tones of their bar.
- The lane levels by section: in each section the lane with the melody is clearly above its accompaniment (SKILL.md, step 4, gives the reference balance).
- The checks at the end of the build.

Then tell the user what you couldn't judge.
