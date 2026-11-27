// WAV reading and writing, filters, loudness and a small FFT. No dependencies.
import { readFileSync, writeFileSync } from 'node:fs'

export const db = (value) => 20 * Math.log10(Math.max(value, 1e-12))
export const fromDb = (value) => 10 ** (value / 20)

// ---------------------------------------------------------------- WAV
// Reads PCM (16, 24 or 32 bits) or 32-bit float WAV into one Float32Array per channel.
export function readWav(file) {
	const bytes = readFileSync(file)
	if (bytes.length < 44 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WAVE') throw new Error(`${file} is not a WAV file.`)
	let format = 0, channelCount = 0, sampleRate = 0, bits = 0, block = 0, dataAt = -1, dataBytes = 0
	for (let at = 12; at + 8 <= bytes.length;) {
		const tag = bytes.toString('latin1', at, at + 4), size = bytes.readUInt32LE(at + 4)
		if (tag === 'fmt ') {
			format = bytes.readUInt16LE(at + 8); channelCount = bytes.readUInt16LE(at + 10); sampleRate = bytes.readUInt32LE(at + 12)
			block = bytes.readUInt16LE(at + 20); bits = bytes.readUInt16LE(at + 22)
			if (format === 0xfffe && size >= 26) format = bytes.readUInt16LE(at + 32) // extensible: the real format follows
		} else if (tag === 'data') { dataAt = at + 8; dataBytes = Math.min(size, bytes.length - dataAt) }
		at += 8 + size + size % 2
	}
	const float = format === 3 && bits === 32
	if (dataAt < 0 || !(float || (format === 1 && [16, 24, 32].includes(bits)))) throw new Error(`${file}: unsupported WAV (format ${format}, ${bits} bits).`)
	const frames = Math.floor(dataBytes / block)
	const channels = Array.from({ length: channelCount }, () => new Float32Array(frames))
	for (let frame = 0, at = dataAt; frame < frames; frame++) for (let c = 0; c < channelCount; c++, at += bits / 8) {
		let sample
		if (float) sample = bytes.readFloatLE(at)
		else if (bits === 16) sample = bytes.readInt16LE(at) / 32768
		else if (bits === 24) sample = bytes.readIntLE(at, 3) / 8388608
		else sample = bytes.readInt32LE(at) / 2147483648
		channels[c][frame] = sample
	}
	return { channels, sampleRate, bits, float, frames, seconds: frames / sampleRate }
}

// Writes 24-bit PCM (default), 16-bit PCM with dither, or 32-bit float.
export function writeWav(file, channels, sampleRate, bits = 24) {
	const frames = channels[0].length, count = channels.length, width = bits / 8
	const out = Buffer.alloc(44 + frames * count * width)
	out.write('RIFF', 0, 'latin1'); out.writeUInt32LE(36 + frames * count * width, 4); out.write('WAVEfmt ', 8, 'latin1')
	out.writeUInt32LE(16, 16); out.writeUInt16LE(bits === 32 ? 3 : 1, 20); out.writeUInt16LE(count, 22); out.writeUInt32LE(sampleRate, 24)
	out.writeUInt32LE(sampleRate * count * width, 28); out.writeUInt16LE(count * width, 32); out.writeUInt16LE(bits, 34)
	out.write('data', 36, 'latin1'); out.writeUInt32LE(frames * count * width, 40)
	// Triangular dither for 16 bits, from a fixed seed so the same mix gives the same file.
	let seed = 0x9e3779b9
	const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296 }
	for (let frame = 0, at = 44; frame < frames; frame++) for (let c = 0; c < count; c++, at += width) {
		const sample = Math.max(-1, Math.min(1, channels[c][frame]))
		if (bits === 32) out.writeFloatLE(sample, at)
		else if (bits === 24) out.writeIntLE(Math.max(-8388608, Math.min(8388607, Math.round(sample * 8388607))), at, 3)
		else out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(sample * 32767 + random() - random()))), at)
	}
	writeFileSync(file, out)
}

