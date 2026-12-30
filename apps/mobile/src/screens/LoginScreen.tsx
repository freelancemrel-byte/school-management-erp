import React, { useState } from 'react';
import {
  KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { API_URL } from '../api';
import { useAuth } from '../auth';
import { PrimaryButton, styles as shared } from '../components';
import { colors, spacing } from '../theme';

export default function LoginScreen() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.school}>Greenwood International School</Text>
          <Text style={shared.muted}>Student &amp; parent sign-in</Text>
        </View>

        <View>
          <Text style={shared.label}>Email</Text>
          <TextInput
            style={shared.input}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            placeholder="student@school.local"
            placeholderTextColor={colors.muted}
          />
        </View>
        <View>
          <Text style={shared.label}>Password</Text>
          <TextInput
            style={shared.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="Your password"
            placeholderTextColor={colors.muted}
            onSubmitEditing={() => void submit()}
          />
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PrimaryButton title={busy ? 'Signing in…' : 'Sign in'} onPress={() => void submit()} disabled={busy} />

        {__DEV__ ? (
          <Text style={styles.hint}>
            Demo accounts: student@school.local or parent@school.local, password ChangeMe@123.
            {'\n'}Server: {API_URL}
          </Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, justifyContent: 'center', flexGrow: 1 },
  header: { gap: spacing.xs, marginBottom: spacing.md },
  school: { fontSize: 26, fontWeight: '700', color: colors.primary },
  error: { color: colors.danger, fontSize: 14 },
  hint: { fontSize: 12, color: colors.muted, lineHeight: 18, marginTop: spacing.md },
});
