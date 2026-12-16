import { config } from "dotenv";
import { z } from "zod";

// Load root .env when running inside apps/api; falls back to local .env without overriding existing Docker/CI vars.
config({ path: "../../.env" });
config();

const EnvSchema = z.object({
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    NODE_ENV: z
        .enum(["development", "test", "production"])
        .default("development"),
    CORS_ORIGIN: z.string().min(1).default("http://localhost:8080"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    REDIS_URL: z.string().min(1, "REDIS_URL is required"),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
    console.error(
        "[env] Invalid environment configuration:",
        parsed.error.flatten().fieldErrors
    );
    throw new Error("Invalid environment configuration");
}

export const env = parsed.data;
export type Env = z.infer<typeof EnvSchema>;
