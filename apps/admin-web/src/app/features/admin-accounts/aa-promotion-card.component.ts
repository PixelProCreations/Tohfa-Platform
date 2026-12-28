/**
 * One card of mobile AdminRequestsApprovalScreen (PromotionCard). The request carries only ids, so
 * the target's name is GET /admin/accounts/{id}, read only by a holder of a code that route accepts
 * (targetLookupEnabled), otherwise a dash. Approve and Reject are drawn each on its own code
 * (BR-114 / BR-117), take the optional note (<= 500 chars) and ask for confirmation first; the
 * parent sends the decision.
 */
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, OnInit, Output, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { formatAdminDate } from '../notifications/notifications.logic';
import type { PromotionRequestDto } from './admin-accounts.api';
import { DECISION_NOTE_MAX, normalizeDecisionNote, promotionCardModel } from './admin-accounts-governance.logic';
import type { RoleDefinitionLike } from './admin-accounts.logic';
import { AdminAccountsService } from './admin-accounts.service';
import { AA_STRINGS, aat } from './admin-accounts.strings';

export interface DecisionRequest {
  id: string;
  decision: 'approve' | 'reject';
  note: string | undefined;
  name: string;
  toRole: string;
}

@Component({
  selector: 'tohfa-aa-promotion-card',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    <section class="wf-panel">
      <div class="wf-panel-head">
        <h2>{{ card().targetName }}</h2>
        <span class="badge badge-info">{{ roleChange() }}</span>
      </div>
      <div class="wf-panel-body">
        <p class="section-label">{{ s['adminGovernance.requests.card.reasonLabel'] }}</p>
        <p>{{ card().reason ?? s['adminGovernance.requests.card.noReason'] }}</p>
        <p class="aa-sub">{{ requested() }}</p>
        @if (canApprove || canReject) {
          <textarea
            class="input"
            rows="2"
            [ngModel]="note()"
            (ngModelChange)="onNote($event)"
            [placeholder]="notePlaceholder"
            [attr.aria-label]="notePlaceholder"
            [disabled]="busy"
          ></textarea>
          @if (noteError()) {
            <p class="error-text">{{ noteTooLong }}</p>
          }
          <div class="btn-row">
            @if (canReject) {
              <button type="button" class="btn btn-outline" (click)="ask('reject')" [disabled]="busy">{{ s['adminGovernance.requests.reject'] }}</button>
            }
            @if (canApprove) {
              <button type="button" class="btn btn-primary" (click)="ask('approve')" [disabled]="busy">{{ s['adminGovernance.requests.approve'] }}</button>
            }
          </div>
        }
      </div>
    </section>

    @if (confirming(); as c) {
      <div class="wf-modal-backdrop" role="presentation" (click)="confirming.set(null)">
        <div class="wf-modal" role="alertdialog" aria-modal="true" (click)="$event.stopPropagation()">
          <div class="wf-modal-head">
            <h3>{{ c.decision === 'approve' ? s['adminGovernance.requests.confirmApprove.title'] : s['adminGovernance.requests.confirmReject.title'] }}</h3>
          </div>
          <div class="wf-modal-body"><p>{{ confirmMessage(c.decision) }}</p></div>
          <div class="wf-modal-foot">
            <button type="button" class="btn btn-outline" (click)="confirming.set(null)">{{ s['adminGovernance.requests.cancel'] }}</button>
            <button type="button" [class]="c.decision === 'approve' ? 'btn btn-primary' : 'btn btn-danger'" (click)="send(c)">
              {{ c.decision === 'approve' ? s['adminGovernance.requests.approve'] : s['adminGovernance.requests.reject'] }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class AaPromotionCardComponent implements OnInit {
  private readonly api = inject(AdminAccountsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = AA_STRINGS;
  readonly notePlaceholder = aat('adminGovernance.requests.note.placeholder', { max: DECISION_NOTE_MAX });
  readonly noteTooLong = aat('adminGovernance.requests.note.tooLong', { max: DECISION_NOTE_MAX });

  @Input({ required: true }) set dto(value: PromotionRequestDto) {
    this.request.set(value);
  }
  @Input() set roles(value: readonly RoleDefinitionLike[]) {
    this.roleDefs.set(value);
  }
  @Input() lookupTarget = false;
  @Input() canApprove = false;
  @Input() canReject = false;
  @Input() busy = false;
  @Output() decide = new EventEmitter<DecisionRequest>();

  readonly request = signal<PromotionRequestDto | null>(null);
  readonly roleDefs = signal<readonly RoleDefinitionLike[]>([]);
  readonly targetName = signal<string | undefined>(undefined);
  readonly note = signal('');
  readonly noteError = signal(false);
  readonly confirming = signal<{ decision: 'approve' | 'reject'; note: string | undefined } | null>(null);

  readonly card = computed(() => promotionCardModel(this.request()!, this.roleDefs(), this.targetName()));
  readonly roleChange = computed(() => aat('adminGovernance.requests.card.roleChange', { from: this.card().fromRoleLabel, to: this.card().toRoleLabel }));
  readonly requested = computed(() =>
    aat('adminGovernance.requests.card.requested', { who: this.card().requestedByShort, when: formatAdminDate(this.card().requestedAt, new Date()) }),
  );

  ngOnInit(): void {
    const target = this.request()?.targetUserId;
    if (!this.lookupTarget || target === undefined) return;
    this.api
      .getAdminAccount(target)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (a) => this.targetName.set(a.fullName), error: () => this.targetName.set(undefined) });
  }

  onNote(value: string): void {
    this.note.set(value);
    if (this.noteError()) this.noteError.set(false);
  }

  ask(decision: 'approve' | 'reject'): void {
    const parsed = normalizeDecisionNote(this.note());
    if (!parsed.ok) {
      this.noteError.set(true);
      return;
    }
    this.noteError.set(false);
    this.confirming.set({ decision, note: parsed.note });
  }

  confirmMessage(decision: 'approve' | 'reject'): string {
    const c = this.card();
    return decision === 'approve'
      ? aat('adminGovernance.requests.confirmApprove.message', { name: c.targetName, from: c.fromRoleLabel, to: c.toRoleLabel })
      : aat('adminGovernance.requests.confirmReject.message', { name: c.targetName, from: c.fromRoleLabel });
  }

  send(c: { decision: 'approve' | 'reject'; note: string | undefined }): void {
    this.confirming.set(null);
    const card = this.card();
    this.decide.emit({ id: card.id, decision: c.decision, note: c.note, name: card.targetName, toRole: card.toRoleLabel });
  }
}
