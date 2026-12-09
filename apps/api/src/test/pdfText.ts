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
 * Two encodings are decoded, chosen by the font selected with the preceding `Tf`:
 *   - the built-in fonts (Helvetica): one WinAnsi byte per character, read as latin1;
 *   - an embedded TrueType font (e.g. the invoice's rupee font): two-byte glyph codes, mapped back to
 *     Unicode through that font's `/ToUnicode` CMap. Without this, text set in an embedded font
 *     would decode to noise and a "does not contain" assertion on it would pass vacuously.
 *
 * Works only for `compress: false` documents (renderInvoicePdf sets it).
 */

/** Unicode text of a UTF-16BE hex string from a CMap (`<20b9>` -> `₹`). */
function utf16Hex(hex: string): string {
  const codes: number[] = [];
  for (let i = 0; i + 4 <= hex.length; i += 4) codes.push(parseInt(hex.slice(i, i + 4), 16));
  return String.fromCharCode(...codes);
}

/** Glyph code -> text, from a ToUnicode CMap's `bfchar` and `bfrange` sections. */
function parseToUnicode(cmap: string): Map<number, string> {
  const map = new Map<number, string>();
  for (const section of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of section[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      map.set(parseInt(m[1]!, 16), utf16Hex(m[2]!));
    }
  }
  for (const section of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    // `<lo> <hi> [<u1> <u2> ...]` (one destination per code) or `<lo> <hi> <u>` (consecutive).
    for (const m of section[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\[[^\]]*\]|<[0-9a-fA-F]+>)/g)) {
      const lo = parseInt(m[1]!, 16);
      const hi = parseInt(m[2]!, 16);
      const dest = m[3]!;
      if (dest.startsWith('[')) {
        const items = [...dest.matchAll(/<([0-9a-fA-F]+)>/g)].map((d) => utf16Hex(d[1]!));
        items.forEach((text, i) => {
          if (lo + i <= hi) map.set(lo + i, text);
        });
      } else {
        const start = parseInt(dest.slice(1, -1), 16);
        for (let code = lo; code <= hi; code += 1) map.set(code, String.fromCharCode(start + code - lo));
      }
    }
  }
  return map;
}

/** Font resource name (`F2`) -> its ToUnicode map, for every embedded font in the document. */
function embeddedFontMaps(raw: string): Map<string, Map<number, string>> {
  const objects = new Map<string, string>();
  for (const m of raw.matchAll(/(\d+) 0 obj\b([\s\S]*?)endobj/g)) objects.set(m[1]!, m[2]!);
  const maps = new Map<string, Map<number, string>>();
  for (const fontDict of raw.matchAll(/\/Font\s*<<([^>]*)>>/g)) {
    for (const ref of fontDict[1]!.matchAll(/\/([^\s/]+)\s+(\d+) 0 R/g)) {
      const toUnicode = /\/ToUnicode (\d+) 0 R/.exec(objects.get(ref[2]!) ?? '');
      const cmap = toUnicode ? objects.get(toUnicode[1]!) : undefined;
      if (cmap !== undefined) maps.set(ref[1]!, parseToUnicode(cmap));
    }
  }
  return maps;
}

export function pdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  const fontMaps = embeddedFontMaps(raw);
  let current: Map<number, string> | undefined;

  const decodeHex = (hex: string): string => {
    const clean = hex.replace(/\s+/g, '');
    if (current === undefined) return Buffer.from(clean, 'hex').toString('latin1');
    let text = '';
    for (let i = 0; i + 4 <= clean.length; i += 4) text += current.get(parseInt(clean.slice(i, i + 4), 16)) ?? '�';
    return text;
  };
  const decodeLiteral = (lit: string): string => lit.replace(/\\([()\\])/g, '$1');

  // One pass in content order, so each string is decoded with the font selected before it.
  const pieces: string[] = [];
  const ops =
    /\/([^\s/]+)\s+[\d.]+\s+Tf|\[((?:<[0-9a-fA-F\s]*>|\((?:\\.|[^\\)])*\)|[\s\d.+-])*)\]\s*TJ|(?:<([0-9a-fA-F\s]*)>|\(((?:\\.|[^\\)])*)\))\s*Tj/g;
  for (const match of raw.matchAll(ops)) {
    if (match[1] !== undefined) {
      current = fontMaps.get(match[1]);
    } else if (match[2] !== undefined) {
      let text = '';
      for (const part of match[2].matchAll(/<([0-9a-fA-F\s]*)>|\(((?:\\.|[^\\)])*)\)/g)) {
        text += part[1] !== undefined ? decodeHex(part[1]) : decodeLiteral(part[2] ?? '');
      }
      pieces.push(text);
    } else {
      pieces.push(match[3] !== undefined ? decodeHex(match[3]) : decodeLiteral(match[4] ?? ''));
    }
  }
  return pieces.join(' ').replace(/\s+/g, ' ');
}
