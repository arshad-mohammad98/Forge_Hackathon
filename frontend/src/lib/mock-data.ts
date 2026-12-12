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

export type PrototypeRole = "student" | "faculty" | "admin";

export type IncidentType =
  | "phishing"
  | "suspicious_login"
  | "malware"
  | "data_exposure"
  | "other";

export type IncidentSeverity = "critical" | "high" | "medium" | "low";

export type IncidentStatus =
  | "new"
  | "under_review"
  | "investigating"
  | "resolved"
  | "closed";

export type ResolutionOutcome =
  | "Confirmed Threat — Mitigated"
  | "False Positive"
  | "User Educated"
  | "Escalated to Infrastructure"
  | "Duplicate Report";

export interface InvestigationNote {
  id: string;
  author: string;
  role: string;
  createdAt: string;
  content: string;
  internalOnly: boolean;
}

export interface IncidentResolution {
  outcome: ResolutionOutcome | "";
  summary: string;
}

export interface MockIncident {
  id: string;
  title: string;
  type: IncidentType;
  severity: IncidentSeverity;
  status: IncidentStatus;
  department: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: "student" | "faculty";
  assignee: string;
  reportedAt: string;
  description: string;
  suspiciousUrl?: string;
  screenshotName?: string;
  aiRiskScore: number;
  aiReasons: string[];
  notes: InvestigationNote[];
  resolution: IncidentResolution;
  relatedIncidentIds: string[];
}

export interface MockNotification {
  id: string;
  title: string;
  detail: string;
  timeAgo: string;
  severity: "critical" | "warning" | "info";
  unread: boolean;
}

export interface MockTimelinePoint {
  day: string;
  incidents: number;
  resolved: number;
}

export interface MockDepartmentRiskPoint {
  department: string;
  riskScore: number;
  openCount: number;
}

export interface MockActivityItem {
  id: string;
  actor: string;
  action: string;
  target: string;
  timeAgo: string;
  tone: "primary" | "warning" | "danger" | "success";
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

export const INCIDENT_STATUS_ORDER: readonly IncidentStatus[] = [
  "new",
  "under_review",
  "investigating",
  "resolved",
  "closed",
];

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  new: "New",
  under_review: "Under Review",
  investigating: "Investigating",
  resolved: "Resolved",
  closed: "Closed",
};

export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  phishing: "Phishing",
  suspicious_login: "Suspicious Login",
  malware: "Malware",
  data_exposure: "Data Exposure",
  other: "Other",
};

export const RESOLUTION_OUTCOMES: readonly ResolutionOutcome[] = [
  "Confirmed Threat — Mitigated",
  "False Positive",
  "User Educated",
  "Escalated to Infrastructure",
  "Duplicate Report",
];

export const MOCK_ANALYSTS: readonly string[] = [
  "Unassigned",
  "Maya Lin (SOC Lead)",
  "Devon Patel (Incident Responder)",
  "Elena Novak (Threat Analyst)",
  "Marcus Cole (Campus CISO)",
];

export const PROTOTYPE_PERSONAS: Record<
  PrototypeRole,
  { name: string; email: string; institution: string; badge: string }
> = {
  student: {
    name: "Aarav Mehta",
    email: "aarav.mehta@demo-it.edu",
    institution: "Demo Institute of Technology",
    badge: "Student",
  },
  faculty: {
    name: "Dr. Priya Nair",
    email: "priya.nair@demo-it.edu",
    institution: "Demo Institute of Technology",
    badge: "Faculty",
  },
  admin: {
    name: "Maya Lin",
    email: "maya.lin@demo-it.edu",
    institution: "Demo Institute of Technology",
    badge: "Institution Admin",
  },
};

