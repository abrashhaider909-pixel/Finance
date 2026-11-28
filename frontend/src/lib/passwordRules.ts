/** Password rules shared by Signup and Reset Password. */
export const MIN_PASSWORD_LENGTH = 8;

/** The first rule the password breaks, or null when it is acceptable. */
export function passwordError(password: string, confirmPassword: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password !== confirmPassword) return "Passwords do not match.";
  return null;
}
