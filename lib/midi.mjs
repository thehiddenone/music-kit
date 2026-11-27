// The score as a standard MIDI file (format 1, one track per lane), for opening in a notation program or a DAW.
// It holds the notes, tempo and instruments' program numbers; the mix (levels, filters, echo) isn't in it.
const TICKS_PER_STEP = 120 // 480 per quarter note

const variable = (value) => {
	const bytes = [value & 0x7f]
	while ((value >>= 7) > 0) bytes.unshift((value & 0x7f) | 0x80)
	return bytes
}
function track(events) {
	events.sort((a, b) => a.tick - b.tick || a.order - b.order)
	const bytes = []
	let last = 0
	for (const event of events) { bytes.push(...variable(event.tick - last), ...event.bytes); last = event.tick }
	bytes.push(0, 0xff, 0x2f, 0)
	const head = Buffer.alloc(8)
	head.write('MTrk', 0, 'latin1'); head.writeUInt32BE(bytes.length, 4)
	return Buffer.concat([head, Buffer.from(bytes)])
}
const text = (type, value) => { const bytes = [...Buffer.from(value, 'utf8')]; return [0xff, type, ...variable(bytes.length), ...bytes] }

// lanes: [{ lane, instrument }] as build.mjs resolved them.
export function writeMidi(score, lanes) {
	const micros = Math.round(60_000_000 / score.bpm)
	const quarters = score.stepsPerBar / 4
	const signature = Number.isInteger(quarters) ? [quarters, 2] : [score.stepsPerBar / 2, 3] // in quarters, else in eighths
	const tracks = [track([
		{ tick: 0, order: 0, bytes: text(0x03, score.title) },
		{ tick: 0, order: 1, bytes: [0xff, 0x51, 3, micros >> 16 & 0xff, micros >> 8 & 0xff, micros & 0xff] },
		{ tick: 0, order: 2, bytes: [0xff, 0x58, 4, signature[0], signature[1], 24, 8] },
	])]
	let next = 0
	for (const { lane, instrument } of lanes) {
		// Channel 10 is the drum channel; other lanes take the rest in turn (more than 15 share channels).
		const channel = instrument.drums ? 9 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15][next++ % 15]
		const events = [
			{ tick: 0, order: 0, bytes: text(0x03, `${lane.name} (${instrument.name})`) },
			{ tick: 0, order: 1, bytes: [0xb0 | channel, 0, instrument.bankMSB] },
			{ tick: 0, order: 2, bytes: [0xb0 | channel, 32, instrument.bankLSB] },
			{ tick: 0, order: 3, bytes: [0xc0 | channel, instrument.program] },
			{ tick: 0, order: 4, bytes: [0xb0 | channel, 10, Math.max(0, Math.min(127, Math.round(64 + lane.pan * 63)))] },
		]
		for (const note of lane.notes) {
			const on = Math.round(note.at * TICKS_PER_STEP), off = Math.max(on + 1, Math.round((note.at + note.steps) * TICKS_PER_STEP))
			events.push({ tick: on, order: 6, bytes: [0x90 | channel, note.pitch, Math.max(1, Math.min(127, Math.round(note.velocity * 127)))] })
			events.push({ tick: off, order: 5, bytes: [0x80 | channel, note.pitch, 0] })
		}
		tracks.push(track(events))
	}
	const head = Buffer.alloc(14)
	head.write('MThd', 0, 'latin1'); head.writeUInt32BE(6, 4); head.writeUInt16BE(1, 8); head.writeUInt16BE(tracks.length, 10); head.writeUInt16BE(TICKS_PER_STEP * 4, 12)
	return Buffer.concat([head, ...tracks])
}
