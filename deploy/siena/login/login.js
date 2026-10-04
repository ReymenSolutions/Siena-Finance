/* global document, window, history, PublicKeyCredential */
// Siena web sign-in. The session lives in an HttpOnly cookie set by the server:
// this page never sees or stores it. Links from emails carry their token in the
// URL fragment (#reset=… / #invite=…), which never reaches server logs; it is
// removed from the address bar as soon as it is read.

const API = '/api/auth/v1';
const $ = (selector, root = document) => root.querySelector(selector);

async function post(path, body) {
  // A weak signal or a server restarting must not leave the button spinning forever:
  // after 20 s it gives up and the form says «No se pudo conectar».
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${API}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-siena-request': '1' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    // 502/503/504: the server is restarting (an update) or unreachable.
    if (res.status >= 502 && res.status <= 504) return { ok: false, status: res.status, data: { message: 'El servidor se está actualizando o no responde. Intenta de nuevo en un momento.' } };
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function show(view) {
  for (const form of document.querySelectorAll('form[data-view]')) form.hidden = form.dataset.view !== view;
  const active = $(`form[data-view="${view}"]`);
  const first = active && active.querySelector('input:not([hidden]):not([readonly])');
  if (first) first.focus();
}

function say(form, text, kind = 'error') {
  const box = $('.message', form);
  box.textContent = text;
  box.dataset.kind = kind;
}

async function busy(form, fn) {
  const button = $('button[type="submit"]', form);
  button.disabled = true;
  say(form, '');
  try {
    await fn();
  } catch {
    say(form, 'No se pudo conectar. Revisa tu conexión.');
  } finally {
    button.disabled = false;
  }
}

// --- Show / hide password (the eye button next to each password field).
for (const button of document.querySelectorAll('button.reveal')) {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.getAttribute('aria-controls'));
    const visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(visible));
    button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
    input.focus();
  });
}
// Hidden again before submitting, so the browser's password manager treats it as a password.
for (const form of document.querySelectorAll('form')) {
  form.addEventListener('submit', () => {
    for (const input of form.querySelectorAll('.password input')) input.type = 'password';
    for (const b of form.querySelectorAll('button.reveal')) {
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', 'Mostrar contraseña');
    }
  });
}

// --- Caps Lock warning.
for (const input of document.querySelectorAll('input[type="password"]')) {
  const warn = $('.caps', input.closest('form'));
  const check = (e) => {
    if (warn && e.getModifierState) warn.hidden = !e.getModifierState('CapsLock');
  };
  input.addEventListener('keydown', check);
  input.addEventListener('keyup', check);
  input.addEventListener('blur', () => warn && (warn.hidden = true));
}

// --- Strength meter (a guide; the server enforces the real rules).
function strength(pw) {
  if (pw.length < 12) return pw.length === 0 ? 0 : 1;
  let score = 2;
  if (pw.length >= 16) score++;
  if (/\s/.test(pw) || (/[a-z]/i.test(pw) && /\d/.test(pw) && /[^a-z0-9\s]/i.test(pw))) score++;
  if (new Set(pw).size < 6) score = 1;
  return Math.min(4, score);
}
for (const meter of document.querySelectorAll('meter.strength')) {
  const input = $('.password input', meter.closest('form'));
  input.addEventListener('input', () => (meter.value = strength(input.value)));
}

function checkNewPassword(form) {
  const pw = form.password.value;
  if (pw.length < 12) return 'Usa al menos 12 caracteres.';
  if (pw !== form.confirm.value) return 'Las contraseñas no coinciden.';
  return null;
}

// The app skips its device lock (Face ID…) right after this: you just proved who you are.
function openApp() {
  try {
    sessionStorage.setItem('siena.justSignedIn', String(Date.now()));
  } catch {
    // Without it the app simply asks for the device lock as usual.
  }
  window.location.replace('/');
}

