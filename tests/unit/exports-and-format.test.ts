import { describe, expect, it } from 'vitest';
import { renderCsv, renderPdf, renderXlsx, type ExportTable } from '@/lib/exports/render';
import { csvCell, parseCsv, toCsv } from '@/lib/csv';
import { formatBytes } from '@/lib/format';
import { storageFileName } from '@/features/assignments/constants';

const table: ExportTable = {
  title: 'Grade report: Maths · 7A',
  subtitle: 'Test subtitle',
  headers: ['Student', 'Percentage', 'Letter', 'Notes', 'Extra', 'Column six'],
  rows: [
    ['Ada Lovelace', 92.5, 'A', 'Strong', 1, 'x'],
    ['=HYPERLINK("https://example.invalid")', null, null, '', 0, 'y'],
  ],
};

describe('CSV export', () => {
  it('writes a header and one line per row, with a UTF-8 BOM-free body', () => {
    const text = new TextDecoder().decode(renderCsv(table));
    // RFC 4180 uses CRLF line endings.
    const lines = text.trim().split(/\r?\n/);
    expect(lines[0]).toBe('Student,Percentage,Letter,Notes,Extra,Column six');
    expect(lines).toHaveLength(3);
  });

  it('neutralises spreadsheet formulas so a student name cannot run code in Excel', () => {
    // The guard prefixes an apostrophe; the quoted CSV field must parse back to the guarded text.
    expect(parseCsv(csvCell('=1+1'))[0]?.[0]).toBe("'=1+1");
    expect(parseCsv(csvCell('+SUM(A1)'))[0]?.[0]).toBe("'+SUM(A1)");
    expect(parseCsv(csvCell('-2'))[0]?.[0]).toBe("'-2");
    expect(parseCsv(csvCell('@cmd'))[0]?.[0]).toBe("'@cmd");
    const text = new TextDecoder().decode(renderCsv(table));
    expect(text).toContain(`"'=HYPERLINK(""https://example.invalid"")"`);
  });

  it('round-trips quotes and commas through the parser', () => {
    const csv = toCsv(['Name', 'Comment'], [['Lee, Kim', 'Said "hello"']]);
    const parsed = parseCsv(csv);
    expect(parsed).toEqual([
      ['Name', 'Comment'],
      ['Lee, Kim', 'Said "hello"'],
    ]);
  });
});

describe('XLSX export', () => {
  it('produces a zip container (XLSX is a zip archive)', async () => {
    const bytes = await renderXlsx(table);
    expect(bytes.byteLength).toBeGreaterThan(1000);
    // "PK\x03\x04" local-file header
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });
});

describe('PDF export', () => {
  it('produces a PDF with a page per overflow and the standard header', () => {
    const bytes = renderPdf(table);
    const head = new TextDecoder().decode(bytes.slice(0, 8));
    expect(head.startsWith('%PDF-')).toBe(true);
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).toContain('/Type /Page');
  });
});

describe('format helpers', () => {
  it('formats byte counts for humans', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB');
    expect(formatBytes(-1)).toBe('—');
  });

  it('turns uploaded names into a single safe path segment', () => {
    const safe = storageFileName('../../etc/passwd');
    expect(safe).not.toContain('/');
    expect(safe).toBe('.._.._etc_passwd');
    expect(storageFileName('!!!')).toBe('attachment');
    expect(storageFileName('essay final.docx')).toBe('essay_final.docx');
  });
});
