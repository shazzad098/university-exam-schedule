import * as XLSX from 'xlsx';

export interface ExamSchedule {
  program: string;
  slot: string;
  date: string;
  startTime: string;
  endTime: string;
  courseCode: string;
  courseTitle: string;
  students: number;
  faculty: string;
  dayOfWeek?: string;
}

export async function parseExcelFile(filePath: string): Promise<ExamSchedule[]> {
  const response = await fetch(filePath);
  if (!response.ok) {
    throw new Error(`Failed to fetch Excel file: ${response.status} ${response.statusText}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const preferredSheets = workbook.SheetNames.filter(name =>
    ['routine', 'slotwise'].includes(normalizeHeader(name))
  );
  const sheetNames = [...preferredSheets, ...workbook.SheetNames.filter(name => !preferredSheets.includes(name))];

  for (const name of sheetNames) {
    const [headers = [], ...rows] = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], {
      header: 1,
      defval: null,
    });
    const columns = getScheduleColumns(headers);
    if (!columns) continue;

    const schedules = readSchedules(rows, columns);
    if (schedules.length > 0) return schedules;
  }

  throw new Error('No exam schedules were found in the workbook.');
}

function getScheduleColumns(headers: unknown[]) {
  const getColumnIndex = (...names: string[]) =>
    headers.findIndex(header => names.includes(normalizeHeader(header)));
  const time = getColumnIndex('time');
  const courseCode = getColumnIndex('coursecode');
  // The compact routine labels its adjacent start and end columns with one merged Time header.
  const hasTimePair = time >= 0 && time + 2 === courseCode && !normalizeHeader(headers[time + 1]);
  const columns = {
    program: getColumnIndex('program'),
    slot: getColumnIndex('slot'),
    date: getColumnIndex('date'),
    startTime: hasTimePair ? time : getColumnIndex('starttime', 'startingtime'),
    endTime: hasTimePair ? time + 1 : getColumnIndex('endtime', 'endingtime'),
    courseCode,
    courseTitle: getColumnIndex('coursetitle', 'coursename'),
    students: getColumnIndex('studentcount', 'studentsadvised'),
    faculty: getColumnIndex('faculty', 'facultyname'),
  };

  const required = [columns.slot, columns.date, columns.startTime, columns.endTime,
    columns.courseCode, columns.courseTitle, columns.faculty];
  return required.every(index => index >= 0) ? columns : null;
}

function readSchedules(rows: unknown[][], columns: NonNullable<ReturnType<typeof getScheduleColumns>>) {
  const schedules: ExamSchedule[] = [];

  for (const row of rows) {
    const courseCode = String(row[columns.courseCode] ?? '').trim();
    const date = parseDate(row[columns.date]);
    if (!courseCode || !date) continue;

    schedules.push({
      program: String(row[columns.program] ?? '').trim(),
      slot: String(row[columns.slot] ?? '').trim(),
      date: formatDate(date),
      startTime: formatTime(row[columns.startTime]),
      endTime: formatTime(row[columns.endTime]),
      courseCode,
      courseTitle: String(row[columns.courseTitle] ?? '').trim(),
      students: Number(row[columns.students]) || parseInt(String(row[columns.students])) || 0,
      faculty: String(row[columns.faculty] ?? '').trim(),
      dayOfWeek: getDayOfWeek(date),
    });
  }

  return schedules;
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseDate(value: unknown): Date | null {
  if (typeof value === 'number') {
    // Excel serial dates use days since 1899-12-30 for modern dates.
    const utcDate = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000);
    if (Number.isNaN(utcDate.getTime())) return null;
    return new Date(utcDate.getUTCFullYear(), utcDate.getUTCMonth(), utcDate.getUTCDate());
  }
  if (typeof value !== 'string' || !value.trim()) return null;

  const dottedDate = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value.trim());
  if (dottedDate) {
    const [, day, month, year] = dottedDate.map(Number);
    const date = new Date(year, month - 1, day);
    return date.getDate() === day && date.getMonth() === month - 1 ? date : null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}.${month}.${year}`;
}

function getDayOfWeek(date: Date): string {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[date.getDay()];
}

function formatTime(time: unknown): string {
  const value = String(time ?? '').trim();
  if (!value) return '';

  const clockTime = /^(\d{1,2}):(\d{1,2})(?::\d{2})?\s*([AP]M)?$/i.exec(value);
  if (clockTime) {
    const [, hour, minute, period] = clockTime;
    const hours = period ? Number(hour) % 12 + (period.toUpperCase() === 'PM' ? 12 : 0) : Number(hour);
    return convertTo12Hour(hours, Number(minute));
  }

  const serialTime = Number(value);
  if (!Number.isFinite(serialTime) || serialTime < 0) return value;

  // Excel stores time as a fraction of a day.
  const totalMinutes = Math.round(serialTime * 24 * 60);
  return convertTo12Hour(Math.floor(totalMinutes / 60) % 24, totalMinutes % 60);
}

function convertTo12Hour(hours: number, minutes: number): string {
  const period = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  const minuteStr = String(minutes).padStart(2, '0');
  return `${hour12}:${minuteStr} ${period}`;
}

function normalizeCode(code: string): string {
  return code.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

function getBaseCourseCode(courseCode: string): string {
  const lastDotIndex = courseCode.lastIndexOf('.');
  if (lastDotIndex === -1) {
    return courseCode;
  }
  return courseCode.substring(0, lastDotIndex);
}

export function searchByCourseCode(schedules: ExamSchedule[], courseCode: string): ExamSchedule[] {
  const normalizedSearch = normalizeCode(courseCode);
  
  if (!normalizedSearch) {
    return [];
  }
  
  const results = schedules.filter(schedule => {
    const normalizedFull = normalizeCode(schedule.courseCode);
    const normalizedBase = normalizeCode(getBaseCourseCode(schedule.courseCode));
    
    return normalizedSearch === normalizedBase || normalizedSearch === normalizedFull;
  });
  
  // Sort by date
  return results.sort((a, b) => {
    const dateA = parseDate(a.date);
    const dateB = parseDate(b.date);
    return (dateA?.getTime() ?? 0) - (dateB?.getTime() ?? 0);
  });
}
