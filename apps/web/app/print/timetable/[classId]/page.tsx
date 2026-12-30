'use client';
import { useParams } from 'next/navigation';
import { PrintShell, Row, usePrintData } from '@/components/PrintShell';
import { formatValue } from '@/components/ui';
import { api } from '@/lib/api';

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

function entryLabel(entry: Row): string {
  const subject = (entry.subject as Row)?.name ?? entry.subjectName;
  const teacher = entry.teacher as Row | undefined;
  const teacherName = teacher
    ? [teacher.firstName, teacher.lastName].filter(Boolean).join(' ')
    : '';
  return [subject, teacherName, entry.roomNumber ? `Room ${String(entry.roomNumber)}` : '']
    .filter((v) => typeof v === 'string' && v)
    .join(' · ') || formatValue(entry.subjectId);
}

export default function PrintTimetablePage() {
  const { classId } = useParams<{ classId: string }>();
  const { data, school, loading, error, retry } = usePrintData(async () => {
    let cls: Row | null = null;
    try { cls = await api.getOne('classes', classId); } catch { cls = null; }
    let entries: Row[] = [];
    // Entries may be reachable directly by class or through the class timetable.
    try {
      const res = await api.list('timetable-entries', { classId, pageSize: 100 });
      entries = res.data ?? [];
    } catch { entries = []; }
    if (entries.length === 0) {
      try {
        const tables = await api.list('timetables', { classId, pageSize: 5 });
        for (const table of tables.data ?? []) {
          const res = await api.list('timetable-entries', { timetableId: String(table.id), pageSize: 100 });
          entries = [...entries, ...(res.data ?? [])];
        }
      } catch { /* keep empty */ }
    }
    // Resolve subject names when only ids are present.
    const subjectIds = Array.from(new Set(entries.map((e) => e.subjectId).filter(Boolean).map(String)));
    if (subjectIds.length > 0 && entries.some((e) => !e.subject)) {
      try {
        const subjects = await api.list('subjects', { pageSize: 100 });
        const map = new Map((subjects.data ?? []).map((s) => [String(s.id), s]));
        entries = entries.map((e) => ({ ...e, subject: e.subject ?? map.get(String(e.subjectId)) }));
      } catch { /* ids will be shown */ }
    }
    return { cls, entries };
  }, [classId]);

  const entries = data?.entries ?? [];
  const slots = Array.from(
    new Set(entries.map((e) => `${String(e.startTime ?? '')}–${String(e.endTime ?? '')}`)),
  ).sort();
  const byDaySlot = new Map<string, Row>();
  for (const e of entries) {
    byDaySlot.set(`${String(e.dayOfWeek)}|${String(e.startTime ?? '')}–${String(e.endTime ?? '')}`, e);
  }
  const activeDays = DAYS.filter((d) => entries.some((e) => String(e.dayOfWeek) === d));

  return (
    <PrintShell
      title={`Class Timetable${data?.cls?.name ? ` — ${String(data.cls.name)}` : ''}`}
      school={school}
      loading={loading}
      error={error}
      onRetry={retry}
    >
      {data && (
        entries.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No timetable entries found for this class. Create a timetable and entries first.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b-2 border-slate-300">
                  <th className="py-2 pr-2">Time</th>
                  {activeDays.map((d) => (
                    <th key={d} className="py-2 pr-2 capitalize">{d.toLowerCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slots.map((slot) => (
                  <tr key={slot} className="border-b border-slate-200 align-top">
                    <td className="whitespace-nowrap py-2 pr-2 font-medium">{slot}</td>
                    {activeDays.map((day) => {
                      const entry = byDaySlot.get(`${day}|${slot}`);
                      return (
                        <td key={day} className="py-2 pr-2">
                          {entry ? entryLabel(entry) : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </PrintShell>
  );
}
