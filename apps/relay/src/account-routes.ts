import { opLog } from './logs';
import { z } from 'zod';
import {
  emailField,
  hashRecoveryCode,
  loginField,
  newRecoveryCodes,
  newTotpSecret,
  openSecret,
  PASSWORD_MAX,
  passwordProblem,
  pwnedPassword,
  sealSecret,
  totpUri,
  verifyTotp,
} from './accounts';
import { grantByAdmin, revokeAll } from './billing';
import type { MailContent } from './mail-template';
import { renderMail } from './mail-template';
import type { SendMail } from './mailer';
import type { RateLimiter } from './rate-limit';
import { hashSecret, newId, newSecret } from './security';
import type { DeviceRow, RelayStore, UserRole, UserRow } from './store';
import { DUMMY_HASH, hashPassword, verifyPassword } from './web-auth';

/**
 * Accounts: sign-in per user, lockout, two-step verification, password
 * reset, invitations and user management (docs/security.md §2).
 *
 * Nothing here reveals whether an account exists: wrong email, wrong
 * password, disabled or locked accounts all get the same answer after the
 * same amount of work, and «forgot password» always answers the same.
 */

export const ACCOUNT_POLICY = {
  /** Wrong passwords (or codes) on one account before it locks. */
  failuresBeforeLock: 5,
  /** Lock time doubles with each further lock, up to 24 h. */
  lockMs: 15 * 60_000,
  maxLockMs: 24 * 3_600_000,
  resetTtlMs: 30 * 60_000,
  inviteTtlMs: 7 * 86_400_000,
  /** Reset requests per email and per IP, per hour. */
  resetPerEmailHour: 3,
  resetPerIpHour: 10,
  /** «Solicitar acceso»: per IP per hour, and at most this many waiting for an admin. */
  accessRequestsPerIpHour: 3,
  maxPendingAccessRequests: 20,
  /** A request nobody answered in this long stops showing. */
  accessRequestTtlMs: 30 * 86_400_000,
  /** Sign-ups (group link or open): per IP per hour, and how long the confirmation link lasts. */
  signupsPerIpHour: 5,
  signupTtlMs: 24 * 3_600_000,
};

/** Where the server keeps whether anyone can create an account, and their AI uses a month. */
export const SIGNUP_OPEN = 'signup.open';
export const SIGNUP_AI_QUOTA = 'signup.aiQuota';
/** Whether invitations and admin reset links go out by email by themselves ('1') or the admin shares them. */
export const INVITES_BY_MAIL = 'mail.invites';
/** «Aprobar solicitudes solas»: each access request gets its invitation by email at once (needs INVITES_BY_MAIL). */
export const AUTO_APPROVE = 'access.autoApprove';

export const ACCESS_REQUEST_ANSWER = 'Listo. Le avisamos a quien administra este Siena; si te da acceso, te llegará una invitación (por correo o por el medio que acuerden).';

export class AccountError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface AccountDeps {
  readonly store: RelayStore;
  readonly limiter: RateLimiter;
  readonly now: () => Date;
  readonly publicOrigin: string | undefined;
  readonly sendMail: SendMail | undefined;
  /** Encrypts TOTP seeds; without it, two-step verification cannot be turned on. */
  readonly secretKey: Buffer | null;
  /** Check new passwords against Have I Been Pwned (k-anonymity). */
  readonly breachCheck: boolean;
  readonly fetchImpl?: typeof fetch;
}

const GENERIC_LOGIN = 'Correo o contraseña incorrectos.';
const credentials = z.object({
  email: loginField,
  password: z.string().min(1).max(PASSWORD_MAX),
  code: z.string().trim().max(20).optional(),
});
export type Credentials = z.output<typeof credentials>;
export const parseCredentials = (body: unknown): Credentials => {
  const r = credentials.safeParse(body);
  if (!r.success) throw new AccountError(400, 'invalid_payload', 'Escribe tu correo y tu contraseña');
  return r.data;
};

export const publicUser = (u: UserRow) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  legacy: u.legacy === 1,
  twoFactor: !!u.totp_enabled_at,
  createdAt: u.created_at,
  lastLoginAt: u.last_login_at,
  disabled: !!u.disabled_at,
  tourDone: !!u.tour_done_at,
  aiCloud: u.ai_cloud !== 0,
  joinedVia: u.joined_via ?? null,
});

