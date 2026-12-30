import React from 'react';
import { Text, View } from 'react-native';
import { apiRequest, asList } from '../api';
import { useAuth, useStudentQuery } from '../auth';
import {
  Badge, Card, ChildSelector, EmptyState, ErrorState, FreshnessNote, Loading, Screen,
  statusTone, styles as shared,
} from '../components';
import { useFetch } from '../hooks';
import { formatDate, nameOf } from '../theme';
import type { AttendanceRecord } from '../types';

export default function AttendanceScreen() {
  const { selectedChildId } = useAuth();
  const q = useStudentQuery();
  const state = useFetch(
    async () => asList<AttendanceRecord>((await apiRequest<unknown>(`/me/attendance${q}`)) as never),
    [q, selectedChildId],
  );
  const records = [...(state.data ?? [])].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const present = records.filter((r) => (r.status ?? '').toUpperCase() === 'PRESENT').length;

  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      <ChildSelector />
      {state.loading && !state.data ? <Loading label="Loading attendance…" /> : null}
      {state.error && !state.data ? <ErrorState message={state.error} onRetry={state.reload} /> : null}
      {state.data && records.length === 0 ? (
        <EmptyState title="No attendance yet" message="Attendance will appear here once the school marks it." />
      ) : null}
      {records.length > 0 ? (
        <Card>
          <Text style={shared.cardTitle}>
            {present} of {records.length} days present ({Math.round((present / records.length) * 100)}%)
          </Text>
        </Card>
      ) : null}
      {records.map((r, i) => (
        <Card key={r.id ?? `${r.date}-${i}`}>
          <View style={shared.row}>
            <Text style={shared.cardTitle}>{formatDate(r.date)}</Text>
            <Badge label={(r.status ?? '—').replace(/_/g, ' ')} tone={statusTone(r.status)} />
          </View>
          {nameOf(r.subject) ? <Text style={shared.muted}>{nameOf(r.subject)}</Text> : null}
          {r.remarks ? <Text style={shared.muted}>{r.remarks}</Text> : null}
        </Card>
      ))}
      <FreshnessNote fromCache={state.fromCache} lastUpdated={state.lastUpdated} />
    </Screen>
  );
}
