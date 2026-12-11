import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppRoutes } from '../App';
import { eventsApi } from '../api/eventsApi';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { EventsPage } from '../pages/EventsPage';
import type { EventItem, User } from '../types/api';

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

function seedStoredUser(role: 'USER' | 'ADMIN') {
  const user: User = {
    id: 'u-1',
    name: role === 'ADMIN' ? 'Admin User' : 'Member User',
    email: 'test@example.com',
    role,
    createdAt: '2026-12-01T00:00:00.000Z',
  };
  localStorage.setItem('eventpass_token', 'jwt-token');
  localStorage.setItem('eventpass_user', JSON.stringify(user));
}

const sampleEvents: EventItem[] = [
  {
    id: 'evt-1',
    code: 'ROCK-01',
    name: 'Rock Arena Night',
    venue: 'Metro Stadium',
    category: 'concert',
    dateTime: '2027-04-01T20:00:00.000Z',
    ticketPrice: 5000,
    seatsAvailable: 40,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

describe('Events Dashboard & Role Navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(eventsApi.listUpcoming).mockResolvedValue(sampleEvents);
    vi.mocked(eventsApi.search).mockResolvedValue([]);
  });

  it('hides Admin Panel navigation from standard USER and shows it for ADMIN', async () => {
    seedStoredUser('USER');
    const { unmount } = render(
      <MemoryRouter initialEntries={['/events']}>
        <ToastProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Rock Arena Night')).toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: /admin panel/i })).not.toBeInTheDocument();
    unmount();

    localStorage.clear();
    seedStoredUser('ADMIN');
    render(
      <MemoryRouter initialEntries={['/events']}>
        <ToastProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /admin panel/i })).toBeInTheDocument();
    });
  });

  it('debounces search filters to /events/search, shows empty state, and resets cleanly', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ToastProvider>
          <EventsPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Rock Arena Night')).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/event name/i), 'NonExistent');

    await waitFor(
      () => {
        expect(eventsApi.search).toHaveBeenCalledWith({ name: 'NonExistent' });
      },
      { timeout: 1500 },
    );

    await waitFor(() => {
      expect(screen.getByText(/no matching events found/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /reset filters/i }));

    await waitFor(() => {
      expect(screen.getByText('Rock Arena Night')).toBeInTheDocument();
    });
  });
});
