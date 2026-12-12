"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Info, Lock, ShieldCheck } from "lucide-react";

import { SiteShell } from "@/components/layout/site-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { isValidEmail, MIN_PASSWORD_LENGTH } from "@/lib/validation";

interface LoginErrors {
  email?: string;
  password?: string;
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<LoginErrors>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [forgotNotice, setForgotNotice] = useState(false);

  function validate(): LoginErrors {
    const nextErrors: LoginErrors = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      nextErrors.email = "Email address is required.";
    } else if (!isValidEmail(trimmedEmail)) {
      nextErrors.email = "Enter a valid institutional email address.";
    }

    if (!password) {
      nextErrors.password = "Password is required.";
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      nextErrors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    }

    return nextErrors;
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setForgotNotice(false);

    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setStatusMessage(null);
      return;
    }

    setErrors({});
    // Clear password immediately; never persist or log credentials.
    setPassword("");
    setStatusMessage("Prototype: auth coming in P1");
  }

  return (
    <SiteShell>
      <section className="mx-auto flex max-w-6xl justify-center px-4 py-12 sm:px-6 sm:py-20">
        <Card className="w-full max-w-md border-border/90 bg-card/95 shadow-xl">
          <CardHeader className="gap-2 border-b border-border/70 pb-5">
            <div className="flex items-center justify-between">
              <span className="flex size-9 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                <Lock className="size-4" aria-hidden="true" />
              </span>
              <Badge
                variant="outline"
                className="border-primary/35 bg-primary/10 font-mono text-[11px] text-primary"
              >
                UI Prototype
              </Badge>
            </div>
            <CardTitle className="pt-1 text-xl">
              Sign in to CyberShield Campus
            </CardTitle>
            <CardDescription>
              Access your institution&apos;s security reporting and operations
              portal.
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-5">
            {statusMessage && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm text-foreground"
              >
                <ShieldCheck
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-medium text-primary">{statusMessage}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Form validation passed. Backend JWT authentication will be
                    wired in Phase P1.
                  </p>
                </div>
              </div>
            )}

            {forgotNotice && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground"
              >
                <Info
                  className="mt-0.5 size-4 shrink-0 text-warning"
                  aria-hidden="true"
                />
                <p>
                  Prototype: password reset is not connected yet. Self-service
                  account recovery will be implemented in P1.
                </p>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="login-email">Institutional Email</Label>
                <Input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@university.edu"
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
                    onClick={() => {
                      setForgotNotice(true);
                      setStatusMessage(null);
                    }}
                    className="text-xs font-medium text-primary transition-colors hover:text-primary/80 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <Input
                  id="login-password"
                  name="password"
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

              <Button type="submit" size="lg" className="mt-2 w-full font-semibold">
                Sign In
              </Button>
            </form>
          </CardContent>

          <CardFooter className="justify-center border-t border-border/70 py-4 text-xs text-muted-foreground">
            <span>
              Don&apos;t have an account?{" "}
              <Link
                href="/register"
                className="font-medium text-primary hover:underline"
              >
                Register with your institution
              </Link>
            </span>
          </CardFooter>
        </Card>
      </section>
    </SiteShell>
  );
}
