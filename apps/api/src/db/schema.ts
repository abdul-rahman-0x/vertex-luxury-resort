import {
    date,
    index,
    integer,
    jsonb,
    pgEnum,
    pgTable,
    timestamp,
    uuid,
    varchar,
} from "drizzle-orm/pg-core";

export const bookingStatusEnum = pgEnum("booking_status", [
    "HELD",
    "CONFIRMED",
    "CANCELLED",
    "EXPIRED",
]);

export const rooms = pgTable("rooms", {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: varchar("slug", { length: 64 }).notNull().unique(),
    name: varchar("name", { length: 120 }).notNull().unique(),
    pricePerNightCents: integer("price_per_night_cents").notNull(),
    sizeSqm: integer("size_sqm").notNull(),
    maxGuests: integer("max_guests").notNull(),
    feature: varchar("feature", { length: 120 }).notNull(),
    view: varchar("view", { length: 120 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
        .defaultNow()
        .notNull(),
});

export const bookings = pgTable(
    "bookings",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        reference: varchar("reference", { length: 16 }).notNull().unique(),
        roomId: uuid("room_id")
            .notNull()
            .references(() => rooms.id, { onDelete: "restrict" }),
        guestName: varchar("guest_name", { length: 120 }).notNull(),
        guestEmail: varchar("guest_email", { length: 254 }).notNull(),
        guests: integer("guests").notNull(),
        checkIn: date("check_in", { mode: "string" }).notNull(),
        checkOut: date("check_out", { mode: "string" }).notNull(),
        nights: integer("nights").notNull(),
        totalPriceCents: integer("total_price_cents").notNull(),
        status: bookingStatusEnum("status").default("CONFIRMED").notNull(),
        holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp("updated_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        index("bookings_guest_email_idx").on(table.guestEmail),
        index("bookings_room_dates_idx").on(
            table.roomId,
            table.checkIn,
            table.checkOut
        ),
    ]
);

export const diningReservations = pgTable(
    "dining_reservations",
    {
        id: uuid("id").defaultRandom().primaryKey(),
        reference: varchar("reference", { length: 16 }).notNull().unique(),
        guestName: varchar("guest_name", { length: 120 }).notNull(),
        guestEmail: varchar("guest_email", { length: 254 }).notNull(),
        guests: integer("guests").notNull(),
        reservationDate: date("reservation_date", { mode: "string" }).notNull(),
        timeSlot: varchar("time_slot", { length: 10 }).notNull(),
        status: bookingStatusEnum("status").default("CONFIRMED").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        index("dining_guest_email_idx").on(table.guestEmail),
        index("dining_date_slot_idx").on(table.reservationDate, table.timeSlot),
    ]
);

export const idempotencyKeys = pgTable("idempotency_keys", {
    key: varchar("key", { length: 128 }).primaryKey(),
    requestHash: varchar("request_hash", { length: 64 }).notNull(),
    responseStatus: integer("response_status").notNull(),
    responseBody: jsonb("response_body")
        .$type<Record<string, unknown>>()
        .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
        .defaultNow()
        .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export type RoomRow = typeof rooms.$inferSelect;
export type NewRoomRow = typeof rooms.$inferInsert;
export type BookingRow = typeof bookings.$inferSelect;
export type NewBookingRow = typeof bookings.$inferInsert;
export type DiningReservationRow = typeof diningReservations.$inferSelect;
export type NewDiningReservationRow = typeof diningReservations.$inferInsert;
export type IdempotencyKeyRow = typeof idempotencyKeys.$inferSelect;