// --- Sign in (with a second step when the account has it).
const login = $('#login');
login.addEventListener('submit', (event) => {
  event.preventDefault();
  busy(login, async () => {
    const codeStep = $('#code-step');
    const body = { email: login.email.value.trim(), password: login.password.value };
    if (!codeStep.hidden) body.code = login.code.value.trim();
    if (!body.email || !body.password) return say(login, 'Escribe tu correo y tu contraseña.');
    const r = await post('/login', body);
    if (r.ok && r.data.ok) {
      login.reset();
      openApp();
      return;
    }
    if (r.ok && r.data.twoFactor) {
      codeStep.hidden = false;
      login.code.value = '';
      login.code.focus();
      say(login, r.data.message || 'Escribe tu código de verificación.', 'info');
      return;
    }
    if (r.status === 401 && !codeStep.hidden && r.data.error === 'invalid_code') {
      login.code.value = '';
      login.code.focus();
    } else if (r.status === 401) {
      codeStep.hidden = true;
      login.password.value = '';
      login.password.focus();
    }
    say(login, r.data.message || 'No se pudo iniciar sesión.');
  });
});

// --- Passkey (Face ID, huella, Windows Hello): on the same screen as the password.
// The server sends a challenge; the device's authenticator signs it after verifying
// the person; the server checks the signature with the stored public key.
const b64urlToBytes = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
};
const bytesToB64url = (buf) => {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
function requestOptions(json) {
  return {
    ...json,
    challenge: b64urlToBytes(json.challenge),
    allowCredentials: (json.allowCredentials || []).map((c) => ({ ...c, id: b64urlToBytes(c.id) })),
  };
}
function assertionJson(cred) {
  const r = cred.response;
  return {
    id: cred.id,
    rawId: bytesToB64url(cred.rawId),
    type: cred.type,
    authenticatorAttachment: cred.authenticatorAttachment || undefined,
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
    response: {
      clientDataJSON: bytesToB64url(r.clientDataJSON),
      authenticatorData: bytesToB64url(r.authenticatorData),
      signature: bytesToB64url(r.signature),
      userHandle: r.userHandle ? bytesToB64url(r.userHandle) : undefined,
    },
  };
}

const passkeyArea = $('#passkey-area');
const passkeyButton = $('#passkey-login');
let conditional = null;

async function passkeySignIn(mode) {
  const start = await post('/passkeys/login/options', {});
  if (!start.ok) {
    if (mode === 'modal') say(login, start.data.message || 'No se pudo iniciar con tu llave de acceso.');
    return;
  }
  const controller = new AbortController();
  if (mode === 'conditional') conditional = controller;
  let cred;
  try {
    cred = await navigator.credentials.get({
      publicKey: requestOptions(start.data.options),
      signal: controller.signal,
      ...(mode === 'conditional' ? { mediation: 'conditional' } : {}),
    });
  } catch (e) {
    // Cancelled or no passkey here: the password stays right there.
    if (mode === 'modal' && e && e.name !== 'AbortError') say(login, 'No se usó ninguna llave de acceso. Puedes entrar con tu contraseña.', 'info');
    return;
  }
  if (!cred) return;
  const r = await post('/passkeys/login/verify', { handle: start.data.handle, response: assertionJson(cred) });
  if (r.ok && r.data.ok) return openApp();
  say(login, r.data.message || 'No pudimos verificar tu llave de acceso. Intenta de nuevo o entra con tu contraseña.');
}

if (window.PublicKeyCredential && navigator.credentials) {
  passkeyArea.hidden = false;
  passkeyButton.addEventListener('click', () => {
    if (conditional) conditional.abort();
    conditional = null;
    const label = passkeyButton.textContent;
    passkeyButton.disabled = true;
    passkeyButton.textContent = 'Verificando…';
    say(login, '');
    passkeySignIn('modal')
      .catch(() => say(login, 'No se pudo conectar. Revisa tu conexión.'))
      .finally(() => {
        passkeyButton.disabled = false;
        passkeyButton.textContent = label;
      });
  });
  // Suggested in the keyboard / autofill when the browser supports it (iPhone, Chrome…).
  if (PublicKeyCredential.isConditionalMediationAvailable) {
    PublicKeyCredential.isConditionalMediationAvailable()
      .then((ok) => ok && !window.location.hash && passkeySignIn('conditional'))
      .catch(() => undefined);
  }
}

// --- Forgot password.
const forgot = $('#forgot');
forgot.addEventListener('submit', (event) => {
  event.preventDefault();
  busy(forgot, async () => {
    const email = forgot.email.value.trim();
    if (!email) return say(forgot, 'Escribe tu correo.');
    const r = await post('/password/forgot', { email });
    if (!r.ok) return say(forgot, r.data.message || 'No se pudo enviar. Intenta más tarde.');
    showSent(email);
  });
});

// The confirmation replaces the form (and closes the keyboard, which would hide it).
const sent = $('.sent', forgot);
const resend = $('.resend', sent);
let resendTimer = null;
function showSent(email) {
  forgot.email.blur();
  $('.sent-email', sent).textContent = email;
  $('.fields', forgot).hidden = true;
  sent.hidden = false;
  // A new link can be asked for after a minute (the server also limits them).
  let wait = 60;
  resend.disabled = true;
  resend.textContent = `Reenviar enlace (${wait} s)`;
  clearInterval(resendTimer);
  resendTimer = setInterval(() => {
    wait -= 1;
    if (wait > 0) return void (resend.textContent = `Reenviar enlace (${wait} s)`);
    clearInterval(resendTimer);
    resend.disabled = false;
    resend.textContent = 'Reenviar enlace';
  }, 1000);
}
function hideSent() {
  clearInterval(resendTimer);
  sent.hidden = true;
  $('.fields', forgot).hidden = false;
  say(forgot, '');
}
resend.addEventListener('click', async () => {
  resend.disabled = true;
  resend.textContent = 'Enviando…';
  const r = await post('/password/forgot', { email: forgot.email.value.trim() }).catch(() => ({ ok: false, data: {} }));
  if (r.ok) return showSent(forgot.email.value.trim());
  hideSent();
  say(forgot, r.data.message || 'No se pudo enviar. Intenta más tarde.');
});
$('.other', sent).addEventListener('click', () => {
  hideSent();
  forgot.email.value = '';
  forgot.email.focus();
});

// --- Ask for an account.
const request = $('#request');
request.addEventListener('submit', (event) => {
  event.preventDefault();
  busy(request, async () => {
    const name = request.name.value.trim();
    const email = request.email.value.trim();
    if (!name || !email) return say(request, 'Escribe tu nombre y tu correo.');
    const r = await post('/access-requests', { name, email, message: request.message.value.trim() || undefined });
    if (!r.ok) return say(request, r.data.message || 'No se pudo enviar. Intenta más tarde.');
    request.reset();
    showRequested(email, r.data.auto === true);
  });
});

// The confirmation replaces the form: it went through, no need to send it again.
const requested = $('.sent', request);
function showRequested(email, auto) {
  document.activeElement?.blur();
  say(request, '');
  // Approved by itself: the invitation is already in their inbox.
  $('h2', requested).textContent = auto ? 'Revisa tu correo' : 'Acceso solicitado';
  $('.requested-text', requested).textContent = auto ? 'Te enviamos una invitación a ' : 'Le avisamos a quien administra este servidor. Si te da acceso, te llegará a ';
  $('.requested-after', requested).textContent = auto ? ' para crear tu contraseña. Vale 7 días.' : ' una invitación para crear tu contraseña.';
  $('.requested-hint', requested).textContent = auto ? '¿No te llega en unos minutos? Revisa el spam.' : 'No necesitas volver a enviarla. Si pasan unos días sin respuesta, puedes solicitarlo de nuevo.';
  $('.sent-email', requested).textContent = email;
  $('.fields', request).hidden = true;
  requested.hidden = false;
}
$('.again', requested).addEventListener('click', () => {
  requested.hidden = true;
  $('.fields', request).hidden = false;
  request.name.focus();
});

// --- Create an account: with a group link (token) or open sign-up (no token).
const signup = $('#signup');
let joinToken = '';
signup.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = signup.name.value.trim();
  const email = signup.email.value.trim();
  if (!name || !email) return say(signup, 'Escribe tu nombre y tu correo.');
  const problem = checkNewPassword(signup);
  if (problem) return say(signup, problem);
  busy(signup, async () => {
    const r = await post('/signup', { name, email, password: signup.password.value, ...(joinToken ? { token: joinToken } : {}) });
    if (!r.ok) return say(signup, r.data.message || 'No se pudo crear tu cuenta.');
    // Without mail on the server the account exists already: straight in.
    if (r.status === 201) return openApp();
    document.activeElement?.blur();
    $('.sent-email', signup).textContent = email;
    $('.fields', signup).hidden = true;
    $('.sent', signup).hidden = false;
  });
});

