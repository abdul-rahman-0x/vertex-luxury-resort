import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "node",
        include: ["src/tests/**/*.test.ts"],
        fileParallelism: false,
        pool: "forks",
        poolOptions: {
            forks: {
                singleFork: true,
            },
        },
        testTimeout: 20_000,
        hookTimeout: 20_000,
        env: {
            NODE_ENV: "test",
        },
    },
});
