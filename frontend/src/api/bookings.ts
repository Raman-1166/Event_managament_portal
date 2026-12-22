import { http } from './http';
import type { BookingWithEventDto, MyBookingDto } from './types';

export async function getMyBookings(signal?: AbortSignal): Promise<MyBookingDto[]> {
  const response = await http.get<MyBookingDto[]>('/bookings/me', { signal });
  return response.data;
}

export async function cancelBooking(id: string): Promise<BookingWithEventDto> {
  const response = await http.post<BookingWithEventDto>(
    `/bookings/${encodeURIComponent(id)}/cancel`,
  );
  return response.data;
}
