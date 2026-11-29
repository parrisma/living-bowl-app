import { PermissionsAndroid, Platform } from 'react-native';
import {
  BleATTErrorCode,
  BleManager,
  fullUUID,
  ScanMode,
  State,
  type Device,
  type Subscription,
} from 'react-native-ble-plx';
import type {
  BluetoothAdapterState,
  BluetoothClient,
  BluetoothHandshakeInfo,
  BluetoothPeripheral,
} from './bluetooth-client';
import { requestBluetoothBond } from './android-bluetooth-bond';
import { BluetoothPairingRequiredError } from './bluetooth-errors';

const TEST_SERVICE_UUID = 'B1E00000-6C1D-4A37-9C3F-65D6497B1000';
const PROTOCOL_INFO_UUID = 'B1E00001-6C1D-4A37-9C3F-65D6497B1000';
const CONFIG_REVISION_UUID = 'B1E00002-6C1D-4A37-9C3F-65D6497B1000';
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

type ProtocolInfo = Omit<BluetoothHandshakeInfo, 'configRevision'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeBase64(value: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) {
    throw new Error('The BLE characteristic returned invalid base64 data.');
  }

  const bytes: number[] = [];
  let accumulator = 0;
  let bitCount = 0;
  let paddingStarted = false;
  for (const character of value) {
    if (character === '=') {
      paddingStarted = true;
      continue;
    }
    if (paddingStarted) {
      throw new Error('The BLE characteristic returned invalid base64 data.');
    }
    accumulator = (accumulator << 6) | BASE64_ALPHABET.indexOf(character);
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes.push((accumulator >> bitCount) & 0xff);
      accumulator &= (1 << bitCount) - 1;
    }
  }
  return Uint8Array.from(bytes);
}

function decodeUtf8(bytes: Uint8Array): string {
  const encoded = Array.from(bytes, (byte) => `%${byte.toString(16).padStart(2, '0')}`).join('');
  try {
    return decodeURIComponent(encoded);
  } catch {
    throw new Error('Protocol Info is not valid UTF-8.');
  }
}

function parseProtocolInfo(value: string): ProtocolInfo {
  const decoded = decodeUtf8(decodeBase64(value));
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    throw new Error('Protocol Info is not valid JSON.');
  }
  if (!isRecord(parsed)) {
    throw new Error('Protocol Info must be a JSON object.');
  }

  const {
    protocolMajor,
    protocolMinor,
    settingsSchemaVersion,
    model,
    firmwareVersion,
    deviceId,
  } = parsed;
  if (
    protocolMajor !== 1 ||
    protocolMinor !== 0 ||
    settingsSchemaVersion !== 1 ||
    model !== 'BLE-HANDSHAKE-TEST' ||
    firmwareVersion !== '0.1.0' ||
    deviceId !== 'TEST-001'
  ) {
    throw new Error('Protocol Info does not match the expected BLE handshake test firmware.');
  }

  return { protocolMajor, protocolMinor, settingsSchemaVersion, model, firmwareVersion, deviceId };
}

function readConfigRevision(value: string): number {
  const bytes = decodeBase64(value);
  if (bytes.length !== 4) {
    throw new Error('Config Revision must contain exactly four bytes.');
  }
  return bytes[0] + bytes[1] * 0x100 + bytes[2] * 0x10000 + bytes[3] * 0x1000000;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function isPairingSecurityError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('attErrorCode' in error)) {
    return false;
  }
  return (
    error.attErrorCode === BleATTErrorCode.InsufficientAuthentication ||
    error.attErrorCode === BleATTErrorCode.InsufficientEncryption ||
    error.attErrorCode === BleATTErrorCode.InsufficientEncryptionKeySize
  );
}

function toBluetoothError(error: unknown): Error {
  const normalized = toError(error);
  return isPairingSecurityError(error) ? new BluetoothPairingRequiredError(normalized.message) : normalized;
}

function mapState(state: State): BluetoothAdapterState {
  switch (state) {
    case State.Resetting:
      return 'Resetting';
    case State.Unsupported:
      return 'Unsupported';
    case State.Unauthorized:
      return 'Unauthorized';
    case State.PoweredOff:
      return 'PoweredOff';
    case State.PoweredOn:
      return 'PoweredOn';
    default:
      return 'Unknown';
  }
}

function toPeripheral(device: Device): BluetoothPeripheral {
  return {
    id: device.id,
    name: device.name ?? device.localName,
    rssi: device.rssi,
  };
}

