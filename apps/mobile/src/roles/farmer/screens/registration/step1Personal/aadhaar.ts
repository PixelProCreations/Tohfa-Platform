/**
 * Aadhaar entry on Step 1 (BUG-09). The number is 12 digits; the card prints it as three groups
 * of four, and farmers type or paste it that way. Separators are stripped BEFORE the 12-digit
 * limit is applied -- a TextInput `maxLength` counts the raw text, spaces included, and cut
 * "1234 5678 9012" to 10 digits. The full number stays on this screen only; BR-69 / BR-33b:
 * `aadhaarLast4` is all that is ever saved or sent.
 */

/** The Aadhaar number's length: a property of the identifier itself, not a business threshold. */
export const AADHAAR_DIGITS = 12;
const GROUP = 4;

/** Digits only, at most 12, whatever separators were typed or pasted. */
export function normalizeAadhaarInput(text: string): string {
  return text.replace(/\D/g, '').slice(0, AADHAAR_DIGITS);
}

/** "123456789012" -> "1234 5678 9012"; a partial entry is grouped as far as it goes. */
export function formatAadhaarForDisplay(digits: string): string {
  const groups: string[] = [];
  for (let i = 0; i < digits.length; i += GROUP) groups.push(digits.slice(i, i + GROUP));
  return groups.join(' ');
}
