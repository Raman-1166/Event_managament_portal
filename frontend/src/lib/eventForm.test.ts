import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { makeEvent, NOW } from '../test/fixtures';
import {
  EMPTY_EVENT_FORM,
  formValuesFromEvent,
  serverFieldErrors,
  toCreateInput,
  toUpdateInput,
  validateEventForm,
  type EventFormValues,
} from './eventForm';

const TZ = 'Asia/Kolkata';

const valid: EventFormValues = {
  name: 'Bastar Folk Night',
  code: 'BFN-27',
  category: 'concert',
  venue: 'Rangmandir, Jagdalpur',
  date: '2027-03-20',
  time: '18:30',
  price: '499.50',
  capacity: '250',
  description: '  Dhol, mandar and the Gaur dance.  ',
  imageUrl: '',
  status: 'DRAFT',
};

describe('validateEventForm: a new event', () => {
  const check = (changes: Partial<EventFormValues>) =>
    validateEventForm({ ...valid, ...changes }, { now: NOW, timeZone: TZ });

  it('accepts a complete event', () => {
    expect(check({})).toEqual({});
  });

  it('requires the basics, with a message for each field', () => {
    expect(validateEventForm(EMPTY_EVENT_FORM, { now: NOW, timeZone: TZ })).toEqual({
      name: 'Enter the event name.',
      code: 'Enter an event code.',
      category: 'Choose a category.',
      venue: 'Enter the venue.',
      date: 'Enter the date.',
      time: 'Enter the start time.',
      price: 'Enter the ticket price (0 for a free event).',
      capacity: 'Enter the number of seats.',
    });
    expect(check({ name: '   ', venue: '\t' })).toMatchObject({
      name: 'Enter the event name.',
      venue: 'Enter the venue.',
    });
  });

  it('needs a start in the future (now is 10:00 IST)', () => {
    expect(check({ date: '2027-01-15', time: '09:59' }).date).toMatch(/must be in the future/i);
    expect(check({ date: '2027-01-15', time: '10:01' })).toEqual({});
  });

  it('rejects an impossible date or time', () => {
    expect(check({ date: '2027-02-30' }).date).toMatch(/valid date/i);
    expect(check({ time: '25:00' }).time).toMatch(/valid time/i);
  });

  it('takes the price in rupees: 0 is free, at most 2 decimals, within the backend limit', () => {
    expect(check({ price: '0' })).toEqual({});
    expect(check({ price: '1499' })).toEqual({});
    for (const price of ['-5', '12.345', '1,499', '₹500', 'abc']) {
      expect(check({ price }).price).toMatch(/amount in rupees/i);
    }
    expect(check({ price: '21474836.47' })).toEqual({});
    expect(check({ price: '21474836.48' }).price).toBe('The price can be at most ₹2,14,74,836.47.');
  });

  it('needs a whole number of seats from 1 to 10,00,000', () => {
    expect(check({ capacity: '1000000' })).toEqual({});
    for (const capacity of ['0', '12.5', '-3', '1000001', 'many']) {
      expect(check({ capacity }).capacity).toBe(
        'Enter a whole number of seats from 1 to 10,00,000.',
      );
    }
  });

  it('limits the description to 2,000 characters after trimming, like the backend', () => {
    expect(check({ description: `  ${'a'.repeat(2000)}  ` })).toEqual({});
    expect(check({ description: 'a'.repeat(2001) }).description).toBe(
      'Keep the description to 2,000 characters (it has 2,001).',
    );
  });

  it('only accepts an absolute https image URL', () => {
    expect(check({ imageUrl: 'https://cdn.example.com/poster.jpg' })).toEqual({});
    for (const imageUrl of ['http://cdn.example.com/p.jpg', 'javascript:alert(1)', 'poster.jpg']) {
      expect(check({ imageUrl }).imageUrl).toBe(
        'Use a full https:// link, like https://example.com/poster.jpg.',
      );
    }
    expect(check({ imageUrl: `https://cdn.example.com/${'a'.repeat(2048)}` }).imageUrl).toBe(
      'The image link can be at most 2,048 characters.',
    );
  });
});

describe('validateEventForm: editing', () => {
  // 200 seats, 120 left: 80 booked.
  const original = makeEvent({ totalSeats: 200, seatsAvailable: 120 });
  const values = formValuesFromEvent(original, TZ);

  it('accepts the saved event as it is', () => {
    expect(validateEventForm(values, { now: NOW, timeZone: TZ, original })).toEqual({});
  });

  it('does not let capacity drop below the seats already booked', () => {
    const check = (capacity: string) =>
      validateEventForm({ ...values, capacity }, { now: NOW, timeZone: TZ, original });
    expect(check('79').capacity).toBe('Capacity can’t be lower than the 80 seats already booked.');
    expect(check('80')).toEqual({});
  });

  it('checks the date only when it changes, and never for a completed event', () => {
    const past = makeEvent({ dateTime: '2027-01-10T14:00:00.000Z', status: 'PUBLISHED' });
    const pastValues = formValuesFromEvent(past, TZ);
    const check = (changes: Partial<EventFormValues>, event = past) =>
      validateEventForm({ ...pastValues, ...changes }, { now: NOW, timeZone: TZ, original: event });

    expect(check({ name: 'Renamed' })).toEqual({});
    expect(check({ time: '20:00' }).date).toMatch(/must be in the future/i);
    expect(check({ time: '20:00' }, { ...past, status: 'COMPLETED' })).toEqual({});
  });
});

