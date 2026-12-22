import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { createEvent, updateEvent } from '../../api/adminEvents';
import { toApiError } from '../../api/errors';
import { EVENT_CATEGORIES, type CreatableEventStatus, type EventDto } from '../../api/types';
import { config } from '../../config';
import { adminEventPath } from '../../lib/adminEventQuery';
import { useClock } from '../../lib/clock';
import { seatsBooked } from '../../lib/eventAdmin';
import {
  EMPTY_EVENT_FORM,
  EVENT_FORM_FIELDS,
  formValuesFromEvent,
  serverFieldErrors,
  toCreateInput,
  toUpdateInput,
  validateEventForm,
  type EventFormErrors,
  type EventFormField,
  type EventFormValues,
} from '../../lib/eventForm';
import {
  grouped,
  MAX_CAPACITY,
  MAX_CODE_LENGTH,
  MAX_DESCRIPTION_LENGTH,
  MAX_NAME_LENGTH,
  MAX_VENUE_LENGTH,
} from '../../lib/eventLimits';
import { categoryLabel, pluralize, timeZoneLabel } from '../../lib/format';
import { noticeState } from '../../lib/useFlashNotice';
import { Alert } from '../ui/Alert';
import { Button, ButtonLink } from '../ui/Button';
import { SelectField } from '../ui/SelectField';
import { Spinner } from '../ui/Spinner';
import { TextAreaField } from '../ui/TextAreaField';
import { TextField } from '../ui/TextField';

const hasErrors = (errors: EventFormErrors) => Object.keys(errors).length > 0;

const VISIBILITY: { value: CreatableEventStatus; label: string; description: string }[] = [
  {
    value: 'DRAFT',
    label: 'Draft',
    description: 'Hidden from guests until you publish it. Check the details first.',
  },
  {
    value: 'PUBLISHED',
    label: 'Published',
    description: 'Listed for guests and open for booking straight away.',
  },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-card border border-line bg-surface p-5 sm:p-6">
      <h2 id={id} className="font-display text-xl font-semibold text-ink">
        {title}
      </h2>
      <div className="mt-4 space-y-5">{children}</div>
    </section>
  );
}

function capacityHint(original: EventDto | undefined): string {
  if (!original) return `How many tickets can be sold, up to ${grouped(MAX_CAPACITY)}.`;
  const booked = seatsBooked(original);
  if (booked === 0) return 'No seats are booked yet. Seats left change by the same amount.';
  return `${pluralize(booked, 'seat')} ${booked === 1 ? 'is' : 'are'} booked, so capacity can’t go below ${grouped(booked)}. Seats left change by the same amount.`;
}

