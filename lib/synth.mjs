// The instruments: every preset of every SoundFont (.sf2, .sf3, .dls) in the kit's soundfonts folder,
// played by spessasynth_core. A note is synthesized on its own and cached, so a piece is the sum of its notes.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { slug, soundfontFolder } from './paths.mjs'

let core = null, loaded = null

const FAMILIES = ['Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'Ethnic', 'Percussive', 'Sound effects']

// Loads the SoundFonts once. Returns [{ id, name, family, drums, program, bankMSB, bankLSB, file, ... }].
export async function instruments() {
	if (loaded) return loaded
	try { core = await import('spessasynth_core') } catch { throw new Error('The synthesizer library is missing: run "node bin/music.mjs setup" in the kit\'s folder.') }
	const folder = soundfontFolder()
	const files = existsSync(folder) ? readdirSync(folder).filter((name) => /\.(sf2|sf3|dls)$/i.test(name)).sort() : []
	if (!files.length) throw new Error(`No SoundFont in ${folder}: run "node bin/music.mjs setup", or put an .sf2 file there.`)
	const list = []
	for (const file of files) {
		const data = readFileSync(path.join(folder, file))
		const bank = core.SoundBankLoader.fromArrayBuffer(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
		const prefix = slug(file.replace(/\.[^.]+$/, ''))
		for (const preset of bank.presets) {
			// A SoundFont holds drum kits in two ways: General MIDI's drum bank, and (XG style) ordinary banks 120 and 127.
			const gsDrums = !!preset.isGMGSDrum, drums = !!(gsDrums || preset.isDrum || preset.bankMSB === 120)
			list.push({
				id: `${prefix}:${preset.bankMSB}-${preset.bankLSB}-${preset.program}${gsDrums ? '-drums' : ''}`, name: preset.name.trim(),
				family: drums ? 'Drums' : FAMILIES[Math.floor(preset.program / 8)] ?? 'Other', drums, gsDrums,
				program: preset.program, bankMSB: preset.bankMSB, bankLSB: preset.bankLSB, file, bank, preset,
			})
		}
	}
	loaded = list
	return loaded
}

// The instrument an ID or name means: the exact ID, the exact name, or the only name containing it.
export async function pick(wanted, lane = '') {
	const library = await instruments()
	const text = String(wanted).toLowerCase()
	const exact = library.filter((instrument) => instrument.id === wanted || instrument.name.toLowerCase() === text)
	const found = exact.length ? exact : library.filter((instrument) => instrument.name.toLowerCase().includes(text))
	if (found.length === 1) return found[0]
	const where = lane ? `Lane ${lane}: ` : ''
	const names = found.slice(0, 12).map((instrument) => `${instrument.name} (${instrument.id})`).join(', ')
	throw new Error(found.length ? `${where}"${wanted}" matches several instruments; use an ID: ${names}` : `${where}no instrument is called "${wanted}". List them with "music instruments".`)
}

const cache = new Map()
const BLOCK = 128
const SILENT = 10 ** (-110 / 20)

// One note alone, in stereo, from its start until it has died away.
//   velocity   1-127: what the instrument is struck with (it changes tone as well as level)
//   seconds    how long the key is held
//   tail       seconds kept after the key is let go; 0 = until the sound (and its reverb) is gone, at most 12 s
//   reverb, chorus   0-1 send levels, or undefined for the instrument's own
// The same arguments always give the same samples, so results are shared: don't write into them.
export async function renderNote(instrument, { pitch, velocity = 127, seconds, sampleRate = 44100, tail = 0, reverb, chorus }) {
	const held = Math.max(1, Math.round(seconds * sampleRate))
	const key = [instrument.id, pitch, velocity, held, sampleRate, tail, reverb ?? '', chorus ?? ''].join('|')
	const cached = cache.get(key)
	if (cached) return cached
	const { SpessaSynthProcessor, MIDIControllers } = core
	const synth = new SpessaSynthProcessor(sampleRate, { eventsEnabled: false })
	synth.soundBankManager.addSoundBank(instrument.bank, 'kit')
	await synth.processorInitialized
	synth.setSystemParameter('autoAllocateVoices', true)
	const channel = instrument.gsDrums ? 9 : 0
	synth.midiChannels[channel].setDrums(instrument.gsDrums)
	synth.controllerChange(channel, MIDIControllers.bankSelect, instrument.bankMSB)
	synth.controllerChange(channel, MIDIControllers.bankSelectLSB, instrument.bankLSB)
	synth.programChange(channel, instrument.program)
	if (reverb !== undefined) synth.controllerChange(channel, MIDIControllers.reverbDepth, Math.round(127 * Math.max(0, Math.min(1, reverb))))
	if (chorus !== undefined) synth.controllerChange(channel, MIDIControllers.chorusDepth, Math.round(127 * Math.max(0, Math.min(1, chorus))))
	synth.noteOn(channel, pitch, velocity)

	const limit = held + Math.round((tail > 0 ? tail : 12) * sampleRate)
	let left = new Float32Array(Math.min(limit, held + sampleRate * 2)), right = new Float32Array(left.length)
	let at = 0, released = false, quiet = 0
	while (at < limit) {
		if (!released && at >= held) { synth.noteOff(channel, pitch); released = true }
		const count = Math.min(BLOCK, limit - at, released ? BLOCK : held - at)
		if (at + count > left.length) {
			const grown = Math.min(limit, left.length * 2)
			const l = new Float32Array(grown), r = new Float32Array(grown)
			l.set(left); r.set(right); left = l; right = r
		}
		synth.process(left, right, at, count)
		at += count
		if (released && tail <= 0) {
			let peak = 0
			for (let i = at - count; i < at; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
			quiet = peak < SILENT ? quiet + count : 0
			if (quiet > sampleRate / 5) break // a fifth of a second under -110 dBFS: it has gone
		}
	}
	// The processor is left to the garbage collector: destroying it would destroy the SoundFont it shares.
	// Where the tail is cut by a limit, it is brought to zero over a few milliseconds so it can't click.
	const fade = Math.min(at, Math.round(sampleRate * 0.01))
	for (let i = 0; i < fade; i++) { const gain = i / fade; left[at - 1 - i] *= gain; right[at - 1 - i] *= gain }
	const note = { left: left.subarray(0, at), right: right.subarray(0, at) }
	cache.set(key, note)
	return note
}
export const forgetNotes = () => cache.clear()
