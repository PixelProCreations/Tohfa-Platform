/**
 * The visible text of an uncompressed PDFKit document, for assertions about what a PDF says.
 *
 * WHY this exists: PDFKit writes text as hex strings inside `TJ` arrays (`[<4b> 40 <6f74> ...] TJ`,
 * WinAnsi bytes, kerning numbers between the pieces), so a plain `buffer.includes('Kotagiri')` on
 * the raw bytes is ALWAYS false and a "the PDF does not contain X" test would pass vacuously. This
 * decodes every `TJ`/`Tj` string, joins the pieces of one array, and joins arrays with a space so a
 * name wrapped onto two lines still reads as one phrase. Callers should also assert something the
 * PDF DOES contain (the invoice number), which proves the decoding saw the text at all.
 *
 * Works only for `compress: false` documents (renderInvoicePdf sets it).
 */
export function pdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  const pieces: string[] = [];
  const decodeHex = (hex: string): string => Buffer.from(hex.replace(/\s+/g, ''), 'hex').toString('latin1');
  const decodeLiteral = (lit: string): string => lit.replace(/\\([()\\])/g, '$1');
  for (const match of raw.matchAll(/\[((?:<[0-9a-fA-F\s]*>|\((?:\\.|[^\\)])*\)|[\s\d.+-])*)\]\s*TJ/g)) {
    let text = '';
    for (const part of match[1]!.matchAll(/<([0-9a-fA-F\s]*)>|\(((?:\\.|[^\\)])*)\)/g)) {
      text += part[1] !== undefined ? decodeHex(part[1]) : decodeLiteral(part[2] ?? '');
    }
    pieces.push(text);
  }
  for (const match of raw.matchAll(/(?:<([0-9a-fA-F\s]*)>|\(((?:\\.|[^\\)])*)\))\s*Tj/g)) {
    pieces.push(match[1] !== undefined ? decodeHex(match[1]) : decodeLiteral(match[2] ?? ''));
  }
  return pieces.join(' ').replace(/\s+/g, ' ');
}
