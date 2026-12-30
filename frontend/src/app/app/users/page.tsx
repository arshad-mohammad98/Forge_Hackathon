"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";

import { PageHeader } from "@/components/app/page-header";
import { AdminGrievancesCard } from "@/components/app/admin-grievances-card";
import { RoleGuard } from "@/components/app/role-guard";
import {
  ControlledSelect,
  type SelectOption,
} from "@/components/register/form-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ApiError, apiFetch } from "@/lib/api";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import { pluralCount } from "@/lib/format";
import {
  type AccountStatus,
  type AuthUser,
  useAuth,
} from "@/lib/auth";

interface PaginatedUsersResponse {
  items: AuthUser[];
  total: number;
  limit: number;
  offset: number;
}

interface UserActionResponse {
  message: string;
  user: AuthUser;
}

interface AdminInvitationListItem {
  id: string;
  institution_id: string;
  designation: string | null;
  status: "unused" | "used" | "expired";
  expires_at: string;
  used_at: string | null;
  created_at: string;
}

interface PaginatedInvitationsResponse {
  items: AdminInvitationListItem[];
  total: number;
  limit: number;
  offset: number;
}

interface AdminInvitationCreatedResponse {
  id: string;
  institution_id: string;
  designation: string | null;
  expires_at: string;
  invitation_code: string;
}

interface InstitutionDetail {
  id: string;
  name: string;
  code: string;
  email_domain: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface DepartmentPublic {
  id: string;
  institution_id: string;
  name: string;
}

const ROLE_FILTER_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Roles" },
  { value: "student", label: "Student" },
  { value: "faculty", label: "Faculty" },
  { value: "admin", label: "Admin" },
  { value: "super_admin", label: "Super Admin" },
];

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "pending_verification", label: "Pending Verification" },
  { value: "pending_approval", label: "Pending Approval" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
];

function statusBadgeVariant(
  status: AccountStatus,
): "success" | "warning" | "secondary" | "destructive" {
  switch (status) {
    case "active":
      return "success";
    case "pending_approval":
      return "warning";
    case "pending_verification":
      return "secondary";
    case "suspended":
      return "destructive";
  }
}

