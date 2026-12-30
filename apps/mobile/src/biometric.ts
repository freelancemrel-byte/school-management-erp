import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

/**
 * Optional biometric unlock. Fully guarded: returns false (never throws)
 * on web, emulators without enrolment, or when hardware is absent.
 * This only gates the already-authenticated session on this device;
 * it is not a substitute for server authentication.
 */
export async function biometricAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const [hardware, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return hardware && enrolled;
  } catch { return false; }
}

export async function tryBiometricUnlock(): Promise<boolean> {
  // Fail CLOSED: if the user enabled biometric unlock but biometrics are
  // no longer available/enrolled, stay locked (the lock screen offers
  // "Sign out instead", so nobody is trapped). Returning true here would
  // silently bypass the lock the user asked for.
  if (!(await biometricAvailable())) return false;
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock Greenwood School',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });
    return result.success;
  } catch { return false; }
}
