"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  History,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCircle,
} from "lucide-react";

import { PasswordStrengthMeter } from "@/components/register/form-controls";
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
import { ApiError, apiFetch } from "@/lib/api";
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
  const { user, logout } = useAuth();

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
      const items = await apiFetch<LoginHistoryItem[]>(
        "/api/auth/login-history?limit=20",
      );
      setHistory(items);
    } catch (err) {
      setHistoryError(
        err instanceof ApiError ? err.detail : "Failed to load login history.",
      );
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<LoginHistoryItem[]>("/api/auth/login-history?limit=20")
      .then((items) => {
        if (!cancelled) {
          setHistory(items);
          setHistoryError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setHistoryError(
            err instanceof ApiError
              ? err.detail
              : "Failed to load login history.",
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
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Profile & Security Activity
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Inspect your institutional account details, recent sign-in activity,
          and password controls.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Account Profile Details */}
        <Card className="border-border/80 bg-card/90">
          <CardHeader className="border-b border-border/60">
            <CardTitle className="flex items-center gap-2 text-lg">
              <UserCircle className="size-4 text-primary" />
              Account Details
            </CardTitle>
            <CardDescription>
              Verified identity and role attributes loaded from /api/auth/me.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  Full Name
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {user.full_name}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  Email
                </dt>
                <dd className="mt-1 truncate font-medium text-foreground">
                  {user.email}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  Role
                </dt>
                <dd className="mt-1">
                  <Badge
                    variant="outline"
                    className="border-primary/35 bg-primary/10 font-mono text-xs text-primary"
                  >
                    {user.role}
                  </Badge>
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  Account Status
                </dt>
                <dd className="mt-1">
                  <Badge
                    variant="outline"
                    className="border-success/45 bg-success/10 font-mono text-xs text-success"
                  >
                    {user.status}
                  </Badge>
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  Email Verified
                </dt>
                <dd className="mt-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <ShieldCheck className="size-3.5 text-success" />
                  {user.email_verified ? "Verified" : "Unverified"}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  Phone
                </dt>
                <dd className="mt-1 text-xs font-medium text-foreground">
                  {user.phone || "Not provided"}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  Last Login
                </dt>
                <dd className="mt-1 font-mono text-xs text-muted-foreground">
                  {formatDateTime(user.last_login_at)}
                </dd>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                <dt className="font-mono text-[10px] uppercase text-muted-foreground">
                  Account Created
                </dt>
                <dd className="mt-1 font-mono text-xs text-muted-foreground">
                  {formatDateTime(user.created_at)}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        {/* Change Password */}
        <Card className="border-border/80 bg-card/90">
          <CardHeader className="border-b border-border/60">
            <CardTitle className="flex items-center gap-2 text-lg">
              <KeyRound className="size-4 text-primary" />
              Change Password
            </CardTitle>
            <CardDescription>
              Updating your password revokes all active refresh sessions across
              devices.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            {passwordError && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-lg border border-danger/45 bg-danger/10 p-3 text-xs text-danger"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{passwordError}</span>
              </div>
            )}

            {passwordSuccess && (
              <div
                role="status"
                className="mb-4 flex flex-col gap-2.5 rounded-lg border border-success/45 bg-success/10 p-3.5 text-xs text-foreground"
              >
                <div className="flex items-start gap-2 text-success">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                  <span className="font-medium">{passwordSuccess}</span>
                </div>
                <div className="pl-6">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void logout()}
                    className="h-7 gap-1.5 border-success/45 text-xs"
                  >
                    <LogOut className="size-3" />
                    Sign in with new password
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
                <Label htmlFor="current-password">Current Password</Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="new-password">New Password</Label>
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
                  Confirm New Password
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
                className="w-full font-semibold sm:w-auto"
              >
                {changingPassword ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    Updating Password...
                  </>
                ) : (
                  "Update Password"
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Recent Login History */}
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="flex flex-row items-center justify-between border-b border-border/60">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <History className="size-4 text-primary" />
              Recent Login History
            </CardTitle>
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
            className="gap-1.5"
          >
            <RefreshCw
              className={`size-3.5 ${historyLoading ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        </CardHeader>
        <CardContent className="pt-5">
          {historyError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-danger/45 bg-danger/10 p-3 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{historyError}</span>
            </div>
          )}

          {historyLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-primary" />
              Loading login history...
            </div>
          ) : history.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-6 text-center text-sm text-muted-foreground">
              No login history recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border/80 font-mono text-[11px] uppercase text-muted-foreground">
                    <th className="py-2.5 pr-4">Timestamp</th>
                    <th className="py-2.5 pr-4">Result</th>
                    <th className="py-2.5 pr-4">Email Attempted</th>
                    <th className="py-2.5 pr-4">IP Address</th>
                    <th className="py-2.5">User Agent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {history.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/20">
                      <td className="whitespace-nowrap py-3 pr-4 font-mono text-xs text-muted-foreground">
                        {formatDateTime(item.created_at)}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge
                          variant="outline"
                          className={
                            item.success
                              ? "border-success/45 bg-success/10 font-mono text-[10px] text-success"
                              : "border-danger/45 bg-danger/10 font-mono text-[10px] text-danger"
                          }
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
    </div>
  );
}