export const MOCK_NOTIFICATIONS: readonly MockNotification[] = [
  {
    id: "notif-1",
    title: "Phishing campaign targeting semester fee portal",
    detail: "3 similar URLs reported across CSE and IT in the last 2 hours.",
    timeAgo: "12m ago",
    severity: "critical",
    unread: true,
  },
  {
    id: "notif-2",
    title: "Incident INC-2026-0038 moved to Investigating",
    detail: "SOC analyst requested SSO session verification for lab portal.",
    timeAgo: "1h ago",
    severity: "warning",
    unread: true,
  },
  {
    id: "notif-3",
    title: "Security advisory: MFA prompt fatigue",
    detail: "Approve Duo/Authenticator requests only when you initiated sign-in.",
    timeAgo: "4h ago",
    severity: "info",
    unread: false,
  },
];

export const INITIAL_MOCK_INCIDENTS: MockIncident[] = [
  {
    id: "INC-2026-0041",
    title: "Fake Tuition Refund Portal Harvesting Campus SSO",
    type: "phishing",
    severity: "critical",
    status: "investigating",
    department: "Computer Science & Engineering",
    reporterName: "Aarav Mehta",
    reporterEmail: "aarav.mehta@demo-it.edu",
    reporterRole: "student",
    assignee: "Maya Lin (SOC Lead)",
    reportedAt: "2026-12-12 21:40",
    description:
      "Received an urgent email claiming my semester tuition rebate expires tonight, linking to a lookalike university SSO login page asking for student credentials and 2FA codes.",
    suspiciousUrl: "https://sso-demo-it-refund[.]example.net/login",
    screenshotName: "tuition-refund-email.png",
    aiRiskScore: 94,
    aiReasons: [
      "Lookalike domain mimics institutional SSO naming with unrelated TLD.",
      "Email language uses high-urgency financial deadline pressure.",
      "Credential-harvesting form structure matches 2 prior campus reports.",
      "Newly observed sender domain lacks institutional SPF/DKIM alignment.",
    ],
    notes: [
      {
        id: "note-41-1",
        author: "Maya Lin (SOC Lead)",
        role: "admin",
        createdAt: "2026-12-12 21:55",
        content:
          "Confirmed credential harvester behavior in isolated sandbox. Preparing DNS sinkhole proposal for admin approval.",
        internalOnly: true,
      },
      {
        id: "note-41-2",
        author: "Maya Lin (SOC Lead)",
        role: "admin",
        createdAt: "2026-12-12 22:05",
        content:
          "Thank you for reporting this quickly. Do not enter credentials on that link; our team is actively blocking the sender.",
        internalOnly: false,
      },
    ],
    resolution: { outcome: "", summary: "" },
    relatedIncidentIds: ["INC-2026-0039", "INC-2026-0035"],
  },
  {
    id: "INC-2026-0040",
    title: "Unrecognized Login Attempt from Overseas IP at 03:15",
    type: "suspicious_login",
    severity: "high",
    status: "under_review",
    department: "Information Technology",
    reporterName: "Aarav Mehta",
    reporterEmail: "aarav.mehta@demo-it.edu",
    reporterRole: "student",
    assignee: "Devon Patel (Incident Responder)",
    reportedAt: "2026-12-12 18:10",
    description:
      "Received two unexpected MFA approval prompts at 3:15 AM while my laptop was powered off. Denied both prompts and noticed a new login alert in my portal settings.",
    screenshotName: "mfa-prompt-history.png",
    aiRiskScore: 81,
    aiReasons: [
      "Multiple MFA push attempts outside typical campus active hours.",
      "Impossible-travel geolocation delta compared to prior campus Wi-Fi session.",
      "Pattern consistent with credential-stuffing and MFA fatigue.",
    ],
    notes: [
      {
        id: "note-40-1",
        author: "Devon Patel (Incident Responder)",
        role: "admin",
        createdAt: "2026-12-12 18:45",
        content:
          "Recommended password rotation and session revocation to reporter. Checking correlated failed logins on IT VPN.",
        internalOnly: false,
      },
    ],
    resolution: { outcome: "", summary: "" },
    relatedIncidentIds: ["INC-2026-0036"],
  },
  {
    id: "INC-2026-0039",
    title: "Spoofed Registrar Scholarship Form Link on WhatsApp Group",
    type: "phishing",
    severity: "critical",
    status: "new",
    department: "Cybersecurity & Digital Forensics",
    reporterName: "Neha Kapoor",
    reporterEmail: "neha.kapoor@demo-it.edu",
    reporterRole: "student",
    assignee: "Unassigned",
    reportedAt: "2026-12-12 16:25",
    description:
      "A message circulating in our batch group claims scholarship disbursements require re-entering campus portal passwords via a shortened URL.",
    suspiciousUrl: "https://short-link[.]example.org/dit-scholarship",
    screenshotName: "group-chat-phish.png",
    aiRiskScore: 91,
    aiReasons: [
      "URL shortener obscures destination hosting institutional brand spoof.",
      "Matches indicator cluster from INC-2026-0041.",
      "Requests password re-entry for financial disbursement.",
    ],
    notes: [],
    resolution: { outcome: "", summary: "" },
    relatedIncidentIds: ["INC-2026-0041"],
  },
  {
    id: "INC-2026-0038",
    title: "Suspicious Macro-Enabled Syllabus Attachment",
    type: "malware",
    severity: "high",
    status: "investigating",
    department: "Computer Science & Engineering",
    reporterName: "Dr. Priya Nair",
    reporterEmail: "priya.nair@demo-it.edu",
    reporterRole: "faculty",
    assignee: "Elena Novak (Threat Analyst)",
    reportedAt: "2026-12-12 14:50",
    description:
      "An external email impersonating a conference reviewer included a `.docm` file urging immediate macro enablement to view reviewer comments.",
    screenshotName: "macro-warning-banner.png",
    aiRiskScore: 86,
    aiReasons: [
      "Macro-enabled Word attachment from unverified external sender.",
      "Social engineering pretext instructs victim to bypass Protected View.",
      "Similar conference-review lure observed across academic departments.",
    ],
    notes: [
      {
        id: "note-38-1",
        author: "Elena Novak (Threat Analyst)",
        role: "admin",
        createdAt: "2026-12-12 15:20",
        content:
          "Extracted VBA macro references PowerShell download cradle; quarantining attachment across mail gateway pending approval.",
        internalOnly: true,
      },
    ],
    resolution: { outcome: "", summary: "" },
    relatedIncidentIds: ["INC-2026-0032"],
  },
  {
    id: "INC-2026-0037",
    title: "Public GitHub Repository Containing Lab API Key Placeholder Leak",
    type: "data_exposure",
    severity: "high",
    status: "under_review",
    department: "Mathematics & Data Science",
    reporterName: "Dr. Priya Nair",
    reporterEmail: "priya.nair@demo-it.edu",
    reporterRole: "faculty",
    assignee: "Devon Patel (Incident Responder)",
    reportedAt: "2026-12-12 11:15",
    description:
      "A student project repo shared publicly appears to include an `.env` file with an active research dataset token.",
    suspiciousUrl: "https://git-mirror[.]example.com/lab-analytics/blob/.env",
    aiRiskScore: 79,
    aiReasons: [
      "Public repository path matches `.env` secret exposure pattern.",
      "High-entropy token prefix detected in reported snapshot.",
      "Potential unauthorized access to department dataset bucket.",
    ],
    notes: [],
    resolution: { outcome: "", summary: "" },
    relatedIncidentIds: [],
  },
  {
    id: "INC-2026-0036",
    title: "Brute-Force Lockouts on Faculty Grading Portal",
    type: "suspicious_login",
    severity: "high",
    status: "investigating",
    department: "School of Management & Analytics",
    reporterName: "Prof. Samuel Brooks",
    reporterEmail: "s.brooks@demo-it.edu",
    reporterRole: "faculty",
    assignee: "Marcus Cole (Campus CISO)",
    reportedAt: "2026-12-11 20:05",
    description:
      "Three faculty members in the management school received account lockout emails within 10 minutes despite not attempting to sign in.",
    aiRiskScore: 84,
    aiReasons: [
      "Coordinated password-spray velocity across multiple faculty accounts.",
      "Same ASN range linked to INC-2026-0040 MFA prompts.",
      "Targets privileged grading portal ahead of final exam deadline.",
    ],
    notes: [],
    resolution: { outcome: "", summary: "" },
    relatedIncidentIds: ["INC-2026-0040"],
  },
  {
    id: "INC-2026-0035",
    title: "Fake Library Overdue Fine Invoice Email",
    type: "phishing",
    severity: "medium",
    status: "resolved",
    department: "Electronics & Communication Engineering",
    reporterName: "Aarav Mehta",
    reporterEmail: "aarav.mehta@demo-it.edu",
    reporterRole: "student",
    assignee: "Maya Lin (SOC Lead)",
    reportedAt: "2026-12-11 15:30",
    description:
      "Email claimed a $45 overdue library balance and linked to an external payment gateway instead of the campus library portal.",
    suspiciousUrl: "https://library-pay[.]example.net/invoice",
    aiRiskScore: 76,
    aiReasons: [
      "External payment link does not match official library subdomain.",
      "Sender reply-to header differs from display address.",
      "Template matches generic campus invoice lure.",
    ],
    notes: [
      {
        id: "note-35-1",
        author: "Maya Lin (SOC Lead)",
        role: "admin",
        createdAt: "2026-12-11 17:00",
        content:
          "Malicious domain blocked at campus DNS resolver and awareness notice sent to ECE students.",
        internalOnly: false,
      },
    ],
    resolution: {
      outcome: "Confirmed Threat — Mitigated",
      summary:
        "Blocked sender domain via approved email filter update and purged 18 delivered copies from student mailboxes.",
    },
    relatedIncidentIds: ["INC-2026-0041"],
  },
  {
    id: "INC-2026-0034",
    title: "USB Drive Found in Embedded Systems Lab",
    type: "malware",
    severity: "medium",
    status: "under_review",
    department: "Electronics & Communication Engineering",
    reporterName: "Rohan Verma",
    reporterEmail: "rohan.verma@demo-it.edu",
    reporterRole: "student",
    assignee: "Elena Novak (Threat Analyst)",
    reportedAt: "2026-12-11 12:20",
    description:
      "Found an unlabeled USB drive plugged into workstation #14 in the ECE hardware lab with an autorun shortcut named `Exam_Solutions.lnk`.",
    aiRiskScore: 72,
    aiReasons: [
      "Suspicious `.lnk` shortcut disguised as exam solutions.",
      "Physical USB drop tactic observed in shared campus labs.",
      "Requires offline forensic inspection before workstation reuse.",
    ],
    notes: [],
    resolution: { outcome: "", summary: "" },
    relatedIncidentIds: [],
  },
  {
    id: "INC-2026-0033",
    title: "Misconfigured Course Roster CSV Accessible via Direct Link",
    type: "data_exposure",
    severity: "medium",
    status: "resolved",
    department: "Information Technology",
    reporterName: "Kavya Iyer",
    reporterEmail: "kavya.iyer@demo-it.edu",
    reporterRole: "student",
    assignee: "Devon Patel (Incident Responder)",
    reportedAt: "2026-12-10 19:10",
    description:
      "A shared cloud folder link posted on the course announcements board allows anyone with the URL to download student enrollment numbers.",
    suspiciousUrl: "https://storage[.]example.org/share/it-204-roster",
    aiRiskScore: 68,
    aiReasons: [
      "Unauthenticated link exposes student PII directory fields.",
      "Permission scope set to public link instead of institution domain.",
    ],
    notes: [
      {
        id: "note-33-1",
        author: "Devon Patel (Incident Responder)",
        role: "admin",
        createdAt: "2026-12-10 20:30",
        content:
          "Link access restricted to authenticated course members. Verified zero external downloads in access logs.",
        internalOnly: false,
      },
    ],
    resolution: {
      outcome: "Confirmed Threat — Mitigated",
      summary:
        "Re-scoped shared drive permissions to authenticated institution accounts only.",
    },
    relatedIncidentIds: [],
  },
  {
    id: "INC-2026-0032",
    title: "Fake Software License Renewal Pop-up on Lab Machine",
    type: "malware",
    severity: "medium",
    status: "closed",
    department: "Campus IT & Security Operations",
    reporterName: "Liam O'Connor",
    reporterEmail: "liam.oconnor@demo-it.edu",
    reporterRole: "faculty",
    assignee: "Elena Novak (Threat Analyst)",
    reportedAt: "2026-12-10 10:05",
    description:
      "Browser notification spam appeared on a podium PC claiming campus antivirus expired and prompting an `.exe` download.",
    suspiciousUrl: "https://av-renew-cdn[.]example.net/setup.exe",
    aiRiskScore: 74,
    aiReasons: [
      "Rogue browser push notification impersonating IT security tooling.",
      "Direct executable download from untrusted external CDN.",
    ],
    notes: [],
    resolution: {
      outcome: "Confirmed Threat — Mitigated",
      summary:
        "Cleared browser notification permissions across lab image and blocked push domain.",
    },
    relatedIncidentIds: ["INC-2026-0038"],
  },
  {
    id: "INC-2026-0031",
    title: "Impersonated Department Chair Gift Card Request",
    type: "phishing",
    severity: "high",
    status: "resolved",
    department: "Mathematics & Data Science",
    reporterName: "Dr. Priya Nair",
    reporterEmail: "priya.nair@demo-it.edu",
    reporterRole: "faculty",
    assignee: "Maya Lin (SOC Lead)",
    reportedAt: "2026-12-09 16:45",
    description:
      "Received an email using the department head's display name from a free webmail address asking faculty to purchase gift cards urgently.",
    aiRiskScore: 83,
    aiReasons: [
      "Display-name impersonation combined with non-institutional webmail sender.",
      "Classic business email compromise (BEC) gift-card pretext.",
    ],
    notes: [],
    resolution: {
      outcome: "User Educated",
      summary:
        "Added external-sender banner rule for display-name matches and notified department staff.",
    },
    relatedIncidentIds: [],
  },
  {
    id: "INC-2026-0030",
    title: "Unexpected Campus Wi-Fi Rogue Access Point SSID",
    type: "other",
    severity: "medium",
    status: "new",
    department: "Campus IT & Security Operations",
    reporterName: "Zoe Chen",
    reporterEmail: "zoe.chen@demo-it.edu",
    reporterRole: "student",
    assignee: "Unassigned",
    reportedAt: "2026-12-09 13:20",
    description:
      "Spotted an open Wi-Fi network named `Campus_Free_Auth` near the student union displaying a captive portal asking for university email passwords.",
    aiRiskScore: 77,
    aiReasons: [
      "Unauthorized open SSID imitating official campus wireless naming.",
      "Captive portal requests primary SSO credentials over unencrypted Wi-Fi.",
    ],
    notes: [],
    resolution: { outcome: "", summary: "" },
    relatedIncidentIds: [],
  },
  {
    id: "INC-2026-0029",
    title: "Legitimate Academic Survey Link Flagged by Student",
    type: "other",
    severity: "low",
    status: "closed",
    department: "School of Management & Analytics",
    reporterName: "Aarav Mehta",
    reporterEmail: "aarav.mehta@demo-it.edu",
    reporterRole: "student",
    assignee: "Devon Patel (Incident Responder)",
    reportedAt: "2026-12-08 15:00",
    description:
      "Submitted an external survey link sent by a visiting lecturer for verification before filling out course feedback.",
    suspiciousUrl: "https://forms[.]example.edu/course-feedback-2026",
    aiRiskScore: 14,
    aiReasons: [
      "Verified `.edu` survey domain with valid institutional TLS certificate.",
      "Does not request passwords, financial info, or executable downloads.",
    ],
    notes: [
      {
        id: "note-29-1",
        author: "Devon Patel (Incident Responder)",
        role: "admin",
        createdAt: "2026-12-08 15:40",
        content:
          "Verified with Management faculty that this survey is official and safe.",
        internalOnly: false,
      },
    ],
    resolution: {
      outcome: "False Positive",
      summary: "Confirmed legitimate faculty course evaluation form.",
    },
    relatedIncidentIds: [],
  },
  {
    id: "INC-2026-0028",
    title: "Old Alumni Portal Subdomain Redirecting to Spam Page",
    type: "phishing",
    severity: "low",
    status: "resolved",
    department: "Campus IT & Security Operations",
    reporterName: "Dr. Alan Reed",
    reporterEmail: "alan.reed@demo-it.edu",
    reporterRole: "faculty",
    assignee: "Marcus Cole (Campus CISO)",
    reportedAt: "2026-12-07 11:30",
    description:
      "Clicking a legacy alumni newsletter link redirected to an unrelated advertisement page instead of the archived newsletter.",
    suspiciousUrl: "https://alumni-legacy[.]demo-it.edu/archive",
    aiRiskScore: 52,
    aiReasons: [
      "Stale DNS CNAME record risked subdomain hijacking.",
      "Unrecognized third-party redirect destination.",
    ],
    notes: [],
    resolution: {
      outcome: "Escalated to Infrastructure",
      summary: "Decommissioned orphaned CNAME record with Campus DNS team.",
    },
    relatedIncidentIds: [],
  },
  {
    id: "INC-2026-0027",
    title: "Shared Lab Account Used Simultaneously Across Two Buildings",
    type: "suspicious_login",
    severity: "low",
    status: "closed",
    department: "Cybersecurity & Digital Forensics",
    reporterName: "Prof. Helena Vance",
    reporterEmail: "h.vance@demo-it.edu",
    reporterRole: "faculty",
    assignee: "Elena Novak (Threat Analyst)",
    reportedAt: "2026-12-06 09:45",
    description:
      "Teaching assistant noticed two concurrent logins on the cyber range workstation profile during lab setup.",
    aiRiskScore: 34,
    aiReasons: [
      "Concurrent internal campus subnet sessions on shared lab profile.",
      "Low external risk; advised transitioning to individual student accounts.",
    ],
    notes: [],
    resolution: {
      outcome: "User Educated",
      summary: "Issued individual TA accounts and retired shared lab login.",
    },
    relatedIncidentIds: [],
  },
];

