'use client';

import * as React from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Field } from '@/components/forms/field';

type Kind =
  | 'report_card'
  | 'class_report'
  | 'subject_report'
  | 'grade_report'
  | 'attendance_report'
  | 'term_summary';

const KIND_LABELS: Record<Kind, string> = {
  report_card: 'Report card (one student)',
  grade_report: 'Grade report (one subject and term)',
  class_report: 'Class report (roster and attendance)',
  attendance_report: 'Attendance report (one class, last 30 days)',
  subject_report: 'Subject report (assignment results)',
  term_summary: 'Term summary (all subjects)',
};

export interface Option {
  id: string;
  label: string;
}

export function ReportForm({
  staff,
  classSubjects,
  classes,
  terms,
  students,
}: {
  staff: boolean;
  classSubjects: Option[];
  classes: Option[];
  terms: Option[];
  students: Option[];
}) {
  const kinds: Kind[] = staff ? (Object.keys(KIND_LABELS) as Kind[]) : ['report_card'];
  const [kind, setKind] = React.useState<Kind>('report_card');
  const [format, setFormat] = React.useState<'pdf' | 'csv' | 'xlsx'>('pdf');
  const [classSubjectId, setClassSubjectId] = React.useState('');
  const [classId, setClassId] = React.useState('');
  const [termId, setTermId] = React.useState('');
  const [studentId, setStudentId] = React.useState(students[0]?.id ?? '');
  const [busy, setBusy] = React.useState(false);

  const needs = {
    classSubject: kind === 'grade_report' || kind === 'subject_report',
    class: kind === 'class_report' || kind === 'attendance_report',
    term: kind === 'grade_report' || kind === 'term_summary',
    student: kind === 'report_card',
  };

  const generate = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          format,
          classSubjectId: needs.classSubject ? classSubjectId : '',
          classId: needs.class ? classId : '',
          termId: needs.term ? termId : '',
          studentId: needs.student ? studentId : '',
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(body?.error ?? 'The report could not be created.');
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? `report.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success('Report downloaded');
    } catch {
      toast.error('We could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const missing =
    (needs.classSubject && !classSubjectId) ||
    (needs.class && !classId) ||
    (needs.term && !termId) ||
    (needs.student && !studentId);

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      aria-label="Generate a report"
      onSubmit={(e) => {
        e.preventDefault();
        if (!missing) void generate();
      }}
    >
      <Field label="Report" htmlFor="kind" className="sm:col-span-2">
        <Select id="kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {KIND_LABELS[k]}
            </option>
          ))}
        </Select>
      </Field>
      {needs.classSubject && (
        <Field label="Class and subject" htmlFor="rep-cs">
          <Select
            id="rep-cs"
            value={classSubjectId}
            onChange={(e) => setClassSubjectId(e.target.value)}
          >
            <option value="">Choose…</option>
            {classSubjects.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {needs.class && (
        <Field label="Class" htmlFor="rep-class">
          <Select id="rep-class" value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">Choose…</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {needs.term && (
        <Field label="Term" htmlFor="rep-term">
          <Select id="rep-term" value={termId} onChange={(e) => setTermId(e.target.value)}>
            <option value="">Choose…</option>
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {needs.student && (
        <Field label="Student" htmlFor="rep-student">
          <Select id="rep-student" value={studentId} onChange={(e) => setStudentId(e.target.value)}>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Format" htmlFor="rep-format">
        <Select
          id="rep-format"
          value={format}
          onChange={(e) => setFormat(e.target.value as 'pdf' | 'csv' | 'xlsx')}
        >
          <option value="pdf">PDF (for printing)</option>
          <option value="xlsx">Excel (XLSX)</option>
          <option value="csv">CSV (plain text)</option>
        </Select>
      </Field>
      <div className="flex items-end justify-end sm:col-span-2">
        <Button type="submit" loading={busy} disabled={missing}>
          <Download /> Generate and download
        </Button>
      </div>
    </form>
  );
}