export function createAccounts(deps: AccountDeps) {
  const { store, limiter, now } = deps;
  let verifying = 0;

  const mail = (to: string, subject: string, content: MailContent) => {
    if (!deps.sendMail || !/@/.test(to)) return;
    // Best effort, never blocks nor changes the answer; the log says whether it went out (address masked).
    const who = to.replace(/^(.).*(@.*)$/, '$1***$2');
    const { text, html } = renderMail(content, deps.publicOrigin);
    void deps
      .sendMail({ to, subject, text, html })
      .then(
        () => void process.stdout.write(`Correo enviado a ${who}: «${subject}»\n`),
        (e: unknown) => {
          console.warn(`No se pudo enviar el correo a ${who} («${subject}»): ${e instanceof Error ? e.message : String(e)}`);
          opLog({ category: 'AUTOMATION', severity: 'ERROR', event: 'mail.failed', message: `Correo «${subject}»: ${e instanceof Error ? e.message : String(e)}` });
        },
      );
  };
  /** «Enviar invitaciones por correo» (Administración): off, the admin shares each link by hand. */
  const autoInvites = () => !!deps.sendMail && store.setting(INVITES_BY_MAIL) === '1';
  const autoApprove = () => autoInvites() && store.setting(AUTO_APPROVE) === '1';
  const link = (fragment: string) => `${deps.publicOrigin ?? ''}/login/#${fragment}`;

  async function checkNewPassword(password: string, ctx: { email?: string | null; name?: string | null }): Promise<void> {
    const problem = passwordProblem(password, ctx);
    if (problem) throw new AccountError(400, 'weak_password', problem);
    if (deps.breachCheck && (await pwnedPassword(password, deps.fetchImpl))) {
      throw new AccountError(400, 'weak_password', 'Esa contraseña aparece en filtraciones de datos conocidas. Elige otra.');
    }
  }

  /** scrypt with a concurrency cap: a burst of logins cannot exhaust the server's memory. */
  async function slowVerify(password: string, hash: string): Promise<boolean> {
    if (verifying >= 4) throw new AccountError(429, 'rate_limited', 'Demasiados intentos. Intenta en unos segundos.');
    verifying++;
    try {
      return await verifyPassword(password, hash);
    } finally {
      verifying--;
    }
  }

  function lockFor(user: UserRow, at: string): void {
    // 5 failures → 15 min; each further 5 → double, up to 24 h.
    const rounds = Math.floor(user.failed_logins / ACCOUNT_POLICY.failuresBeforeLock);
    const ms = Math.min(ACCOUNT_POLICY.maxLockMs, ACCOUNT_POLICY.lockMs * 2 ** Math.max(0, rounds - 1));
    store.updateUser(user.id, { lockedUntil: new Date(now().getTime() + ms).toISOString() });
    store.audit('ACCOUNT_LOCKED', at, { userId: user.id });
    mail(user.email, 'Siena: bloqueamos tu cuenta por intentos fallidos', {
      title: 'Bloqueamos tu cuenta un momento',
      paragraphs: [
        `Hola ${user.name}: hubo varios intentos fallidos de entrar a tu cuenta, así que la bloqueamos ${Math.round(ms / 60_000)} minutos para protegerla.`,
        'Si fuiste tú, espera y vuelve a intentar, o restablece tu contraseña.',
      ],
      button: { label: 'Restablecer contraseña', url: link('forgot') },
      notes: ['Si no fuiste tú, tu contraseña sigue a salvo. Te recomendamos activar la verificación en dos pasos en Mi cuenta.'],
    });
  }

  /**
   * Email + password (+ second step when enabled). Returns the user, or
   * `{ needsCode: true }` when the password is right and a code is missing.
   */
  async function authenticate(c: Credentials, at: string): Promise<UserRow | { needsCode: true }> {
    const user = store.userByEmail(c.email);
    const locked = !!user?.locked_until && user.locked_until > at;
    // Same scrypt work for unknown, disabled and locked accounts: timing reveals nothing.
    const ok = await slowVerify(c.password, user && !user.disabled_at && !locked ? user.password_hash : DUMMY_HASH);
    if (!user || user.disabled_at || locked || !ok) {
      if (user && !user.disabled_at && !locked) {
        store.audit('LOGIN_FAILED', at, { userId: user.id });
        const failures = store.recordLoginFailure(user.id);
        if (failures % ACCOUNT_POLICY.failuresBeforeLock === 0) lockFor(store.user(user.id)!, at);
      } else {
        store.audit('LOGIN_FAILED', at);
      }
      throw new AccountError(401, 'unauthorized', GENERIC_LOGIN);
    }
    if (user.totp_enabled_at) {
      if (!c.code) return { needsCode: true };
      if (!secondStep(user, c.code)) {
        store.audit('LOGIN_FAILED', at, { userId: user.id });
        const failures = store.recordLoginFailure(user.id);
        if (failures % ACCOUNT_POLICY.failuresBeforeLock === 0) lockFor(store.user(user.id)!, at);
        throw new AccountError(401, 'invalid_code', 'El código no es correcto o ya se usó.');
      }
    }
    store.updateUser(user.id, { failedLogins: 0, lockedUntil: null, lastLoginAt: at });
    return store.user(user.id)!;
  }

  /** A 6-digit code from the authenticator app (each works once), or a recovery code (consumed). */
  function secondStep(user: UserRow, code: string): boolean {
    const digits = code.replace(/\s/g, '');
    if (/^\d{6}$/.test(digits) && user.totp_secret && deps.secretKey) {
      const step = verifyTotp(openSecret(user.totp_secret, deps.secretKey), digits, now(), user.totp_last_step);
      if (step === null) return false;
      store.updateUser(user.id, { totpLastStep: step });
      return true;
    }
    const codes = JSON.parse(user.recovery_codes ?? '[]') as string[];
    const h = hashRecoveryCode(code);
    if (!codes.includes(h)) return false;
    store.updateUser(user.id, { recoveryCodes: JSON.stringify(codes.filter((x) => x !== h)) });
    mail(user.email, 'Siena: usaste un código de recuperación', {
      title: 'Usaste un código de recuperación',
      paragraphs: [`Hola ${user.name}: entraste a tu cuenta con uno de tus códigos de recuperación. Te quedan ${codes.length - 1}.`],
      notes: ['Si no fuiste tú, cambia tu contraseña de inmediato desde Mi cuenta.'],
    });
    return true;
  }

  function noticeNewSession(user: UserRow, label: string, previous: readonly DeviceRow[]): void {
    if (previous.some((d) => (d.label ?? d.name) === label)) return;
    mail(user.email, 'Siena: nuevo inicio de sesión', {
      title: 'Nuevo inicio de sesión',
      paragraphs: [`Hola ${user.name}: alguien entró a tu cuenta desde ${label} el ${now().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })}.`, 'Si fuiste tú, no tienes que hacer nada.'],
      notes: ['Si no fuiste tú, cambia tu contraseña y cierra las sesiones que no reconozcas en Configuración → Sesiones activas.'],
    });
  }

  // --- Flows used by the HTTP layer.

  async function setPassword(user: UserRow, password: string, at: string, keepDeviceId: string | null): Promise<void> {
    await checkNewPassword(password, { email: user.email, name: user.name });
    store.updateUser(user.id, { passwordHash: await hashPassword(password), passwordChangedAt: at, failedLogins: 0, lockedUntil: null });
    // Every other session and phone must sign in again.
    store.revokeUserDevices(user.id, at, keepDeviceId);
  }

  async function changePassword(user: UserRow, body: unknown, at: string, deviceId: string): Promise<void> {
    const b = z.object({ current: z.string().min(1).max(PASSWORD_MAX), next: z.string().min(1).max(PASSWORD_MAX) }).safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', 'Escribe tu contraseña actual y la nueva');
    if (!limiter.allow(`pwchange:${user.id}`, 5, 15 * 60_000)) throw new AccountError(429, 'rate_limited', 'Demasiados intentos. Intenta más tarde.');
    if (!(await slowVerify(b.data.current, user.password_hash))) throw new AccountError(401, 'unauthorized', 'Tu contraseña actual no es correcta.');
    if (b.data.current === b.data.next) throw new AccountError(400, 'weak_password', 'La nueva contraseña debe ser distinta de la actual.');
    await setPassword(user, b.data.next, at, deviceId);
    store.audit('PASSWORD_CHANGED', at, { deviceId, userId: user.id });
    mail(user.email, 'Siena: cambiaste tu contraseña', {
      title: 'Tu contraseña cambió',
      paragraphs: [`Hola ${user.name}: la contraseña de tu cuenta cambió y cerramos tus demás sesiones.`],
      button: { label: 'No fui yo: restablecerla', url: link('forgot') },
      notes: ['Si fuiste tú, no tienes que hacer nada.'],
    });
  }

  /** Always the same answer; the email only goes out if the account exists and is active. */
  function forgot(body: unknown, ip: string, at: string): void {
    const b = z.object({ email: loginField }).safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', 'Escribe tu correo');
    if (!limiter.allow(`forgot-ip:${ip}`, ACCOUNT_POLICY.resetPerIpHour, 3_600_000)) throw new AccountError(429, 'rate_limited', 'Demasiadas solicitudes. Intenta más tarde.');
    if (!limiter.allow(`forgot:${b.data.email}`, ACCOUNT_POLICY.resetPerEmailHour, 3_600_000)) return;
    const user = store.userByEmail(b.data.email);
    if (!user || user.disabled_at || !deps.sendMail) return;
    const token = newSecret('spr');
    store.insertUserToken({ tokenHash: hashSecret(token), kind: 'RESET', userId: user.id, at, expiresAt: new Date(now().getTime() + ACCOUNT_POLICY.resetTtlMs).toISOString() });
    store.audit('PASSWORD_RESET_REQUESTED', at, { userId: user.id });
    mail(user.email, 'Siena: restablece tu contraseña', {
      title: 'Crea una contraseña nueva',
      paragraphs: [`Hola ${user.name}: recibimos una solicitud para restablecer la contraseña de tu cuenta de Siena.`],
      button: { label: 'Crear contraseña nueva', url: link(`reset=${token}`) },
      notes: ['El enlace vale 30 minutos y funciona una sola vez.', 'Si no lo pediste, ignora este correo: tu contraseña no cambia.'],
    });
  }

  const tokenField = z.string().regex(/^(spr|sui)_[A-Za-z0-9_-]{43}$/);

  function checkReset(body: unknown, at: string): { email: string } {
    const b = z.object({ token: tokenField }).safeParse(body);
    const row = b.success ? store.userToken(hashSecret(b.data.token), 'RESET', at) : undefined;
    const user = row?.user_id ? store.user(row.user_id) : undefined;
    if (!row || !user || user.disabled_at) throw new AccountError(400, 'invalid_link', 'El enlace ya no es válido. Pide uno nuevo.');
    return { email: maskEmail(user.email) };
  }

  async function reset(body: unknown, at: string): Promise<void> {
    const b = z.object({ token: tokenField, password: z.string().min(1).max(PASSWORD_MAX) }).safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', 'Datos inválidos');
    const hash = hashSecret(b.data.token);
    const row = store.userToken(hash, 'RESET', at);
    const user = row?.user_id ? store.user(row.user_id) : undefined;
    if (!row || !user || user.disabled_at) throw new AccountError(400, 'invalid_link', 'El enlace ya no es válido. Pide uno nuevo.');
    await checkNewPassword(b.data.password, { email: user.email, name: user.name });
    if (!store.useUserToken(hash, at)) throw new AccountError(400, 'invalid_link', 'El enlace ya no es válido. Pide uno nuevo.');
    await setPassword(user, b.data.password, at, null);
    store.audit('PASSWORD_RESET', at, { userId: user.id });
    mail(user.email, 'Siena: restableciste tu contraseña', {
      title: 'Listo, tu contraseña es nueva',
      paragraphs: [`Hola ${user.name}: tu contraseña cambió y cerramos todas tus sesiones. Ya puedes entrar con la nueva.`],
      button: { label: 'Iniciar sesión', url: link('') },
      notes: ['Si no fuiste tú, avisa de inmediato a quien administra Siena.'],
    });
  }

  // --- Invitations: an admin invites an email; the person chooses name and password.

  /**
   * `requestedBy`: the name someone gave when asking for access (the login page). Their email says the
   * request was approved, without the admin's name: they may be strangers (a public group).
   */
  function invite(admin: UserRow, body: unknown, at: string, requestedBy?: string): { link: string; expiresAt: string; emailed: boolean } {
    const b = z.object({ email: emailField, role: z.enum(['ADMIN', 'MEMBER']).default('MEMBER') }).safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', b.error.issues[0]?.message ?? 'Datos inválidos');
    if (store.userByEmail(b.data.email)) throw new AccountError(409, 'exists', 'Ya existe una cuenta con ese correo.');
    const token = newSecret('sui');
    const expiresAt = new Date(now().getTime() + ACCOUNT_POLICY.inviteTtlMs).toISOString();
    store.insertUserToken({ tokenHash: hashSecret(token), kind: 'INVITE', email: b.data.email, role: b.data.role, createdBy: admin.id, at, expiresAt });
    store.audit('USER_INVITED', at, { userId: admin.id });
    const url = link(`invite=${token}`);
    const emailed = autoInvites();
    if (emailed && requestedBy !== undefined) {
      mail(b.data.email, 'Siena: tu acceso está listo', {
        title: requestedBy ? `¡Bienvenido a Siena, ${requestedBy}!` : '¡Bienvenido a Siena!',
        paragraphs: [
          'Aprobamos tu solicitud de acceso. Ya puedes llevar tus finanzas en Siena: tus cuentas, gastos, presupuestos, metas e inversiones en un solo lugar.',
          'Crea tu cuenta con el botón: eliges tu nombre y tu contraseña.',
        ],
        button: { label: 'Crear mi cuenta', url },
        notes: ['La invitación vale 7 días y funciona una sola vez.', 'Tus datos son solo tuyos: nadie más en el servidor puede verlos, tampoco quien administra Siena.'],
      });
    } else if (emailed) {
      mail(b.data.email, `${admin.name} te invitó a Siena`, {
        title: 'Te invitaron a Siena',
        paragraphs: [
          `${admin.name} te invitó a llevar tus finanzas en Siena: tus cuentas, gastos, presupuestos, metas e inversiones en un solo lugar.`,
          'Crea tu cuenta con el botón: eliges tu nombre y tu contraseña.',
        ],
        button: { label: 'Crear mi cuenta', url },
        notes: ['La invitación vale 7 días y funciona una sola vez.', 'Tus datos son solo tuyos: nadie más en el servidor puede verlos, tampoco quien te invitó.'],
      });
    }
    return { link: url, expiresAt, emailed };
  }

  function checkInvite(body: unknown, at: string): { email: string } {
    const b = z.object({ token: tokenField }).safeParse(body);
    const row = b.success ? store.userToken(hashSecret(b.data.token), 'INVITE', at) : undefined;
    if (!row?.email) throw new AccountError(400, 'invalid_link', 'La invitación ya no es válida. Pide una nueva.');
    return { email: row.email };
  }

  async function acceptInvite(body: unknown, at: string): Promise<UserRow> {
    const b = z.object({ token: tokenField, name: z.string().trim().min(1).max(60), password: z.string().min(1).max(PASSWORD_MAX) }).safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', 'Escribe tu nombre y una contraseña');
    const hash = hashSecret(b.data.token);
    const row = store.userToken(hash, 'INVITE', at);
    if (!row?.email || store.userByEmail(row.email)) throw new AccountError(400, 'invalid_link', 'La invitación ya no es válida. Pide una nueva.');
    await checkNewPassword(b.data.password, { email: row.email, name: b.data.name });
    const passwordHash = await hashPassword(b.data.password);
    if (!store.useUserToken(hash, at)) throw new AccountError(400, 'invalid_link', 'La invitación ya no es válida. Pide una nueva.');
    const id = newId();
    store.insertUser({ id, email: row.email, name: b.data.name, passwordHash, role: row.role ?? 'MEMBER', personalSpace: id, at });
    store.updateUser(id, { lastLoginAt: at });
    store.audit('USER_CREATED', at, { userId: id });
    return store.user(id)!;
  }

  // --- Sign-up without an admin: a group link (with a cap) or open sign-up. The email is confirmed
  // with a link when the server sends mail; without mail the account is created right away.

  const groupTokenField = z.string().regex(/^sgi_[A-Za-z0-9_-]{43}$/);
  const signupTokenField = z.string().regex(/^ssu_[A-Za-z0-9_-]{43}$/);

  function openSignup(): { open: boolean; aiQuota: number | null } {
    const raw = store.setting(SIGNUP_AI_QUOTA);
    return { open: store.setting(SIGNUP_OPEN) === '1', aiQuota: raw === null ? null : Number(raw) };
  }

  /** A group link that can still create accounts, or why not. */
  function usableGroup(token: string, at: string) {
    const g = store.groupInvite(token);
    if (!g || g.disabled_at) throw new AccountError(400, 'invalid_link', 'Este enlace ya no está activo. Pide uno nuevo a quien te lo compartió.');
    if (g.expires_at <= at) throw new AccountError(410, 'expired', 'Este enlace ya venció. Pide uno nuevo a quien te lo compartió.');
    if (g.uses >= g.max_uses) throw new AccountError(409, 'full', 'Este enlace ya llegó a su cupo de cuentas. Pide uno nuevo a quien te lo compartió.');
    return g;
  }

  function checkGroup(body: unknown, at: string): { remaining: number; expiresAt: string } {
    const b = z.object({ token: groupTokenField }).safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_link', 'Este enlace no es válido.');
    const g = usableGroup(b.data.token, at);
    return { remaining: g.max_uses - g.uses, expiresAt: g.expires_at };
  }

  function createJoinedUser(p: { email: string; name: string; passwordHash: string; source: 'GROUP' | 'OPEN'; groupToken: string | null }, at: string): UserRow {
    if (store.userByEmail(p.email)) throw new AccountError(409, 'exists', 'Ya existe una cuenta con ese correo. Entra con tu contraseña o usa «¿Olvidaste tu contraseña?».');
    let aiQuota: number | null = null;
    if (p.source === 'GROUP') {
      const g = usableGroup(p.groupToken!, at);
      if (!store.useGroupInvite(g.token, at)) throw new AccountError(409, 'full', 'Este enlace ya llegó a su cupo de cuentas.');
      aiQuota = g.ai_quota;
    } else {
      const o = openSignup();
      if (!o.open) throw new AccountError(403, 'closed', 'El registro está cerrado por ahora.');
      aiQuota = o.aiQuota;
    }
    const id = newId();
    store.insertUser({ id, email: p.email, name: p.name, passwordHash: p.passwordHash, role: 'MEMBER', personalSpace: id, at });
    store.updateUser(id, { lastLoginAt: at, joinedVia: p.source, ...(aiQuota !== null ? { aiQuota } : {}) });
    store.audit('USER_CREATED', at, { userId: id });
    // Each admin hears of it (their notification center): who joined is in Administración.
    for (const admin of admins()) store.audit('SIGNUP_COMPLETED', at, { userId: admin.id });
    return store.user(id)!;
  }

  /**
   * Starts a sign-up. With mail: a confirmation link is sent and nothing exists until it is opened
   * (the answer is the same whether the email already has an account). Without mail: the account now.
   */
  async function signup(body: unknown, ip: string, at: string): Promise<{ verify: true; email: string } | { verify: false; user: UserRow }> {
    const b = z
      .object({ name: z.string().trim().min(1).max(60), email: emailField, password: z.string().min(1).max(PASSWORD_MAX), token: groupTokenField.optional() })
      .safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', b.error.issues[0]?.path[0] === 'email' ? 'Revisa tu correo' : 'Escribe tu nombre, tu correo y una contraseña');
    const source = b.data.token ? 'GROUP' : 'OPEN';
    if (source === 'GROUP') usableGroup(b.data.token!, at);
    else if (!openSignup().open) throw new AccountError(403, 'closed', 'El registro está cerrado por ahora. Puedes solicitar acceso.');
    if (!limiter.allow(`signup-ip:${ip}`, ACCOUNT_POLICY.signupsPerIpHour, 3_600_000)) throw new AccountError(429, 'rate_limited', 'Demasiados intentos. Intenta más tarde.');
    const email = b.data.email.toLowerCase();
    await checkNewPassword(b.data.password, { email, name: b.data.name });
    const passwordHash = await hashPassword(b.data.password);
    const p = { email, name: b.data.name, passwordHash, source, groupToken: b.data.token ?? null } as const;
    if (!deps.sendMail) return { verify: false, user: createJoinedUser(p, at) };
    store.audit('SIGNUP_STARTED', at);
    if (store.userByEmail(email)) {
      // Already has an account: tell the owner of the address, not the person typing.
      mail(email, 'Siena: ya tienes una cuenta', {
        title: 'Ya tienes una cuenta',
        paragraphs: ['Alguien intentó crear una cuenta de Siena con este correo, pero ya tienes una. Entra con tu contraseña o, si no la recuerdas, crea una nueva.'],
        button: { label: 'Restablecer contraseña', url: link('forgot') },
        notes: ['Si no fuiste tú, ignora este correo: tu cuenta no cambió.'],
      });
      return { verify: true, email };
    }
    const token = newSecret('ssu');
    store.insertPendingSignup({ tokenHash: hashSecret(token), ...p, at, expiresAt: new Date(now().getTime() + ACCOUNT_POLICY.signupTtlMs).toISOString() });
    mail(email, 'Confirma tu cuenta de Siena', {
      title: `¡Bienvenido a Siena, ${b.data.name}!`,
      paragraphs: [
        'Solo falta confirmar tu correo para crear tu cuenta. Después podrás registrar tus cuentas, gastos, presupuestos y metas.',
        'Puedes abrirlo en este u otro dispositivo: al confirmar, entras con el correo y la contraseña que elegiste.',
      ],
      button: { label: 'Confirmar mi cuenta', url: link(`verify=${token}`) },
      notes: ['El enlace vale 24 horas.', 'Tus datos son solo tuyos: nadie más en el servidor puede verlos.', 'Si no fuiste tú, ignora este correo y no se creará ninguna cuenta.'],
    });
    return { verify: true, email };
  }

  function verifySignup(body: unknown, at: string): UserRow {
    const b = z.object({ token: signupTokenField }).safeParse(body);
    const hash = b.success ? hashSecret(b.data.token) : '';
    const row = b.success ? store.pendingSignup(hash, at) : undefined;
    if (!row) throw new AccountError(400, 'invalid_link', 'Este enlace ya no es válido. Vuelve a crear tu cuenta.');
    const user = createJoinedUser({ email: row.email, name: row.name, passwordHash: row.password_hash, source: row.source, groupToken: row.group_token }, at);
    store.usePendingSignup(hash, at);
    return user;
  }

  // --- Group links (admins).

  const groupBody = z.object({
    maxUses: z.number().int().min(1, 'Al menos 1 cuenta').max(1000, 'Máximo 1000 cuentas'),
    days: z.number().int().min(1).max(90, 'Máximo 90 días'),
    aiQuota: z.number().int().min(0).max(100_000).nullable().optional(),
    note: z.string().trim().max(80).nullable().optional(),
  });

  const publicGroup = (g: ReturnType<RelayStore['groupInvites']>[number], at: string) => ({
    token: g.token,
    link: link(`join=${g.token}`),
    note: g.note,
    maxUses: g.max_uses,
    uses: g.uses,
    aiQuota: g.ai_quota,
    expiresAt: g.expires_at,
    createdAt: g.created_at,
    active: !g.disabled_at && g.expires_at > at && g.uses < g.max_uses,
    disabled: !!g.disabled_at,
  });

  function createGroupInvite(admin: UserRow, body: unknown, at: string) {
    const b = groupBody.safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', b.error.issues[0]?.message ?? 'Datos inválidos');
    const token = newSecret('sgi');
    store.insertGroupInvite({ token, note: b.data.note || null, maxUses: b.data.maxUses, aiQuota: b.data.aiQuota ?? null, expiresAt: new Date(now().getTime() + b.data.days * 86_400_000).toISOString(), createdBy: admin.id, at });
    store.audit('GROUP_INVITE_CREATED', at, { userId: admin.id });
    return publicGroup(store.groupInvite(token)!, at);
  }

  /** Approves every pending request: each gets its invitation (by mail when the server sends it). */
  function approveAllAccess(admin: UserRow, at: string): { approved: { email: string; link: string; emailed: boolean }[] } {
    const pending = store.pendingAccessRequests(new Date(now().getTime() - ACCOUNT_POLICY.accessRequestTtlMs).toISOString());
    const approved: { email: string; link: string; emailed: boolean }[] = [];
    for (const r of pending) {
      try {
        const a = approveAccess(admin, r.id, at);
        approved.push({ email: a.email, link: a.link, emailed: a.emailed });
      } catch {
        // Already has an account (the request was closed): nothing to send.
      }
    }
    return { approved };
  }

  // --- Two-step verification.

  function totpSetup(user: UserRow): { secret: string; uri: string } {
    if (!deps.secretKey) throw new AccountError(503, 'unavailable', 'Este servidor no tiene configurada la verificación en dos pasos (falta SIENA_SECRET_KEY).');
    if (user.totp_enabled_at) throw new AccountError(409, 'exists', 'Ya tienes activa la verificación en dos pasos.');
    const secret = newTotpSecret();
    // Stored sealed but not enabled until a first code proves the app has it.
    store.updateUser(user.id, { totpSecret: sealSecret(secret, deps.secretKey), totpLastStep: null });
    return { secret, uri: totpUri(secret, user.email) };
  }

  async function totpEnable(user: UserRow, body: unknown, at: string, deviceId: string): Promise<{ recoveryCodes: string[] }> {
    const b = z.object({ code: z.string().trim(), password: z.string().min(1).max(PASSWORD_MAX) }).safeParse(body);
    if (!b.success || !deps.secretKey || !user.totp_secret || user.totp_enabled_at) throw new AccountError(400, 'invalid_payload', 'Primero escanea el código QR.');
    if (!limiter.allow(`totp:${user.id}`, 10, 15 * 60_000)) throw new AccountError(429, 'rate_limited', 'Demasiados intentos. Intenta más tarde.');
    if (!(await slowVerify(b.data.password, user.password_hash))) throw new AccountError(401, 'unauthorized', 'Tu contraseña no es correcta.');
    const step = verifyTotp(openSecret(user.totp_secret, deps.secretKey), b.data.code.replace(/\s/g, ''), now(), null);
    if (step === null) throw new AccountError(400, 'invalid_code', 'El código no coincide. Revisa la hora de tu teléfono y vuelve a intentar.');
    const codes = newRecoveryCodes();
    store.updateUser(user.id, { totpEnabledAt: at, totpLastStep: step, recoveryCodes: JSON.stringify(codes.map(hashRecoveryCode)) });
    store.audit('TOTP_ENABLED', at, { deviceId, userId: user.id });
    mail(user.email, 'Siena: activaste la verificación en dos pasos', {
      title: 'Verificación en dos pasos activada',
      paragraphs: [`Hola ${user.name}: a partir de ahora, además de tu contraseña, Siena te pedirá un código de tu app de autenticación al iniciar sesión.`],
      notes: ['Guarda tus códigos de recuperación en un lugar seguro: sirven si pierdes tu teléfono.'],
    });
    return { recoveryCodes: codes };
  }

  async function totpDisable(user: UserRow, body: unknown, at: string, deviceId: string): Promise<void> {
    const b = z.object({ password: z.string().min(1).max(PASSWORD_MAX), code: z.string().trim().min(1).max(20) }).safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', 'Escribe tu contraseña y un código');
    if (!limiter.allow(`totp:${user.id}`, 10, 15 * 60_000)) throw new AccountError(429, 'rate_limited', 'Demasiados intentos. Intenta más tarde.');
    if (!(await slowVerify(b.data.password, user.password_hash)) || !secondStep(user, b.data.code)) throw new AccountError(401, 'unauthorized', 'La contraseña o el código no son correctos.');
    store.updateUser(user.id, { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: null });
    store.audit('TOTP_DISABLED', at, { deviceId, userId: user.id });
    mail(user.email, 'Siena: desactivaste la verificación en dos pasos', {
      title: 'Verificación en dos pasos desactivada',
      paragraphs: [`Hola ${user.name}: tu cuenta ya no pide un código al iniciar sesión.`],
      notes: ['Si no fuiste tú, cambia tu contraseña y vuelve a activarla en Mi cuenta.'],
    });
  }

  const admins = () => store.users().filter((u) => u.role === 'ADMIN' && !u.disabled_at);

  // --- «Solicitar acceso»: someone without an account asks an admin for one.

  /**
   * Always the same answer, whether the email already has an account, was
   * already invited, or the limit of pending requests was reached: nothing
   * here tells a stranger who uses this server.
   */
  /** True when requests are approved by themselves (the page then says «revisa tu correo»). */
  function requestAccess(body: unknown, ip: string, at: string): boolean {
    const b = z
      .object({ name: z.string().trim().min(1).max(60), email: emailField, message: z.string().trim().max(300).optional() })
      .safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', 'Escribe tu nombre y tu correo');
    if (!limiter.allow(`access-ip:${ip}`, ACCOUNT_POLICY.accessRequestsPerIpHour, 3_600_000)) throw new AccountError(429, 'rate_limited', 'Demasiadas solicitudes. Intenta más tarde.');
    const email = b.data.email.toLowerCase();
    const auto = autoApprove();
    if (store.userByEmail(email) || store.pendingInvites(at).some((i) => i.email === email)) return auto;
    const saved = store.upsertAccessRequest({ id: newId(), email, name: b.data.name, message: b.data.message || null, at }, ACCOUNT_POLICY.maxPendingAccessRequests);
    if (!saved) return auto;
    // Approved by itself: the invitation goes out now, in the name of the first admin.
    const approver = admins()[0];
    if (auto && approver) {
      const pending = store.pendingAccessRequests('').find((r) => r.email === email);
      if (pending) {
        try {
          approveAccess(approver, pending.id, at);
          return true;
        } catch {
          // Could not invite (e.g. the account was just created): falls back to a request for the admin.
        }
      }
    }
    // One alert per admin (their notification center), and an email when the server has mail.
    for (const admin of admins()) {
      store.audit('ACCESS_REQUESTED', at, { userId: admin.id });
      mail(admin.email, 'Siena: alguien pidió acceso', {
        title: 'Alguien pidió acceso',
        paragraphs: [`${b.data.name} (${email}) pidió una cuenta en tu Siena.`, 'Apruébala o recházala en la app: Más → Administración → Solicitudes.'],
        ...(b.data.message ? { quote: b.data.message } : {}),
        button: { label: 'Abrir Siena', url: deps.publicOrigin ?? link('') },
        notes: ['Si no conoces a esta persona, recházala.'],
      });
    }
    return false;
  }

  function approveAccess(admin: UserRow, id: string, at: string): { link: string; expiresAt: string; emailed: boolean; email: string } {
    const request = store.accessRequest(id);
    if (!request || request.status !== 'PENDING') throw new AccountError(404, 'not_found', 'Solicitud no encontrada');
    // Someone created the account meanwhile: nothing to invite.
    if (store.userByEmail(request.email)) {
      store.decideAccessRequest(id, 'REJECTED', admin.id, at);
      throw new AccountError(409, 'exists', 'Ya existe una cuenta con ese correo.');
    }
    const invitation = invite(admin, { email: request.email, role: 'MEMBER' }, at, request.name);
    store.decideAccessRequest(id, 'APPROVED', admin.id, at);
    store.audit('ACCESS_APPROVED', at, { userId: admin.id });
    return { ...invitation, email: request.email };
  }

  function rejectAccess(admin: UserRow, id: string, at: string): void {
    if (!store.decideAccessRequest(id, 'REJECTED', admin.id, at)) throw new AccountError(404, 'not_found', 'Solicitud no encontrada');
    store.audit('ACCESS_REJECTED', at, { userId: admin.id });
  }

  // --- User management (admins).

  function listUsers(at: string) {
    // «Entró»: the last time they used Siena, not only the last sign-in (a session lasts for weeks).
    const seen = store.lastSeenByUser();
    const lastActive = (u: UserRow) => [u.last_login_at, seen.get(u.id)].filter((x): x is string => !!x).sort().pop() ?? null;
    return {
      users: store.users().map((u) => ({ ...publicUser(u), lastActiveAt: lastActive(u) })),
      invites: store.pendingInvites(at).map((i) => ({ email: i.email, role: i.role, expiresAt: i.expires_at, createdAt: i.created_at })),
      requests: store
        .pendingAccessRequests(new Date(now().getTime() - ACCOUNT_POLICY.accessRequestTtlMs).toISOString())
        .map((r) => ({ id: r.id, email: r.email, name: r.name, message: r.message, createdAt: r.created_at })),
      mail: !!deps.sendMail,
    };
  }

  function updateUser(admin: UserRow, id: string, body: unknown, at: string): void {
    const b = z
      .object({
        role: z.enum(['ADMIN', 'MEMBER']).optional(),
        disabled: z.boolean().optional(),
        name: z.string().trim().min(1).max(60).optional(),
        email: emailField.optional(),
        // Siena+ given by an admin (phase 1, no payments): until a day, or with no end (null).
        plan: z.enum(['FREE', 'PLUS']).optional(),
        planUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)').nullable().optional(),
        // AI uses a month just for this account (null: the plan's).
        aiQuota: z.number().int().min(0).max(100_000).nullable().optional(),
        // Block this account's AI (whatever its plan).
        aiBlocked: z.boolean().optional(),
      })
      .safeParse(body);
    if (!b.success) throw new AccountError(400, 'invalid_payload', b.error.issues[0]?.message ?? 'Datos inválidos');
    const target = store.user(id);
    if (!target) throw new AccountError(404, 'not_found', 'Usuario no encontrado');
    // AUTH-001: every rule is checked before anything is written, so a rejected request changes nothing.
    const emailChanged = !!b.data.email && b.data.email !== target.email;
    // A new sign-in email: never one in use.
    if (emailChanged && store.userByEmail(b.data.email!)) throw new AccountError(409, 'exists', 'Ya existe una cuenta con ese correo.');
    const losesAdmin = target.role === 'ADMIN' && (b.data.role === 'MEMBER' || b.data.disabled === true);
    if (losesAdmin && admins().filter((u) => u.id !== target.id).length === 0) throw new AccountError(400, 'last_admin', 'Debe quedar al menos un administrador.');
    if (target.id === admin.id && (b.data.disabled || b.data.role === 'MEMBER')) throw new AccountError(400, 'self', 'No puedes quitarte permisos ni desactivarte a ti mismo.');
    if (b.data.aiBlocked && (b.data.role ?? target.role) === 'ADMIN') throw new AccountError(400, 'admin_ai', 'Un administrador siempre puede usar la IA.');
    // Siena+ is a subscription given by the admin (src/billing.ts); FREE ends every period now.
    if (b.data.plan === 'FREE' && store.activeStripeSubscription(id, at.slice(0, 10))) {
      throw new AccountError(409, 'pays_by_card', 'Esta persona paga Siena+ con tarjeta: cancela su suscripción en Stripe (o que la cancele ella desde Siena+) antes de pasarla al plan gratis.');
    }
    store.atomic(() => {
      if (emailChanged) {
        store.updateUser(id, { email: b.data.email! });
        store.audit('USER_EMAIL_CHANGED', at, { userId: id });
      }
      store.updateUser(id, { ...(b.data.role ? { role: b.data.role as UserRole } : {}), ...(b.data.name ? { name: b.data.name } : {}) });
      // OPS-005: privileged changes name who did them and to whom (pseudonyms), with the role pair but never the name's text.
      if (b.data.role && b.data.role !== target.role) store.audit('USER_ROLE_CHANGED', at, { userId: id, actorId: admin.id, targetId: id, detail: { from: target.role, to: b.data.role } });
      if (b.data.name && b.data.name !== target.name) store.audit('USER_NAME_CHANGED', at, { userId: id, actorId: admin.id, targetId: id });
      if (b.data.plan === 'FREE') revokeAll(store, id, at);
      else if (b.data.plan === 'PLUS' || b.data.planUntil !== undefined) grantByAdmin(store, id, b.data.planUntil ?? null, admin.id, at);
      if (b.data.plan !== undefined || b.data.planUntil !== undefined || b.data.aiQuota !== undefined) {
        if (b.data.aiQuota !== undefined) store.updateUser(id, { aiQuota: b.data.aiQuota });
        store.audit('USER_PLAN_CHANGED', at, { userId: id });
      }
      if (b.data.aiBlocked !== undefined && b.data.aiBlocked !== (target.ai_blocked === 1)) {
        store.updateUser(id, { aiBlocked: b.data.aiBlocked });
        store.audit(b.data.aiBlocked ? 'USER_AI_BLOCKED' : 'USER_AI_UNBLOCKED', at, { userId: id });
      }
      if (b.data.disabled === true && !target.disabled_at) {
        store.updateUser(id, { disabledAt: at });
        store.revokeUserDevices(id, at);
        store.audit('USER_DISABLED', at, { userId: id });
      }
      if (b.data.disabled === false && target.disabled_at) {
        store.updateUser(id, { disabledAt: null, failedLogins: 0, lockedUntil: null });
        store.audit('USER_ENABLED', at, { userId: id });
      }
    });
    // The old address is told only once the change is saved (it may not have been them).
    if (emailChanged) {
      mail(target.email, 'Siena: cambió el correo de tu cuenta', {
        title: 'Cambió el correo de tu cuenta',
        paragraphs: [`Hola ${target.name}: ${admin.name} cambió el correo con el que entras a Siena a ${b.data.email}.`],
        notes: ['Si no lo esperabas, contacta a quien administra Siena.'],
      });
    }
  }

  /** For servers without email: an admin hands the person a reset link. */
  function adminResetLink(admin: UserRow, id: string, at: string): { link: string; expiresAt: string; emailed: boolean } {
    const target = store.user(id);
    if (!target || target.disabled_at) throw new AccountError(404, 'not_found', 'Usuario no encontrado');
    const token = newSecret('spr');
    const expiresAt = new Date(now().getTime() + 24 * 3_600_000).toISOString();
    store.insertUserToken({ tokenHash: hashSecret(token), kind: 'RESET', userId: id, createdBy: admin.id, at, expiresAt });
    // AUTH-004: an administrator's recovery is traceable to who did it and to whom (pseudonyms; no token).
    store.audit('PASSWORD_RESET_REQUESTED', at, { userId: id, actorId: admin.id, targetId: id, detail: { by: 'ADMIN' } });
    const url = link(`reset=${token}`);
    const emailed = autoInvites();
    if (emailed) {
      mail(target.email, 'Siena: restablece tu contraseña', {
        title: 'Crea una contraseña nueva',
        paragraphs: [`Hola ${target.name}: ${admin.name} generó un enlace para que crees una contraseña nueva para tu cuenta de Siena.`],
        button: { label: 'Crear contraseña nueva', url },
        notes: ['El enlace vale 24 horas y funciona una sola vez.'],
      });
    }
    return { link: url, expiresAt, emailed };
  }

  function deleteUser(admin: UserRow, id: string, at: string): void {
    const target = store.user(id);
    if (!target) throw new AccountError(404, 'not_found', 'Usuario no encontrado');
    if (target.id === admin.id) throw new AccountError(400, 'self', 'No puedes eliminar tu propia cuenta desde aquí.');
    if (target.role === 'ADMIN' && admins().filter((u) => u.id !== target.id).length === 0) throw new AccountError(400, 'last_admin', 'Debe quedar al menos un administrador.');
    if (store.activeStripeSubscription(id, at.slice(0, 10))) {
      throw new AccountError(409, 'pays_by_card', 'Esta persona paga Siena+ con tarjeta: cancela primero su suscripción en Stripe para no seguir cobrándole.');
    }
    store.deleteUser(id, at);
    store.audit('USER_DELETED', at, { userId: admin.id, actorId: admin.id, targetId: id, detail: { role: target.role } });
  }

  return {
    authenticate,
    noticeNewSession,
    changePassword,
    forgot,
    checkReset,
    reset,
    invite,
    checkInvite,
    acceptInvite,
    requestAccess,
    approveAccess,
    approveAllAccess,
    openSignup,
    checkGroup,
    signup,
    verifySignup,
    createGroupInvite,
    groupInvites: (at: string) => store.groupInvites().map((g) => publicGroup(g, at)),
    rejectAccess,
    totpSetup,
    totpEnable,
    totpDisable,
    listUsers,
    updateUser,
    adminResetLink,
    deleteUser,
    cancelInvite: (email: string, at: string) => store.cancelInvite(email.toLowerCase(), at),
  };
}

/** «r***@gmail.com» */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return domain ? `${local.slice(0, 1)}***@${domain}` : `${local.slice(0, 1)}***`;
}

export type Accounts = ReturnType<typeof createAccounts>;
