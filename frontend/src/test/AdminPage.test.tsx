import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { eventsApi } from '../api/eventsApi';
import { ToastProvider } from '../context/ToastContext';
import { AdminPage } from '../pages/AdminPage';
import type { EventItem } from '../types/api';

vi.mock('../api/eventsApi', () => ({
  eventsApi: {
    listUpcoming: vi.fn(),
    search: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    addSeats: vi.fn(),
    book: vi.fn(),
  },
}));

const sampleEvent: EventItem = {
  id: 'evt-1',
  code: 'SUMMIT-01',
  name: 'Developer Summit',
  venue: 'Tech Center',
  category: 'conference',
  dateTime: '2027-05-01T10:00:00.000Z',
  ticketPrice: 9900,
  seatsAvailable: 50,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

describe('AdminPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(eventsApi.search).mockResolvedValue([sampleEvent]);
  });

  it('creates an event, adds seats, and deletes an event with confirm dialog', async () => {
    const user = userEvent.setup();
    vi.mocked(eventsApi.create).mockResolvedValue({ ...sampleEvent, id: 'evt-2', code: 'NEW-01' });
    vi.mocked(eventsApi.addSeats).mockResolvedValue({ ...sampleEvent, seatsAvailable: 60 });
    vi.mocked(eventsApi.remove).mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <ToastProvider>
          <AdminPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Developer Summit')).toBeInTheDocument();
    });

    // Open New Event modal
    await user.click(screen.getByRole('button', { name: /new event/i }));
    await user.type(screen.getByLabelText(/event code/i), 'NEW-01');
    await user.type(screen.getByLabelText(/event name/i), 'Jazz Night');
    await user.type(screen.getByLabelText(/venue/i), 'Main Hall');
    await user.type(screen.getByLabelText(/date & time/i), '2027-06-01T19:00');
    await user.type(screen.getByLabelText(/ticket price/i), '45.50');
    await user.click(screen.getByRole('button', { name: /create event/i }));

    await waitFor(() => {
      expect(eventsApi.create).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'NEW-01',
          name: 'Jazz Night',
          venue: 'Main Hall',
          ticketPrice: 4550,
          seatsAvailable: 100,
        }),
      );
    });

    // Add seats
    await user.click(screen.getByRole('button', { name: /add seats/i }));
    const seatsDialog = screen.getByRole('dialog');
    await user.click(within(seatsDialog).getByRole('button', { name: /^add seats$/i }));

    await waitFor(() => {
      expect(eventsApi.addSeats).toHaveBeenCalledWith('evt-1', 10);
    });

    // Delete with confirm dialog
    await user.click(screen.getByRole('button', { name: /delete/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /delete event/i }));

    await waitFor(() => {
      expect(eventsApi.remove).toHaveBeenCalledWith('evt-1');
    });
  });
});
