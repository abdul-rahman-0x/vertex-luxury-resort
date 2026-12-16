import Redis from "ioredis";
import { env } from "./env";

export const redis = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
});

redis.on("ready", () => {
    if (env.NODE_ENV !== "test") {
        console.info("[redis] Connected and ready");
    }
});

redis.on("error", (err) => {
    console.error("[redis] Connection error:", err.message);
});

export async function closeRedis(): Promise<void> {
    if (redis.status === "end") {
        return;
    }
    await redis.quit();
}
