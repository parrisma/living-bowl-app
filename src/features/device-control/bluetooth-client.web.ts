import type { BluetoothClient } from './bluetooth-client';

export function createBluetoothClient(): BluetoothClient {
  return {
    watchState(listener) {
      listener('Unsupported');
      return () => {};
    },
    async getState() {
      return 'Unsupported';
    },
    async requestScanPermission() {
      return false;
    },
    async startScan() {},
    async stopScan() {},
    async connect() {
      throw new Error('Bluetooth is unavailable on web.');
    },
    async requestPairing() {
      throw new Error('Bluetooth is unavailable on web.');
    },
    async readHandshake() {
      throw new Error('Bluetooth is unavailable on web.');
    },
    async disconnect() {
      throw new Error('Bluetooth is unavailable on web.');
    },
    watchDisconnect() {
      return () => {};
    },
    async destroy() {},
  };
}
