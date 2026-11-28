// Turns a score into the finished WAV and Ogg: plays each lane on its instrument, filters it, measures it,
// sums the lanes, fades, sets the loudness, writes the files and checks the WAV.
// Everything stays in 32-bit float until the file is written, and nothing is limited or compressed.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { db, filter, fromDb, kWeighted, loudness, writeWav } from './audio.mjs'
import { check } from './check.mjs'
import { OGG_QUALITY, writeOgg } from './ogg.mjs'
import { writeMidi } from './midi.mjs'
import { slug, table, VERSION } from './paths.mjs'
import { forgetNotes, pick, renderNote } from './synth.mjs'

export const MIX_DEFAULTS = { fadeIn: 0, fadeOut: 0, loop: false, lufs: -18, peak: -1, bits: 24, oggQuality: 6, lowpass: 0, length: 0, out: '', stems: false, midi: true }

// The finished mix as a score's finish callbacks see it (score.finish in lib/score.mjs): two Float32Arrays
// at the build's final level, ready to write. Change the samples in place, or use a helper, which returns a new
// FinishedAudio and records what it did for the build's report.
export class FinishedAudio {
	constructor(channels, sampleRate, notes = []) {
		if (!Array.isArray(channels) || !channels.length || !channels.every((channel) => channel instanceof Float32Array && channel.length === channels[0].length)) throw new Error('FinishedAudio needs channels of equal length (Float32Array).')
		Object.assign(this, { channels, sampleRate, notes })
	}
	get frames() { return this.channels[0].length }
	get seconds() { return this.frames / this.sampleRate }
	// Silence added before and after the music, in seconds.
	withSilence({ start = 0, end = 0 } = {}) {
		if (!(start >= 0 && end >= 0)) throw new Error('withSilence: start and end are seconds, 0 or more.')
		const before = Math.round(start * this.sampleRate), after = Math.round(end * this.sampleRate)
		const channels = this.channels.map((channel) => { const padded = new Float32Array(before + channel.length + after); padded.set(channel, before); return padded })
		const said = [start && `${start} s of silence before the music`, end && `${end} s after it`].filter(Boolean)
		return new FinishedAudio(channels, this.sampleRate, [...this.notes, ...said])
	}
}

// A small seeded generator, so "humanize" gives the same piece on every build.
function random(seed) {
	let state = (seed >>> 0) || 1
	return () => { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; return (state >>> 0) / 4294967296 }
}
const hash = (text) => [...text].reduce((sum, char) => (Math.imul(sum, 31) + char.charCodeAt(0)) | 0, 7)

// One lane as a stereo buffer the length of the piece. A loop's ringing end wraps round to its start.
async function renderLane(score, lane, instrument, frames, loop) {
	const rate = score.sampleRate
	const buffer = [new Float32Array(frames), new Float32Array(frames)]
	const panL = Math.cos((lane.pan + 1) * Math.PI / 4), panR = Math.sin((lane.pan + 1) * Math.PI / 4)
	const chance = random(score.seed * 7919 + hash(lane.name))
	const jitter = () => chance() + chance() - 1 // -1 to 1, mostly near 0
	const notes = [...lane.notes].sort((a, b) => a.at - b.at || a.pitch - b.pitch)
	for (const note of notes) {
		let start = note.at * score.stepSeconds, velocity = note.velocity
		if (lane.humanize) {
			start = Math.max(0, start + jitter() * (lane.humanize.timing ?? 0))
			velocity = Math.max(0.02, Math.min(1, velocity * (1 + jitter() * (lane.humanize.velocity ?? 0))))
		}
		const struck = lane.touch ? Math.max(1, Math.min(127, Math.round(velocity * 127))) : 127
		const sound = await renderNote(instrument, { pitch: note.pitch, velocity: struck, seconds: note.steps * score.stepSeconds, sampleRate: rate, tail: lane.tail, reverb: lane.reverb, chorus: lane.chorus })
		const gain = (lane.touch ? 1 : velocity) * lane.volume
		const from = Math.round(start * rate), length = sound.left.length
		const left = buffer[0], right = buffer[1], gl = gain * panL, gr = gain * panR
		const inside = Math.min(length, frames - from)
		for (let i = 0; i < inside; i++) { left[from + i] += sound.left[i] * gl; right[from + i] += sound.right[i] * gr }
		if (loop) for (let i = Math.max(0, inside); i < length; i++) { const at = (from + i) % frames; left[at] += sound.left[i] * gl; right[at] += sound.right[i] * gr }
	}
	forgetNotes()
	if (lane.echo?.level > 0 && lane.echo.steps > 0) {
		const shift = Math.max(1, Math.round(lane.echo.steps * score.stepSeconds * rate)), level = Math.min(0.95, lane.echo.level)
		for (const channel of buffer) {
			const dry = Float32Array.from(channel)
			// One echo, or with feedback: each echo echoes again, fading by `level` every time.
			for (let round = 1, gain = level; gain > 1e-4 && (lane.echo.feedback || round === 1); round++, gain *= level) {
				const offset = shift * round
				if (!loop && offset >= frames) break
				for (let i = 0; i < frames; i++) {
					const at = i + offset
					if (at < frames) channel[at] += dry[i] * gain
					else if (loop) channel[at % frames] += dry[i] * gain
					else break
				}
			}
		}
	}
	return buffer
}

