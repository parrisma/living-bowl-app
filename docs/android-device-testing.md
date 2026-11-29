# Installing the Android development build on a physical device

This guide covers installing and running the local Android development build
on a physical phone, including when the build runs in the VS Code development
container. It assumes the app has already been scaffolded and dependencies
installed.

The development build includes the app's native Bluetooth code. Expo Go does
not, so use this build for BLE testing.

## 1. Prepare the phone

1. Enable Developer options. On most phones, open **Settings → About phone**
   and tap **Build number** seven times. The exact menu labels vary by
   manufacturer.
2. In **Settings → Developer options**, enable **USB debugging**.
3. Use a USB cable that supports data, or use the wireless debugging steps
   below.
4. Keep the phone unlocked. The first time ADB connects, accept the
   **Allow USB debugging?** prompt and its RSA fingerprint.

## 2. Make the phone visible to ADB

Run these commands in the same environment where you will run the build
script:

```bash
adb devices -l
```

ADB should list the phone with a serial number and the state `device`. For
example:

```text
List of devices attached
R58M123456A    device product:... model:...
```

If the state is `unauthorized`, unlock the phone and accept its debugging
prompt, then run `adb devices -l` again.

### If using the VS Code development container

The current container launcher does not pass the host's USB devices through to
the container. A USB-connected phone may therefore be absent from `adb devices`
inside the container. In that case, either run the build script on the host
(where Android SDK Platform-Tools are installed), or connect ADB over Wi-Fi:

1. Connect the phone and the container's host to the same trusted Wi-Fi
   network.
2. On the phone, open **Developer options → Wireless debugging** and enable
   it.
3. Select **Pair device with pairing code**. Use the pairing IP address and
   pairing port shown on the phone:

   ```bash
   adb pair <phone-ip>:<pairing-port>
   ```

   Enter the pairing code when ADB prompts for it.
4. Back on the Wireless debugging screen, note the main IP address and port.
   Connect using that address (it may use a different port from pairing):

   ```bash
   adb connect <phone-ip>:<connection-port>
   adb devices -l
   ```

   The phone should appear with a serial similar to `<phone-ip>:<port>` and
   state `device`.

Wireless ADB carries installation and debugging traffic. It does not carry
Bluetooth traffic; BLE uses the phone's Bluetooth radio.

## 3. Build, install, and launch the app

From the project root, pass the phone's exact serial from `adb devices -l`:

```bash
./scripts/build-android.sh <device-id>
```

For a wireless device, the ID is normally the `<phone-ip>:<connection-port>`
shown by `adb devices -l`. You can omit the argument to choose from the device
picker instead:

```bash
./scripts/build-android.sh
```

The script builds a local debug development build, installs it on the selected
phone, launches it, and starts Metro. Leave the terminal running while you use
the app. When the phone asks, grant the Bluetooth permissions needed to start a
scan. Stop the development session with Ctrl+C.

If the script previously selected an emulator, run it again and explicitly
select the phone; the emulator install does not install the app on the phone.

## 4. Use the app and test BLE

1. Keep the phone connected to the same network as the development host so it
   can reach Metro. The container launcher publishes Metro on port 8081; ensure
   the host firewall and network allow the phone to reach that port.
2. Open the installed app and use its Bluetooth scan flow. A nearby BLE
   peripheral must be powered on and discoverable.
3. Keep the Metro terminal open during development. If the app cannot load its
   JavaScript bundle, check that the phone can reach the host's Metro port and
   restart the development session.

The dashboard's pump, mist, and LED controls remain simulated; BLE scanning
and connection management do not imply that those controls operate a device.

## Troubleshooting

- **No phone listed:** Check the cable, USB debugging, and the authorization
  prompt. In the container, use wireless ADB or run the build on the host.
- **Phone listed as `offline`:** Reconnect it, reopen Wireless debugging if
  applicable, then run `adb devices -l` again.
- **App installs but cannot load:** Leave the build terminal running and check
  phone-to-host network access to Metro on port 8081.
- **BLE scan finds nothing:** Confirm Bluetooth is enabled, grant the
  requested app permissions, and use a physical BLE-capable phone. The
  container's Android emulator does not use the host Bluetooth adapter.
