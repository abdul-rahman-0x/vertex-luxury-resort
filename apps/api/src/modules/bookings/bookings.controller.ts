import type {
    CreateDiningBookingDto,
    CreateRoomBookingDto,
    CreateRoomHoldDto,
    LookupBookingsQueryDto,
} from "@vertex/shared";
import type { Request, Response } from "express";
import {
    getValidatedBody,
    getValidatedParams,
    getValidatedQuery,
} from "../../middleware/validate";
import {
    cancelBooking,
    createDiningBooking,
    createRoomBooking,
    createRoomHold,
    lookupBookings,
} from "./bookings.service";

export interface CancelBookingParams {
    reference: string;
}

export interface CancelBookingBody {
    email?: string;
}

export async function createHoldHandler(
    _req: Request,
    res: Response
): Promise<void> {
    const body = getValidatedBody<CreateRoomHoldDto>(res);
    const hold = await createRoomHold(body);
    res.status(201).json({ hold });
}

export async function createRoomBookingHandler(
    req: Request,
    res: Response
): Promise<void> {
    const body = getValidatedBody<CreateRoomBookingDto>(res);
    const idempotencyKey = req.header("Idempotency-Key");
    const { booking, statusCode } = await createRoomBooking(body, idempotencyKey);
    res.status(statusCode).json({ booking });
}

export async function createDiningBookingHandler(
    _req: Request,
    res: Response
): Promise<void> {
    const body = getValidatedBody<CreateDiningBookingDto>(res);
    const booking = await createDiningBooking(body);
    res.status(201).json({ booking });
}

export async function lookupBookingsHandler(
    _req: Request,
    res: Response
): Promise<void> {
    const query = getValidatedQuery<LookupBookingsQueryDto>(res);
    const results = await lookupBookings(query);
    res.status(200).json(results);
}

export async function cancelBookingHandler(
    _req: Request,
    res: Response
): Promise<void> {
    const { reference } = getValidatedParams<CancelBookingParams>(res);
    const { email } = getValidatedBody<CancelBookingBody>(res);
    const booking = await cancelBooking(reference, email);
    res.status(200).json({ booking });
}
