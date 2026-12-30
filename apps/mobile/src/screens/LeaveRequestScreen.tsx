import React, { useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';
import { apiRequest, asList } from '../api';
import { childName, useAuth } from '../auth';
import {
  Badge, Card, ChildSelector, EmptyState, ErrorState, Loading, PrimaryButton, Screen,
  statusTone, styles as shared,
} from '../components';
import { useFetch } from '../hooks';
import { colors, formatDate } from '../theme';

interface LeaveRequest {
  id?: string; fromDate?: string; toDate?: string; startDate?: string; endDate?: string;
  reason?: string; status?: string; createdAt?: string;
  [key: string]: unknown;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function LeaveRequestScreen() {
  const { isParent, selectedChild, selectedChildId } = useAuth();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const history = useFetch(
    async () => {
      try {
        return asList<LeaveRequest>((await apiRequest<unknown>('/me/leave-requests')) as never);
      } catch {
        return asList<LeaveRequest>(
          (await apiRequest<unknown>(
            `/leave-requests?page=1&pageSize=50&sortBy=createdAt&sortDir=desc${selectedChildId ? `&studentId=${selectedChildId}` : ''}`,
          )) as never,
        );
      }
    },
    [selectedChildId],
  );

  const submit = async () => {
    if (!isParent) { setError('Only parent accounts can submit leave requests.'); return; }
    if (!selectedChildId) { setError('Select a child first.'); return; }
    if (!DATE_RE.test(fromDate) || !DATE_RE.test(toDate)) {
      setError('Enter dates as YYYY-MM-DD, for example 2027-01-15.');
      return;
    }
    if (toDate < fromDate) { setError('The end date cannot be before the start date.'); return; }
    if (!reason.trim()) { setError('Please give a reason for the leave.'); return; }
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/leave-requests', {
        method: 'POST',
        body: { studentId: selectedChildId, fromDate, toDate, reason: reason.trim() },
      });
      setFromDate(''); setToDate(''); setReason('');
      Alert.alert('Leave requested', 'Your request was sent to the school for approval.');
      history.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not submit the leave request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen refreshing={history.refreshing} onRefresh={history.refresh}>
      <ChildSelector />
      {!isParent ? (
        <EmptyState title="Parents only" message="Leave requests are submitted from a parent account." />
      ) : (
        <Card>
          <Text style={shared.cardTitle}>
            Request leave{selectedChild ? ` for ${childName(selectedChild)}` : ''}
          </Text>
          <View>
            <Text style={shared.label}>From (YYYY-MM-DD)</Text>
            <TextInput
              style={shared.input} value={fromDate} onChangeText={setFromDate}
              placeholder="2027-01-15" placeholderTextColor={colors.muted} autoCapitalize="none"
            />
          </View>
          <View>
            <Text style={shared.label}>To (YYYY-MM-DD)</Text>
            <TextInput
              style={shared.input} value={toDate} onChangeText={setToDate}
              placeholder="2027-01-16" placeholderTextColor={colors.muted} autoCapitalize="none"
            />
          </View>
          <View>
            <Text style={shared.label}>Reason</Text>
            <TextInput
              style={[shared.input, { minHeight: 80, textAlignVertical: 'top' }]}
              value={reason} onChangeText={setReason} multiline
              placeholder="Reason for leave" placeholderTextColor={colors.muted}
            />
          </View>
          {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
          <PrimaryButton
            title={busy ? 'Submitting…' : 'Submit leave request'}
            onPress={() => void submit()} disabled={busy}
          />
        </Card>
      )}

      <Text style={shared.cardTitle}>Your requests</Text>
      {history.loading && !history.data ? <Loading label="Loading requests…" /> : null}
      {history.error && !history.data ? (
        <ErrorState message={history.error} onRetry={history.reload} />
      ) : null}
      {history.data && history.data.length === 0 ? (
        <EmptyState title="No leave requests yet" />
      ) : null}
      {(history.data ?? []).map((r, i) => (
        <Card key={r.id ?? `leave-${i}`}>
          <View style={shared.row}>
            <Text style={shared.cardTitle}>
              {formatDate(r.fromDate ?? r.startDate)} – {formatDate(r.toDate ?? r.endDate)}
            </Text>
            {r.status ? <Badge label={r.status.replace(/_/g, ' ')} tone={statusTone(r.status)} /> : null}
          </View>
          {r.reason ? <Text style={shared.muted}>{r.reason}</Text> : null}
        </Card>
      ))}
    </Screen>
  );
}
