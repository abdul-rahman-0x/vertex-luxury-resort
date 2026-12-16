import type {
    AvailabilityQueryDto,
    CreateDiningBookingDto,
    CreateRoomBookingDto,
    CreateRoomHoldDto,
    LookupBookingsQueryDto,
} from "@vertex/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    cancelBooking,
    createDiningBooking,
    createRoomBooking,
    createRoomHold,
    getAvailability,
    getRooms,
    lookupBookings,
} from "@/lib/api-client";

const RECENT_LOOKUP_STORAGE_KEY = "vertex_recent_lookup";

export interface RecentBookingSearch {
    reference?: string;
    email?: string;
}

export function saveRecentBookingRef(entry: RecentBookingSearch): void {
    try {
        localStorage.setItem(RECENT_LOOKUP_STORAGE_KEY, JSON.stringify(entry));
    } catch {
        // Ignore storage quota / private-mode errors
    }
}

export function getRecentBookingSearch(): RecentBookingSearch | null {
    try {
        const raw = localStorage.getItem(RECENT_LOOKUP_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as unknown;
        if (typeof parsed !== "object" || parsed === null) return null;

        const record = parsed as Record<string, unknown>;
        const reference =
            typeof record.reference === "string" && record.reference.trim()
                ? record.reference.trim().toUpperCase()
                : undefined;
        const email =
            typeof record.email === "string" && record.email.trim()
                ? record.email.trim().toLowerCase()
                : undefined;

        if (!reference && !email) return null;
        return { reference, email };
    } catch {
        return null;
    }
}

export function clearRecentBookingSearch(): void {
    try {
        localStorage.removeItem(RECENT_LOOKUP_STORAGE_KEY);
    } catch {
        // Ignore storage errors
    }
}

export function useRooms() {
    return useQuery({
        queryKey: ["rooms"],
        queryFn: getRooms,
        staleTime: 5 * 60_000,
    });
}

export function useAvailability(
    params: AvailabilityQueryDto | null,
    enabled: boolean
) {
    return useQuery({
        queryKey: ["availability", params],
        queryFn: () => {
            if (!params) {
                throw new Error("Availability query parameters are required.");
            }
            return getAvailability(params);
        },
        enabled: Boolean(enabled && params),
        refetchOnWindowFocus: true,
        refetchInterval: enabled && params ? 15_000 : false,
        staleTime: 10_000,
    });
}

export function useLookupBookings(
    query: LookupBookingsQueryDto | null,
    enabled: boolean
) {
    return useQuery({
        queryKey: ["bookings", "lookup", query],
        queryFn: () => {
            if (!query) {
                throw new Error("Lookup query is required.");
            }
            return lookupBookings(query);
        },
        enabled: Boolean(enabled && query && (query.email || query.reference)),
        refetchOnWindowFocus: true,
    });
}

export function useCreateRoomHold() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (payload: CreateRoomHoldDto) => createRoomHold(payload),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["availability"] });
        },
    });
}

export function useCreateRoomBooking() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({
            payload,
            idempotencyKey,
        }: {
            payload: CreateRoomBookingDto;
            idempotencyKey: string;
        }) => createRoomBooking(payload, idempotencyKey),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["availability"] });
            void queryClient.invalidateQueries({ queryKey: ["bookings"] });
        },
    });
}

export function useCreateDiningBooking() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (payload: CreateDiningBookingDto) =>
            createDiningBooking(payload),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["bookings"] });
        },
    });
}

export function useCancelBooking() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({
            reference,
            email,
        }: {
            reference: string;
            email?: string;
        }) => cancelBooking(reference, email),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ["availability"] });
            void queryClient.invalidateQueries({ queryKey: ["bookings"] });
        },
    });
}
