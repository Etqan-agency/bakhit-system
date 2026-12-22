import "server-only";
import ExcelJS from "exceljs";
import { cairoDay } from "@/lib/dates";

export const POUNDS = { numFmt: "#,##0.00" };
export const DAY = { numFmt: "yyyy-mm-dd" };

type Sheet = { file: string; title: string; columns: Partial<ExcelJS.Column>[]; rows: Record<string, unknown>[] };
/** A right-to-left spreadsheet with a fixed, filterable heading, ready to send */
export async function sheetResponse({ file, title, columns, rows }: Sheet) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(title, { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }] });
  sheet.columns = columns;
  sheet.getRow(1).font = { bold: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  sheet.addRows(rows);
  return new Response(new Uint8Array(await book.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${file}-${cairoDay()}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
