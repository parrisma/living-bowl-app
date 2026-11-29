import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import App from '../../../App';
import { createBluetoothClient } from './bluetooth-client';
import type { BluetoothClient, BluetoothHandshakeInfo } from './bluetooth-client';
import { BluetoothPairingRequiredError } from './bluetooth-errors';
import * as mockControls from './mock-controls';
import { MockValidationError } from './mock-controls';

jest.mock('./bluetooth-client', () => ({
  createBluetoothClient: jest.fn(),
}));

jest.mock('@react-native-async-storage/async-storage', () => {
  const values = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      multiGet: async (keys: string[]) => keys.map((key) => [key, values.get(key) ?? null]),
      setItem: async (key: string, value: string) => {
        values.set(key, value);
      },
      clear: async () => {
        values.clear();
      },
    },
  };
});

jest.mock('expo-localization', () => ({
  useLocales: () => [{ languageTag: 'en-US' }],
}));

jest.mock('react-native-safe-area-context', () =>
  jest.requireActual<{ default: typeof import('react-native-safe-area-context') }>(
    'react-native-safe-area-context/jest/mock',
  ).default,
);

jest.mock('@react-native-community/slider', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { TextInput } = jest.requireActual<typeof import('react-native')>('react-native');

  type MockSliderProps = {
    accessibilityLabel?: string;
    accessibilityValue?: { min?: number; max?: number; now?: number; text?: string };
    disabled?: boolean;
    testID?: string;
    value: number;
    onValueChange?: (value: number) => void;
  };

  function MockSlider({ accessibilityLabel, accessibilityValue, disabled, testID, value, onValueChange }: MockSliderProps) {
    return React.createElement(TextInput, {
      accessibilityLabel,
      accessibilityRole: 'adjustable',
      accessibilityValue,
      editable: !disabled,
      keyboardType: 'decimal-pad',
      onChangeText: (text) => {
        const nextValue = Number(text);
        if (Number.isFinite(nextValue)) {
          onValueChange?.(nextValue);
        }
      },
      testID,
      value: String(value),
    });
  }

  return { __esModule: true, default: MockSlider };
});

afterEach(() => {
  jest.restoreAllMocks();
});

let mockBluetoothClient: BluetoothClient;
const testHandshakeInfo: BluetoothHandshakeInfo = {
  protocolMajor: 1,
  protocolMinor: 0,
  settingsSchemaVersion: 1,
  model: 'BLE-HANDSHAKE-TEST',
  firmwareVersion: '0.1.0',
  deviceId: 'TEST-001',
  configRevision: 1,
};

beforeEach(() => {
  mockBluetoothClient = {
    watchState: jest.fn<BluetoothClient['watchState']>((listener) => {
      listener('PoweredOn');
      return jest.fn();
    }),
    getState: jest.fn<BluetoothClient['getState']>(async () => 'PoweredOn'),
    requestScanPermission: jest.fn(async () => true),
    startScan: jest.fn<BluetoothClient['startScan']>(async () => {}),
    stopScan: jest.fn(async () => {}),
    connect: jest.fn(async () => {}),
    requestPairing: jest.fn(async () => {}),
    readHandshake: jest.fn<BluetoothClient['readHandshake']>(async () => testHandshakeInfo),
    disconnect: jest.fn(async () => {}),
    watchDisconnect: jest.fn<BluetoothClient['watchDisconnect']>(() => jest.fn()),
    destroy: jest.fn(async () => {}),
  };
  jest.mocked(createBluetoothClient).mockReset().mockReturnValue(mockBluetoothClient);
});

