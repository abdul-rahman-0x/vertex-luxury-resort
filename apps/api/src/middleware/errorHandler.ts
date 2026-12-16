import type { ApiErrorResponse } from "@vertex/shared";
import type {
    ErrorRequestHandler,
    NextFunction,
    Request,
    RequestHandler,
    Response,
} from "express";
import { ZodError } from "zod";
import { env } from "../config/env";
import { AppError } from "../utils/AppError";

interface PgErrorInfo {
    code?: string;
    constraint?: string;
    detail?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function extractPgErrorInfo(err: unknown, depth = 0): PgErrorInfo | null {
    if (!isRecord(err) || depth > 3) {
        return null;
    }

    const code = typeof err.code === "string" ? err.code : undefined;
    const constraint =
        typeof err.constraint === "string" ? err.constraint : undefined;
    const detail = typeof err.detail === "string" ? err.detail : undefined;

    if (code) {
        return { code, constraint, detail };
    }

    if ("cause" in err) {
        return extractPgErrorInfo(err.cause, depth + 1);
    }

    return null;
}

function sendError(
    res: Response,
    statusCode: number,
    payload: ApiErrorResponse
): void {
    res.status(statusCode).json(payload);
}

export const notFoundHandler: RequestHandler = (
    req: Request,
    res: Response
): void => {
    sendError(res, 404, {
        error: {
            code: "NOT_FOUND",
            message: `Route ${req.method} ${req.originalUrl} was not found.`,
        },
    });
};

export const errorHandler: ErrorRequestHandler = (
    err: unknown,
    _req: Request,
    res: Response,
    next: NextFunction
): void => {
    if (res.headersSent) {
        next(err);
        return;
    }

    if (err instanceof AppError) {
        sendError(res, err.statusCode, {
            error: {
                code: err.code,
                message: err.message,
                ...(err.details !== undefined ? { details: err.details } : {}),
            },
        });
        return;
    }

    if (err instanceof ZodError) {
        sendError(res, 400, {
            error: {
                code: "VALIDATION_ERROR",
                message: "Request validation failed.",
                details: err.flatten().fieldErrors,
            },
        });
        return;
    }

    if (err instanceof SyntaxError && "body" in err) {
        sendError(res, 400, {
            error: {
                code: "INVALID_JSON",
                message: "Malformed JSON request body.",
            },
        });
        return;
    }

    const pgInfo = extractPgErrorInfo(err);
    if (pgInfo?.code === "23P01") {
        sendError(res, 409, {
            error: {
                code: "BOOKING_CONFLICT",
                message: "This suite is already reserved or held for the selected dates.",
            },
        });
        return;
    }

    if (pgInfo?.code === "23505") {
        sendError(res, 409, {
            error: {
                code: "DUPLICATE_RESOURCE",
                message: "A resource with this unique identifier already exists.",
            },
        });
        return;
    }

    if (pgInfo?.code === "23514") {
        sendError(res, 400, {
            error: {
                code: "INVALID_DATE_RANGE",
                message: "The provided dates violate booking range constraints.",
            },
        });
        return;
    }

    if (pgInfo?.code === "23503") {
        sendError(res, 400, {
            error: {
                code: "INVALID_REFERENCE",
                message: "Referenced resource does not exist.",
            },
        });
        return;
    }

    if (env.NODE_ENV !== "test") {
        console.error("[api] Unhandled error:", err);
    }

    sendError(res, 500, {
        error: {
            code: "INTERNAL_SERVER_ERROR",
            message: "An unexpected internal error occurred.",
        },
    });
};
