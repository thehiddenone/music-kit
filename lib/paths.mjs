// Where the kit keeps its things. Everything lives inside the kit's folder unless config.json says otherwise.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const VERSION = JSON.parse(readFileSync(path.join(KIT, 'package.json'), 'utf8')).version

// config.json (optional, beside package.json): { "soundfonts": "<folder>", "aceStep": { "root": "<folder>", "port": 8011, ... } }
export function config() {
	const file = path.join(KIT, 'config.json')
	return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
}
export const soundfontFolder = () => path.resolve(KIT, process.env.MUSIC_KIT_SOUNDFONTS || config().soundfonts || 'soundfonts')

// Rows of objects as an aligned text table.
export function table(rows) {
	const columns = [...new Set(rows.flatMap(Object.keys))]
	const width = (column) => Math.max(column.length, ...rows.map((row) => String(row[column] ?? '').length))
	const line = (cells) => cells.map((cell, i) => String(cell ?? '').padEnd(width(columns[i]))).join('  ').trimEnd()
	return [line(columns), ...rows.map((row) => line(columns.map((column) => row[column])))].join('\n')
}

export const clock = (seconds) => { const tenths = Math.round(seconds * 10); return `${Math.floor(tenths / 600)}:${(tenths % 600 / 10).toFixed(1).padStart(4, '0')}` }
export const noteName = (pitch) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][pitch % 12]}${Math.floor(pitch / 12) - 1}`
export const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
