import { randomUUID } from "node:crypto";
import type {
    ApiErrorResponse,
    DiningBookingDto,
    HoldResponseDto,
    RoomAvailabilityDto,
    RoomBookingDto,
} from "@vertex/shared";
import { and, eq, gte, like } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { closeDb, db } from "../config/db";
import { closeRedis, redis } from "../config/redis";
import {
    bookings,
    diningReservations,
    idempotencyKeys,
    rooms,
    type RoomRow,
} from "../db/schema";

const app = createApp();

const TEST_DATES = {
    roomRace: { checkIn: "2027-07-10", checkOut: "2027-07-13" },
    holdRace: { checkIn: "2027-08-01", checkOut: "2027-08-04" },
    idempotency: { checkIn: "2027-08-10", checkOut: "2027-08-12" },
    pricingCancel: { checkIn: "2027-09-01", checkOut: "2027-09-04" },
    diningRace: { date: "2027-09-15", timeSlot: "19:00" as const },
};

const createdHoldTokens: string[] = [];

async function cleanupTestArtifacts(): Promise<void> {
    await db.delete(bookings).where(gte(bookings.checkIn, "2027-07-01"));
    await db
        .delete(diningReservations)
        .where(eq(diningReservations.reservationDate, TEST_DATES.diningRace.date));
    await db
        .delete(idempotencyKeys)
        .where(like(idempotencyKeys.key, "test-idem-%"));

    if (createdHoldTokens.length > 0) {
        const keys = createdHoldTokens.map((token) => `hold:${token}`);
        await redis.del(...keys);
        createdHoldTokens.length = 0;
    }
}

