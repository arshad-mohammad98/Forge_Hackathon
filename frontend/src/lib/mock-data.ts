/**
 * Static form option lists retained for registration dropdowns.
 * All incident, dashboard, notification, and institution data now comes from
 * real backend APIs under `@/lib/api/*`.
 */

export const FACULTY_DESIGNATIONS = [
  "Professor",
  "Associate Professor",
  "Assistant Professor",
  "Lecturer",
  "HOD",
  "Technical Staff",
  "Other",
] as const;

export const STUDENT_YEARS = [
  "1st Year",
  "2nd Year",
  "3rd Year",
  "4th Year",
  "5th Year",
  "Postgraduate",
] as const;

export const STUDENT_SEMESTERS = [
  "Semester 1",
  "Semester 2",
  "Semester 3",
  "Semester 4",
  "Semester 5",
  "Semester 6",
  "Semester 7",
  "Semester 8",
  "Semester 9",
  "Semester 10",
] as const;
