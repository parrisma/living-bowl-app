import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../theme/ThemeProvider';
import { getResponsiveTokens } from '../../theme/responsive';
import { createBluetoothClient } from './bluetooth-client';
import { BluetoothPairingRequiredError } from './bluetooth-errors';
import type {
  BluetoothAdapterState,
  BluetoothClient,
  BluetoothHandshakeInfo,
  BluetoothPeripheral,
} from './bluetooth-client';

type Props = {
  visible: boolean;
  onClose: () => void;
  onConnectionChange: (deviceName: string | null) => void;
};

function getErrorDetails(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getStatusKey(state: BluetoothAdapterState): string {
  switch (state) {
    case 'PoweredOn':
      return 'bluetoothReady';
    case 'PoweredOff':
      return 'bluetoothOff';
    case 'Unauthorized':
      return 'bluetoothUnauthorized';
    case 'Unsupported':
      return 'bluetoothUnsupported';
    case 'Resetting':
      return 'bluetoothResetting';
    default:
      return 'bluetoothChecking';
  }
}

export function BluetoothConnectionsModal({ visible, onClose, onConnectionChange }: Props) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const responsive = getResponsiveTokens(width);
  const clientRef = useRef<BluetoothClient | null>(null);
  const disconnectCleanup = useRef<(() => void) | null>(null);
  const latestRevision = useRef<number | null>(null);
  const indicationFailed = useRef(false);
  const visibleRef = useRef(false);
  const [adapterState, setAdapterState] = useState<BluetoothAdapterState>('Unknown');
  const [devices, setDevices] = useState<BluetoothPeripheral[]>([]);
  const [connectedDevice, setConnectedDevice] = useState<BluetoothPeripheral | null>(null);
  const [handshakeInfo, setHandshakeInfo] = useState<BluetoothHandshakeInfo | null>(null);
  const [configRevision, setConfigRevision] = useState<number | null>(null);
  const [pairingRequired, setPairingRequired] = useState(false);
  const [pairingInProgress, setPairingInProgress] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [buildUnavailable, setBuildUnavailable] = useState(false);

  function displayName(device: BluetoothPeripheral) {
    return device.name || t('bluetoothUnnamedDevice');
  }

  useEffect(() => {
    let active = true;
    let client: BluetoothClient | null = null;
    let unsubscribe = () => {};
    void Promise.resolve().then(() => {
      if (!active) {
        return;
      }
      try {
        client = createBluetoothClient();
      } catch (error) {
        console.error('Unable to initialize Bluetooth manager', error);
        setAdapterState('Unsupported');
        setBuildUnavailable(true);
        return;
      }
      clientRef.current = client;
      try {
        unsubscribe = client.watchState((state) => {
          setAdapterState(state);
          if (state !== 'PoweredOn') {
            setIsScanning(false);
          }
        });
      } catch (error) {
        console.error('Unable to observe Bluetooth state', error);
        setAdapterState('Unsupported');
        setBuildUnavailable(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
      disconnectCleanup.current?.();
      disconnectCleanup.current = null;
      clientRef.current = null;
      if (client) {
        void Promise.resolve()
          .then(() => client?.stopScan())
          .catch((error: unknown) => {
            console.error('Unable to stop Bluetooth scan during cleanup', error);
          })
          .then(() => client?.destroy())
          .catch((error: unknown) => {
            console.error('Unable to release Bluetooth manager during cleanup', error);
          });
      }
    };
  }, []);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        return;
      }
      const client = clientRef.current;
      if (client) {
        setIsScanning(false);
        void client.stopScan().catch((error: unknown) => {
          setErrorMessage(t('bluetoothActionFailed', { details: getErrorDetails(error) }));
        });
      }
    });
    return () => subscription.remove();
  }, [t]);

  function closeManager() {
    if (isScanning) {
      setIsScanning(false);
      const client = clientRef.current;
      if (client) {
        void client.stopScan().catch((error: unknown) => {
          setErrorMessage(t('bluetoothActionFailed', { details: getErrorDetails(error) }));
        });
      }
    }
    onClose();
  }

  async function toggleScan() {
    const client = clientRef.current;
    if (!client || (adapterState !== 'PoweredOn' && adapterState !== 'Unauthorized')) {
      return;
    }
    if (isScanning) {
      setIsScanning(false);
      try {
        await client.stopScan();
      } catch (error) {
        setErrorMessage(t('bluetoothActionFailed', { details: getErrorDetails(error) }));
      }
      return;
    }

    setErrorMessage(null);
    let granted: boolean;
    try {
      granted = await client.requestScanPermission();
    } catch (error) {
      setErrorMessage(t('bluetoothActionFailed', { details: getErrorDetails(error) }));
      return;
    }
    if (!granted) {
      setErrorMessage(t('bluetoothPermissionDenied'));
      return;
    }
    if (!visibleRef.current) {
      return;
    }
    let currentState: BluetoothAdapterState;
    try {
      currentState = await client.getState();
    } catch (error) {
      setErrorMessage(t('bluetoothActionFailed', { details: getErrorDetails(error) }));
      return;
    }
    setAdapterState(currentState);
    if (currentState !== 'PoweredOn') {
      return;
    }

    setDevices(connectedDevice ? [connectedDevice] : []);
    setIsScanning(true);
    try {
      await client.startScan(
        (peripheral) => {
          setDevices((current) => {
            const existingIndex = current.findIndex((device) => device.id === peripheral.id);
            if (existingIndex < 0) {
              return [...current, peripheral];
            }
            const updated = [...current];
            updated[existingIndex] = {
              ...updated[existingIndex],
              ...peripheral,
              name: peripheral.name ?? updated[existingIndex].name,
              rssi: peripheral.rssi ?? updated[existingIndex].rssi,
            };
            return updated;
          });
        },
        (error) => {
          setIsScanning(false);
          setErrorMessage(t('bluetoothScanFailed', { details: getErrorDetails(error) }));
        },
      );
    } catch (error) {
      setIsScanning(false);
      setErrorMessage(t('bluetoothScanFailed', { details: getErrorDetails(error) }));
    }
  }

  async function toggleConnection(device: BluetoothPeripheral) {
    const client = clientRef.current;
    if (!client || busyDeviceId !== null) {
      return;
    }
    setBusyDeviceId(device.id);
    setErrorMessage(null);
    try {
      if (connectedDevice?.id === device.id) {
        await client.disconnect(device.id);
        disconnectCleanup.current?.();
        disconnectCleanup.current = null;
        setConnectedDevice(null);
        setHandshakeInfo(null);
        setConfigRevision(null);
        setPairingRequired(false);
        setPairingInProgress(false);
        latestRevision.current = null;
        onConnectionChange(null);
      } else {
        if (isScanning) {
          await client.stopScan();
          setIsScanning(false);
        }
        await client.connect(device.id);
        disconnectCleanup.current?.();
        disconnectCleanup.current = client.watchDisconnect(device.id, (error) => {
          disconnectCleanup.current?.();
          disconnectCleanup.current = null;
          setConnectedDevice(null);
          setHandshakeInfo(null);
          setConfigRevision(null);
          setPairingRequired(false);
          setPairingInProgress(false);
          latestRevision.current = null;
          onConnectionChange(null);
          if (error) {
            setErrorMessage(t('bluetoothDisconnectedUnexpectedly', { details: getErrorDetails(error) }));
          }
        });
        setConnectedDevice(device);
        setHandshakeInfo(null);
        setConfigRevision(null);
        setPairingRequired(false);
        onConnectionChange(displayName(device));
        await performHandshake(device, client);
      }
    } catch (error) {
      setErrorMessage(t('bluetoothActionFailed', { details: getErrorDetails(error) }));
    } finally {
      setBusyDeviceId(null);
    }
  }

  async function performHandshake(device: BluetoothPeripheral, client: BluetoothClient) {
    setErrorMessage(null);
    setHandshakeInfo(null);
    setConfigRevision(null);
    setPairingRequired(false);
    latestRevision.current = null;
    indicationFailed.current = false;
    try {
      const result = await client.readHandshake(
        device.id,
        (revision) => {
          latestRevision.current = revision;
          setConfigRevision(revision);
        },
        (error) => {
          const requiresPairing = error instanceof BluetoothPairingRequiredError;
          indicationFailed.current = true;
          setHandshakeInfo(null);
          setConfigRevision(null);
          setPairingRequired(requiresPairing);
          setErrorMessage(
            requiresPairing
              ? t('bluetoothPairingRequired', { details: getErrorDetails(error) })
              : t('bluetoothIndicationFailed', { details: getErrorDetails(error) }),
          );
        },
      );
      if (!indicationFailed.current) {
        setHandshakeInfo(result);
        setConfigRevision(latestRevision.current ?? result.configRevision);
      }
    } catch (error) {
      setHandshakeInfo(null);
      setConfigRevision(null);
      const requiresPairing = error instanceof BluetoothPairingRequiredError;
      setPairingRequired(requiresPairing);
      setErrorMessage(
        requiresPairing
          ? t('bluetoothPairingRequired', { details: getErrorDetails(error) })
          : t('bluetoothHandshakeFailed', { details: getErrorDetails(error) }),
      );
    }
  }

  async function retryHandshake(device: BluetoothPeripheral) {
    const client = clientRef.current;
    if (!client || connectedDevice?.id !== device.id || busyDeviceId !== null) {
      return;
    }
    setBusyDeviceId(device.id);
    try {
      if (pairingRequired) {
        setPairingInProgress(true);
        try {
          await client.requestPairing(device.id);
        } catch (error) {
          setErrorMessage(t('bluetoothPairingFailed', { details: getErrorDetails(error) }));
          return;
        } finally {
          setPairingInProgress(false);
        }
      }
      await performHandshake(device, client);
    } finally {
      setBusyDeviceId(null);
    }
  }

  return (
    <Modal
      animationType="slide"
      onRequestClose={closeManager}
      presentationStyle="fullScreen"
      visible={visible}
    >
      <SafeAreaView
        edges={['top', 'left', 'right', 'bottom']}
        style={[styles.container, { backgroundColor: theme.colors.background }]}
      >
        <View
          style={[
            styles.header,
            { borderColor: theme.colors.border, paddingHorizontal: responsive.screenHorizontal },
          ]}
        >
          <Text style={[theme.typography.title, styles.title, { color: theme.colors.text }]}>
            {t('bluetoothConnections')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('closeBluetoothConnections')}
            onPress={closeManager}
            style={({ pressed }) => [
              styles.headerButton,
              {
                backgroundColor: pressed ? theme.colors.border : theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[theme.typography.button, { color: theme.colors.text }]}>{t('close')}</Text>
          </Pressable>
        </View>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingHorizontal: responsive.screenHorizontal, paddingVertical: theme.spacing.card },
          ]}
        >
          <Text style={[theme.typography.body, { color: theme.colors.secondaryText }]}>
            {buildUnavailable ? t('bluetoothBuildRequiredHelp') : t(getStatusKey(adapterState))}
          </Text>
          <Text style={[theme.typography.label, { color: theme.colors.secondaryText }]}>
            {t('bluetoothScanExplanation')}
          </Text>
          {errorMessage ? (
            <Text accessibilityLiveRegion="polite" style={[theme.typography.label, { color: theme.colors.text }]}>
              {errorMessage}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{
              disabled:
                (!isScanning && adapterState !== 'PoweredOn' && adapterState !== 'Unauthorized') || buildUnavailable,
            }}
            disabled={
              (!isScanning && adapterState !== 'PoweredOn' && adapterState !== 'Unauthorized') || buildUnavailable
            }
            onPress={() => void toggleScan()}
            style={({ pressed }) => [
              styles.actionButton,
              {
                backgroundColor: theme.colors.primary,
                opacity: pressed ? theme.interaction.pressedOpacity : 1,
              },
            ]}
          >
            <Text style={[theme.typography.button, { color: theme.colors.onPrimary }]}>
              {t(isScanning ? 'stopBluetoothScan' : 'startBluetoothScan')}
            </Text>
          </Pressable>
          {devices.length === 0 && !isScanning ? (
            <Text style={[theme.typography.body, { color: theme.colors.secondaryText }]}>
              {t('bluetoothNoDevices')}
            </Text>
          ) : null}
          {devices.map((device) => {
            const isConnected = connectedDevice?.id === device.id;
            const isDisabled = busyDeviceId !== null || (connectedDevice !== null && !isConnected);
            const isHandshakeIncomplete = isConnected && handshakeInfo === null;
            return (
              <View
                key={device.id}
                style={[styles.deviceRow, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
              >
                <View style={styles.deviceText}>
                  <Text style={[theme.typography.body, { color: theme.colors.text }]}>{displayName(device)}</Text>
                  {device.rssi !== null ? (
                    <Text style={[theme.typography.label, { color: theme.colors.secondaryText }]}>
                      {t('bluetoothSignal', { rssi: device.rssi })}
                    </Text>
                  ) : null}
                  {isConnected && handshakeInfo ? (
                    <Text style={[theme.typography.label, { color: theme.colors.secondaryText }]}>
                      {t('bluetoothHandshakeDetails', {
                        deviceId: handshakeInfo.deviceId,
                        model: handshakeInfo.model,
                        firmware: handshakeInfo.firmwareVersion,
                        protocol: `${handshakeInfo.protocolMajor}.${handshakeInfo.protocolMinor}`,
                        schema: handshakeInfo.settingsSchemaVersion,
                        revision: configRevision ?? handshakeInfo.configRevision,
                      })}
                    </Text>
                  ) : isConnected ? (
                    <Text style={[theme.typography.label, { color: theme.colors.secondaryText }]}>
                      {t(
                        busyDeviceId === device.id
                          ? pairingInProgress
                            ? 'bluetoothPairingInProgress'
                            : 'bluetoothHandshakeReading'
                          : 'bluetoothHandshakePending',
                      )}
                    </Text>
                  ) : null}
                  {isHandshakeIncomplete && pairingRequired && busyDeviceId !== device.id ? (
                    <Text style={[theme.typography.label, { color: theme.colors.secondaryText }]}>
                      {t('bluetoothPairingRetryHint')}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.deviceActions}>
                  {isHandshakeIncomplete ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t(
                        pairingRequired ? 'pairBluetoothDevice' : 'retryBluetoothHandshake',
                        { name: displayName(device) },
                      )}
                      accessibilityState={{ disabled: busyDeviceId !== null }}
                      disabled={busyDeviceId !== null}
                      onPress={() => void retryHandshake(device)}
                      style={({ pressed }) => [
                        styles.connectionButton,
                        {
                          backgroundColor: theme.colors.surface,
                          borderColor: theme.colors.border,
                          opacity: pressed ? theme.interaction.pressedOpacity : busyDeviceId !== null ? 0.55 : 1,
                        },
                      ]}
                    >
                      <Text style={[theme.typography.button, { color: theme.colors.text }]}>
                        {t(pairingRequired ? 'pairAndRetry' : 'retry')}
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t(isConnected ? 'disconnectBluetoothDevice' : 'connectBluetoothDevice', {
                      name: displayName(device),
                    })}
                    accessibilityState={{ disabled: isDisabled }}
                    disabled={isDisabled}
                    onPress={() => void toggleConnection(device)}
                    style={({ pressed }) => [
                      styles.connectionButton,
                      {
                        backgroundColor: theme.colors.primary,
                        opacity: pressed ? theme.interaction.pressedOpacity : isDisabled ? 0.55 : 1,
                      },
                    ]}
                  >
                    <Text style={[theme.typography.button, { color: theme.colors.onPrimary }]}>
                      {t(
                        busyDeviceId === device.id && !isConnected
                          ? 'bluetoothConnecting'
                          : isConnected
                            ? 'disconnect'
                            : 'connect',
                      )}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    paddingBottom: 8,
    paddingTop: 8,
  },
  title: { flex: 1, fontSize: 22, lineHeight: 28 },
  headerButton: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: 10,
  },
  content: { alignItems: 'stretch', gap: 12 },
  actionButton: { alignItems: 'center', borderRadius: 8, justifyContent: 'center', minHeight: 44, paddingHorizontal: 12 },
  deviceRow: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    padding: 10,
  },
  deviceText: { flex: 1, gap: 2 },
  deviceActions: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  connectionButton: { alignItems: 'center', borderRadius: 8, justifyContent: 'center', minHeight: 40, minWidth: 92, paddingHorizontal: 10 },
});
