/**
 * Siena's emails: one layout for all of them, as HTML (with the logo, a
 * button and Siena's colors) plus the same content as plain text for clients
 * that do not show HTML. Only fixed copy and values Siena chose (names,
 * links) go in; everything is escaped.
 */

export interface MailContent {
  /** Big title inside the email (the subject is separate). */
  readonly title: string;
  /** Opening paragraphs. */
  readonly paragraphs: readonly string[];
  /** The main action, as a button (and its link written out below it). */
  readonly button?: { readonly label: string; readonly url: string };
  /** Small print under the button: how long the link lasts, what to do if it was not you… */
  readonly notes?: readonly string[];
  /** A highlighted box (e.g. what someone wrote in a comment). */
  readonly quote?: string;
}

/** Content-ID of the logo the mailer attaches to every HTML email. */
export const MAIL_LOGO_CID = 'siena-logo';

const ACCENT = '#A7DF00';
const INK = '#1D2022';
const MUTED = '#5F666B';
const BG = '#F4F2EC';
const CARD = '#FFFFFF';
const BORDER = '#E6E2D8';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderMail(content: MailContent, origin: string | undefined): { text: string; html: string } {
  const site = origin ?? '';
  const text = [
    content.title,
    '',
    ...content.paragraphs.flatMap((p) => [p, '']),
    ...(content.quote ? [`«${content.quote}»`, ''] : []),
    ...(content.button ? [`${content.button.label}:`, content.button.url, ''] : []),
    ...(content.notes ?? []).flatMap((n) => [n, '']),
    '— Siena · Tus finanzas, privadas.',
    ...(site ? [site] : []),
  ].join('\n');

  const p = (s: string, style = `margin:0 0 14px;font-size:16px;line-height:1.5;color:${INK}`) => `<p style="${style}">${escape(s)}</p>`;
  const button = content.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 18px"><tr><td style="border-radius:14px;background:${ACCENT}">
<a href="${escape(content.button.url)}" style="display:inline-block;padding:15px 28px;font-size:16px;font-weight:700;color:${INK};text-decoration:none;border-radius:14px">${escape(content.button.label)}</a>
</td></tr></table>
<p style="margin:0 0 18px;font-size:12px;line-height:1.5;color:${MUTED}">¿No funciona el botón? Copia este enlace en tu navegador:<br><a href="${escape(content.button.url)}" style="color:${MUTED};word-break:break-all">${escape(content.button.url)}</a></p>`
    : '';
  const quote = content.quote
    ? `<div style="margin:4px 0 18px;padding:14px 16px;border-left:4px solid ${ACCENT};background:${BG};border-radius:8px;font-size:15px;line-height:1.5;color:${INK};white-space:pre-wrap">${escape(content.quote)}</div>`
    : '';
  const notes = (content.notes ?? []).map((n) => p(n, `margin:0 0 10px;font-size:13px;line-height:1.5;color:${MUTED}`)).join('');
  // Inside the email (mailer.ts attaches it): no remote image to block, proxy or rewrite (Brevo's tracking domain).
  const logo = `<img src="cid:${MAIL_LOGO_CID}" width="44" height="44" alt="Siena" style="display:block;border:0;border-radius:12px">`;

  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(content.title)}</title></head>
<body style="margin:0;padding:0;background:${BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG}"><tr><td align="center" style="padding:28px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
<tr><td style="padding:0 4px 18px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle">${logo}</td>
<td style="vertical-align:middle;padding-left:12px"><div style="font-size:22px;font-weight:800;color:${INK};letter-spacing:-0.3px">Siena</div><div style="font-size:13px;color:${MUTED}">Tus finanzas, privadas.</div></td>
</tr></table></td></tr>
<tr><td style="background:${CARD};border:1px solid ${BORDER};border-radius:20px;padding:28px 26px">
<div style="height:4px;width:48px;background:${ACCENT};border-radius:4px;margin:0 0 18px"></div>
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:${INK}">${escape(content.title)}</h1>
${content.paragraphs.map((x) => p(x)).join('\n')}
${quote}
${button}
${notes}
</td></tr>
<tr><td style="padding:18px 8px 0;font-size:12px;line-height:1.5;color:${MUTED};text-align:center">
Recibes este correo por tu cuenta de Siena${site ? ` en <a href="${escape(site)}" style="color:${MUTED}">${escape(site.replace(/^https?:\/\//, ''))}</a>` : ''}.<br>Siena nunca te pedirá tu contraseña por correo.
</td></tr>
</table></td></tr></table>
</body></html>`;
  return { text, html };
}