// Builds the score into <folder>: final/<name>.wav and final/<name>.ogg beside it, build/build.json, build/<name>.mid, logs/build.log.
// options override the score's own `mix` (see MIX_DEFAULTS). Returns what build.json holds.
export async function build(score, folder, options = {}) {
	score.validate()
	folder = path.resolve(folder)
	const mix = { ...MIX_DEFAULTS, ...score.mix, ...options }
	if (![16, 24, 32].includes(mix.bits)) throw new Error('bits is 16, 24 or 32 (float).')
	if (!(mix.oggQuality >= OGG_QUALITY.min && mix.oggQuality <= OGG_QUALITY.max)) throw new Error(`oggQuality is ${OGG_QUALITY.min} to ${OGG_QUALITY.max}.`)
	const rate = score.sampleRate
	const frames = Math.round((mix.length > 0 ? mix.length : score.seconds) * rate)
	const name = slug(score.title) || 'piece'
	const out = path.resolve(folder, mix.out || `final/${name}.wav`)
	const ogg = path.join(path.dirname(out), `${path.basename(out, path.extname(out))}.ogg`) // beside the WAV, same name
	if (ogg === out) throw new Error(`out must not be an .ogg file: the build writes ${path.basename(ogg)} beside the WAV by itself.`)
	for (const part of ['build', 'logs', path.dirname(out)]) mkdirSync(path.resolve(folder, part), { recursive: true })
	const log = path.join(folder, 'logs', 'build.log')
	const say = (text) => { console.log(text); appendFileSync(log, `${text}\n`) }
	say(`--- ${new Date().toISOString()} ${score.title}: ${score.bars} bars of ${score.stepsPerBar} steps at ${score.bpm} BPM, ${score.seconds.toFixed(2)} s, music-kit ${VERSION}`)

	// The lanes' instruments first: a misspelt name should fail before anything is rendered.
	const lanes = []
	for (const lane of score.lanes.values()) if (lane.notes.length) lanes.push({ lane, instrument: await pick(lane.instrument, lane.name) })
	if (score.sections.length) say(table(score.summary()))
	say(table(score.review(score.scale, lanes.filter(({ instrument }) => instrument.drums).map(({ lane }) => lane.name))))

	const master = [new Float32Array(frames), new Float32Array(frames)]
	const spans = score.sections.length ? score.sections : [{ name: 'whole piece', startSeconds: 0 }]
	const sections = spans.map((section, i) => ({ name: section.name, from: Math.min(frames, Math.round(section.startSeconds * rate)), to: Math.min(frames, Math.round((spans[i + 1]?.startSeconds ?? frames / rate) * rate)) }))
	const report = []
	for (const { lane, instrument } of lanes) {
		const started = Date.now()
		const buffer = await renderLane(score, lane, instrument, frames, mix.loop)
		// How loud the lane is in each section, weighted the way the ear weighs frequencies.
		const power = sections.map(() => 0)
		let whole = 0, peak = 0
		for (const channel of buffer) {
			filter(channel, 'highpass', lane.highpass, rate, { order: 2, loop: mix.loop })
			filter(channel, 'lowpass', lane.lowpass, rate, { order: 4, loop: mix.loop })
			const weighted = kWeighted(channel, rate)
			sections.forEach((section, index) => { let sum = 0; for (let i = section.from; i < section.to; i++) sum += weighted[i] * weighted[i]; power[index] += sum / Math.max(1, section.to - section.from) })
			for (let i = 0; i < frames; i++) { whole += weighted[i] * weighted[i] / frames; const size = Math.abs(channel[i]); if (size > peak) peak = size }
		}
		for (let c = 0; c < 2; c++) for (let i = 0; i < frames; i++) master[c][i] += buffer[c][i]
		const row = { lane: lane.name, instrument: instrument.name, id: instrument.id, notes: lane.notes.length, whole: 10 * Math.log10(whole + 1e-30), sections: power.map((value) => 10 * Math.log10(value + 1e-30)), peakDbfs: db(peak) }
		if (mix.stems) {
			row.stem = `build/stems/${lane.name}.wav`
			mkdirSync(path.join(folder, 'build', 'stems'), { recursive: true })
			writeWav(path.join(folder, row.stem), buffer, rate, 32) // as mixed (filtered, at the lane's level), before the master gain
		}
		report.push(row)
		say(`${lane.name.padEnd(20)} ${instrument.name.padEnd(24)} ${String(lane.notes.length).padStart(5)} notes  ${((Date.now() - started) / 1000).toFixed(1)} s`)
	}

	// A few milliseconds of fade always, so an edge can't click.
	const fadeIn = Math.max(0.005, mix.fadeIn), fadeOut = Math.max(0.005, mix.fadeOut)
	for (const channel of master) {
		filter(channel, 'lowpass', mix.lowpass, rate, { order: 4, loop: mix.loop })
		if (mix.loop) continue
		const rise = Math.min(frames, Math.round(fadeIn * rate)), fall = Math.min(frames, Math.round(fadeOut * rate))
		for (let i = 0; i < rise; i++) channel[i] *= Math.sin(Math.PI / 2 * i / rise) ** 2
		for (let i = 0; i < fall; i++) channel[frames - 1 - i] *= Math.sin(Math.PI / 2 * i / fall) ** 2
	}
	let peak = 0
	for (const channel of master) for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(channel[i]))
	if (peak === 0) throw new Error('The mix is silent.')
	const measured = loudness(master, rate)
	const gain = Math.min(mix.lufs - measured, mix.peak - db(peak))
	const held = gain < mix.lufs - measured - 0.05
	const factor = fromDb(gain)
	for (const channel of master) for (let i = 0; i < frames; i++) channel[i] *= factor
	// The score's finish callbacks: after everything is measured, so they change no level, fade or section time.
	let finished = new FinishedAudio(master, rate)
	for (const [index, callback] of score.finishers.entries()) {
		const result = (await callback(finished)) ?? finished
		if (!(result instanceof FinishedAudio)) throw new Error(`score.finish callback ${index + 1} must return the audio it was given (or one made from it with its helpers).`)
		finished = result
	}
	if (finished.frames !== frames && mix.loop) say('note: a finish callback changed the length of a loop, so it may no longer repeat seamlessly')
	writeWav(out, finished.channels, rate, mix.bits)
	const oggBytes = await writeOgg(ogg, finished.channels, rate, mix.oggQuality)

	// Levels: each lane against the loudest lane, over the whole piece and inside each section.
	const relative = (values) => { const top = Math.max(...values); return values.map((value) => value < top - 45 ? '' : (value - top).toFixed(0)) }
	const wide = Math.max(8, ...report.map((lane) => lane.lane.length)) + 2
	const row = (label, cells) => `${label.slice(0, 44).padEnd(46)}${cells.map((cell) => String(cell).padStart(wide)).join('')}`
	say('Lane levels in dB below the loudest lane (blank: silent)')
	say(row('', report.map((lane) => lane.lane)))
	say(row('whole piece', relative(report.map((lane) => lane.whole))))
	if (score.sections.length) sections.forEach((section, index) => say(row(section.name, relative(report.map((lane) => lane.sections[index])))))
	say(`gain ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB -> ${(measured + gain).toFixed(1)} LUFS, peak ${(db(peak) + gain).toFixed(1)} dBFS${held ? ` (held below the ${mix.lufs} LUFS target by the ${mix.peak} dBFS peak ceiling)` : ''}`)
	say(mix.loop ? 'loop: no fades, the ringing end wrapped to the start' : `fades: ${fadeIn} s in, ${fadeOut} s out`)
	for (const line of finished.notes) say(`finish: ${line}`)

	const result = check(out, { loop: mix.loop })
	say(out)
	for (const line of result.info) say(`  ${line}`)
	for (const line of result.warnings) say(`  WARNING: ${line}`)
	if (!result.warnings.length) say('  no warnings')
	say(ogg)
	say(`  Ogg Vorbis, quality ${mix.oggQuality}, ${(oggBytes / 1e6).toFixed(1)} MB, ${Math.round(oggBytes * 8 / finished.seconds / 1000)} kbps on average (made from the same mix; the checks above are the WAV's)`)

	let midiFile = null
	if (mix.midi) {
		midiFile = path.join(folder, 'build', `${name}.mid`)
		writeFileSync(midiFile, writeMidi(score, lanes))
	}
	const manifest = {
		title: score.title, kit: VERSION, built: new Date().toISOString(), out, ogg, oggBytes, midi: midiFile,
		bpm: score.bpm, bars: score.bars, stepsPerBar: score.stepsPerBar, seconds: finished.seconds, sampleRate: rate,
		mix: { ...mix, fadeIn, fadeOut }, gainDb: gain, lufs: measured + gain, peakDbfs: db(peak) + gain,
		sections: score.sections, lanes: report, check: result,
	}
	writeFileSync(path.join(folder, 'build', 'build.json'), `${JSON.stringify(manifest, null, '\t')}\n`)
	return manifest
}
