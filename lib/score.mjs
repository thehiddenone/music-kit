// A score written note by note. build.mjs turns it into sound.
//
//   const score = new Score({ title: 'Theme', bpm: 60, bars: 40, scale: [7, 9, 11, 0, 2, 4, 6], mix: { fadeIn: 12, fadeOut: 12 } })
//   score.lane('lead', { instrument: 'Mandolin', volume: 1, pan: -0.3, delay: 0.5, lowpass: 14000 })
//   score.section('Theme', ['G', 'D', 'Em', 'C'], (bar, chord, i) => score.line('lead', bar, [[0, 74, 6], [6, 79, 2]], 0.8))
import { clock, noteName } from './paths.mjs'

export class Score {
	// A step is a sixteenth note at `bpm`; a bar is `stepsPerBar` of them (16 = 4/4, 12 = 3/4 or 12/8 felt in triplets).
	// The piece lasts bars x bar length + ringOut seconds; ringOut lets the last notes die away when there's no fade-out.
	// scale: the piece's pitch classes (0 = C), used to list notes outside it. mix: the build's defaults
	// (fadeIn, fadeOut, loop, lufs, peak, bits, lowpass, out). seed: for lanes that use `humanize`.
	constructor({ title, bpm, bars, stepsPerBar = 16, ringOut = 0, sampleRate = 44100, scale = null, mix = {}, seed = 1 }) {
		if (!title) throw new Error('A score needs a title.')
		if (!(bpm >= 20 && bpm <= 400)) throw new Error('bpm must be between 20 and 400.')
		if (!Number.isInteger(bars) || bars < 1 || !Number.isInteger(stepsPerBar) || stepsPerBar < 1) throw new Error('bars and stepsPerBar must be whole numbers.')
		if (![22050, 32000, 44100, 48000, 88200, 96000].includes(sampleRate)) throw new Error('sampleRate must be a usual one (44100 or 48000).')
		Object.assign(this, { title, bpm, bars, stepsPerBar, ringOut, sampleRate, scale, mix, seed })
		this.lanes = new Map()
		this.sections = []
		this.cursor = 0
		this.finishers = []
	}
	get stepSeconds() { return 15 / this.bpm }
	get barSeconds() { return this.stepsPerBar * this.stepSeconds }
	get seconds() { return this.bars * this.barSeconds + this.ringOut }

	// An instrument's part.
	//   instrument  a name or ID ("music instruments" lists them)
	//   volume      the lane's level, 1 = as written; may go above 1 for an instrument whose samples are soft
	//   pan         -1 (left) to 1 (right)
	//   delay       0-1: one echo three steps later, at 0.38 x this. Or echo: { steps, level, feedback } for any other.
	//   lowpass, highpass   filters in Hz
	//   touch       false: every note is played at full strength and scaled by its velocity, so velocity changes
	//               loudness only. true: velocity is how hard the instrument is struck, and changes its tone too
	//               (soft notes are darker, and much quieter: level falls roughly with velocity squared).
	//   reverb, chorus   0-1: how much of the synthesizer's reverb and chorus; unset = the instrument's own amount
	//   tail        seconds a note may ring after its end; unset = until it has died away
	//   humanize    { timing: seconds, velocity: share }: random offsets, the same on every build
	lane(name, { instrument, volume = 1, pan = 0, delay = 0, echo = null, lowpass = 0, highpass = 20, touch = false, reverb, chorus, tail = 0, humanize = null }) {
		if (this.lanes.has(name)) throw new Error(`Lane ${name} is defined twice.`)
		if (!instrument) throw new Error(`Lane ${name} needs an instrument.`)
		if (!echo && delay > 0) echo = { steps: 3, level: 0.38 * delay }
		this.lanes.set(name, { name, instrument, volume, pan, echo, lowpass, highpass, touch, reverb, chorus, tail, humanize, notes: [] })
		return this
	}

	// One note. step counts sixteenths from the start of `bar` and may run past the bar; velocity is 0-1.
	// step and steps may be fractions (a triplet eighth is 4/3 steps), bar and pitch are whole numbers.
	put(lane, bar, step, pitch, steps, velocity) {
		const target = this.lanes.get(lane)
		if (!target) throw new Error(`No lane named ${lane}.`)
		const at = bar * this.stepsPerBar + step
		if (!Number.isInteger(bar) || !Number.isInteger(pitch) || !Number.isFinite(step) || !Number.isFinite(steps) || at < 0 || at >= this.bars * this.stepsPerBar) throw new Error(`${lane}: a note at bar ${bar}, step ${step} is outside the piece.`)
		if (pitch < 0 || pitch > 127 || !(steps > 0)) throw new Error(`${lane}, bar ${bar}: pitch ${pitch} or length ${steps} is out of range.`)
		if (!(velocity > 0)) return this
		target.notes.push({ at, pitch, steps, velocity: Math.min(1, velocity) })
		return this
	}
	// A phrase inside one bar: [[step, pitch, steps], ...]. Notes after the first are a little softer; shift transposes.
	line(lane, bar, notes, velocity, shift = 0) {
		notes.forEach(([step, pitch, steps], index) => this.put(lane, bar, step, pitch + shift, steps, velocity * (index === 0 ? 1 : 0.9)))
		return this
	}
	// Several notes at once: pitches sounding together from `step` for `steps`.
	chord(lane, bar, step, pitches, steps, velocity) {
		for (const pitch of pitches) this.put(lane, bar, step, pitch, steps, velocity)
		return this
	}
	// The next stretch of the piece: a list with one entry (a chord, say) per bar, or a number of bars.
	// write(bar, entry, index) is called for each of its bars.
	section(name, bars, write) {
		const entries = Array.isArray(bars) ? bars : Array.from({ length: bars })
		if (this.cursor + entries.length > this.bars) throw new Error(`Section "${name}" runs past bar ${this.bars}.`)
		this.sections.push({ name, fromBar: this.cursor + 1, toBar: this.cursor + entries.length, startSeconds: this.cursor * this.barSeconds })
		entries.forEach((entry, index) => write(this.cursor + index, entry, index))
		this.cursor += entries.length
		return this
	}

