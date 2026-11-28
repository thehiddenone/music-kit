// Ogg Vorbis files, made with libvorbis compiled to WebAssembly (wasm-media-encoders), so the same code runs on
// Windows, macOS and Linux with nothing to install but the npm package. The encoder takes the mix as floats,
// before the WAV's quantization, so the Ogg is made from the same samples as the WAV.
import { writeFileSync } from 'node:fs'

export const OGG_QUALITY = { min: -1, max: 10 }

// Writes channels (Float32Arrays, 1 or 2) as Ogg Vorbis at a VBR quality from -1 to 10. Returns the file's size in bytes.
export async function writeOgg(file, channels, sampleRate, quality = 6) {
	if (!(quality >= OGG_QUALITY.min && quality <= OGG_QUALITY.max)) throw new Error(`Ogg quality is ${OGG_QUALITY.min} to ${OGG_QUALITY.max} (got ${quality}).`)
	if (channels.length < 1 || channels.length > 2) throw new Error(`Ogg Vorbis output takes 1 or 2 channels (got ${channels.length}).`)
	let createOggEncoder
	try { ({ createOggEncoder } = await import('wasm-media-encoders')) } catch { throw new Error('The Ogg encoder (wasm-media-encoders) is not installed: run "music setup".') }
	const encoder = await createOggEncoder()
	encoder.configure({ channels: channels.length, sampleRate, vbrQuality: quality })
	// encode() and finalize() return views into the encoder's memory, valid only until the next call: copy each.
	const parts = [], block = 65536
	for (let at = 0; at < channels[0].length; at += block) parts.push(Buffer.from(encoder.encode(channels.map((channel) => channel.subarray(at, at + block)))))
	parts.push(Buffer.from(encoder.finalize()))
	const bytes = Buffer.concat(parts)
	writeFileSync(file, bytes)
	return bytes.length
}
