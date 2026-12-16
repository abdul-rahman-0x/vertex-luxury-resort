import type { DiningBookingDto, RoomBookingDto } from "@vertex/shared";
import { jsPDF } from "jspdf";

export type ReceiptBooking =
    | { kind: "room"; booking: RoomBookingDto }
    | { kind: "dining"; booking: DiningBookingDto };

function formatUsdExact(cents: number): string {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    }).format(cents / 100);
}

export function generateBookingPDF(payload: ReceiptBooking): void {
    const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4",
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 20;
    const contentWidth = pageWidth - margin * 2;
    const booking = payload.booking;

    // Dark luxury header banner
    doc.setFillColor(10, 10, 10);
    doc.rect(0, 0, pageWidth, 46, "F");

    // Gold accent strip
    doc.setFillColor(201, 169, 98);
    doc.rect(0, 46, pageWidth, 1.2, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.text("VERTEX LUXURY RESORT", margin, 22);

    doc.setTextColor(201, 169, 98);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(
        payload.kind === "room"
            ? "OFFICIAL SUITE RESERVATION RECEIPT"
            : "OFFICIAL PRIVATE DINING CONFIRMATION",
        margin,
        31
    );

    doc.setTextColor(220, 220, 220);
    doc.setFont("courier", "bold");
    doc.setFontSize(10);
    doc.text(`REF: ${booking.reference}`, pageWidth - margin, 22, {
        align: "right",
    });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    if (booking.status === "CANCELLED") {
        doc.setTextColor(220, 90, 90);
    } else {
        doc.setTextColor(201, 169, 98);
    }
    doc.text(`STATUS: ${booking.status}`, pageWidth - margin, 31, {
        align: "right",
    });

    let y = 64;

    const drawSectionTitle = (title: string): void => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.setTextColor(140, 115, 60);
        doc.text(title.toUpperCase(), margin, y);
        y += 3;
        doc.setDrawColor(230, 226, 218);
        doc.setLineWidth(0.4);
        doc.line(margin, y, pageWidth - margin, y);
        y += 8;
    };

    const drawRow = (label: string, value: string, boldValue = false): void => {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        doc.setTextColor(110, 110, 110);
        doc.text(label, margin, y);

        doc.setFont("helvetica", boldValue ? "bold" : "normal");
        doc.setTextColor(20, 20, 20);
        doc.text(value, pageWidth - margin, y, { align: "right" });
        y += 8;
    };

    // Guest Information
    drawSectionTitle("Guest Information");
    drawRow("Guest Name", booking.guestName, true);
    drawRow("Email Address", booking.guestEmail);
    drawRow(
        "Party Size",
        `${booking.guests} ${booking.guests === 1 ? "Guest" : "Guests"}`
    );

    y += 6;

    if (payload.kind === "room") {
        const roomBooking = payload.booking;
        const nightlyCents = Math.round(
            roomBooking.totalPriceCents / Math.max(1, roomBooking.nights)
        );

        drawSectionTitle("Suite & Stay Details");
        drawRow("Suite", roomBooking.roomName, true);
        drawRow("Check-In Date", roomBooking.checkIn);
        drawRow("Check-Out Date", roomBooking.checkOut);
        drawRow(
            "Duration",
            `${roomBooking.nights} ${roomBooking.nights === 1 ? "Night" : "Nights"}`
        );

        y += 6;
        drawSectionTitle("Server-Verified Billing Summary");
        drawRow("Verified Nightly Rate", formatUsdExact(nightlyCents));
        drawRow(
            `Stay Subtotal (${roomBooking.nights} x ${formatUsdExact(nightlyCents)})`,
            formatUsdExact(roomBooking.totalPriceCents)
        );

        // Highlighted Total Box
        y += 2;
        doc.setFillColor(248, 246, 240);
        doc.rect(margin, y - 4, contentWidth, 14, "F");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.setTextColor(15, 15, 15);
        doc.text("TOTAL AMOUNT (USD)", margin + 4, y + 5);
        doc.text(
            formatUsdExact(roomBooking.totalPriceCents),
            pageWidth - margin - 4,
            y + 5,
            { align: "right" }
        );
        y += 20;
    } else {
        const diningBooking = payload.booking;

        drawSectionTitle("Dining Reservation Details");
        drawRow("Venue", "Vertex Signature Dining Room", true);
        drawRow("Reservation Date", diningBooking.reservationDate);
        drawRow("Seating Time", diningBooking.timeSlot, true);
        drawRow("Table Cover", "Complimentary Concierge Booking");
        y += 6;
    }

    // Footer
    const footerY = 268;
    doc.setDrawColor(230, 226, 218);
    doc.line(margin, footerY - 8, pageWidth - margin, footerY - 8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(130, 130, 130);
    doc.text(
        `Issued: ${new Date(booking.createdAt).toUTCString()}`,
        margin,
        footerY
    );
    doc.text(
        "Verified by Vertex Server-Authoritative Ledger",
        pageWidth - margin,
        footerY,
        { align: "right" }
    );

    doc.save(`Vertex-Receipt-${booking.reference}.pdf`);
}
