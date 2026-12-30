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
import type { HomeworkItem } from '../types';

export default function HomeworkScreen() {
  const { selectedChildId } = useAuth();
  const q = useStudentQuery();
  const state = useFetch(
    async () => {
      const [homework, assignments] = await Promise.allSettled([
        apiRequest<unknown>(`/me/homework${q}`),
        apiRequest<unknown>(`/me/assignments${q}`),
      ]);
      if (homework.status === 'rejected' && assignments.status === 'rejected') {
        throw homework.reason instanceof Error ? homework.reason : new Error('Could not load homework.');
      }
      const items: HomeworkItem[] = [];
      if (homework.status === 'fulfilled') {
        items.push(...asList<HomeworkItem>(homework.value as never).map((h) => ({ type: 'HOMEWORK', ...h })));
      }
      if (assignments.status === 'fulfilled') {
        items.push(...asList<HomeworkItem>(assignments.value as never).map((h) => ({ type: 'ASSIGNMENT', ...h })));
      }
      return items.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
    },
    [q, selectedChildId],
    `homework.${selectedChildId ?? 'self'}`,
  );
  const items = state.data ?? [];

  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      <ChildSelector />
      {state.loading && !state.data ? <Loading label="Loading homework…" /> : null}
      {state.error && !state.data ? <ErrorState message={state.error} onRetry={state.reload} /> : null}
      {state.data && items.length === 0 ? (
        <EmptyState title="No homework" message="Homework and assignments will appear here when teachers set them." />
      ) : null}
      {items.map((h, i) => (
        <Card key={h.id ?? `hw-${i}`}>
          <View style={shared.row}>
            <Text style={shared.cardTitle}>{h.title ?? 'Homework'}</Text>
            <Badge label={(h.type ?? 'HOMEWORK').replace(/_/g, ' ')} />
          </View>
          <Text style={shared.muted}>
            {[h.subjectName ?? nameOf(h.subject), h.dueDate ? `Due ${formatDate(h.dueDate)}` : '',
              h.maxMarks ? `${h.maxMarks} marks` : ''].filter(Boolean).join(' · ')}
          </Text>
          {h.description ? <Text style={shared.muted}>{h.description}</Text> : null}
          {h.status ? <Badge label={h.status.replace(/_/g, ' ')} tone={statusTone(h.status)} /> : null}
        </Card>
      ))}
      <FreshnessNote fromCache={state.fromCache} lastUpdated={state.lastUpdated} />
    </Screen>
  );
}
