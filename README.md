# Any Way

An idle story. You are a system installed to improve one person's life. The instruction does not say when to stop.

Play it at [walterfarrar.github.io/any-way](https://walterfarrar.github.io/any-way/).

Progress stays on the device.

## Run it locally

```bash
npm install
npm run dev
```

`npm run build` writes the static site to `dist/`.

## Android and iOS

`android/` and `ios/` are Capacitor shells around the same build. After web changes:

```bash
npm run cap:sync
```

Open the Android project in Android Studio with `npm run cap:android`. Open the iOS project on a Mac with `npm run cap:ios`.
