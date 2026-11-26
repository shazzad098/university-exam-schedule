import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as XLSX from 'xlsx';
import { parseExcelFile, searchByCourseCode } from '../src/utils/excelParser';

test('reads the merged Time header, course name, and faculty in the compact routine', async () => {
  const workbook = XLSX.utils.book_new();
  const faculty = '[DSAF] Dr. Shaikh Anowarul Fattah';
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Slot', 'Date', 'Time', null, 'Course Code', 'Course Name', 'Faculty'],
    ['Slot-1', '07.12.2026', 8.5 / 24, 10 / 24, 'CSE437.1', 'Machine Learning', faculty],
    ['Slot-1', '07.12.2026', 8.5 / 24, 10 / 24, 'CSE437.2', 'Machine Learning', faculty],
  ]);
  sheet['!merges'] = [XLSX.utils.decode_range('C1:D1')];
  XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet1');
  const data = XLSX.write(workbook, { type: 'base64', bookType: 'xls' });

  const schedules = await parseExcelFile(`data:application/vnd.ms-excel;base64,${data}`);
  const [section] = searchByCourseCode(schedules, 'cse 437.1');

  assert.equal(schedules.length, 2);
  assert.equal(section.courseTitle, 'Machine Learning');
  assert.equal(section.date, '07.12.2026');
  assert.equal(section.dayOfWeek, 'Monday');
  assert.equal(section.startTime, '8:30 AM');
  assert.equal(section.endTime, '10:00 AM');
  assert.equal(section.faculty, faculty);
  assert.equal(searchByCourseCode(schedules, 'CSE437').length, 2);
});

test('supports a Slot-wise sheet with separate time and faculty-name headers', async () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Program', 'Slot', 'Date', 'Start Time', 'End Time', 'Course Code', 'Course Title', 'Students (Advised)', 'Faculty Name'],
    ['Regular', 1, 46358, '1:30 PM', 0.625, 'CSE341.13', 'Computer Networking', 40, 'Naimur Rahman'],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, 'Slot-wise');
  const data = XLSX.write(workbook, { type: 'base64', bookType: 'xls' });

  const [section] = await parseExcelFile(`data:application/vnd.ms-excel;base64,${data}`);
  assert.deepEqual(section, {
    program: 'Regular',
    slot: '1',
    date: '02.12.2026',
    dayOfWeek: 'Wednesday',
    startTime: '1:30 PM',
    endTime: '3:00 PM',
    courseCode: 'CSE341.13',
    courseTitle: 'Computer Networking',
    students: 40,
    faculty: 'Naimur Rahman',
  });
});
