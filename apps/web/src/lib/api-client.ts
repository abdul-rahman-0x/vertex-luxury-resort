import type {
    ApiErrorResponse,
    AvailabilityQueryDto,
    CreateDiningBookingDto,
    CreateRoomBookingDto,
    CreateRoomHoldDto,
    DiningBookingDto,
    HoldResponseDto,
    LookupBookingsQueryDto,
    LookupBookingsResponseDto,
    RoomAvailabilityDto,
    RoomBookingDto,
    RoomDto,
} from "@vertex/shared";

const RAW_API_BASE = import.meta.env.VITE_API_URL || "/api";
const API_BASE = RAW_API_BASE.endsWith("/")
    ? RAW_API_BASE.slice(0, -1)
    : RAW_API_BASE;

export class ApiError extends Error {
    public readonly status: number;
    public readonly code: string;
    public readonly details?: unknown;

    constructor(
        status: number,
        code: string,
        message: string,
        details?: unknown
    ) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.code = code;
        this.details = details;
        Object.setPrototypeOf(this, new.target.prototype);
    }
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
    if (typeof value !== "object" || value === null || !("error" in value)) {
        return false;
    }
    const errObj = (value as { error: unknown }).error;
    return (
        typeof errObj === "object" &&
        errObj !== null &&
        "code" in errObj &&
        typeof (errObj as { code: unknown }).code === "string" &&
        "message" in errObj &&
        typeof (errObj as { message: unknown }).message === "string"
    );
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    if (options.body && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
    }

    const response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
    });

    const text = await response.text();
    let parsed: unknown = undefined;
    if (text) {
        try {
            parsed = JSON.parse(text) as unknown;
        } catch {
            parsed = undefined;
        }
    }

    if (!response.ok) {
        if (isApiErrorResponse(parsed)) {
            throw new ApiError(
                response.status,
                parsed.error.code,
                parsed.error.message,
                parsed.error.details
            );
        }
        throw new ApiError(
            response.status,
            "HTTP_ERROR",
            response.statusText || "Request failed"
        );
    }

    return parsed as T;
}

export function formatUsdFromCents(cents: number): string {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(cents / 100);
}

export function getRooms(): Promise<{ rooms: RoomDto[] }> {
    return request<{ rooms: RoomDto[] }>("/rooms", { method: "GET" });
}

export function getAvailability(params: AvailabilityQueryDto): Promise<{
    rooms: RoomAvailabilityDto[];
    query: {
        checkIn: string;
        checkOut: string;
        guests: number;
        nights: number;
    };
}> {
    const qs = new URLSearchParams({
        checkIn: params.checkIn,
        checkOut: params.checkOut,
        guests: String(params.guests),
    });
    return request(`/rooms/availability?${qs.toString()}`, { method: "GET" });
}

export function createRoomHold(
    payload: CreateRoomHoldDto
): Promise<{ hold: HoldResponseDto }> {
    return request<{ hold: HoldResponseDto }>("/bookings/hold", {
        method: "POST",
        body: JSON.stringify(payload),
    });
}

export function createRoomBooking(
    payload: CreateRoomBookingDto,
    idempotencyKey: string
): Promise<{ booking: RoomBookingDto }> {
    return request<{ booking: RoomBookingDto }>("/bookings", {
        method: "POST",
        headers: {
            "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(payload),
    });
}

export function createDiningBooking(
    payload: CreateDiningBookingDto
): Promise<{ booking: DiningBookingDto }> {
    return request<{ booking: DiningBookingDto }>("/bookings/dining", {
        method: "POST",
        body: JSON.stringify(payload),
    });
}

export function lookupBookings(
    query: LookupBookingsQueryDto
): Promise<LookupBookingsResponseDto> {
    const qs = new URLSearchParams();
    if (query.email) {
        qs.set("email", query.email);
    }
    if (query.reference) {
        qs.set("reference", query.reference);
    }
    return request<LookupBookingsResponseDto>(
        `/bookings/lookup?${qs.toString()}`,
        { method: "GET" }
    );
}

export function cancelBooking(
    reference: string,
    email?: string
): Promise<{
    booking: {
        type: "room" | "dining";
        reference: string;
        status: "CANCELLED";
    };
}> {
    return request(`/bookings/${encodeURIComponent(reference)}/cancel`, {
        method: "PATCH",
        body: JSON.stringify(email ? { email } : {}),
    });
}
