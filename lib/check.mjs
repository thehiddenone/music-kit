// Measures a finished WAV and warns about faults nobody may have listened for yet:
// clipping, a glitch or crackle at the start or end, hiss, silent gaps, a lopsided or offset signal.
//   node check.mjs <file.wav> [--loop]
// Exits with code 1 when it has warnings.
import { pathToFileURL } from 'node:url'
import { bandLevels, db, loudness, readWav } from './audio.mjs'

const time = (seconds) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`
const percentile = (list, share) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))]

export function check(file, { loop = false } = {}) {
	const wav = readWav(file)
	const { channels, sampleRate, frames } = wav
	const info = [], warnings = []
	const mono = new Float32Array(frames)
	for (const channel of channels) for (let i = 0; i < frames; i++) mono[i] += channel[i] / channels.length

	// ---- level
	let peak = 0, clipped = 0, square = 0
	const means = [], rms = []
	for (const channel of channels) {
		let sum = 0, own = 0
		for (let i = 0; i < frames; i++) { const value = channel[i], size = Math.abs(value); sum += value; own += value * value; if (size > peak) peak = size; if (size >= 0.999) clipped++ }
		means.push(sum / frames); rms.push(Math.sqrt(own / frames)); square += own
	}
	const lufs = loudness(channels, sampleRate)
	info.push(`${wav.seconds.toFixed(2)} s, ${sampleRate} Hz, ${wav.float ? '32-bit float' : `${wav.bits}-bit`}, ${channels.length} channel${channels.length > 1 ? 's' : ''}`)
	info.push(`loudness ${lufs.toFixed(1)} LUFS, average ${db(Math.sqrt(square / frames / channels.length)).toFixed(1)} dBFS, peak ${db(peak).toFixed(1)} dBFS`)
	if (peak === 0) { warnings.push('The file is silent.'); return { info, warnings } }
	if (clipped) warnings.push(`${clipped} samples are at full scale: the mix clips. Lower the loudness target or the peak ceiling.`)
	const offset = Math.max(...means.map(Math.abs))
	if (offset > 0.001) warnings.push(`The signal is offset from zero by ${db(offset).toFixed(0)} dBFS (DC). Use a high-pass filter.`)
	if (channels.length === 2 && Math.abs(db(rms[0]) - db(rms[1])) > 3) warnings.push(`Left and right differ by ${(db(rms[0]) - db(rms[1])).toFixed(1)} dB on average: check the lanes' pan.`)

	// ---- silent gaps
	let first = 0, last = frames - 1
	while (first < frames && Math.abs(mono[first]) < 1e-4) first++
	while (last > first && Math.abs(mono[last]) < 1e-4) last--
	info.push(`sound from ${time(first / sampleRate)} to ${time(last / sampleRate)}`)
	const hop = Math.round(sampleRate / 2)
	let gapStart = -1
	const gaps = []
	for (let start = first; start <= last; start += hop) {
		let sum = 0
		const end = Math.min(last + 1, start + hop)
		for (let i = start; i < end; i++) sum += mono[i] * mono[i]
		const quiet = db(Math.sqrt(sum / (end - start))) < -70 && end < last
		if (quiet && gapStart < 0) gapStart = start
		if (!quiet && gapStart >= 0) { if (start - gapStart >= sampleRate * 2) gaps.push(`${time(gapStart / sampleRate)}-${time(start / sampleRate)}`); gapStart = -1 }
	}
	if (gaps.length) warnings.push(`Silent for 2 s or more inside the piece at ${gaps.join(', ')}.`)

	// ---- the two ends: an abrupt edge, or a short high-pitched burst where the music hasn't begun or has ended
	const size = 1024, bands = [[0, sampleRate / 2], [4000, sampleRate / 2]]
	const share = (start, length) => {
		let total = 0, high = 0
		for (let at = start; at + size <= start + length; at += size) { const [all, top] = bandLevels(mono, at, size, sampleRate, bands); total += all; high += top }
		return total > 0 ? high / total : 0
	}
	const edge = (name, fromStart) => {
		let nonZero = fromStart ? 0 : frames - 1
		while (nonZero > 0 && nonZero < frames - 1 && mono[nonZero] === 0) nonZero += fromStart ? 1 : -1
		let edgePeak = 0
		for (let i = 0; i < Math.round(sampleRate * 0.002); i++) edgePeak = Math.max(edgePeak, Math.abs(mono[fromStart ? i : frames - 1 - i]))
		if (fromStart && db(edgePeak) > -40) warnings.push(`The file starts abruptly at ${db(edgePeak).toFixed(0)} dBFS: without a fade it may click.`)
		if (!fromStart) {
			// A piece that ends on its own should have died away by its last quarter second.
			const tail = Math.min(frames, Math.round(sampleRate / 4))
			let sum = 0
			for (let i = frames - tail; i < frames; i++) sum += mono[i] * mono[i]
			const level = db(Math.sqrt(sum / tail))
			info.push(`last quarter second: ${level.toFixed(0)} dBFS`)
			if (level > -50) warnings.push(`The file ends while the music is still sounding (${level.toFixed(0)} dBFS in its last quarter second): it is cut off. Give the score a longer ringOut, end the last notes earlier, or add a fade-out.`)
		}
		// Compared with the music a few seconds further in.
		const span = Math.round(sampleRate * 1.5)
		const reference = fromStart ? share(nonZero + span, sampleRate * 6) : share(Math.max(0, nonZero - span - sampleRate * 6), sampleRate * 6)
		let bright = 0, brightPeak = 0
		for (let k = 0; k * (size / 2) + size <= span; k++) {
			const start = fromStart ? nonZero + k * (size / 2) : nonZero - size - k * (size / 2)
			if (start < 0 || start + size > frames) break
			const [all, top] = bandLevels(mono, start, size, sampleRate, bands)
			let windowPeak = 0
			for (let i = start; i < start + size; i++) windowPeak = Math.max(windowPeak, Math.abs(mono[i]))
			if (all > 0 && top / all > Math.max(0.5, 3 * reference) && db(windowPeak) > -100) { bright++; brightPeak = Math.max(brightPeak, windowPeak) }
		}
		const ms = Math.round(bright * size / 2 / sampleRate * 1000)
		info.push(`${name}: ${ms} ms mostly above 4 kHz${bright ? ` (peak ${db(brightPeak).toFixed(0)} dBFS)` : ''}; the music beside it has ${(reference * 100).toFixed(0)}% of its energy there`)
		if (bright >= 2) warnings.push(`The ${name} has ${ms} ms of high-pitched sound (peak ${db(brightPeak).toFixed(0)} dBFS) that the music beside it doesn't have: a click, a noisy note attack, or crackle from fading at 16 bits. Look at the first notes' instruments, and write 24 bits.`)
	}
	if (!loop) { edge('start', true); edge('end', false) }
	if (loop) {
		let usual = 0
		for (let i = 1; i < Math.min(frames, sampleRate / 10); i++) usual = Math.max(usual, Math.abs(mono[i] - mono[i - 1]), Math.abs(mono[frames - i] - mono[frames - i - 1]))
		const seam = Math.abs(mono[0] - mono[frames - 1])
		info.push(`loop seam: jump ${db(seam).toFixed(0)} dBFS, largest jump beside it ${db(usual).toFixed(0)} dBFS`)
		if (seam > 3 * usual && db(seam) > -60) warnings.push(`The loop's seam jumps by ${db(seam).toFixed(0)} dBFS: it will click.`)
	}

	// ---- hiss: what is left above 12 kHz when the music is at its darkest
	if (sampleRate >= 40000) {
		const window = 16384, floor = []
		for (let start = first; start + window <= last; start += window) {
			const [all, top] = bandLevels(mono, start, window, sampleRate, [[0, sampleRate / 2], [12000, 20000]])
			if (db(Math.sqrt(all)) > -50) floor.push(db(Math.sqrt(top)))
		}
		if (floor.length >= 10) {
			const low = percentile(floor, 0.1)
			info.push(`above 12 kHz: ${low.toFixed(0)} dBFS in the darkest tenth of the piece, ${percentile(floor, 0.5).toFixed(0)} dBFS typically`)
			if (low > -88) warnings.push(`Even the darkest passages hold ${low.toFixed(0)} dBFS above 12 kHz: that is hiss unless an instrument really plays up there all the time. Low-pass the lanes that don't need it, and check that no stem was rendered quiet.`)
		}
	}
	return { info, warnings }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
	const files = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
	if (!files.length) { console.error('Usage: node check.mjs <file.wav> [--loop]'); process.exit(2) }
	let failed = false
	for (const file of files) {
		const { info, warnings } = check(file, { loop: process.argv.includes('--loop') })
		console.log(file)
		for (const line of info) console.log(`  ${line}`)
		for (const line of warnings) console.log(`  WARNING: ${line}`)
		if (!warnings.length) console.log('  no warnings')
		failed ||= warnings.length > 0
	}
	process.exit(failed ? 1 : 0)
}
