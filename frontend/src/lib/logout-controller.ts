export type LogoutStatus = "idle" | "signing_out" | "error";

export interface LogoutSnapshot {
  status: LogoutStatus;
  error: string | null;
}

export type LogoutOutcome =
  | { outcome: "redirected" }
  | { outcome: "deduplicated" }
  | { outcome: "error"; error: string };

/**
 * Coordinates single-flight sign-out and demo exit across tabs/clicks:
 * - immediately aborts in-flight portal requests and background polling
 * - switches UI synchronously into a masked signing-out state
 * - avoids falsely declaring success if server revocation fails
 */
export class LogoutController {
  private status: LogoutStatus = "idle";
  private error: string | null = null;
  private inFlight: Promise<LogoutOutcome> | null = null;
  private sessionController: AbortController | null = null;

  getSnapshot(): LogoutSnapshot {
    return {
      status: this.status,
      error: this.error,
    };
  }

  getSessionSignal(): AbortSignal {
    if (!this.sessionController || this.sessionController.signal.aborted) {
      this.sessionController = new AbortController();
    }
    return this.sessionController.signal;
  }

  abortActiveRequests(): void {
    if (this.sessionController && !this.sessionController.signal.aborted) {
      this.sessionController.abort();
    }
    this.sessionController = null;
  }

  resetForNewSession(): void {
    this.inFlight = null;
    this.status = "idle";
    this.error = null;
    if (!this.sessionController || this.sessionController.signal.aborted) {
      this.sessionController = new AbortController();
    }
  }

  async execute(params: {
    requestRevoke: () => Promise<void>;
    onCancelReadiness?: () => void;
    onClearClientState: () => void;
    onRedirectHome: () => void;
    onStateChange?: (snapshot: LogoutSnapshot) => void;
  }): Promise<LogoutOutcome> {
    if (this.inFlight) {
      return this.inFlight;
    }

    this.abortActiveRequests();
    params.onCancelReadiness?.();
    this.status = "signing_out";
    this.error = null;
    params.onStateChange?.(this.getSnapshot());

    const run = (async (): Promise<LogoutOutcome> => {
      try {
        await params.requestRevoke();
        params.onClearClientState();
        params.onRedirectHome();
        return { outcome: "redirected" };
      } catch (err) {
        const reason =
          err instanceof Error && err.message ? ` (${err.message})` : "";
        const message =
          `Could not confirm sign-out with the security service${reason}. Retry sign-out, or clear your browser session and return home.`;
        this.status = "error";
        this.error = message;
        params.onStateChange?.(this.getSnapshot());
        return { outcome: "error", error: message };
      } finally {
        this.inFlight = null;
      }
    })();

    this.inFlight = run;
    return run;
  }

  forceLocalClear(params: {
    onCancelReadiness?: () => void;
    onClearClientState: () => void;
    onRedirectHome: () => void;
    onStateChange?: (snapshot: LogoutSnapshot) => void;
  }): void {
    this.inFlight = null;
    this.abortActiveRequests();
    params.onCancelReadiness?.();
    params.onClearClientState();
    this.status = "idle";
    this.error = null;
    params.onStateChange?.(this.getSnapshot());
    params.onRedirectHome();
  }
}
