import type { BookingWithEvent } from '../types/api';
import { apiClient } from './client';

export const bookingsApi = {
  async listMine(): Promise<BookingWithEvent[]> {
    const res = await apiClient.get<BookingWithEvent[]>('/bookings/me');
    return res.data;
  },

  async cancel(id: string): Promise<BookingWithEvent> {
    const res = await apiClient.post<BookingWithEvent>(`/bookings/${id}/cancel`);
    return res.data;
  },
};
