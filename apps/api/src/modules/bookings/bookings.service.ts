import { createHash, randomBytes, randomUUID } from "node:crypto";
import type {
    BookingStatus,
    CreateDiningBookingDto,
    CreateRoomBookingDto,
    CreateRoomHoldDto,
    DiningBookingDto,
    DiningTimeSlot,
    HoldResponseDto,
    LookupBookingsQueryDto,
    LookupBookingsResponseDto,
    RoomBookingDto,
} from "@vertex/shared";
import { and, desc, eq, gt, inArray, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../config/db";
import { redis } from "../../config/redis";
import {
    bookings,
    diningReservations,
    idempotencyKeys,
    rooms,
} from "../../db/schema";
import { AppError } from "../../utils/AppError";
import { calculateNights, expireStaleHolds } from "../rooms/rooms.service";

const HOLD_TTL_SECONDS = 600; // 10 minutes
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_DINING_SLOT_CAPACITY = 24;

const HoldRedisPayloadSchema = z.object({
    bookingId: z.string().uuid(),
    roomId: z.string().uuid(),
    checkIn: z.string(),
    checkOut: z.string(),
    guests: z.number().int().positive(),
});

function generateReference(prefix: "VTX" | "VTXD"): string {
    const token = randomBytes(3).toString("hex").toUpperCase();
    return `${prefix}-${token}`;
}

function canonicalizeValue(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(canonicalizeValue);
    }
    if (value !== null && typeof value === "object") {
        const record = value as Record<string, unknown>;
        const sorted: Record<string, unknown> = {};
        for (const key of Object.keys(record).sort()) {
            sorted[key] = canonicalizeValue(record[key]);
        }
        return sorted;
    }
    return value;
}

function hashPayload(payload: unknown): string {
    const serialized = JSON.stringify(canonicalizeValue(payload));
    return createHash("sha256").update(serialized).digest("hex");
}

function holdRedisKey(holdToken: string): string {
    return `hold:${holdToken}`;
}

