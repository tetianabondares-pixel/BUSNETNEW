export type BookingFilter =
  | "all"
  | "pending"
  | "confirmed"
  | "upcoming"
  | "completed"
  | "cancelled";

export const bookingFilters: BookingFilter[] = [
  "all",
  "pending",
  "confirmed",
  "upcoming",
  "completed",
  "cancelled",
];

export type BookingLike = {
  status: string;
  expires_at: string | null;
  departureAt: string | null;
};

export function effectiveStatus(booking: BookingLike, now: number) {
  return booking.status === "pending" &&
    booking.expires_at != null &&
    new Date(booking.expires_at).getTime() <= now
    ? "expired"
    : booking.status;
}

export function isActiveStatus(status: string) {
  return status === "pending" || status === "confirmed";
}

export function isPast(booking: BookingLike, now: number) {
  return booking.departureAt != null && new Date(booking.departureAt).getTime() < now;
}

export function matchesFilter(booking: BookingLike, filter: BookingFilter, now: number) {
  const status = effectiveStatus(booking, now);
  switch (filter) {
    case "all":
      return true;
    case "pending":
      return status === "pending";
    case "confirmed":
      return status === "confirmed";
    case "upcoming":
      return isActiveStatus(status) && !isPast(booking, now);
    case "completed":
      return status === "confirmed" && isPast(booking, now);
    case "cancelled":
      return status === "cancelled" || status === "refunded" || status === "expired";
  }
}

export function pickNextTrip<T extends BookingLike>(bookings: T[], now: number): T | null {
  let next: T | null = null;
  for (const booking of bookings) {
    if (!booking.departureAt) continue;
    if (!isActiveStatus(effectiveStatus(booking, now)) || isPast(booking, now)) continue;
    if (!next || new Date(booking.departureAt) < new Date(next.departureAt as string)) {
      next = booking;
    }
  }
  return next;
}

export function countdownParts(departureAt: string, now: number) {
  const diff = Math.max(0, new Date(departureAt).getTime() - now);
  const totalMinutes = Math.floor(diff / 60_000);
  return {
    days: Math.floor(totalMinutes / 1440),
    hours: Math.floor((totalMinutes % 1440) / 60),
    minutes: totalMinutes % 60,
  };
}
