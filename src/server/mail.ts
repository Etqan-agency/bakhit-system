import nodemailer from "nodemailer";
import { env } from "./env";

const transport = nodemailer.createTransport(env.SMTP_URL);

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

type Letter = {
  to: string;
  subject: string;
  heading: string;
  body: string;
  button: string;
  url: string;
  footer: string;
  /** something to type into a terminal, after the footer: from left to right, or the dot of "./" ends up at the wrong end */
  command?: string;
};

export async function sendLetter({ to, subject, heading, body, button, url, footer, command }: Letter) {
  await transport.sendMail({
    from: env.MAIL_FROM,
    to,
    subject,
    text: `${heading}\n\n${body}\n\n${button}: ${url}\n\n${footer}${command ? `\n${command}` : ""}`,
    html: `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#eef3fd;padding:32px 16px;font-family:'IBM Plex Sans Arabic',Tahoma,Arial,sans-serif;color:#060b35">
<table role="presentation" align="center" width="100%" style="max-width:460px;background:#fff;border-radius:16px"><tr><td style="padding:28px;text-align:right">
<h1 style="margin:0 0 10px;font-size:20px">${escapeHtml(heading)}</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.7;color:#4b547c">${escapeHtml(body)}</p>
<a href="${escapeHtml(url)}" style="display:inline-block;background:#126bf9;color:#fff;text-decoration:none;font-weight:600;padding:11px 22px;border-radius:10px">${escapeHtml(button)}</a>
<p style="margin:22px 0 0;font-size:12.5px;line-height:1.7;color:#4b547c">${escapeHtml(footer)}</p>${command ? `\n<p dir="ltr" style="margin:6px 0 0;font:12.5px monospace;color:#4b547c">${escapeHtml(command)}</p>` : ""}
</td></tr></table></body></html>`,
  });
}