function mapRoomBookingDto(row: {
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
    holdExpiresAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}): RoomBookingDto {
    return {
        id: row.id,
        reference: row.reference,
        roomId: row.roomId,
        roomName: row.roomName,
        roomSlug: row.roomSlug,
        guestName: row.guestName,
        guestEmail: row.guestEmail,
        guests: row.guests,
        checkIn: row.checkIn,
        checkOut: row.checkOut,
        nights: row.nights,
        totalPriceCents: row.totalPriceCents,
        status: row.status,
        holdExpiresAt: row.holdExpiresAt ? row.holdExpiresAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

function mapDiningBookingDto(row: {
    id: string;
    reference: string;
    guestName: string;
    guestEmail: string;
    guests: number;
    reservationDate: string;
    timeSlot: string;
    status: BookingStatus;
    createdAt: Date;
}): DiningBookingDto {
    return {
        id: row.id,
        reference: row.reference,
        guestName: row.guestName,
        guestEmail: row.guestEmail,
        guests: row.guests,
        reservationDate: row.reservationDate,
        timeSlot: row.timeSlot as DiningTimeSlot,
        status: row.status,
        createdAt: row.createdAt.toISOString(),
    };
}

export async function createRoomHold(
    input: CreateRoomHoldDto
): Promise<HoldResponseDto> {
    await expireStaleHolds();

    const [room] = await db
        .select()
        .from(rooms)
        .where(eq(rooms.id, input.roomId))
        .limit(1);

    if (!room) {
        throw AppError.notFound("Selected suite does not exist.", "ROOM_NOT_FOUND");
    }

    if (room.maxGuests < input.guests) {
        throw AppError.badRequest(
            "GUEST_CAPACITY_EXCEEDED",
            `${room.name} accommodates a maximum of ${room.maxGuests} guests.`
        );
    }

    const nights = calculateNights(input.checkIn, input.checkOut);
    const totalPriceCents = nights * room.pricePerNightCents;
    const holdToken = randomUUID();
    const holdExpiresAt = new Date(Date.now() + HOLD_TTL_SECONDS * 1000);
    const reference = generateReference("VTX");

    await db.transaction(async (tx) => {
        const [inserted] = await tx
            .insert(bookings)
            .values({
                reference,
                roomId: room.id,
                guestName: "Pending Guest",
                guestEmail: "pending@hold.local",
                guests: input.guests,
                checkIn: input.checkIn,
                checkOut: input.checkOut,
                nights,
                totalPriceCents,
                status: "HELD",
                holdExpiresAt,
            })
            .returning({ id: bookings.id });

        if (!inserted) {
            throw AppError.internal("Failed to create checkout hold record.");
        }

        const redisPayload = JSON.stringify({
            bookingId: inserted.id,
            roomId: room.id,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
            guests: input.guests,
        });

        const acquired = await redis.set(
            holdRedisKey(holdToken),
            redisPayload,
            "EX",
            HOLD_TTL_SECONDS,
            "NX"
        );

        if (acquired !== "OK") {
            throw AppError.conflict(
                "HOLD_CONFLICT",
                "Unable to acquire checkout hold lock. Please try again."
            );
        }
    });

    return {
        holdToken,
        roomId: room.id,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        guests: input.guests,
        nights,
        totalPriceCents,
        expiresAt: holdExpiresAt.toISOString(),
    };
}

export async function createRoomBooking(
    input: CreateRoomBookingDto,
    rawIdempotencyKey?: string
): Promise<{ booking: RoomBookingDto; statusCode: 200 | 201 }> {
    const idempotencyKey = rawIdempotencyKey?.trim() || undefined;
    if (idempotencyKey && idempotencyKey.length > 128) {
        throw AppError.badRequest(
            "INVALID_IDEMPOTENCY_KEY",
            "Idempotency-Key header must be at most 128 characters."
        );
    }

    const requestHash = hashPayload(input);

    if (idempotencyKey) {
        const [existingKey] = await db
            .select()
            .from(idempotencyKeys)
            .where(
                and(
                    eq(idempotencyKeys.key, idempotencyKey),
                    gt(idempotencyKeys.expiresAt, sql`NOW()`)
                )
            )
            .limit(1);

        if (existingKey) {
            if (existingKey.requestHash !== requestHash) {
                throw AppError.conflict(
                    "IDEMPOTENCY_KEY_REUSED",
                    "Idempotency-Key has already been used with a different booking payload."
                );
            }

            const cachedBooking = existingKey.responseBody.booking as
                | RoomBookingDto
                | undefined;
            if (cachedBooking) {
                return {
                    booking: cachedBooking,
                    statusCode: 200,
                };
            }
        }
    }

    await expireStaleHolds();

    const [room] = await db
        .select()
        .from(rooms)
        .where(eq(rooms.id, input.roomId))
        .limit(1);

    if (!room) {
        throw AppError.notFound("Selected suite does not exist.", "ROOM_NOT_FOUND");
    }

    if (room.maxGuests < input.guests) {
        throw AppError.badRequest(
            "GUEST_CAPACITY_EXCEEDED",
            `${room.name} accommodates a maximum of ${room.maxGuests} guests.`
        );
    }

    const nights = calculateNights(input.checkIn, input.checkOut);
    const totalPriceCents = nights * room.pricePerNightCents;

    if (input.holdToken) {
        const rawHold = await redis.get(holdRedisKey(input.holdToken));
        if (!rawHold) {
            throw AppError.conflict(
                "HOLD_EXPIRED",
                "Your checkout hold has expired. Please select your suite again."
            );
        }

        const parsedHold = HoldRedisPayloadSchema.safeParse(JSON.parse(rawHold));
        if (!parsedHold.success) {
            throw AppError.conflict(
                "HOLD_EXPIRED",
                "Checkout hold is invalid or expired."
            );
        }

        const holdData = parsedHold.data;
        if (
            holdData.roomId !== input.roomId ||
            holdData.checkIn !== input.checkIn ||
            holdData.checkOut !== input.checkOut ||
            holdData.guests !== input.guests
        ) {
            throw AppError.badRequest(
                "HOLD_MISMATCH",
                "Booking details do not match your active checkout hold."
            );
        }

        const confirmed = await db.transaction(async (tx) => {
            const [updated] = await tx
                .update(bookings)
                .set({
                    guestName: input.guestName,
                    guestEmail: input.guestEmail,
                    nights,
                    totalPriceCents,
                    status: "CONFIRMED",
                    holdExpiresAt: null,
                    updatedAt: sql`NOW()`,
                })
                .where(
                    and(
                        eq(bookings.id, holdData.bookingId),
                        eq(bookings.status, "HELD"),
                        gt(bookings.holdExpiresAt, sql`NOW()`)
                    )
                )
                .returning();

            if (!updated) {
                throw AppError.conflict(
                    "HOLD_EXPIRED",
                    "Your checkout hold has expired or was already finalized."
                );
            }

            const dto = mapRoomBookingDto({
                ...updated,
                roomName: room.name,
                roomSlug: room.slug,
            });

            if (idempotencyKey) {
                await tx
                    .insert(idempotencyKeys)
                    .values({
                        key: idempotencyKey,
                        requestHash,
                        responseStatus: 201,
                        responseBody: { booking: dto },
                        expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
                    })
                    .onConflictDoNothing();
            }

            return dto;
        });

        await redis.del(holdRedisKey(input.holdToken)).catch(() => undefined);

        return {
            booking: confirmed,
            statusCode: 201,
        };
    }

    const created = await db.transaction(async (tx) => {
        const [inserted] = await tx
            .insert(bookings)
            .values({
                reference: generateReference("VTX"),
                roomId: room.id,
                guestName: input.guestName,
                guestEmail: input.guestEmail,
                guests: input.guests,
                checkIn: input.checkIn,
                checkOut: input.checkOut,
                nights,
                totalPriceCents,
                status: "CONFIRMED",
                holdExpiresAt: null,
            })
            .returning();

        if (!inserted) {
            throw AppError.internal("Failed to persist room reservation.");
        }

        const dto = mapRoomBookingDto({
            ...inserted,
            roomName: room.name,
            roomSlug: room.slug,
        });

        if (idempotencyKey) {
            await tx
                .insert(idempotencyKeys)
                .values({
                    key: idempotencyKey,
                    requestHash,
                    responseStatus: 201,
                    responseBody: { booking: dto },
                    expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
                })
                .onConflictDoNothing();
        }

        return dto;
    });

    return {
        booking: created,
        statusCode: 201,
    };
}

export async function createDiningBooking(
    input: CreateDiningBookingDto
): Promise<DiningBookingDto> {
    return db.transaction(async (tx) => {
        const slotLockKey = `dining:${input.date}:${input.timeSlot}`;
        await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtext(${slotLockKey}))`
        );

        const [aggregate] = await tx
            .select({
                totalGuests: sql<number>`COALESCE(SUM(${diningReservations.guests}), 0)::int`,
            })
            .from(diningReservations)
            .where(
                and(
                    eq(diningReservations.reservationDate, input.date),
                    eq(diningReservations.timeSlot, input.timeSlot),
                    eq(diningReservations.status, "CONFIRMED")
                )
            );

        const currentGuests = aggregate?.totalGuests ?? 0;
        if (currentGuests + input.guests > MAX_DINING_SLOT_CAPACITY) {
            throw AppError.conflict(
                "DINING_SLOT_FULL",
                `The ${input.timeSlot} dining seating is at full capacity for ${input.date}.`,
                {
                    remainingSeats: Math.max(0, MAX_DINING_SLOT_CAPACITY - currentGuests),
                }
            );
        }

        const [inserted] = await tx
            .insert(diningReservations)
            .values({
                reference: generateReference("VTXD"),
                guestName: input.guestName,
                guestEmail: input.guestEmail,
                guests: input.guests,
                reservationDate: input.date,
                timeSlot: input.timeSlot,
                status: "CONFIRMED",
            })
            .returning();

        if (!inserted) {
            throw AppError.internal("Failed to persist dining reservation.");
        }

        return mapDiningBookingDto(inserted);
    });
}

export async function lookupBookings(
    query: LookupBookingsQueryDto
): Promise<LookupBookingsResponseDto> {
    await expireStaleHolds();

    const roomConditions: SQL[] = [
        inArray(bookings.status, ["CONFIRMED", "CANCELLED"]),
    ];
    const diningConditions: SQL[] = [
        inArray(diningReservations.status, ["CONFIRMED", "CANCELLED"]),
    ];

    if (query.email) {
        roomConditions.push(eq(bookings.guestEmail, query.email));
        diningConditions.push(eq(diningReservations.guestEmail, query.email));
    }

    if (query.reference) {
        roomConditions.push(eq(bookings.reference, query.reference));
        diningConditions.push(eq(diningReservations.reference, query.reference));
    }

    const [roomRows, diningRows] = await Promise.all([
        db
            .select({
                id: bookings.id,
                reference: bookings.reference,
                roomId: bookings.roomId,
                roomName: rooms.name,
                roomSlug: rooms.slug,
                guestName: bookings.guestName,
                guestEmail: bookings.guestEmail,
                guests: bookings.guests,
                checkIn: bookings.checkIn,
                checkOut: bookings.checkOut,
                nights: bookings.nights,
                totalPriceCents: bookings.totalPriceCents,
                status: bookings.status,
                holdExpiresAt: bookings.holdExpiresAt,
                createdAt: bookings.createdAt,
                updatedAt: bookings.updatedAt,
            })
            .from(bookings)
            .innerJoin(rooms, eq(bookings.roomId, rooms.id))
            .where(and(...roomConditions))
            .orderBy(desc(bookings.createdAt)),
        db
            .select()
            .from(diningReservations)
            .where(and(...diningConditions))
            .orderBy(desc(diningReservations.createdAt)),
    ]);

    return {
        roomBookings: roomRows.map(mapRoomBookingDto),
        diningReservations: diningRows.map(mapDiningBookingDto),
    };
}

export async function cancelBooking(
    rawReference: string,
    rawEmail?: string
): Promise<{
    type: "room" | "dining";
    reference: string;
    status: "CANCELLED";
}> {
    const reference = rawReference.trim().toUpperCase();
    const normalizedEmail = rawEmail?.trim().toLowerCase();

    const [roomBooking] = await db
        .select()
        .from(bookings)
        .where(eq(bookings.reference, reference))
        .limit(1);

    if (roomBooking) {
        if (
            normalizedEmail &&
            roomBooking.guestEmail.toLowerCase() !== normalizedEmail
        ) {
            throw AppError.notFound(
                "Reservation matching this reference and email was not found.",
                "BOOKING_NOT_FOUND"
            );
        }

        if (roomBooking.status === "CANCELLED") {
            throw AppError.conflict(
                "ALREADY_CANCELLED",
                "This reservation has already been cancelled."
            );
        }

        if (roomBooking.status === "EXPIRED") {
            throw AppError.conflict(
                "BOOKING_EXPIRED",
                "This reservation hold has already expired."
            );
        }

        await db
            .update(bookings)
            .set({
                status: "CANCELLED",
                holdExpiresAt: null,
                updatedAt: sql`NOW()`,
            })
            .where(eq(bookings.id, roomBooking.id));

        return {
            type: "room",
            reference: roomBooking.reference,
            status: "CANCELLED",
        };
    }

    const [diningBooking] = await db
        .select()
        .from(diningReservations)
        .where(eq(diningReservations.reference, reference))
        .limit(1);

    if (!diningBooking) {
        throw AppError.notFound(
            `No reservation found for reference ${reference}.`,
            "BOOKING_NOT_FOUND"
        );
    }

    if (
        normalizedEmail &&
        diningBooking.guestEmail.toLowerCase() !== normalizedEmail
    ) {
        throw AppError.notFound(
            "Reservation matching this reference and email was not found.",
            "BOOKING_NOT_FOUND"
        );
    }

    if (diningBooking.status === "CANCELLED") {
        throw AppError.conflict(
            "ALREADY_CANCELLED",
            "This reservation has already been cancelled."
        );
    }

    if (diningBooking.status === "EXPIRED") {
        throw AppError.conflict(
            "BOOKING_EXPIRED",
            "This reservation has already expired."
        );
    }

    await db
        .update(diningReservations)
        .set({
            status: "CANCELLED",
        })
        .where(eq(diningReservations.id, diningBooking.id));

    return {
        type: "dining",
        reference: diningBooking.reference,
        status: "CANCELLED",
    };
}
