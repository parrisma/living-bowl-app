export class BluetoothPairingRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BluetoothPairingRequiredError';
  }
}
