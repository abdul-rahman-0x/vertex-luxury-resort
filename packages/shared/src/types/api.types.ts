import type { BookingStatus, DiningTimeSlot } from "../schemas/booking.schema";

export interface ApiErrorResponse {
    error: {
        code: string;
        message: string;
        details?: unknown;
    };
}

export interface HoldResponseDto {
    holdToken: string;
    roomId: string;
    checkIn: string;
    checkOut: string;
    guests: number;
    nights: number;
    totalPriceCents: number;
    expiresAt: string;
}

export interface RoomBookingDto {
    id: string;
    reference: string;
    roomId: string;
    roomName: string;
    roomSlug: string;
    guestName: string;
    guestEmail: string;
    guests: number;
    checkIn: string;
    checkOut: string;
    nights: number;
    totalPriceCents: number;
    status: BookingStatus;
    holdExpiresAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface DiningBookingDto {
    id: string;
    reference: string;
    guestName: string;
    guestEmail: string;
    guests: number;
    reservationDate: string;
    timeSlot: DiningTimeSlot;
    status: BookingStatus;
    createdAt: string;
}

export interface LookupBookingsResponseDto {
    roomBookings: RoomBookingDto[];
    diningReservations: DiningBookingDto[];
}
