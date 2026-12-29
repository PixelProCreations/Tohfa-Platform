/**
 * What each of steps 1 to 11 shows between the header and Save (BR-336):
 * read-only facts already on record, then the fields of inspectionForm.ts.
 * `onChange` absent means the whole step is read-only.
 */
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import type { AuditInspectionDto, InspectionContextDto } from '../../../api/auditInspection';
import type { AuditDetailDto } from '../../../api/audits';
import { listFarmerDocuments } from '../../../api/farmers';
import { t, type TranslationKey } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { freshDocumentReadUrl, readUrlOfDocumentId } from '../../../utils/documentPreview';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { AdminDocumentPreviewButton, useAdminDocumentPreview } from '../../../utils/useAdminDocumentPreview';
import { FieldGroup, LockedField, MetaLine } from './InspectionFields';
import {
  CERTIFICATION_FIELDS,
  certificationName,
  dayLabel,
  documentName,
  emptyRow,
  EVIDENCE_FIELDS,
  EXTERNAL_FIELDS,
  NOTES_FIELD,
  PRACTICE_FIELDS,
  PRACTICE_SECTIONS,
  REMARKS_FIELD,
  rowsOf,
  SOIL_AVAILABILITY_FIELD,
  SOIL_DETAIL_FIELDS,
  STEP_FIELDS,
  UPCOMING_FIELDS,
  WATER_FIELDS,
  type Row,
} from './inspectionForm';
import { inspectionStyles as styles } from './inspectionStyles';

/** docs/openapi.yaml: a step's lists hold at most 50 entries. */
const LIST_MAX = 50;

export interface StepBodyProps {
  step: number;
  audit: AuditDetailDto;
  inspection: AuditInspectionDto;
  can: Can | undefined;
  data: Row;
  onChange?: ((data: Row) => void) | undefined;
  /** Step 8's findings, step 10's scheduler, step 11's report. */
  extra?: React.ReactNode;
}

const joined = (values: readonly (string | null)[]) => values.filter((v): v is string => v !== null && v !== '').join(', ') || null;
const acres = (value: number) => t('auditFlow.area', { acres: value });

export function StepBody(props: StepBodyProps) {
  const { step, audit, inspection, data, onChange, extra } = props;
  const ctx = inspection.context;
  const set = onChange === undefined ? undefined : (name: string, value: unknown) => onChange({ ...data, [name]: value });

  switch (step) {
    case 1:
      return (
        <>
          <LockedField label={t('auditFlow.field.farmerName')} value={audit.farmerName} />
          <LockedField label={t('auditFlow.field.farmerId')} value={audit.tohfaFarmerId} />
          <FieldGroup fields={STEP_FIELDS[1]} row={data} ctx={ctx} onChange={set} />
          <Text style={styles.help}>{t('auditFlow.step1.recordNote')}</Text>
        </>
      );
    case 2:
      return (
        <>
          <FarmFacts ctx={ctx} />
          <Text style={styles.sectionTitle}>{t('auditFlow.step2.sketch')}</Text>
          <DocumentList audit={audit} ctx={ctx} can={props.can} emptyKey="auditFlow.step2.none" />
          <FieldGroup fields={STEP_FIELDS[2]} row={data} ctx={ctx} onChange={set} />
        </>
      );
    case 3:
      return (
        <>
          <FarmFacts ctx={ctx} />
          <FieldGroup fields={STEP_FIELDS[3]} row={data} ctx={ctx} onChange={set} />
        </>
      );
    case 4:
      return <CertificationStep ctx={ctx} rows={rowsOf(data, 'certifications')} onRows={set && ((rows) => set('certifications', rows))} />;
    case 5:
      return <SoilStep ctx={ctx} data={data} set={set} />;
    case 6:
      return (
        <>
          {ctx.farms.every((farm) => farm.waterSources.length === 0) ? <Text style={styles.notice}>{t('auditFlow.step6.none')}</Text> : null}
          <RepeatedRows
            name="step6"
            heading="auditFlow.step6.heading"
            fields={WATER_FIELDS}
            ctx={ctx}
            rows={rowsOf(data, 'sources')}
            onRows={set && ((rows) => set('sources', rows))}
          />
        </>
      );
    case 7:
      return (
        <>
          {PRACTICE_SECTIONS.map((name) => {
            const row = (data[name] ?? emptyRow(PRACTICE_FIELDS)) as Row;
            return (
              <View key={name} style={styles.card}>
                <Text style={styles.sectionTitle}>{t(`auditFlow.step7.${name}`)}</Text>
                <FieldGroup
                  fields={PRACTICE_FIELDS}
                  row={row}
                  ctx={ctx}
                  idPrefix={`${name}.`}
                  onChange={set && ((field, value) => set(name, { ...row, [field]: value }))}
                />
              </View>
            );
          })}
        </>
      );
    case 8:
      return (
        <>
          <Text style={styles.sectionTitle}>{t('auditFlow.step8.existing')}</Text>
          <DocumentList audit={audit} ctx={ctx} can={props.can} emptyKey="auditFlow.step8.none" />
          <RepeatedRows
            name="step8"
            heading="auditFlow.step8.evidence"
            fields={EVIDENCE_FIELDS}
            ctx={ctx}
            rows={rowsOf(data, 'evidence')}
            onRows={set && ((rows) => set('evidence', rows))}
          />
          {extra}
        </>
      );
    case 9: {
      const scores = audit.categoryScores.map((s) => s.score);
      const total = scores.reduce<number>((sum, score) => sum + (score ?? 0), 0);
      return (
        <>
          <LockedField
            label={t('auditFlow.field.officialScore')}
            value={
              scores.every((s) => s === null)
                ? t('auditFlow.step9.notScored')
                : t(scores.includes(null) ? 'auditFlow.rating.inProgress' : 'auditFlow.rating.total', { total, max: audit.maxScore })
            }
          />
          <FieldGroup fields={STEP_FIELDS[9]} row={data} ctx={ctx} onChange={set} />
        </>
      );
    }
    default:
      return (
        <>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t('auditFlow.card.farmer')}</Text>
            <MetaLine label={t('auditFlow.field.farmerName')} value={audit.farmerName} />
            <MetaLine label={t('auditFlow.field.farmerId')} value={audit.tohfaFarmerId} />
            <MetaLine label={t('auditFlow.field.zone')} value={ctx.zoneName ?? ADMIN_NO_VALUE} />
            <MetaLine label={t('auditFlow.field.farms')} value={String(ctx.farmCount)} />
            <MetaLine label={t('auditFlow.field.totalArea')} value={acres(ctx.totalAreaAcres)} />
          </View>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t(step === 10 ? 'auditFlow.card.upcoming' : 'auditFlow.card.external')}</Text>
            <FieldGroup fields={step === 10 ? UPCOMING_FIELDS : EXTERNAL_FIELDS} row={data} ctx={ctx} onChange={set} />
          </View>
          {extra}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t('auditFlow.card.additional')}</Text>
            <FieldGroup fields={[REMARKS_FIELD]} row={data} ctx={ctx} onChange={set} />
          </View>
        </>
      );
  }
}

