export function getAllowedLoginEmail(): string {
  return (process.env.ALLOWED_LOGIN_EMAIL || 'cupsdeeps@gmail.com')
    .trim()
    .toLowerCase();
}

export function isAllowedEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === getAllowedLoginEmail();
}
