import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { addDays, format, startOfDay } from "date-fns";
import {
    AlertCircle,
    ArrowLeft,
    CheckCircle2,
    Download,
    Loader2,
    Timer,
    X,
} from "lucide-react";
import {
    CreateDiningBookingSchema,
    CreateRoomBookingSchema,
    DINING_TIME_SLOTS,
    type AvailabilityQueryDto,
    type DiningTimeSlot,
    type HoldResponseDto,
    type RoomAvailabilityDto,
} from "@vertex/shared";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    saveRecentBookingRef,
    useAvailability,
    useCreateDiningBooking,
    useCreateRoomBooking,
    useCreateRoomHold,
} from "@/hooks/useBookingQueries";
import { ApiError, formatUsdFromCents } from "@/lib/api-client";
import {
    generateBookingPDF,
    type ReceiptBooking,
} from "@/lib/generateBookingPDF";
import { cn } from "@/lib/utils";

interface BookingModalProps {
    open: boolean;
    onClose: () => void;
    type: "room" | "table";
}

type ModalStep = "select" | "confirm" | "success";

function formatCountdown(msRemaining: number): string {
    const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function getReadableErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
        return err.message;
    }
    if (err instanceof Error) {
        return err.message;
    }
    return "An unexpected error occurred. Please try again.";
}

