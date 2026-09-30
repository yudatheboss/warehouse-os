/**
 * Outbound email through the Resend HTTP API, the same way the old system does
 * it: one POST, no SDK.
 *
 * Needs RESEND_API_KEY and MAIL_FROM, an address on Warehouse OS's own domain
 * verified in Resend. Warehouse OS is shared by both companies, so it never
 * borrows either company's domain. Without both, nothing is sent and the app
 * shows the link to copy instead (see People).
 */

const FROM = process.env.MAIL_FROM ?? "";

export function mailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && FROM);
}

export async function sendMail(to: string, subject: string, html: string, text: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !FROM) throw new Error("Email is not set up.");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject, html, text }),
  });
  if (!res.ok) throw new Error(`The email was not sent (${res.status}): ${await res.text()}`);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** The invite or reset email. One job, one button. */
export function passwordEmail(kind: "invite" | "reset", name: string, url: string, expires: string) {
  const lead =
    kind === "invite"
      ? "You have been added to Warehouse OS. Choose a password to sign in."
      : "Use this link to choose a new password for Warehouse OS.";
  const button = kind === "invite" ? "Set your password" : "Choose a new password";
  const subject = kind === "invite" ? "You're invited to Warehouse OS" : "Reset your Warehouse OS password";
  const after =
    kind === "invite"
      ? `The link works once and expires ${expires}.`
      : `The link works once and expires ${expires}. If you did not ask for this, ignore this email.`;

  const text = [`Hi ${name},`, "", lead, url, "", after].join("\n");
  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:480px;color:#1e2124">
      <p>Hi ${escapeHtml(name)},</p>
      <p>${lead}</p>
      <p><a href="${escapeHtml(url)}" style="display:inline-block;background:#2d7a68;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:600">${button}</a></p>
      <p style="color:#5f655f;font-size:13px">${after}</p>
    </div>`;
  return { subject, html, text };
}
