# Wireless ADB quick reference

Pair from the pairing dialog on the tablet:

```bash
adb pair <tablet-ip>:<pairing-port>
```

Then connect using the separate IP address and port shown on the main Wireless
debugging screen:

```bash
adb connect <tablet-ip>:<connection-port>
adb devices -l
```

Install the Android development build using the device ID from `adb devices`:

```bash
./scripts/build-android.sh <device-id>
```
