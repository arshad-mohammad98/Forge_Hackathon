"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";

import { SiteShell } from "@/components/layout/site-shell";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiFetch } from "@/lib/api";
import { type UserRole, useAuth } from "@/lib/auth";
import { isValidEmail } from "@/lib/validation";

interface LoginErrors {
  email?: string;
  password?: string;
}

type BannerTone = "danger" | "warning" | "info" | "success";

interface LoginBanner {
  tone: BannerTone;
  title: string;
  message: string;
  canResendVerification?: boolean;
}

function getPostLoginPath(role: UserRole): string {
  if (role === "super_admin") {
    return "/app/users";
  }
  return "/app";
}

function classifyLoginError(err: unknown): LoginBanner {
  if (!(err instanceof ApiError)) {
    return {
      tone: "danger",
      title: "Unable to reach authentication service",
      message:
        err instanceof Error
          ? err.message
          : "Network error while signing in. Confirm the backend server is running.",
    };
  }

  const lower = err.detail.toLowerCase();

  if (err.status === 429) {
    return {
      tone: "warning",
      title: "Too many sign-in attempts",
      message:
        err.detail ||
        "Account sign-in is temporarily rate-limited. Please wait and try again.",
    };
  }

  if (err.status === 403 && lower.includes("verify your email")) {
    return {
      tone: "warning",
      title: "Email verification required",
      message:
        "Please verify your institutional email address before signing in. You can request a fresh verification link below.",
      canResendVerification: true,
    };
  }

  if (
    err.status === 403 &&
    (lower.includes("pending_approval") ||
      lower.includes("administrator approval"))
  ) {
    return {
      tone: "info",
      title: "Account pending approval",
      message:
        "Your email is verified, and your account is currently awaiting administrator approval before sign-in is enabled.",
    };
  }

  if (err.status === 403) {
    return {
      tone: "danger",
      title: "Account suspended or inactive",
      message:
        "This account cannot sign in at this time. Contact your institution's cybersecurity administrator for assistance.",
    };
  }

  if (err.status === 401 || err.status === 422) {
    return {
      tone: "danger",
      title: "Invalid credentials",
      message:
        err.status === 422
          ? err.detail
          : "Invalid email or password. Check your institutional email and try again.",
    };
  }

  return {
    tone: "danger",
    title: "Sign-in failed",
    message: err.detail || "Unexpected error during authentication.",
  };
}

