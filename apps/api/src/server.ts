import { createApp } from "./app";
import { closeDb } from "./config/db";
import { env } from "./config/env";
import { closeRedis } from "./config/redis";

const app = createApp();

const server = app.listen(env.PORT, () => {
    console.info(
        `[api] Vertex Luxury Resort API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`
    );
});

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
    if (isShuttingDown) {
        return;
    }
    isShuttingDown = true;

    console.info(`[api] Received ${signal}. Shutting down gracefully...`);

    const forceExitTimer = setTimeout(() => {
        console.error("[api] Forced shutdown after timeout.");
        process.exit(1);
    }, 10_000);
    forceExitTimer.unref();

    await new Promise<void>((resolve) => {
        server.close(() => {
            resolve();
        });
    });

    await Promise.allSettled([closeDb(), closeRedis()]);
    clearTimeout(forceExitTimer);
    console.info("[api] Shutdown complete.");
    process.exit(0);
}

process.on("SIGINT", () => {
    void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
});
