import React, { useEffect, useState } from 'react';
import { Alert, Switch, Text, TextInput, View } from 'react-native';
import { api, API_URL } from '../api';
import { childClass, childName, useAuth } from '../auth';
import { biometricAvailable } from '../biometric';
import { Card, PrimaryButton, Screen, styles as shared } from '../components';
import { registerForPushNotifications } from '../notifications';
import { biometricStore } from '../storage';
import { colors } from '../theme';

export default function ProfileScreen() {
  const { user, isParent, children, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const [biometricOn, setBiometricOn] = useState(false);
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      setBiometricSupported(await biometricAvailable());
      setBiometricOn(await biometricStore.get());
    })();
  }, []);

  const changePassword = async () => {
    if (!currentPassword || newPassword.length < 8) {
      setPwMessage('Enter your current password and a new password of at least 8 characters.');
      return;
    }
    setPwBusy(true);
    setPwMessage(null);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword(''); setNewPassword('');
      setPwMessage('Password changed. Use the new password next time you sign in.');
    } catch (e) {
      setPwMessage(e instanceof Error ? e.message : 'Could not change the password.');
    } finally {
      setPwBusy(false);
    }
  };

  const toggleBiometric = async (on: boolean) => {
    setBiometricOn(on);
    await biometricStore.set(on);
  };

  const enablePush = async () => {
    const token = await registerForPushNotifications();
    setPushMessage(
      token
        ? 'Push notifications are enabled on this device.'
        : 'Push could not be enabled here (permission denied, Expo Go, or no EAS project configured). In-app notifications still work.',
    );
  };

  const confirmLogout = () => {
    Alert.alert('Sign out', 'Sign out of Greenwood School on this device?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  return (
    <Screen>
      <Card>
        <Text style={shared.cardTitle}>{user?.firstName} {user?.lastName}</Text>
        <Text style={shared.muted}>{user?.email}</Text>
        <Text style={shared.muted}>Role: {(user?.role ?? '').replace(/_/g, ' ')}</Text>
        {user?.mustChangePassword ? (
          <Text style={{ color: colors.warning }}>
            You are still on a temporary password — please change it below.
          </Text>
        ) : null}
      </Card>

      {isParent && children.length > 0 ? (
        <Card>
          <Text style={shared.cardTitle}>Linked children</Text>
          {children.map((c) => (
            <Text key={c.studentId ?? c.id} style={shared.muted}>
              {childName(c)}{childClass(c) ? ` · ${childClass(c)}` : ''}
              {c.admissionNumber ? ` · Admission ${c.admissionNumber}` : ''}
            </Text>
          ))}
        </Card>
      ) : null}

      <Card>
        <Text style={shared.cardTitle}>Change password</Text>
        <View>
          <Text style={shared.label}>Current password</Text>
          <TextInput
            style={shared.input} value={currentPassword} onChangeText={setCurrentPassword}
            secureTextEntry placeholder="Current password" placeholderTextColor={colors.muted}
          />
        </View>
        <View>
          <Text style={shared.label}>New password</Text>
          <TextInput
            style={shared.input} value={newPassword} onChangeText={setNewPassword}
            secureTextEntry placeholder="New password (min. 8 characters)" placeholderTextColor={colors.muted}
          />
        </View>
        {pwMessage ? <Text style={shared.muted}>{pwMessage}</Text> : null}
        <PrimaryButton
          title={pwBusy ? 'Changing…' : 'Change password'}
          onPress={() => void changePassword()} disabled={pwBusy}
        />
      </Card>

      <Card>
        <Text style={shared.cardTitle}>Device security &amp; notifications</Text>
        <View style={shared.row}>
          <Text style={shared.muted}>Biometric unlock on launch</Text>
          <Switch
            value={biometricOn}
            onValueChange={(v) => void toggleBiometric(v)}
            disabled={!biometricSupported}
          />
        </View>
        {!biometricSupported ? (
          <Text style={shared.muted}>
            Biometrics are not available or not enrolled on this device.
          </Text>
        ) : null}
        <PrimaryButton title="Enable push notifications" onPress={() => void enablePush()} />
        {pushMessage ? <Text style={shared.muted}>{pushMessage}</Text> : null}
        <Text style={shared.muted}>Server: {API_URL}</Text>
      </Card>

      <PrimaryButton title="Sign out" danger onPress={confirmLogout} />
    </Screen>
  );
}
