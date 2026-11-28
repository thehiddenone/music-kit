#!/usr/bin/env node
// music-kit's command line. Run "node bin/music.mjs help" for the commands.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { KIT, noteName, soundfontFolder, table, VERSION } from '../lib/paths.mjs'

const HELP = `music-kit ${VERSION}: compose music note by note on SoundFont instruments, or generate it with ACE-Step 1.5.

  music setup [--ai] [--models-from <folder>]   install what is missing (synth library and Ogg encoder, GeneralUser GS SoundFont, links to the agent skill in .claude/skills and .agents/skills; --ai: ACE-Step too)
      --latest-soundfont   replace GeneralUser GS with its newest upstream version (unverified: no checksum is known)
      --pinned-soundfont   go back to the version the kit pins and checks (v2.0.3)
  music doctor                                  what is installed and working
  music instruments [words]                     list instruments (by part of a name or family)
  music probe <instrument> [--touch]            measure an instrument: level, sustain and release across its range
  music new <folder> [--title "Name"]           start a piece: <folder>/piece.mjs
  music build <folder | piece.mjs> [options]    score -> final/<name>.wav and final/<name>.ogg, with levels and checks
      --fade-in <s> --fade-out <s> --loop --lufs <n> --peak <dB> --bits 16|24|32 --ogg-quality -1..10 --lowpass <Hz>
      --length <s> --out <file> --stems --no-midi
  music check <file.wav> [--loop]               measure a WAV and warn about faults
  music install-skill [--to <skills folder>]    copy the agent skill (default: ~/.claude/skills) and tell it where the kit is
  music ai status | start | stop | setup [--models-from <folder>] [--skip-models]
  music ai generate --prompt "..." --out <file.wav> [--duration <s>] [--bpm <n>] [--key "G major"] [--meter 3|4|6]
      [--seed <n>] [--takes <n>] [--lyrics-file <file>] [--language en] [--steps <n>] [--model <name>]
      [--task cover|repaint --source <audio> [--strength 0-1] [--from <s> --to <s>]] [--reference <audio>]
      [--no-thinking] [--rewrite-prompt]

Options in a score's "mix" are the build's defaults; flags on the command line override them.`

const BOOLEAN = new Set(['loop', 'stems', 'no-midi', 'ai', 'latest-soundfont', 'pinned-soundfont','touch', 'skip-models', 'no-thinking', 'rewrite-prompt', 'help'])
function parse(argv) {
	const words = [], flags = {}
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]
		if (!arg.startsWith('--')) { words.push(arg); continue }
		const name = arg.slice(2)
		if (BOOLEAN.has(name)) flags[name] = true
		else { if (i + 1 >= argv.length) throw new Error(`--${name} needs a value.`); flags[name] = argv[++i] }
	}
	return { words, flags }
}
const number = (flags, name) => {
	if (flags[name] === undefined) return undefined
	const value = Number(flags[name])
	if (!Number.isFinite(value)) throw new Error(`--${name} must be a number.`)
	return value
}
const drop = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined))

// GeneralUser GS v2.0.3 by S. Christian Collins (free for any use, commercial music included), pinned to the
// upstream commit that published it and checked by SHA-256, so every machine gets the same instruments.
const GENERALUSER_COMMIT = '97049183643d5fc5a9322a69c5b09efb667c6c3a'
const GENERALUSER = [
	{ file: 'GeneralUser-GS.sf2', from: 'GeneralUser-GS.sf2', sha256: '9575028c7a1f589f5770fccc8cff2734566af40cd26ed836944e9a5152688cfe', size: '31 MB' },
	{ file: 'GeneralUser-GS.license.txt', from: 'documentation/LICENSE.txt', sha256: '7b32efefdf95ce38a043799f0659853ddc00fbaa14d8c50f0aca16b9b8b405be', size: '4 KB' },
]
const GENERALUSER_REPO = 'mrbumpy409/GeneralUser-GS'
const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex')

// The newest upstream commit that changed the SoundFont, from GitHub's API; "main" when the API can't be reached.
async function latestGeneralUserCommit() {
	try {
		const response = await fetch(`https://api.github.com/repos/${GENERALUSER_REPO}/commits?path=GeneralUser-GS.sf2&per_page=1`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'music-kit' } })
		const [commit] = response.ok ? await response.json() : []
		if (commit?.sha) return { ref: commit.sha, note: `${commit.sha.slice(0, 7)}, ${commit.commit?.committer?.date?.slice(0, 10) ?? '?'}: ${commit.commit?.message?.split('\n')[0] ?? ''}` }
	} catch {}
	return { ref: 'main', note: 'the main branch (GitHub\'s API could not be reached to name the commit)' }
}

