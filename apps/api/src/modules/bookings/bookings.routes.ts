import {
    CreateDiningBookingSchema,
    CreateRoomBookingSchema,
    CreateRoomHoldSchema,
    LookupBookingsQuerySchema,
} from "@vertex/shared";
import {
    Router,
    type NextFunction,
    type Request,
    type RequestHandler,
    type Response,
} from "express";
import { z } from "zod";
import { createRateLimiter } from "../../middleware/rateLimiter";
import { validate } from "../../middleware/validate";
import {
    cancelBookingHandler,
    createDiningBookingHandler,
    createHoldHandler,
    createRoomBookingHandler,
    lookupBookingsHandler,
} from "./bookings.controller";

function asyncHandler(
    fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
    return (req, res, next): void => {
        void fn(req, res, next).catch(next);
    };
}

const CancelBookingParamsSchema = z.object({
    reference: z.string().trim().toUpperCase().min(3).max(16),
});

const CancelBookingBodySchema = z
    .object({
        email: z.string().trim().toLowerCase().email().optional(),
    })
    .optional()
    .default({});

const bookingWriteLimiter = createRateLimiter({
    prefix: "bookings-write",
    windowSeconds: 60,
    maxRequests: 25,
});

export const bookingsRouter = Router();

bookingsRouter.post(
    "/hold",
    bookingWriteLimiter,
    validate({ body: CreateRoomHoldSchema }),
    asyncHandler(createHoldHandler)
);

bookingsRouter.post(
    "/",
    bookingWriteLimiter,
    validate({ body: CreateRoomBookingSchema }),
    asyncHandler(createRoomBookingHandler)
);

bookingsRouter.post(
    "/dining",
    bookingWriteLimiter,
    validate({ body: CreateDiningBookingSchema }),
    asyncHandler(createDiningBookingHandler)
);

bookingsRouter.get(
    "/lookup",
    validate({ query: LookupBookingsQuerySchema }),
    asyncHandler(lookupBookingsHandler)
);

bookingsRouter.patch(
    "/:reference/cancel",
    bookingWriteLimiter,
    validate({
        params: CancelBookingParamsSchema,
        body: CancelBookingBodySchema,
    }),
    asyncHandler(cancelBookingHandler)
);
