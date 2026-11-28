# music-kit

music-kit is a standalone command-line tool that, together with the AI agent skill that comes with it, lets an LLM make music. The skill teaches the agent how to write a piece, build it, and check the result; the CLI does the rendering, mixing and measuring. There is no app and no server to register.

- **Compose** note by note in a small JavaScript score, played on SoundFont instruments (287 from GeneralUser GS), mixed and checked by measurement. A 10-minute piece with seven instruments builds in about 15 seconds.
- **Generate** music from a text prompt with ACE-Step 1.5, installed inside this folder and run locally.

## Use

```bash
node bin/music.mjs doctor                    # what is installed
node bin/music.mjs new ../my-piece --title "My piece"
node bin/music.mjs build ../my-piece         # -> ../my-piece/final/my-piece.wav and my-piece.ogg
node bin/music.mjs instruments guitar
node bin/music.mjs ai generate --prompt "slow ambient, warm pads" --duration 60 --out ../takes/ambient.wav
node bin/music.mjs ai stop
node bin/music.mjs help
```

The agent skill is in `skill/` (`SKILL.md` and three reference files); people can read it too. `setup` links it into `.claude/skills/music-kit/` and `.agents/skills/music-kit/`, so an agent started in this folder finds it by itself (Claude Code reads the first, other agents the second). To have it in every Claude Code project:

```bash
node bin/music.mjs install-skill             # copies it to ~/.claude/skills/music-kit
```

## Install on another machine (Windows, macOS, Linux)

Needs Node.js 20 or newer.

```bash
node bin/music.mjs setup          # the synth library and Ogg encoder (npm) and the GeneralUser GS SoundFont (31 MB), if missing
node bin/music.mjs setup --ai     # also ACE-Step 1.5: Python packages (about 6 GB) and models (about 10 GB)
```

`setup` downloads GeneralUser GS v2.0.3 and its license from a fixed commit of its GitHub repository (mrbumpy409/GeneralUser-GS) and checks both by SHA-256, so every machine composes on the same instruments. `setup --latest-soundfont` replaces it with the newest upstream version instead (nothing to check it against, so it names the commit it came from); `setup --pinned-soundfont` goes back. A newer SoundFont can change how an earlier piece sounds when it is rebuilt. `node_modules/`, `soundfonts/`, `ace-step/` and the skill links in `.claude/` and `.agents/` are not in version control and need not be copied: `setup` makes them again. Running `setup` again skips whatever is already there.

ACE-Step needs a capable graphics card (NVIDIA on Windows and Linux) or Apple Silicon, where the kit selects ACE-Step's MLX backend. `setup --ai` uses `uv` to make the Python environment, and downloads it into `ace-step/tools/` when it isn't installed. `--models-from <folder>` copies models from an existing ACE-Step checkpoints folder instead of downloading them.

Tested on Windows 11 (composing and ACE-Step). macOS and Linux use the same code paths apart from how the ACE-Step server is started, and have not been run yet.

## What is where

| Path | What |
| --- | --- |
| `bin/music.mjs` | The command line. |
| `lib/` | `score.mjs` (the score), `synth.mjs` (instruments), `build.mjs` (render and mix), `check.mjs` (checks), `audio.mjs` (WAV, filters, loudness), `ogg.mjs` (Ogg Vorbis), `midi.mjs`, `ace.mjs` (ACE-Step). |
| `soundfonts/` | Instruments, made by `setup` (not in version control). Any `.sf2`, `.sf3` or `.dls` file put here is used too. |
| `examples/ukrainian-anthem/` | A complete score: the national anthem of Ukraine (Verbytsky, 1863, public domain) for a string quartet of three violins and a cello, with its own harmony and voice-leading. |
| `skill/` | The agent skill. |
| `.claude/skills/music-kit/`, `.agents/skills/music-kit/` | Links to `skill/`, made by `setup` (not in version control). |
| `ace-step/` | ACE-Step's source, Python environment, models, cache and server log (about 17 GB). Delete it to remove AI generation. |
| `config.json` | Optional settings (see the skill's `references/ai-generation.md` and `engine.md`). |

## Licenses

- **The kit's own code** is the user's, written for this project.
- **spessasynth_core** (the SoundFont synthesizer, from npm): Apache License 2.0.
- **wasm-media-encoders** (the Ogg Vorbis encoder, from npm): MIT License; the libvorbis and libogg code compiled into it is under Xiph.Org's BSD-style license. Ogg files made with it carry no license terms of their own.
- **GeneralUser GS** by S. Christian Collins: free for any use, including commercial music; the full text is downloaded with it to `soundfonts/GeneralUser-GS.license.txt`.
- **ACE-Step 1.5**: MIT License for the code; the model files carry the licenses published with them on their download pages (`ace-step/runtime/LICENSE`, `ace-step/models/README.md`).
