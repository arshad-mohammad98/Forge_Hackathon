import { ApiError } from "../api";

export interface ErrorMessageOverrides {
  unauthorized?: string;
  forbidden?: string;
  notFound?: string;
  validation?: string;
  rateLimit?: string;
}

/** Map HTTP status codes (401, 403, 404, 422, 429) to calm, plain-language UI messages. */
export function formatApiError(
  error: unknown,
  fallback = "An unexpected error occurred while contacting the server.",
  overrides: ErrorMessageOverrides = {},
): string {
  if (error instanceof ApiError) {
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
      case 429:
        return (
          overrides.rateLimit ??
          "You have reached the hourly limit. Try again later."
        );
      default:
        return error.detail || fallback;
    }
  }

  if (error instanceof Error && error.message) {
    const lower = error.message.toLowerCase();
    if (
      lower.includes("failed to fetch") ||
      lower.includes("networkerror") ||
      lower.includes("load failed") ||
      lower.includes("network request failed")
    ) {
      return fallback;
    }
    return error.message;
  }
  return fallback;
}