function invitationStatusVariant(
  status: "unused" | "used" | "expired",
): "success" | "secondary" {
  return status === "unused" ? "success" : "secondary";
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function UsersManagementContent() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === "super_admin";

  const [feedback, setFeedback] = useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  // Pending approvals
  const [pendingUsers, setPendingUsers] = useState<AuthUser[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [actionReasons, setActionReasons] = useState<Record<string, string>>(
    {},
  );
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Users directory
  const [usersList, setUsersList] = useState<AuthUser[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersOffset, setUsersOffset] = useState(0);
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [usersLoading, setUsersLoading] = useState(true);
  const pageLimit = 20;

  // Super Admin: institutions + departments
  const [institutions, setInstitutions] = useState<InstitutionDetail[]>([]);
  const [institutionsLoading, setInstitutionsLoading] = useState(false);
  const [instName, setInstName] = useState("");
  const [instCode, setInstCode] = useState("");
  const [instDomain, setInstDomain] = useState("");
  const [instSubmitting, setInstSubmitting] = useState(false);

  const [deptInstId, setDeptInstId] = useState("");
  const [deptNamesInput, setDeptNamesInput] = useState("");
  const [deptSubmitting, setDeptSubmitting] = useState(false);
  const [selectedInstDepartments, setSelectedInstDepartments] = useState<
    DepartmentPublic[]
  >([]);

  // Super Admin: invitations
  const [invitations, setInvitations] = useState<AdminInvitationListItem[]>([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [inviteInstId, setInviteInstId] = useState("");
  const [inviteDesignation, setInviteDesignation] = useState("");
  const [inviteDays, setInviteDays] = useState("7");
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [createdInvitation, setCreatedInvitation] =
    useState<AdminInvitationCreatedResponse | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);

  const fetchPendingUsersData = () =>
    apiFetch<PaginatedUsersResponse>(
      "/api/admin/users/pending?limit=50&offset=0",
    );

  const loadPendingUsers = useCallback(async () => {
    setPendingLoading(true);
    try {
      const data = await fetchPendingUsersData();
      setPendingUsers(data.items);
      setPendingTotal(data.total);
    } catch (err) {
      setFeedback({
        tone: "danger",
        text:
          err instanceof ApiError
            ? err.detail
            : "Failed to load pending approvals.",
      });
    } finally {
      setPendingLoading(false);
    }
  }, []);

  const fetchUsersListData = useCallback(async () => {
    const params = new URLSearchParams({
      limit: String(pageLimit),
      offset: String(usersOffset),
    });
    if (roleFilter !== "all") params.set("role", roleFilter);
    if (statusFilter !== "all") params.set("status", statusFilter);

    return apiFetch<PaginatedUsersResponse>(
      `/api/admin/users?${params.toString()}`,
    );
  }, [roleFilter, statusFilter, usersOffset]);

  const loadUsersList = useCallback(async () => {
    setUsersLoading(true);
    try {
      const data = await fetchUsersListData();
      setUsersList(data.items);
      setUsersTotal(data.total);
    } catch (err) {
      setFeedback({
        tone: "danger",
        text:
          err instanceof ApiError ? err.detail : "Failed to load users list.",
      });
    } finally {
      setUsersLoading(false);
    }
  }, [fetchUsersListData]);

  const fetchSuperAdminBundles = () =>
    Promise.all([
      apiFetch<InstitutionDetail[]>(
        "/api/superadmin/institutions?limit=100&offset=0",
      ),
      apiFetch<PaginatedInvitationsResponse>(
        "/api/admin/invitations?limit=50&offset=0",
      ),
    ]);

  const loadSuperAdminData = useCallback(async () => {
    if (!isSuperAdmin) return;
    setInstitutionsLoading(true);
    setInvitationsLoading(true);
    try {
      const [instRes, invRes] = await fetchSuperAdminBundles();
      setInstitutions(instRes);
      setInvitations(invRes.items);
      if (instRes.length > 0) {
        setInviteInstId((prev) => prev || instRes[0].id);
        setDeptInstId((prev) => prev || instRes[0].id);
      }
    } catch (err) {
      setFeedback({
        tone: "danger",
        text:
          err instanceof ApiError
            ? err.detail
            : "Failed to load institutions and invitations.",
      });
    } finally {
      setInstitutionsLoading(false);
      setInvitationsLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => fetchPendingUsersData(), {
      signal: controller.signal,
    })
      .then((data) => {
        if (!cancelled) {
          setPendingUsers(data.items);
          setPendingTotal(data.total);
        }
      })
      .catch((err) => {
        if (!cancelled && !(err instanceof Error && err.name === "AbortError")) {
          setFeedback({
            tone: "danger",
            text:
              err instanceof ApiError
                ? err.detail
                : "Failed to load pending approvals.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setPendingLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => fetchUsersListData(), {
      signal: controller.signal,
    })
      .then((data) => {
        if (!cancelled) {
          setUsersList(data.items);
          setUsersTotal(data.total);
        }
      })
      .catch((err) => {
        if (!cancelled && !(err instanceof Error && err.name === "AbortError")) {
          setFeedback({
            tone: "danger",
            text:
              err instanceof ApiError
                ? err.detail
                : "Failed to load users list.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setUsersLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [fetchUsersListData]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    let cancelled = false;
    const controller = new AbortController();
    fetchWithColdStartRecovery(() => fetchSuperAdminBundles(), {
      signal: controller.signal,
    })
      .then(([instRes, invRes]) => {
        if (!cancelled) {
          setInstitutions(instRes);
          setInvitations(invRes.items);
          if (instRes.length > 0) {
            setInviteInstId((prev) => prev || instRes[0].id);
            setDeptInstId((prev) => prev || instRes[0].id);
          }
        }
      })
      .catch((err) => {
        if (!cancelled && !(err instanceof Error && err.name === "AbortError")) {
          setFeedback({
            tone: "danger",
            text:
              err instanceof ApiError
                ? err.detail
                : "Failed to load institutions and invitations.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInstitutionsLoading(false);
          setInvitationsLoading(false);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!isSuperAdmin || !deptInstId) {
      return;
    }
    let cancelled = false;
    apiFetch<DepartmentPublic[]>(`/api/institutions/${deptInstId}/departments`, {
      skipAuth: true,
      skipAuthRedirect: true,
    })
      .then((data) => {
        if (!cancelled) setSelectedInstDepartments(data);
      })
      .catch(() => {
        if (!cancelled) setSelectedInstDepartments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, deptInstId]);

  const institutionOptions = useMemo<SelectOption[]>(
    () =>
      institutions.map((inst) => ({
        value: inst.id,
        label: `${inst.name} (${inst.code})`,
      })),
    [institutions],
  );

  const institutionLookup = useMemo(() => {
    const map = new Map<string, InstitutionDetail>();
    for (const inst of institutions) {
      map.set(inst.id, inst);
    }
    return map;
  }, [institutions]);

  const handleUserLifecycleAction = async (
    targetUserId: string,
    action: "approve" | "reject" | "suspend" | "reactivate",
  ) => {
    setBusyUserId(targetUserId);
    setFeedback(null);
    const reason = actionReasons[targetUserId]?.trim() || null;

    try {
      const res = await apiFetch<UserActionResponse>(
        `/api/admin/users/${targetUserId}/${action}`,
        {
          method: "POST",
          body: JSON.stringify(reason ? { reason } : {}),
        },
      );
      setFeedback({ tone: "success", text: res.message });
      setActionReasons((prev) => {
        const next = { ...prev };
        delete next[targetUserId];
        return next;
      });
      await Promise.all([loadPendingUsers(), loadUsersList()]);
    } catch (err) {
      setFeedback({
        tone: "danger",
        text:
          err instanceof ApiError
            ? err.detail
            : `Failed to ${action} user account.`,
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleCreateInvitation = async (
    e: React.FormEvent<HTMLFormElement>,
  ) => {
    e.preventDefault();
    if (!inviteInstId) {
      setFeedback({ tone: "danger", text: "Select a target institution." });
      return;
    }
    const parsedDays = Number.parseInt(inviteDays, 10);
    if (Number.isNaN(parsedDays) || parsedDays < 1 || parsedDays > 90) {
      setFeedback({
        tone: "danger",
        text: "Expiry days must be between 1 and 90.",
      });
      return;
    }

    setInviteSubmitting(true);
    setFeedback(null);
    setCopiedInvite(false);
    try {
      const created = await apiFetch<AdminInvitationCreatedResponse>(
        "/api/admin/invitations",
        {
          method: "POST",
          body: JSON.stringify({
            institution_id: inviteInstId,
            designation: inviteDesignation.trim() || null,
            expires_in_days: parsedDays,
          }),
        },
      );
      setCreatedInvitation(created);
      setInviteDesignation("");
      setFeedback({
        tone: "success",
        text: "Admin invitation created. Copy the one-time code below now.",
      });
      await loadSuperAdminData();
    } catch (err) {
      setFeedback({
        tone: "danger",
        text:
          err instanceof ApiError
            ? err.detail
            : "Failed to create admin invitation.",
      });
    } finally {
      setInviteSubmitting(false);
    }
  };

  const handleCopyInvitationCode = async () => {
    if (!createdInvitation?.invitation_code) return;
    try {
      await navigator.clipboard.writeText(createdInvitation.invitation_code);
      setCopiedInvite(true);
    } catch {
      setFeedback({
        tone: "danger",
        text: "Clipboard access denied; copy the invitation code manually.",
      });
    }
  };

  const handleRevokeInvitation = async (invitationId: string) => {
    setBusyInviteId(invitationId);
    setFeedback(null);
    try {
      await apiFetch<AdminInvitationListItem>(
        `/api/admin/invitations/${invitationId}/revoke`,
        {
          method: "POST",
          body: JSON.stringify({ reason: "Revoked via Super Admin portal" }),
        },
      );
      setFeedback({
        tone: "success",
        text: "Invitation revoked and audit log recorded.",
      });
      await loadSuperAdminData();
    } catch (err) {
      setFeedback({
        tone: "danger",
        text:
          err instanceof ApiError ? err.detail : "Failed to revoke invitation.",
      });
    } finally {
      setBusyInviteId(null);
    }
  };

  const handleCreateInstitution = async (
    e: React.FormEvent<HTMLFormElement>,
  ) => {
    e.preventDefault();
    setInstSubmitting(true);
    setFeedback(null);
    try {
      const created = await apiFetch<InstitutionDetail>(
        "/api/superadmin/institutions",
        {
          method: "POST",
          body: JSON.stringify({
            name: instName.trim(),
            code: instCode.trim().toUpperCase(),
            email_domain: instDomain.trim().toLowerCase(),
          }),
        },
      );
      setInstName("");
      setInstCode("");
      setInstDomain("");
      setDeptInstId(created.id);
      setInviteInstId(created.id);
      setFeedback({
        tone: "success",
        text: `Institution "${created.name}" (${created.code}) created.`,
      });
      await loadSuperAdminData();
    } catch (err) {
      setFeedback({
        tone: "danger",
        text:
          err instanceof ApiError ? err.detail : "Failed to create institution.",
      });
    } finally {
      setInstSubmitting(false);
    }
  };

  const handleAddDepartments = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!deptInstId) {
      setFeedback({ tone: "danger", text: "Select an institution first." });
      return;
    }
    const parsedNames = deptNamesInput
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (parsedNames.length === 0) {
      setFeedback({
        tone: "danger",
        text: "Enter at least one department name.",
      });
      return;
    }

    setDeptSubmitting(true);
    setFeedback(null);
    try {
      const payload =
        parsedNames.length === 1
          ? { name: parsedNames[0] }
          : { names: parsedNames };
      const added = await apiFetch<DepartmentPublic[]>(
        `/api/superadmin/institutions/${deptInstId}/departments`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
      setDeptNamesInput("");
      setSelectedInstDepartments((prev) => [...prev, ...added]);
      setFeedback({
        tone: "success",
        text: `Added ${pluralCount(added.length, "department")} successfully.`,
      });
    } catch (err) {
      setFeedback({
        tone: "danger",
        text:
          err instanceof ApiError ? err.detail : "Failed to add departments.",
      });
    } finally {
      setDeptSubmitting(false);
    }
  };

  const canManageTargetUser = (target: AuthUser): boolean => {
    if (!user || target.id === user.id) return false;
    if (isSuperAdmin) {
      return target.role !== "super_admin";
    }
    return target.role !== "admin" && target.role !== "super_admin";
  };

  const renderApprovalsAndDirectory = () => (
    <div className="flex flex-col gap-6">
      {/* Pending Approval Queue */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle>
                {isSuperAdmin
                  ? "Pending administrator approvals"
                  : "Pending faculty approvals"}
              </CardTitle>
              <Badge variant={pendingTotal > 0 ? "warning" : "secondary"}>
                {pendingTotal}
              </Badge>
            </div>
            <CardDescription className="mt-1">
              {isSuperAdmin
                ? "Verified institution administrator registrations awaiting platform approval."
                : "Verified faculty registrations within your institution awaiting approval."}
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadPendingUsers()}
            disabled={pendingLoading}
          >
            <RefreshCw className="size-4" strokeWidth={1.5} />
            Refresh
          </Button>
        </CardHeader>

        <CardContent>
          {pendingLoading ? (
            <div className="flex flex-col gap-2 py-2">
              <div className="h-12 rounded-md bg-neutral-subtle" />
              <div className="h-12 rounded-md bg-neutral-subtle" />
            </div>
          ) : pendingUsers.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No accounts currently awaiting approval.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {pendingUsers.map((pending) => {
                const inst = pending.institution_id
                  ? institutionLookup.get(pending.institution_id)
                  : undefined;
                const isBusy = busyUserId === pending.id;
                return (
                  <div
                    key={pending.id}
                    className="flex flex-col justify-between gap-4 rounded-md border border-border bg-background p-4 lg:flex-row lg:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">
                          {pending.full_name}
                        </span>
                        <Badge variant="secondary">{pending.role}</Badge>
                        <Badge variant={statusBadgeVariant(pending.status)}>
                          {pending.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {pending.email}
                        {inst ? ` · ${inst.name} (${inst.code})` : ""}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Registered: {formatDate(pending.created_at)}
                      </p>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        placeholder="Optional review reason"
                        value={actionReasons[pending.id] ?? ""}
                        onChange={(e) =>
                          setActionReasons((prev) => ({
                            ...prev,
                            [pending.id]: e.target.value,
                          }))
                        }
                        className="w-full sm:w-52"
                      />
                      <div className="flex w-full items-center gap-2 sm:w-auto">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
                          onClick={() =>
                            void handleUserLifecycleAction(pending.id, "approve")
                          }
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={isBusy}
                          className="min-h-9 flex-1 sm:min-h-8 sm:flex-initial"
                          onClick={() =>
                            void handleUserLifecycleAction(pending.id, "reject")
                          }
                        >
                          Reject
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Institution Users Directory */}
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle>
                  {isSuperAdmin ? "All platform users" : "Institution users"}
                </CardTitle>
                <Badge variant="secondary">{usersTotal}</Badge>
              </div>
              <CardDescription className="mt-1">
                {isSuperAdmin
                  ? "Filter users across onboarded institutions and manage account status."
                  : "Scoped to your institution on the server."}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-36">
                <ControlledSelect
                  id="users-role-filter"
                  placeholder="Role"
                  value={roleFilter}
                  options={ROLE_FILTER_OPTIONS}
                  onChange={(val) => {
                    setRoleFilter(val || "all");
                    setUsersOffset(0);
                  }}
                />
              </div>
              <div className="w-44">
                <ControlledSelect
                  id="users-status-filter"
                  placeholder="Status"
                  value={statusFilter}
                  options={STATUS_FILTER_OPTIONS}
                  onChange={(val) => {
                    setStatusFilter(val || "all");
                    setUsersOffset(0);
                  }}
                />
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {usersLoading ? (
            <div className="flex flex-col gap-2 py-2">
              <div className="h-11 rounded-md bg-neutral-subtle" />
              <div className="h-11 rounded-md bg-neutral-subtle" />
              <div className="h-11 rounded-md bg-neutral-subtle" />
            </div>
          ) : usersList.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No users match the selected filters.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                      <th className="py-2.5 pr-4 font-medium">User</th>
                      <th className="py-2.5 pr-4 font-medium">Role</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 pr-4 font-medium">Last login</th>
                      <th className="py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {usersList.map((entry) => {
                      const canManage = canManageTargetUser(entry);
                      const isBusy = busyUserId === entry.id;
                      const inst = entry.institution_id
                        ? institutionLookup.get(entry.institution_id)
                        : undefined;
                      return (
                        <tr
                          key={entry.id}
                          className="transition-colors duration-150 hover:bg-background"
                        >
                          <td className="py-3 pr-4">
                            <p className="font-medium text-foreground">
                              {entry.full_name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {entry.email}
                              {inst ? ` · ${inst.code}` : ""}
                            </p>
                          </td>
                          <td className="py-3 pr-4">
                            <Badge variant="secondary">{entry.role}</Badge>
                          </td>
                          <td className="py-3 pr-4">
                            <Badge variant={statusBadgeVariant(entry.status)}>
                              {entry.status}
                            </Badge>
                          </td>
                          <td className="py-3 pr-4 text-xs text-muted-foreground">
                            {formatDate(entry.last_login_at)}
                          </td>
                          <td className="py-3 text-right">
                            {!canManage ? (
                              <span className="text-xs text-muted-foreground">
                                Protected
                              </span>
                            ) : (
                              <div className="flex justify-end gap-2">
                                {entry.status === "pending_approval" && (
                                  <>
                                    <Button
                                      type="button"
                                      size="xs"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleUserLifecycleAction(
                                          entry.id,
                                          "approve",
                                        )
                                      }
                                    >
                                      Approve
                                    </Button>
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="destructive"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleUserLifecycleAction(
                                          entry.id,
                                          "reject",
                                        )
                                      }
                                    >
                                      Reject
                                    </Button>
                                  </>
                                )}
                                {entry.status === "active" && (
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="destructive"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleUserLifecycleAction(
                                        entry.id,
                                        "suspend",
                                      )
                                    }
                                  >
                                    Suspend
                                  </Button>
                                )}
                                {entry.status === "suspended" && (
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleUserLifecycleAction(
                                        entry.id,
                                        "reactivate",
                                      )
                                    }
                                  >
                                    Reactivate
                                  </Button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
                <span>
                  Showing {usersOffset + 1}–
                  {Math.min(usersOffset + usersList.length, usersTotal)} of{" "}
                  {usersTotal}
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={usersOffset === 0}
                    onClick={() =>
                      setUsersOffset((prev) => Math.max(0, prev - pageLimit))
                    }
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={usersOffset + pageLimit >= usersTotal}
                    onClick={() => setUsersOffset((prev) => prev + pageLimit)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={
          isSuperAdmin
            ? "Users, invitations, and institutions"
            : "User approvals and directory"
        }
        description={
          isSuperAdmin
            ? "Approve verified administrators, issue single-use admin invitations, and onboard institutions."
            : "Review verified faculty requests and manage account lifecycle for your institution."
        }
      />

      {feedback && (
        <div
          role={feedback.tone === "danger" ? "alert" : "status"}
          className={`rounded-md border p-3 text-sm ${
            feedback.tone === "success"
              ? "border-success/30 bg-success-subtle text-success"
              : "border-danger/30 bg-danger-subtle text-danger"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {!isSuperAdmin ? (
        <div className="flex flex-col gap-6">
          {renderApprovalsAndDirectory()}
          <AdminGrievancesCard />
        </div>
      ) : (
        <Tabs defaultValue="approvals" className="gap-5">
          <TabsList>
            <TabsTrigger value="approvals">Approvals and users</TabsTrigger>
            <TabsTrigger value="invitations">Admin invitations</TabsTrigger>
            <TabsTrigger value="institutions">
              Institutions and departments
            </TabsTrigger>
            <TabsTrigger value="grievances">Privacy grievances</TabsTrigger>
          </TabsList>

          <TabsContent value="approvals">
            {renderApprovalsAndDirectory()}
          </TabsContent>

          <TabsContent value="invitations" className="flex flex-col gap-6">
            {/* Create Invitation Card */}
            <Card>
              <CardHeader className="border-b border-border">
                <CardTitle>Create one-time admin invitation</CardTitle>
                <CardDescription>
                  Generate an invitation code for onboarding an institution
                  administrator. Only a SHA-256 hash is stored in the database.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={handleCreateInvitation}
                  className="grid gap-4 sm:grid-cols-4 sm:items-end"
                >
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="invite-inst">Target institution</Label>
                    <ControlledSelect
                      id="invite-inst"
                      placeholder={
                        institutionsLoading
                          ? "Loading institutions..."
                          : "Select institution"
                      }
                      value={inviteInstId}
                      options={institutionOptions}
                      onChange={setInviteInstId}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="invite-designation">
                      Designation (optional)
                    </Label>
                    <Input
                      id="invite-designation"
                      placeholder="Campus Security Admin"
                      value={inviteDesignation}
                      onChange={(e) => setInviteDesignation(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="invite-days">Expires (days)</Label>
                    <div className="flex gap-2">
                      <Input
                        id="invite-days"
                        type="number"
                        min={1}
                        max={90}
                        value={inviteDays}
                        onChange={(e) => setInviteDays(e.target.value)}
                      />
                      <Button
                        type="submit"
                        disabled={inviteSubmitting}
                        className="shrink-0"
                      >
                        {inviteSubmitting ? "Creating..." : "Generate"}
                      </Button>
                    </div>
                  </div>
                </form>

                {createdInvitation && (
                  <div className="mt-5 rounded-md border border-border bg-background p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-foreground">
                          Copy invitation code now (shown once only)
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Expires {formatDate(createdInvitation.expires_at)}.
                          Share securely with the invited administrator.
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleCopyInvitationCode()}
                      >
                        {copiedInvite ? "Copied" : "Copy code"}
                      </Button>
                    </div>
                    <div className="mt-3 rounded-md border border-border bg-surface px-3 py-2 font-mono text-sm font-medium text-foreground select-all">
                      {createdInvitation.invitation_code}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Invitations List */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between border-b border-border">
                <div>
                  <CardTitle>Issued admin invitations</CardTitle>
                  <CardDescription>
                    Plain invitation codes are never stored or displayed again
                    after creation.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void loadSuperAdminData()}
                  disabled={invitationsLoading}
                >
                  <RefreshCw className="size-4" strokeWidth={1.5} />
                  Refresh
                </Button>
              </CardHeader>
              <CardContent>
                {invitationsLoading ? (
                  <div className="flex flex-col gap-2 py-2">
                    <div className="h-10 rounded-md bg-neutral-subtle" />
                    <div className="h-10 rounded-md bg-neutral-subtle" />
                  </div>
                ) : invitations.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No admin invitations generated yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                          <th className="py-2.5 pr-4 font-medium">
                            Institution
                          </th>
                          <th className="py-2.5 pr-4 font-medium">
                            Designation
                          </th>
                          <th className="py-2.5 pr-4 font-medium">Status</th>
                          <th className="py-2.5 pr-4 font-medium">
                            Expires at
                          </th>
                          <th className="py-2.5 text-right font-medium">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {invitations.map((inv) => {
                          const inst = institutionLookup.get(inv.institution_id);
                          return (
                            <tr
                              key={inv.id}
                              className="transition-colors duration-150 hover:bg-background"
                            >
                              <td className="py-3 pr-4 font-medium">
                                {inst
                                  ? `${inst.name} (${inst.code})`
                                  : inv.institution_id}
                              </td>
                              <td className="py-3 pr-4 text-xs text-muted-foreground">
                                {inv.designation || "—"}
                              </td>
                              <td className="py-3 pr-4">
                                <Badge
                                  variant={invitationStatusVariant(inv.status)}
                                >
                                  {inv.status}
                                </Badge>
                              </td>
                              <td className="py-3 pr-4 text-xs text-muted-foreground">
                                {formatDate(inv.expires_at)}
                              </td>
                              <td className="py-3 text-right">
                                {inv.status === "unused" ? (
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="destructive"
                                    disabled={busyInviteId === inv.id}
                                    onClick={() =>
                                      void handleRevokeInvitation(inv.id)
                                    }
                                  >
                                    Revoke
                                  </Button>
                                ) : (
                                  <span className="text-xs text-muted-foreground">
                                    {inv.used_at
                                      ? `Used ${formatDate(inv.used_at)}`
                                      : "Inactive"}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="institutions" className="flex flex-col gap-6">
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Create Institution */}
              <Card>
                <CardHeader className="border-b border-border">
                  <CardTitle>Onboard new institution</CardTitle>
                  <CardDescription>
                    Users can only register under active institutions onboarded
                    here.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    onSubmit={handleCreateInstitution}
                    className="flex flex-col gap-4"
                  >
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="inst-name">Institution name</Label>
                      <Input
                        id="inst-name"
                        required
                        placeholder="Pacific Institute of Cybersecurity"
                        value={instName}
                        onChange={(e) => setInstName(e.target.value)}
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="inst-code">Code</Label>
                        <Input
                          id="inst-code"
                          required
                          placeholder="PIC"
                          value={instCode}
                          onChange={(e) => setInstCode(e.target.value)}
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="inst-domain">Email domain</Label>
                        <Input
                          id="inst-domain"
                          required
                          placeholder="pacific.edu"
                          value={instDomain}
                          onChange={(e) => setInstDomain(e.target.value)}
                        />
                      </div>
                    </div>
                    <Button
                      type="submit"
                      disabled={instSubmitting}
                      className="w-full sm:w-auto"
                    >
                      {instSubmitting ? "Creating..." : "Create institution"}
                    </Button>
                  </form>
                </CardContent>
              </Card>

              {/* Add Departments */}
              <Card>
                <CardHeader className="border-b border-border">
                  <CardTitle>Manage institution departments</CardTitle>
                  <CardDescription>
                    Add single or comma-separated departments to the selected
                    institution.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    onSubmit={handleAddDepartments}
                    className="flex flex-col gap-4"
                  >
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="dept-inst">Institution</Label>
                      <ControlledSelect
                        id="dept-inst"
                        placeholder="Select institution"
                        value={deptInstId}
                        options={institutionOptions}
                        onChange={setDeptInstId}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="dept-names">
                        Department names (comma-separated)
                      </Label>
                      <Input
                        id="dept-names"
                        placeholder="Computer Science, Cyber Forensics"
                        value={deptNamesInput}
                        onChange={(e) => setDeptNamesInput(e.target.value)}
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={deptSubmitting}
                      className="w-full sm:w-auto"
                    >
                      {deptSubmitting ? "Adding..." : "Add departments"}
                    </Button>
                  </form>

                  <div className="mt-5 border-t border-border pt-4">
                    <p className="mb-2 text-xs font-medium text-muted-foreground">
                      Existing departments (
                      {deptInstId ? selectedInstDepartments.length : 0})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {!deptInstId || selectedInstDepartments.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          No departments added yet.
                        </span>
                      ) : (
                        selectedInstDepartments.map((dept) => (
                          <Badge key={dept.id} variant="secondary">
                            {dept.name}
                          </Badge>
                        ))
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Institutions Directory */}
            <Card>
              <CardHeader className="border-b border-border">
                <CardTitle>
                  Onboarded institutions ({institutions.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                        <th className="py-2.5 pr-4 font-medium">Name</th>
                        <th className="py-2.5 pr-4 font-medium">Code</th>
                        <th className="py-2.5 pr-4 font-medium">
                          Email domain
                        </th>
                        <th className="py-2.5 pr-4 font-medium">Status</th>
                        <th className="py-2.5 font-medium">Created</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {institutions.map((inst) => (
                        <tr
                          key={inst.id}
                          className="transition-colors duration-150 hover:bg-background"
                        >
                          <td className="py-3 pr-4 font-medium">{inst.name}</td>
                          <td className="py-3 pr-4 font-mono text-xs text-primary">
                            {inst.code}
                          </td>
                          <td className="py-3 pr-4 font-mono text-xs">
                            {inst.email_domain}
                          </td>
                          <td className="py-3 pr-4">
                            <Badge
                              variant={
                                inst.is_active ? "success" : "destructive"
                              }
                            >
                              {inst.is_active ? "active" : "inactive"}
                            </Badge>
                          </td>
                          <td className="py-3 text-xs text-muted-foreground">
                            {formatDate(inst.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="grievances">
            <AdminGrievancesCard />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

export default function UsersPage() {
  return (
    <RoleGuard allowedRoles={["admin", "super_admin"]} blockDemo>
      <UsersManagementContent />
    </RoleGuard>
  );
}
