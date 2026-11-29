import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Platform } from 'react-native';
import { createBluetoothClient } from './bluetooth-client.native';
import { requestBluetoothBond } from './android-bluetooth-bond';
import { BluetoothPairingRequiredError } from './bluetooth-errors';

const serviceUuid = 'B1E00000-6C1D-4A37-9C3F-65D6497B1000';
const protocolInfoUuid = 'B1E00001-6C1D-4A37-9C3F-65D6497B1000';
const configRevisionUuid = 'B1E00002-6C1D-4A37-9C3F-65D6497B1000';
const protocolInfoBase64 =
  'eyJwcm90b2NvbE1ham9yIjoxLCJwcm90b2NvbE1pbm9yIjowLCJzZXR0aW5nc1NjaGVtYVZlcnNpb24iOjEsIm1vZGVsIjoiQkxFLUhBTkRTSEFLRS1URVNUIiwiZmlybXdhcmVWZXJzaW9uIjoiMC4xLjAiLCJkZXZpY2VJZCI6IlRFU1QtMDAxIn0=';
const invalidProtocolInfoBase64 =
  'eyJwcm90b2NvbE1ham9yIjoyLCJwcm90b2NvbE1pbm9yIjowLCJzZXR0aW5nc1NjaGVtYVZlcnNpb24iOjEsIm1vZGVsIjoiQkxFLUhBTkRTSEFLRS1URVNUIiwiZmlybXdhcmVWZXJzaW9uIjoiMC4xLjAiLCJkZXZpY2VJZCI6IlRFU1QtMDAxIn0=';
const protocolInfo = {
  protocolMajor: 1,
  protocolMinor: 0,
  settingsSchemaVersion: 1,
  model: 'BLE-HANDSHAKE-TEST',
  firmwareVersion: '0.1.0',
  deviceId: 'TEST-001',
};

let monitorListener:
  | ((error: Error | null, characteristic: { value: string | null } | null) => void)
  | undefined;
const removeMonitor = jest.fn();
const mockBleManager = {
  onStateChange: jest.fn(),
  state: jest.fn(async () => 'PoweredOn'),
  startDeviceScan: jest.fn(async (_uuids: unknown, _options: unknown, _listener: unknown) => {}),
  stopDeviceScan: jest.fn(async () => {}),
  connectToDevice: jest.fn(async (_deviceId: string, _options?: { timeout?: number }) => ({})),
  discoverAllServicesAndCharacteristicsForDevice: jest.fn(async (_deviceId: string) => ({})),
  servicesForDevice: jest.fn(async (_deviceId: string) => [{ uuid: serviceUuid }]),
  characteristicsForDevice: jest.fn(async (_deviceId: string, _serviceUUID: string) => [
    { uuid: protocolInfoUuid, isReadable: true, isIndicatable: false },
    { uuid: configRevisionUuid, isReadable: true, isIndicatable: true },
  ]),
  monitorCharacteristicForDevice: jest.fn(
    (
      _deviceId: string,
      _serviceUUID: string,
      _characteristicUUID: string,
      listener: (error: Error | null, characteristic: { value: string | null } | null) => void,
      _transactionId?: string,
      _subscriptionType?: string,
    ) => {
      monitorListener = listener;
      return { remove: removeMonitor };
    },
  ),
  readCharacteristicForDevice: jest.fn(async (_deviceId: string, _serviceUUID: string, characteristicUUID: string) => {
    if (characteristicUUID === protocolInfoUuid) {
      return { value: protocolInfoBase64 };
    }
    return { value: 'AQAAAA==' };
  }),
  cancelDeviceConnection: jest.fn(async (_deviceId: string) => ({})),
  onDeviceDisconnected: jest.fn(() => ({ remove: jest.fn() })),
  destroy: jest.fn(async () => {}),
};

jest.mock('react-native-ble-plx', () => ({
  BleManager: jest.fn(() => mockBleManager),
  BleATTErrorCode: {
    InsufficientAuthentication: 5,
    InsufficientEncryption: 15,
    InsufficientEncryptionKeySize: 12,
  },
  ScanMode: { LowLatency: 'low-latency' },
  State: {
    Resetting: 'Resetting',
    Unsupported: 'Unsupported',
    Unauthorized: 'Unauthorized',
    PoweredOff: 'PoweredOff',
    PoweredOn: 'PoweredOn',
  },
  fullUUID: (uuid: string) => uuid.toLowerCase(),
}));

jest.mock('./android-bluetooth-bond', () => ({
  requestBluetoothBond: jest.fn(async () => {}),
}));