// Open sign-up: «¿No tienes cuenta?» creates one instead of asking for access.
fetch(`${API}/signup-status`, { credentials: 'same-origin', headers: { 'x-siena-request': '1' } })
  .then((r) => (r.ok ? r.json() : null))
  .then((s) => {
    if (!s?.open) return;
    const a = $('#no-account');
    a.href = '#signup';
    a.textContent = '¿No tienes cuenta? Créala aquí';
  })
  .catch(() => undefined);

// --- Reset (from the emailed link).
const reset = $('#reset');
let resetToken = '';
reset.addEventListener('submit', (event) => {
  event.preventDefault();
  const problem = checkNewPassword(reset);
  if (problem) return say(reset, problem);
  busy(reset, async () => {
    const r = await post('/password/reset', { token: resetToken, password: reset.password.value });
    if (r.ok) {
      reset.reset();
      show('login');
      say(login, r.data.message || 'Contraseña actualizada. Ya puedes entrar.', 'info');
      return;
    }
    say(reset, r.data.message || 'No se pudo guardar.');
  });
});

// --- Invitation.
const invite = $('#invite');
let inviteToken = '';
invite.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!invite.name.value.trim()) return say(invite, 'Escribe tu nombre.');
  const problem = checkNewPassword(invite);
  if (problem) return say(invite, problem);
  busy(invite, async () => {
    const r = await post('/invites/accept', { token: inviteToken, name: invite.name.value.trim(), password: invite.password.value });
    if (r.ok) {
      invite.reset();
      openApp();
      return;
    }
    say(invite, r.data.message || 'No se pudo crear tu cuenta.');
  });
});

