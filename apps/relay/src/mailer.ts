import { randomUUID } from 'node:crypto';
import { connect as netConnect } from 'node:net';
import type { Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import type { TLSSocket } from 'node:tls';
import { MAIL_LOGO_PNG_BASE64 } from './mail-logo';
import { MAIL_LOGO_CID } from './mail-template';

/**
 * Minimal SMTP client for account emails (password reset, invitations,
 * security notices). No dependencies. TLS is mandatory: `smtps://` (implicit
 * TLS, port 465) or `smtp://` with STARTTLS (port 587); the server
 * certificate is always verified. Credentials never reach the logs.
 *
 * SIENA_SMTP_URL=smtps://usuario:contraseña@smtp.proveedor.com:465
 * SIENA_MAIL_FROM="Siena <no-reply@tu-dominio>"
 */
export interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  /** Siena's designed version (src/mail-template.ts); `text` stays for clients without HTML. */
  readonly html?: string;
}

export type SendMail = (mail: Mail) => Promise<void>;

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly implicitTls: boolean;
  readonly user: string;
  readonly pass: string;
  readonly from: string;
  /** Tests only: a plain local server. */
  readonly insecure?: boolean;
}

export function parseSmtpUrl(url: string, from: string): SmtpConfig {
  const u = new URL(url);
  if (u.protocol !== 'smtps:' && u.protocol !== 'smtp:') throw new Error('SIENA_SMTP_URL debe empezar con smtps:// o smtp://');
  if (!u.hostname || !u.username || !u.password) throw new Error('SIENA_SMTP_URL debe incluir usuario, contraseña y servidor');
  if (!/^(.+<)?[^\s@<>]+@[^\s@<>]+>?$/.test(from.trim())) throw new Error('SIENA_MAIL_FROM no es un remitente válido');
  const implicitTls = u.protocol === 'smtps:';
  return { host: u.hostname, port: Number(u.port || (implicitTls ? 465 : 587)), implicitTls, user: decodeURIComponent(u.username), pass: decodeURIComponent(u.password), from: from.trim() };
}

/** RFC 2047 for non-ASCII subjects. */
const encodeHeader = (value: string) => (/^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`);
const address = (from: string) => /<([^>]+)>/.exec(from)?.[1] ?? from;

const base64Body = (s: string) => Buffer.from(s.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n');

function message(cfg: SmtpConfig, mail: Mail): string {
  const headers = [
    `From: ${cfg.from}`,
    `To: ${mail.to}`,
    `Subject: ${encodeHeader(mail.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${address(cfg.from).split('@')[1] ?? 'siena'}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
  ];
  if (!mail.html) return [...headers, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', base64Body(mail.text)].join('\r\n');
  // Plain text first, the designed HTML last (clients show the last part they understand).
  const boundary = `siena-${randomUUID()}`;
  const html = ['Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', base64Body(mail.html)];
  // The logo travels inside the email (multipart/related), referenced by cid: from the HTML.
  const related = `siena-rel-${randomUUID()}`;
  const htmlPart = mail.html.includes(`cid:${MAIL_LOGO_CID}`)
    ? [
        `Content-Type: multipart/related; boundary="${related}"`,
        '',
        `--${related}`,
        ...html,
        `--${related}`,
        'Content-Type: image/png; name="siena.png"',
        'Content-Transfer-Encoding: base64',
        `Content-ID: <${MAIL_LOGO_CID}>`,
        'Content-Disposition: inline; filename="siena.png"',
        '',
        MAIL_LOGO_PNG_BASE64.replace(/.{76}/g, '$&\r\n'),
        `--${related}--`,
      ]
    : html;
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Body(mail.text),
    `--${boundary}`,
    ...htmlPart,
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

class Conversation {
  private buffer = '';
  private waiters: ((line: string) => void)[] = [];
  private failure: Error | null = null;

  constructor(public socket: Socket | TLSSocket) {
    this.attach(socket);
  }

  attach(socket: Socket | TLSSocket): void {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      this.buffer += chunk;
      // A reply ends with a line «NNN text» (a dash after the code means more lines follow).
      let m: RegExpExecArray | null;
      while ((m = /(^|\r\n)(\d{3}) [^\r\n]*\r\n/.exec(this.buffer))) {
        const end = m.index + m[0].length;
        const reply = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end);
        this.waiters.shift()?.(reply);
      }
    });
    socket.on('error', (e) => {
      this.failure = e;
      for (const w of this.waiters.splice(0)) w(`000 ${e.message}\r\n`);
    });
  }

  /** `step` names the command in errors (never its content: AUTH carries the password). */
  async reply(expect: number, step = 'saludo'): Promise<string> {
    if (this.failure) throw this.failure;
    const text = await new Promise<string>((resolve) => this.waiters.push(resolve));
    const last = /(\d{3})[ -]?([^\r\n]*)\r\n$/.exec(text);
    const code = Number(last?.[1] ?? 0);
    // The server's own words («Authentication failed», «sender not valid»…) say what to fix.
    if (Math.floor(code / 100) !== Math.floor(expect / 100)) throw new Error(`SMTP respondió ${code} a ${step}: ${(last?.[2] ?? '').slice(0, 200)}`);
    return text;
  }

  async command(line: string, expect: number, step = line.split(' ')[0]!): Promise<string> {
    const pending = this.reply(expect, step);
    this.socket.write(`${line}\r\n`);
    return pending;
  }
}

export function smtpMailer(cfg: SmtpConfig): SendMail {
  return async (mail) => {
    if (/[\r\n]/.test(mail.to) || /[\r\n]/.test(mail.subject)) throw new Error('Encabezado inválido');
    const socket = await new Promise<Socket | TLSSocket>((resolve, reject) => {
      const s = cfg.implicitTls && !cfg.insecure ? tlsConnect({ host: cfg.host, port: cfg.port, servername: cfg.host }) : netConnect({ host: cfg.host, port: cfg.port });
      s.setTimeout(15_000, () => s.destroy(new Error('SMTP: tiempo de espera agotado')));
      s.once(cfg.implicitTls && !cfg.insecure ? 'secureConnect' : 'connect', () => resolve(s));
      s.once('error', reject);
    });
    const c = new Conversation(socket);
    try {
      await c.reply(220);
      await c.command('EHLO siena', 250);
      if (!cfg.implicitTls && !cfg.insecure) {
        await c.command('STARTTLS', 220);
        const secure = await new Promise<TLSSocket>((resolve, reject) => {
          const t = tlsConnect({ socket, servername: cfg.host }, () => resolve(t));
          t.once('error', reject);
        });
        c.attach(secure);
        await c.command('EHLO siena', 250);
      }
      await c.command(`AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.pass}`, 'utf8').toString('base64')}`, 235);
      await c.command(`MAIL FROM:<${address(cfg.from)}>`, 250);
      await c.command(`RCPT TO:<${mail.to}>`, 250);
      await c.command('DATA', 354);
      // Dot-stuffing: a line starting with «.» is doubled.
      await c.command(`${message(cfg, mail).replace(/\r\n\./g, '\r\n..')}\r\n.`, 250, 'el mensaje');
      await c.command('QUIT', 221).catch(() => undefined);
    } finally {
      c.socket.destroy();
    }
  };
}