const BookingModal = ({ open, onClose, type }: BookingModalProps) => {
    const navigate = useNavigate();

    const [step, setStep] = useState<ModalStep>("select");
    const [errorBanner, setErrorBanner] = useState<string | null>(null);

    // Room state
    const [checkInDate, setCheckInDate] = useState<Date>(() =>
        addDays(startOfDay(new Date()), 1)
    );
    const [checkOutDate, setCheckOutDate] = useState<Date>(() =>
        addDays(startOfDay(new Date()), 3)
    );
    const [isCheckInOpen, setIsCheckInOpen] = useState(false);
    const [isCheckOutOpen, setIsCheckOutOpen] = useState(false);
    const [roomGuests, setRoomGuests] = useState("2");
    const [selectedRoomId, setSelectedRoomId] = useState<string>("");
    const [activeHold, setActiveHold] = useState<HoldResponseDto | null>(null);
    const [heldRoomSnapshot, setHeldRoomSnapshot] =
        useState<RoomAvailabilityDto | null>(null);
    const [idempotencyKey, setIdempotencyKey] = useState<string>("");
    const [nowMs, setNowMs] = useState(() => Date.now());

    // Guest details (shared between room confirm & dining form)
    const [guestName, setGuestName] = useState("");
    const [guestEmail, setGuestEmail] = useState("");

    // Dining state
    const [diningGuests, setDiningGuests] = useState("2");
    const [diningDate, setDiningDate] = useState<Date>(() =>
        startOfDay(new Date())
    );
    const [isDiningCalendarOpen, setIsDiningCalendarOpen] = useState(false);
    const [diningTimeSlot, setDiningTimeSlot] = useState<DiningTimeSlot | "">("");

    // Confirmed receipt
    const [confirmedReceipt, setConfirmedReceipt] =
        useState<ReceiptBooking | null>(null);

    const createHoldMutation = useCreateRoomHold();
    const createRoomBookingMutation = useCreateRoomBooking();
    const createDiningMutation = useCreateDiningBooking();

    // Reset modal state whenever opened
    useEffect(() => {
        if (open) {
            const tomorrow = addDays(startOfDay(new Date()), 1);
            setStep("select");
            setErrorBanner(null);
            setCheckInDate(tomorrow);
            setCheckOutDate(addDays(tomorrow, 2));
            setIsCheckInOpen(false);
            setIsCheckOutOpen(false);
            setRoomGuests("2");
            setSelectedRoomId("");
            setActiveHold(null);
            setHeldRoomSnapshot(null);
            setIdempotencyKey("");
            setGuestName("");
            setGuestEmail("");
            setDiningGuests("2");
            setDiningDate(startOfDay(new Date()));
            setIsDiningCalendarOpen(false);
            setDiningTimeSlot("");
            setConfirmedReceipt(null);
        }
    }, [open, type]);

    // Countdown tick while holding a suite
    useEffect(() => {
        if (!open || step !== "confirm" || !activeHold) {
            return;
        }

        setNowMs(Date.now());
        const intervalId = window.setInterval(() => {
            setNowMs(Date.now());
        }, 1000);

        return () => window.clearInterval(intervalId);
    }, [open, step, activeHold]);

    const availabilityParams: AvailabilityQueryDto | null = useMemo(() => {
        if (type !== "room" || !checkInDate || !checkOutDate) {
            return null;
        }
        const checkIn = format(checkInDate, "yyyy-MM-dd");
        const checkOut = format(checkOutDate, "yyyy-MM-dd");
        if (checkOut <= checkIn) {
            return null;
        }
        return {
            checkIn,
            checkOut,
            guests: Number(roomGuests) || 2,
        };
    }, [type, checkInDate, checkOutDate, roomGuests]);

    const availabilityQuery = useAvailability(
        availabilityParams,
        open && type === "room" && step === "select"
    );

    const rooms = useMemo(
        () => availabilityQuery.data?.rooms ?? [],
        [availabilityQuery.data?.rooms]
    );

    // Auto-clear selected room if it becomes unavailable on refetch
    useEffect(() => {
        if (!selectedRoomId || rooms.length === 0) return;
        const match = rooms.find((r) => r.id === selectedRoomId);
        if (!match || !match.available) {
            setSelectedRoomId("");
        }
    }, [rooms, selectedRoomId]);

    const selectedRoom = useMemo(
        () => rooms.find((r) => r.id === selectedRoomId) ?? null,
        [rooms, selectedRoomId]
    );

    const holdRemainingMs = activeHold
        ? new Date(activeHold.expiresAt).getTime() - nowMs
        : 0;
    const isHoldExpired = Boolean(activeHold && holdRemainingMs <= 0);

    const handleHoldRoom = async (): Promise<void> => {
        if (!selectedRoom || !availabilityParams) {
            setErrorBanner("Please select an available suite and valid dates.");
            return;
        }

        setErrorBanner(null);

        try {
            const response = await createHoldMutation.mutateAsync({
                roomId: selectedRoom.id,
                checkIn: availabilityParams.checkIn,
                checkOut: availabilityParams.checkOut,
                guests: availabilityParams.guests,
            });

            setActiveHold(response.hold);
            setHeldRoomSnapshot(selectedRoom);
            setIdempotencyKey(crypto.randomUUID());
            setStep("confirm");
        } catch (err) {
            setErrorBanner(getReadableErrorMessage(err));
            void availabilityQuery.refetch();
        }
    };

    const handleConfirmRoomBooking = async (
        e: React.FormEvent
    ): Promise<void> => {
        e.preventDefault();
        if (!activeHold) return;

        setErrorBanner(null);

        const payload = {
            roomId: activeHold.roomId,
            holdToken: activeHold.holdToken,
            guestName,
            guestEmail,
            checkIn: activeHold.checkIn,
            checkOut: activeHold.checkOut,
            guests: activeHold.guests,
        };

        const validated = CreateRoomBookingSchema.safeParse(payload);
        if (!validated.success) {
            const firstIssue = validated.error.issues[0];
            setErrorBanner(
                firstIssue?.message ?? "Please verify your guest information."
            );
            return;
        }

        try {
            const key = idempotencyKey || crypto.randomUUID();
            if (!idempotencyKey) {
                setIdempotencyKey(key);
            }

            const { booking } = await createRoomBookingMutation.mutateAsync({
                payload: validated.data,
                idempotencyKey: key,
            });

            saveRecentBookingRef({
                reference: booking.reference,
                email: booking.guestEmail,
            });
            setConfirmedReceipt({ kind: "room", booking });
            setStep("success");
        } catch (err) {
            setErrorBanner(getReadableErrorMessage(err));
        }
    };

    const handleCreateDiningBooking = async (
        e: React.FormEvent
    ): Promise<void> => {
        e.preventDefault();
        setErrorBanner(null);

        if (!diningTimeSlot) {
            setErrorBanner("Please choose a preferred dining time slot.");
            return;
        }

        const payload = {
            guestName,
            guestEmail,
            date: format(diningDate, "yyyy-MM-dd"),
            timeSlot: diningTimeSlot,
            guests: Number(diningGuests) || 2,
        };

        const validated = CreateDiningBookingSchema.safeParse(payload);
        if (!validated.success) {
            const firstIssue = validated.error.issues[0];
            setErrorBanner(
                firstIssue?.message ?? "Please fill in all dining reservation fields."
            );
            return;
        }

        try {
            const { booking } = await createDiningMutation.mutateAsync(
                validated.data
            );

            saveRecentBookingRef({
                reference: booking.reference,
                email: booking.guestEmail,
            });
            setConfirmedReceipt({ kind: "dining", booking });
            setStep("success");
        } catch (err) {
            setErrorBanner(getReadableErrorMessage(err));
        }
    };

    const inputClasses =
        "w-full bg-transparent border-b border-white/20 rounded-none px-0 py-1 focus:border-white transition-colors outline-none text-white text-lg placeholder:text-white/20";
    const labelClasses =
        "text-[10px] uppercase tracking-[0.1em] text-white/40 mt-1 block mb-2";

    return (
        <Dialog open={open} onOpenChange={onClose}>
            <DialogContent className="w-[92vw] sm:max-w-2xl bg-[#0a0a0a] border border-white/10 p-0 overflow-hidden shadow-2xl rounded-sm max-h-[92vh] overflow-y-auto">
                <DialogTitle className="sr-only">
                    {type === "room" ? "Reserve a Suite" : "Book a Table"}
                </DialogTitle>

                <button
                    type="button"
                    aria-label="Close booking dialog"
                    onClick={onClose}
                    className="absolute right-4 top-4 text-white/50 hover:text-white z-50">
                    <X className="w-6 h-6" />
                </button>

                <div className="p-6 md:p-10">
                    {/* --- ERROR BANNER --- */}
                    {errorBanner && (
                        <div className="mb-6 flex items-start gap-3 border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200 rounded-sm">
                            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                            <span>{errorBanner}</span>
                        </div>
                    )}

                    {/* --- ROOM FLOW: STEP 1 (DATES + AVAILABILITY) --- */}
                    {type === "room" && step === "select" && (
                        <div className="animate-in fade-in duration-500">
                            <h2 className="text-3xl md:text-4xl tracking-tight text-white mb-8 uppercase">
                                RESERVE A SUITE
                            </h2>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-6 mb-8">
                                {/* Check-In */}
                                <div className="flex flex-col">
                                    <Popover open={isCheckInOpen} onOpenChange={setIsCheckInOpen}>
                                        <PopoverTrigger asChild>
                                            <button
                                                type="button"
                                                className={cn(inputClasses, "text-left text-base")}>
                                                {format(checkInDate, "dd MMM yyyy")}
                                            </button>
                                        </PopoverTrigger>
                                        <PopoverContent
                                            className="bg-black border-white/20 p-0 text-white"
                                            align="start">
                                            <Calendar
                                                mode="single"
                                                selected={checkInDate}
                                                onSelect={(d) => {
                                                    if (!d) return;
                                                    const normalized = startOfDay(d);
                                                    setCheckInDate(normalized);
                                                    if (normalized >= checkOutDate) {
                                                        setCheckOutDate(addDays(normalized, 1));
                                                    }
                                                    setIsCheckInOpen(false);
                                                }}
                                                disabled={(d) => d < startOfDay(new Date())}
                                                className="bg-black text-white"
                                            />
                                        </PopoverContent>
                                    </Popover>
                                    <label className={labelClasses}>Check-In Date</label>
                                </div>

                                {/* Check-Out */}
                                <div className="flex flex-col">
                                    <Popover
                                        open={isCheckOutOpen}
                                        onOpenChange={setIsCheckOutOpen}>
                                        <PopoverTrigger asChild>
                                            <button
                                                type="button"
                                                className={cn(inputClasses, "text-left text-base")}>
                                                {format(checkOutDate, "dd MMM yyyy")}
                                            </button>
                                        </PopoverTrigger>
                                        <PopoverContent
                                            className="bg-black border-white/20 p-0 text-white"
                                            align="start">
                                            <Calendar
                                                mode="single"
                                                selected={checkOutDate}
                                                onSelect={(d) => {
                                                    if (!d) return;
                                                    setCheckOutDate(startOfDay(d));
                                                    setIsCheckOutOpen(false);
                                                }}
                                                disabled={(d) =>
                                                    startOfDay(d) <= startOfDay(checkInDate)
                                                }
                                                className="bg-black text-white"
                                            />
                                        </PopoverContent>
                                    </Popover>
                                    <label className={labelClasses}>Check-Out Date</label>
                                </div>

                                {/* Guests */}
                                <div className="flex flex-col">
                                    <Select value={roomGuests} onValueChange={setRoomGuests}>
                                        <SelectTrigger className="border-0 border-b border-white/20 rounded-none bg-transparent px-0 text-base h-auto py-1 focus:ring-0 text-white shadow-none">
                                            <SelectValue placeholder="GUESTS" />
                                        </SelectTrigger>
                                        <SelectContent className="bg-[#111] border-white/10 text-white">
                                            {[1, 2, 3, 4].map((n) => (
                                                <SelectItem
                                                    key={n}
                                                    value={n.toString()}
                                                    className="text-white focus:bg-white/10 cursor-pointer">
                                                    {n} {n === 1 ? "Guest" : "Guests"}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <label className={labelClasses}>Party Size</label>
                                </div>
                            </div>

                            {/* Live Suite Availability */}
                            <div className="space-y-3 mb-8">
                                <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.2em] text-white/40">
                                    <span>Available Residences</span>
                                    {availabilityQuery.data?.query && (
                                        <span className="text-vertex-gold">
                                            {availabilityQuery.data.query.nights}{" "}
                                            {availabilityQuery.data.query.nights === 1
                                                ? "Night"
                                                : "Nights"}
                                        </span>
                                    )}
                                </div>

                                {availabilityQuery.isLoading && (
                                    <div className="flex items-center justify-center py-10 text-white/40 text-xs uppercase tracking-widest gap-2">
                                        <Loader2 className="w-4 h-4 animate-spin text-vertex-gold" />
                                        Checking live suite inventory...
                                    </div>
                                )}

                                {availabilityQuery.isError && (
                                    <div className="border border-red-500/30 bg-red-500/10 p-4 rounded-sm flex items-center justify-between text-xs text-red-200">
                                        <span>
                                            {getReadableErrorMessage(availabilityQuery.error)}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => void availabilityQuery.refetch()}
                                            className="uppercase tracking-widest text-[10px] underline ml-4">
                                            Retry
                                        </button>
                                    </div>
                                )}

                                {!availabilityQuery.isLoading &&
                                    !availabilityQuery.isError &&
                                    rooms.map((room) => {
                                        const isSelected = selectedRoomId === room.id;
                                        const guestsNum = Number(roomGuests) || 2;
                                        const capacityExceeded = room.maxGuests < guestsNum;

                                        let statusText = "Unavailable";
                                        if (room.available) {
                                            statusText = "Available";
                                        } else if (capacityExceeded) {
                                            statusText = `Max ${room.maxGuests} Guests`;
                                        } else if (room.heldUntil) {
                                            statusText = `Held until ${format(new Date(room.heldUntil), "HH:mm")}`;
                                        }

                                        return (
                                            <button
                                                key={room.id}
                                                type="button"
                                                disabled={!room.available}
                                                onClick={() => {
                                                    setErrorBanner(null);
                                                    setSelectedRoomId(room.id);
                                                }}
                                                className={cn(
                                                    "w-full text-left p-4 rounded-sm border transition-all duration-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                                                    room.available
                                                        ? isSelected
                                                            ? "bg-white/[0.06] border-vertex-gold"
                                                            : "bg-[#111] border-white/10 hover:border-white/30"
                                                        : "bg-[#0d0d0d] border-white/5 opacity-45 cursor-not-allowed"
                                                )}>
                                                <div>
                                                    <div className="flex items-center gap-3">
                                                        <span className="text-sm md:text-base font-medium uppercase tracking-wider text-white">
                                                            {room.name}
                                                        </span>
                                                        <span
                                                            className={cn(
                                                                "text-[9px] uppercase tracking-[0.2em] px-2 py-0.5 rounded-sm border",
                                                                room.available
                                                                    ? "border-vertex-gold/40 text-vertex-gold bg-vertex-gold/10"
                                                                    : "border-white/10 text-white/50 bg-white/5"
                                                            )}>
                                                            {statusText}
                                                        </span>
                                                    </div>
                                                    <p className="text-[11px] text-white/40 mt-1">
                                                        {room.sizeSqm}m² • {room.feature} • {room.view}
                                                    </p>
                                                </div>

                                                <div className="sm:text-right shrink-0">
                                                    <div className="text-base font-medium text-white">
                                                        {formatUsdFromCents(room.totalPriceCents)}
                                                    </div>
                                                    <div className="text-[10px] text-white/40 uppercase tracking-wider">
                                                        {formatUsdFromCents(room.pricePerNightCents)} / night
                                                    </div>
                                                </div>
                                            </button>
                                        );
                                    })}
                            </div>

                            <div className="flex justify-center">
                                <Button
                                    type="button"
                                    disabled={!selectedRoom || createHoldMutation.isPending}
                                    onClick={() => void handleHoldRoom()}
                                    className="w-full max-w-md h-12 md:h-14 rounded-full border border-white/30 bg-transparent hover:bg-white hover:text-black text-white text-[13px] tracking-[0.25em] transition-all duration-500 uppercase font-normal disabled:opacity-30">
                                    {createHoldMutation.isPending ? (
                                        <Loader2 className="animate-spin w-5 h-5" />
                                    ) : (
                                        "Hold Suite & Continue"
                                    )}
                                </Button>
                            </div>
                        </div>
                    )}

                    {/* --- ROOM FLOW: STEP 2 (10-MIN HOLD + GUEST DETAILS) --- */}
                    {type === "room" && step === "confirm" && activeHold && (
                        <form
                            onSubmit={(e) => void handleConfirmRoomBooking(e)}
                            className="animate-in fade-in duration-500">
                            <button
                                type="button"
                                onClick={() => {
                                    setErrorBanner(null);
                                    setStep("select");
                                }}
                                className="flex items-center gap-2 text-[10px] uppercase tracking-[0.25em] text-white/50 hover:text-white mb-6 transition-colors">
                                <ArrowLeft className="w-3.5 h-3.5" />
                                Change Suite / Dates
                            </button>

                            <h2 className="text-2xl md:text-3xl tracking-tight text-white mb-4 uppercase">
                                COMPLETE RESERVATION
                            </h2>

                            {/* 10-Min Redis Hold Countdown */}
                            <div
                                className={cn(
                                    "mb-8 flex items-center justify-between px-4 py-3 rounded-sm border text-xs",
                                    isHoldExpired
                                        ? "border-red-500/40 bg-red-500/10 text-red-200"
                                        : "border-vertex-gold/30 bg-vertex-gold/5 text-vertex-gold"
                                )}>
                                <div className="flex items-center gap-2.5">
                                    <Timer className="w-4 h-4 shrink-0" />
                                    {isHoldExpired ? (
                                        <span>
                                            Your 10-minute checkout hold has expired. Please re-check
                                            availability.
                                        </span>
                                    ) : (
                                        <span>
                                            Suite locked exclusively for your checkout window.
                                        </span>
                                    )}
                                </div>
                                {!isHoldExpired && (
                                    <span className="font-mono font-semibold text-sm tracking-wider ml-4">
                                        {formatCountdown(holdRemainingMs)}
                                    </span>
                                )}
                            </div>

                            {/* Authoritative Summary */}
                            <div className="mb-8 p-4 bg-[#111] border border-white/10 rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                <div>
                                    <p className="text-sm font-medium uppercase tracking-wider text-white">
                                        {heldRoomSnapshot?.name ?? "Selected Suite"}
                                    </p>
                                    <p className="text-xs text-white/50 mt-1">
                                        {activeHold.checkIn} → {activeHold.checkOut} •{" "}
                                        {activeHold.nights}{" "}
                                        {activeHold.nights === 1 ? "Night" : "Nights"} •{" "}
                                        {activeHold.guests}{" "}
                                        {activeHold.guests === 1 ? "Guest" : "Guests"}
                                    </p>
                                </div>
                                <div className="sm:text-right">
                                    <p className="text-[10px] uppercase tracking-[0.2em] text-white/40">
                                        Verified Total
                                    </p>
                                    <p className="text-xl font-semibold text-vertex-gold">
                                        {formatUsdFromCents(activeHold.totalPriceCents)}
                                    </p>
                                </div>
                            </div>

                            {isHoldExpired ? (
                                <div className="flex justify-center mt-8">
                                    <Button
                                        type="button"
                                        onClick={() => {
                                            setErrorBanner(null);
                                            setActiveHold(null);
                                            setStep("select");
                                            void availabilityQuery.refetch();
                                        }}
                                        className="w-full max-w-md h-12 rounded-full border border-white/30 bg-transparent hover:bg-white hover:text-black text-white text-xs tracking-[0.25em] uppercase">
                                        Re-check Availability
                                    </Button>
                                </div>
                            ) : (
                                <>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-8">
                                        <div className="flex flex-col">
                                            <input
                                                required
                                                type="text"
                                                placeholder="YOUR FULL NAME"
                                                className={inputClasses}
                                                value={guestName}
                                                onChange={(e) => setGuestName(e.target.value)}
                                            />
                                            <label className={labelClasses}>
                                                Primary Guest Name
                                            </label>
                                        </div>

                                        <div className="flex flex-col">
                                            <input
                                                required
                                                type="email"
                                                placeholder="GUEST@EXAMPLE.COM"
                                                className={inputClasses}
                                                value={guestEmail}
                                                onChange={(e) => setGuestEmail(e.target.value)}
                                            />
                                            <label className={labelClasses}>
                                                Confirmation Email
                                            </label>
                                        </div>
                                    </div>

                                    <div className="mt-14 mb-4 flex justify-center">
                                        <Button
                                            type="submit"
                                            disabled={createRoomBookingMutation.isPending}
                                            className="w-full max-w-md h-12 md:h-14 rounded-full border border-white/30 bg-transparent hover:bg-white hover:text-black text-white text-[14px] tracking-[0.25em] transition-all duration-500 uppercase font-normal">
                                            {createRoomBookingMutation.isPending ? (
                                                <Loader2 className="animate-spin w-5 h-5" />
                                            ) : (
                                                "Confirm Reservation"
                                            )}
                                        </Button>
                                    </div>
                                </>
                            )}
                        </form>
                    )}

                    {/* --- DINING FLOW --- */}
                    {type === "table" && step !== "success" && (
                        <form
                            onSubmit={(e) => void handleCreateDiningBooking(e)}
                            className="animate-in fade-in duration-500">
                            <h2 className="text-3xl md:text-4xl tracking-tight text-white mb-10 uppercase">
                                BOOK A TABLE
                            </h2>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-8">
                                {/* 1. Name */}
                                <div className="flex flex-col">
                                    <input
                                        required
                                        type="text"
                                        placeholder="YOUR NAME"
                                        className={inputClasses}
                                        value={guestName}
                                        onChange={(e) => setGuestName(e.target.value)}
                                    />
                                    <label className={labelClasses}>
                                        Who should we reserve the table for?
                                    </label>
                                </div>

                                {/* 2. Email */}
                                <div className="flex flex-col">
                                    <input
                                        required
                                        type="email"
                                        placeholder="GUEST@EXAMPLE.COM"
                                        className={inputClasses}
                                        value={guestEmail}
                                        onChange={(e) => setGuestEmail(e.target.value)}
                                    />
                                    <label className={labelClasses}>Confirmation Email</label>
                                </div>

                                {/* 3. Guests */}
                                <div className="flex flex-col">
                                    <Select value={diningGuests} onValueChange={setDiningGuests}>
                                        <SelectTrigger className="border-0 border-b border-white/20 rounded-none bg-transparent px-0 text-lg h-auto py-1 focus:ring-0 text-white shadow-none">
                                            <SelectValue placeholder="NUMBER OF PEOPLE" />
                                        </SelectTrigger>
                                        <SelectContent className="bg-[#111] border-white/10 text-white">
                                            {[1, 2, 3, 4, 6, 8, 10].map((n) => (
                                                <SelectItem
                                                    key={n}
                                                    value={n.toString()}
                                                    className="text-white focus:bg-white/10 cursor-pointer">
                                                    {n} {n === 1 ? "Person" : "People"}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <label className={labelClasses}>Guests count</label>
                                </div>

                                {/* 4. Time Slot */}
                                <div className="flex flex-col">
                                    <Select
                                        value={diningTimeSlot}
                                        onValueChange={(v) =>
                                            setDiningTimeSlot(v as DiningTimeSlot)
                                        }>
                                        <SelectTrigger className="border-0 border-b border-white/20 rounded-none bg-transparent px-0 text-lg h-auto py-1 focus:ring-0 text-white uppercase shadow-none">
                                            <SelectValue placeholder="SELECT TIME" />
                                        </SelectTrigger>
                                        <SelectContent className="bg-[#111] border-white/10 text-white">
                                            {DINING_TIME_SLOTS.map((slot) => (
                                                <SelectItem
                                                    key={slot}
                                                    value={slot}
                                                    className="text-white focus:bg-white/10 cursor-pointer">
                                                    {slot}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <label className={labelClasses}>Preferred Time</label>
                                </div>

                                {/* 5. Date */}
                                <div className="flex flex-col md:col-span-2">
                                    <Popover
                                        open={isDiningCalendarOpen}
                                        onOpenChange={setIsDiningCalendarOpen}>
                                        <PopoverTrigger asChild>
                                            <button
                                                type="button"
                                                className={cn(inputClasses, "text-left")}>
                                                {format(diningDate, "dd/MM/yyyy")}
                                            </button>
                                        </PopoverTrigger>
                                        <PopoverContent
                                            className="bg-black border-white/20 p-0 text-white"
                                            align="start">
                                            <Calendar
                                                mode="single"
                                                selected={diningDate}
                                                onSelect={(d) => {
                                                    if (!d) return;
                                                    setDiningDate(startOfDay(d));
                                                    setIsDiningCalendarOpen(false);
                                                }}
                                                disabled={(d) => d < startOfDay(new Date())}
                                                className="bg-black text-white"
                                            />
                                        </PopoverContent>
                                    </Popover>
                                    <label className={labelClasses}>What date to book?</label>
                                </div>
                            </div>

                            <div className="mt-14 mb-4 flex justify-center">
                                <Button
                                    type="submit"
                                    disabled={createDiningMutation.isPending}
                                    className="w-full max-w-md h-12 md:h-14 rounded-full border border-white/30 bg-transparent hover:bg-white hover:text-black text-white text-[15px] tracking-[0.3em] transition-all duration-500 uppercase font-normal">
                                    {createDiningMutation.isPending ? (
                                        <Loader2 className="animate-spin w-5 h-5" />
                                    ) : (
                                        "Make a Reservation"
                                    )}
                                </Button>
                            </div>
                        </form>
                    )}

                    {/* --- SUCCESS VIEW --- */}
                    {step === "success" && confirmedReceipt && (
                        <div className="flex flex-col items-center justify-center py-6 animate-in fade-in zoom-in-95 duration-500 text-center">
                            <CheckCircle2 className="w-14 h-14 text-vertex-gold font-thin mb-4" />
                            <h3 className="text-xl font-light tracking-widest text-white uppercase mb-2">
                                Confirmed
                            </h3>
                            <p className="font-mono text-sm text-vertex-gold tracking-widest mb-4">
                                REF: {confirmedReceipt.booking.reference}
                            </p>

                            {confirmedReceipt.kind === "room" ? (
                                <div className="text-xs text-white/60 space-y-1 mb-8">
                                    <p className="text-white uppercase tracking-wider font-medium">
                                        {confirmedReceipt.booking.roomName}
                                    </p>
                                    <p>
                                        {confirmedReceipt.booking.checkIn} →{" "}
                                        {confirmedReceipt.booking.checkOut} (
                                        {confirmedReceipt.booking.nights}{" "}
                                        {confirmedReceipt.booking.nights === 1 ? "Night" : "Nights"})
                                    </p>
                                    <p className="text-vertex-gold font-medium pt-1">
                                        Verified Total:{" "}
                                        {formatUsdFromCents(
                                            confirmedReceipt.booking.totalPriceCents
                                        )}
                                    </p>
                                </div>
                            ) : (
                                <div className="text-xs text-white/60 space-y-1 mb-8">
                                    <p className="text-white uppercase tracking-wider font-medium">
                                        Vertex Dining • {confirmedReceipt.booking.timeSlot}
                                    </p>
                                    <p>
                                        {confirmedReceipt.booking.reservationDate} •{" "}
                                        {confirmedReceipt.booking.guests} Guests
                                    </p>
                                </div>
                            )}

                            <div className="flex flex-col sm:flex-row gap-3 w-full max-w-md justify-center">
                                <Button
                                    type="button"
                                    onClick={() => generateBookingPDF(confirmedReceipt)}
                                    className="px-6 rounded-full border border-vertex-gold/50 bg-vertex-gold/10 text-vertex-gold hover:bg-vertex-gold hover:text-black transition-all uppercase text-[10px] tracking-[0.2em]">
                                    <Download className="w-3.5 h-3.5 mr-2" />
                                    Download PDF Receipt
                                </Button>

                                <Button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        navigate("/my-reservations");
                                    }}
                                    className="px-6 rounded-full border border-white/20 bg-transparent text-white hover:bg-white hover:text-black transition-all uppercase text-[10px] tracking-[0.2em]">
                                    View My Reservations
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
};

export default BookingModal;