describe("Vertex Booking Engine Concurrency & Integrity", () => {
    let suite: RoomRow;

    beforeAll(async () => {
        const [existing] = await db
            .select()
            .from(rooms)
            .where(eq(rooms.slug, "presidential-suite"))
            .limit(1);

        if (existing) {
            suite = existing;
        } else {
            const [inserted] = await db
                .insert(rooms)
                .values({
                    slug: "presidential-suite",
                    name: "Presidential Suite",
                    pricePerNightCents: 150_000,
                    sizeSqm: 150,
                    maxGuests: 4,
                    feature: "Private Butler 24/7",
                    view: "Panoramic Cityscape",
                })
                .returning();

            if (!inserted) {
                throw new Error("Failed to ensure test suite exists in database.");
            }
            suite = inserted;
        }

        await cleanupTestArtifacts();
    });

    beforeEach(async () => {
        await cleanupTestArtifacts();
    });

    afterAll(async () => {
        await cleanupTestArtifacts();
        await Promise.allSettled([closeDb(), closeRedis()]);
    });

    it("prevents room double-booking under 10 concurrent POST /api/bookings requests (1 wins 201, 9 fail 409)", async () => {
        const requests = Array.from({ length: 10 }, (_, idx) =>
            request(app)
                .post("/api/bookings")
                .send({
                    roomId: suite.id,
                    guestName: `Concurrent Guest ${idx + 1}`,
                    guestEmail: `guest${idx + 1}@concurrency-test.local`,
                    checkIn: TEST_DATES.roomRace.checkIn,
                    checkOut: TEST_DATES.roomRace.checkOut,
                    guests: 2,
                })
        );

        const responses = await Promise.all(requests);

        const created = responses.filter((res) => res.status === 201);
        const conflicts = responses.filter((res) => res.status === 409);

        expect(created).toHaveLength(1);
        expect(conflicts).toHaveLength(9);

        for (const conflict of conflicts) {
            const body = conflict.body as ApiErrorResponse;
            expect(body.error.code).toBe("BOOKING_CONFLICT");
        }

        const dbRows = await db
            .select()
            .from(bookings)
            .where(
                and(
                    eq(bookings.roomId, suite.id),
                    eq(bookings.checkIn, TEST_DATES.roomRace.checkIn),
                    eq(bookings.status, "CONFIRMED")
                )
            );

        expect(dbRows).toHaveLength(1);
    });

    it("allows only 1 active 10-minute checkout hold under 5 concurrent POST /api/bookings/hold requests", async () => {
        const requests = Array.from({ length: 5 }, () =>
            request(app)
                .post("/api/bookings/hold")
                .send({
                    roomId: suite.id,
                    checkIn: TEST_DATES.holdRace.checkIn,
                    checkOut: TEST_DATES.holdRace.checkOut,
                    guests: 2,
                })
        );

        const responses = await Promise.all(requests);

        const created = responses.filter((res) => res.status === 201);
        const conflicts = responses.filter((res) => res.status === 409);

        expect(created).toHaveLength(1);
        expect(conflicts).toHaveLength(4);

        for (const conflict of conflicts) {
            const body = conflict.body as ApiErrorResponse;
            expect(body.error.code).toBe("BOOKING_CONFLICT");
        }

        const winner = created[0];
        expect(winner).toBeDefined();
        if (!winner) return;

        const holdBody = winner.body as { hold: HoldResponseDto };
        expect(holdBody.hold.holdToken).toBeTruthy();
        createdHoldTokens.push(holdBody.hold.holdToken);

        const ttl = await redis.ttl(`hold:${holdBody.hold.holdToken}`);
        expect(ttl).toBeGreaterThan(0);
        expect(ttl).toBeLessThanOrEqual(600);
    });

    it("enforces Idempotency-Key replay (200) and rejects mismatched payloads (409)", async () => {
        const idempotencyKey = `test-idem-${randomUUID()}`;
        const payload = {
            roomId: suite.id,
            guestName: "Aria Montgomery",
            guestEmail: "aria@concurrency-test.local",
            checkIn: TEST_DATES.idempotency.checkIn,
            checkOut: TEST_DATES.idempotency.checkOut,
            guests: 2,
        };

        const firstRes = await request(app)
            .post("/api/bookings")
            .set("Idempotency-Key", idempotencyKey)
            .send(payload);

        expect(firstRes.status).toBe(201);
        const firstBody = firstRes.body as { booking: RoomBookingDto };
        expect(firstBody.booking.reference).toMatch(/^VTX-/);

        const replayRes = await request(app)
            .post("/api/bookings")
            .set("Idempotency-Key", idempotencyKey)
            .send(payload);

        expect(replayRes.status).toBe(200);
        const replayBody = replayRes.body as { booking: RoomBookingDto };
        expect(replayBody.booking.id).toBe(firstBody.booking.id);
        expect(replayBody.booking.reference).toBe(firstBody.booking.reference);

        const mismatchRes = await request(app)
            .post("/api/bookings")
            .set("Idempotency-Key", idempotencyKey)
            .send({
                ...payload,
                guestName: "Modified Guest Name",
            });

        expect(mismatchRes.status).toBe(409);
        const mismatchBody = mismatchRes.body as ApiErrorResponse;
        expect(mismatchBody.error.code).toBe("IDEMPOTENCY_KEY_REUSED");

        const dbRows = await db
            .select()
            .from(bookings)
            .where(
                and(
                    eq(bookings.roomId, suite.id),
                    eq(bookings.checkIn, TEST_DATES.idempotency.checkIn)
                )
            );

        expect(dbRows).toHaveLength(1);
    });

    it("computes authoritative server pricing and immediately releases GiST exclusion lock on cancellation", async () => {
        const createRes = await request(app)
            .post("/api/bookings")
            .send({
                roomId: suite.id,
                guestName: "Julian Mercer",
                guestEmail: "julian@concurrency-test.local",
                checkIn: TEST_DATES.pricingCancel.checkIn,
                checkOut: TEST_DATES.pricingCancel.checkOut,
                guests: 2,
            });

        expect(createRes.status).toBe(201);
        const createdBody = createRes.body as { booking: RoomBookingDto };
        expect(createdBody.booking.nights).toBe(3);
        expect(createdBody.booking.totalPriceCents).toBe(
            3 * suite.pricePerNightCents
        );

        const unavailableRes = await request(app)
            .get("/api/rooms/availability")
            .query({
                checkIn: TEST_DATES.pricingCancel.checkIn,
                checkOut: TEST_DATES.pricingCancel.checkOut,
                guests: 2,
            });

        expect(unavailableRes.status).toBe(200);
        const unavailableRooms = (
            unavailableRes.body as { rooms: RoomAvailabilityDto[] }
        ).rooms;
        const bookedSuite = unavailableRooms.find((r) => r.id === suite.id);
        expect(bookedSuite?.available).toBe(false);

        const cancelRes = await request(app)
            .patch(`/api/bookings/${createdBody.booking.reference}/cancel`)
            .send({ email: "julian@concurrency-test.local" });

        expect(cancelRes.status).toBe(200);
        const cancelBody = cancelRes.body as {
            booking: { status: string; reference: string };
        };
        expect(cancelBody.booking.status).toBe("CANCELLED");

        const availableAgainRes = await request(app)
            .get("/api/rooms/availability")
            .query({
                checkIn: TEST_DATES.pricingCancel.checkIn,
                checkOut: TEST_DATES.pricingCancel.checkOut,
                guests: 2,
            });

        expect(availableAgainRes.status).toBe(200);
        const availableRooms = (
            availableAgainRes.body as { rooms: RoomAvailabilityDto[] }
        ).rooms;
        const releasedSuite = availableRooms.find((r) => r.id === suite.id);
        expect(releasedSuite?.available).toBe(true);
    });

    it("enforces dining slot capacity (24 max) via PostgreSQL advisory lock under 5 concurrent requests of 6 guests", async () => {
        const requests = Array.from({ length: 5 }, (_, idx) =>
            request(app)
                .post("/api/bookings/dining")
                .send({
                    guestName: `Dining Party ${idx + 1}`,
                    guestEmail: `dining${idx + 1}@concurrency-test.local`,
                    date: TEST_DATES.diningRace.date,
                    timeSlot: TEST_DATES.diningRace.timeSlot,
                    guests: 6,
                })
        );

        const responses = await Promise.all(requests);

        const created = responses.filter((res) => res.status === 201);
        const conflicts = responses.filter((res) => res.status === 409);

        expect(created).toHaveLength(4);
        expect(conflicts).toHaveLength(1);

        const conflictBody = conflicts[0]?.body as ApiErrorResponse | undefined;
        expect(conflictBody?.error.code).toBe("DINING_SLOT_FULL");

        for (const res of created) {
            const body = res.body as { booking: DiningBookingDto };
            expect(body.booking.reference).toMatch(/^VTXD-/);
        }

        const dbRows = await db
            .select()
            .from(diningReservations)
            .where(
                and(
                    eq(diningReservations.reservationDate, TEST_DATES.diningRace.date),
                    eq(diningReservations.timeSlot, TEST_DATES.diningRace.timeSlot),
                    eq(diningReservations.status, "CONFIRMED")
                )
            );

        expect(dbRows).toHaveLength(4);
        const totalGuests = dbRows.reduce((sum, row) => sum + row.guests, 0);
        expect(totalGuests).toBe(24);
    });

    it("allows back-to-back check-in on previous check-out date [) and rejects guest capacity overflow", async () => {
        const first = await request(app)
            .post("/api/bookings")
            .send({
                roomId: suite.id,
                guestName: "BackToBack Guest A",
                guestEmail: "b2ba@concurrency-test.local",
                checkIn: "2027-10-01",
                checkOut: "2027-10-04",
                guests: 2,
            });
        expect(first.status).toBe(201);

        const sameCheckoutDay = await request(app)
            .post("/api/bookings")
            .send({
                roomId: suite.id,
                guestName: "BackToBack Guest B",
                guestEmail: "b2bb@concurrency-test.local",
                checkIn: "2027-10-04",
                checkOut: "2027-10-07",
                guests: 2,
            });
        expect(sameCheckoutDay.status).toBe(201);

        const overCapacity = await request(app)
            .post("/api/bookings")
            .send({
                roomId: suite.id,
                guestName: "Too Many Guests",
                guestEmail: "over@concurrency-test.local",
                checkIn: "2027-10-10",
                checkOut: "2027-10-12",
                guests: suite.maxGuests + 1,
            });
        expect(overCapacity.status).toBe(400);
        expect((overCapacity.body as ApiErrorResponse).error.code).toBe(
            "GUEST_CAPACITY_EXCEEDED"
        );
    });

    it("finalizes a Redis hold into CONFIRMED and sweeps expired holds for new guests", async () => {
        const holdRes = await request(app)
            .post("/api/bookings/hold")
            .send({
                roomId: suite.id,
                checkIn: "2027-11-01",
                checkOut: "2027-11-03",
                guests: 2,
            });
        expect(holdRes.status).toBe(201);
        const { hold } = holdRes.body as { hold: HoldResponseDto };

        const confirmRes = await request(app)
            .post("/api/bookings")
            .send({
                roomId: suite.id,
                holdToken: hold.holdToken,
                guestName: "Hold Confirm Guest",
                guestEmail: "holdconfirm@concurrency-test.local",
                checkIn: "2027-11-01",
                checkOut: "2027-11-03",
                guests: 2,
            });
        expect(confirmRes.status).toBe(201);

        const remainingKey = await redis.get(`hold:${hold.holdToken}`);
        expect(remainingKey).toBeNull();

        // Simulate expired hold in DB and verify a new guest can claim the dates
        const expiredHoldRes = await request(app)
            .post("/api/bookings/hold")
            .send({
                roomId: suite.id,
                checkIn: "2027-11-10",
                checkOut: "2027-11-12",
                guests: 2,
            });
        expect(expiredHoldRes.status).toBe(201);
        const expiredToken = (expiredHoldRes.body as { hold: HoldResponseDto }).hold
            .holdToken;
        await redis.del(`hold:${expiredToken}`);
        await db
            .update(bookings)
            .set({ holdExpiresAt: new Date(Date.now() - 60_000) })
            .where(eq(bookings.checkIn, "2027-11-10"));

        const staleAttempt = await request(app)
            .post("/api/bookings")
            .send({
                roomId: suite.id,
                holdToken: expiredToken,
                guestName: "Late Guest",
                guestEmail: "late@concurrency-test.local",
                checkIn: "2027-11-10",
                checkOut: "2027-11-12",
                guests: 2,
            });
        expect(staleAttempt.status).toBe(409);

        const freshGuest = await request(app)
            .post("/api/bookings")
            .send({
                roomId: suite.id,
                guestName: "New Guest",
                guestEmail: "new@concurrency-test.local",
                checkIn: "2027-11-10",
                checkOut: "2027-11-12",
                guests: 2,
            });
        expect(freshGuest.status).toBe(201);
    });
});
