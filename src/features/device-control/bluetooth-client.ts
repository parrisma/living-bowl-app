export type BluetoothAdapterState =
  | 'Unknown'
  | 'Resetting'
  | 'Unsupported'
  | 'Unauthorized'
  | 'PoweredOff'
  | 'PoweredOn';

export type BluetoothPeripheral = {
  id: string;
  name: string | null;
  rssi: number | null;
};

export type BluetoothHandshakeInfo = {
  protocolMajor: number;
  protocolMinor: number;
  settingsSchemaVersion: number;
  model: string;
  firmwareVersion: string;
  deviceId: string;
  configRevision: number;
};

export interface BluetoothClient {
  watchState(listener: (state: BluetoothAdapterState) => void): () => void;
  getState(): Promise<BluetoothAdapterState>;
  requestScanPermission(): Promise<boolean>;
  startScan(
    onPeripheral: (peripheral: BluetoothPeripheral) => void,
    onError: (error: Error) => void,
  ): Promise<void>;
  stopScan(): Promise<void>;
  connect(deviceId: string): Promise<void>;
  requestPairing(deviceId: string): Promise<void>;
  readHandshake(
    deviceId: string,
    onRevision: (revision: number) => void,
    onIndicationError: (error: Error) => void,
  ): Promise<BluetoothHandshakeInfo>;
  disconnect(deviceId: string): Promise<void>;
  watchDisconnect(deviceId: string, listener: (error: Error | null) => void): () => void;
  destroy(): Promise<void>;
}

export declare function createBluetoothClient(): BluetoothClient;
