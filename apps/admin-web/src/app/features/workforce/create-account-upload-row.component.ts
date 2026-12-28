/**
 * One BR-299 upload control (mobile CreateStaffAccountScreen `uploadControl()`): the slot's state as
 * text (never "uploaded" unless the upload finished), the pick button (Choose photo / Choose file /
 * Replace / Try again; a busy note while uploading) and Remove once the slot is not empty. The web
 * stand-in for mobile's picker is a hidden file input behind the labelled button; the parent runs
 * pickAndUploadStaffFile on the File it emits.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { uploadActionKey, uploadStatusText } from './create-account.logic';
import { STAFF_DOCUMENT_ACCEPT, STAFF_PHOTO_ACCEPT, type StaffUploadSlot, type UploadSlotState } from './workforce-staff-uploads.logic';
import { st } from './workforce-staff.strings';

@Component({
  selector: 'tohfa-ca-upload',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-create.css'],
  template: `
    <div class="ca-upload">
      <p class="ca-upload-status" [class.failed]="state().status === 'failed'" aria-live="polite">{{ statusText() }}</p>
      <div class="ca-upload-actions">
        <input
          #file
          class="ca-hidden-file"
          type="file"
          tabindex="-1"
          aria-hidden="true"
          [accept]="accept()"
          (change)="onFile(file)"
        />
        <button
          *ngIf="state().status !== 'uploading'"
          type="button"
          class="btn btn-outline btn-sm"
          [attr.aria-label]="actionText() + ', ' + label()"
          (click)="file.click()"
        >
          {{ actionText() }}
        </button>
        <button
          *ngIf="state().status !== 'empty'"
          type="button"
          class="link-btn"
          [attr.aria-label]="removeText + ', ' + label()"
          (click)="removed.emit()"
        >
          {{ removeText }}
        </button>
      </div>
    </div>
  `,
})
export class CreateAccountUploadRowComponent {
  readonly slot = input.required<StaffUploadSlot>();
  readonly label = input.required<string>();
  readonly state = input.required<UploadSlotState>();
  readonly picked = output<File>();
  readonly removed = output<void>();

  readonly removeText = st('staffAccountCreate.upload.remove');
  readonly statusText = computed(() => uploadStatusText(this.state()));
  readonly actionText = computed(() => st(uploadActionKey(this.slot(), this.state())));
  readonly accept = computed(() => (this.slot() === 'photo' ? STAFF_PHOTO_ACCEPT : STAFF_DOCUMENT_ACCEPT));

  onFile(el: HTMLInputElement): void {
    const file = el.files?.[0];
    // Reset so picking the same file again (Try again) still fires a change.
    el.value = '';
    if (file !== undefined) this.picked.emit(file);
  }
}
