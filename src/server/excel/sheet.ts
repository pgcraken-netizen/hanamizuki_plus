import 'server-only';
import ExcelJS from 'exceljs';
import type { Line, SheetModel } from '@/lib/sheet';

const argb = (hex: string) => `FF${hex.replace('#', '').toUpperCase()}`;
const side = (l: Line) => (l ? { style: l, color: { argb: 'FF000000' } } : undefined);

/** 画面と同じ帳票の形（SheetModel）から Excel を作る */
export async function sheetXlsx(models: SheetModel[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = '花みずき＋ シフト';
  const used = new Set<string>();
  for (const m of models) {
    let name = m.name.replace(/[[\]:*?/\\]/g, '');
    for (let i = 2; used.has(name); i++) name = `${m.name} (${i})`;
    used.add(name);
    const ws = wb.addWorksheet(name, {
      pageSetup: {
        paperSize: 9, orientation: m.orientation, fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, verticalCentered: m.orientation === 'portrait',
        margins: m.orientation === 'portrait' ? { left: 0.1, right: 0.1, top: 0.1, bottom: 0.1, header: 0, footer: 0 } : { left: 0.3, right: 0.3, top: 0.35, bottom: 0.3, header: 0, footer: 0 },
      },
      properties: { defaultRowHeight: 12.75 },
    });
    m.cols.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    m.rows.forEach((h, i) => (ws.getRow(i + 1).height = h));
    for (const c of m.cells) {
      const r2 = c.r + (c.rs ?? 1) - 1;
      const c2 = c.c + (c.cs ?? 1) - 1;
      if (c.b) {
        for (let r = c.r; r <= r2; r++) {
          for (let k = c.c; k <= c2; k++) {
            const border: Partial<ExcelJS.Borders> = {};
            const [t, rr, b, l] = c.b;
            if (r === c.r && t) border.top = side(t) as ExcelJS.Border;
            if (k === c2 && rr) border.right = side(rr) as ExcelJS.Border;
            if (r === r2 && b) border.bottom = side(b) as ExcelJS.Border;
            if (k === c.c && l) border.left = side(l) as ExcelJS.Border;
            ws.getCell(r, k).border = border;
          }
        }
      }
      if (r2 > c.r || c2 > c.c) ws.mergeCells(c.r, c.c, r2, c2);
      const cell = ws.getCell(c.r, c.c);
      cell.font = { name: m.font, size: c.size ?? 11, bold: !!c.bold, color: { argb: argb(c.color ?? '#000000') } };
      cell.alignment = c.vertical
        ? { horizontal: 'center', vertical: 'middle', textRotation: 'vertical' }
        : { horizontal: c.h ?? 'center', vertical: 'middle', wrapText: typeof c.text === 'string' && c.text.includes('\n'), shrinkToFit: !!c.b && !(typeof c.text === 'string' && c.text.includes('\n')) };
      if (c.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(c.fill) } };
      if (c.formula) cell.value = { formula: c.formula, result: typeof c.text === 'number' ? c.text : 0 };
      else if (c.text !== undefined && c.text !== '') cell.value = c.text;
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
