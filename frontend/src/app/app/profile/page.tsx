"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

import { EvaluationRoleExplorer } from "@/components/app/evaluation-role-explorer";
import { PageHeader } from "@/components/app/page-header";
import { PasswordStrengthMeter } from "@/components/register/form-controls";
import { Badge } from "@/components/ui/badge";
import { PrivacyRightsPanel } from "@/components/app/privacy-rights-panel";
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
import { ApiError, apiFetch } from "@/lib/api";
import { formatApiError } from "@/lib/api/error-messages";
import { fetchWithColdStartRecovery } from "@/lib/api/readiness";
import { useAuth } from "@/lib/auth";
import { hasLetterAndNumber, MIN_PASSWORD_LENGTH } from "@/lib/validation";

interface LoginHistoryItem {
  id: string;
  email_attempted: string;
  success: boolean;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
}

function formatDateTime(iso: string | null): string {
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

export default function ProfilePage() {
  const { user, logout, logoutStatus } = useAuth();

  const [history, setHistory] = useState<LoginHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const refreshLoginHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const items = await fetchWithColdStartRecovery(() =>
        apiFetch<LoginHistoryItem[]>("/api/auth/login-history?limit=20"),
      );
      setHistory(items);
    } catch (err) {
      setHistoryError(
        formatApiError(err, "Unable to load sign-in history right now."),
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetchWithColdStartRecovery(
      () =>
        apiFetch<LoginHistoryItem[]>("/api/auth/login-history?limit=20", {
          signal: controller.signal,
        }),
      { signal: controller.signal },
    )
      .then((items) => {
        if (!cancelled) {
          setHistory(items);
          setHistoryError(null);
        }
      })
      .catch((err) => {
        if (!cancelled && !(err instanceof Error && err.name === "AbortError")) {
          setHistoryError(
            formatApiError(err, "Unable to load sign-in history right now."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setHistoryLoading(false);
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  const handleChangePassword = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setPasswordError(
        `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      );
      return;
    }
    if (!hasLetterAndNumber(newPassword)) {
      setPasswordError(
        "New password must include at least one letter and one number.",
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("Confirm password does not match your new password.");
      return;
    }

    setChangingPassword(true);
    try {
      const res = await apiFetch<{ message: string }>(
        "/api/auth/change-password",
        {
          method: "POST",
          body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword,
            confirm_new_password: confirmNewPassword,
          }),
        },
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordSuccess(res.message);
    } catch (err) {
      setPasswordError(
        err instanceof ApiError
          ? err.detail
          : "Unable to change password right now.",
      );
    } finally {
      setChangingPassword(false);
    }
  };

  if (!user) {
    return null;
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Profile and security activity"
        description="Inspect your institutional account details, recent sign-in history, and password controls."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Account Profile Details */}
        <Card>
          <CardHeader className="border-b border-border">
            <CardTitle>Account details</CardTitle>
            <CardDescription>
              Verified identity and role attributes loaded from /api/auth/me.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-md border border-border bg-background p-3">
                <dt className="text-xs text-muted-foreground">Full name</dt>
                <dd className="mt-1 font-medium text-foreground">
                  {user.full_name}
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background p-3">
                <dt className="text-xs text-muted-foreground">Email</dt>
                <dd className="mt-1 truncate font-medium text-foreground">
                  {user.email}
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background p-3">
                <dt className="text-xs text-muted-foreground">Role</dt>
                <dd className="mt-1">
                  <Badge variant="secondary">{user.role}</Badge>
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background p-3">
                <dt className="text-xs text-muted-foreground">
                  Account status
                </dt>
                <dd className="mt-1">
                  <Badge variant="success">{user.status}</Badge>
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background p-3">
                <dt className="text-xs text-muted-foreground">
                  Email verification
                </dt>
                <dd className="mt-1 text-xs font-medium text-foreground">
                  {user.email_verified ? "Verified" : "Unverified"}
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background p-3">
                <dt className="text-xs text-muted-foreground">Privacy mode</dt>
                <dd className="mt-1 text-xs font-medium text-foreground">
                  {user.is_minor
                    ? "Under-18 protection active"
                    : user.ai_redacted_llm_consent
                      ? "Redacted AI opt-in"
                      : "Standard local-only"}
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background p-3">
                <dt className="text-xs text-muted-foreground">Last sign-in</dt>
                <dd className="mt-1 text-xs text-muted-foreground">
                  {formatDateTime(user.last_login_at)}
                </dd>
              </div>
              <div className="rounded-md border border-border bg-background p-3">
                <dt className="text-xs text-muted-foreground">
                  Account created
                </dt>
                <dd className="mt-1 text-xs text-muted-foreground">
                  {formatDateTime(user.created_at)}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card>
          <CardHeader className="border-b border-border">
            <CardTitle>Change password</CardTitle>
            <CardDescription>
              Updating your password revokes all active refresh sessions across
              devices.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {user.is_demo ? (
              <div className="rounded-md border border-border bg-background p-4 text-xs leading-relaxed text-muted-foreground">
                Password updates and credential changes are disabled for
                synthetic demo accounts. Switch roles or reset your workspace
                from the Demo Environment toolbar above.
              </div>
            ) : (
              <>
            {passwordError && (
              <div
                role="alert"
                className="mb-4 rounded-md border border-danger/30 bg-danger-subtle p-3 text-xs text-danger"
              >
                {passwordError}
              </div>
            )}

            {passwordSuccess && (
              <div
                role="status"
                className="mb-4 flex flex-col gap-2.5 rounded-md border border-success/30 bg-success-subtle p-3.5 text-xs text-foreground"
              >
                <p className="font-medium text-success">{passwordSuccess}</p>
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={logoutStatus === "signing_out"}
                    onClick={() => void logout()}
                  >
                    {logoutStatus === "signing_out"
                      ? "Signing out..."
                      : "Sign in with new password"}
                  </Button>
                </div>
              </div>
            )}

            <form
              onSubmit={handleChangePassword}
              noValidate
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="current-password">Current password</Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Min. 10 chars with letter and number"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <PasswordStrengthMeter password={newPassword} />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="confirm-new-password">
                  Confirm new password
                </Label>
                <Input
                  id="confirm-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                />
              </div>

              <Button
                type="submit"
                disabled={changingPassword}
                className="w-full sm:w-auto"
              >
                {changingPassword ? "Updating password..." : "Update password"}
              </Button>
            </form>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <EvaluationRoleExplorer variant="full" />

      {/* Recent Login History */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b border-border">
          <div>
            <CardTitle>Recent sign-in history</CardTitle>
            <CardDescription>
              Audit log of successful and failed sign-in attempts for your
              account.
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refreshLoginHistory()}
            disabled={historyLoading}
          >
            <RefreshCw className="size-4" strokeWidth={1.5} />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {historyError && (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/30 bg-danger-subtle p-3 text-xs text-danger"
            >
              <span>{historyError}</span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void refreshLoginHistory()}
              >
                Retry
              </Button>
            </div>
          )}

          {historyLoading ? (
            <div className="flex flex-col gap-2 py-2">
              <div className="h-10 rounded-md bg-neutral-subtle" />
              <div className="h-10 rounded-md bg-neutral-subtle" />
              <div className="h-10 rounded-md bg-neutral-subtle" />
            </div>
          ) : history.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No sign-in history recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                    <th className="py-2.5 pr-4 font-medium">Result</th>
                    <th className="py-2.5 pr-4 font-medium">Email attempted</th>
                    <th className="py-2.5 pr-4 font-medium">IP address</th>
                    <th className="py-2.5 font-medium">User agent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {history.map((item) => (
                    <tr
                      key={item.id}
                      className="transition-colors duration-150 hover:bg-background"
                    >
                      <td className="whitespace-nowrap py-3 pr-4 text-xs text-muted-foreground">
                        {formatDateTime(item.created_at)}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge
                          variant={item.success ? "success" : "destructive"}
                        >
                          {item.success ? "Success" : "Failed"}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs">{item.email_attempted}</td>
                      <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                        {item.ip_address || "—"}
                      </td>
                      <td
                        className="max-w-xs truncate py-3 text-xs text-muted-foreground"
                        title={item.user_agent || undefined}
                      >
                        {item.user_agent || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <PrivacyRightsPanel />
    </div>
  );
}
