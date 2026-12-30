/**
 * Client bug "Preview is not working in super admin": the Super Admin's
 * Preview entry points that did not use the shared in-app viewer
 * (useAdminDocumentPreview, utils/documentPreview.ts):
 *
 *   - Farmer detail, KYC tab: the document rows' "View document" link and the
 *     certificate's "View document" handed the URL to Linking.openURL (Chrome).
 *     The document link used the URL loaded with the screen, which expires after
 *     15 minutes (BR-54c); the certificate link swallowed every error (a 404
 *     did nothing at all). Both now open in the in-app viewer, minting a fresh
 *     signed URL on each tap (GET /admin/farmers/{id}/documents,
 *     GET /admin/certifications/{id}/document, BR-142).
 *   - Purchase & Sales Orders > Invoice: SalesInvoiceScreen was never given an
 *     invoice id, so "Download PDF" was always disabled. It now takes the
 *     order id and resolves the order's invoice (GET /admin/orders/{id}
 *     `invoice.id`) on tap, then the invoice's signed link.
 *   - Community group feed: a PDF attachment left the app via Linking.openURL;
 *     images and PDFs now open in the in-app viewer.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as FarmersApi from '../api/farmers';
import type * as CertsApi from '../api/certifications';
import type * as OrdersApi from '../api/orders';
import type * as LearningApi from '../api/learning';

const mocks = vi.hoisted(() => ({
  openURL: vi.fn(async () => undefined),
  previewOpen: vi.fn(),
  listFarmerDocuments: vi.fn(),
  getCertificationDocumentUrl: vi.fn(),
  verifyCertification: vi.fn(),
  getAdminOrder: vi.fn(),
  getInvoiceDownloadUrl: vi.fn(),
  listAdminGroupPosts: vi.fn(),
}));

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: vi.fn() },
  Image: 'Image',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Linking: { openURL: mocks.openURL },
  Modal: ({ visible, children }: { visible?: boolean; children?: React.ReactNode }) =>
    visible ? React.createElement('Modal', null, children) : null,
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  Pressable: 'Pressable',
  RefreshControl: 'RefreshControl',
  SafeAreaView: 'SafeAreaView',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {} },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  G: 'G',
  Line: 'Line',
  Path: 'Path',
  Polyline: 'Polyline',
  Rect: 'Rect',
}));
vi.mock('@tohfa/mobile-ui', () => ({
  DocumentPreviewButton: 'DocumentPreviewButton',
  Icon: 'Icon',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  EmptyState: 'EmptyState',
  ErrorState: 'ErrorState',
  LoadingState: 'LoadingState',
  buildThemeForRole: () => ({ accent: 'a', accentTint: 'b', emptyIconBg: 'c', emptyTitle: 'd' }),
  RoleCode: { MAIN_WH_ADMIN: 'MAIN_WH_ADMIN' },
  useDocumentPreview: () => ({ open: mocks.previewOpen, openingKey: null, viewer: React.createElement('PreviewViewer') }),
}));
vi.mock('@react-native-documents/picker', () => ({
  pick: vi.fn(),
  keepLocalCopy: vi.fn(),
  isErrorWithCode: vi.fn(() => false),
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  types: { images: 'public.image', pdf: 'com.adobe.pdf' },
}));
vi.mock('../../../shell/uploads/signedUpload', () => ({ uploadSignedFile: vi.fn() }));
vi.mock('../api/farmers', async (importOriginal) => ({
  ...(await importOriginal<typeof FarmersApi>()),
  listFarmerDocuments: mocks.listFarmerDocuments,
}));
vi.mock('../api/certifications', async (importOriginal) => ({
  ...(await importOriginal<typeof CertsApi>()),
  getCertificationDocumentUrl: mocks.getCertificationDocumentUrl,
  verifyCertification: mocks.verifyCertification,
}));
vi.mock('../api/orders', async (importOriginal) => ({
  ...(await importOriginal<typeof OrdersApi>()),
  getAdminOrder: mocks.getAdminOrder,
}));
vi.mock('../api/invoices', () => ({ getInvoiceDownloadUrl: mocks.getInvoiceDownloadUrl }));
vi.mock('../api/learning', async (importOriginal) => ({
  ...(await importOriginal<typeof LearningApi>()),
  listAdminGroupPosts: mocks.listAdminGroupPosts,
}));
// SalesInvoiceScreen borrows only an icon and a palette from the channel overview.
vi.mock('../screens/sales/SalesChannelOverviewScreen', () => ({
  BackChevronIcon: () => null,
  SALES_PALETTE: new Proxy({}, { get: () => 'palette' }),
}));

import { KycTab } from '../screens/farmers/detail/KycTab';
import type { FarmerDetailAccess } from '../screens/farmers/detail/model';
import { SalesInvoiceScreen } from '../screens/sales/SalesInvoiceScreen';
import { AdminGroupFeedSection } from '../screens/community/AdminGroupFeedSection';
import { t } from '../i18n';

const FARMER_ID = '00000000-0000-4000-8000-0000000000f1';

const access: FarmerDetailAccess = {
  canView: true,
  canEdit: true,
  canEditLockedFields: true,
  canDisable: true,
  canDeactivate: true,
  canViewDocuments: true,
  canVerifyDocuments: true,
  canViewBankAccounts: true,
  canViewRating: true,
  canEditRating: true,
  canViewSubscription: true,
  canViewCertifications: true,
  canVerifyCertification: true,
  canViewSoil: true,
  canUseRecordDesignActions: true,
};

const doc = {
  id: 'doc-1',
  docType: 'ID_PROOF' as const,
  mimeType: 'image/jpeg',
  sizeBytes: 10,
  isMandatory: true,
  verificationStatus: 'VERIFIED' as const,
  isVerified: true,
  verifiedAt: null,
  rejectReason: null,
  uploadedAt: '2026-01-01T00:00:00Z',
  readUrl: 'http://localhost:3000/storage/farmer-docs/a.jpg?expires=old&sig=old',
  fileName: null,
};

const cert = {
  id: 'cert-1',
  farmerId: FARMER_ID,
  certType: 'PGS' as const,
  customTypeName: null,
  certNumber: 'PGS-1',
  expiresOn: '2027-01-01',
  documentUrl: 'http://localhost:3000/storage/certificates/c.pdf',
  verificationStatus: 'VERIFIED' as const,
  blocksListings: false,
  createdAt: '2026-01-01T00:00:00Z',
};

async function render(element: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
    await Promise.resolve();
  });
  return tree;
}

function pressables(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  return tree.root.findAll(
    (n) => ((n.type as unknown) === 'TouchableOpacity' || (n.type as unknown) === 'DocumentPreviewButton') && typeof n.props['onPress'] === 'function',
  );
}

function textOf(node: ReactTestInstance): string {
  return node
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => n.children.filter((c) => typeof c === 'string').join(''))
    .join(' ');
}

type OpenRequest = {
  key: string;
  title: string;
  contentType?: string;
  source: { url?: string | null; getUrl?: (signal?: AbortSignal) => Promise<unknown> };
};

function lastOpen(): OpenRequest {
  const call = mocks.previewOpen.mock.calls.at(-1);
  expect(call).toBeDefined();
  return call![0] as OpenRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Super Admin farmer detail, KYC tab: documents and certificates preview in-app', () => {
  async function renderKyc() {
    return render(
      <KycTab
        farmerId={FARMER_ID}
        access={access}
        documents={{ documents: [doc], isLoading: false, error: null, refresh: vi.fn() } as never}
        verify={{ run: vi.fn(), isPending: false, error: null, reset: vi.fn() }}
        certifications={{ items: [cert], total: 1 } as never}
      />,
    );
  }

  it('renders the shared viewer once', async () => {
    const tree = await renderKyc();
    expect(tree.root.findAll((n) => (n.type as unknown) === 'PreviewViewer')).toHaveLength(1);
  });

  it('no control on the KYC tab hands a document URL to the external browser', async () => {
    const tree = await renderKyc();
    for (const p of pressables(tree)) {
      if (textOf(p) === t('farmerDetail.kyc.verify')) continue;
      await act(async () => {
        p.props['onPress']();
        await Promise.resolve();
      });
    }
    expect(mocks.openURL).not.toHaveBeenCalled();
  });

  it('a document Preview re-reads the list and opens the fresh signed URL, not the one loaded with the screen', async () => {
    const tree = await renderKyc();
    const btn = tree.root.find((n) => n.props['testID'] === `farmerDetail.kyc.preview.${doc.id}`);
    act(() => btn.props['onPress']());
    const req = lastOpen();
    mocks.listFarmerDocuments.mockResolvedValue({ items: [{ ...doc, readUrl: 'https://x/a.jpg?expires=new&sig=new' }] });
    await expect(req.source.getUrl!()).resolves.toBe('https://x/a.jpg?expires=new&sig=new');
    expect(mocks.listFarmerDocuments).toHaveBeenCalledWith(FARMER_ID, undefined);
  });

  it('BR-142: a certificate Preview mints a signed URL through GET /admin/certifications/{id}/document and opens it in-app', async () => {
    const tree = await renderKyc();
    const btn = tree.root.find((n) => n.props['testID'] === `farmerDetail.kyc.certPreview.${cert.id}`);
    act(() => btn.props['onPress']());
    const req = lastOpen();
    expect(req.key).toBe(`cert:${cert.id}`);
    mocks.getCertificationDocumentUrl.mockResolvedValue({ readUrl: 'https://x/c.pdf?expires=e&sig=s', expiresAt: 'z' });
    await expect(req.source.getUrl!()).resolves.toBe('https://x/c.pdf?expires=e&sig=s');
    expect(mocks.getCertificationDocumentUrl).toHaveBeenCalledWith(cert.id, undefined);
    expect(mocks.openURL).not.toHaveBeenCalled();
  });
});

describe('Super Admin Purchase & Sales Orders > Invoice: Download PDF works from the order', () => {
  it('with only the order id, the button is enabled and resolves the order invoice then its signed link', async () => {
    const tree = await render(<SalesInvoiceScreen orderId="ord-1" invoiceNumber="INV-1" />);
    const btn = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(t('wiringSales.invoice.downloadPdf')),
    );
    expect(btn.props['disabled']).toBeFalsy();
    act(() => btn.props['onPress']());
    const req = lastOpen();
    expect(req.contentType).toBe('application/pdf');

    mocks.getAdminOrder.mockResolvedValue({ invoice: { id: 'inv-9', invoiceNumber: 'INV-1', status: 'ISSUED' } });
    mocks.getInvoiceDownloadUrl.mockResolvedValue({ url: 'https://x/v1/invoices/inv-9/download?token=t', contentType: 'application/pdf' });
    await expect(req.source.getUrl!()).resolves.toEqual({ url: 'https://x/v1/invoices/inv-9/download?token=t', contentType: 'application/pdf' });
    expect(mocks.getAdminOrder).toHaveBeenCalledWith('ord-1', undefined);
    expect(mocks.getInvoiceDownloadUrl).toHaveBeenCalledWith('inv-9');
  });

  it('an order with no invoice yet resolves to "no document", never a fetch of a dash id', async () => {
    const tree = await render(<SalesInvoiceScreen orderId="ord-2" />);
    const btn = tree.root.find(
      (n) => (n.type as unknown) === 'TouchableOpacity' && textOf(n).includes(t('wiringSales.invoice.downloadPdf')),
    );
    act(() => btn.props['onPress']());
    mocks.getAdminOrder.mockResolvedValue({ invoice: null });
    await expect(lastOpen().source.getUrl!()).resolves.toBeNull();
    expect(mocks.getInvoiceDownloadUrl).not.toHaveBeenCalled();
  });

  it('PurchaseSalesOrdersScreen hands the order id to the invoice screen', () => {
    const src = fs.readFileSync(path.join(__dirname, '../screens/sales/PurchaseSalesOrdersScreen.tsx'), 'utf8');
    const block = src.slice(src.indexOf('<SalesInvoiceScreen'), src.indexOf('/>', src.indexOf('<SalesInvoiceScreen')));
    expect(block).toMatch(/orderId=\{/);
  });
});

describe('Super Admin community group feed: attachments open in the in-app viewer', () => {
  const post = (id: string, mimeType: string, url: string) => ({
    id,
    groupId: 'g1',
    authorFarmerId: 'f1',
    authorRole: 'FARMER' as const,
    authorName: 'Farmer',
    isSelf: false,
    body: 'hello',
    media: { uploadId: `u-${id}`, url, mimeType, sizeBytes: 1 },
    commentsCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  it('a PDF attachment opens in the viewer, not Chrome; an image opens in the same viewer', async () => {
    mocks.listAdminGroupPosts.mockResolvedValue({
      items: [post('p-pdf', 'application/pdf', 'https://x/doc.pdf?sig=1'), post('p-img', 'image/jpeg', 'https://x/a.jpg?sig=2')],
    });
    const tree = await render(<AdminGroupFeedSection groupId="g1" allowed />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(tree.root.findAll((n) => (n.type as unknown) === 'PreviewViewer')).toHaveLength(1);

    const pdf = tree.root.find((n) => n.props['testID'] === 'community.groupFeed.postDoc.p-pdf' && (n.type as unknown) === 'TouchableOpacity');
    act(() => pdf.props['onPress']());
    expect(mocks.openURL).not.toHaveBeenCalled();
    expect(lastOpen()).toMatchObject({ contentType: 'application/pdf', source: { url: 'https://x/doc.pdf?sig=1' } });

    const img = tree.root.find((n) => n.props['testID'] === 'community.groupFeed.postImage.p-img' && (n.type as unknown) === 'TouchableOpacity');
    act(() => img.props['onPress']());
    expect(lastOpen()).toMatchObject({ contentType: 'image/jpeg', source: { url: 'https://x/a.jpg?sig=2' } });
  });
});