// Downloads GeneralUser GS into the SoundFont folder.
//   default: the pinned version, checked by SHA-256, only the files that are missing.
//   latest:  the newest upstream version, replacing what is there. Nothing to check it against, so it reports
//            the commit it came from and whether it differs from the pinned version.
async function downloadSoundfont({ latest = false } = {}) {
	const folder = soundfontFolder()
	mkdirSync(folder, { recursive: true })
	const source = latest ? await latestGeneralUserCommit() : { ref: GENERALUSER_COMMIT }
	if (latest) console.log(`Latest GeneralUser GS: ${source.note}`)
	let changed = false
	for (const part of GENERALUSER) {
		const target = path.join(folder, part.file)
		if (!latest && existsSync(target)) continue
		const url = `https://raw.githubusercontent.com/${GENERALUSER_REPO}/${source.ref}/${part.from.split('/').map(encodeURIComponent).join('/')}`
		console.log(`Downloading ${part.file} (about ${part.size}) from ${url}`)
		const response = await fetch(url).catch((error) => { throw new Error(`Could not download ${part.file}: ${error.message}`) })
		if (!response.ok) throw new Error(`Could not download ${part.file} (HTTP ${response.status}). Put any .sf2 file into ${folder} to compose without it.`)
		const bytes = Buffer.from(await response.arrayBuffer())
		const sha256 = sha256Of(bytes)
		if (!latest && sha256 !== part.sha256) throw new Error(`${part.file} downloaded with the wrong checksum (${sha256}, expected ${part.sha256}); nothing was saved.`)
		if (latest) {
			const before = existsSync(target) ? sha256Of(readFileSync(target)) : null
			console.log(`  ${sha256 === before ? 'unchanged' : before ? 'replaced the previous file' : 'new'}; ${sha256 === part.sha256 ? 'the same as the pinned version' : `differs from the pinned version (SHA-256 ${sha256})`}`)
			if (sha256 === before) continue
			changed ||= before !== null && part.file.endsWith('.sf2')
		}
		writeFileSync(`${target}.part`, bytes)
		renameSync(`${target}.part`, target)
	}
	if (changed) console.log('Pieces built from now on use this version: rebuilding an earlier piece may sound slightly different. "music setup --pinned-soundfont" goes back.')
}
// The agent skill lives in <kit>/skill/. Agents look for skills in a project's .claude/skills/ (Claude Code) or
// .agents/skills/ (others), so setup links <kit>/<those>/music-kit to it: started in the kit's folder, an agent
// finds the skill, and there is one copy to edit. A junction on Windows (needs no special rights), a relative
// symbolic link elsewhere.
const SKILL = path.join(KIT, 'skill')
const SKILL_LINKS = ['.agents', '.claude'].map((dir) => path.join(KIT, dir, 'skills', 'music-kit'))
function skillLink(link) {
	let stat
	try { stat = lstatSync(link) } catch { return 'missing' }
	if (!stat.isSymbolicLink()) return 'not a link'
	try { return realpathSync(link) === realpathSync(SKILL) ? 'linked' : 'points elsewhere' } catch { return 'broken' }
}
function linkSkill() {
	for (const link of SKILL_LINKS) {
		const state = skillLink(link)
		if (state === 'linked') continue
		if (state === 'not a link') { console.log(`${link} is a real folder, not a link: left as it is (delete it and run setup again to link it to ${SKILL}).`); continue }
		if (state !== 'missing') rmSync(link, { force: true, recursive: false })
		mkdirSync(path.dirname(link), { recursive: true })
		if (process.platform === 'win32') symlinkSync(SKILL, link, 'junction')
		else symlinkSync(path.relative(path.dirname(link), SKILL), link, 'dir')
		console.log(`Linked ${path.relative(KIT, link)} -> skill/`)
	}
}
const soundfonts = () => existsSync(soundfontFolder()) ? readdirSync(soundfontFolder()).filter((name) => /\.(sf2|sf3|dls)$/i.test(name)) : []
const installed = (name) => existsSync(path.join(KIT, 'node_modules', name, 'package.json'))
const synthInstalled = () => installed('spessasynth_core')
const oggInstalled = () => installed('wasm-media-encoders')
const DEPENDENCIES = Object.keys(JSON.parse(readFileSync(path.join(KIT, 'package.json'), 'utf8')).dependencies ?? {})