export default function LoginPage() {
  const router = useRouter();
  const { user, isLoading: authLoading, login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<LoginErrors>({});
  const [banner, setBanner] = useState<LoginBanner | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [forgotNotice, setForgotNotice] = useState(false);

  const validate = (): LoginErrors => {
    const next: LoginErrors = {};
    if (!email.trim()) {
      next.email = "Institutional email is required.";
    } else if (!isValidEmail(email)) {
      next.email = "Enter a valid institutional email address.";
    }
    if (!password) {
      next.password = "Password is required.";
    }
    return next;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setForgotNotice(false);
    setResendMessage(null);

    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setBanner(null);
      return;
    }

    setSubmitting(true);
    setBanner(null);
    try {
      const signedInUser = await login(email.trim().toLowerCase(), password);
      setPassword("");
      router.push(getPostLoginPath(signedInUser.role));
    } catch (err) {
      setBanner(classifyLoginError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    const targetEmail = email.trim().toLowerCase();
    if (!isValidEmail(targetEmail)) {
      setErrors((prev) => ({
        ...prev,
        email: "Enter a valid email address first to resend verification.",
      }));
      return;
    }

    setResending(true);
    setResendMessage(null);
    try {
      const res = await apiFetch<{ message: string }>(
        "/api/auth/resend-verification",
        {
          method: "POST",
          body: JSON.stringify({ email: targetEmail }),
          skipAuth: true,
          skipAuthRedirect: true,
        },
      );
      setResendMessage(res.message);
    } catch (err) {
      setResendMessage(
        err instanceof ApiError
          ? err.detail
          : "Could not resend verification email right now.",
      );
    } finally {
      setResending(false);
    }
  };

  const bannerClasses: Record<BannerTone, string> = {
    danger: "border-danger/45 bg-danger/10 text-danger",
    warning: "border-warning/45 bg-warning/10 text-warning",
    info: "border-primary/40 bg-primary/10 text-primary",
    success: "border-success/45 bg-success/10 text-success",
  };

  return (
    <SiteShell>
      <section className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-6 flex flex-col items-center text-center">
          <Badge
            variant="outline"
            className="mb-3 gap-1.5 border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            Verified Institutional Access
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Sign in to CyberShield Campus
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Access your institution&apos;s security reporting and operations portal.
          </p>
        </div>

        {!authLoading && user && (
          <Card className="mb-5 border-primary/35 bg-primary/5">
            <CardContent className="flex flex-col gap-3 pt-5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-foreground">
                    Signed in as {user.full_name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {user.email} · role:{" "}
                    <span className="font-mono text-primary">{user.role}</span>
                  </p>
                </div>
                <Link
                  href={getPostLoginPath(user.role)}
                  className={buttonVariants({ size: "sm" })}
                >
                  Open Portal
                </Link>
              </div>
            </CardContent>
          </Card>
        )}

        <Card className="border-border/80 bg-card/90 shadow-lg shadow-black/20">
          <CardHeader className="border-b border-border/60">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Lock className="size-4 text-primary" aria-hidden="true" />
              Account Login
            </CardTitle>
            <CardDescription>
              Use your verified institutional email and password.
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-5">
            {banner && (
              <div
                role="alert"
                className={`mb-5 flex flex-col gap-2 rounded-lg border p-3.5 text-sm ${bannerClasses[banner.tone]}`}
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold">{banner.title}</p>
                    <p className="mt-0.5 text-xs text-foreground/90">
                      {banner.message}
                    </p>
                  </div>
                </div>

                {banner.canResendVerification && (
                  <div className="pl-6">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={resending}
                      onClick={handleResendVerification}
                      className="h-8 gap-1.5 border-warning/50 bg-background/60 text-xs text-foreground hover:bg-background"
                    >
                      {resending ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Mail className="size-3.5 text-warning" />
                      )}
                      {resending
                        ? "Sending verification email..."
                        : "Resend verification email"}
                    </Button>
                  </div>
                )}

                {resendMessage && (
                  <p className="flex items-start gap-1.5 pl-6 text-xs text-foreground">
                    <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
                    <span>{resendMessage}</span>
                  </p>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="login-email">Institutional Email</Label>
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="student@demo-it.edu"
                  value={email}
                  aria-invalid={Boolean(errors.email)}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errors.email) {
                      setErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                />
                {errors.email && (
                  <p className="text-xs text-danger">{errors.email}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="login-password">Password</Label>
                  <button
                    type="button"
                    onClick={() => setForgotNotice((prev) => !prev)}
                    className="text-xs text-primary transition-colors hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <Input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  aria-invalid={Boolean(errors.password)}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errors.password) {
                      setErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                />
                {errors.password && (
                  <p className="text-xs text-danger">{errors.password}</p>
                )}
              </div>

              {forgotNotice && (
                <div
                  role="note"
                  className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground"
                >
                  Self-service password reset links are not yet enabled in P1.
                  Contact your campus security administrator if you are locked
                  out, or change your password from your Profile page once
                  signed in.
                </div>
              )}

              <Button
                type="submit"
                size="lg"
                disabled={submitting}
                className="mt-1 w-full font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign In"
                )}
              </Button>
            </form>
          </CardContent>

          <CardFooter className="justify-center border-t border-border/60 text-xs text-muted-foreground">
            Need an institutional account?{" "}
            <Link
              href="/register"
              className="ml-1 font-medium text-primary hover:underline"
            >
              Register by role
            </Link>
          </CardFooter>
        </Card>
      </section>
    </SiteShell>
  );
}
