/**
 * Add Expense as its own routed screen (design 74). The form, validation and the single
 * Idempotency-Key per visit all live in AddExpenseModalComponent, rendered here in page mode,
 * so the popup (still used for Edit) and this screen can never drift apart.
 */
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AddExpenseModalComponent } from './add-expense-modal.component';
import type { Expense } from './expenses.logic';

@Component({
  selector: 'tohfa-expense-add',
  standalone: true,
  imports: [AddExpenseModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tohfa-add-expense-modal [page]="true" (saved)="onSaved($event)" (closed)="back()" />`,
})
export class ExpenseAddComponent {
  private readonly router = inject(Router);

  onSaved(e: Expense): void {
    void this.router.navigate(['/finance/expenses'], { state: { expenseSaved: e.id } });
  }

  back(): void {
    void this.router.navigate(['/finance/expenses']);
  }
}
