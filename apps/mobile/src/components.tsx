import React from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { childClass, childIdOf, childName, useAuth } from './auth';
import { colors, formatDateTime, radius, spacing } from './theme';

export function Screen({
  children, refreshing, onRefresh,
}: {
  children: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, onPress }: { children: React.ReactNode; onPress?: () => void }) {
  if (onPress) {
    return (
      <Pressable style={({ pressed }) => [styles.card, pressed && styles.pressed]} onPress={onPress}>
        {children}
      </Pressable>
    );
  }
  return <View style={styles.card}>{children}</View>;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={[styles.center, styles.errorBox]}>
      <Text style={styles.errorTitle}>Could not load</Text>
      <Text style={styles.muted}>{message}</Text>
      <PrimaryButton title="Try again" onPress={onRetry} />
    </View>
  );
}

export function EmptyState({ title, message }: { title: string; message?: string }) {
  return (
    <View style={styles.center}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {message ? <Text style={styles.muted}>{message}</Text> : null}
    </View>
  );
}

export function PrimaryButton({
  title, onPress, disabled, danger,
}: {
  title: string; onPress: () => void; disabled?: boolean; danger?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        danger && styles.buttonDanger,
        (pressed || disabled) && styles.pressed,
      ]}
    >
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'good' | 'bad' | 'warn' }) {
  const bg = { neutral: colors.border, good: colors.primaryLight, bad: colors.dangerBg, warn: '#fef3c7' }[tone];
  const fg = { neutral: colors.muted, good: colors.success, bad: colors.danger, warn: colors.warning }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function statusTone(status?: string): 'good' | 'bad' | 'warn' | 'neutral' {
  const s = (status ?? '').toUpperCase();
  if (['PRESENT', 'PAID', 'APPROVED', 'COMPLETED', 'GRADED', 'PUBLISHED'].includes(s)) return 'good';
  if (['ABSENT', 'OVERDUE', 'REJECTED', 'FAILED', 'UNPAID'].includes(s)) return 'bad';
  if (['LATE', 'PENDING', 'PARTIAL', 'PARTIALLY_PAID', 'DUE', 'HALF_DAY', 'LEAVE'].includes(s)) return 'warn';
  return 'neutral';
}

/** "Last updated …" / offline-cache note shown under cached screens. */
export function FreshnessNote({ fromCache, lastUpdated }: { fromCache: boolean; lastUpdated: string | null }) {
  if (!lastUpdated) return null;
  return (
    <Text style={styles.freshness}>
      {fromCache
        ? `Offline — showing saved data from ${formatDateTime(lastUpdated)}. Pull to retry.`
        : `Last updated ${formatDateTime(lastUpdated)}`}
    </Text>
  );
}

/** Parent-only child selector chips; renders nothing for students. */
export function ChildSelector() {
  const { isParent, children, selectedChildId, selectChild } = useAuth();
  if (!isParent) return null;
  if (children.length === 0) {
    return (
      <Card>
        <Text style={styles.cardTitle}>No child linked</Text>
        <Text style={styles.muted}>
          No student is linked to your parent account yet. Please contact the school office.
        </Text>
      </Card>
    );
  }
  return (
    <View style={styles.childRow}>
      {children.map((child) => {
        const id = childIdOf(child);
        const active = id === selectedChildId;
        const cls = childClass(child);
        return (
          <Pressable
            key={id}
            onPress={() => selectChild(id)}
            style={[styles.childChip, active && styles.childChipActive]}
          >
            <Text style={[styles.childName, active && styles.childNameActive]}>{childName(child)}</Text>
            {cls ? (
              <Text style={[styles.childClass, active && styles.childNameActive]}>{cls}</Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.lg },
  card: {
    backgroundColor: colors.card, borderRadius: radius, padding: spacing.md,
    borderWidth: 1, borderColor: colors.border, gap: spacing.xs,
  },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  muted: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  center: { alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.sm },
  errorBox: { backgroundColor: colors.dangerBg, borderRadius: radius },
  errorTitle: { fontSize: 16, fontWeight: '600', color: colors.danger },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  button: {
    backgroundColor: colors.primary, borderRadius: radius,
    paddingVertical: 12, paddingHorizontal: spacing.md, alignItems: 'center', marginTop: spacing.sm,
  },
  buttonDanger: { backgroundColor: colors.danger },
  buttonText: { color: '#ffffff', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.7 },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  freshness: { fontSize: 12, color: colors.muted, textAlign: 'center' },
  childRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  childChip: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius, paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
  },
  childChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  childName: { fontSize: 15, fontWeight: '600', color: colors.text },
  childNameActive: { color: '#ffffff' },
  childClass: { fontSize: 12, color: colors.muted },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  input: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius, paddingHorizontal: spacing.md, paddingVertical: 12,
    fontSize: 15, color: colors.text,
  },
  label: { fontSize: 13, fontWeight: '600', color: colors.muted, marginBottom: spacing.xs },
});