/** Where the farm is, from its land records. */
function FarmFacts({ ctx }: { ctx: InspectionContextDto }) {
  const gps = ctx.farms.map((farm) =>
    farm.latitude === null || farm.longitude === null ? null : t('auditFlow.gps', { lat: farm.latitude, lng: farm.longitude }),
  );
  return (
    <>
      <LockedField label={t('auditFlow.field.farmName')} value={joined(ctx.farms.map((farm) => farm.name))} />
      <LockedField label={t('auditFlow.field.farmLocation')} value={joined(ctx.farms.map((farm) => farm.location))} />
      <LockedField label={t('auditFlow.field.gps')} value={joined(gps)} />
      <LockedField label={t('auditFlow.field.farmArea')} value={acres(ctx.totalAreaAcres)} />
    </>
  );
}

/** Documents on file, each opened through a freshly signed link. */
function DocumentList({ audit, ctx, can, emptyKey }: { audit: AuditDetailDto; ctx: InspectionContextDto; can: Can | undefined; emptyKey: TranslationKey }) {
  const preview = useAdminDocumentPreview();
  if (ctx.documents === null) return <Text style={styles.notice}>{t('auditFlow.noAccess.data')}</Text>;
  if (ctx.documents.length === 0) return <Text style={styles.notice}>{t(emptyKey)}</Text>;
  const canOpen = can?.('farmer.profile.view_all') === true;
  return (
    <>
      {ctx.documents.map((doc) => {
        const title = documentName(doc.docType);
        return (
          <View key={doc.id} style={[styles.card, styles.rowBetween]}>
            <View style={styles.flex}>
              <Text style={styles.cardTitle}>{title}</Text>
              <Text style={styles.meta}>{dayLabel(doc.uploadedAt)}</Text>
            </View>
            {canOpen ? (
              <AdminDocumentPreviewButton
                preview={preview}
                previewKey={doc.id}
                title={title}
                testID={`document.preview.${doc.id}`}
                onPress={() =>
                  preview.open({
                    key: doc.id,
                    title,
                    source: {
                      getUrl: (signal) =>
                        freshDocumentReadUrl(
                          (sig) => listFarmerDocuments(audit.farmerId, sig),
                          (items) => readUrlOfDocumentId(items, doc.id),
                          signal,
                        ),
                    },
                  })
                }
              />
            ) : null}
          </View>
        );
      })}
      {preview.viewer}
    </>
  );
}

type SetRows = ((rows: Row[]) => void) | undefined;

