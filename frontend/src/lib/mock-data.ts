export interface MockInstitution {
  id: string;
  name: string;
  code: string;
  city: string;
}

export interface MockDepartment {
  id: string;
  name: string;
}

export const MOCK_INSTITUTIONS: readonly MockInstitution[] = [
  {
    id: "inst-northbridge",
    name: "Northbridge Institute of Technology",
    code: "NBIT-204",
    city: "Boston, MA",
  },
  {
    id: "inst-crestview",
    name: "Crestview State University",
    code: "CRSU-118",
    city: "Austin, TX",
  },
  {
    id: "inst-oakridge",
    name: "Oakridge College of Engineering & Sciences",
    code: "OCES-309",
    city: "Seattle, WA",
  },
  {
    id: "inst-horizon",
    name: "Horizon Polytechnic University",
    code: "HPU-412",
    city: "Chicago, IL",
  },
  {
    id: "inst-summit",
    name: "Summit Medical & Research Academy",
    code: "SMRA-527",
    city: "Denver, CO",
  },
];

export const MOCK_DEPARTMENTS: readonly MockDepartment[] = [
  { id: "dept-cse", name: "Computer Science & Engineering" },
  { id: "dept-it", name: "Information Technology" },
  { id: "dept-cyber", name: "Cybersecurity & Digital Forensics" },
  { id: "dept-ece", name: "Electronics & Communication Engineering" },
  { id: "dept-math", name: "Mathematics & Data Science" },
  { id: "dept-bus", name: "School of Management & Analytics" },
  { id: "dept-admin", name: "Campus IT & Security Operations" },
];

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
