/**
 * ZM-08 Zone Map & Boundary (mobile view `zone_map`). The API carries no zone geometry, so this is
 * mobile's schematic: five drawn zone rectangles labelled with the first five zones' short codes
 * (the dash when there are fewer), pins with no counts, and the five tools. A click drops a pin,
 * adds a boundary point or counts a selection locally; "Add to {zone}", Review and Save, Remove point
 * and Reset are "Not available yet". Overlapping boundaries has no source: the dash.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { ZoneViewBase } from './zone-view-base';
import { mapSlotLabels } from './zones.logic';

type MapTool = 'View' | 'Add pin' | 'Select' | 'Draw boundary' | 'Edit boundary';
interface Pt {
  x: number;
  y: number;
}
interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
  lx: number;
  ly: number;
  tone: string;
  pins: ReadonlyArray<readonly [number, number]>;
}

const VIEW_W = 340;
const VIEW_H = 260;

/** The design's drawing (mobile coordinates), not geography. */
const SLOTS: readonly Slot[] = [
  { x: 16, y: 14, w: 88, h: 112, lx: 60, ly: 52, tone: 'purple', pins: [[38, 30], [76, 40], [52, 68], [32, 94], [82, 92]] },
  { x: 116, y: 14, w: 104, h: 72, lx: 168, ly: 30, tone: 'brand', pins: [[136, 28], [192, 28], [168, 46], [134, 62], [160, 68], [200, 62]] },
  { x: 126, y: 94, w: 94, h: 62, lx: 173, ly: 108, tone: 'ok', pins: [[142, 104], [196, 102], [173, 118], [150, 134], [202, 136]] },
  { x: 230, y: 72, w: 90, h: 86, lx: 275, ly: 90, tone: 'info', pins: [[296, 84], [272, 104], [248, 126], [290, 132]] },
  { x: 16, y: 134, w: 98, h: 74, lx: 65, ly: 152, tone: 'muted', pins: [[94, 144], [64, 164], [38, 178], [96, 182]] },
];
const LOOSE_PINS: ReadonlyArray<readonly [number, number]> = [[116, 120], [268, 26], [305, 30]];
const HANDLES: ReadonlyArray<readonly [number, number]> = [[116, 14], [168, 14], [220, 14], [220, 50], [220, 86], [168, 86], [116, 86], [116, 50]];
const GRID_X = Array.from({ length: 13 }, (_, i) => (i + 1) * 25);
const GRID_Y = Array.from({ length: 10 }, (_, i) => (i + 1) * 25);

