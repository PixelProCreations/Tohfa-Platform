/**
 * BR-312 (owner design 2026-12-16): source-reading wiring checks for the GST &
 * Business list and details pages. Screens cannot render in this plain-Node
 * vitest, so the wiring is pinned by reading the sources (as
 * customers_wiring.test.ts does); the behaviour is in gst_business_logic.test.ts.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { en } from '../i18n';

const DIR = path.join(__dirname, '..', 'screens', 'customers-management');
const read = (file: string) => fs.readFileSync(path.join(DIR, file), 'utf8');
const LIST = read('GstBusinessScreen.tsx');
const DETAIL = read('GstBusinessDetailScreen.tsx');
const FLOW = read('CustomersManagementFlow.tsx');
const LOGIC = read('gstBusinessLogic.ts');

describe('BR-312 GST & Business wiring', () => {
  it('BR-312: the list asks the server for business customers only, filters server-side and shows the list summary', () => {
    expect(LIST).toMatch(/listCustomers\(\s*\{[^}]*segment: 'BUSINESS'[^}]*gstRecord: gstRecordParam\(filter\)/);
    expect(LIST).toMatch(/summaryLine\(list\.firstPage\?\.summary\)/);
    expect(LIST).not.toMatch(/\.filter\(isBusinessCustomer\)/);
  });

  it('BR-312: the old Pending / Verified chips, the verified toggle and the edit modal are gone', () => {
    for (const source of [LIST, DETAIL, LOGIC]) {
      expect(source).not.toMatch(/gstVerified\s*:/);
      expect(source).not.toMatch(/toggle\.verified|setGstVerified|'Verified'|'Pending'/);
    }
    expect(LIST).not.toMatch(/updateCustomer|useAdminMutation/);
    expect(LIST).not.toMatch(/editing|openEditor/);
  });

  it('BR-312: an Incomplete card gets the red border, and tapping a card opens the details page', () => {
    expect(LIST).toMatch(/incomplete && styles\.customerCardIncomplete/);
    expect(LIST).toMatch(/onPress=\{\(\) => onSelectBusiness\(/);
    expect(FLOW).toMatch(/<GstBusinessDetailScreen can=\{can\} customerId=\{gstCustomerId\}/);
    expect(FLOW).toMatch(/setSubScreen\('gstDetail'\)/);
  });

  it('BR-312: Android back steps details -> list -> hub through useFlowBack and falls through elsewhere', () => {
    expect(FLOW).toMatch(/useFlowBack\(/);
    expect(FLOW).toMatch(/subScreen === 'gstDetail'\)\s*\{\s*setSubScreen\('gstBusiness'\);\s*return true;/);
    expect(FLOW).toMatch(/return false;\s*\}\);/);
  });

  it('BR-312: the details page is editable only with customer.profile.edit AND customer.gst_details.manage, and saves only the changed fields', () => {
    expect(DETAIL).toMatch(/const editable = can\?\.\(GST_EDIT_PERMISSION\) === true && canManageGst;/);
    expect(DETAIL).toMatch(/buildPatchBody\(initial, values, options\)/);
    expect(DETAIL).toMatch(/fieldErrorsFromServer\(err\.fieldErrors\)/);
    expect(DETAIL).toMatch(/disabled=\{!saveEnabled\}/);
  });

  it('BR-312: GST status and verification reference are fixed read-only text with info and lock icons', () => {
    expect(DETAIL).toMatch(/'gstBusiness\.field\.gstStatusValue',\s*<InfoCircleIcon/);
    expect(DETAIL).toMatch(/'gstBusiness\.field\.verificationRefValue',\s*<LockIcon/);
  });

  it('every gstBusiness.* key the GST sources use exists in the English catalogue; no hex colours', () => {
    const used = new Set<string>();
    for (const source of [LIST, DETAIL, LOGIC]) {
      for (const match of source.matchAll(/'(gstBusiness\.[A-Za-z0-9_.]+)'/g)) used.add(match[1]!);
    }
    expect(used.size).toBeGreaterThan(10);
    for (const key of used) expect(Object.prototype.hasOwnProperty.call(en, key), key).toBe(true);
    for (const source of [LIST, DETAIL]) expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
