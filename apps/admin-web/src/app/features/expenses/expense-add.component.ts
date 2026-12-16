/**
 * Add Expense route (`/finance/expenses/new`) hosting the full Expenses screen in the background
 * with the Add Expense modal open on top, so users always have full Expenses context.
 */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ExpensesListComponent } from './expenses-list.component';

@Component({
  selector: 'tohfa-expense-add',
  standalone: true,
  imports: [ExpensesListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tohfa-expenses-list [openAddModal]="true" />`,
})
export class ExpenseAddComponent {}