describe('DeviceControlScreen', () => {
  it('shows accessible automatic meters and preserves theme and language controls', async () => {
    await AsyncStorage.clear();
    const { getByRole, getByLabelText, queryByText, findByText } = await render(<App />);

    expect(await findByText('Living Bowl')).toBeTruthy();
    expect(getByLabelText('Bluetooth not connected')).toBeTruthy();
    expect(createBluetoothClient).not.toHaveBeenCalled();
    expect(queryByText('SIMULATED')).toBeNull();
    expect(queryByText('Overrides: 0')).toBeNull();
    expect(queryByText(/All values are simulated locally/)).toBeNull();
    expect(queryByText('Current')).toBeNull();
    expect(getByRole('button', { name: 'Save changes' }).props.accessibilityState?.disabled).toBe(true);
    expect(getByRole('progressbar', { name: 'Pump 1 automatic mode, read-only value' })).toBeTruthy();
    expect(getByRole('progressbar', { name: 'Mist automatic mode, read-only value' })).toBeTruthy();
    expect(getByRole('progressbar', { name: 'White LED automatic mode, read-only value' })).toBeTruthy();
    await waitFor(() => {
      expect(getByRole('button', { name: 'Theme: System' }).props.accessibilityState?.disabled).toBe(false);
    });

    await fireEvent.press(getByRole('button', { name: 'Theme: System' }));
    expect(getByRole('radio', { name: 'Neon' })).toBeTruthy();
    await fireEvent.press(getByRole('radio', { name: 'Neon' }));
    await waitFor(() => expect(getByRole('button', { name: 'Theme: Neon' })).toBeTruthy());
    await fireEvent.press(getByRole('button', { name: 'Language: Device (EN)' }));
    expect(getByRole('radio', { name: 'Français (FR)' })).toBeTruthy();
    await fireEvent.press(getByRole('radio', { name: 'Français (FR)' }));
    expect(await findByText('Living Bowl')).toBeTruthy();
    expect(getByRole('button', { name: 'Thème: Néon' })).toBeTruthy();
  });

  it('enables one output slider without changing other resources from AUTO', async () => {
    await AsyncStorage.clear();
    const { getByRole, getByTestId, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('radio', { name: 'Pump 1: OVERRIDE' }));

    expect(getByTestId('pump-1-slider')).toBeTruthy();
    expect(getByRole('radio', { name: 'Pump 1: OVERRIDE' }).props.accessibilityState?.checked).toBe(true);
    expect(getByRole('radio', { name: 'Mist: AUTO' }).props.accessibilityState?.checked).toBe(true);
    expect(getByRole('radio', { name: 'White LED: AUTO' }).props.accessibilityState?.checked).toBe(true);
    expect(getByRole('button', { name: 'Pump 1 details' })).toBeTruthy();
  });

  it('applies slider drafts for every output and preserves them when the selected mode is tapped again', async () => {
    await AsyncStorage.clear();
    const applySpy = jest.spyOn(mockControls, 'mockApplyControls');
    const { getByRole, getByTestId, getAllByText, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('radio', { name: 'Pump 1: OVERRIDE' }));
    await fireEvent.changeText(getByTestId('pump-1-slider'), '5.5');
    await fireEvent.press(getByRole('radio', { name: 'Pump 1: OVERRIDE' }));
    expect(getAllByText('5.5 L/min')).toHaveLength(1);

    await fireEvent.press(getByRole('radio', { name: 'Mist: OVERRIDE' }));
    await fireEvent.changeText(getByTestId('mist-slider'), '6.7');
    await fireEvent.press(getByRole('radio', { name: 'Mist: OVERRIDE' }));
    await fireEvent.press(getByRole('radio', { name: 'White LED: OVERRIDE' }));
    await fireEvent.changeText(getByTestId('led-slider'), '85');
    await fireEvent.press(getByRole('radio', { name: 'White LED: OVERRIDE' }));

    expect(getByRole('adjustable', { name: 'Mist override target 6.7 / 10, range 0 to 10 level' })).toBeTruthy();
    expect(getByRole('adjustable', { name: 'White LED override target 85%, range 0 to 100 %' })).toBeTruthy();
    await fireEvent.press(getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(applySpy).toHaveBeenCalledTimes(1));
    expect(applySpy.mock.calls[0][0].pumps[1].manualFlow).toBe(5.5);
    expect(applySpy.mock.calls[0][0].mist.manualLevel).toBe(6.7);
    expect(applySpy.mock.calls[0][0].led.manualBrightness).toBe(217);
  });

  it('keeps every detail edit separate from output overrides and applies the complete config once', async () => {
    await AsyncStorage.clear();
    const applySpy = jest.spyOn(mockControls, 'mockApplyControls');
    const { getByRole, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('button', { name: 'Pump 1 details' }));
    expect(await findByText('Pump 1 details')).toBeTruthy();
    await fireEvent.press(getByRole('button', { name: 'Increase Minimum flow' }));
    await fireEvent.press(getByRole('button', { name: 'Close details' }));

    expect(getByRole('radio', { name: 'Pump 1: AUTO' }).props.accessibilityState?.checked).toBe(true);

    await fireEvent.press(getByRole('button', { name: 'Mist details' }));
    expect(await findByText('Mist details')).toBeTruthy();
    await fireEvent.press(getByRole('button', { name: 'Increase Manual level' }));
    await fireEvent.press(getByRole('button', { name: 'Close details' }));
    expect(getByRole('radio', { name: 'Mist: AUTO' }).props.accessibilityState?.checked).toBe(true);

    await fireEvent.press(getByRole('button', { name: 'White LED details' }));
    expect(await findByText('White LED details')).toBeTruthy();
    await fireEvent.press(getByRole('button', { name: 'Increase Manual brightness' }));
    await fireEvent.press(getByRole('button', { name: 'Close details' }));
    expect(getByRole('radio', { name: 'White LED: AUTO' }).props.accessibilityState?.checked).toBe(true);

    await fireEvent.press(getByRole('button', { name: 'Automation details' }));
    expect(await findByText('Automation details')).toBeTruthy();
    await fireEvent.press(getByRole('button', { name: 'Increase Cycle duration' }));
    await fireEvent.press(getByRole('button', { name: 'Increase Target blend factor' }));
    await fireEvent.press(getByRole('button', { name: 'Close details' }));

    await fireEvent.press(getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(applySpy).toHaveBeenCalledTimes(1));
    expect(applySpy.mock.calls[0][0].pumps[1]).toMatchObject({
      overrideEnabled: false,
      manualFlow: 4.2,
      minFlow: 2.1,
      maxFlow: 7.5,
      activePwmFloor: 32,
    });
    expect(applySpy.mock.calls[0][0]).toMatchObject({
      evolutionCycleMs: 660_000,
      evolutionBlendFactor: 0.4,
      mist: {
        overrideEnabled: false,
        manualLevel: 3.5,
        rampMs: 1_000,
        holdMs: 1_000,
        fadeMs: 1_500,
        burstPeriodMs: 2_500,
      },
      led: {
        overrideEnabled: false,
        manualBrightness: 161,
        idleBrightness: 24,
        activityWeight: 0.7,
        mistWeight: 0.3,
        rampMs: 800,
      },
    });
    expect(applySpy.mock.calls[0][0].evolutionCycleMs).toBe(660_000);
    await waitFor(() => {
      expect(getByRole('button', { name: 'Save changes' }).props.accessibilityState?.disabled).toBe(true);
    });
  });

  it('saves from the top row and reports the pending state', async () => {
    await AsyncStorage.clear();
    const { getByRole, findByText, queryByText } = await render(<App />);
    await findByText('Living Bowl');
    const saveButton = getByRole('button', { name: 'Save changes' });
    expect(saveButton.props.accessibilityState?.disabled).toBe(true);
    expect(queryByText('Unsaved sections: 0')).toBeNull();

    await fireEvent.press(getByRole('radio', { name: 'Pump 1: OVERRIDE' }));
    expect(getByRole('button', { name: 'Save changes' }).props.accessibilityState?.disabled).toBe(false);
    let finishApply: (() => void) | undefined;
    const applySpy = jest.spyOn(mockControls, 'mockApplyControls').mockImplementation((config, telemetry) =>
      new Promise((resolve) => {
        finishApply = () => resolve({ acceptedConfig: config, telemetry });
      }),
    );
    await fireEvent.press(getByRole('button', { name: 'Save changes' }));
    expect(getByRole('button', { name: 'Applying…' })).toBeTruthy();
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(getByRole('button', { name: 'Applying…' }).props.accessibilityState?.disabled).toBe(true);
    finishApply?.();
    await waitFor(() => expect(getByRole('button', { name: 'Save changes' }).props.accessibilityState?.disabled).toBe(true));
  });

  it('shows an accessible error and keeps the confirmed telemetry when apply is rejected', async () => {
    await AsyncStorage.clear();
    jest
      .spyOn(mockControls, 'mockApplyControls')
      .mockRejectedValueOnce(new MockValidationError(['mist.manualLevel']));
    const { getByRole, getAllByText, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('radio', { name: 'Mist: OVERRIDE' }));
    await fireEvent.press(getByRole('button', { name: 'Save changes' }));

    expect(await findByText('One or more values are outside the mock limits.')).toBeTruthy();
    expect(getAllByText('3.4 / 10')).toHaveLength(2);
    expect(getByRole('radio', { name: 'Mist: OVERRIDE' }).props.accessibilityState?.checked).toBe(true);
  });

  it('scans, verifies the BLE handshake and revision indication, preserves the connection, and disconnects', async () => {
    await AsyncStorage.clear();
    const peripheral = { id: 'device-1', name: 'Living Bowl Controller', rssi: -54 };
    let updateRevision: ((revision: number) => void) | undefined;
    mockBluetoothClient.startScan = jest.fn<BluetoothClient['startScan']>(async (onPeripheral) => {
      onPeripheral(peripheral);
    });
    mockBluetoothClient.readHandshake = jest.fn<BluetoothClient['readHandshake']>(
      async (_deviceId, onRevision) => {
        updateRevision = onRevision;
        return testHandshakeInfo;
      },
    );
    const { getByRole, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('button', { name: 'Bluetooth not connected' }));
    expect(await findByText('Bluetooth connections')).toBeTruthy();
    await fireEvent.press(getByRole('button', { name: 'Scan' }));
    expect(await findByText('Living Bowl Controller')).toBeTruthy();
    expect(mockBluetoothClient.requestScanPermission).toHaveBeenCalledTimes(1);
    await fireEvent.press(getByRole('button', { name: 'Connect to Living Bowl Controller' }));
    await waitFor(() =>
      expect(getByRole('button', { name: 'Bluetooth connected to Living Bowl Controller' })).toBeTruthy(),
    );
    expect(mockBluetoothClient.connect).toHaveBeenCalledWith('device-1');
    expect(mockBluetoothClient.readHandshake).toHaveBeenCalledWith(
      'device-1',
      expect.any(Function),
      expect.any(Function),
    );
    expect(await findByText(/device TEST-001 · revision 1/)).toBeTruthy();
    await act(async () => {
      updateRevision?.(2);
    });
    expect(await findByText(/device TEST-001 · revision 2/)).toBeTruthy();

    await fireEvent.press(getByRole('button', { name: 'Close Bluetooth connections' }));
    await fireEvent.press(getByRole('button', { name: 'Bluetooth connected to Living Bowl Controller' }));
    await fireEvent.press(getByRole('button', { name: 'Disconnect from Living Bowl Controller' }));
    expect(mockBluetoothClient.disconnect).toHaveBeenCalledWith('device-1');
    expect(getByRole('button', { name: 'Bluetooth not connected' })).toBeTruthy();
  });

  it('keeps the BLE link connected and offers a handshake retry after a protected read fails', async () => {
    await AsyncStorage.clear();
    const peripheral = { id: 'device-1', name: 'Living Bowl BLE Test', rssi: -54 };
    mockBluetoothClient.startScan = jest.fn<BluetoothClient['startScan']>(async (onPeripheral) => {
      onPeripheral(peripheral);
    });
    mockBluetoothClient.readHandshake = jest
      .fn<BluetoothClient['readHandshake']>()
      .mockRejectedValueOnce(new BluetoothPairingRequiredError('Insufficient Encryption'))
      .mockResolvedValueOnce(testHandshakeInfo);
    const { getByRole, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('button', { name: 'Bluetooth not connected' }));
    await fireEvent.press(getByRole('button', { name: 'Scan' }));
    await fireEvent.press(getByRole('button', { name: 'Connect to Living Bowl BLE Test' }));

    expect(await findByText('Pairing is required to encrypt this BLE connection: Insufficient Encryption')).toBeTruthy();
    expect(
      getByRole('button', { name: 'Pair and retry handshake with Living Bowl BLE Test' }),
    ).toBeTruthy();
    expect(getByRole('button', { name: 'Bluetooth connected to Living Bowl BLE Test' })).toBeTruthy();
    expect(mockBluetoothClient.disconnect).not.toHaveBeenCalled();

    await fireEvent.press(getByRole('button', { name: 'Pair and retry handshake with Living Bowl BLE Test' }));
    expect(await findByText(/device TEST-001 · revision 1/)).toBeTruthy();
    expect(mockBluetoothClient.connect).toHaveBeenCalledTimes(1);
    expect(mockBluetoothClient.requestPairing).toHaveBeenCalledWith('device-1');
    expect(mockBluetoothClient.readHandshake).toHaveBeenCalledTimes(2);
  });

  it('shows permission denial without starting a scan', async () => {
    await AsyncStorage.clear();
    mockBluetoothClient.requestScanPermission = jest.fn(async () => false);
    const { getByRole, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('button', { name: 'Bluetooth not connected' }));
    await fireEvent.press(getByRole('button', { name: 'Scan' }));

    expect(await findByText('Bluetooth permission was denied. Allow access in device settings to scan.')).toBeTruthy();
    expect(mockBluetoothClient.startScan).not.toHaveBeenCalled();
  });

  it('lets a user start the permission flow when Android has not authorized BLE yet', async () => {
    await AsyncStorage.clear();
    mockBluetoothClient.watchState = jest.fn<BluetoothClient['watchState']>((listener) => {
      listener('Unauthorized');
      return jest.fn();
    });
    const { getByRole, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('button', { name: 'Bluetooth not connected' }));
    await fireEvent.press(getByRole('button', { name: 'Scan' }));

    expect(mockBluetoothClient.requestScanPermission).toHaveBeenCalledTimes(1);
    expect(mockBluetoothClient.getState).toHaveBeenCalledTimes(1);
  });

  it('stops scanning when the connection manager closes', async () => {
    await AsyncStorage.clear();
    const { getByRole, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('button', { name: 'Bluetooth not connected' }));
    await findByText('Bluetooth connections');
    await fireEvent.press(getByRole('button', { name: 'Scan' }));
    await waitFor(() => expect(mockBluetoothClient.startScan).toHaveBeenCalledTimes(1));
    await fireEvent.press(getByRole('button', { name: 'Close Bluetooth connections' }));

    await waitFor(() => expect(mockBluetoothClient.stopScan).toHaveBeenCalled());
  });

  it('explains that a native development build is required when BLE is unavailable', async () => {
    await AsyncStorage.clear();
    jest.mocked(createBluetoothClient).mockImplementationOnce(() => {
      throw new Error('Native module is unavailable');
    });
    const { getByRole, findByText } = await render(<App />);
    await findByText('Living Bowl');

    await fireEvent.press(getByRole('button', { name: 'Bluetooth not connected' }));

    expect(
      await findByText(
        'Bluetooth needs the installed native development build; it is unavailable in Expo Go and on web.',
      ),
    ).toBeTruthy();
  });
});