/** Create (no `original`) or edit an event. Checks everything the backend checks, then sends it. */
export function EventForm({ original }: { original?: EventDto }) {
  const navigate = useNavigate();
  const clock = useClock();
  const timeZone = config.eventTimeZone;
  const [values, setValues] = useState<EventFormValues>(() =>
    original ? formValuesFromEvent(original, timeZone) : EMPTY_EVENT_FORM,
  );
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const visibilityName = useId();
  const descriptionIds = useId();

  // One ref per field (react-hooks/refs): the first field with an error gets focus.
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const categoryRef = useRef<HTMLSelectElement>(null);
  const venueRef = useRef<HTMLInputElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const capacityRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const imageUrlRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLInputElement>(null);

  function focusFirstError(found: EventFormErrors) {
    const refs: Record<EventFormField, { current: HTMLElement | null }> = {
      name: nameRef,
      code: codeRef,
      category: categoryRef,
      venue: venueRef,
      date: dateRef,
      time: timeRef,
      price: priceRef,
      capacity: capacityRef,
      description: descriptionRef,
      imageUrl: imageUrlRef,
      status: statusRef,
    };
    const first = EVENT_FORM_FIELDS.find((field) => found[field]);
    if (first) refs[first].current?.focus();
  }

  const set = (field: EventFormField) => (e: { target: { value: string } }) => {
    const { value } = e.target;
    setValues((current) => ({ ...current, [field]: value }));
    // An edited field loses its old message; the next submit checks it again.
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current) return; // a double click sends one request
    setFormError(null);
    setInfo(null);
    const found = validateEventForm(values, { now: clock.now(), timeZone, original });
    setErrors(found);
    if (hasErrors(found)) {
      focusFirstError(found);
      return;
    }
    const changes = original ? toUpdateInput(values, original, timeZone) : null;
    if (changes && Object.keys(changes).length === 0) {
      setInfo('Nothing to save: you haven’t changed anything.');
      return;
    }

    submitting.current = true;
    setPending(true);
    try {
      if (original && changes) {
        await updateEvent(original.id, changes);
        navigate(adminEventPath(original.id), { state: noticeState('Changes saved.') });
      } else {
        const created = await createEvent(toCreateInput(values, timeZone));
        navigate(adminEventPath(created.id), {
          state: noticeState(
            created.status === 'DRAFT'
              ? `“${created.name}” was created as a draft. Publish it when you’re ready.`
              : `“${created.name}” is published and open for booking.`,
          ),
        });
      }
    } catch (error) {
      const apiError = toApiError(error);
      const fromServer = serverFieldErrors(apiError);
      if (hasErrors(fromServer)) {
        setErrors(fromServer);
        focusFirstError(fromServer);
      } else {
        setFormError(apiError.message);
      }
      submitting.current = false;
      setPending(false);
    }
  }

  const descriptionLength = values.description.trim().length;
  const zone = timeZoneLabel();

  return (
    <form noValidate onSubmit={handleSubmit} className="mt-8 space-y-6">
      {formError ? (
        <Alert tone="error" title={original ? 'Changes not saved' : 'Event not created'}>
          {formError}
        </Alert>
      ) : null}

      <Section title="Basics">
        <TextField
          ref={nameRef}
          label="Event name"
          value={values.name}
          onChange={set('name')}
          error={errors.name}
          maxLength={MAX_NAME_LENGTH}
          autoComplete="off"
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            ref={codeRef}
            label="Event code"
            hint="A short unique ID, like RJN-27."
            value={values.code}
            onChange={set('code')}
            error={errors.code}
            maxLength={MAX_CODE_LENGTH}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
          <SelectField
            ref={categoryRef}
            label="Category"
            value={values.category}
            onChange={set('category')}
            error={errors.category}
          >
            <option value="" disabled>
              Choose a category
            </option>
            {EVENT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {categoryLabel(category)}
              </option>
            ))}
          </SelectField>
        </div>
        <TextField
          ref={venueRef}
          label="Venue"
          hint="Name and city, like Rangmandir, Jagdalpur."
          value={values.venue}
          onChange={set('venue')}
          error={errors.venue}
          maxLength={MAX_VENUE_LENGTH}
          autoComplete="off"
        />
      </Section>

      <Section title="Date and time">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            ref={dateRef}
            type="date"
            label="Date"
            value={values.date}
            onChange={set('date')}
            error={errors.date}
          />
          <TextField
            ref={timeRef}
            type="time"
            label={`Start time (${zone})`}
            hint={`Venue time: ${zone}, whatever your device’s time zone.`}
            value={values.time}
            onChange={set('time')}
            error={errors.time}
          />
        </div>
      </Section>

      <Section title="Tickets">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            ref={priceRef}
            label="Ticket price (₹)"
            hint="In rupees, like 499 or 499.50. Use 0 for a free event."
            inputMode="decimal"
            autoComplete="off"
            value={values.price}
            onChange={set('price')}
            error={errors.price}
          />
          <TextField
            ref={capacityRef}
            label="Capacity (seats)"
            hint={capacityHint(original)}
            inputMode="numeric"
            autoComplete="off"
            value={values.capacity}
            onChange={set('capacity')}
            error={errors.capacity}
          />
        </div>
      </Section>

      <Section title="Details">
        <TextAreaField
          ref={descriptionRef}
          label="Description"
          hint={`Optional. Plain text: leave a blank line between paragraphs. ${grouped(descriptionLength)} / ${grouped(MAX_DESCRIPTION_LENGTH)} characters.`}
          rows={6}
          value={values.description}
          onChange={set('description')}
          error={errors.description}
        />
        <TextField
          ref={imageUrlRef}
          type="url"
          inputMode="url"
          label="Image URL"
          hint="Optional. A full https:// link to a poster image. Without one, a generated poster is shown."
          autoComplete="off"
          spellCheck={false}
          value={values.imageUrl}
          onChange={set('imageUrl')}
          error={errors.imageUrl}
        />
      </Section>

      {!original ? (
        <Section title="Visibility">
          <div role="radiogroup" aria-label="Visibility" className="grid gap-3 sm:grid-cols-2">
            {VISIBILITY.map((option, index) => {
              const descriptionId = `${descriptionIds}-${option.value}`;
              return (
                <div
                  key={option.value}
                  className="relative rounded-control border border-line-strong p-4 transition-colors has-[:checked]:border-ink has-[:checked]:bg-sunken has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
                >
                  {/* The label stretches over the card, so the whole card selects the option. */}
                  <label className="flex cursor-pointer items-center gap-2.5 font-semibold text-ink after:absolute after:inset-0">
                    <input
                      ref={index === 0 ? statusRef : undefined}
                      type="radio"
                      name={visibilityName}
                      value={option.value}
                      checked={values.status === option.value}
                      onChange={set('status')}
                      aria-describedby={descriptionId}
                      className="size-4 accent-ink"
                    />
                    {option.label}
                  </label>
                  <p id={descriptionId} className="mt-1.5 pl-6.5 text-sm text-muted">
                    {option.description}
                  </p>
                </div>
              );
            })}
          </div>
          {errors.status ? (
            <p className="text-sm font-medium text-danger">{errors.status}</p>
          ) : null}
        </Section>
      ) : null}

      {/* Always present, so the message is announced when it appears. */}
      <div role="status">{info ? <Alert live={false}>{info}</Alert> : null}</div>

      <div className="flex flex-col-reverse gap-3 border-t border-line pt-6 sm:flex-row sm:items-center sm:justify-end">
        <ButtonLink to={original ? adminEventPath(original.id) : '/admin'} variant="ghost">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={pending} className="min-w-40">
          {pending ? (
            <>
              <Spinner />
              {original ? 'Saving…' : 'Creating…'}
            </>
          ) : original ? (
            'Save changes'
          ) : (
            'Create event'
          )}
        </Button>
      </div>
    </form>
  );
}
