import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { apiRequest, asList } from '../api';
import { useAuth, useStudentQuery } from '../auth';
import {
  Card, ChildSelector, EmptyState, ErrorState, FreshnessNote, Loading, Screen, styles as shared,
} from '../components';
import { useFetch } from '../hooks';
import { colors, nameOf, spacing } from '../theme';
import type { TimetableEntry } from '../types';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function dayLabel(entry: TimetableEntry): string {
  if (entry.day) return entry.day;
  if (typeof entry.dayOfWeek === 'string') return entry.dayOfWeek;
  if (typeof entry.dayOfWeek === 'number') return DAYS[entry.dayOfWeek] ?? `Day ${entry.dayOfWeek}`;
  return 'Schedule';
}

function teacherLabel(entry: TimetableEntry): string {
  if (entry.teacherName) return entry.teacherName;
  if (typeof entry.teacher === 'string') return entry.teacher;
  if (entry.teacher) {
    return entry.teacher.name
      ?? [entry.teacher.firstName, entry.teacher.lastName].filter(Boolean).join(' ');
  }
  return '';
}

export default function TimetableScreen() {
  const { selectedChildId } = useAuth();
  const q = useStudentQuery();
  const state = useFetch(
    async () => asList<TimetableEntry>((await apiRequest<unknown>(`/me/timetable${q}`)) as never),
    [q, selectedChildId],
    `timetable.${selectedChildId ?? 'self'}`,
  );
  const entries = state.data ?? [];
  const today = DAYS[new Date().getDay()];
  const grouped = new Map<string, TimetableEntry[]>();
  for (const e of entries) {
    const day = dayLabel(e);
    grouped.set(day, [...(grouped.get(day) ?? []), e]);
  }
  const orderedDays = [...grouped.keys()].sort(
    (a, b) => DAYS.indexOf(a) - DAYS.indexOf(b),
  );

  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      <ChildSelector />
      {state.loading && !state.data ? <Loading label="Loading timetable…" /> : null}
      {state.error && !state.data ? <ErrorState message={state.error} onRetry={state.reload} /> : null}
      {state.data && entries.length === 0 ? (
        <EmptyState title="No timetable yet" message="Your class timetable will appear here once published." />
      ) : null}
      {orderedDays.map((day) => (
        <View key={day} style={styles.dayBlock}>
          <Text style={[styles.dayTitle, day === today && styles.today]}>
            {day}{day === today ? ' · Today' : ''}
          </Text>
          {(grouped.get(day) ?? [])
            .slice()
            .sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''))
            .map((e, i) => (
              <Card key={e.id ?? `${day}-${i}`}>
                <View style={shared.row}>
                  <Text style={shared.cardTitle}>
                    {e.subjectName ?? nameOf(e.subject) ?? 'Period'}
                  </Text>
                  <Text style={shared.muted}>
                    {[e.startTime, e.endTime].filter(Boolean).join(' – ')}
                  </Text>
                </View>
                {[teacherLabel(e), e.room ? `Room ${e.room}` : ''].filter(Boolean).join(' · ') ? (
                  <Text style={shared.muted}>
                    {[teacherLabel(e), e.room ? `Room ${e.room}` : ''].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
              </Card>
            ))}
        </View>
      ))}
      <FreshnessNote fromCache={state.fromCache} lastUpdated={state.lastUpdated} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  dayBlock: { gap: spacing.sm },
  dayTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  today: { color: colors.primary },
});
