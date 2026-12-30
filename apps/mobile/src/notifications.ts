import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

/**
 * Push notifications (client side).
 *
 * What works here: foreground presentation handler, Android channel,
 * permission request, Expo push-token retrieval, and a best-effort
 * registration call to POST /me/push-token (failures are swallowed —
 * the endpoint may not exist on the API yet).
 *
 * What still needs server/credentials work before real pushes arrive:
 * an EAS projectId in app.json (extra.eas.projectId), APNs key (iOS) /
 * FCM credentials (Android) uploaded via EAS, and API code that stores
 * device tokens and sends via the Expo Push Service. In-app
 * notifications (GET /me/notifications) work without any of that.
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: true,
  }),
});

export async function registerForPushNotifications(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'School updates',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== 'granted') return null;

    const { data: token } = await Notifications.getExpoPushTokenAsync();
    try {
      await api.registerPushToken(token, Platform.OS);
    } catch {
      // Endpoint not implemented yet — token obtained, registration skipped.
    }
    return token;
  } catch {
    // No EAS projectId / running in Expo Go without push support, etc.
    return null;
  }
}
