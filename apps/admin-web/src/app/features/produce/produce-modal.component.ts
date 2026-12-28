/** The one popup of this module: title, close button, Escape / backdrop close, focus moved in and given back. */
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  inject,
  viewChild,
  type AfterViewInit,
  type OnDestroy,
} from '@angular/core';
import { pt } from './produce.strings';

let nextId = 0;
/** The open popups, topmost last: only that one answers Escape. */
const open: ProduceModalComponent[] = [];

@Component({
  selector: 'tohfa-produce-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <div class="ck-overlay" (click)="onBackdrop($event)">
      <div #panel class="ck-dialog pc-dialog" [class.wide]="wide" role="dialog" aria-modal="true" [attr.aria-labelledby]="titleId" tabindex="-1">
        <div class="ck-dialog-head">
          <div>
            <h2 [id]="titleId">{{ title }}</h2>
            @if (subtitle) {
              <p class="caption pc-flush">{{ subtitle }}</p>
            }
          </div>
          <button type="button" class="ck-dialog-close" [attr.aria-label]="t('produce.close')" (click)="closed.emit()">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="pc-dialog-body"><ng-content></ng-content></div>
        <ng-content select="[modalFooter]"></ng-content>
      </div>
    </div>
  `,
})
export class ProduceModalComponent implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private readonly returnTo = document.activeElement;

  @Input({ required: true }) title = '';
  @Input() subtitle: string | null = null;
  @Input() wide = false;
  @Output() readonly closed = new EventEmitter<void>();

  readonly t = pt;
  readonly titleId = `pc-modal-${(nextId += 1)}`;

  ngAfterViewInit(): void {
    open.push(this);
    const first = this.host.nativeElement.querySelector<HTMLElement>('[data-autofocus]');
    (first ?? this.panel().nativeElement).focus();
  }

  ngOnDestroy(): void {
    const at = open.indexOf(this);
    if (at !== -1) open.splice(at, 1);
    if (this.returnTo instanceof HTMLElement) this.returnTo.focus();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (open[open.length - 1] === this) this.closed.emit();
  }

  onBackdrop(event: Event): void {
    if (event.target === event.currentTarget) this.closed.emit();
  }
}
