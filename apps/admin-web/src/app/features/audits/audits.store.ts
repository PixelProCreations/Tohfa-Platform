/**
 * What the Audit Management views share while the module is open: the audit on screen, the history filters, the form
 * draft and the PDF opener. Provided by AuditsComponent, so everything is dropped on leaving the module.
 */
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import type { ScheduleAuditDraft } from './audits-form.logic';
import { defaultHistoryFilters } from './audits-visit.logic';
import { at } from './audits.strings';
import { AuditsService } from './audits.service';
import type { AuditDetailDto } from './audits.types';

/** The new tab has loaded the PDF by then. */
const REVOKE_AFTER_MS = 60_000;

@Injectable()
export class AuditsStore {
  private readonly api = inject(AuditsService);
  private readonly rbac = inject(RbacService);
  private readonly dialogs = inject(ProduceDialogs);

  readonly can = (code: string): boolean => this.rbac.can(code);

  readonly audit = new Resource<AuditDetailDto>();
  /** The audit opened last. It survives going back, so Generate Audit Report offers its PDF (mobile). */
  readonly selectedId = signal<string | null>(null);

  readonly historyFilters = signal(defaultHistoryFilters(new Date()));
  readonly historySearch = signal('');
  readonly historyFilterOpen = signal(false);

  /** Save Draft of a NEW audit, in memory only, as on mobile: there is no draft endpoint. */
  readonly newDraft = signal<ScheduleAuditDraft | null>(null);

  /** A PDF or a document is being fetched. */
  readonly opening = signal(false);

  private readonly pdfUrls: string[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pdfUrls.forEach((url) => URL.revokeObjectURL(url)));
  }

  /** Reads the audit; the same audit stays on screen while it is read again. */
  open(id: string | undefined): void {
    if (id === undefined) this.audit.clear();
    else {
      this.selectedId.set(id);
      this.audit.load(id, () => this.api.get(id));
    }
  }

  openReport(id: string): Promise<void> {
    return this.openInTab(async () => {
      const url = URL.createObjectURL(await firstValueFrom(this.api.report(id)));
      this.pdfUrls.push(url);
      setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
      return url;
    });
  }

  /** `find` picks the read URL from a fresh list: the URLs live 15 minutes (BR-54c). */
  openDocument<T>(request: Observable<T>, find: (answer: T) => string | null): Promise<void> {
    return this.openInTab(async () => find(await firstValueFrom(request)));
  }

  /** The tab is opened inside the click, or the popup blocker refuses it, and gets its address once the file is known. */
  private async openInTab(read: () => Promise<string | null>): Promise<void> {
    if (this.opening()) return;
    const tab = window.open('', '_blank');
    this.opening.set(true);
    try {
      const url = await read();
      if (url === null) {
        tab?.close();
        this.dialogs.notice(at('admin.documentPreview.noDocument.title'), at('admin.documentPreview.noDocument.body'));
      } else if (tab !== null) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        this.dialogs.notice(at('admin.documentPreview.failed.title'), at('admin.audits.web.popupBlocked'), 'error');
      }
    } catch (err) {
      tab?.close();
      this.dialogs.notice(at('admin.documentPreview.failed.title'), produceErrorText(err), 'error');
    } finally {
      this.opening.set(false);
    }
  }
}
