// Example: the national anthem of Ukraine, "Shche ne vmerla Ukrainy", for a string quartet of three violins and a cello.
//
// Music by Mykhailo Verbytsky (1815–1870), written in 1863: public domain. The melody below is note for note the
// flute transcription at flutetunes.com (G minor, 4/4); the harmony and the quartet writing are this file's own.
//
// Form, after 2 s of silence: 33 bars of 4/4 at 76 BPM (about 1:50):
//   intro    1 bar   a held D major chord, quiet
//   verse   16 bars  "Shche ne vmerla..." on the first violin; the other two hold the harmony, the cello walks
//                    from root to fifth; a little louder in the second half
//   refrain  8 bars  "Dushu y tilo...", louder, leading back into itself
//   refrain  8 bars  again, loudest: the first violin an octave up, the inner voices higher and pulsing in
//                    quarter notes, the last chord held
//
// The inner voices are not written note by note: innerVoices() picks, for each harmony, the two chord tones that
// move least from the previous ones, stay under the tune, and keep the chord's third (and seventh) sounding.
//
// To build it:  node <kit>/bin/music.mjs build <this folder>
export default function compose({ Score, midi, chord, scale }) {
	const score = new Score({ title: 'Ukrainian anthem', bpm: 76, bars: 33, ringOut: 6, scale: scale('G', 'minor'), mix: { lufs: -18, fadeOut: 2.5 } })
	score.finish((audio) => audio.withSilence({ start: 2 })) // a moment of silence before the first chord

	// ------------------------------------------------------------ the melody, bar by bar: [step, note, steps]
	const n = (step, name, steps) => [step, midi(name), steps]
	const A1 = [n(0, 'D5', 6), n(6, 'D5', 2), n(8, 'D5', 2), n(10, 'C5', 2), n(12, 'D5', 2), n(14, 'Eb5', 2)]
	const A2 = [n(0, 'F5', 6), n(6, 'Eb5', 2), n(8, 'D5', 4), n(12, 'C5', 4)]
	const A3 = [n(0, 'Bb4', 4), n(4, 'D5', 4), n(8, 'A4', 4), n(12, 'D5', 4)]
	const A4 = [n(0, 'G4', 6), n(6, 'A4', 2), n(8, 'Bb4', 4), n(12, 'C5', 4)]
	const END = [n(0, 'G4', 8), n(8, 'G4', 4)]
	const B1 = [n(0, 'A4', 4), n(4, 'A4', 4), n(8, 'D5', 2), n(10, 'C5', 2), n(12, 'Bb4', 2), n(14, 'A4', 2)]
	const B2 = [n(0, 'G4', 2), n(2, 'A4', 2), n(4, 'Bb4', 2), n(6, 'G4', 2), n(8, 'A4', 4), n(12, 'A4', 4)]
	const B3 = [n(0, 'Bb4', 4), n(4, 'Bb4', 4), n(8, 'C5', 4), n(12, 'C5', 4)]
	const B4 = [n(0, 'D5', 8), n(8, 'D5', 4)]
	const LEAD_IN = [n(0, 'G4', 6), n(6, 'A4', 2), n(8, 'Bb4', 2), n(10, 'C5', 2), n(12, 'D5', 2), n(14, 'Eb5', 2)] // into the refrain
	const R1 = [n(0, 'F5', 6), n(6, 'E5', 2), n(8, 'F5', 4), n(12, 'D5', 4)]
	const R2 = [n(0, 'C5', 4), n(4, 'C5', 4), n(8, 'F5', 2), n(10, 'Eb5', 2), n(12, 'D5', 2), n(14, 'C5', 2)]
	const R3 = [n(0, 'Bb4', 4), n(4, 'Bb4', 4), n(8, 'C5', 4), n(12, 'C5', 4)]
	const R4 = [n(0, 'D5', 6), n(6, 'C5', 2), n(8, 'D5', 4), n(12, 'Eb5', 4)]

	// Each bar of the tune with its harmony: [melody, [[step, chord], ...]].
	const bar = (melody, ...changes) => ({ melody, changes })
	const VERSE = [
		bar(A1, [0, 'Gm']), bar(A2, [0, 'Bb'], [12, 'F']), bar(A3, [0, 'Gm'], [8, 'D']), bar(A4, [0, 'Gm'], [8, 'Eb']),
		bar(A1, [0, 'Gm']), bar(A2, [0, 'Bb'], [12, 'F']), bar(A3, [0, 'Gm'], [8, 'D']), bar(END, [0, 'Gm']),
		bar(B1, [0, 'D'], [8, 'D7']), bar(B2, [0, 'Gm'], [8, 'D']), bar(B3, [0, 'Eb'], [8, 'F']), bar(B4, [0, 'Bb']),
		bar(B1, [0, 'D'], [8, 'D7']), bar(B2, [0, 'Gm'], [8, 'D']), bar(A3, [0, 'Gm'], [8, 'D']), bar(LEAD_IN, [0, 'Gm'], [8, 'F7']),
	]
	const REFRAIN = [
		bar(R1, [0, 'Bb']), bar(R2, [0, 'F'], [8, 'F7']), bar(R3, [0, 'Bb'], [8, 'F']), bar(R4, [0, 'Bb'], [12, 'F7']),
		bar(R1, [0, 'Bb']), bar(R2, [0, 'F'], [8, 'F7']), bar(A3, [0, 'Gm'], [8, 'D']),
	]
	const REFRAIN_AGAIN = [...REFRAIN, bar(LEAD_IN, [0, 'Gm'], [8, 'F7'])] // the first time, it leads back in
	const REFRAIN_LAST = [...REFRAIN, bar(END, [0, 'Gm'])]

	// ------------------------------------------------------------ the quartet
	const violin = { instrument: 'Violin', lowpass: 10000, highpass: 180, reverb: 0.45 }
	score.lane('violin1', { ...violin, volume: 1, pan: -0.45 })   // the tune
	score.lane('violin2', { ...violin, volume: 0.8, pan: -0.15 })
	score.lane('violin3', { ...violin, volume: 0.8, pan: 0.15 })
	score.lane('cello', { instrument: 'Cello', volume: 0.75, pan: 0.45, lowpass: 5000, highpass: 55, reverb: 0.45 })

	const pc = (pitch) => ((pitch % 12) + 12) % 12
	const chordTones = (name) => { const c = chord(name); return c.tones.map((tone) => pc(c.root + tone)) }
	const root = (name, low) => low + pc(chord(name).root - low)
	// Each harmony of a bar with its start and length in steps.
	const spans = (changes) => changes.map(([step, name], i) => ({ step, name, steps: (changes[i + 1]?.[0] ?? 16) - step }))

	// The second and third violins' notes for one harmony: chord tones within their ranges, the second above the
	// third, both under the lowest tune note they sound with, moving as little as possible, and with the third of
	// the chord (and its seventh, if it has one) heard somewhere in the four voices.
	let previous = [62, 58]
	function innerVoices(name, tune, ranges) {
		const tones = chordTones(name), third = tones[1], seventh = tones[3]
		const heard = new Set([...tune.map(pc), tones[0]]) // the tune and the cello's root
		const under = Math.min(...tune)
		const within = ([low, high]) => Array.from({ length: high - low + 1 }, (_, i) => low + i).filter((p) => tones.includes(pc(p)))
		let best = null
		for (const upper of within(ranges[0])) for (const lower of within(ranges[1])) {
			if (upper <= lower) continue
			const has = new Set([...heard, pc(upper), pc(lower)])
			const cost = Math.abs(upper - previous[0]) + Math.abs(lower - previous[1])
				+ (upper >= under ? 8 : 0) + (pc(upper) === pc(lower) ? 5 : 0)
				+ (has.has(third) ? 0 : 12) + (seventh !== undefined && !has.has(seventh) ? 8 : 0)
				+ (upper - lower > 9 ? 3 : 0)
			if (!best || cost < best.cost) best = { cost, upper, lower }
		}
		previous = [best.upper, best.lower]
		return previous
	}

	// One bar of the tune for the quartet.
	//   level    loudness of the bar (velocity)
	//   octave   the first violin's transposition, in semitones
	//   ranges   the second and third violins' ranges
	//   pulse    the inner voices and cello re-bow every `pulse` steps instead of holding each harmony
	//   last     the final bar: everything holds into the ring-out
	function play(b, { melody, changes }, { level, octave = 0, ranges = [[60, 72], [55, 67]], pulse = 0, last = false }) {
		const hold = last ? 16 : 0
		const tune = melody.map(([s, p, len], i) => [s, p, i === melody.length - 1 ? len + hold : len])
		score.line('violin1', b, tune, level, octave)
		for (const { step, name, steps } of spans(changes)) {
			const sounding = melody.filter(([s, , len]) => s < step + steps && s + len > step).map(([, p]) => p + octave)
			const [upper, lower] = innerVoices(name, sounding, ranges)
			const bass = root(name, 41), fifth = bass + 7 < 55 ? bass + 7 : bass - 5
			const single = changes.length === 1 && !last
			const strokes = pulse && !last ? Array.from({ length: steps / pulse }, (_, i) => [step + i * pulse, pulse]) : [[step, steps + hold]]
			for (const [s, len] of strokes) {
				const accent = s % 8 === 0 ? 1 : 0.85
				score.put('violin2', b, s, upper, len, level * 0.75 * accent)
				score.put('violin3', b, s, lower, len, level * 0.7 * accent)
			}
			const cello = pulse && !last ? strokes.map(([s, len]) => [s, single && s === 8 ? fifth : bass, len])
				: single ? [[0, bass, 8], [8, fifth, 8]]
				: [[step, bass, steps + hold]]
			for (const [s, p, len] of cello) score.put('cello', b, s, p, len, level * 0.85)
		}
	}

	// ------------------------------------------------------------ the form
	score.section('Intro', 1, (b) => {
		score.put('violin1', b, 0, midi('A4'), 16, 0.4)
		score.put('violin2', b, 0, midi('F#4'), 16, 0.4)
		score.put('violin3', b, 0, midi('D4'), 16, 0.4)
		score.put('cello', b, 0, midi('D3'), 16, 0.45)
	})
	score.section('Verse', VERSE, (b, entry, i) => play(b, entry, { level: i < 8 ? 0.55 : 0.65 }))
	score.section('Refrain', REFRAIN_AGAIN, (b, entry) => play(b, entry, { level: 0.8 }))
	score.section('Refrain again', REFRAIN_LAST, (b, entry, i) => play(b, entry, {
		level: 0.95, octave: 12, ranges: [[65, 79], [58, 72]], pulse: 4, last: i === REFRAIN_LAST.length - 1,
	}))
	return score
}