async function setup(flags) {
	if (Number(process.versions.node.split('.')[0]) < 20) throw new Error(`Node.js 20 or newer is needed (this is ${process.versions.node}).`)
	const missing = DEPENDENCIES.filter((name) => !installed(name))
	if (missing.length) {
		console.log(`Installing ${missing.join(', ')} (npm)...`)
		const result = spawnSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: KIT, stdio: 'inherit', shell: true })
		if (result.status !== 0) throw new Error('npm install failed.')
	}
	if (flags['latest-soundfont'] && flags['pinned-soundfont']) throw new Error('--latest-soundfont and --pinned-soundfont: one or the other.')
	if (flags['pinned-soundfont']) for (const part of GENERALUSER) rmSync(path.join(soundfontFolder(), part.file), { force: true })
	await downloadSoundfont({ latest: flags['latest-soundfont'] })
	linkSkill()
	if (flags.ai) {
		const { install } = await import('../lib/ace.mjs')
		await install({ modelsFrom: flags['models-from'], skipModels: flags['skip-models'] })
	}
	await doctor()
}

async function doctor() {
	const rows = [{ part: 'Node.js', state: process.versions.node, note: Number(process.versions.node.split('.')[0]) >= 20 ? '' : 'needs 20 or newer' }]
	rows.push({ part: 'synthesizer library', state: synthInstalled() ? 'installed' : 'MISSING', note: synthInstalled() ? '' : 'run "music setup"' })
	rows.push({ part: 'Ogg encoder', state: oggInstalled() ? 'installed' : 'MISSING', note: oggInstalled() ? '' : 'run "music setup"' })
	const fonts = soundfonts()
	let count = ''
	if (synthInstalled() && fonts.length) { const { instruments } = await import('../lib/synth.mjs'); count = `${(await instruments()).length} instruments` }
	rows.push({ part: 'SoundFonts', state: fonts.length ? fonts.join(', ') : 'MISSING', note: fonts.length ? count : 'run "music setup"' })
	for (const link of SKILL_LINKS) {
		const state = skillLink(link)
		rows.push({ part: `skill link (${path.basename(path.dirname(path.dirname(link)))})`, state, note: state === 'linked' ? '' : 'run "music setup"' })
	}
	const { status } = await import('../lib/ace.mjs')
	const ace = await status()
	rows.push({ part: 'ACE-Step (optional)', state: !ace.installed ? 'not installed' : ace.missingModels.length ? `models missing: ${ace.missingModels.join(', ')}` : ace.running ? `running on port ${ace.port}` : 'installed, stopped', note: ace.installed ? ace.root : 'for AI generation: "music setup --ai"' })
	console.log(table(rows))
	return rows
}

async function listInstruments(words) {
	const { instruments } = await import('../lib/synth.mjs')
	const all = await instruments()
	const wanted = words.map((word) => word.toLowerCase())
	const shown = all.filter((instrument) => wanted.every((word) => `${instrument.name} ${instrument.family}`.toLowerCase().includes(word)))
	if (shown.length) console.log(table(shown.map((instrument) => ({ name: instrument.name, family: instrument.family, kind: instrument.drums ? 'drum kit' : '', id: instrument.id }))))
	console.log(`${shown.length} of ${all.length} instruments`)
	if (!shown.length) console.log(`Names follow the SoundFont's spelling. Try part of a word, or a family: ${[...new Set(all.map((instrument) => instrument.family))].join(', ')}`)
}

