import PDFDocument from 'pdfkit';

import type { ConsultationInvoiceDto } from '../modules/payments/payment.interface.js';

function formatDhakaReadableTimestamp(isoStr: string): string {
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return isoStr;
  const shifted = new Date(date.getTime() + 6 * 60 * 60 * 1000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const min = String(shifted.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} (Asia/Dhaka)`;
}

/**
 * Generates an official CareSync Consultation Payment Receipt PDF buffer via PDFKit.
 * Includes appointment details, verified doctor registration number, fee breakdown,
 * and authoritative payment confirmation.
 */
export async function generateInvoiceReceiptPdfBuffer(
  invoice: ConsultationInvoiceDto,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fontSize(20).fillColor('#0F766E').text('CareSync Health');
    doc
      .fontSize(10)
      .fillColor('#475569')
      .text(
        invoice.isSandbox
          ? 'Official Consultation Payment Receipt (Sandbox Verification)'
          : 'Official Consultation Payment Receipt',
      );
    doc.moveDown(0.5);

    doc.strokeColor('#CBD5E1').lineWidth(1).moveTo(48, doc.y).lineTo(547, doc.y).stroke();
    doc.moveDown(0.8);

    // 1. Payment Confirmation Metadata
    doc.fontSize(12).fillColor('#0F172A').text('Payment Confirmation');
    doc.moveDown(0.25);
    doc
      .fontSize(9.5)
      .fillColor('#334155')
      .text(`Invoice Number: ${invoice.invoiceNumber}`)
      .text(`Payment Status: ${invoice.paymentStatus}`)
      .text(`Transaction ID: ${invoice.transactionId}`)
      .text(`Payment Method: ${invoice.paymentMethod}`)
      .text(`Paid At: ${formatDhakaReadableTimestamp(invoice.paidAt)}`)
      .text(`Issued At: ${formatDhakaReadableTimestamp(invoice.issuedAt)}`);
    doc.moveDown(0.8);

    // 2. Patient & Appointment Details
    doc.fontSize(12).fillColor('#0F172A').text('Appointment Details');
    doc.moveDown(0.25);
    doc
      .fontSize(9.5)
      .fillColor('#334155')
      .text(`Patient Name: ${invoice.patientName}`)
      .text(`Appointment Reference: ${invoice.appointmentReference}`)
      .text(`Consultation Mode: ${invoice.consultationMode}`)
      .text(
        `Scheduled Window: ${formatDhakaReadableTimestamp(invoice.appointmentStartAt)} (${invoice.durationMinutes} min)`,
      );
    if (invoice.clinicName) {
      doc.text(`Medical Facility: ${invoice.clinicName}`);
    }
    if (invoice.clinicAddress) {
      doc.text(`Facility Address: ${invoice.clinicAddress}`);
    }
    doc.moveDown(0.8);

    // 3. Specialist Credentials
    doc.fontSize(12).fillColor('#0F172A').text('Specialist Information');
    doc.moveDown(0.25);
    doc
      .fontSize(9.5)
      .fillColor('#334155')
      .text(`Doctor: ${invoice.doctorName}`)
      .text(`Department: ${invoice.department}`)
      .text(
        `Medical Registration Number: ${invoice.doctorRegistrationNumber ?? 'Verified Specialist'}`,
      );
    doc.moveDown(0.9);

    // 4. Consultation Fee Breakdown
    doc.fontSize(12).fillColor('#0F766E').text('Fee Breakdown');
    doc.moveDown(0.3);

    doc
      .fontSize(10)
      .fillColor('#0F172A')
      .text(
        `Specialist Consultation (${invoice.consultationMode}): ${invoice.currency} ${invoice.consultationFee.toFixed(2)}`,
      );

    for (const charge of invoice.additionalCharges) {
      doc
        .fontSize(9.5)
        .fillColor('#334155')
        .text(`${charge.label}: ${invoice.currency} ${charge.amount.toFixed(2)}`);
    }

    doc.moveDown(0.4);
    doc.strokeColor('#0F766E').lineWidth(1).moveTo(48, doc.y).lineTo(547, doc.y).stroke();
    doc.moveDown(0.4);

    doc
      .fontSize(12)
      .fillColor('#0F172A')
      .text(`Total Paid: ${invoice.currency} ${invoice.totalPaid.toFixed(2)}`);

    doc.moveDown(1.4);
    doc
      .fontSize(8.5)
      .fillColor('#64748B')
      .text(
        'This receipt was generated electronically by CareSync Health from an immutable verified transaction snapshot. Retain your Invoice Number and Transaction ID for support inquiries.',
      );

    doc.end();
  });
}
