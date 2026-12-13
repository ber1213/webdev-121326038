const form = document.getElementById('login-form');
const loginBtn = document.getElementById('login-btn');
const banner = document.getElementById('status-banner');
const themeToggle = document.getElementById('theme-toggle');

function applySavedTheme() {
  const saved = localStorage.getItem('theme');
  if (saved) document.documentElement.dataset.theme = saved;
}
applySavedTheme();

themeToggle?.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
});

function showBanner(type, message) {
  banner.className = `banner banner-${type}`;
  banner.textContent = message;
  banner.classList.remove('hidden');
}

form?.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginBtn.disabled = true;
  showBanner('info', 'Signing you in...');

  try {
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      showBanner('error', data.error || 'Sign-in failed. Please check your email and password.');
      loginBtn.disabled = false;
      return;
    }
    showBanner('success', 'Signed in! Redirecting to labs...');
    window.location.href = '/labs';
  } catch {
    showBanner('error', 'Could not reach the server. Please try again.');
    loginBtn.disabled = false;
  }
});
