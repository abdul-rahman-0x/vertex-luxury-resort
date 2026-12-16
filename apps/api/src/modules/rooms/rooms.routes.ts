import {
    AvailabilityQuerySchema,
    type AvailabilityQueryDto,
} from "@vertex/shared";
import {
    Router,
    type NextFunction,
    type Request,
    type RequestHandler,
    type Response,
} from "express";
import { getValidatedQuery, validate } from "../../middleware/validate";
import {
    calculateNights,
    getAvailability,
    listRooms,
} from "./rooms.service";

function asyncHandler(
    fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
): RequestHandler {
    return (req, res, next): void => {
        void fn(req, res, next).catch(next);
    };
}

export const roomsRouter = Router();

roomsRouter.get(
    "/",
    asyncHandler(async (_req, res): Promise<void> => {
        const rooms = await listRooms();
        res.status(200).json({ rooms });
    })
);

roomsRouter.get(
    "/availability",
    validate({ query: AvailabilityQuerySchema }),
    asyncHandler(async (_req, res): Promise<void> => {
        const query = getValidatedQuery<AvailabilityQueryDto>(res);
        const nights = calculateNights(query.checkIn, query.checkOut);
        const rooms = await getAvailability(query);

        res.status(200).json({
            rooms,
            query: {
                checkIn: query.checkIn,
                checkOut: query.checkOut,
                guests: query.guests,
                nights,
            },
        });
    })
);
