import ExcelJS from 'exceljs';

export interface HostContact { row: number; name: string; email: string; phone: string }

const cellText = (v: ExcelJS.CellValue): string => {
  if (v == null) return '';
  if (typeof v === 'object') {
    const o = v as any;
    if ('result' in o) return cellText(o.result);
    if ('text' in o) return typeof o.text === 'string' ? o.text : (o.text?.richText || []).map((r: any) => r.text).join('');
    if ('richText' in o) return o.richText.map((r: any) => r.text).join('');
    if ('hyperlink' in o) return String(o.hyperlink).replace(/^mailto:/i, '');
    return '';
  }
  return String(v);
};

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Reads host contact details from the Master Availability Sheet's "Emails for GCal" tab
 * (columns Talent, Email, Contact No.). Only the first Email column after Talent is used;
 * the "Affiliate stream" block to the right is ignored.
 */
export async function readHostContacts(buf: ArrayBuffer): Promise<HostContact[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets.find(w => /emails?\s*for\s*g\s*cal/i.test(w.name)) || wb.worksheets.find(w => /email/i.test(w.name));
  if (!ws) throw new Error('No "Emails for GCal" tab in this file. Upload the Master Availability Sheet (.xlsx).');
  let headRow = 0, cName = 0, cEmail = 0, cPhone = 0;
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !headRow; r++) {
    ws.getRow(r).eachCell((c, i) => {
      const t = cellText(c.value).trim().toLowerCase();
      if (!cName && /^(talent|host|name)$/.test(t)) cName = i;
      else if (cName && !cEmail && t === 'email') cEmail = i;
      else if (cName && !cPhone && /contact|phone|mobile/.test(t)) cPhone = i;
    });
    if (cName && cEmail) headRow = r; else { cName = cEmail = cPhone = 0; }
  }
  if (!headRow) throw new Error(`Couldn't find the Talent and Email columns in the ${ws.name} tab.`);
  const out: HostContact[] = [];
  for (let r = headRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const name = cellText(row.getCell(cName).value).trim();
    if (!name) continue;
    out.push({
      row: r, name,
      email: cellText(row.getCell(cEmail).value).trim().toLowerCase(),
      phone: cPhone ? cellText(row.getCell(cPhone).value).trim() : '',
    });
  }
  return out;
}
