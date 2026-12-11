// Email links that open the user's mail app with a message already addressed and started.

/** Where VIA's users reach support: the Researcher Workbench support desk. */
export const SUPPORT_EMAIL = "workbench-support@verily.com";

/**
 * A mailto: link to `email` with the subject and body filled in. Lines in `body` are joined with
 * CRLF, which mail clients expect in a mailto body (RFC 6068).
 */
export function mailtoHref(email: string, subject: string, body = ""): string {
  const params = [`subject=${encodeURIComponent(subject)}`];
  const normalized = body.replace(/\r?\n/g, "\r\n");
  if (normalized) params.push(`body=${encodeURIComponent(normalized)}`);
  return `mailto:${email}?${params.join("&")}`;
}