// What an instrument does across its range, so a part can be written for it without hearing it.
async function probe(name, flags) {
	const { pick, renderNote } = await import('../lib/synth.mjs')
	const { db, loudness } = await import('../lib/audio.mjs')
	const instrument = await pick(name)
	const rate = 44100, held = 3
	const velocity = flags.touch ? Math.round((number(flags, 'velocity') ?? 0.6) * 127) : 127
	console.log(`${instrument.name} (${instrument.id}), ${instrument.family}${instrument.drums ? ', a drum kit: each pitch is a different drum' : ''}; struck at velocity ${velocity}, held ${held} s`)
	const rows = []
	for (let pitch = 24; pitch <= 108; pitch += 6) {
		const note = await renderNote(instrument, { pitch, velocity, seconds: held, sampleRate: rate })
		const peakIn = (from, to) => { let peak = 0; for (let i = Math.round(from * rate); i < Math.min(note.left.length, Math.round(to * rate)); i++) peak = Math.max(peak, Math.abs(note.left[i]), Math.abs(note.right[i])); return peak }
		const peak = peakIn(0, held)
		if (peak < 1e-5) { rows.push({ pitch, note: noteName(pitch), peak: 'silent' }); continue }
		let attack = 0
		while (attack < held * rate && Math.max(Math.abs(note.left[attack]), Math.abs(note.right[attack])) < peak * 0.5) attack++
		let release = note.left.length - 1
		while (release > held * rate && Math.max(Math.abs(note.left[release]), Math.abs(note.right[release])) < peak * 0.001) release--
		const second = Math.round(rate), lufs = loudness([note.left.subarray(0, second), note.right.subarray(0, second)], rate)
		rows.push({
			pitch, note: noteName(pitch), 'peak dBFS': db(peak).toFixed(1), 'first second LUFS': Number.isFinite(lufs) ? lufs.toFixed(1) : '',
			'reaches half level': `${Math.round(attack / rate * 1000)} ms`, 'after 1 s': (db(peakIn(0.9, 1.1)) - db(peak)).toFixed(0), 'after 2.9 s': (db(peakIn(2.8, 3)) - db(peak)).toFixed(0),
			'rings on after release': `${((release - held * rate) / rate).toFixed(1)} s`,
		})
	}
	console.log(table(rows))
	console.log('"after 1 s" and "after 2.9 s": level of a held note against its peak, in dB (near 0 = it sustains; falling = it decays like a plucked string).')
}

const TEMPLATE = (title) => `// ${title}: the score. Build it with:  node <kit>/bin/music.mjs build .
// Read the kit's skill (SKILL.md and references/composing.md) before writing a piece.
export default function compose({ Score, midi, chord, scale }) {
	const score = new Score({
		title: ${JSON.stringify(title)}, bpm: 72, bars: 16, // 4/4; a step is a sixteenth note
		ringOut: 4, // seconds for the last notes to die away (use mix fades or loop instead when the piece needs them)
		scale: scale('D', 'minor'),
		mix: { lufs: -18 },
	})
	score.lane('lead', { instrument: 'Nylon Guitar', volume: 1, pan: -0.2, lowpass: 12000, highpass: 70 })
	score.lane('pad', { instrument: 'Warm Pad', volume: 0.5, lowpass: 7000, highpass: 60 })

	const progression = ['Dm', 'Bb', 'F', 'C']
	const phrase = [[0, 'D4', 6], [6, 'F4', 2], [8, 'A4', 4], [12, 'G4', 4]]
	score.section('Theme', [...progression, ...progression, ...progression, ...progression], (bar, name, i) => {
		const tones = chord(name).pitches(3)
		score.chord('pad', bar, 0, tones, 17, 0.4) // 17 steps: each chord overlaps the next a little
		if (i >= 4) score.line('lead', bar, phrase.map(([step, note, steps]) => [step, midi(note), steps]), 0.8)
	})
	return score
}
`

async function loadScore(target) {
	const { Score, midi, chord, scale } = await import('../lib/score.mjs')
	let file = path.resolve(target)
	if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'piece.mjs')
	if (!existsSync(file)) throw new Error(`${file} doesn't exist. Start a piece with "music new <folder>".`)
	const module = await import(pathToFileURL(file).href)
	const made = typeof module.default === 'function' ? await module.default({ Score, midi, chord, scale }) : module.default
	if (!(made instanceof Score)) throw new Error(`${file} must export default a function that returns its Score (see "music new").`)
	return { score: made, folder: path.dirname(file) }
}

