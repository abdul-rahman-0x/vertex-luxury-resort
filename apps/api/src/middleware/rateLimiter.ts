import type { NextFunction, Request, RequestHandler, Response } from "express";
import { env } from "../config/env";
import { redis } from "../config/redis";
import { AppError } from "../utils/AppError";

export interface RateLimiterOptions {
    prefix: string;
    windowSeconds: number;
    maxRequests: number;
}

export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
    const { prefix, windowSeconds, maxRequests } = options;

    return async (
        req: Request,
        res: Response,
        next: NextFunction
    ): Promise<void> => {
        if (env.NODE_ENV === "test") {
            next();
            return;
        }

        const clientIp = req.ip || req.socket.remoteAddress || "unknown";
        const key = `ratelimit:${prefix}:${clientIp}`;

        try {
            const currentCount = await redis.incr(key);
            if (currentCount === 1) {
                await redis.expire(key, windowSeconds);
            }

            res.setHeader("X-RateLimit-Limit", String(maxRequests));
            res.setHeader(
                "X-RateLimit-Remaining",
                String(Math.max(0, maxRequests - currentCount))
            );

            if (currentCount > maxRequests) {
                const ttl = await redis.ttl(key);
                const retryAfter = ttl > 0 ? ttl : windowSeconds;
                res.setHeader("Retry-After", String(retryAfter));
                next(
                    AppError.tooManyRequests(
                        "Too many requests. Please try again shortly.",
                        { retryAfterSeconds: retryAfter }
                    )
                );
                return;
            }

            next();
        } catch (err) {
            // Fail open on transient Redis issues so availability/health isn't blocked
            console.warn(
                `[rateLimiter] Redis error on prefix "${prefix}":`,
                err instanceof Error ? err.message : String(err)
            );
            next();
        }
    };
}
