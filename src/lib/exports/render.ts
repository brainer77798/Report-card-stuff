import 'server-only';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { toCsv } from '@/lib/csv';

export interface ExportTable {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number | null)[][];
}

export type ExportFormat = 'pdf' | 'csv' | 'xlsx';

/** Spreadsheet apps evaluate cells that start with these characters, so they are neutralised in XLSX too. */
function xlsxSafe(value: string | number | null): string | number | null {
  if (typeof value !== 'string') return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function renderCsv(t: ExportTable): Uint8Array {
  return new TextEncoder().encode(toCsv(t.headers, t.rows));
}

export async function renderXlsx(t: ExportTable): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GradePilot';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(
    t.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Report',
  );
  sheet.addRow(t.headers).font = { bold: true };
  for (const row of t.rows) sheet.addRow(row.map(xlsxSafe));
  sheet.columns.forEach((col) => {
    col.width = 18;
  });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}

export function renderPdf(t: ExportTable): Uint8Array {
  const doc = new jsPDF({
    orientation: t.headers.length > 5 ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });
  doc.setFontSize(14);
  doc.text(t.title, 40, 46);
  if (t.subtitle) {
    doc.setFontSize(9);
    doc.setTextColor(90);
    doc.text(t.subtitle, 40, 62);
    doc.setTextColor(0);
  }
  autoTable(doc, {
    head: [t.headers],
    body: t.rows.map((r) => r.map((c) => (c === null ? '' : String(c)))),
    startY: t.subtitle ? 76 : 60,
    styles: { fontSize: 9, cellPadding: 4 },
    headStyles: { fillColor: [55, 65, 81] },
    margin: { left: 40, right: 40 },
  });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(120);
    doc.text(
      `Generated ${new Date().toISOString().slice(0, 10)} · page ${i} of ${pages}`,
      40,
      doc.internal.pageSize.getHeight() - 20,
    );
  }
  return new Uint8Array(doc.output('arraybuffer'));
}

export async function renderExport(
  format: ExportFormat,
  t: ExportTable,
): Promise<{ bytes: Uint8Array; mime: string; ext: string }> {
  if (format === 'csv') return { bytes: renderCsv(t), mime: 'text/csv; charset=utf-8', ext: 'csv' };
  if (format === 'xlsx') {
    return {
      bytes: await renderXlsx(t),
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ext: 'xlsx',
    };
  }
  return { bytes: renderPdf(t), mime: 'application/pdf', ext: 'pdf' };
}
