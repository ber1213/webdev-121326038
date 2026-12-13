const grid = document.getElementById('labs-grid');
const banner = document.getElementById('status-banner');
const logoutBtn = document.getElementById('logout-btn');
const themeToggle = document.getElementById('theme-toggle');

const savedTheme = localStorage.getItem('theme');
if (savedTheme) document.documentElement.dataset.theme = savedTheme;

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

logoutBtn?.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/login';
});

function renderLabs(labs) {
  grid.innerHTML = '';
  if (!labs.length) {
    showBanner('info', 'No labs are configured yet. Ask an administrator to add labs to the database.');
    return;
  }
  showBanner('success', `Loaded ${labs.length} labs. Select a lab to view timeslots and book.`);
  for (const lab of labs) {
    const card = document.createElement('article');
    card.className = 'card stack';
    card.innerHTML = `
      <h2>Lab ${lab.labNumber}</h2>
      <p class="muted">Seat capacity: <strong>${lab.seatCapacity}</strong></p>
      <ul class="specs-list">
        <li class="badge">PCs: ${lab.hasPcs ? 'Yes' : 'No'}</li>
        <li class="badge">Projector: ${lab.hasProjector ? 'Yes' : 'No'}</li>
        <li class="badge">Large screen: ${lab.hasLargeScreen ? 'Yes' : 'No'}</li>
        <li class="badge">WiFi: ${lab.hasWifi ? 'Yes' : 'No'}</li>
      </ul>
      <a class="btn btn-primary" href="/labs/${lab.id}">View timeslots &amp; book</a>
    `;
    grid.appendChild(card);
  }
}

async function loadLabs() {
  showBanner('info', 'Loading labs...');
  try {
    const res = await fetch('/api/labs');
    if (res.status === 401) {
      window.location.href = '/login';
      return;
    }
    const data = await res.json();
    if (!res.ok) {
      showBanner('error', data.error || 'Could not load labs. Please refresh the page.');
      return;
    }
    renderLabs(data.labs || []);
  } catch {
    showBanner('error', 'Unable to reach the server to load labs. Please try again.');
  }
}

loadLabs();
