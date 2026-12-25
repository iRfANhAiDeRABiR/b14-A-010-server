import PDFDocument from 'pdfkit';

import type { PrescriptionRecordDto } from '../modules/consultations/consultation.interface.js';

/**
 * Generates an official CareSync Digital Prescription PDF buffer using PDFKit.
 */
export async function generatePrescriptionPdfBuffer(
  prescription: PrescriptionRecordDto,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fontSize(20).fillColor('#0F766E').text('CareSync Health', { align: 'left' });
    doc.fontSize(10).fillColor('#475569').text('Verified Digital Prescription', { align: 'left' });
    doc.moveDown(0.5);

    doc.strokeColor('#CBD5E1').lineWidth(1).moveTo(48, doc.y).lineTo(547, doc.y).stroke();
    doc.moveDown(0.8);

    // Doctor & Metadata
    doc.fontSize(13).fillColor('#0F172A').text(prescription.doctor.name);
    if (prescription.doctor.qualifications?.length) {
      doc.fontSize(9.5).fillColor('#334155').text(prescription.doctor.qualifications.join(', '));
    }
    if (prescription.doctor.departmentName) {
      doc.text(`Department: ${prescription.doctor.departmentName}`);
    }
    if (prescription.doctor.registrationNumber) {
      doc.text(`Registration: ${prescription.doctor.registrationNumber}`);
    }
    if (prescription.doctor.clinicName) {
      doc.text(`Facility: ${prescription.doctor.clinicName}`);
    }

    doc.moveDown(0.8);
    doc
      .fontSize(9.5)
      .fillColor('#334155')
      .text(`Prescription Ref: ${prescription.prescriptionReference ?? prescription.id}`)
      .text(`Appointment Ref: ${prescription.appointmentReference}`)
      .text(`Patient: ${prescription.patient.name}`)
      .text(`Issued At: ${prescription.issuedAt}`);

    doc.moveDown(1);

    // Clinical Assessment
    if (prescription.clinicalAssessment) {
      doc.fontSize(11).fillColor('#0F172A').text('Clinical Assessment', { underline: true });
      doc.moveDown(0.3);
      doc.fontSize(10).fillColor('#1E293B').text(prescription.clinicalAssessment);
      doc.moveDown(0.8);
    }

    // Medications (Rx)
    doc.fontSize(12).fillColor('#0F766E').text('Rx — Prescribed Medications');
    doc.moveDown(0.4);

    if (prescription.medications.length === 0) {
      doc.fontSize(10).fillColor('#475569').text('No medications prescribed.');
    } else {
      prescription.medications.forEach((med, idx) => {
        const titleParts = [med.name, med.strength].filter(Boolean).join(' ');
        const regimenParts = [med.dose, med.frequency, med.duration, med.route].filter(Boolean);
        doc
          .fontSize(10.5)
          .fillColor('#0F172A')
          .text(`${idx + 1}. ${titleParts}`);
        if (regimenParts.length > 0) {
          doc
            .fontSize(9.5)
            .fillColor('#334155')
            .text(`   Dosage: ${regimenParts.join('  |  ')}`);
        }
        if (med.instructions) {
          doc.fontSize(9.5).fillColor('#475569').text(`   Instructions: ${med.instructions}`);
        }
        doc.moveDown(0.4);
      });
    }

    if (prescription.additionalInstructions) {
      doc.moveDown(0.5);
      doc.fontSize(11).fillColor('#0F172A').text('Additional Clinical Instructions');
      doc.moveDown(0.2);
      doc.fontSize(10).fillColor('#334155').text(prescription.additionalInstructions);
    }

    if (prescription.followUpDate || prescription.followUpInstructions) {
      doc.moveDown(0.6);
      doc.fontSize(11).fillColor('#0F172A').text('Follow-Up Guidance');
      doc.moveDown(0.2);
      if (prescription.followUpDate) {
        doc
          .fontSize(10)
          .fillColor('#334155')
          .text(`Recommended Date: ${prescription.followUpDate}`);
      }
      if (prescription.followUpInstructions) {
        doc.fontSize(10).fillColor('#334155').text(prescription.followUpInstructions);
      }
    }

    doc.moveDown(1.5);
    doc
      .fontSize(8.5)
      .fillColor('#64748B')
      .text(
        'This digital prescription was issued securely via CareSync Health. Follow your physician instructions and contact emergency services immediately in case of severe adverse reactions.',
        { align: 'left' },
      );

    doc.end();
  });
}
