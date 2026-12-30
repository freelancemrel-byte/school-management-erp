import React from 'react';
import { Text } from 'react-native';
import { apiRequest, asList } from '../api';
import {
  Card, EmptyState, ErrorState, FreshnessNote, Loading, Screen, styles as shared,
} from '../components';
import { useFetch } from '../hooks';
import { formatDate } from '../theme';
import type { Announcement } from '../types';

export default function AnnouncementsScreen() {
  const state = useFetch(
    async () => {
      // Prefer a parent/student-scoped feed; fall back to the general list.
      try {
        return asList<Announcement>((await apiRequest<unknown>('/me/announcements')) as never);
      } catch {
        return asList<Announcement>(
          (await apiRequest<unknown>('/announcements?page=1&pageSize=50&sortBy=createdAt&sortDir=desc')) as never,
        );
      }
    },
    [],
    'announcements',
  );
  const items = [...(state.data ?? [])].sort(
    (a, b) => (b.publishedAt ?? b.createdAt ?? '').localeCompare(a.publishedAt ?? a.createdAt ?? ''),
  );

  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      {state.loading && !state.data ? <Loading label="Loading announcements…" /> : null}
      {state.error && !state.data ? <ErrorState message={state.error} onRetry={state.reload} /> : null}
      {state.data && items.length === 0 ? (
        <EmptyState title="No announcements" message="Published school announcements will appear here." />
      ) : null}
      {items.map((a, i) => (
        <Card key={a.id ?? `ann-${i}`}>
          <Text style={shared.cardTitle}>{a.title ?? 'Announcement'}</Text>
          <Text style={shared.muted}>{formatDate(a.publishedAt ?? a.createdAt)}</Text>
          {a.body ?? a.content ?? a.message ? (
            <Text style={shared.muted}>{a.body ?? a.content ?? a.message}</Text>
          ) : null}
        </Card>
      ))}
      <FreshnessNote fromCache={state.fromCache} lastUpdated={state.lastUpdated} />
    </Screen>
  );
}