describe('formValuesFromEvent', () => {
  it('shows a saved event in the form’s units: IST date and time, rupees, capacity', () => {
    const event = makeEvent({
      code: 'RJN-27',
      ticketPrice: 149_950,
      totalSeats: 200,
      dateTime: '2027-02-13T14:00:00.000Z',
      description: null,
      imageUrl: null,
      status: 'DRAFT',
    });
    expect(formValuesFromEvent(event, TZ)).toEqual({
      name: 'Raipur Jazz Night',
      code: 'RJN-27',
      category: 'concert',
      venue: 'Pandit Deendayal Upadhyay Auditorium, Raipur',
      date: '2027-02-13',
      time: '19:30',
      price: '1499.50',
      capacity: '200',
      description: '',
      imageUrl: '',
      status: 'DRAFT',
    });
    expect(formValuesFromEvent(makeEvent({ ticketPrice: 149_900 }), TZ).price).toBe('1499');
    expect(formValuesFromEvent(makeEvent({ ticketPrice: 5 }), TZ).price).toBe('0.05');
    expect(formValuesFromEvent(makeEvent({ ticketPrice: 0 }), TZ).price).toBe('0');
  });
});

describe('toCreateInput', () => {
  it('sends trimmed text, paise, a UTC instant, the capacity as seatsAvailable and null for blanks', () => {
    expect(toCreateInput(valid, TZ)).toEqual({
      code: 'BFN-27',
      name: 'Bastar Folk Night',
      venue: 'Rangmandir, Jagdalpur',
      category: 'concert',
      dateTime: '2027-03-20T13:00:00.000Z',
      ticketPrice: 49_950,
      seatsAvailable: 250,
      description: 'Dhol, mandar and the Gaur dance.',
      imageUrl: null,
      status: 'DRAFT',
    });
  });

  it('converts rupees to paise without floating-point drift', () => {
    expect(toCreateInput({ ...valid, price: '0.29' }, TZ).ticketPrice).toBe(29);
    expect(toCreateInput({ ...valid, price: '19.9' }, TZ).ticketPrice).toBe(1990);
    expect(toCreateInput({ ...valid, price: '21474836.47' }, TZ).ticketPrice).toBe(2_147_483_647);
  });
});

describe('toUpdateInput', () => {
  const original = makeEvent({
    code: 'RJN-27',
    ticketPrice: 149_900,
    totalSeats: 200,
    seatsAvailable: 120,
    description: 'Old text',
    dateTime: '2027-02-13T14:00:00.000Z',
  });
  const values = formValuesFromEvent(original, TZ);

  it('sends nothing when nothing changed', () => {
    expect(toUpdateInput(values, original, TZ)).toEqual({});
    expect(toUpdateInput({ ...values, name: `  ${values.name} ` }, original, TZ)).toEqual({});
  });

  it('sends only the fields that changed (capacity as totalSeats; cleared text as null)', () => {
    expect(
      toUpdateInput(
        {
          ...values,
          price: '1599',
          capacity: '250',
          time: '20:00',
          description: '   ',
          imageUrl: 'https://cdn.example.com/rjn.jpg',
        },
        original,
        TZ,
      ),
    ).toEqual({
      ticketPrice: 159_900,
      totalSeats: 250,
      dateTime: '2027-02-13T14:30:00.000Z',
      description: null,
      imageUrl: 'https://cdn.example.com/rjn.jpg',
    });
    expect(toUpdateInput({ ...values, code: 'RJN-28', category: 'theatre' }, original, TZ)).toEqual(
      { code: 'RJN-28', category: 'theatre' },
    );
  });
});

describe('serverFieldErrors', () => {
  it('puts the backend’s validation details on the matching form fields', () => {
    const error = new ApiError(400, 'VALIDATION_ERROR', 'Invalid request input', [
      { path: 'dateTime', message: 'Invalid date' },
      { path: 'ticketPrice', message: 'Number must be less than or equal to 2147483647' },
      { path: 'seatsAvailable', message: 'Number must be greater than or equal to 0' },
      { path: 'imageUrl', message: 'imageUrl must be an https:// URL' },
      { path: 'somethingElse', message: 'ignored' },
    ]);
    expect(serverFieldErrors(error)).toEqual({
      date: 'Invalid date',
      price: 'Number must be less than or equal to 2147483647',
      capacity: 'Number must be greater than or equal to 0',
      imageUrl: 'imageUrl must be an https:// URL',
    });
  });

  it('places the two 409 conflicts on their fields: a taken code and capacity below bookings', () => {
    expect(serverFieldErrors(new ApiError(409, 'CONFLICT', 'Event code already exists'))).toEqual({
      code: 'Event code already exists',
    });
    expect(
      serverFieldErrors(
        new ApiError(409, 'CONFLICT', 'Capacity cannot be lower than the 85 seats already booked'),
      ),
    ).toEqual({ capacity: 'Capacity cannot be lower than the 85 seats already booked' });
    expect(serverFieldErrors(new ApiError(400, 'BAD_REQUEST', 'Something else'))).toEqual({});
  });
});