export const MOCK_INCIDENTS_TIMELINE: readonly MockTimelinePoint[] = [
  { day: "Dec 06", incidents: 3, resolved: 2 },
  { day: "Dec 07", incidents: 4, resolved: 3 },
  { day: "Dec 08", incidents: 2, resolved: 2 },
  { day: "Dec 09", incidents: 5, resolved: 3 },
  { day: "Dec 10", incidents: 6, resolved: 4 },
  { day: "Dec 11", incidents: 7, resolved: 5 },
  { day: "Dec 12", incidents: 9, resolved: 4 },
];

export const MOCK_DEPARTMENT_RISK: readonly MockDepartmentRiskPoint[] = [
  { department: "CSE", riskScore: 86, openCount: 3 },
  { department: "IT", riskScore: 74, openCount: 2 },
  { department: "Cyber", riskScore: 69, openCount: 2 },
  { department: "Mgmt", riskScore: 78, openCount: 1 },
  { department: "ECE", riskScore: 62, openCount: 1 },
  { department: "Math", riskScore: 71, openCount: 1 },
  { department: "Campus IT", riskScore: 54, openCount: 1 },
];

export const MOCK_ACTIVITY_FEED: readonly MockActivityItem[] = [
  {
    id: "act-1",
    actor: "Maya Lin",
    action: "updated status to Investigating on",
    target: "INC-2026-0041",
    timeAgo: "14m ago",
    tone: "warning",
  },
  {
    id: "act-2",
    actor: "AI Triage Engine",
    action: "linked INC-2026-0039 to cluster",
    target: "Tuition Phishing Campaign",
    timeAgo: "38m ago",
    tone: "danger",
  },
  {
    id: "act-3",
    actor: "Devon Patel",
    action: "added reporter-visible note on",
    target: "INC-2026-0040",
    timeAgo: "1h ago",
    tone: "primary",
  },
  {
    id: "act-4",
    actor: "Maya Lin",
    action: "resolved",
    target: "INC-2026-0035 (Library Phish)",
    timeAgo: "3h ago",
    tone: "success",
  },
];