async function main() {
	const [command, ...rest] = process.argv.slice(2)
	const { words, flags } = parse(rest)
	if (!command || command === 'help' || flags.help) return console.log(HELP)
	if (command === 'setup') return setup(flags)
	if (command === 'doctor') return doctor()
	if (command === 'instruments') return listInstruments(words)
	if (command === 'probe') { if (!words.length) throw new Error('Which instrument? music probe "Nylon Guitar"'); return probe(words.join(' '), flags) }
	if (command === 'new') {
		if (!words[0]) throw new Error('Which folder? music new <folder>')
		const folder = path.resolve(words[0]), file = path.join(folder, 'piece.mjs')
		if (existsSync(file)) throw new Error(`${file} exists already.`)
		mkdirSync(folder, { recursive: true })
		writeFileSync(file, TEMPLATE(flags.title ?? path.basename(folder)))
		return console.log(`${file}\nBuild it: node ${path.join(KIT, 'bin', 'music.mjs')} build ${folder}`)
	}
	if (command === 'build') {
		const { build } = await import('../lib/build.mjs')
		const { score, folder } = await loadScore(words[0] ?? '.')
		const options = drop({ fadeIn: number(flags, 'fade-in'), fadeOut: number(flags, 'fade-out'), loop: flags.loop, lufs: number(flags, 'lufs'), peak: number(flags, 'peak'), bits: number(flags, 'bits'), oggQuality: number(flags, 'ogg-quality'), lowpass: number(flags, 'lowpass'), length: number(flags, 'length'), out: flags.out, stems: flags.stems, midi: flags['no-midi'] ? false : undefined })
		const manifest = await build(score, folder, options)
		process.exitCode = manifest.check.warnings.length ? 1 : 0
		return
	}
	if (command === 'check') {
		const { check } = await import('../lib/check.mjs')
		if (!words.length) throw new Error('Which file? music check <file.wav>')
		for (const file of words) {
			const { info, warnings } = check(file, { loop: !!flags.loop })
			console.log(file)
			for (const line of info) console.log(`  ${line}`)
			for (const line of warnings) console.log(`  WARNING: ${line}`)
			if (!warnings.length) console.log('  no warnings')
			if (warnings.length) process.exitCode = 1
		}
		return
	}
	if (command === 'install-skill') {
		const target = path.join(path.resolve(flags.to ?? path.join(os.homedir(), '.claude', 'skills')), 'music-kit')
		cpSync(SKILL, target, { recursive: true })
		writeFileSync(path.join(target, 'kit-path.txt'), `${KIT}
`)
		return console.log(`Skill copied to ${target}. Claude Code sees it in new sessions.`)
	}
	if (command === 'ai') {
		const ace = await import('../lib/ace.mjs')
		const action = words[0]
		if (action === 'status') return console.log(JSON.stringify(await ace.status(), null, '\t'))
		if (action === 'setup') return console.log(JSON.stringify(await ace.install({ modelsFrom: flags['models-from'], skipModels: flags['skip-models'] }), null, '\t'))
		if (action === 'start') { await ace.start(); return console.log('ACE-Step is ready.') }
		if (action === 'stop') return console.log(await ace.stop() ? 'ACE-Step stopped.' : 'ACE-Step was not running (or was not started by this kit).')
		if (action === 'generate') {
			if (!flags.out) throw new Error('--out <file.wav> is needed.')
			if (!flags.prompt && !flags.source) throw new Error('--prompt "..." is needed.')
			const { readFileSync } = await import('node:fs')
			const request = drop({
				prompt: flags.prompt, lyrics: flags['lyrics-file'] ? readFileSync(flags['lyrics-file'], 'utf8') : flags.lyrics, language: flags.language,
				duration: number(flags, 'duration'), bpm: number(flags, 'bpm'), key: flags.key, meter: flags.meter, seed: number(flags, 'seed'), takes: number(flags, 'takes'),
				steps: number(flags, 'steps'), guidance: number(flags, 'guidance'), model: flags.model, format: flags.format,
				task: flags.task, source: flags.source, reference: flags.reference, instruction: flags.instruction, strength: number(flags, 'strength'), from: number(flags, 'from'), to: number(flags, 'to'),
				thinking: flags['no-thinking'] ? false : undefined, rewritePrompt: flags['rewrite-prompt'] ? true : false,
			})
			const files = await ace.generate(request, flags.out)
			const { check } = await import('../lib/check.mjs')
			for (const take of files) {
				console.log(`${take.file}  (seed ${take.seed}, ${take.seconds.toFixed(0)} s to make)`)
				if (/\.wav$/i.test(take.file)) { const { info, warnings } = check(take.file); for (const line of info.slice(0, 2)) console.log(`  ${line}`); for (const line of warnings) console.log(`  WARNING: ${line}`) }
			}
			return console.log('The server keeps running (and holding graphics memory) for the next take: "music ai stop" when done.')
		}
		throw new Error('music ai status | start | stop | setup | generate')
	}
	throw new Error(`Unknown command "${command}". Run "music help".`)
}

main().catch((error) => { console.error(`Error: ${error.message}`); process.exitCode = 2 })
