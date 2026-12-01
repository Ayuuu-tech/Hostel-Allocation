import { BadRequestException } from '@nestjs/common';
import { parseBulkCsv } from '../src/bulk/csv';

describe('parseBulkCsv', () => {
  it('reads Excel-style files: BOM, CRLF, quoted commas and quotes, header spellings', () => {
    const text = '﻿Email ID,Roll No.,Student Name,Hostel Code\r\na@bmu.edu.in,BMU24CSE001,"Mehta, Aarav ""AJ""",BSH\r\n\r\nb@bmu.edu.in,,Diya,\r\n';
    expect(parseBulkCsv(text)).toEqual([
      { line: 2, values: { email: 'a@bmu.edu.in', roll_no: 'BMU24CSE001', name: 'Mehta, Aarav "AJ"', hostel: 'BSH' } },
      { line: 4, values: { email: 'b@bmu.edu.in', name: 'Diya' } },
    ]);
  });

  it('keeps line numbers right when a quoted value spans lines', () => {
    const rows = parseBulkCsv('email,name\n"x@y.in","two\nlines"\nz@y.in,Zed');
    expect(rows.map((r) => r.line)).toEqual([2, 4]);
  });

  it('ignores columns it does not know', () => {
    expect(parseBulkCsv('email,shoe_size\na@b.in,9')[0].values).toEqual({ email: 'a@b.in' });
  });

  it.each([
    ['', 'The file is empty.'],
    ['name,hostel\nAarav,BSH', 'The first line must be a header with an "email" or "roll_no" column'],
    ['email\n', 'The file has a header but no students.'],
    ['email,name\n"a@b.in,Aarav', 'unclosed quote starting on line 2'],
  ])('rejects bad files with a clear message (%#)', (text, message) => {
    expect(() => parseBulkCsv(text)).toThrow(BadRequestException);
    expect(() => parseBulkCsv(text)).toThrow(message);
  });

  it('caps a file at 500 students', () => {
    const text = 'email\n' + Array.from({ length: 501 }, (_, i) => `s${i}@bmu.edu.in`).join('\n');
    expect(() => parseBulkCsv(text)).toThrow('At most 500 students per file; this one has 501.');
  });
});
