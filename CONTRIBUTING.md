# Contributing

Bug reports and fixes are welcome. For a report, open an issue with your Obsidian version (Settings, About), your system, what you did and what the notice said. Please leave private recordings and notes out of it.

## Build it yourself

You need Node 20 or newer (releases are built on Node 22).

```sh
npm ci
npm run build
npm test
```

`npm run build` writes `main.js`. With the versions in `package-lock.json` it is byte for byte the `main.js` of the release with the same version number, so you can check what you installed:

```sh
shasum -a 256 main.js
```

To try your copy, put `main.js`, `manifest.json` and `styles.css` in `<your vault>/.obsidian/plugins/yap-voice-dictation/` and reload Obsidian.

## Where things are

- `src/main.ts`: the commands, the ribbon icon, the microphone, and putting text into the note
- `src/settings.ts`: the settings page
- `src/speech-engine.ts`: the speech model, in a worker of its own, on the device
- `src/audio.ts`: reading the microphone and audio files
- `src/text-processing.ts`: spoken punctuation, custom words, note titles and templates
- `src/account.ts`: the optional Pro sign-in, the only part that talks to yapapp.cc
- `vendor/`: the loaders of ONNX Runtime Web with their licence, and Yap's own `speech-language.mjs`
- `build.mjs`: bundles all of it with transformers.js from npm (Apache 2.0) into one file. It makes one change to that library, where it looks for its runtime, and checks the result's SHA-256.

## Before you send a change

- Run `npm test`.
- Try it in a real vault, once with the network off after the model has been downloaded. Nothing you say or transcribe may leave the device.
- Keep one change per pull request, and say what was wrong before it.

Security problems: please write to hello@yapapp.cc instead of opening an issue.
