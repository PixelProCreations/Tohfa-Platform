/**
 * Card 9 "Document Uploads" of Create account (mobile CreateStaffAccountScreen), drawn for a staff
 * record only (a login has no document uploads, BR-297). One row per STAFF_DOCUMENT_ROWS entry with
 * its "Optional" pill; the ID proof and bank proof rows only show the state of the slot their own
 * card uploads (one slot each, never sent twice, BR-299).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { uploadStatusText, type UploadPick } from './create-account.logic';
import { CreateAccountCardComponent } from './create-account-field.component';
import { CreateAccountUploadRowComponent } from './create-account-upload-row.component';
import type { AccountForm } from './workforce-staff-account.logic';
import { STAFF_DOCUMENT_ROWS, type StaffUploadSlot } from './workforce-staff-uploads.logic';
import { st, type StaffStringKey } from './workforce-staff.strings';

@Component({
  selector: 'tohfa-ca-documents',
  standalone: true,
  imports: [CommonModule, CreateAccountCardComponent, CreateAccountUploadRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <tohfa-ca-card step="9" [title]="t('staffAccess.create.documents')" [subtitle]="t('staffAccess.create.documentsSub')">
      <div *ngFor="let doc of rows" class="ca-doc">
        <p class="ca-doc-title">{{ t(doc.title) }}</p>
        <p class="ca-helper">{{ t(doc.sub) }}</p>
        <span class="badge badge-muted ca-doc-pill">{{ t('staffAccess.create.optionalPill') }}</span>
        <tohfa-ca-upload
          *ngIf="doc.managedIn === null; else managed"
          [slot]="doc.docType"
          [label]="t(doc.title)"
          [state]="form().uploads[doc.docType]"
          (picked)="picked.emit({ slot: doc.docType, file: $event })"
          (removed)="removed.emit(doc.docType)"
        />
        <ng-template #managed>
          <p class="ca-upload-status" [class.failed]="form().uploads[doc.docType].status === 'failed'">
            {{ statusText(doc.docType) }}
          </p>
        </ng-template>
      </div>
    </tohfa-ca-card>
  `,
})
export class CreateAccountDocumentsComponent {
  readonly form = input.required<AccountForm>();
  readonly picked = output<UploadPick>();
  readonly removed = output<StaffUploadSlot>();

  readonly rows = STAFF_DOCUMENT_ROWS;

  t(key: StaffStringKey): string {
    return st(key);
  }

  statusText(slot: StaffUploadSlot): string {
    return uploadStatusText(this.form().uploads[slot]);
  }
}
