'use client';

import * as React from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { type DateClickArg } from '@fullcalendar/interaction';
import type { EventClickArg, EventInput } from '@fullcalendar/core';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Field, FormError, fieldProps } from '@/components/forms/field';
import { useServerForm } from '@/components/forms/use-server-form';
import { useActionRunner } from '@/components/forms/use-action';
import { eventSchema } from '@/lib/validations/domain';
import {
  createPlannerEventAction,
  deletePlannerEventAction,
  updatePlannerEventAction,
} from '@/features/planner/actions';
import { EVENT_CATEGORY_LABELS } from '@/features/planner/labels';

export interface PlannerEventView {
  id: string;
  title: string;
  description: string;
  /** Wall-clock start/end in the user's timezone, as "YYYY-MM-DDTHH:MM". */
  startLocal: string;
  endLocal: string;
  allDay: boolean;
  category: string;
  visibility: 'private' | 'class' | 'school';
  classId: string | null;
  reminder: 'none' | '15' | '60' | '1440';
  mine: boolean;
}

export interface ClassOption {
  id: string;
  name: string;
}

interface Props {
  events: PlannerEventView[];
  classes: ClassOption[];
  canSchoolEvents: boolean;
  canClassEvents: boolean;
}

type Draft =
  | { mode: 'create'; date: string; startTime: string; endTime: string }
  | { mode: 'edit'; event: PlannerEventView };

