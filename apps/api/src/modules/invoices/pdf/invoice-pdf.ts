import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { tokens } from '@tohfa/design-tokens';
import { parseMoney, toPaise } from '@tohfa/shared-types';
import { API_ROOT } from '../../../paths.js';
import type { InvoiceDetailResponse, InvoiceSeller } from '../invoices.schema.js';

/**
 * WHY an embedded font: the built-in PDF fonts (Helvetica) are WinAnsi-encoded and have no `₹`
 * (U+20B9), so PDFKit wrote its low byte, 0xB9, which readers show as `¹`. The amounts are set in
 * Poppins instead, the brand font named in design-tokens (`font.*`), which has the glyph. The files
 * are the SIL Open Font License Poppins 4.004 (Indian Type Foundry) already shipped with the mobile
 * app (apps/mobile/src/assets/fonts), copied into apps/api/assets/fonts so the API needs no other
 * package at runtime. PDFKit embeds only the glyphs used (a subset). Read once, lazily.
 */
const MONEY_FONT = 'TohfaMoney';
const MONEY_FONT_BOLD = 'TohfaMoney-Bold';
let moneyFonts: { regular: Buffer; bold: Buffer } | null = null;
function loadMoneyFonts(): { regular: Buffer; bold: Buffer } {
  moneyFonts ??= {
    regular: readFileSync(join(API_ROOT, 'assets', 'fonts', 'Poppins-Regular.ttf')),
    bold: readFileSync(join(API_ROOT, 'assets', 'fonts', 'Poppins-Bold.ttf')),
  };
  return moneyFonts;
}

/** Asia/Kolkata is UTC+05:30 all year (no daylight saving), so a fixed offset is exact. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
/** Fixed English abbreviations, not Intl: the printed date must not depend on the server's locale. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The invoice date as `DD MMM YYYY` (`04 Dec 2026`) on the Asia/Kolkata calendar day.
 *
 * `issueDate` is typed as a string, but node-postgres returns the `date` column as a JS Date at
 * local midnight, and a template literal printed that as `Fri Dec 04 2026 00:00:00 GMT+0530 ...`.
 * A bare `YYYY-MM-DD` is already a calendar day and is used as is. Anything else is an instant and
 * is shifted to IST before taking the day (a server running in UTC or IST maps pg's local midnight
 * to the same day). Unparseable input is printed unchanged rather than failing the download.
 */
export function formatInvoiceDate(value: string | Date): string {
  let year: number;
  let month: number;
  let day: number;
  const calendar = typeof value === 'string' ? CALENDAR_DATE.exec(value) : null;
  if (calendar) {
    year = Number(calendar[1]);
    month = Number(calendar[2]);
    day = Number(calendar[3]);
  } else {
    const instant = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(instant.getTime())) return String(value);
    const ist = new Date(instant.getTime() + IST_OFFSET_MS);
    year = ist.getUTCFullYear();
    month = ist.getUTCMonth() + 1;
    day = ist.getUTCDate();
  }
  const name = MONTHS[month - 1];
  if (name === undefined) return String(value);
  return `${String(day).padStart(2, '0')} ${name} ${year}`;
}

export interface RenderPdfOptions {
  invoice: InvoiceDetailResponse & { seller?: InvoiceSeller; buyerName?: string | null; buyerGstin?: string | null };
  customerName?: string | null;
  customerPhone?: string | null;
  farmerName?: string | null;
}

/**
 * A seller field the client has not supplied yet (migration 0180 ships them empty). Printed as
 * "not configured" rather than invented: an invoice must never carry a made-up legal name or GSTIN.
 */
const NOT_CONFIGURED = 'not configured';
const sellerField = (value: string | undefined): string => (value !== undefined && value.trim() !== '' ? value : NOT_CONFIGURED);

