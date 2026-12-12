"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";

import {
  INITIAL_MOCK_INCIDENTS,
  MOCK_NOTIFICATIONS,
  type IncidentResolution,
  type IncidentStatus,
  type IncidentType,
  type MockIncident,
  type MockNotification,
  type PrototypeRole,
} from "@/lib/mock-data";

export interface NewIncidentInput {
  type: IncidentType;
  description: string;
  suspiciousUrl?: string;
  screenshotName?: string;
}

interface PrototypeAppContextValue {
  role: PrototypeRole;
  setRole: (role: PrototypeRole) => void;
  incidents: MockIncident[];
  notifications: MockNotification[];
  markAllNotificationsRead: () => void;
  submitMockIncident: (input: NewIncidentInput) => MockIncident;
  updateIncidentStatus: (incidentId: string, status: IncidentStatus) => void;
  updateIncidentAssignee: (incidentId: string, assignee: string) => void;
  addIncidentNote: (
    incidentId: string,
    content: string,
    internalOnly: boolean,
  ) => void;
  saveIncidentResolution: (
    incidentId: string,
    resolution: IncidentResolution,
  ) => void;
}

const PrototypeAppContext = createContext<PrototypeAppContextValue | null>(
  null,
);

export function PrototypeAppProvider({ children }: { children: ReactNode }) {
  // PROTOTYPE ONLY: Client-side mock role switcher for UI validation.
  // MUST be replaced by real backend-verified roles (JWT + RBAC) in P1.
  const [role, setRole] = useState<PrototypeRole>("student");
  const [incidents, setIncidents] = useState<MockIncident[]>(
    INITIAL_MOCK_INCIDENTS,
  );
  const [notifications, setNotifications] = useState<MockNotification[]>([
    ...MOCK_NOTIFICATIONS,
  ]);
  const [nextSequence, setNextSequence] = useState(42);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => ({ ...item, unread: false })));
  }, []);

  const submitMockIncident = useCallback(
    (input: NewIncidentInput): MockIncident => {
      const id = `INC-2026-${String(nextSequence).padStart(4, "0")}`;
      setNextSequence((n) => n + 1);

      const newIncident: MockIncident = {
        id,
        title: `${input.type.replace("_", " ").toUpperCase()} Report — ${input.description.slice(0, 48).trim()}${input.description.length > 48 ? "..." : ""}`,
        type: input.type,
        severity:
          input.type === "phishing" || input.type === "data_exposure"
            ? "high"
            : "medium",
        status: "new",
        department: "Computer Science & Engineering",
        reporterName: role === "faculty" ? "Dr. Priya Nair" : "Aarav Mehta",
        reporterEmail:
          role === "faculty"
            ? "priya.nair@demo-it.edu"
            : "aarav.mehta@demo-it.edu",
        reporterRole: role === "faculty" ? "faculty" : "student",
        assignee: "Unassigned",
        reportedAt: "Just now",
        description: input.description,
        suspiciousUrl: input.suspiciousUrl || undefined,
        screenshotName: input.screenshotName || undefined,
        aiRiskScore: input.type === "phishing" ? 78 : 56,
        aiReasons: [
          "Mock AI triage queued from prototype submission.",
          input.suspiciousUrl
            ? "Submitted URL flagged for mock domain reputation inspection."
            : "No external URL provided; text indicators extracted.",
          "Pending institution analyst verification.",
        ],
        notes: [],
        resolution: { outcome: "", summary: "" },
        relatedIncidentIds: [],
      };

      setIncidents((prev) => [newIncident, ...prev]);
      return newIncident;
    },
    [nextSequence, role],
  );

  const updateIncidentStatus = useCallback(
    (incidentId: string, status: IncidentStatus) => {
      setIncidents((prev) =>
        prev.map((inc) => (inc.id === incidentId ? { ...inc, status } : inc)),
      );
    },
    [],
  );

  const updateIncidentAssignee = useCallback(
    (incidentId: string, assignee: string) => {
      setIncidents((prev) =>
        prev.map((inc) =>
          inc.id === incidentId ? { ...inc, assignee } : inc,
        ),
      );
    },
    [],
  );

  const addIncidentNote = useCallback(
    (incidentId: string, content: string, internalOnly: boolean) => {
      const trimmed = content.trim();
      if (!trimmed) return;
      setIncidents((prev) =>
        prev.map((inc) => {
          if (inc.id !== incidentId) return inc;
          return {
            ...inc,
            notes: [
              ...inc.notes,
              {
                id: `note-${Date.now()}`,
                author: "Maya Lin (SOC Lead)",
                role: "admin",
                createdAt: "Just now",
                content: trimmed,
                internalOnly,
              },
            ],
          };
        }),
      );
    },
    [],
  );

  const saveIncidentResolution = useCallback(
    (incidentId: string, resolution: IncidentResolution) => {
      setIncidents((prev) =>
        prev.map((inc) =>
          inc.id === incidentId ? { ...inc, resolution } : inc,
        ),
      );
    },
    [],
  );

  return (
    <PrototypeAppContext.Provider
      value={{
        role,
        setRole,
        incidents,
        notifications,
        markAllNotificationsRead,
        submitMockIncident,
        updateIncidentStatus,
        updateIncidentAssignee,
        addIncidentNote,
        saveIncidentResolution,
      }}
    >
      {children}
    </PrototypeAppContext.Provider>
  );
}

export function usePrototypeApp(): PrototypeAppContextValue {
  const ctx = useContext(PrototypeAppContext);
  if (!ctx) {
    throw new Error(
      "usePrototypeApp must be used within a PrototypeAppProvider",
    );
  }
  return ctx;
}