// ---------------------------------------------------------------- filters
function biquad(kind, hz, q, sampleRate) {
	const w = 2 * Math.PI * hz / sampleRate, cos = Math.cos(w), alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha
	const b = kind === 'lowpass' ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
	return { b0: b[0] / a0, b1: b[1] / a0, b2: b[2] / a0, a1: -2 * cos / a0, a2: (1 - alpha) / a0 }
}
function run(samples, { b0, b1, b2, a1, a2 }, warmFrom = samples.length) {
	let z1 = 0, z2 = 0
	// For a loop, the filter first runs over the end of the buffer, so it meets the start as it left the end.
	for (let i = warmFrom; i < samples.length; i++) { const x = samples[i], y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y }
	for (let i = 0; i < samples.length; i++) { const x = samples[i], y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; samples[i] = y }
}
// Butterworth filters, in place. order 2 falls 12 dB per octave, order 4 falls 24.
export function filter(samples, kind, hz, sampleRate, { order = 4, loop = false } = {}) {
	if (!(hz > 0) || hz >= sampleRate / 2) return
	const warmFrom = loop ? Math.max(0, samples.length - sampleRate * 2) : samples.length
	for (const q of order === 4 ? [0.54119610, 1.30656296] : [Math.SQRT1_2]) run(samples, biquad(kind, hz, q, sampleRate), warmFrom)
}

// ---------------------------------------------------------------- loudness (ITU-R BS.1770 integrated, LUFS)
// The loudness measure's weighting: roughly how the ear weighs frequencies.
export function kWeighted(samples, sampleRate) {
	const out = Float32Array.from(samples)
	{ // high shelf
		const k = Math.tan(Math.PI * 1681.974450955533 / sampleRate), q = 0.7071752369554196, vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416
		const a0 = 1 + k / q + k * k
		run(out, { b0: (vh + vb * k / q + k * k) / a0, b1: 2 * (k * k - vh) / a0, b2: (vh - vb * k / q + k * k) / a0, a1: 2 * (k * k - 1) / a0, a2: (1 - k / q + k * k) / a0 })
	}
	{ // high-pass
		const k = Math.tan(Math.PI * 38.13547087602444 / sampleRate), q = 0.5003270373238773, a0 = 1 + k / q + k * k
		run(out, { b0: 1, b1: -2, b2: 1, a1: 2 * (k * k - 1) / a0, a2: (1 - k / q + k * k) / a0 })
	}
	return out
}
export function loudness(channels, sampleRate) {
	const weighted = channels.map((channel) => kWeighted(channel, sampleRate))
	const size = Math.round(sampleRate * 0.4), hop = Math.round(sampleRate * 0.1), frames = channels[0].length
	const blocks = []
	for (let start = 0; start + size <= frames; start += hop) {
		let power = 0
		for (const channel of weighted) { let sum = 0; for (let i = start; i < start + size; i++) sum += channel[i] * channel[i]; power += sum / size }
		blocks.push(power)
	}
	const lufs = (power) => -0.691 + 10 * Math.log10(Math.max(power, 1e-20))
	const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length)
	const loud = blocks.filter((power) => lufs(power) > -70)
	if (!loud.length) return -Infinity
	const gate = lufs(mean(loud)) - 10
	return lufs(mean(loud.filter((power) => lufs(power) > gate)))
}

// ---------------------------------------------------------------- spectrum
// In-place radix-2 FFT of real input; returns the power of each bin up to half the sample rate.
export function powerSpectrum(samples, start, size) {
	const re = new Float64Array(size), im = new Float64Array(size)
	for (let i = 0; i < size; i++) re[i] = (samples[start + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / size))
	for (let i = 1, j = 0; i < size; i++) {
		let bit = size >> 1
		for (; j & bit; bit >>= 1) j ^= bit
		j ^= bit
		if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t }
	}
	for (let length = 2; length <= size; length <<= 1) {
		const angle = -2 * Math.PI / length, wr = Math.cos(angle), wi = Math.sin(angle)
		for (let i = 0; i < size; i += length) {
			let cr = 1, ci = 0
			for (let k = 0; k < length / 2; k++) {
				const a = i + k, b = a + length / 2
				const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr
				re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
				const next = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = next
			}
		}
	}
	const power = new Float64Array(size / 2)
	// Scaled so that a full-scale sine reads about 0.5 (its mean square) summed over its bins.
	const scale = 1 / (size * size * 0.375) * 2
	for (let i = 0; i < size / 2; i++) power[i] = (re[i] * re[i] + im[i] * im[i]) * scale
	return power
}
// Mean-square level of a window inside each band [lowHz, highHz).
export function bandLevels(samples, start, size, sampleRate, bands) {
	const power = powerSpectrum(samples, start, size)
	return bands.map(([low, high]) => {
		let sum = 0
		for (let i = Math.ceil(low * size / sampleRate); i < Math.min(power.length, Math.ceil(high * size / sampleRate)); i++) sum += power[i]
		return sum
	})
}
