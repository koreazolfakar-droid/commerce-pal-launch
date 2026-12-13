const PROFILE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Light client-side check before saving; the PII gateway still validates server-side. */
export function profileFormProblem(form: { phone: string; email: string }): "" | "email" | "phone" {
  const email = form.email.trim();
  if (email && !PROFILE_EMAIL_PATTERN.test(email)) return "email";
  const phone = form.phone.trim();
  if (phone) {
    const digits = phone.replace(/\D/g, "");
    if (!/^\+?[\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15) return "phone";
  }
  return "";
}
