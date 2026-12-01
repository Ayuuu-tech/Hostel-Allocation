import { BadRequestException } from '@nestjs/common';
import { BULK_COLUMNS, BULK_MAX_ROWS, type BulkColumn } from '@haas/shared';

export interface CsvRow {
  /** Line in the file (header = 1), for error messages people can find. */
  line: number;
  values: Partial<Record<BulkColumn, string>>;
}

// Header spellings people actually use in Excel/Sheets → our column names.
const ALIASES: Record<string, BulkColumn> = {
  email: 'email',
  email_id: 'email',
  e_mail: 'email',
  mail: 'email',
  roll_no: 'roll_no',
  rollno: 'roll_no',
  roll_number: 'roll_no',
  roll: 'roll_no',
  enrollment_no: 'roll_no',
  name: 'name',
  student_name: 'name',
  full_name: 'name',
  hostel: 'hostel',
  hostel_code: 'hostel',
  hostel_name: 'hostel',
  room: 'room',
  room_no: 'room',
  room_number: 'room',
  group: 'group',
  roommate_group: 'group',
  roommates: 'group',
  gender: 'gender',
  sex: 'gender',
  year: 'year',
  current_year: 'year',
  stream: 'stream',
  programme: 'stream',
  program: 'stream',
  course: 'stream',
  batch: 'batch',
};

const normaliseHeader = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[.\s/-]+/g, '_')
    .replace(/^_+|_+$/g, '');

/** RFC 4180 records: quoted fields may hold commas, quotes ("") and line breaks. */
function records(text: string): { line: number; cells: string[] }[] {
  const out: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let startLine = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else {
        if (c === '\n') line++;
        cell += c;
      }
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      cells.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      cells.push(cell);
      out.push({ line: startLine, cells });
      cells = [];
      cell = '';
      line++;
      startLine = line;
    } else cell += c;
  }
  if (quoted) throw new BadRequestException(`The file has an unclosed quote starting on line ${startLine}.`);
  if (cell !== '' || cells.length) {
    cells.push(cell);
    out.push({ line: startLine, cells });
  }
  return out;
}

/** Parses the uploaded CSV into rows keyed by our column names. Unknown columns are ignored. */
export function parseBulkCsv(text: string): CsvRow[] {
  const all = records(text.replace(/^﻿/, '')).filter((r) => r.cells.some((c) => c.trim() !== ''));
  if (!all.length) throw new BadRequestException('The file is empty.');

  const [header, ...body] = all;
  const columns = header.cells.map((h) => ALIASES[normaliseHeader(h)] ?? null);
  if (!columns.includes('email') && !columns.includes('roll_no')) {
    throw new BadRequestException(`The first line must be a header with an "email" or "roll_no" column. Columns we understand: ${BULK_COLUMNS.join(', ')}.`);
  }
  if (!body.length) throw new BadRequestException('The file has a header but no students.');
  if (body.length > BULK_MAX_ROWS) throw new BadRequestException(`At most ${BULK_MAX_ROWS} students per file; this one has ${body.length}. Split it into smaller files.`);

  return body.map((r) => {
    const values: CsvRow['values'] = {};
    columns.forEach((col, i) => {
      const v = (r.cells[i] ?? '').trim();
      if (col && v && !values[col]) values[col] = v;
    });
    return { line: r.line, values };
  });
}
