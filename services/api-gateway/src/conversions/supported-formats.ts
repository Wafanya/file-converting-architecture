/**
 * CloudConvert: one Job with import + convert + export ≈ 1 billable conversion
 * (see https://cloudconvert.com/apis/file-conversion — from ~$0.008/file).
 * All PDF → * below use the same single `convert` task (no extra watermark/thumbnail jobs).
 */

export type FormatTier = 'cheapest' | 'standard' | 'image';

export interface TargetFormatOption {
  format: string;
  label: string;
  tier: FormatTier;
  note: string;
}

/** PDF → output (cheapest / common document & image targets) */
export const PDF_TARGET_FORMATS: TargetFormatOption[] = [
  {
    format: 'txt',
    label: 'Plain text (.txt)',
    tier: 'cheapest',
    note: 'Text extraction — найлегша convert-операція',
  },
  {
    format: 'html',
    label: 'HTML (.html)',
    tier: 'cheapest',
    note: 'Web page — один convert task',
  },
  {
    format: 'docx',
    label: 'Word (.docx)',
    tier: 'standard',
    note: 'Editable document',
  },
  {
    format: 'doc',
    label: 'Word legacy (.doc)',
    tier: 'standard',
    note: 'Legacy Word format',
  },
  {
    format: 'rtf',
    label: 'Rich Text (.rtf)',
    tier: 'standard',
    note: 'Universal rich text',
  },
  {
    format: 'odt',
    label: 'OpenDocument (.odt)',
    tier: 'standard',
    note: 'LibreOffice / OpenOffice',
  },
  {
    format: 'epub',
    label: 'E-book (.epub)',
    tier: 'standard',
    note: 'E-reader format',
  },
  {
    format: 'jpg',
    label: 'JPEG image (.jpg)',
    tier: 'image',
    note: 'Rasterize pages — 1 job, може бути повільніше',
  },
  {
    format: 'jpeg',
    label: 'JPEG (.jpeg)',
    tier: 'image',
    note: 'Alias для jpg',
  },
  {
    format: 'png',
    label: 'PNG image (.png)',
    tier: 'image',
    note: 'Rasterize pages — lossless',
  },
  {
    format: 'csv',
    label: 'CSV (.csv)',
    tier: 'standard',
    note: 'Лише якщо PDF містить таблиці',
  },
  {
    format: 'xlsx',
    label: 'Excel (.xlsx)',
    tier: 'standard',
    note: 'Табличні PDF — не завжди успішно',
  },
];

/** Generic upload targets (non-PDF sources, homework examples) */
export const GENERIC_TARGET_FORMATS: TargetFormatOption[] = [
  { format: 'pdf', label: 'PDF (.pdf)', tier: 'standard', note: 'docx/png/… → pdf' },
  { format: 'docx', label: 'Word (.docx)', tier: 'standard', note: '→ docx' },
  { format: 'png', label: 'PNG (.png)', tier: 'image', note: '→ png' },
  { format: 'jpg', label: 'JPEG (.jpg)', tier: 'image', note: '→ jpg' },
];

export function getTargetsForSource(sourceFormat: string): TargetFormatOption[] {
  const normalized = sourceFormat.trim().toLowerCase();
  if (normalized === 'pdf') {
    return PDF_TARGET_FORMATS;
  }
  return GENERIC_TARGET_FORMATS;
}

export function isAllowedTarget(sourceFormat: string, targetFormat: string): boolean {
  const targets = getTargetsForSource(sourceFormat);
  return targets.some((t) => t.format === targetFormat.trim().toLowerCase());
}

export function listAllFormats() {
  return {
    cloudConvertPricingNote:
      'Один Job (import + convert + export) ≈ 1 conversion credit. Деталі: https://cloudconvert.com/apis/file-conversion',
    pdfTo: PDF_TARGET_FORMATS,
    genericTargets: GENERIC_TARGET_FORMATS,
    apiUsage:
      'POST /conversions з file + targetFormat. Conversion Service викликає CloudConvert convert з output_format=targetFormat та input_format=sourceFormat.',
  };
}
