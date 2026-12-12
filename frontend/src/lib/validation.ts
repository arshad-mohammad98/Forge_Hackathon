export const MIN_PASSWORD_LENGTH = 10;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too short" | "Weak" | "Fair" | "Good" | "Strong";
  hint: string;
}

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

export function hasLetterAndNumber(password: string): boolean {
  return /[A-Za-z]/.test(password) && /\d/.test(password);
}

/**
 * Evaluate password strength purely in memory for client-side feedback.
 * Passwords must never be logged or persisted.
 */
export function evaluatePasswordStrength(password: string): PasswordStrength {
  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    return {
      score: 0,
      label: "Too short",
      hint: `Minimum ${MIN_PASSWORD_LENGTH} characters with at least one letter and one number.`,
    };
  }
  if (!hasLetterAndNumber(password)) {
    return {
      score: 1,
      label: "Weak",
      hint: "Password must include at least one letter and one number.",
    };
  }

  let checks = 0;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) checks += 1;
  if (/\d/.test(password)) checks += 1;
  if (/[^A-Za-z0-9]/.test(password)) checks += 1;
  if (password.length >= 12) checks += 1;

  if (checks <= 1) {
    return {
      score: 1,
      label: "Weak",
      hint: "Add uppercase letters, numbers, and symbols to strengthen your password.",
    };
  }
  if (checks === 2) {
    return {
      score: 2,
      label: "Fair",
      hint: "Good start — include a symbol or use 12+ characters for stronger protection.",
    };
  }
  if (checks === 3) {
    return {
      score: 3,
      label: "Good",
      hint: "Solid password. Consider 12+ characters for maximum resilience.",
    };
  }
  return {
    score: 4,
    label: "Strong",
    hint: "Strong password meets recommended institutional security standards.",
  };
}

/**
 * Validate optional profile picture selection by MIME type and file size.
 */
export function validateProfileImage(file: File | null): string | null {
  if (!file) return null;
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return "Profile picture must be a PNG, JPG, or WebP image.";
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return "Profile picture must be 2 MB or smaller.";
  }
  return null;
}
