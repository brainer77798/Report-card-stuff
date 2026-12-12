'use client';

import * as React from 'react';
import { CheckCheck, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useActionRunner } from '@/components/forms/use-action';
import { saveAttendanceAction } from '@/features/attendance/actions';
import { cn } from '@/lib/utils';

type Status = 'present' | 'absent' | 'late' | 'excused';

const STATUS_OPTIONS: { value: Status; label: string; tone: string }[] = [
  {
    value: 'present',
    label: 'Present',
    tone: 'data-[pressed=true]:bg-success data-[pressed=true]:text-success-foreground',
  },
  {
    value: 'late',
    label: 'Late',
    tone: 'data-[pressed=true]:bg-warning data-[pressed=true]:text-warning-foreground',
  },
  {
    value: 'absent',
    label: 'Absent',
    tone: 'data-[pressed=true]:bg-destructive data-[pressed=true]:text-destructive-foreground',
  },
  {
    value: 'excused',
    label: 'Excused',
    tone: 'data-[pressed=true]:bg-secondary data-[pressed=true]:text-secondary-foreground',
  },
];

export interface RegisterStudent {
  id: string;
  name: string;
  number: string | null;
  recorded: boolean;
  status: Status;
  note: string;
}

export function AttendanceForm({
  classId,
  date,
  students,
}: {
  classId: string;
  date: string;
  students: RegisterStudent[];
}) {
  const [rows, setRows] = React.useState(() => students.map((s) => ({ ...s })));
  const [dirty, setDirty] = React.useState(false);
  const { run, pending } = useActionRunner();

  const counts = React.useMemo(() => {
    const c: Record<Status, number> = { present: 0, late: 0, absent: 0, excused: 0 };
    for (const r of rows) c[r.status] += 1;
    return c;
  }, [rows]);

  const update = (id: string, patch: Partial<RegisterStudent>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setDirty(true);
  };

  const save = () =>
    run(
      () =>
        saveAttendanceAction({
          classId,
          date,
          records: rows.map((r) => ({ studentId: r.id, status: r.status, note: r.note })),
        }),
      {
        success: 'Register saved',
        onSuccess: () => setDirty(false),
      },
    );

  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No active students are enrolled in this class.
      </p>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-sm" aria-live="polite">
          {counts.present} present · {counts.late} late · {counts.absent} absent · {counts.excused}{' '}
          excused
          {dirty && <span className="text-warning ml-2 font-medium">Unsaved changes</span>}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setRows((prev) => prev.map((r) => ({ ...r, status: 'present' })));
              setDirty(true);
            }}
          >
            <CheckCheck /> Mark all present
          </Button>
          <Button size="sm" onClick={save} loading={pending}>
            <Save /> Save register
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <caption className="sr-only">Attendance register for {date}</caption>
          <thead className="bg-muted text-left text-xs">
            <tr>
              <th scope="col" className="px-3 py-2 font-semibold">
                Student
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Status
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Note
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t">
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  <span className="block">{r.name}</span>
                  {r.number && (
                    <span className="text-muted-foreground block text-xs font-normal">
                      {r.number}
                    </span>
                  )}
                  {!r.recorded && (
                    <span className="text-muted-foreground block text-xs font-normal">
                      Not yet recorded
                    </span>
                  )}
                </th>
                <td className="px-3 py-2">
                  <div
                    className="bg-muted inline-flex flex-wrap gap-1 rounded-lg p-1"
                    role="group"
                    aria-label={`Status for ${r.name}`}
                  >
                    {STATUS_OPTIONS.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        data-pressed={r.status === o.value}
                        aria-pressed={r.status === o.value}
                        onClick={() => update(r.id, { status: o.value })}
                        className={cn(
                          'focus-visible:ring-ring h-7 rounded-md px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2',
                          'hover:bg-card data-[pressed=false]:text-muted-foreground',
                          o.tone,
                        )}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </td>
                <td className="px-3 py-2">
                  <label className="sr-only" htmlFor={`note-${r.id}`}>
                    Note for {r.name}
                  </label>
                  <Input
                    id={`note-${r.id}`}
                    className="h-8 min-w-[180px]"
                    maxLength={500}
                    placeholder="Optional"
                    value={r.note}
                    onChange={(e) => update(r.id, { note: e.target.value })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
