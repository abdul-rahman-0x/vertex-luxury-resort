import { z } from "zod";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
    if (!ISO_DATE_REGEX.test(value)) {
        return false;
    }

    const [yearStr, monthStr, dayStr] = value.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);
    const day = Number(dayStr);

    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
        parsed.getUTCFullYear() === year &&
        parsed.getUTCMonth() === month - 1 &&
        parsed.getUTCDate() === day
    );
}

export function getTodayIsoDate(): string {
    return new Date().toISOString().slice(0, 10);
}

export const IsoDateSchema = z
    .string()
    .trim()
    .refine(isValidIsoDate, {
        message: "Date must be a valid calendar date in YYYY-MM-DD format",
    });

export const RoomSchema = z.object({
    id: z.string().uuid(),
    slug: z.string().min(1),
    name: z.string().min(1),
    pricePerNightCents: z.number().int().positive(),
    sizeSqm: z.number().int().positive(),
    maxGuests: z.number().int().positive(),
    feature: z.string().min(1),
    view: z.string().min(1),
});

export type RoomDto = z.infer<typeof RoomSchema>;

export const AvailabilityQuerySchema = z
    .object({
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

export type AvailabilityQueryDto = z.infer<typeof AvailabilityQuerySchema>;

export const RoomAvailabilitySchema = RoomSchema.extend({
    available: z.boolean(),
    heldUntil: z.string().datetime().nullable().optional(),
    nights: z.number().int().nonnegative(),
    totalPriceCents: z.number().int().nonnegative(),
});

export type RoomAvailabilityDto = z.infer<typeof RoomAvailabilitySchema>;
