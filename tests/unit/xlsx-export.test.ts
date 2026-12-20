import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';

import { renderXlsx } from '@/lib/exports/render';

/** Reads the bytes back as a workbook. exceljs declares its own Buffer type, so the cast is needed here. */
async function readWorkbook(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    Buffer.from(bytes) as unknown as Parameters<ExcelJS.Workbook['xlsx']['load']>[0],
  );
  return workbook;
}

// The export writes with exceljs, which writes through archiver and zip-stream. Reading the file back runs the
// unzipper path. Both are pinned by the `overrides` in package.json, so this test checks that the export still
// produces a workbook that reads back intact.
describe('renderXlsx', () => {
  it('writes an xlsx file that reads back with the same headers and cells', async () => {
    const bytes = await renderXlsx({
      title: 'Class 4B Term 1',
      headers: ['Student', 'Score'],
      rows: [
        ['Ana', 92],
        ['Ben', null],
      ],
    });

    // A zip archive starts with "PK".
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const workbook = await readWorkbook(bytes);
    const sheet = workbook.getWorksheet(1);

    expect(sheet?.name).toBe('Class 4B Term 1');
    expect(sheet?.getRow(1).getCell(1).value).toBe('Student');
    expect(sheet?.getRow(1).getCell(2).value).toBe('Score');
    expect(sheet?.getRow(2).getCell(1).value).toBe('Ana');
    expect(sheet?.getRow(2).getCell(2).value).toBe(92);
    expect(sheet?.getRow(3).getCell(1).value).toBe('Ben');
    expect(sheet?.views[0]?.state).toBe('frozen');
  });

  it('neutralises cells that spreadsheet apps would evaluate as formulas', async () => {
    const bytes = await renderXlsx({
      title: 'Formulas',
      headers: ['Value'],
      rows: [['=HYPERLINK("https://example.invalid")'], ['+1'], ['-2'], ['@cmd']],
    });

    const workbook = await readWorkbook(bytes);
    const sheet = workbook.getWorksheet(1);

    expect(sheet?.getRow(2).getCell(1).value).toBe('\'=HYPERLINK("https://example.invalid")');
    expect(sheet?.getRow(3).getCell(1).value).toBe("'+1");
    expect(sheet?.getRow(4).getCell(1).value).toBe("'-2");
    expect(sheet?.getRow(5).getCell(1).value).toBe("'@cmd");
  });
});
