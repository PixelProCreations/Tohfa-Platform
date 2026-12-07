/**
 * roles/admin/api/zones.ts: the read-only admin zone API (docs/openapi.yaml
 * tag Platform, BR-161):
 *
 *   GET /admin/zones        zone.view
 *   GET /admin/zones/{id}   zone.view
 *
 * Shell client is mocked (same pattern as api_learning.test.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as ClientModule from '../../../shell/api/client';

vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof ClientModule>();
  return { ...actual, request: vi.fn(async () => []) };
});

import { request } from '../../../shell/api/client';
import { ERROR_CODES, getAdminZone, listAdminZones, zoneKeys, ZONES_MODULE } from '../api/zones';
import * as zonesApi from '../api/zones';
import * as zoneWritesApi from '../api/zoneWrites';
import { updateZone } from '../api/zoneWrites';

const requestMock = vi.mocked(request);
const ID = '6f0c6a53-9d1e-4f6e-8a55-1f6b2d0f5a11';
const REPO_ROOT = path.join(__dirname, '..', '..', '..', '..', '..', '..');

function lastCall() {
  const call = requestMock.mock.calls[requestMock.mock.calls.length - 1];
  if (call === undefined) throw new Error('request was not called');
  return { path: call[0], init: call[1] };
}

describe('roles/admin/api/zones.ts (HTTP contract, BR-161)', () => {
  beforeEach(() => {
    requestMock.mockReset();
    requestMock.mockResolvedValue([]);
  });

  it('BR-161: lists every zone, active and inactive, from /admin/zones (never the public /zones)', async () => {
    await listAdminZones({ status: 'ALL' });
    const { path, init } = lastCall();
    expect(path.startsWith('/admin/zones')).toBe(true);
    expect(path).toContain('status=ALL');
    expect(init?.method).toBe('GET');
  });

  it('sends no query when no filter is given (the server defaults to ACTIVE)', async () => {
    await listAdminZones();
    expect(lastCall().path).toBe('/admin/zones');
  });

  it('passes the warehouse filter', async () => {
    await listAdminZones({ status: 'ACTIVE', warehouseId: ID });
    expect(lastCall().path).toContain(`warehouseId=${ID}`);
  });

  it('BR-161: reads one zone (with its manager) from /admin/zones/{id}', async () => {
    await getAdminZone(ID);
    expect(lastCall().path).toBe(`/admin/zones/${ID}`);
    expect(lastCall().init?.method).toBe('GET');
  });

  it('the read module exports no write: zone writes live in api/zoneWrites.ts', () => {
    const names = Object.keys(zonesApi);
    for (const name of names) expect(name, name).not.toMatch(/^(create|update|delete|archive|deactivate|assign|transfer)/i);
  });

  it('BR-240: zoneWrites.ts has only the writes the spec has (create, edit, transfer), and no delete, archive, location or assignment write', () => {
    expect(Object.keys(zoneWritesApi).sort()).toEqual(['createZone', 'transferZoneFarmers', 'updateZone']);
  });

  it('documents the problem codes these routes can answer', () => {
    expect(ERROR_CODES).toEqual(expect.arrayContaining(['UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND']));
  });

  it('keys list, detail, warehouses and farmers separately under one module', () => {
    expect(zoneKeys.list('ALL')[1]).toBe(ZONES_MODULE);
    expect(zoneKeys.list('ALL')).not.toEqual(zoneKeys.list('ACTIVE'));
    expect(zoneKeys.detail(ID)).not.toEqual(zoneKeys.detail(undefined));
    expect(zoneKeys.farmers(ID)).not.toEqual(zoneKeys.farmers(null));
    expect(zoneKeys.warehouses()).toEqual(zoneKeys.warehouses());
  });
});

/** The property names of one `components.schemas` entry in docs/openapi.yaml. */
function specProperties(schema: string): string[] {
  const spec = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'openapi.yaml'), 'utf8');
  const start = spec.indexOf(`\n    ${schema}:\n`);
  if (start < 0) throw new Error(`${schema} not in the spec`);
  const rest = spec.slice(start + 1);
  const next = rest.slice(1).search(/\n    [A-Za-z]+:\n/);
  const block = next < 0 ? rest : rest.slice(0, next + 1);
  const props = block.slice(block.indexOf('      properties:\n'));
  return [...props.matchAll(/^ {8}([A-Za-z]+):/gm)].map((m) => m[1]!).sort();
}

/** The member names of one exported interface in api/zoneWrites.ts. */
function interfaceKeys(name: string): string[] {
  const src = fs.readFileSync(path.join(__dirname, '../api/zoneWrites.ts'), 'utf8');
  const m = src.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`));
  if (m === null) throw new Error(`${name} not in zoneWrites.ts`);
  return [...m[1]!.matchAll(/^\s+([A-Za-z]+)\??:/gm)].map((k) => k[1]!).sort();
}

describe('roles/admin/api/zoneWrites.ts: PATCH /admin/zones/{id} (zone.manage, BR-240)', () => {
  beforeEach(() => {
    requestMock.mockReset();
    requestMock.mockResolvedValue({});
  });

  it('BR-240: PATCHes /admin/zones/{id} with exactly the body it is given (only what changed)', async () => {
    await updateZone(ID, { name: 'Kotagiri North' });
    const { path: url, init } = lastCall();
    expect(url.endsWith(`/admin/zones/${ID}`)).toBe(true);
    expect(init?.method).toBe('PATCH');
    expect(init?.body).toEqual({ name: 'Kotagiri North' });
  });

  it('BR-240: the update body has only the fields of AdminZoneUpdateRequest (the server is .strict())', () => {
    expect(specProperties('AdminZoneUpdateRequest')).toEqual(['description', 'isActive', 'name', 'taluks', 'warehouseId']);
    expect(interfaceKeys('UpdateZoneBody')).toEqual(specProperties('AdminZoneUpdateRequest'));
  });

  it('BR-240: the create body has only the fields of AdminZoneCreateRequest', () => {
    expect(interfaceKeys('CreateZoneBody')).toEqual(specProperties('AdminZoneCreateRequest'));
  });

  it('BR-240: create and edit answer with the AdminZoneDetail the read module already types', () => {
    const src = fs.readFileSync(path.join(__dirname, '../api/zoneWrites.ts'), 'utf8');
    expect(src).toMatch(/export type ZoneWriteResponse = AdminZoneDetailDto;/);
  });
});
