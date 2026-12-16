import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import helmet from "helmet";
import { pool } from "./config/db";
import { env } from "./config/env";
import { redis } from "./config/redis";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { createRateLimiter } from "./middleware/rateLimiter";
import { bookingsRouter } from "./modules/bookings/bookings.routes";
import { roomsRouter } from "./modules/rooms/rooms.routes";

export function createApp(): Express {
    const app = express();
    app.set("trust proxy", 1);

    const allowedOrigins = env.CORS_ORIGIN.split(",")
        .map((origin) => origin.trim())
        .filter(Boolean);

    app.use(helmet());
    app.use(
        cors({
            origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
            credentials: true,
        })
    );
    app.use(express.json({ limit: "100kb" }));

    const globalApiLimiter = createRateLimiter({
        prefix: "api",
        windowSeconds: 60,
        maxRequests: 120,
    });

    app.use("/api", globalApiLimiter);

    app.get("/api/health", async (_req: Request, res: Response): Promise<void> => {
        const [pgResult, redisResult] = await Promise.allSettled([
            pool.query("SELECT 1"),
            redis.ping(),
        ]);

        const postgresUp = pgResult.status === "fulfilled";
        const redisUp =
            redisResult.status === "fulfilled" && redisResult.value === "PONG";
        const isHealthy = postgresUp && redisUp;

        res.status(isHealthy ? 200 : 503).json({
            status: isHealthy ? "ok" : "degraded",
            timestamp: new Date().toISOString(),
            services: {
                postgres: postgresUp ? "up" : "down",
                redis: redisUp ? "up" : "down",
            },
        });
    });

    app.use("/api/rooms", roomsRouter);
    app.use("/api/bookings", bookingsRouter);

    app.use(notFoundHandler);
    app.use(errorHandler);

    return app;
}