export function PlannerCalendar({ events, classes, canSchoolEvents, canClassEvents }: Props) {
  const [draft, setDraft] = React.useState<Draft | null>(null);

  const calendarEvents: EventInput[] = events.map((e) => ({
    id: e.id,
    title: e.title,
    start: e.allDay ? e.startLocal.slice(0, 10) : e.startLocal,
    end: e.allDay ? undefined : e.endLocal,
    allDay: e.allDay,
    classNames: [`cat-${e.category}`],
  }));

  const onDateClick = (arg: DateClickArg) => {
    const date = arg.dateStr.slice(0, 10);
    const time = arg.dateStr.length > 10 ? arg.dateStr.slice(11, 16) : '09:00';
    const end = addHour(time);
    setDraft({ mode: 'create', date, startTime: time, endTime: end });
  };

  const onEventClick = (arg: EventClickArg) => {
    const found = events.find((e) => e.id === arg.event.id);
    if (found) setDraft({ mode: 'edit', event: found });
  };

  return (
    <div className="grid gap-6">
      <div className="planner-calendar bg-card rounded-xl border p-3" aria-label="Planner calendar">
        <FullCalendar
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          headerToolbar={{
            left: 'prev,next today',
            center: 'title',
            right: 'dayGridMonth,timeGridWeek',
          }}
          events={calendarEvents}
          dateClick={onDateClick}
          eventClick={onEventClick}
          height="auto"
          nowIndicator
          firstDay={1}
          eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
        />
      </div>

      <section aria-labelledby="upcoming-heading" className="grid gap-3">
        <h2 id="upcoming-heading" className="text-base font-semibold">
          Upcoming events
        </h2>
        {events.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No events yet. Select a day on the calendar to add one.
          </p>
        ) : (
          <ul className="grid gap-2">
            {events.slice(0, 20).map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => setDraft({ mode: 'edit', event: e })}
                  className="hover:bg-accent flex w-full items-center justify-between rounded-lg border p-3 text-left text-sm"
                >
                  <span className="font-medium">{e.title}</span>
                  <span className="text-muted-foreground">
                    {e.allDay ? e.startLocal.slice(0, 10) : e.startLocal.replace('T', ' ')} ·{' '}
                    {EVENT_CATEGORY_LABELS[e.category] ?? e.category}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {draft && (
        <EventDialog
          key={draft.mode === 'create' ? `new-${draft.date}-${draft.startTime}` : draft.event.id}
          draft={draft}
          classes={classes}
          canSchoolEvents={canSchoolEvents}
          canClassEvents={canClassEvents}
          onClose={() => setDraft(null)}
        />
      )}
    </div>
  );
}

function addHour(time: string) {
  const [h, m] = time.split(':').map(Number);
  const nh = Math.min(23, (h ?? 9) + 1);
  return `${String(nh).padStart(2, '0')}:${String(m ?? 0).padStart(2, '0')}`;
}

type FormValues = {
  title: string;
  description: string;
  date: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  category: 'class' | 'assignment' | 'exam' | 'study' | 'school_event' | 'reminder' | 'milestone';
  visibility: 'private' | 'class' | 'school';
  classId: string;
  reminder: 'none' | '15' | '60' | '1440';
};

function EventDialog({
  draft,
  classes,
  canSchoolEvents,
  canClassEvents,
  onClose,
}: {
  draft: Draft;
  classes: ClassOption[];
  canSchoolEvents: boolean;
  canClassEvents: boolean;
  onClose: () => void;
}) {
  const editing = draft.mode === 'edit';
  const e = editing ? draft.event : null;
  const defaults: FormValues = e
    ? {
        title: e.title,
        description: e.description,
        date: e.startLocal.slice(0, 10),
        startTime: e.allDay ? '09:00' : e.startLocal.slice(11, 16),
        endTime: e.allDay ? '10:00' : e.endLocal.slice(11, 16),
        allDay: e.allDay,
        category: e.category as FormValues['category'],
        visibility: e.visibility,
        classId: e.classId ?? '',
        reminder: e.reminder,
      }
    : {
        title: '',
        description: '',
        date: draft.mode === 'create' ? draft.date : '',
        startTime: draft.mode === 'create' ? draft.startTime : '09:00',
        endTime: draft.mode === 'create' ? draft.endTime : '10:00',
        allDay: false,
        category: 'reminder',
        visibility: 'private',
        classId: '',
        reminder: 'none',
      };

  const { form, onSubmit, pending, formError } = useServerForm({
    schema: eventSchema,
    defaultValues: defaults,
    action: (values) =>
      e ? updatePlannerEventAction(e.id, values) : createPlannerEventAction(values),
    successMessage: e ? 'Event saved' : 'Event added',
    onSuccess: onClose,
  });
  const {
    register,
    watch,
    formState: { errors },
  } = form;
  const allDay = watch('allDay');
  const visibility = watch('visibility');
  const readOnly = !!e && !e.mine;
  const { run, pending: deleting } = useActionRunner();
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{e ? (readOnly ? 'Event details' : 'Edit event') : 'New event'}</DialogTitle>
          <DialogDescription>
            {readOnly
              ? 'Created by someone else. You can view it but not change it.'
              : 'Times use your profile time zone.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={onSubmit}
          noValidate
          className="grid gap-4 sm:grid-cols-2"
          aria-label="Event"
        >
          <FormError message={formError} className="sm:col-span-2" />
          <Field
            label="Title"
            htmlFor="ev-title"
            error={errors.title?.message}
            className="sm:col-span-2"
          >
            <Input
              disabled={readOnly}
              {...fieldProps('ev-title', errors.title?.message)}
              {...register('title')}
            />
          </Field>
          <Field label="Date" htmlFor="ev-date" error={errors.date?.message}>
            <Input
              type="date"
              disabled={readOnly}
              {...fieldProps('ev-date', errors.date?.message)}
              {...register('date')}
            />
          </Field>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <Checkbox disabled={readOnly} {...register('allDay')} />
            All day
          </label>
          {!allDay && (
            <>
              <Field label="Start" htmlFor="ev-start" error={errors.startTime?.message}>
                <Input
                  type="time"
                  disabled={readOnly}
                  {...fieldProps('ev-start', errors.startTime?.message)}
                  {...register('startTime')}
                />
              </Field>
              <Field label="End" htmlFor="ev-end" error={errors.endTime?.message}>
                <Input
                  type="time"
                  disabled={readOnly}
                  {...fieldProps('ev-end', errors.endTime?.message)}
                  {...register('endTime')}
                />
              </Field>
            </>
          )}
          <Field label="Type" htmlFor="ev-category" error={errors.category?.message}>
            <Select
              disabled={readOnly}
              {...fieldProps('ev-category', errors.category?.message)}
              {...register('category')}
            >
              {Object.entries(EVENT_CATEGORY_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reminder" htmlFor="ev-reminder" error={errors.reminder?.message}>
            <Select
              disabled={readOnly}
              {...fieldProps('ev-reminder', errors.reminder?.message)}
              {...register('reminder')}
            >
              <option value="none">No reminder</option>
              <option value="15">15 minutes before</option>
              <option value="60">1 hour before</option>
              <option value="1440">1 day before</option>
            </Select>
          </Field>
          <Field label="Who can see it" htmlFor="ev-visibility" error={errors.visibility?.message}>
            <Select
              disabled={readOnly}
              {...fieldProps('ev-visibility', errors.visibility?.message)}
              {...register('visibility')}
            >
              <option value="private">Only me</option>
              {canClassEvents && <option value="class">Students and staff in one class</option>}
              {canSchoolEvents && <option value="school">Everyone in the school</option>}
            </Select>
          </Field>
          {visibility === 'class' && (
            <Field label="Class" htmlFor="ev-class" error={errors.classId?.message}>
              <Select
                disabled={readOnly}
                {...fieldProps('ev-class', errors.classId?.message)}
                {...register('classId')}
              >
                <option value="">Choose a class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field
            label="Notes"
            htmlFor="ev-desc"
            error={errors.description?.message}
            className="sm:col-span-2"
          >
            <Textarea
              rows={3}
              disabled={readOnly}
              {...fieldProps('ev-desc', errors.description?.message)}
              {...register('description')}
            />
          </Field>
          {!readOnly && (
            <DialogFooter className="sm:col-span-2">
              {e && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive mr-auto"
                  onClick={() => setConfirmDelete(true)}
                  disabled={deleting}
                >
                  <Trash2 /> Delete
                </Button>
              )}
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={pending}>
                {e ? 'Save changes' : 'Add event'}
              </Button>
            </DialogFooter>
          )}
        </form>
        {e && (
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            title={`Delete “${e.title}”?`}
            description="The event and its reminder are removed. This cannot be undone."
            confirmLabel="Delete event"
            destructive
            loading={deleting}
            onConfirm={() =>
              run(() => deletePlannerEventAction(e.id), {
                success: 'Event deleted',
                onSuccess: () => {
                  setConfirmDelete(false);
                  onClose();
                },
              })
            }
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
