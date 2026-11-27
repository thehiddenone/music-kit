# AI generation with ACE-Step 1.5

ACE-Step 1.5 is an open music model (MIT license) that turns a text description into audio. The kit installs its own copy under `<kit>/ace-step/` and runs its API server on this machine, on port 8011. Nothing leaves the computer.

Use it when the user asks for AI-generated music, wants quick sketches of a style to react to, or wants something a SoundFont can't do (a full band, a produced sound, sung vocals). Don't use it to "finish" a composed piece: when that was tried on a composed piece, all three results were rejected. Each take is a new performance by the model, so it can't change one detail of an earlier take and keep the rest.

## Commands

```bash
music ai status                      # installed? models present? running?
music ai generate --prompt "..." --out <folder>/take.wav --duration 60 [--bpm 90] [--key "D minor"] [--meter 3] [--seed 7] [--takes 4]
music ai stop                        # when done: the server holds several GB of graphics memory while it runs
```

`generate` starts the server when it isn't running (about a minute to load the models the first time; then a 60 s piece takes well under a minute on a strong graphics card) and leaves it running for the next take. Beside each audio file it writes a `.json` with the full request, the seed and what the model reported, so any take can be made again with `--seed`.

| Flag | Meaning |
| --- | --- |
| `--prompt` | The description: genre, mood, instruments, tempo feel, production. Comma-separated phrases work well. |
| `--duration` | 10–600 seconds. |
| `--bpm`, `--key`, `--meter` | Tempo, key ("G major", "E minor") and beats per bar (2, 3, 4 or 6). Left out, the model chooses. |
| `--seed` | Repeats a take exactly (with the same other settings). Left out, it is random and recorded. |
| `--takes` | Several versions in one go (`take-1.wav`, `take-2.wav`, …), up to 8. Offer the user a few to choose from: takes vary a lot. |
| `--lyrics-file`, `--language` | A text file of lyrics with section tags such as `[Verse]` and `[Chorus]`. Without lyrics the piece is instrumental. |
| `--steps` | Diffusion steps, 8 by default for the turbo model. |
| `--no-thinking` | Skip the language model that plans the piece first. Faster, usually less coherent. |
| `--rewrite-prompt` | Let the language model rewrite the prompt. Off by default, so the prompt in the record is the prompt used. |
| `--format` | `wav` (default), `flac`, `mp3`. |

### Working from existing audio

```bash
music ai generate --task cover --source <audio> --prompt "new style" --strength 0.6 --out cover.wav
music ai generate --task repaint --source <audio> --from 30 --to 45 --prompt "..." --out fixed.wav
music ai generate --reference <audio> --prompt "..." --out like-it.wav
```

- **cover** re-voices `--source` in the prompt's style. `--strength` (0–1) is how closely it follows the source; even at 1 it follows the harmony loosely, may add rhythm that wasn't there, and can lose a melody.
- **repaint** regenerates only the stretch from `--from` to `--to` seconds and keeps the rest.
- **reference** borrows the sound of a recording for a new piece.

The source file may be anywhere; it is uploaded to the local server.

## After generating

`generate` prints each file's length, loudness and any check warnings (`music check <file>` repeats them). The model's output is 48 kHz. You can't hear it: describe a take only by what was asked for and what was measured, and let the user choose between takes.

## Settings

`config.json` in the kit's folder, all optional:

```json
{ "aceStep": { "port": 8011, "dit": "acestep-v15-turbo", "lm": "acestep-5Hz-lm-0.6B", "lmBackend": "pt", "models": "models", "env": { "ACESTEP_OFFLOAD_TO_CPU": "true" } } }
```

`lm` may be a larger language model (`acestep-5Hz-lm-1.7B`) when it is in the models folder; `env` passes any of ACE-Step's own variables (its `docs/en/API.md`, in `<kit>/ace-step/runtime/`, lists them). On a graphics card with little memory, set the two offload variables to `"true"`. On Apple Silicon the language model uses the MLX backend by default.

## When it fails

- **"ACE-Step is not installed" / models missing:** `music ai setup` (several GB of Python packages and about 10 GB of models; ask the user first). `--models-from <folder>` copies models from an existing ACE-Step checkpoints folder instead of downloading.
- **"stopped while starting":** read the end of `<kit>/ace-step/server.log`. Usual causes: the graphics card is out of memory (another program, or another ACE-Step, is using it), or the port is taken (change `port`).
- **A take is noise or cuts off:** make another with a different seed; shorten the prompt; set `--bpm` and `--key`.