export function createBluetoothClient(): BluetoothClient {
  const manager = new BleManager();
  const revisionSubscriptions = new Map<string, Subscription>();

  function removeRevisionSubscription(deviceId: string) {
    revisionSubscriptions.get(deviceId)?.remove();
    revisionSubscriptions.delete(deviceId);
  }

  return {
    watchState(listener) {
      const subscription = manager.onStateChange((state) => listener(mapState(state)), true);
      return () => subscription.remove();
    },
    async getState() {
      return mapState(await manager.state());
    },
    async requestScanPermission() {
      if (Platform.OS !== 'android') {
        return true;
      }

      const permissions =
        Number(Platform.Version) >= 31
          ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
          : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
      const results = await PermissionsAndroid.requestMultiple(permissions);
      return permissions.every((permission) => results[permission] === PermissionsAndroid.RESULTS.GRANTED);
    },
    startScan(onPeripheral, onError) {
      return manager.startDeviceScan(
        null,
        Platform.OS === 'android' ? { scanMode: ScanMode.LowLatency } : null,
        (error, device) => {
          if (error) {
            onError(error);
            return;
          }
          if (device) {
            onPeripheral(toPeripheral(device));
          }
        },
      );
    },
    async stopScan() {
      await manager.stopDeviceScan();
    },
    async connect(deviceId) {
      await manager.connectToDevice(deviceId, { timeout: 15_000 });
      try {
        await manager.discoverAllServicesAndCharacteristicsForDevice(deviceId);
        const services = await manager.servicesForDevice(deviceId);
        const testService = services.find((service) => fullUUID(service.uuid) === fullUUID(TEST_SERVICE_UUID));
        if (!testService) {
          throw new Error('The BLE handshake test service was not found on this device.');
        }

        const characteristics = await manager.characteristicsForDevice(deviceId, TEST_SERVICE_UUID);
        const protocolInfo = characteristics.find(
          (characteristic) => fullUUID(characteristic.uuid) === fullUUID(PROTOCOL_INFO_UUID),
        );
        const configRevision = characteristics.find(
          (characteristic) => fullUUID(characteristic.uuid) === fullUUID(CONFIG_REVISION_UUID),
        );
        if (!protocolInfo?.isReadable || !configRevision?.isReadable || !configRevision.isIndicatable) {
          throw new Error('The BLE handshake test characteristics are missing required read/indicate properties.');
        }
      } catch (error) {
        try {
          await manager.cancelDeviceConnection(deviceId);
        } catch (cleanupError) {
          console.error('Unable to disconnect from an unsupported BLE device', cleanupError);
        }
        throw error;
      }
    },
    async requestPairing(deviceId) {
      await requestBluetoothBond(deviceId);
    },
    async readHandshake(deviceId, onRevision, onIndicationError) {
      removeRevisionSubscription(deviceId);
      const subscription = manager.monitorCharacteristicForDevice(
        deviceId,
        TEST_SERVICE_UUID,
        CONFIG_REVISION_UUID,
        (error, characteristic) => {
          if (error) {
            removeRevisionSubscription(deviceId);
            onIndicationError(toBluetoothError(error));
            return;
          }
          if (!characteristic?.value) {
            const missingValueError = new Error('Config Revision indication did not contain a value.');
            removeRevisionSubscription(deviceId);
            onIndicationError(missingValueError);
            return;
          }
          try {
            onRevision(readConfigRevision(characteristic.value));
          } catch (decodeError) {
            removeRevisionSubscription(deviceId);
            onIndicationError(toError(decodeError));
          }
        },
        undefined,
        'indication',
      );
      revisionSubscriptions.set(deviceId, subscription);

      try {
        const protocolCharacteristic = await manager.readCharacteristicForDevice(
          deviceId,
          TEST_SERVICE_UUID,
          PROTOCOL_INFO_UUID,
        );
        if (!protocolCharacteristic.value) {
          throw new Error('Protocol Info did not contain a value.');
        }
        const protocolInfo = parseProtocolInfo(protocolCharacteristic.value);

        const revisionCharacteristic = await manager.readCharacteristicForDevice(
          deviceId,
          TEST_SERVICE_UUID,
          CONFIG_REVISION_UUID,
        );
        if (!revisionCharacteristic.value) {
          throw new Error('Config Revision did not contain a value.');
        }
        return {
          ...protocolInfo,
          configRevision: readConfigRevision(revisionCharacteristic.value),
        };
      } catch (error) {
        removeRevisionSubscription(deviceId);
        throw toBluetoothError(error);
      }
    },
    async disconnect(deviceId) {
      removeRevisionSubscription(deviceId);
      await manager.cancelDeviceConnection(deviceId);
    },
    watchDisconnect(deviceId, listener) {
      const subscription = manager.onDeviceDisconnected(deviceId, (error) => {
        removeRevisionSubscription(deviceId);
        listener(error);
      });
      return () => subscription.remove();
    },
    async destroy() {
      revisionSubscriptions.forEach((subscription) => subscription.remove());
      revisionSubscriptions.clear();
      await manager.destroy();
    },
  };
}