export function renderInvoicePdf(options: RenderPdfOptions): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    try {
      const { invoice, customerName, customerPhone, farmerName } = options;
      const doc = new PDFDocument({ margin: 40, size: 'A4', compress: false });
      const chunks: Buffer[] = [];

      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));

      const fonts = loadMoneyFonts();
      doc.registerFont(MONEY_FONT, fonts.regular);
      doc.registerFont(MONEY_FONT_BOLD, fonts.bold);

      const primaryColor = tokens.color.primary.hex;
      const primaryDark = tokens.color.primaryDark.hex;
      const pageBg = tokens.color.primaryPale.hex;
      const greyBorder = tokens.neutral.neutral300.hex;
      const greyText = tokens.neutral.neutral600.hex;
      const blackText = tokens.neutral.neutral950.hex;
      const white = tokens.neutral.white.hex;

      // 1. Header Banner
      doc.rect(40, 40, 515, 65).fill(pageBg);
      doc.rect(40, 40, 515, 65).stroke(greyBorder);

      doc.fillColor(primaryColor).fontSize(20).font('Helvetica-Bold')
         .text('TOHFA PLATFORM', 55, 52);
      // BR-16b / BR-211: the seller is TOHFA, from system_config, never the farmer and never invented.
      doc.fillColor(greyText).fontSize(9).font('Helvetica')
         .text(`Seller: ${sellerField(invoice.seller?.legalName)}`, 55, 76, { width: 280, lineBreak: false })
         .text(`GSTIN: ${sellerField(invoice.seller?.gstin)}`, 55, 88, { width: 280, lineBreak: false });

      const isRetailSale = invoice.invoiceType === 'SALE_RETAIL';
      const isB2B = invoice.invoiceType === 'SALE_B2B';
      const isPayout = invoice.invoiceType === 'PAYOUT';
      const isPurchase = invoice.invoiceType === 'PURCHASE_FARMER';
      const isCreditNote = invoice.invoiceType === 'CREDIT_NOTE';

      const title = isCreditNote
        ? 'CREDIT NOTE'
        : isRetailSale
        ? 'RETAIL TAX INVOICE'
        : isB2B
          ? 'B2B TAX INVOICE'
          : isPayout
            ? 'FARMER PAYOUT SETTLEMENT'
            : isPurchase
              ? 'FARMER PURCHASE INVOICE'
              : 'INVOICE';

      doc.fillColor(primaryDark).fontSize(12).font('Helvetica-Bold')
         .text(title, 350, 55, { width: 190, align: 'right' });
      doc.fillColor(greyText).fontSize(8).font('Helvetica')
         .text(`Invoice #: ${invoice.invoiceNumber}`, 350, 72, { width: 190, align: 'right' })
         .text(`Date: ${formatInvoiceDate(invoice.issueDate)}`, 350, 84, { width: 190, align: 'right' });
      if (isCreditNote && invoice.originalInvoiceNumber) {
        // BR-252: the invoice this note credits.
        doc.text(`Against invoice: ${invoice.originalInvoiceNumber}`, 350, 96, { width: 190, align: 'right' });
      }

      // 2. Bill To / Bill From Details
      const partyY = 120;
      doc.rect(40, partyY, 250, 85).stroke(greyBorder);
      doc.rect(305, partyY, 250, 85).stroke(greyBorder);

      // Seller Block
      doc.fillColor(primaryColor).fontSize(9).font('Helvetica-Bold')
         .text('SELLER / ISSUER:', 50, partyY + 10);
      doc.fillColor(blackText).fontSize(9).font('Helvetica')
         .text(invoice.seller?.legalName || 'TOHFA', 50, partyY + 24)
         .text(invoice.seller?.address || 'Address not configured', 50, partyY + 36, { width: 230, height: 24 })
         .text(`State Code: ${sellerField(invoice.seller?.stateCode)}`, 50, partyY + 60);

      // Buyer / Recipient Block
      doc.fillColor(primaryColor).fontSize(9).font('Helvetica-Bold')
         .text(isPayout || isPurchase ? 'BENEFICIARY / FARMER:' : 'BILLED TO (CUSTOMER):', 315, partyY + 10);
      
      const recipientName = isPayout || isPurchase
        ? (farmerName ?? 'Registered Farmer')
        : (customerName ?? invoice.buyerName ?? 'Valued Customer');
      const recipientContact = customerPhone ?? '';
      // BR-251: the customer's own bill-to (name and delivery address) when the invoice has one.
      const billToLine = !isPayout && !isPurchase && invoice.billTo ? invoice.billTo : null;
      const buyerGstin = !isPayout && !isPurchase && invoice.buyerGstin ? `GSTIN: ${invoice.buyerGstin}` : null;

      doc.fillColor(blackText).fontSize(9).font('Helvetica')
         .text(billToLine ?? recipientName, 315, partyY + 24, { width: 230, height: 22 })
         .text(buyerGstin ?? (recipientContact ? `Mobile: ${recipientContact}` : 'Registered Platform User'), 315, partyY + 48)
         .text(`Place of Supply: ${invoice.placeOfSupply ?? '33-Tamil Nadu'}`, 315, partyY + 60)
         .text(invoice.gstInclusive ? 'Tax Policy: GST-Inclusive' : 'Tax Policy: GST-Exclusive', 315, partyY + 72);

      // 3. Line Items Table
      const tableTop = 220;
      doc.rect(40, tableTop, 515, 22).fill(primaryDark);

      doc.fillColor(white).fontSize(8).font('Helvetica-Bold');
      doc.text('#', 45, tableTop + 6, { width: 20 });
      doc.text('Item Description', 70, tableTop + 6, { width: 170 });
      doc.text('HSN', 245, tableTop + 6, { width: 45 });
      doc.text('Qty', 295, tableTop + 6, { width: 45, align: 'right' });
      doc.text('Rate', 345, tableTop + 6, { width: 45, align: 'right' });
      doc.text('Taxable', 395, tableTop + 6, { width: 50, align: 'right' });
      doc.text('Tax', 450, tableTop + 6, { width: 45, align: 'right' });
      doc.text('Total (INR)', 500, tableTop + 6, { width: 50, align: 'right' });

      let currentY = tableTop + 22;
      let idx = 1;

      for (const line of invoice.lines) {
        const rowBg = idx % 2 === 0 ? pageBg : white;
        doc.rect(40, currentY, 515, 20).fill(rowBg);
        doc.rect(40, currentY, 515, 20).stroke(greyBorder);

        doc.fillColor(blackText).fontSize(8).font('Helvetica');
        doc.text(String(line.lineNo || idx), 45, currentY + 5, { width: 20 });
        doc.text(line.description, 70, currentY + 5, { width: 170 });
        doc.text(line.hsnCode ?? '', 245, currentY + 5, { width: 45 });
        doc.text(line.unit ? `${line.qty.toFixed(2)} ${line.unit}` : line.qty.toFixed(2), 295, currentY + 5, { width: 45, align: 'right' });
        doc.text(line.unitPrice, 345, currentY + 5, { width: 45, align: 'right' });
        doc.text(line.taxable, 395, currentY + 5, { width: 50, align: 'right' });
        doc.text(line.tax, 450, currentY + 5, { width: 45, align: 'right' });
        doc.text(line.total, 500, currentY + 5, { width: 50, align: 'right' });

        currentY += 20;
        idx++;
      }

      // 4. Totals Summary Box
      currentY += 15;
      const summaryLeft = 320;
      doc.rect(summaryLeft, currentY, 235, 100).stroke(greyBorder);

      // The whole summary row is set in the embedded font, label included, so label and amount
      // share one baseline (Poppins and Helvetica have different ascents).
      const addSummaryRow = (label: string, val: string, yPos: number, isBold = false) => {
        doc.fillColor(blackText).fontSize(8).font(isBold ? MONEY_FONT_BOLD : MONEY_FONT)
           .text(label, summaryLeft + 10, yPos);
        doc.text(`₹ ${val}`, summaryLeft + 130, yPos, { width: 95, align: 'right' });
      };

      addSummaryRow('Taxable Subtotal:', invoice.taxableAmount, currentY + 10);
      if (toPaise(parseMoney(invoice.igst)) > 0) {
        addSummaryRow('IGST (Inter-state):', invoice.igst, currentY + 26);
      } else {
        addSummaryRow('CGST (Central Tax):', invoice.cgst, currentY + 26);
        addSummaryRow('SGST (State Tax):', invoice.sgst, currentY + 42);
      }

      doc.rect(summaryLeft, currentY + 62, 235, 1).stroke(greyBorder);
      doc.fillColor(primaryColor).fontSize(10).font(MONEY_FONT_BOLD)
         .text('Total Amount (INR):', summaryLeft + 10, currentY + 75);
      doc.text(`₹ ${invoice.totalAmount}`, summaryLeft + 130, currentY + 75, { width: 95, align: 'right' });

      // 5. Footer Notes
      const footerY = 680;
      doc.rect(40, footerY, 515, 60).stroke(greyBorder);
      doc.fillColor(greyText).fontSize(8).font('Helvetica')
         .text('Important Notice & Declarations:', 50, footerY + 8)
         .text('1. Farm Anonymity Guarantee (BR-16): Produce sourced exclusively through certified Nilgiris regional aggregates.', 50, footerY + 20)
         .text('2. All organic produce meets NPOP / PGS-India certified standards.', 50, footerY + 32)
         .text('3. This is a computer generated invoice and does not require a physical signature.', 50, footerY + 44);

      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}