@Component({
  selector: 'tohfa-zone-map',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  styles: [
    `
      .canvas {
        width: 100%;
        max-width: 760px;
        display: block;
        cursor: crosshair;
      }
      .bg { fill: var(--ok-bg); }
      .grid { stroke: var(--tohfa-border); stroke-width: 1; }
      .slot { stroke-width: 1.6; fill-opacity: 0.6; }
      .slot.purple { stroke: var(--purple); fill: var(--purple-bg); }
      .slot.brand { stroke: var(--tohfa-primary); fill: var(--tohfa-primary-pale); stroke-width: 2; }
      .slot.ok { stroke: var(--ok); fill: var(--ok-bg); }
      .slot.info { stroke: var(--info); fill: var(--info-bg); }
      .slot.muted { stroke: var(--tohfa-slate); fill: var(--tohfa-page); stroke-dasharray: 4 3; }
      .pin { stroke: var(--tohfa-neutral-white); stroke-width: 1.5; }
      .pin.purple { fill: var(--purple); }
      .pin.brand { fill: var(--tohfa-primary); }
      .pin.ok { fill: var(--ok); }
      .pin.info { fill: var(--info); }
      .pin.muted { fill: var(--tohfa-slate); }
      .slot-label { fill: var(--tohfa-ink); font-size: 10.5px; font-weight: 800; text-anchor: middle; }
      .pin-label { fill: var(--tohfa-ink); font-size: 7.5px; font-weight: 700; text-anchor: middle; }
      .handle { fill: var(--tohfa-neutral-white); stroke: var(--tohfa-primary); stroke-width: 2.5; }
      .drop-halo { fill: var(--tohfa-primary-pale); }
      .drop { fill: var(--tohfa-primary); stroke: var(--tohfa-neutral-white); stroke-width: 2; }
      .edge { stroke: var(--tohfa-primary); stroke-width: 2; stroke-dasharray: 4 2; }
      .map-card { max-width: 800px; }
    `,
  ],
  template: `
    <div class="tabs" role="toolbar">
      <button *ngFor="let tool of tools" type="button" class="tab" [class.active]="activeTool() === tool" (click)="activeTool.set(tool)">
        {{ valueLabel(tool) }}
      </button>
    </div>

    <div class="grid-2">
      <div class="card map-card">
        <svg class="canvas" [attr.viewBox]="'0 0 ' + w + ' ' + h" role="img" [attr.aria-label]="s['zones.ui.title.zoneMap']" (click)="onCanvas($event)">
          <rect class="bg" x="0" y="0" [attr.width]="w" [attr.height]="h" rx="12"></rect>
          <line *ngFor="let gx of gridX" class="grid" [attr.x1]="gx" y1="0" [attr.x2]="gx" [attr.y2]="h"></line>
          <line *ngFor="let gy of gridY" class="grid" x1="0" [attr.y1]="gy" [attr.x2]="w" [attr.y2]="gy"></line>
          <g *ngFor="let slot of slots; let i = index">
            <rect [attr.class]="'slot ' + slot.tone" [attr.x]="slot.x" [attr.y]="slot.y" [attr.width]="slot.w" [attr.height]="slot.h" rx="3"></rect>
            <text class="slot-label" [attr.x]="slot.lx" [attr.y]="slot.ly">{{ labels()[i] ?? dash }}</text>
            <g *ngFor="let p of slot.pins">
              <circle [attr.class]="'pin ' + slot.tone" [attr.cx]="p[0]" [attr.cy]="p[1]" r="5.5"></circle>
              <text class="pin-label" [attr.x]="p[0]" [attr.y]="p[1] + 13">{{ dash }}</text>
            </g>
          </g>
          <g *ngFor="let p of loosePins">
            <circle class="pin muted" [attr.cx]="p[0]" [attr.cy]="p[1]" r="5"></circle>
            <text class="pin-label" [attr.x]="p[0]" [attr.y]="p[1] + 11">{{ dash }}</text>
          </g>
          <g *ngIf="activeTool() === 'Edit boundary'">
            <circle *ngFor="let p of handles" class="handle" [attr.cx]="p[0]" [attr.cy]="p[1]" r="5.5"></circle>
          </g>
          <g *ngIf="activeTool() === 'Add pin' && droppedPin() as d">
            <circle class="drop-halo" [attr.cx]="d.x" [attr.cy]="d.y" r="12"></circle>
            <circle class="drop" [attr.cx]="d.x" [attr.cy]="d.y" r="6.5"></circle>
          </g>
          <g *ngIf="activeTool() === 'Draw boundary'">
            <ng-container *ngFor="let p of points(); let i = index">
              <line *ngIf="i > 0" class="edge" [attr.x1]="points()[i - 1]?.x" [attr.y1]="points()[i - 1]?.y" [attr.x2]="p.x" [attr.y2]="p.y"></line>
              <circle class="drop" [attr.cx]="p.x" [attr.cy]="p.y" r="5.5"></circle>
            </ng-container>
          </g>
        </svg>
        <p class="caption">{{ helper() }}</p>
      </div>

      <div>
        <div *ngIf="activeTool() === 'Add pin'" class="card">
          <p class="muted">{{ droppedPin() ? t('zones.map.pinAt', { x: droppedPin()?.x ?? 0, y: droppedPin()?.y ?? 0 }) : s['zones.map.noPin'] }}</p>
        </div>

        <div *ngIf="activeTool() === 'Select'" class="card">
          <div class="kv"><span class="kv-label">{{ s['zones.ui.selected'] }}</span><span class="kv-value">{{ selected() }}</span></div>
          <div class="btn-row">
            <button type="button" class="btn" [class.btn-primary]="selected() > 0" (click)="addToZone()">
              {{ t('zones.map.addTo', { zone: store.selectedZone().shortCode || dash }) }}
            </button>
            <button type="button" class="btn" (click)="selected.set(0)">{{ s['zones.ui.clear'] }}</button>
          </div>
        </div>

        <div *ngIf="activeTool() === 'Draw boundary'" class="card">
          <div class="kv"><span class="kv-label">{{ s['zones.ui.points'] }}</span><span class="kv-value">{{ points().length }}</span></div>
          <div class="btn-row">
            <button type="button" class="btn" (click)="undo()">{{ s['zones.ui.undo'] }}</button>
            <button type="button" class="btn" (click)="points.set([])">{{ s['zones.ui.clear'] }}</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn" [class.btn-primary]="points().length >= 3" (click)="reviewDrawn()">{{ s['zones.ui.reviewAndSave'] }}</button>
          </div>
        </div>

        <div *ngIf="activeTool() === 'Edit boundary'" class="card">
          <div class="kv"><span class="kv-label">{{ s['zones.ui.points'] }}</span><span class="kv-value">{{ dash }}</span></div>
          <div class="kv"><span class="kv-label">{{ s['zones.ui.areaMapUnits'] }}</span><span class="kv-value">{{ dash }}</span></div>
          <div class="btn-row">
            <button type="button" class="btn" (click)="store.notifyUnavailable()">{{ s['zones.ui.removePoint'] }}</button>
            <button type="button" class="btn" (click)="store.notifyUnavailable()">{{ s['zones.ui.reset'] }}</button>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-primary" (click)="store.notifyUnavailable()">{{ s['zones.ui.reviewAndSave'] }}</button>
          </div>
        </div>

        <h2 class="section-title">{{ s['zones.ui.overlappingBoundaries'] }}</h2>
        <div class="card"><p class="muted">{{ dash }}</p></div>
      </div>
    </div>
  `,
})
export class ZoneMapComponent extends ZoneViewBase {
  readonly w = VIEW_W;
  readonly h = VIEW_H;
  readonly slots = SLOTS;
  readonly loosePins = LOOSE_PINS;
  readonly handles = HANDLES;
  readonly gridX = GRID_X;
  readonly gridY = GRID_Y;
  readonly tools: readonly MapTool[] = ['View', 'Add pin', 'Select', 'Draw boundary', 'Edit boundary'];
  readonly activeTool = signal<MapTool>('View');
  readonly droppedPin = signal<Pt | null>(null);
  readonly selected = signal(0);
  readonly points = signal<Pt[]>([]);
  readonly labels = computed(() => mapSlotLabels(this.store.zones(), SLOTS.length));
  readonly helper = computed(() => {
    switch (this.activeTool()) {
      case 'View':
        return this.s['zones.map.viewHelper'];
      case 'Add pin':
        return this.s['zones.ui.map.helpAddPin'];
      case 'Select':
        return this.s['zones.ui.map.helpSelect'];
      case 'Draw boundary':
        return this.s['zones.ui.map.helpDraw'];
      case 'Edit boundary':
        return this.s['zones.ui.map.helpEdit'];
    }
  });

  onCanvas(event: MouseEvent): void {
    const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    const p = { x: Math.round(((event.clientX - box.left) / box.width) * VIEW_W), y: Math.round(((event.clientY - box.top) / box.height) * VIEW_H) };
    const tool = this.activeTool();
    if (tool === 'Add pin') this.droppedPin.set(p);
    else if (tool === 'Draw boundary') this.points.update((prev) => [...prev, p]);
    else if (tool === 'Select') this.selected.update((n) => n + 1);
  }

  addToZone(): void {
    if (this.selected() > 0) {
      this.store.notifyUnavailable();
      this.selected.set(0);
    }
  }

  undo(): void {
    this.points.update((prev) => prev.slice(0, -1));
  }

  reviewDrawn(): void {
    if (this.points().length >= 3) this.store.notifyUnavailable();
  }
}
