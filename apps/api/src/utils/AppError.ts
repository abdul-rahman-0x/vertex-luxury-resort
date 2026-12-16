export class AppError extends Error {
    public readonly statusCode: number;
    public readonly code: string;
    public readonly details?: unknown;

    constructor(
        statusCode: number,
        code: string,
        message: string,
        details?: unknown
    ) {
        super(message);
        this.name = "AppError";
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        Object.setPrototypeOf(this, new.target.prototype);
    }

    static badRequest(
        code: string,
        message: string,
        details?: unknown
    ): AppError {
        return new AppError(400, code, message, details);
    }

    static notFound(
        message = "Requested resource was not found",
        code = "NOT_FOUND"
    ): AppError {
        return new AppError(404, code, message);
    }

    static conflict(
        code: string,
        message: string,
        details?: unknown
    ): AppError {
        return new AppError(409, code, message, details);
    }

    static tooManyRequests(
        message = "Too many requests. Please try again shortly.",
        details?: unknown
    ): AppError {
        return new AppError(429, "RATE_LIMITED", message, details);
    }

    static internal(
        message = "An unexpected internal error occurred."
    ): AppError {
        return new AppError(500, "INTERNAL_SERVER_ERROR", message);
    }
}
