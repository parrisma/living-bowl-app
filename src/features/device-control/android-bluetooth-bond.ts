import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type AndroidBluetoothBondModule = {
  createBond: (deviceId: string) => Promise<boolean>;
};

export async function requestBluetoothBond(deviceId: string): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  const module = requireOptionalNativeModule<AndroidBluetoothBondModule>('LivingBowlBluetoothBond');
  if (!module) {
    throw new Error('Android pairing support is missing from this native build. Rebuild and reinstall the app.');
  }
  await module.createBond(deviceId);
}
