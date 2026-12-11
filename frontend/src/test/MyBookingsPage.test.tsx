import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { bookingsApi } from '../api/bookingsApi';
import { BookingCard } from '../components/BookingCard';
import { ToastProvider } from '../context/ToastContext';
import { MyBookingsPage } from '../pages/MyBookingsPage';
import type { BookingWithEvent } from '../types/api';

vi.mock('../api/bookingsApi', () => ({
  bookingsApi: {
    listMine: vi.fn(),
    cancel: vi.fn(),
  },
}));

const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');

function makeBooking(overrides: Partial<BookingWithEvent> = {}): BookingWithEvent {
  return {
    id: 'bk-1',
    userId: 'u1',
    eventId: 'evt-1',
    tickets: 2,
    totalPrice: 6000,
    bookedAt: '2026-12-10T10:00:00.000Z',
    status: 'CONFIRMED',
    cancelledAt: null,
    event: {
      id: 'evt-1',
      code: 'EVT-1',
      name: 'Future Symphony',
      venue: 'Royal Hall',
      category: 'concert',
      dateTime: '2027-03-01T19:00:00.000Z',
      ticketPrice: 3000,
    },
    ...overrides,
  };
}

describe('Cancel button visibility & MyBookingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows Cancel button ONLY for CONFIRMED bookings of future events', () => {
    const onCancel = vi.fn();

    const { rerender } = render(
      <BookingCard booking={makeBooking()} onRequestCancel={onCancel} now={FIXED_NOW} />,
    );
    expect(screen.getByRole('button', { name: /cancel/i })).toBeInTheDocument();

    rerender(
      <BookingCard
        booking={makeBooking({ status: 'CANCELLED', cancelledAt: '2026-12-12T10:00:00.000Z' })}
        onRequestCancel={onCancel}
        now={FIXED_NOW}
      />,
    );
    expect(screen.queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument();

    rerender(
      <BookingCard
        booking={makeBooking({
          status: 'CONFIRMED',
          event: {
            ...makeBooking().event,
            dateTime: '2026-12-01T19:00:00.000Z',
          },
        })}
        onRequestCancel={onCancel}
        now={FIXED_NOW}
      />,
    );
    expect(screen.queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument();
  });

  it('opens confirm dialog on Cancel click and updates status after confirming', async () => {
    const user = userEvent.setup();
    const futureBooking = makeBooking();
    const cancelledBooking = makeBooking({
      status: 'CANCELLED',
      cancelledAt: '2026-12-15T12:00:00.000Z',
    });

    vi.mocked(bookingsApi.listMine).mockResolvedValue([futureBooking]);
    vi.mocked(bookingsApi.cancel).mockResolvedValue(cancelledBooking);

    render(
      <MemoryRouter>
        <ToastProvider>
          <MyBookingsPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Future Symphony')).toBeInTheDocument();
    });
    expect(screen.getByText('$60.00')).toBeInTheDocument();
    expect(screen.getByText('CONFIRMED')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /cancel/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/cancel booking\?/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /yes, cancel booking/i }));

    await waitFor(() => {
      expect(bookingsApi.cancel).toHaveBeenCalledWith('bk-1');
    });
    await waitFor(() => {
      expect(screen.getByText('CANCELLED')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /^cancel$/i })).not.toBeInTheDocument();
  });
});
