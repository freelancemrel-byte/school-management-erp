import React from 'react';
import { Text, View } from 'react-native';
import { apiRequest, asList } from '../api';
import {
  Badge, Card, EmptyState, ErrorState, FreshnessNote, Loading, Screen, styles as shared,
} from '../components';
import { useFetch } from '../hooks';
import { formatDateTime } from '../theme';
import type { AppNotification } from '../types';

export default function NotificationsScreen() {
  const state = useFetch(
    async () => asList<AppNotification>((await apiRequest<unknown>('/me/notifications')) as never),
    [],
  );
  const items = [...(state.data ?? [])].sort(
    (a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
  );

  const markRead = async (n: AppNotification) => {
    if (!n.id || n.isRead || n.readAt) return;
    try {
      await apiRequest(`/notifications/${n.id}/read`, { method: 'PATCH', body: {} });
      state.reload();
    } catch {
      // Read-marking endpoint may not exist yet; notification stays unread.
    }
  };

  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      {state.loading && !state.data ? <Loading label="Loading notifications…" /> : null}
      {state.error && !state.data ? <ErrorState message={state.error} onRetry={state.reload} /> : null}
      {state.data && items.length === 0 ? (
        <EmptyState title="No notifications" message="School updates addressed to you will appear here." />
      ) : null}
      {items.map((n, i) => {
        const unread = !n.isRead && !n.readAt;
        return (
          <Card key={n.id ?? `notif-${i}`} onPress={() => void markRead(n)}>
            <View style={shared.row}>
              <Text style={shared.cardTitle}>{n.title ?? 'Notification'}</Text>
              {unread ? <Badge label="NEW" tone="warn" /> : null}
            </View>
            {n.body ?? n.message ? <Text style={shared.muted}>{n.body ?? n.message}</Text> : null}
            <Text style={shared.muted}>{formatDateTime(n.createdAt)}</Text>
          </Card>
        );
      })}
      <FreshnessNote fromCache={state.fromCache} lastUpdated={state.lastUpdated} />
    </Screen>
  );
}