// --- Routing by fragment.
async function route() {
  const hash = window.location.hash.slice(1);
  // A group link (#join=…): check it is still open, then the sign-up form.
  const join = /^join=(sgi_[A-Za-z0-9_-]{43})$/.exec(hash);
  if (join) {
    history.replaceState(null, '', window.location.pathname);
    joinToken = join[1];
    show('signup');
    const r = await post('/join/check', { token: joinToken }).catch(() => ({ ok: false, data: {} }));
    if (r.ok) {
      $('#signup-lead').textContent = `Te invitaron a probar Siena. Crea tu cuenta: tus datos serán solo tuyos y nadie más en el servidor puede verlos.${r.data.remaining <= 10 ? ` Quedan ${r.data.remaining} lugares.` : ''}`;
    } else {
      joinToken = '';
      show('login');
      say(login, r.data.message || 'Este enlace ya no está activo.');
    }
    return;
  }
  // The confirmation link from the email (#verify=…): the account is created and opens.
  const verify = /^verify=(ssu_[A-Za-z0-9_-]{43})$/.exec(hash);
  if (verify) {
    history.replaceState(null, '', window.location.pathname);
    show('login');
    say(login, 'Confirmando tu cuenta…', 'info');
    const r = await post('/signup/verify', { token: verify[1] }).catch(() => ({ ok: false, data: {} }));
    if (r.ok) return openApp();
    say(login, r.data.message || 'Este enlace ya no es válido. Vuelve a crear tu cuenta.');
    return;
  }
  const token = /^(reset|invite)=((?:spr|sui)_[A-Za-z0-9_-]{43})$/.exec(hash);
  if (token) {
    // Out of the address bar and history at once.
    history.replaceState(null, '', window.location.pathname);
    if (token[1] === 'reset') {
      resetToken = token[2];
      show('reset');
      const r = await post('/password/reset/check', { token: resetToken }).catch(() => ({ ok: false, data: {} }));
      if (r.ok) {
        $('#reset-lead').textContent = `Crea una contraseña nueva para ${r.data.email}.`;
      } else {
        show('forgot');
        say(forgot, r.data.message || 'El enlace ya no es válido. Pide uno nuevo.');
      }
    } else {
      inviteToken = token[2];
      show('invite');
      const r = await post('/invites/check', { token: inviteToken }).catch(() => ({ ok: false, data: {} }));
      if (r.ok) {
        invite.email.value = r.data.email;
        invite.name.focus();
      } else {
        show('login');
        say(login, r.data.message || 'La invitación ya no es válida. Pide una nueva.');
      }
    }
    return;
  }
  show(hash === 'forgot' || hash === 'request' || hash === 'signup' ? hash : 'login');
}
window.addEventListener('hashchange', () => void route());
void route();