function CertificationStep({ ctx, rows, onRows }: { ctx: InspectionContextDto; rows: Row[]; onRows: SetRows }) {
  const [open, setOpen] = useState<string | null>(null);
  if (ctx.certifications === null) return <Text style={styles.notice}>{t('auditFlow.noAccess.data')}</Text>;
  return (
    <>
      <Text style={styles.notice}>{t('auditFlow.step4.notice')}</Text>
      {ctx.certifications.length === 0 ? <Text style={styles.notice}>{t('auditFlow.step4.none')}</Text> : null}
      {rows.map((row, index) => {
        const id = String(row['certificationId']);
        const cert = ctx.certifications?.find((c) => c.id === id);
        return (
          <View key={id} style={styles.card}>
            <TouchableOpacity
              testID={`step4.toggle.${id}`}
              onPress={() => setOpen(open === id ? null : id)}
              accessibilityRole="button"
              accessibilityState={{ expanded: open === id }}
            >
              <Text style={styles.cardTitle}>{cert === undefined ? t('auditFlow.staleChoice') : certificationName(cert)}</Text>
              {cert !== undefined ? (
                <>
                  <Text style={styles.meta}>{cert.certNumber}</Text>
                  <Text style={styles.meta}>{t('auditFlow.step4.dates', { from: dayLabel(cert.issuedOn), to: dayLabel(cert.expiresOn) })}</Text>
                </>
              ) : null}
            </TouchableOpacity>
            {open === id ? (
              <>
                <LockedField label={t('auditFlow.field.issuingBody')} value={cert?.issuingBody} />
                <FieldGroup
                  fields={CERTIFICATION_FIELDS}
                  row={row}
                  ctx={ctx}
                  idPrefix={`${id}.`}
                  onChange={onRows && ((name, value) => onRows(rows.map((r, i) => (i === index ? { ...r, [name]: value } : r))))}
                />
              </>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

const SOIL_VALUES = ['ph', 'organicCarbonPct', 'ecDsPerM', 'tdsPpm', 'nitrogenKgPerHa', 'phosphorusKgPerHa', 'potassiumKgPerHa'] as const;

function SoilStep({ ctx, data, set }: { ctx: InspectionContextDto; data: Row; set: ((name: string, value: unknown) => void) | undefined }) {
  const test = ctx.soilTests?.find((s) => s.id === data['soilTestId']);
  const available = data['reportAvailability'] === 'AVAILABLE';
  return (
    <>
      <FieldGroup fields={[SOIL_AVAILABILITY_FIELD]} row={data} ctx={ctx} onChange={set} />
      {available ? (
        <>
          {ctx.soilTests === null ? <Text style={styles.notice}>{t('auditFlow.noAccess.data')}</Text> : null}
          <FieldGroup fields={SOIL_DETAIL_FIELDS} row={data} ctx={ctx} onChange={set} />
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t('auditFlow.step5.parameters')}</Text>
            {test === undefined ? (
              <>
                <Text style={styles.value}>{t('auditFlow.step5.noParameters')}</Text>
                <Text style={styles.meta}>{t('auditFlow.step5.noParametersHint')}</Text>
              </>
            ) : (
              SOIL_VALUES.map((name) => (
                <MetaLine key={name} label={t(`auditFlow.soil.${name}`)} value={test[name] === null ? ADMIN_NO_VALUE : String(test[name])} />
              ))
            )}
          </View>
        </>
      ) : data['reportAvailability'] !== null ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{t('auditFlow.step5.notNeeded')}</Text>
          <Text style={styles.meta}>{t('auditFlow.step5.notNeededBody')}</Text>
        </View>
      ) : null}
      <FieldGroup fields={[NOTES_FIELD]} row={data} ctx={ctx} onChange={set} />
    </>
  );
}

function RepeatedRows({ name, heading, fields, ctx, rows, onRows }: {
  name: 'step6' | 'step8';
  heading: TranslationKey;
  fields: typeof WATER_FIELDS;
  ctx: InspectionContextDto;
  rows: Row[];
  onRows: SetRows;
}) {
  return (
    <>
      {rows.map((row, index) => (
        <View key={index} style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>{t(heading, { index: index + 1 })}</Text>
            {onRows !== undefined ? (
              <TouchableOpacity testID={`${name}.remove.${index}`} onPress={() => onRows(rows.filter((_, i) => i !== index))} accessibilityRole="button">
                <Text style={[styles.link, styles.danger]}>{t('auditFlow.remove')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <FieldGroup
            fields={fields}
            row={row}
            ctx={ctx}
            idPrefix={`${index}.`}
            onChange={onRows && ((field, value) => onRows(rows.map((r, i) => (i === index ? { ...r, [field]: value } : r))))}
          />
        </View>
      ))}
      {onRows !== undefined && rows.length < LIST_MAX ? (
        <TouchableOpacity testID={`${name}.add`} style={styles.addBtn} onPress={() => onRows([...rows, emptyRow(fields)])} accessibilityRole="button">
          <Text style={styles.link}>{t(`auditFlow.${name}.add`)}</Text>
        </TouchableOpacity>
      ) : null}
    </>
  );
}
