"use client";

import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "@/lib/auth";
import {
  INCIDENT_TYPE_LABELS,
  INITIAL_MOCK_INCIDENTS,
  MOCK_NOTIFICATIONS,
  type IncidentSeverity,
  type IncidentStatus,
  type IncidentType,
  type IncidentResolution,
  type InvestigationNote,
  type MockIncident,
  type MockNotification,
} from "@/lib/mock-data";

export interface SubmitMockIncidentInput {
  type: IncidentType;
  description: string;
  suspiciousUrl?: string;
  screenshotName?: string;
}

interface MockIncidentsContextValue {
  incidents: MockIncident[];
  notifications: MockNotification[];
  unreadCount: number;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  submitMockIncident: (input: SubmitMockIncidentInput) => MockIncident;
  updateIncidentStatus: (id: string, status: IncidentStatus) => void;
  updateIncidentAssignee: (id: string, assignee: string) => void;
  addIncidentNote: (
    id: string,
    content: string,
    internalOnly: boolean,
  ) => void;
  saveIncidentResolution: (id: string, resolution: IncidentResolution) => void;
}

const MockIncidentsContext =
  createContext<MockIncidentsContextValue | null>(null);

function estimateMockRisk(type: IncidentType, suspiciousUrl?: string): {
  severity: IncidentSeverity;
  aiRiskScore: number;
  aiReasons: string[];
} {
  if (type === "malware" || type === "data_exposure") {
    return {
      severity: "high",
      aiRiskScore: 84,
      aiReasons: [
        "Report category carries elevated institutional blast radius.",
        "Heuristic triage recommends immediate analyst inspection before action.",
        "Submission queued in local prototype dataset until P2 backend integration.",
      ],
    };
  }
  if (type === "phishing" || suspiciousUrl) {
    return {
      severity: suspiciousUrl ? "high" : "medium",
      aiRiskScore: suspiciousUrl ? 79 : 61,
      aiReasons: [
        suspiciousUrl
          ? "Submitted report includes an external suspicious URL requiring domain inspection."
          : "Phishing pattern indicators detected in report description.",
        "Credential-harvesting cues matched against campus phishing heuristics.",
        "Submission queued in local prototype dataset until P2 backend integration.",
      ],
    };
  }
  return {
    severity: "medium",
    aiRiskScore: 52,
    aiReasons: [
      "Anomaly context logged for security operations triage.",
      "No active containment proposed automatically without admin approval.",
    ],
  };
}

// Note: Incident reports and notifications remain mock client state during P1;
// P2 replaces this with institution-scoped backend API calls.
export function MockIncidentsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [incidents, setIncidents] = useState<MockIncident[]>(
    INITIAL_MOCK_INCIDENTS,
  );
  const [notifications, setNotifications] = useState<MockNotification[]>([
    ...MOCK_NOTIFICATIONS,
  ]);

  const unreadCount = useMemo(
    () => notifications.filter((item) => item.unread).length,
    [notifications],
  );

  const markNotificationRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, unread: false } : item)),
    );
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((item) => ({ ...item, unread: false })));
  };

  const submitMockIncident = (input: SubmitMockIncidentInput): MockIncident => {
    const nextNumber = 42 + (incidents.length - INITIAL_MOCK_INCIDENTS.length);
    const id = `INC-2026-00${nextNumber}`;
    const trimmedUrl = input.suspiciousUrl?.trim() || undefined;
    const estimate = estimateMockRisk(input.type, trimmedUrl);

    const newIncident: MockIncident = {
      id,
      title: `${INCIDENT_TYPE_LABELS[input.type]} report — ${input.description
        .trim()
        .slice(0, 48)}${input.description.trim().length > 48 ? "..." : ""}`,
      type: input.type,
      severity: estimate.severity,
      status: "new",
      department: "Computer Science & Engineering",
      reporterName: user?.full_name ?? "Authenticated Reporter",
      reporterEmail: user?.email ?? "reporter@institution.edu",
      reporterRole: user?.role === "faculty" ? "faculty" : "student",
      assignee: "Unassigned",
      reportedAt: "Just now",
      description: input.description.trim(),
      suspiciousUrl: trimmedUrl,
      screenshotName: input.screenshotName || undefined,
      aiRiskScore: estimate.aiRiskScore,
      aiReasons: estimate.aiReasons,
      notes: [],
      resolution: { outcome: "", summary: "" },
      relatedIncidentIds: ["INC-2026-0041"],
    };

    setIncidents((prev) => [newIncident, ...prev]);
    return newIncident;
  };

  const updateIncidentStatus = (id: string, status: IncidentStatus) => {
    setIncidents((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item)),
    );
  };

  const updateIncidentAssignee = (id: string, assignee: string) => {
    setIncidents((prev) =>
      prev.map((item) => (item.id === id ? { ...item, assignee } : item)),
    );
  };

  const addIncidentNote = (
    id: string,
    content: string,
    internalOnly: boolean,
  ) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    const newNote: InvestigationNote = {
      id: `note-${Date.now()}`,
      author: user?.full_name ?? "Security Operator",
      role:
        user?.role === "super_admin"
          ? "Super Admin"
          : user?.role === "admin"
            ? "Institution Admin"
            : "Reporter",
      createdAt: "Just now",
      content: trimmed,
      internalOnly,
    };

    setIncidents((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, notes: [...item.notes, newNote] } : item,
      ),
    );
  };

  const saveIncidentResolution = (
    id: string,
    resolution: IncidentResolution,
  ) => {
    setIncidents((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              resolution,
              status: resolution.outcome ? "resolved" : item.status,
            }
          : item,
      ),
    );
  };

  return (
    <MockIncidentsContext.Provider
      value={{
        incidents,
        notifications,
        unreadCount,
        markNotificationRead,
        markAllNotificationsRead,
        submitMockIncident,
        updateIncidentStatus,
        updateIncidentAssignee,
        addIncidentNote,
        saveIncidentResolution,
      }}
    >
      {children}
    </MockIncidentsContext.Provider>
  );
}

export function useMockIncidents(): MockIncidentsContextValue {
  const ctx = useContext(MockIncidentsContext);
  if (!ctx) {
    throw new Error(
      "useMockIncidents must be used within a MockIncidentsProvider",
    );
  }
  return ctx;
}