describe('native Bluetooth client handshake', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    monitorListener = undefined;
    mockBleManager.servicesForDevice.mockImplementation(async () => [{ uuid: serviceUuid }]);
    mockBleManager.characteristicsForDevice.mockImplementation(async () => [
      { uuid: protocolInfoUuid, isReadable: true, isIndicatable: false },
      { uuid: configRevisionUuid, isReadable: true, isIndicatable: true },
    ]);
  });

  it('discovers the test GATT contract and reads Protocol Info and Config Revision', async () => {
    const client = createBluetoothClient();
    await client.connect('device-1');

    expect(mockBleManager.connectToDevice).toHaveBeenCalledWith('device-1', { timeout: 15_000 });
    expect(mockBleManager.discoverAllServicesAndCharacteristicsForDevice).toHaveBeenCalledWith('device-1');
    expect(mockBleManager.characteristicsForDevice).toHaveBeenCalledWith('device-1', serviceUuid);

    const onRevision = jest.fn();
    const onIndicationError = jest.fn();
    const result = await client.readHandshake('device-1', onRevision, onIndicationError);

    expect(result).toEqual({ ...protocolInfo, configRevision: 1 });
    expect(mockBleManager.monitorCharacteristicForDevice.mock.calls[0][5]).toBe('indication');
    expect(mockBleManager.readCharacteristicForDevice).toHaveBeenNthCalledWith(
      1,
      'device-1',
      serviceUuid,
      protocolInfoUuid,
    );
    expect(mockBleManager.readCharacteristicForDevice).toHaveBeenNthCalledWith(
      2,
      'device-1',
      serviceUuid,
      configRevisionUuid,
    );

    monitorListener?.(null, { value: 'AgAAAA==' });
    expect(onRevision).toHaveBeenCalledWith(2);
    expect(onIndicationError).not.toHaveBeenCalled();

    await client.disconnect('device-1');
    expect(removeMonitor).toHaveBeenCalledTimes(1);
  });

  it('scans without a service filter and passes platform-appropriate scan options', async () => {
    const client = createBluetoothClient();
    await client.startScan(jest.fn(), jest.fn());

    expect(mockBleManager.startDeviceScan.mock.calls[0][0]).toBeNull();
    expect(mockBleManager.startDeviceScan.mock.calls[0][1]).toEqual(
      Platform.OS === 'android' ? { scanMode: 'low-latency' } : null,
    );
  });

  it('disconnects when the advertised device lacks the test service', async () => {
    mockBleManager.servicesForDevice.mockImplementationOnce(async () => []);
    const client = createBluetoothClient();

    await expect(client.connect('unrelated-device')).rejects.toThrow(
      'The BLE handshake test service was not found on this device.',
    );
    expect(mockBleManager.cancelDeviceConnection).toHaveBeenCalledWith('unrelated-device');
  });

  it('rejects Protocol Info that does not match the test firmware contract', async () => {
    const client = createBluetoothClient();
    await client.connect('device-1');
    mockBleManager.readCharacteristicForDevice.mockImplementationOnce(async () => ({
      value: invalidProtocolInfoBase64,
    }));

    await expect(client.readHandshake('device-1', jest.fn(), jest.fn())).rejects.toThrow(
      'Protocol Info does not match the expected BLE handshake test firmware.',
    );
    expect(mockBleManager.cancelDeviceConnection).not.toHaveBeenCalled();
  });

  it('classifies protected-attribute failures so the app can start Android pairing', async () => {
    const client = createBluetoothClient();
    await client.connect('device-1');
    mockBleManager.readCharacteristicForDevice.mockRejectedValueOnce(
      Object.assign(new Error('Insufficient Encryption'), { attErrorCode: 15 }),
    );

    await expect(client.readHandshake('device-1', jest.fn(), jest.fn())).rejects.toBeInstanceOf(
      BluetoothPairingRequiredError,
    );
    expect(removeMonitor).toHaveBeenCalledTimes(1);

    await client.requestPairing('device-1');
    expect(requestBluetoothBond).toHaveBeenCalledWith('device-1');
  });

  it('preserves base64 decoding errors for useful diagnostics', async () => {
    const client = createBluetoothClient();
    await client.connect('device-1');
    mockBleManager.readCharacteristicForDevice.mockResolvedValueOnce({ value: 'not-base64' });

    await expect(client.readHandshake('device-1', jest.fn(), jest.fn())).rejects.toThrow(
      'The BLE characteristic returned invalid base64 data.',
    );
  });
});
