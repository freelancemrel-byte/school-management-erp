import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { apiRequest, asList } from '../api';
import { childClass, childName, useAuth, useStudentQuery } from '../auth';
import {
  Badge, Card, ChildSelector, ErrorState, FreshnessNote, Screen, statusTone, styles as shared,
} from '../components';
import { useFetch } from '../hooks';
import type { RootStackParamList } from '../routes';
import { colors, formatDate, formatMoney, nameOf, spacing } from '../theme';
import type { AppNotification, AttendanceRecord, FeesPayload, HomeworkItem } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function HomeScreen() {
  const navigation = useNavigation<Nav>();
  const { user, isParent, selectedChild, selectedChildId } = useAuth();
  const q = useStudentQuery();

  const summary = useFetch(
    async () => {
      const [attendance, homework, fees, notifications] = await Promise.allSettled([
        apiRequest<unknown>(`/me/attendance${q}`),
        apiRequest<unknown>(`/me/homework${q}`),
        apiRequest<FeesPayload>(`/me/fees${q}`),
        apiRequest<unknown>('/me/notifications'),
      ]);
      if ([attendance, homework, fees, notifications].every((r) => r.status === 'rejected')) {
        throw (attendance as PromiseRejectedResult).reason instanceof Error
          ? (attendance as PromiseRejectedResult).reason
          : new Error('Could not load your dashboard.');
      }
      return {
        attendance: attendance.status === 'fulfilled' ? asList<AttendanceRecord>(attendance.value as never) : [],
        homework: homework.status === 'fulfilled' ? asList<HomeworkItem>(homework.value as never) : [],
        fees: fees.status === 'fulfilled' ? fees.value : null,
        notifications: notifications.status === 'fulfilled'
          ? asList<AppNotification>(notifications.value as never) : [],
      };
    },
    [q, selectedChildId],
  );

  const data = summary.data;
  const present = data?.attendance.filter((a) => (a.status ?? '').toUpperCase() === 'PRESENT').length ?? 0;
  const marked = data?.attendance.length ?? 0;
  const unread = data?.notifications.filter((n) => !n.isRead && !n.readAt).length ?? 0;
  const due = data?.fees?.balance ?? data?.fees?.totalDue;
  const nextHomework = data?.homework[0];

  const links: Array<{ title: string; subtitle: string; route: keyof RootStackParamList }> = [
    { title: 'Results', subtitle: 'Marks and report card summary', route: 'Results' },
    { title: 'Fees', subtitle: 'Invoices, balance and receipts', route: 'Fees' },
    { title: 'Announcements', subtitle: 'School notices', route: 'Announcements' },
    ...(isParent
      ? [{ title: 'Request leave', subtitle: 'Apply for your child’s leave', route: 'LeaveRequest' as const }]
      : []),
    { title: 'Profile', subtitle: 'Account, security and sign out', route: 'Profile' },
  ];

  return (
    <Screen refreshing={summary.refreshing} onRefresh={summary.refresh}>
      <View>
        <Text style={styles.greeting}>
          Hello, {user?.firstName ?? ''} {user?.lastName ?? ''}
        </Text>
        <Text style={shared.muted}>
          {isParent
            ? selectedChild
              ? `Viewing ${childName(selectedChild)}${childClass(selectedChild) ? ` · ${childClass(selectedChild)}` : ''}`
              : 'Parent account'
            : 'Student account'}
        </Text>
        {user?.mustChangePassword ? (
          <Text style={styles.warn}>
            You are using a temporary password. Change it from Profile.
          </Text>
        ) : null}
      </View>

      <ChildSelector />

      {summary.error && !data ? (
        <ErrorState message={summary.error} onRetry={summary.reload} />
      ) : (
        <>
          <View style={styles.grid}>
            <View style={styles.gridItem}>
              <Card>
                <Text style={styles.statLabel}>Attendance</Text>
                <Text style={styles.stat}>
                  {marked ? `${Math.round((present / marked) * 100)}%` : '—'}
                </Text>
                <Text style={shared.muted}>{marked ? `${present} of ${marked} days present` : 'No records yet'}</Text>
              </Card>
            </View>
            <View style={styles.gridItem}>
              <Card>
                <Text style={styles.statLabel}>Fees due</Text>
                <Text style={styles.stat}>{due !== undefined ? formatMoney(due, data?.fees?.currency) : '—'}</Text>
                <Text style={shared.muted}>Outstanding balance</Text>
              </Card>
            </View>
            <View style={styles.gridItem}>
              <Card>
                <Text style={styles.statLabel}>Homework</Text>
                <Text style={styles.stat}>{data ? data.homework.length : '—'}</Text>
                <Text style={shared.muted}>
                  {nextHomework
                    ? `Next: ${nextHomework.title ?? 'Homework'}${nextHomework.dueDate ? ` · due ${formatDate(nextHomework.dueDate)}` : ''}`
                    : 'Nothing assigned'}
                </Text>
              </Card>
            </View>
            <View style={styles.gridItem}>
              <Card>
                <Text style={styles.statLabel}>Notifications</Text>
                <Text style={styles.stat}>{data ? unread : '—'}</Text>
                <Text style={shared.muted}>Unread updates</Text>
              </Card>
            </View>
          </View>

          {data?.attendance[0] ? (
            <Card>
              <View style={shared.row}>
                <Text style={shared.cardTitle}>Latest attendance</Text>
                <Badge
                  label={(data.attendance[0].status ?? '—').replace(/_/g, ' ')}
                  tone={statusTone(data.attendance[0].status)}
                />
              </View>
              <Text style={shared.muted}>
                {formatDate(data.attendance[0].date)}
                {nameOf(data.attendance[0].subject) ? ` · ${nameOf(data.attendance[0].subject)}` : ''}
              </Text>
            </Card>
          ) : null}
        </>
      )}

      {links.map((link) => (
        <Card key={link.route} onPress={() => navigation.navigate(link.route)}>
          <View style={shared.row}>
            <View>
              <Text style={shared.cardTitle}>{link.title}</Text>
              <Text style={shared.muted}>{link.subtitle}</Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </View>
        </Card>
      ))}

      <FreshnessNote fromCache={summary.fromCache} lastUpdated={summary.lastUpdated} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  greeting: { fontSize: 22, fontWeight: '700', color: colors.text },
  warn: { color: colors.warning, fontSize: 13, marginTop: spacing.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  gridItem: { flexBasis: '48%', flexGrow: 1 },
  statLabel: { fontSize: 12, fontWeight: '700', color: colors.muted, textTransform: 'uppercase' },
  stat: { fontSize: 24, fontWeight: '700', color: colors.primary },
  chevron: { fontSize: 24, color: colors.muted },
});
