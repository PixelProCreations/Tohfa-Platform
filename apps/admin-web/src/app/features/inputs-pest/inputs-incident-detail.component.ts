/**
 * `view=incident_detail`: a mobile stub kept as it is, reachable by its address only (the list is always empty). Every
 * value is the dash and the three actions are disabled. Mobile's hard-coded "Medium" severity and its made-up
 * "Reported" history row are not copied: they are not facts about any incident.
 */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import type { DetailRow } from './inputs-catalog.logic';
import { InputsPestHeaderComponent, InputsPestRowsComponent, InputsPestSectionComponent } from './inputs-pest-parts.component';
import { NO_VALUE, ipt, type InputsPestStringKey } from './inputs-pest.strings';

const row = (label: InputsPestStringKey, value: string = NO_VALUE): DetailRow => ({ label: ipt(label), value });

@Component({
  selector: 'tohfa-inputs-incident-detail',
  standalone: true,
  imports: [InputsPestHeaderComponent, InputsPestSectionComponent, InputsPestRowsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './inputs-pest-shared.css'],
  template: `
    <tohfa-ip-header icon="report" [title]="t('ip.incidents.title')" [subtitle]="dash"></tohfa-ip-header>
    <p class="ck-note ck-note-unavailable ip-block">{{ t('wiringFarmers.incidents.unavailable') }}</p>
    <div class="grid-2 ip-block">
      <tohfa-ip-section icon="description" [title]="t('ip.incident.report')"><tohfa-ip-rows [rows]="report"></tohfa-ip-rows></tohfa-ip-section>
      <tohfa-ip-section icon="search" [title]="t('ip.incident.identification')">
        <tohfa-ip-rows [rows]="identification"></tohfa-ip-rows>
        <div class="btn-row"><button type="button" class="btn" disabled>{{ t('ip.incident.linkPest') }}</button></div>
      </tohfa-ip-section>
    </div>
    <div class="grid-2 ip-block">
      <tohfa-ip-section icon="healing" [title]="t('ip.incident.treatment')">
        <tohfa-ip-rows [rows]="treatment"></tohfa-ip-rows>
        <p class="hint">{{ t('ip.incident.treatmentHint') }}</p>
        <div class="btn-row"><button type="button" class="btn" disabled>{{ t('ip.incident.linkGuide') }}</button></div>
        <p class="name pc-save-note">{{ t('ip.incident.followUp') }}</p>
        <p class="muted pc-flush">{{ t('ip.incident.noFollowUp') }}</p>
      </tohfa-ip-section>
      <tohfa-ip-section icon="task_alt" [title]="t('ip.incident.resolution')">
        <tohfa-ip-rows [rows]="resolution"></tohfa-ip-rows>
        <div class="btn-row"><button type="button" class="btn" disabled>{{ t('ip.incident.reviewNote') }}</button></div>
        <p class="hint pc-save-note pc-flush">{{ t('ip.incident.disclaimer') }}</p>
      </tohfa-ip-section>
    </div>
    <tohfa-ip-section icon="history" [title]="t('ip.incident.history')">
      <p class="muted pc-flush">{{ dash }}</p>
      <p class="hint pc-save-note pc-flush">{{ t('ip.incident.appendOnly') }}</p>
    </tohfa-ip-section>
  `,
})
export class InputsIncidentDetailComponent {
  readonly t = ipt;
  readonly dash = NO_VALUE;
  readonly report = [
    row('ip.incident.incident'),
    row('ip.incident.reported'),
    row('ip.incident.farmer'),
    row('ip.incident.crop'),
    row('ip.incident.stage'),
    row('ip.incident.description'),
    row('ip.incident.photos'),
  ];
  readonly identification = [row('ip.incident.pest', ipt('ip.incident.notLinked')), row('ip.incident.severity'), row('ip.incident.notes')];
  readonly treatment = [row('ip.incident.linkedGuide', ipt('ip.incident.noneLinked'))];
  readonly resolution = [row('ip.incident.status'), row('ip.incident.resolutionNotes')];
}
