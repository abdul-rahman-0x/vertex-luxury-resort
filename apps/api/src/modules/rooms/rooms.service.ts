import type {
    AvailabilityQueryDto,
    RoomAvailabilityDto,
    RoomDto,
} from "@vertex/shared";
import { and, desc, eq, gt, isNotNull, or, sql } from "drizzle-orm";
import { db } from "../../config/db";
import { bookings, rooms } from "../../db/schema";
import { AppError } from "../../utils/AppError";

const MS_PER_DAY = 86_400_000;

function parseIsoDateUtcMs(isoDate: string): number {
    const [yearStr, monthStr, dayStr] = isoDate.split("-");
    return Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr));
}

export function calculateNights(checkIn: string, checkOut: string): number {
    const checkInMs = parseIsoDateUtcMs(checkIn);
    const checkOutMs = parseIsoDateUtcMs(checkOut);
    const nights = Math.round((checkOutMs - checkInMs) / MS_PER_DAY);

    if (!Number.isFinite(nights) || nights <= 0) {
        throw AppError.badRequest(
            "INVALID_DATE_RANGE",
            "Check-out date must be after check-in date."
        );
    }

    return nights;
}

export async function expireStaleHolds(): Promise<void> {
    await db
        .update(bookings)
        .set({
            status: "EXPIRED",
            updatedAt: sql`NOW()`,
        })
        .where(
            and(
                eq(bookings.status, "HELD"),
                isNotNull(bookings.holdExpiresAt),
                sql`${bookings.holdExpiresAt} <= NOW()`
            )
        );
}

export async function listRooms(): Promise<RoomDto[]> {
    const rows = await db
        .select({
            id: rooms.id,
            slug: rooms.slug,
            name: rooms.name,
            pricePerNightCents: rooms.pricePerNightCents,
            sizeSqm: rooms.sizeSqm,
            maxGuests: rooms.maxGuests,
            feature: rooms.feature,
            view: rooms.view,
        })
        .from(rooms)
        .orderBy(desc(rooms.pricePerNightCents));

    return rows;
}

export async function getAvailability(
    query: AvailabilityQueryDto
): Promise<RoomAvailabilityDto[]> {
    await expireStaleHolds();

    const nights = calculateNights(query.checkIn, query.checkOut);
    const allRooms = await listRooms();

    const overlappingBookings = await db
        .select({
            roomId: bookings.roomId,
            status: bookings.status,
            holdExpiresAt: bookings.holdExpiresAt,
        })
        .from(bookings)
        .where(
            and(
                or(
                    eq(bookings.status, "CONFIRMED"),
                    and(
                        eq(bookings.status, "HELD"),
                        isNotNull(bookings.holdExpiresAt),
                        gt(bookings.holdExpiresAt, sql`NOW()`)
                    )
                ),
                sql`daterange(${bookings.checkIn}, ${bookings.checkOut}, '[)') && daterange(${query.checkIn}::date, ${query.checkOut}::date, '[)')`
            )
        );

    return allRooms.map((room) => {
        const conflicts = overlappingBookings.filter((b) => b.roomId === room.id);
        const hasConfirmedConflict = conflicts.some(
            (b) => b.status === "CONFIRMED"
        );

        const activeHoldExpirations = conflicts
            .filter((b) => b.status === "HELD" && b.holdExpiresAt !== null)
            .map((b) => b.holdExpiresAt as Date)
            .sort((a, b) => b.getTime() - a.getTime());

        const latestHoldExpiry = activeHoldExpirations[0] ?? null;
        const hasActiveConflict =
            hasConfirmedConflict || activeHoldExpirations.length > 0;
        const supportsGuestCount = room.maxGuests >= query.guests;

        return {
            ...room,
            available: supportsGuestCount && !hasActiveConflict,
            heldUntil:
                !hasConfirmedConflict && latestHoldExpiry
                    ? latestHoldExpiry.toISOString()
                    : null,
            nights,
            totalPriceCents: nights * room.pricePerNightCents,
        };
    });
}
