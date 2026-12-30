import { ApiError, isTransientError } from "../api";

export interface ErrorMessageOverrides {
  unauthorized?: string;
  forbidden?: string;
  notFound?: string;
  validation?: string;
  rateLimit?: string;
  serviceUnavailable?: string;
}

/** Map HTTP status codes and transient cold-start errors to calm plain-language messages. */
export function formatApiError(
  error: unknown,
  fallback = "An unexpected error occurred while contacting the server.",
  overrides: ErrorMessageOverrides = {},
): string {
  if (error instanceof ApiError) {
    if (error.isTransient || error.status >= 500 || error.status === 408) {
      return (
        overrides.serviceUnavailable ??
        "The security service is starting up or temporarily unavailable. Please wait a moment and try again."
      );
    }

    switch (error.status) {
      case 401:
        return (
          overrides.unauthorized ??
          "Your session expired. Sign in again to continue."
        );
      case 403:
        return (
          overrides.forbidden ??
          "You do not have permission to perform this action."
        );
      case 404:
        return (
          overrides.notFound ??
          "The requested record could not be found in your institution."
        );
      case 422:
        return (
          overrides.validation ??
          (error.detail || "Please verify the input fields and try again.")
        );
      case 429: {
        if (overrides.rateLimit) {
          return overrides.rateLimit;
        }
        if (error.retryAfterMs && error.retryAfterMs > 0) {
          const waitSec = Math.max(1, Math.ceil(error.retryAfterMs / 1000));
          return `Too many requests right now. Please wait ${waitSec}s and try again.`;
        }
        return "Too many requests right now. Please wait a moment and try again.";
      }
      default:
        return error.detail || fallback;
    }
  }

  if (isTransientError(error)) {
    return (
      overrides.serviceUnavailable ??
      "The security service could not be reached. It may still be starting up; please try again shortly."
    );
  }

  if (error instanceof Error && error.message) {
    const lower = error.message.toLowerCase();
    if (
      lower.includes("<html") ||
      lower.includes("<!doctype") ||
      lower.includes("internal server error")
    ) {
      return fallback;
    }
    return error.message;
  }
  return fallback;
}
