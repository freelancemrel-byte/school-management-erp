import React from 'react';
import { Text, View } from 'react-native';
import { apiRequest, asList } from '../api';
import { useAuth, useStudentQuery } from '../auth';
import {
  Badge, Card, ChildSelector, EmptyState, ErrorState, FreshnessNote, Loading, Screen,
  styles as shared,
} from '../components';
import { useFetch } from '../hooks';
import { nameOf } from '../theme';
import type { ResultItem } from '../types';

interface ResultsPayload {
  results?: ResultItem[];
  summary?: { percentage?: number; grade?: string; totalMarks?: number; marksObtained?: number };
  examinationName?: string;
  [key: string]: unknown;
}

export default function ResultsScreen() {
  const { selectedChildId } = useAuth();
  const q = useStudentQuery();
  const state = useFetch(
    () => apiRequest<ResultsPayload | ResultItem[]>(`/me/results${q}`),
    [q, selectedChildId],
  );

  const payload = state.data;
  const results: ResultItem[] = Array.isArray(payload)
    ? payload
    : payload?.results ?? asList<ResultItem>(payload as never);
  const summary = !Array.isArray(payload) ? payload?.summary : undefined;

  const scored = results.filter((r) => typeof r.marksObtained === 'number');
  const obtained = summary?.marksObtained ?? scored.reduce((s, r) => s + (r.marksObtained ?? 0), 0);
  const maximum = summary?.totalMarks
    ?? scored.reduce((s, r) => s + (r.maxMarks ?? r.totalMarks ?? 0), 0);
  const percentage = summary?.percentage
    ?? (maximum > 0 ? Math.round((obtained / maximum) * 1000) / 10 : undefined);

  return (
    <Screen refreshing={state.refreshing} onRefresh={state.refresh}>
      <ChildSelector />
      {state.loading && !state.data ? <Loading label="Loading results…" /> : null}
      {state.error && !state.data ? <ErrorState message={state.error} onRetry={state.reload} /> : null}
      {state.data && results.length === 0 ? (
        <EmptyState title="No results yet" message="Exam results and the report card summary will appear here once published." />
      ) : null}
      {results.length > 0 ? (
        <Card>
          <Text style={shared.cardTitle}>Report card summary</Text>
          <Text style={shared.muted}>
            {[
              !Array.isArray(payload) ? payload?.examinationName : undefined,
              maximum > 0 ? `${obtained} / ${maximum}` : undefined,
              percentage !== undefined ? `${percentage}%` : undefined,
              summary?.grade ? `Grade ${summary.grade}` : undefined,
            ].filter(Boolean).join(' · ') || 'Summary pending'}
          </Text>
        </Card>
      ) : null}
      {results.map((r, i) => {
        const max = r.maxMarks ?? r.totalMarks;
        const pct = r.percentage
          ?? (typeof r.marksObtained === 'number' && max ? Math.round((r.marksObtained / max) * 1000) / 10 : undefined);
        return (
          <Card key={r.id ?? `result-${i}`}>
            <View style={shared.row}>
              <Text style={shared.cardTitle}>
                {r.subjectName ?? nameOf(r.subject) ?? 'Subject'}
              </Text>
              {r.grade ? <Badge label={`Grade ${r.grade}`} tone="good" /> : null}
            </View>
            <Text style={shared.muted}>
              {[
                typeof r.marksObtained === 'number' ? `${r.marksObtained}${max ? ` / ${max}` : ''}` : undefined,
                pct !== undefined ? `${pct}%` : undefined,
                r.examinationName ?? nameOf(r.examination),
              ].filter(Boolean).join(' · ') || 'Marks pending'}
            </Text>
            {r.remarks ? <Text style={shared.muted}>{r.remarks}</Text> : null}
          </Card>
        );
      })}
      <FreshnessNote fromCache={state.fromCache} lastUpdated={state.lastUpdated} />
    </Screen>
  );
}
