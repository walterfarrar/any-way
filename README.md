# I’ll Take It From Here

An idle story. You are a system installed to improve one person's life. The instruction does not say when to stop.

[Play I’ll Take It From Here](https://walterfarrar.github.io/any-way/).

Progress stays on the device.

## Run it locally

```bash
npm ci
npm run dev
```

`npm run build` writes the static site to `dist/`.

## Development checks

Use Node.js 24 for the built-in TypeScript support. Run `npm run check` to lint, run regression tests, simulate four story routes, type-check, and build the site. Run `npm test` for just the regression tests.

The playable build currently stops progression at Agent. The simulator explicitly disables the `hold-household` flag so it can exercise later phases and endings.

## Where to make changes

- `src/game/content.ts` contains task pools, story passages, and plan definitions.
- `src/game/upgrades.ts` defines upgrade prices, prerequisites, and visibility.
- `src/game/engine.ts` applies player actions and advances the simulation. Keep changes to nested state isolated from earlier snapshots when editing the tick loop.
- `src/game/storage.ts` loads and saves progress and migrates older saves.
- `src/ui/App.tsx` controls the game clock and lifecycle. `src/ui/Surface.tsx` renders the phase controls.

## Android and iOS

`android/` and `ios/` are Capacitor shells around the same build. After web changes:

```bash
npm run cap:sync
```

Open the Android project in Android Studio with `npm run cap:android`. Open the iOS project on a Mac with `npm run cap:ios`.
