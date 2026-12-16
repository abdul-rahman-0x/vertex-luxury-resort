import { z } from "zod";
import { IsoDateSchema, getTodayIsoDate } from "./room.schema";

export const DINING_TIME_SLOTS = [
    "18:00",
    "19:00",
    "20:00",
    "21:00",
    "22:00",
] as const;

export const BOOKING_STATUSES = [
    "HELD",
    "CONFIRMED",
    "CANCELLED",
    "EXPIRED",
] as const;

export const DiningTimeSlotSchema = z.enum(DINING_TIME_SLOTS);
export type DiningTimeSlot = z.infer<typeof DiningTimeSlotSchema>;

export const BookingStatusSchema = z.enum(BOOKING_STATUSES);
export type BookingStatus = z.infer<typeof BookingStatusSchema>;

export const CreateRoomHoldSchema = z
    .object({
        roomId: z.string().uuid("Valid roomId UUID is required"),
        checkIn: IsoDateSchema,
        checkOut: IsoDateSchema,
        guests: z.coerce.number().int().min(1).max(10),
    })
    .refine((data) => data.checkIn >= getTodayIsoDate(), {
        message: "Check-in date cannot be in the past",
        path: ["checkIn"],
    })
    .refine((data) => data.checkOut > data.checkIn, {
        message: "Check-out date must be after check-in date",
        path: ["checkOut"],
    });

export type CreateRoomHoldDto = z.infer<typeof CreateRoomHoldSchema>;

export const CreateRoomBookingSchema = z
    .object({
        roomId: z.string().uuid("Valid roomId UUID is required"),
        holdToken: z.string().trim().min(1).max(128).optional(),
        guestName: z
            .string()
            .trim()
            .min(2, "Guest name must be at least 2 characters")
            .max(120, "Guest name must be at most 120 characters"),
        guestEmail: z
            .string()
            .trim()
            .toLowerCase()
            .email("Valid email address is required")
            .max(254),
        checkIn: IsoDateSchema,
        checkOut: IsoDateSchema,
        guests: z.coerce.number().int().min(1).max(10),
    })
    .refine((data) => data.checkIn >= getTodayIsoDate(), {
        message: "Check-in date cannot be in the past",
        path: ["checkIn"],
    })
    .refine((data) => data.checkOut > data.checkIn, {
        message: "Check-out date must be after check-in date",
        path: ["checkOut"],
    });

export type CreateRoomBookingDto = z.infer<typeof CreateRoomBookingSchema>;

export const CreateDiningBookingSchema = z
    .object({
        guestName: z
            .string()
            .trim()
            .min(2, "Guest name must be at least 2 characters")
            .max(120, "Guest name must be at most 120 characters"),
        guestEmail: z
            .string()
            .trim()
            .toLowerCase()
            .email("Valid email address is required")
            .max(254),
        date: IsoDateSchema,
        timeSlot: DiningTimeSlotSchema,
        guests: z.coerce.number().int().min(1).max(10),
    })
    .refine((data) => data.date >= getTodayIsoDate(), {
        message: "Reservation date cannot be in the past",
        path: ["date"],
    });

export type CreateDiningBookingDto = z.infer<typeof CreateDiningBookingSchema>;

export const LookupBookingsQuerySchema = z
    .object({
        email: z.string().trim().toLowerCase().email().optional(),
        reference: z.string().trim().toUpperCase().min(3).max(16).optional(),
    })
    .refine((data) => Boolean(data.email || data.reference), {
        message: "Either email or booking reference must be provided",
        path: ["reference"],
    });

export type LookupBookingsQueryDto = z.infer<typeof LookupBookingsQuerySchema>;
