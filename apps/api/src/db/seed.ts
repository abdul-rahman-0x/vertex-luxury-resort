import { closeDb, db } from "../config/db";
import { rooms, type NewRoomRow } from "./schema";

const RESORT_SUITES: ReadonlyArray<NewRoomRow> = [
    {
        slug: "presidential-suite",
        name: "Presidential Suite",
        pricePerNightCents: 150_000, // $1,500 / night
        sizeSqm: 150,
        maxGuests: 4,
        feature: "Private Butler 24/7",
        view: "Panoramic Cityscape",
    },
    {
        slug: "ocean-deluxe",
        name: "Ocean Deluxe",
        pricePerNightCents: 95_000, // $950 / night
        sizeSqm: 90,
        maxGuests: 3,
        feature: "Infinity Balcony",
        view: "Ocean Horizon",
    },
    {
        slug: "spa-sanctuary",
        name: "Spa Sanctuary",
        pricePerNightCents: 75_000, // $750 / night
        sizeSqm: 75,
        maxGuests: 2,
        feature: "In-room Sauna",
        view: "Garden View",
    },
    {
        slug: "skyline-bath",
        name: "Skyline Bath",
        pricePerNightCents: 65_000, // $650 / night
        sizeSqm: 65,
        maxGuests: 2,
        feature: "Soaking Tub",
        view: "Skyline View",
    },
];

async function seed(): Promise<void> {
    console.info("[seed] Seeding Vertex Luxury Resort suites...");

    for (const suite of RESORT_SUITES) {
        await db
            .insert(rooms)
            .values(suite)
            .onConflictDoUpdate({
                target: rooms.slug,
                set: {
                    name: suite.name,
                    pricePerNightCents: suite.pricePerNightCents,
                    sizeSqm: suite.sizeSqm,
                    maxGuests: suite.maxGuests,
                    feature: suite.feature,
                    view: suite.view,
                },
            });
    }

    console.info(`[seed] Upserted ${RESORT_SUITES.length} suites successfully.`);
}

seed()
    .catch((err) => {
        console.error("[seed] Failed to seed database:", err);
        process.exitCode = 1;
    })
    .finally(async () => {
        await closeDb();
    });
