# Living Bowl

Living Bowl is a cross-platform app built with Expo, React Native, and
TypeScript. Its device-control dashboard previews simulated pump, mist, and
white LED settings. The Bluetooth manager can scan for and connect to generic
BLE devices, but controls remain simulated until the device protocol is known.

## Features

- System, light, dark, and neon themes.
- System language or English, French, Japanese, and Simplified Chinese.
- Theme and language preferences persist on the device.
- Three pump controls, plus mist and white LED controls with independent
  automatic and manual modes.
- Foreground BLE scanning and connection management on Android and iOS.
- Detail views expose controller settings and clearly labeled simulated
  telemetry.
- Layout adapts to mobile screen widths.

## Run locally

Requirements: Node.js 22 and npm. Expo Go can preview the dashboard, but BLE
requires a custom native development build on Android or iOS.

```bash
npm ci
npm start -- --host lan
```

The installed Android and iOS build scripts use `expo run:android` and
`expo run:ios`; they require the corresponding native toolchain. Start Metro
with `npm start` for a custom development build. BLE permissions are requested
only when the user starts a scan. The web build reports BLE as unavailable.

To build, install, and launch the app on an Android device, install Android
Studio and its SDK, enable USB debugging on the device, connect it, and run:

```bash
./scripts/build-android.sh
```

Choose the device from the prompt, or pass its ID from `adb devices`:

```bash
./scripts/build-android.sh <device-id>
```

This creates a local debug build and starts Metro for the app. Keep the
terminal running while using the app; stop it with Ctrl+C when finished.
For USB and wireless ADB setup, see
[the physical Android device testing guide](./docs/android-device-testing.md).

The development container includes an Android build toolchain and emulator for
local debug builds; it does not include the iOS native toolchain. It can also
run the dashboard and automated tests.

To preview the dashboard in Expo Go, scan the QR code while the development
computer and phone are on the same network. If the device cannot reach the
local network, try tunnel mode:

```bash
npm start -- --host tunnel
```

## VS Code development container

With Docker available, build and start the development container:

```bash
bash docker/build-dev.sh
bash docker/run-dev.sh
```

`docker/run-dev.sh` also builds the image if it is missing or if
`docker/Dockerfile.dev` is newer than the image.

In VS Code, use **Dev Containers: Attach to Running Container...** and select
`living-bowl-dev`. In its terminal, install the project dependencies and start
Expo:

```bash
npm ci
npm start -- --host lan
```

The project is already scaffolded; do not run `docker/setup-project.sh`, which
is only for bootstrapping an empty project.

## Project checks

```bash
npm test
npm run typecheck
npm run lint
npm audit --audit-level=high
```

The security workflow also checks the generated mobile capabilities. To run
that check locally:

```bash
npx expo prebuild --no-install --platform all
npm run security:capabilities
```

Prebuild creates ignored `android/` and `ios/` directories; no emulator or
native SDK is required for the capability check.

## Project structure

- `src/features/` contains feature screens and functional logic.
- `src/theme/`, `src/localization/`, and `src/preferences/` handle visual
  themes, translations, and persisted choices.
- `security/device-capabilities.json` is the reviewed native capability
  baseline.
- `docs/mobile-app-architecture.md` describes architecture and security
  conventions.
- `docs/dev-container-requirements.md` describes the development container.
