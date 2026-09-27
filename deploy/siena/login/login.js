/* global document, window */
// Siena web login. The session lives in an HttpOnly cookie set by the server:
// this page never sees or stores it.
document.getElementById('login').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const message = document.getElementById('message');
  button.disabled = true;
  message.textContent = '';
  try {
    const res = await fetch('/api/auth/v1/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-siena-request': '1' },
      body: JSON.stringify({ password: form.password.value }),
    });
    if (res.ok) {
      form.reset();
      window.location.replace('/');
      return;
    }
    const body = await res.json().catch(() => ({}));
    message.textContent = body.message || 'No se pudo iniciar sesión.';
  } catch {
    message.textContent = 'No se pudo conectar. Revisa tu conexión.';
  } finally {
    button.disabled = false;
  }
});
