import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { EventCard } from '../components/EventCard';
import type { EventItem } from '../types/api';

const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');

function makeEvent(overrides: Partial<EventItem> = {}): EventItem {
  return {
    id: 'evt-1',
    code: 'JAZZ-01',
    name: 'Midnight Jazz Gala',
    venue: 'Blue Note Arena',
    category: 'concert',
    dateTime: '2027-01-20T19:30:00.000Z',
    ticketPrice: 4500,
    seatsAvailable: 25,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('EventCard', () => {
  it('renders event metadata and enabled Book button for an upcoming event with seats', async () => {
    const user = userEvent.setup();
    const onBook = vi.fn();
    const event = makeEvent();

    render(<EventCard event={event} onBook={onBook} now={FIXED_NOW} />);

    expect(screen.getByText('Midnight Jazz Gala')).toBeInTheDocument();
    expect(screen.getByText('Blue Note Arena')).toBeInTheDocument();
    expect(screen.getByText('concert')).toBeInTheDocument();
    expect(screen.getByText('$45.00')).toBeInTheDocument();
    expect(screen.getByText('25 seats left')).toBeInTheDocument();

    const bookBtn = screen.getByRole('button', { name: /book midnight jazz gala/i });
    expect(bookBtn).toBeEnabled();
    expect(screen.queryByTestId('book-disabled-reason')).not.toBeInTheDocument();

    await user.click(bookBtn);
    expect(onBook).toHaveBeenCalledWith(event);
  });

  it('disables Book button with "Sold out" reason when seatsAvailable is 0', () => {
    const onBook = vi.fn();
    render(<EventCard event={makeEvent({ seatsAvailable: 0 })} onBook={onBook} now={FIXED_NOW} />);

    const bookBtn = screen.getByRole('button', { name: /book midnight jazz gala/i });
    expect(bookBtn).toBeDisabled();
    expect(screen.getByTestId('book-disabled-reason')).toHaveTextContent('Sold out');
  });

  it('disables Book button with "Started" reason when event dateTime <= now', () => {
    const onBook = vi.fn();
    render(
      <EventCard
        event={makeEvent({ dateTime: '2026-12-15T12:00:00.000Z', seatsAvailable: 50 })}
        onBook={onBook}
        now={FIXED_NOW}
      />,
    );

    const bookBtn = screen.getByRole('button', { name: /book midnight jazz gala/i });
    expect(bookBtn).toBeDisabled();
    expect(screen.getByTestId('book-disabled-reason')).toHaveTextContent('Started');
  });
});
