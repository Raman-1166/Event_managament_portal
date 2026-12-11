import type {
  BookingItem,
  CreateEventPayload,
  EventItem,
  EventSearchParams,
  UpdateEventPayload,
} from '../types/api';
import { apiClient } from './client';

export const eventsApi = {
  async listUpcoming(): Promise<EventItem[]> {
    const res = await apiClient.get<EventItem[]>('/events');
    return res.data;
  },

  async search(params: EventSearchParams): Promise<EventItem[]> {
    const cleanedParams = Object.fromEntries(
      Object.entries(params).filter(([, value]) => value !== undefined && value !== ''),
    );
    const res = await apiClient.get<EventItem[]>('/events/search', { params: cleanedParams });
    return res.data;
  },

  async create(payload: CreateEventPayload): Promise<EventItem> {
    const res = await apiClient.post<EventItem>('/events', payload);
    return res.data;
  },

  async update(id: string, payload: UpdateEventPayload): Promise<EventItem> {
    const res = await apiClient.put<EventItem>(`/events/${id}`, payload);
    return res.data;
  },

  async remove(id: string): Promise<void> {
    await apiClient.delete(`/events/${id}`);
  },

  async addSeats(id: string, seats: number): Promise<EventItem> {
    const res = await apiClient.post<EventItem>(`/events/${id}/add-seats`, { seats });
    return res.data;
  },

  async book(id: string, tickets: number): Promise<BookingItem> {
    const res = await apiClient.post<BookingItem>(`/events/${id}/book`, { tickets });
    return res.data;
  },
};
