/**
 * Initials for the farmer's own avatar placeholder.
 *
 * Why initials: the app used to show one bundled stock photo (a single bundled
 * .jpg under assets/) to every farmer. The farmer's own photo is now shown when
 * they have set one (BR-259, `FarmerProfile.photoUrl`, see profilePhoto.ts);
 * until then -- or when the photo cannot load -- the avatar is derived from the
 * farmer's own name so no farmer is shown someone else's face.
 *
 * First letter of the first and last word (matching the diary worker avatar).
 * Returns '' when there is no usable name so the caller can show a person icon;
 * '—' is the loading placeholder some screens pass while the profile loads.
 */
export function farmerInitials(name: string | null | undefined): string {
  const words = (name ?? '')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && w !== '—');
  if (words.length === 0) return '';
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}
