import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { BookingModal } from '../components/BookingModal';
import type { EventItem } from '../types/api';

const sampleEvent: EventItem = {
  id: 'evt-1',
  code: 'CONF-01',
  name: 'Tech Summit',
  venue: 'Metro Hall',
  category: 'conference',
  dateTime: '2027-02-10T18:00:00.000Z',
  ticketPrice: 2500,
  seatsAvailable: 3,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('BookingModal', () => {
  it('updates live total price with stepper and clamps at min 1 and max seatsAvailable', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(<BookingModal event={sampleEvent} onClose={onClose} onConfirm={onConfirm} />);

    const decBtn = screen.getByRole('button', { name: /decrease ticket count/i });
    const incBtn = screen.getByRole('button', { name: /increase ticket count/i });

    expect(decBtn).toBeDisabled();
    expect(screen.getByTestId('booking-total-price')).toHaveTextContent('$25.00');

    await user.click(incBtn);
    expect(screen.getByTestId('booking-total-price')).toHaveTextContent('$50.00');
    expect(decBtn).toBeEnabled();

    await user.click(incBtn);
    expect(screen.getByTestId('booking-total-price')).toHaveTextContent('$75.00');
    expect(incBtn).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(onConfirm).toHaveBeenCalledWith('evt-1', 3);
  });

  it('rejects 0, decimal, and over-capacity ticket counts and disables confirm', () => {
    const onConfirm = vi.fn();
    render(<BookingModal event={sampleEvent} onClose={vi.fn()} onConfirm={onConfirm} />);

    const input = screen.getByLabelText(/number of tickets/i);
    const confirmBtn = screen.getByRole('button', { name: /confirm booking/i });

    fireEvent.change(input, { target: { value: '0' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 1 ticket/i);
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(input, { target: { value: '1.5' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/whole number/i);
    expect(confirmBtn).toBeDisabled();

    fireEvent.change(input, { target: { value: '4' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/only 3 seats available/i);
    expect(confirmBtn).toBeDisabled();

    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('displays API error message if booking confirmation fails', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockRejectedValue({
      isAxiosError: true,
      response: {
        data: { error: { code: 'VALIDATION_ERROR', message: 'Not enough seats available' } },
      },
    });

    render(<BookingModal event={sampleEvent} onClose={vi.fn()} onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: /confirm booking/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Not enough seats available');
    });
  });
});
