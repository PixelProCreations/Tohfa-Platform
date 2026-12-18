import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), 'utf8');

describe('one account never sees the previous account\'s cached data', () => {
  it('a sign-out clears the shared query client the customer app reads through', () => {
    const app = read('../../farmer/App.tsx');
    expect(app).toMatch(/sharedQueryClient\.clear\(\)/);
    // ...inside the single sign-out path, next to the session epoch bump.
    expect(app).toMatch(/forget: \(\) => \{[\s\S]*?sharedQueryClient\.clear\(\);[\s\S]*?setSessionEpoch/);
  });

  it('a customer login starts from an empty cache', () => {
    const auth = read('../api/auth.ts');
    expect(auth).toMatch(/setAccessToken\(response\.accessToken\);[\s\S]*?queryClient\.clear\(\)/);
  });
});
