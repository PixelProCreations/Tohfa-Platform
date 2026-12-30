/**
 * BR-215e: the application detail's document Preview opens the document's
 * signed `readUrl`, re-read from GET /admin/farmer-applications/{id} on every
 * tap, never the stored `fileUrl` (the unsigned public URL the storage read
 * route refuses, BR-54c). A document the server minted no readUrl for takes
 * the "no document" path.
 *
 * DocumentsSection is rendered on its own: the full detail screen's suite
 * (applications_documents.test.tsx) mocks @tohfa/mobile-ui too narrowly to load.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
vi.mock('react-native-svg', () => ({ default: 'Svg', Circle: 'Circle', Path: 'Path', Rect: 'Rect' }));

const preview = vi.hoisted(() => ({
  open: vi.fn(),
  options: null as null | { onNoDocument?: () => void; onFailed?: (e: unknown) => void },
}));
vi.mock('../utils/useAdminDocumentPreview', () => ({
  useAdminDocumentPreview: (options: { onNoDocument?: () => void; onFailed?: (e: unknown) => void }) => {
    preview.options = options;
    return { open: preview.open, openingKey: null, viewer: null };
  },
  AdminDocumentPreviewButton: (props: Record<string, unknown>) =>
    React.createElement('TouchableOpacity', { testID: props['testID'], onPress: props['onPress'], disabled: props['disabled'] }),
}));

const hooks = vi.hoisted(() => ({ useReviewApplicationDocument: vi.fn() }));
vi.mock('../api/farmerHooks', () => hooks);

const api = vi.hoisted(() => ({ getFarmerApplication: vi.fn() }));
vi.mock('../api/farmerApplications', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getFarmerApplication: api.getFarmerApplication,
}));

import { resolveDocumentPreview, type DocumentPreviewSource } from '../../../../../../packages/mobile-ui/src/documentPreviewModel';
import type { ApplicationDetailView, ApplicationDocumentView } from '../api/farmerTypes';
import { t } from '../i18n';
import { DocumentsSection } from '../screens/registration/detail/DocumentsSection';

const APP_ID = '0b9c7a52-3f7e-4b55-9a51-6f2b1f0c1a01';
const ID_KEY = 'a'.repeat(32);
const PUBLIC_URL = 'http://localhost:3000/storage/farmer-applications/id.jpg';

function doc(over: Partial<ApplicationDocumentView> = {}): ApplicationDocumentView {
  return {
    docType: 'ID_PROOF',
    docSubType: 'Aadhaar Card',
    fileName: 'id.jpg',
    fileUrl: PUBLIC_URL,
    documentKey: ID_KEY,
    readUrl: 'https://signed.test/id.jpg?sig=loaded',
    ...over,
  };
}

function app(documents: ApplicationDocumentView[]): ApplicationDetailView {
  return { id: APP_ID, status: 'DOCS_REVIEW', isDraft: false, documents } as unknown as ApplicationDetailView;
}

function mount(documents: ApplicationDocumentView[]): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<DocumentsSection app={app(documents)} applicationId={APP_ID} />);
  });
  return tree;
}

function previewButton(tree: renderer.ReactTestRenderer): ReactTestInstance {
  return tree.root.findAll((n) => typeof n.type === 'string' && n.props['testID'] === 'farmerApps.preview')[0]!;
}

beforeEach(() => {
  vi.clearAllMocks();
  preview.options = null;
  hooks.useReviewApplicationDocument.mockImplementation(() => ({
    run: vi.fn(),
    finish: vi.fn(),
    reset: vi.fn(),
    isPending: false,
    error: null,
  }));
});

describe('BR-215e: application document preview opens the signed readUrl', () => {
  it('BR-215e: a tap re-reads the application and opens that document\'s fresh readUrl, never its fileUrl', async () => {
    let reads = 0;
    api.getFarmerApplication.mockImplementation(async () => {
      reads += 1;
      return { id: APP_ID, documents: [{ documentKey: ID_KEY, fileUrl: PUBLIC_URL, readUrl: `https://signed.test/id.jpg?sig=${reads}` }] };
    });
    const tree = mount([doc()]);
    act(() => {
      (previewButton(tree).props['onPress'] as () => void)();
    });

    expect(preview.open).toHaveBeenCalledTimes(1);
    const { source, key } = preview.open.mock.calls[0]![0] as { source: DocumentPreviewSource; key: string };
    expect(key).toBe('ID_PROOF');
    expect('getUrl' in source).toBe(true);
    expect(await resolveDocumentPreview(source)).toEqual({ kind: 'open', url: 'https://signed.test/id.jpg?sig=1' });
    // Minted on tap: a second resolve reads again, so an expired URL is never reused.
    expect(await resolveDocumentPreview(source)).toEqual({ kind: 'open', url: 'https://signed.test/id.jpg?sig=2' });
    expect(api.getFarmerApplication).toHaveBeenCalledWith(APP_ID, undefined);
    expect(JSON.stringify(preview.open.mock.calls)).not.toContain(PUBLIC_URL);
  });

  it('BR-215e: a document the server minted no readUrl for resolves to "no document", and the screen says so', async () => {
    api.getFarmerApplication.mockResolvedValue({ id: APP_ID, documents: [{ documentKey: ID_KEY, fileUrl: PUBLIC_URL, readUrl: null }] });
    const tree = mount([doc({ readUrl: null })]);
    act(() => {
      (previewButton(tree).props['onPress'] as () => void)();
    });
    const { source } = preview.open.mock.calls[0]![0] as { source: DocumentPreviewSource };
    expect(await resolveDocumentPreview(source)).toEqual({ kind: 'noDocument' });

    act(() => preview.options!.onNoDocument!());
    const texts = tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => String(n.props['children']));
    expect(texts).toContain(t('farmerApps.doc.noFile'));
  });
});
