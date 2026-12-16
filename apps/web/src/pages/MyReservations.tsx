import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
    AlertCircle,
    ArrowLeft,
    BedDouble,
    Calendar,
    Clock,
    Download,
    Loader2,
    Search,
    Users,
    XCircle,
} from "lucide-react";
import {
    LookupBookingsQuerySchema,
    type LookupBookingsQueryDto,
} from "@vertex/shared";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
    clearRecentBookingSearch,
    getRecentBookingSearch,
    saveRecentBookingRef,
    useCancelBooking,
    useLookupBookings,
} from "@/hooks/useBookingQueries";
import { ApiError, formatUsdFromCents } from "@/lib/api-client";
import { generateBookingPDF } from "@/lib/generateBookingPDF";
import { cn } from "@/lib/utils";

const MyReservations = () => {
    const [isScrolled, setIsScrolled] = useState(false);

    const initialRecent = getRecentBookingSearch();
    const [emailInput, setEmailInput] = useState(initialRecent?.email ?? "");
    const [referenceInput, setReferenceInput] = useState(
        initialRecent?.email ? "" : (initialRecent?.reference ?? "")
    );
    const [activeQuery, setActiveQuery] = useState<LookupBookingsQueryDto | null>(
        () => {
            if (initialRecent?.email) {
                return { email: initialRecent.email };
            }
            if (initialRecent?.reference) {
                return { reference: initialRecent.reference };
            }
            return null;
        }
    );
    const [formError, setFormError] = useState<string | null>(null);
    const [actionFeedback, setActionFeedback] = useState<string | null>(null);

    const lookupQuery = useLookupBookings(activeQuery, Boolean(activeQuery));
    const cancelMutation = useCancelBooking();

    useEffect(() => {
        const handleScroll = () => {
            setIsScrolled(window.scrollY > 20);
        };

        window.addEventListener("scroll", handleScroll);
        return () => window.removeEventListener("scroll", handleScroll);
    }, []);

    const handleSearch = (e: React.FormEvent): void => {
        e.preventDefault();
        setFormError(null);
        setActionFeedback(null);

        const candidate = {
            email: emailInput.trim() || undefined,
            reference: referenceInput.trim() || undefined,
        };

        const parsed = LookupBookingsQuerySchema.safeParse(candidate);
        if (!parsed.success) {
            const firstIssue = parsed.error.issues[0];
            setFormError(
                firstIssue?.message ??
                "Please enter a valid email address or booking reference."
            );
            return;
        }

        saveRecentBookingRef(parsed.data);
        setActiveQuery(parsed.data);
    };

    const handleCancel = async (
        reference: string,
        email: string
    ): Promise<void> => {
        setActionFeedback(null);
        try {
            await cancelMutation.mutateAsync({ reference, email });
            setActionFeedback(`Reservation ${reference} has been cancelled.`);
        } catch (err) {
            if (err instanceof ApiError) {
                setActionFeedback(err.message);
            } else {
                setActionFeedback("Unable to cancel reservation. Please try again.");
            }
        }
    };

    const handleClearRecent = (): void => {
        clearRecentBookingSearch();
        setEmailInput("");
        setReferenceInput("");
        setActiveQuery(null);
        setFormError(null);
        setActionFeedback(null);
    };

    const roomBookings = lookupQuery.data?.roomBookings ?? [];
    const diningReservations = lookupQuery.data?.diningReservations ?? [];
    const totalCount = roomBookings.length + diningReservations.length;

    const dmSansStyle = { fontFamily: "'DM Sans', sans-serif" };

    return (
        <div
            style={dmSansStyle}
            className="bg-[#0a0a0a] min-h-screen text-white selection:bg-vertex-gold selection:text-black">
            {/* --- DYNAMIC NAVIGATION --- */}
            <nav
                className={cn(
                    "fixed top-0 left-0 w-full p-6 z-50 flex justify-between items-center transition-all duration-500",
                    isScrolled
                        ? "bg-black/60 backdrop-blur-md border-b border-white/5 py-6"
                        : "bg-transparent border-b border-transparent py-6"
                )}>
                <Link
                    to="/"
                    className="group flex items-center gap-2 text-sm tracking-widest uppercase text-white hover:text-vertex-gold transition-colors">
                    <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
                    Back to Resort
                </Link>

                <div className="font-bold text-xl tracking-[0.3em] uppercase">
                    VERTEX
                </div>
            </nav>

            {/* --- CONTENT --- */}
            <main className="pt-44 pb-24 px-6 md:px-12 max-w-6xl mx-auto">
                {/* Header */}
                <div className="mb-14 text-center animate-in fade-in slide-in-from-bottom-8 duration-1000 ease-out fill-mode-both">
                    <p className="text-vertex-gold text-[10px] font-bold tracking-[0.5em] uppercase mb-4">
                        Exclusive Access
                    </p>
                    <h1 className="text-4xl md:text-6xl font-bold tracking-tight uppercase mb-6">
                        My Reservations
                    </h1>
                    <div className="w-12 h-[1px] bg-vertex-gold/50 mx-auto" />
                </div>

                {/* --- FIND YOUR RESERVATIONS LOOKUP BAR --- */}
                <form
                    onSubmit={handleSearch}
                    className="mb-16 bg-[#0e0e0e] border border-white/10 p-6 md:p-8 rounded-sm">
                    <p className="text-[10px] uppercase tracking-[0.3em] text-vertex-gold mb-6">
                        Find Your Reservations
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-end">
                        <div className="md:col-span-5 flex flex-col">
                            <label className="text-[10px] uppercase tracking-[0.2em] text-white/40 mb-2">
                                Guest Email
                            </label>
                            <input
                                type="email"
                                placeholder="elena.vance@example.com"
                                value={emailInput}
                                onChange={(e) => setEmailInput(e.target.value)}
                                className="w-full bg-transparent border-b border-white/20 py-2 text-sm text-white placeholder:text-white/20 focus:border-vertex-gold outline-none transition-colors"
                            />
                        </div>

                        <div className="md:col-span-4 flex flex-col">
                            <label className="text-[10px] uppercase tracking-[0.2em] text-white/40 mb-2">
                                Reference Code (Optional)
                            </label>
                            <input
                                type="text"
                                placeholder="VTX-8F3A21"
                                value={referenceInput}
                                onChange={(e) => setReferenceInput(e.target.value.toUpperCase())}
                                className="w-full bg-transparent border-b border-white/20 py-2 text-sm font-mono uppercase text-white placeholder:text-white/20 focus:border-vertex-gold outline-none transition-colors"
                            />
                        </div>

                        <div className="md:col-span-3">
                            <button
                                type="submit"
                                disabled={lookupQuery.isFetching}
                                className="w-full h-11 bg-vertex-gold text-black hover:bg-white transition-all uppercase text-[10px] tracking-[0.25em] font-bold flex items-center justify-center gap-2">
                                {lookupQuery.isFetching ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                    <Search className="w-3.5 h-3.5" />
                                )}
                                Find Reservations
                            </button>
                        </div>
                    </div>

                    {formError && (
                        <p className="mt-4 text-xs text-red-400 flex items-center gap-2">
                            <AlertCircle className="w-3.5 h-3.5" />
                            {formError}
                        </p>
                    )}
                </form>

                {actionFeedback && (
                    <div className="mb-8 px-5 py-3 border border-vertex-gold/30 bg-vertex-gold/10 text-vertex-gold text-xs tracking-wider rounded-sm">
                        {actionFeedback}
                    </div>
                )}

                {/* Loading State */}
                {lookupQuery.isLoading && (
                    <div className="py-24 flex items-center justify-center gap-3 text-white/40 text-xs uppercase tracking-[0.3em]">
                        <Loader2 className="w-4 h-4 animate-spin text-vertex-gold" />
                        Retrieving reservations...
                    </div>
                )}

                {/* Error State */}
                {lookupQuery.isError && (
                    <div className="py-12 border border-red-500/30 bg-red-500/10 text-center rounded-sm px-6 mb-8">
                        <p className="text-sm text-red-200">
                            {lookupQuery.error instanceof ApiError
                                ? lookupQuery.error.message
                                : "Unable to load reservations right now."}
                        </p>
                    </div>
                )}

                {/* Empty State */}
                {!lookupQuery.isLoading &&
                    (!activeQuery || totalCount === 0) &&
                    !lookupQuery.isError && (
                        <div className="py-28 border-t border-white/10 flex flex-col items-center justify-center text-center animate-in fade-in duration-1000">
                            <p className="text-white/30 text-[10px] tracking-[0.4em] uppercase mb-6">
                                {activeQuery
                                    ? "No matching reservations found"
                                    : "Enter your email or booking reference above"}
                            </p>

                            <p className="text-white/50 text-sm max-w-xs leading-relaxed mb-10 px-6">
                                Your journey into the extraordinary is just a reservation away.
                                Experience the pinnacle of refined luxury at Vertex.
                            </p>

                            <Link
                                to="/"
                                className="text-[10px] text-vertex-gold border-b border-vertex-gold/30 pb-1 hover:text-white hover:border-white transition-all uppercase tracking-[0.3em]">
                                Explore Collections
                            </Link>
                        </div>
                    )}

                {/* Card Grid */}
                {totalCount > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8 animate-in fade-in slide-in-from-bottom-12 duration-1000 delay-200 fill-mode-both">
                        {/* Room Bookings */}
                        {roomBookings.map((booking) => {
                            const isConfirmed = booking.status === "CONFIRMED";
                            return (
                                <div
                                    key={booking.id}
                                    className="group relative bg-[#0e0e0e] border border-white/10 p-8 rounded-sm hover:border-vertex-gold/40 transition-all duration-500 overflow-hidden flex flex-col justify-between">
                                    <div>
                                        <div className="flex justify-between items-center mb-8 pb-6 border-b border-white/5">
                                            <div className="flex items-center gap-3">
                                                <div className="w-1.5 h-1.5 rounded-full bg-vertex-gold" />
                                                <span className="text-[10px] tracking-[0.3em] uppercase text-white/40 font-semibold">
                                                    Suite
                                                </span>
                                                <span
                                                    className={cn(
                                                        "text-[9px] tracking-[0.2em] uppercase px-2.5 py-0.5 rounded-sm border font-semibold",
                                                        isConfirmed
                                                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                                                            : "border-red-500/30 bg-red-500/10 text-red-400"
                                                    )}>
                                                    {booking.status}
                                                </span>
                                            </div>
                                            <p className="text-[11px] font-mono text-vertex-gold/80">
                                                REF: {booking.reference}
                                            </p>
                                        </div>

                                        <div className="space-y-6">
                                            <div>
                                                <h3 className="text-2xl font-bold tracking-tight uppercase text-white group-hover:text-vertex-gold transition-colors duration-500">
                                                    {booking.roomName}
                                                </h3>
                                                <p className="text-xs text-white/40 mt-1">
                                                    {booking.guestName} • {booking.guestEmail}
                                                </p>
                                            </div>

                                            <div className="grid grid-cols-2 gap-8">
                                                <div className="space-y-2">
                                                    <p className="text-[9px] text-white/30 uppercase tracking-[0.2em]">
                                                        Stay Dates ({booking.nights}{" "}
                                                        {booking.nights === 1 ? "Night" : "Nights"})
                                                    </p>
                                                    <div className="flex items-center gap-2.5 text-sm">
                                                        <Calendar className="w-4 h-4 text-vertex-gold/80 shrink-0" />
                                                        <span>
                                                            {booking.checkIn} → {booking.checkOut}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="space-y-2">
                                                    <p className="text-[9px] text-white/30 uppercase tracking-[0.2em]">
                                                        Party Size
                                                    </p>
                                                    <div className="flex items-center gap-2.5 text-sm">
                                                        <Users className="w-4 h-4 text-vertex-gold/80 shrink-0" />
                                                        <span>{booking.guests} Guests</span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="pt-5 border-t border-white/5 flex items-center justify-between">
                                                <div className="flex items-center gap-3 text-xs text-white/80">
                                                    <BedDouble className="w-4 h-4 text-vertex-gold" />
                                                    <span>Verified Stay Total</span>
                                                </div>
                                                <span className="text-lg font-semibold text-vertex-gold">
                                                    {formatUsdFromCents(booking.totalPriceCents)}
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Card Actions */}
                                    <div className="mt-8 pt-6 border-t border-white/5 flex flex-wrap gap-3">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                generateBookingPDF({ kind: "room", booking })
                                            }
                                            className="flex-1 min-w-[140px] h-10 border border-white/15 hover:border-vertex-gold text-white hover:text-vertex-gold text-[10px] uppercase tracking-[0.2em] flex items-center justify-center gap-2 transition-colors">
                                            <Download className="w-3.5 h-3.5" />
                                            Download Receipt
                                        </button>

                                        {isConfirmed && (
                                            <AlertDialog>
                                                <AlertDialogTrigger asChild>
                                                    <button
                                                        type="button"
                                                        className="flex-1 min-w-[140px] h-10 border border-red-500/20 hover:border-red-500/60 text-red-400 hover:bg-red-500/10 text-[10px] uppercase tracking-[0.2em] flex items-center justify-center gap-2 transition-colors">
                                                        <XCircle className="w-3.5 h-3.5" />
                                                        Cancel Reservation
                                                    </button>
                                                </AlertDialogTrigger>

                                                <AlertDialogContent className="bg-[#0a0a0a] border border-white/10 rounded-sm p-10">
                                                    <AlertDialogHeader>
                                                        <AlertDialogTitle
                                                            className="text-xl font-bold text-white uppercase tracking-tight"
                                                            style={dmSansStyle}>
                                                            Cancel Suite Reservation
                                                        </AlertDialogTitle>
                                                        <AlertDialogDescription
                                                            className="text-white/50 text-sm py-4"
                                                            style={dmSansStyle}>
                                                            Are you sure you want to cancel{" "}
                                                            <span className="text-white font-mono">
                                                                {booking.reference}
                                                            </span>{" "}
                                                            ({booking.roomName})? This immediately releases
                                                            your dates.
                                                        </AlertDialogDescription>
                                                    </AlertDialogHeader>
                                                    <AlertDialogFooter className="mt-8 flex gap-4">
                                                        <AlertDialogCancel
                                                            className="bg-transparent border-white/10 text-white hover:bg-white/5 hover:text-white uppercase text-[10px] tracking-widest rounded-none h-12 px-8"
                                                            style={dmSansStyle}>
                                                            Keep Booking
                                                        </AlertDialogCancel>
                                                        <AlertDialogAction
                                                            onClick={() =>
                                                                void handleCancel(
                                                                    booking.reference,
                                                                    booking.guestEmail
                                                                )
                                                            }
                                                            className="bg-red-600 text-white hover:bg-red-500 transition-all uppercase text-[10px] tracking-widest font-bold rounded-none h-12 px-8"
                                                            style={dmSansStyle}>
                                                            Confirm Cancel
                                                        </AlertDialogAction>
                                                    </AlertDialogFooter>
                                                </AlertDialogContent>
                                            </AlertDialog>
                                        )}
                                    </div>
                                </div>
                            );
                        })}

                        {/* Dining Reservations */}
                        {diningReservations.map((booking) => {
                            const isConfirmed = booking.status === "CONFIRMED";
                            return (
                                <div
                                    key={booking.id}
                                    className="group relative bg-[#0e0e0e] border border-white/10 p-8 rounded-sm hover:border-vertex-gold/40 transition-all duration-500 overflow-hidden flex flex-col justify-between">
                                    <div>
                                        <div className="flex justify-between items-center mb-8 pb-6 border-b border-white/5">
                                            <div className="flex items-center gap-3">
                                                <div className="w-1.5 h-1.5 rounded-full bg-vertex-gold" />
                                                <span className="text-[10px] tracking-[0.3em] uppercase text-white/40 font-semibold">
                                                    Table
                                                </span>
                                                <span
                                                    className={cn(
                                                        "text-[9px] tracking-[0.2em] uppercase px-2.5 py-0.5 rounded-sm border font-semibold",
                                                        isConfirmed
                                                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                                                            : "border-red-500/30 bg-red-500/10 text-red-400"
                                                    )}>
                                                    {booking.status}
                                                </span>
                                            </div>
                                            <p className="text-[11px] font-mono text-vertex-gold/80">
                                                REF: {booking.reference}
                                            </p>
                                        </div>

                                        <div className="space-y-6">
                                            <div>
                                                <h3 className="text-2xl font-bold tracking-tight uppercase text-white group-hover:text-vertex-gold transition-colors duration-500">
                                                    {booking.guestName}
                                                </h3>
                                                <p className="text-xs text-white/40 mt-1">
                                                    {booking.guestEmail}
                                                </p>
                                            </div>

                                            <div className="grid grid-cols-2 gap-8">
                                                <div className="space-y-2">
                                                    <p className="text-[9px] text-white/30 uppercase tracking-[0.2em]">
                                                        Scheduled Date
                                                    </p>
                                                    <div className="flex items-center gap-2.5 text-sm">
                                                        <Calendar className="w-4 h-4 text-vertex-gold/80 shrink-0" />
                                                        <span>{booking.reservationDate}</span>
                                                    </div>
                                                </div>

                                                <div className="space-y-2">
                                                    <p className="text-[9px] text-white/30 uppercase tracking-[0.2em]">
                                                        Party Size
                                                    </p>
                                                    <div className="flex items-center gap-2.5 text-sm">
                                                        <Users className="w-4 h-4 text-vertex-gold/80 shrink-0" />
                                                        <span>{booking.guests} Guests</span>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="pt-5 border-t border-white/5">
                                                <p className="text-[9px] text-white/30 uppercase tracking-[0.2em] mb-3">
                                                    Seating Time
                                                </p>
                                                <div className="flex items-center gap-3 text-xs text-white/90 bg-white/[0.03] px-4 py-3 rounded-sm border border-white/[0.05]">
                                                    <Clock className="w-4 h-4 text-vertex-gold" />
                                                    <span>{booking.timeSlot} — Vertex Dining Room</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Card Actions */}
                                    <div className="mt-8 pt-6 border-t border-white/5 flex flex-wrap gap-3">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                generateBookingPDF({ kind: "dining", booking })
                                            }
                                            className="flex-1 min-w-[140px] h-10 border border-white/15 hover:border-vertex-gold text-white hover:text-vertex-gold text-[10px] uppercase tracking-[0.2em] flex items-center justify-center gap-2 transition-colors">
                                            <Download className="w-3.5 h-3.5" />
                                            Download Receipt
                                        </button>

                                        {isConfirmed && (
                                            <AlertDialog>
                                                <AlertDialogTrigger asChild>
                                                    <button
                                                        type="button"
                                                        className="flex-1 min-w-[140px] h-10 border border-red-500/20 hover:border-red-500/60 text-red-400 hover:bg-red-500/10 text-[10px] uppercase tracking-[0.2em] flex items-center justify-center gap-2 transition-colors">
                                                        <XCircle className="w-3.5 h-3.5" />
                                                        Cancel Reservation
                                                    </button>
                                                </AlertDialogTrigger>

                                                <AlertDialogContent className="bg-[#0a0a0a] border border-white/10 rounded-sm p-10">
                                                    <AlertDialogHeader>
                                                        <AlertDialogTitle
                                                            className="text-xl font-bold text-white uppercase tracking-tight"
                                                            style={dmSansStyle}>
                                                            Cancel Table Reservation
                                                        </AlertDialogTitle>
                                                        <AlertDialogDescription
                                                            className="text-white/50 text-sm py-4"
                                                            style={dmSansStyle}>
                                                            Are you sure you want to cancel dining reservation{" "}
                                                            <span className="text-white font-mono">
                                                                {booking.reference}
                                                            </span>
                                                            ?
                                                        </AlertDialogDescription>
                                                    </AlertDialogHeader>
                                                    <AlertDialogFooter className="mt-8 flex gap-4">
                                                        <AlertDialogCancel
                                                            className="bg-transparent border-white/10 text-white hover:bg-white/5 hover:text-white uppercase text-[10px] tracking-widest rounded-none h-12 px-8"
                                                            style={dmSansStyle}>
                                                            Keep Booking
                                                        </AlertDialogCancel>
                                                        <AlertDialogAction
                                                            onClick={() =>
                                                                void handleCancel(
                                                                    booking.reference,
                                                                    booking.guestEmail
                                                                )
                                                            }
                                                            className="bg-red-600 text-white hover:bg-red-500 transition-all uppercase text-[10px] tracking-widest font-bold rounded-none h-12 px-8"
                                                            style={dmSansStyle}>
                                                            Confirm Cancel
                                                        </AlertDialogAction>
                                                    </AlertDialogFooter>
                                                </AlertDialogContent>
                                            </AlertDialog>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Footer Clear Recent Search */}
                {(activeQuery || emailInput || referenceInput) && (
                    <div className="mt-20 flex justify-center">
                        <button
                            type="button"
                            onClick={handleClearRecent}
                            className="text-[10px] tracking-[0.4em] uppercase text-white/30 hover:text-vertex-gold transition-colors font-semibold">
                            Clear Recent Search
                        </button>
                    </div>
                )}
            </main>
        </div>
    );
};

export default MyReservations;