	// The last word on the sound: callback(audio) runs after the mix is finished (levels, fades, loudness) and
	// before the file is written and checked. audio is a FinishedAudio (lib/build.mjs): its channels, sampleRate
	// and seconds, and helpers such as audio.withSilence({ start: 2 }). Return the audio to write (a new one or
	// the same one changed in place). Several callbacks run in the order given.
	//   score.finish((audio) => audio.withSilence({ start: 2 }))
	finish(callback) {
		if (typeof callback !== 'function') throw new Error('score.finish needs a function: (audio) => audio.')
		this.finishers.push(callback)
		return this
	}

	// Throws when the score can't be built as written.
	validate() {
		if (this.sections.length && this.cursor !== this.bars) throw new Error(`The sections hold ${this.cursor} bars, but the score has ${this.bars}.`)
		if (![...this.lanes.values()].some((lane) => lane.notes.length)) throw new Error('The score has no notes.')
	}
	// The form at a glance: each section's start time and how many notes each lane plays in it.
	summary() {
		return this.sections.map((section) => {
			const from = (section.fromBar - 1) * this.stepsPerBar, to = section.toBar * this.stepsPerBar
			const row = { section: section.name, at: clock(section.startSeconds), bars: section.toBar - section.fromBar + 1 }
			for (const lane of this.lanes.values()) row[lane.name] = lane.notes.filter((note) => note.at >= from && note.at < to).length || ''
			return row
		})
	}
	// Each lane's range, and its notes outside the scale: a wrong number in a note table is a wrong note
	// that nothing else will catch. Lanes in `except` (drum kits, whose pitches choose drums) are left out.
	review(scale = this.scale, except = []) {
		const inScale = scale ? new Set(scale.map((pitch) => ((pitch % 12) + 12) % 12)) : null
		return [...this.lanes.values()].filter((lane) => lane.notes.length && !except.includes(lane.name)).map((lane) => {
			const pitches = lane.notes.map((note) => note.pitch)
			const row = { lane: lane.name, notes: lane.notes.length, lowest: noteName(Math.min(...pitches)), highest: noteName(Math.max(...pitches)) }
			if (inScale) {
				const outside = lane.notes.filter((note) => !inScale.has(note.pitch % 12)).map((note) => `${noteName(note.pitch)} in bar ${Math.floor(note.at / this.stepsPerBar) + 1}`)
				row['outside the scale'] = outside.length ? `${outside.length}: ${[...new Set(outside)].slice(0, 8).join(', ')}${outside.length > 8 ? ', ...' : ''}` : 'none'
			}
			return row
		})
	}
}

// Note helpers for scores.
const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
// "G4" -> 67, "F#3" -> 54, "Bb2" -> 46. Middle C is C4 = 60.
export function midi(name) {
	const match = /^([A-Ga-g])([#b]*)(-?\d+)$/.exec(name)
	if (!match) throw new Error(`"${name}" is not a note name such as G4 or Bb2.`)
	const shift = [...match[2]].reduce((sum, sign) => sum + (sign === '#' ? 1 : -1), 0)
	return LETTERS[match[1].toUpperCase()] + shift + 12 * (Number(match[3]) + 1)
}
const QUALITIES = { '': [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], add9: [0, 4, 7, 14], m9: [0, 3, 7, 10, 14], maj9: [0, 4, 7, 11, 14], 9: [0, 4, 7, 10, 14], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10] }
// "Em7" -> { root: 4, bass: 4, tones: [0, 3, 7, 10], pitches(octave) }. "D/F#" names its bass note.
// pitches(3) gives the chord's notes upward from its root in octave 3 (C3 = 48).
export function chord(name) {
	const match = /^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/.exec(name)
	const tones = match && QUALITIES[match[2]]
	if (!tones) throw new Error(`"${name}" is not a chord this helper knows (qualities: ${Object.keys(QUALITIES).filter(Boolean).join(', ')}).`)
	const root = midi(`${match[1]}0`) % 12
	return { name, root, bass: match[3] ? midi(`${match[3]}0`) % 12 : root, tones, pitches: (octave) => tones.map((tone) => 12 * (octave + 1) + root + tone) }
}
// The pitch classes of a key: scale('G') or scale('E', 'minor'); modes by name.
const MODES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], harmonic: [0, 2, 3, 5, 7, 8, 11], pentatonic: [0, 2, 4, 7, 9], 'minor pentatonic': [0, 3, 5, 7, 10] }
export function scale(tonic, mode = 'major') {
	if (!MODES[mode]) throw new Error(`Unknown mode "${mode}": ${Object.keys(MODES).join(', ')}.`)
	const root = midi(`${tonic}0`) % 12
	return MODES[mode].map((step) => (root + step) % 12)
}
