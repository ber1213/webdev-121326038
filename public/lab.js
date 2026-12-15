const labId = window.location.pathname.split('/').filter(Boolean).pop();
const banner = document.getElementById('status-banner');
const labTitle = document.getElementById('lab-title');
const labCapacity = document.getElementById('lab-capacity');
const labSpecs = document.getElementById('lab-specs');
const slotsList = document.getElementById('slots-list');
const dateInput = document.getElementById('booking-date');
const suggestBtn = document.getElementById('suggest-btn');
const aiStatus = document.getElementById('ai-status');
const logoutBtn = document.getElementById('logout-btn');
const themeToggle = document.getElementById('theme-toggle');

const savedTheme = localStorage.getItem('theme');
if (savedTheme) document.documentElement.dataset.theme = savedTheme;

themeToggle?.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
});

logoutBtn?.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/login';
});

function todayLocalDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const todayDate = todayLocalDate();
dateInput.value = todayDate;
dateInput.min = todayDate;

let currentTeacherId = null;

function showBanner(type, message) {
  banner.className = `banner banner-${type}`;
  banner.textContent = message;
  banner.classList.remove('hidden');
}

function showAiStatus(type, message) {
  aiStatus.className = `banner banner-${type}`;
  aiStatus.textContent = message;
  aiStatus.classList.remove('hidden');
}

async function fetchCurrentTeacher() {
  const res = await fetch('/api/auth/me');
  if (res.status === 401) {
    window.location.href = '/login';
    return null;
  }
  const data = await res.json();
  currentTeacherId = data.teacher?.id ?? null;
  return currentTeacherId;
}

function renderLab(lab) {
  document.title = `Lab ${lab.labNumber} · Le_Booker-v1`;
  labTitle.textContent = `Lab ${lab.labNumber}`;
  labCapacity.innerHTML = `Seat capacity: <strong>${lab.seatCapacity}</strong>`;
  labSpecs.innerHTML = `
    <li class="badge">PCs: ${lab.hasPcs ? 'Yes' : 'No'}</li>
    <li class="badge">Projector: ${lab.hasProjector ? 'Yes' : 'No'}</li>
    <li class="badge">Large screen: ${lab.hasLargeScreen ? 'Yes' : 'No'}</li>
    <li class="badge">WiFi: ${lab.hasWifi ? 'Yes' : 'No'}</li>
  `;
}

function renderSlots(slots) {
  slotsList.innerHTML = '';
  if (!slots.length) {
    slotsList.innerHTML = '<p class="muted">No timeslots are available for this date. Choose another date above.</p>';
    return;
  }

  for (const slot of slots) {
    const row = document.createElement('div');
    row.className = 'slot-row';

    const info = document.createElement('div');
    const slotLabel = document.createElement('strong');
    slotLabel.textContent = slot.label;
    const statusText = document.createElement('span');
    statusText.className = 'muted';
    if (slot.available) {
      statusText.textContent = 'Available';
    } else if (slot.bookingId) {
      statusText.textContent = `Booked by ${slot.bookedByName || 'a teacher'}`;
    } else {
      statusText.textContent = 'Passed';
    }
    info.append(slotLabel, document.createTextNode(' '), statusText);
    row.appendChild(info);

    if (slot.available) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.textContent = 'Book 1h';
      btn.addEventListener('click', () => bookSlot(slot.slotHour, btn));
      row.appendChild(btn);
    } else if (slot.bookedByTeacherId === currentTeacherId) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-danger';
      btn.textContent = 'Cancel booking';
      btn.addEventListener('click', () => cancelSlot(slot.bookingId, btn));
      row.appendChild(btn);
    }

    slotsList.appendChild(row);
  }
}

async function loadLabDetails() {
  showBanner('info', 'Loading lab timeslots...');
  try {
    const res = await fetch(`/api/labs/${encodeURIComponent(labId)}?date=${encodeURIComponent(dateInput.value)}`);
    if (res.status === 401) {
      window.location.href = '/login';
      return;
    }
    const data = await res.json();
    if (!res.ok) {
      showBanner('error', data.error || 'Could not load lab details.');
      return;
    }
    renderLab(data.lab);
    renderSlots(data.slots);
    showBanner('success', `Showing timeslots for ${data.bookingDate}.`);
  } catch {
    showBanner('error', 'Unable to reach the server. Please try again.');
  }
}

async function bookSlot(slotHour, btn) {
  btn.disabled = true;
  showBanner('info', 'Booking timeslot...');
  try {
    const res = await fetch('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        labId: Number(labId),
        bookingDate: dateInput.value,
        slotHour,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showBanner('error', data.error || 'Could not book this timeslot.');
      btn.disabled = false;
      return;
    }
    await loadLabDetails();
    showBanner('success', `Confirmed: booked ${String(slotHour).padStart(2, '0')}:00 on ${dateInput.value}.`);
  } catch {
    showBanner('error', 'Network error while booking. Please try again.');
    btn.disabled = false;
  }
}

async function cancelSlot(bookingId, btn) {
  btn.disabled = true;
  showBanner('info', 'Cancelling booking...');
  try {
    const res = await fetch(`/api/bookings/${encodeURIComponent(bookingId)}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) {
      showBanner('error', data.error || 'Could not cancel this booking.');
      btn.disabled = false;
      return;
    }
    await loadLabDetails();
    showBanner('success', 'Booking cancelled. The timeslot is now free.');
  } catch {
    showBanner('error', 'Network error while cancelling. Please try again.');
    btn.disabled = false;
  }
}

suggestBtn?.addEventListener('click', async () => {
  suggestBtn.disabled = true;
  showAiStatus('info', 'Thinking... asking the model for a class type suggestion.');
  try {
    const res = await fetch(`/api/labs/${encodeURIComponent(labId)}/suggest-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: dateInput.value }),
    });
    const data = await res.json();
    if (!res.ok) {
      showAiStatus('error', data.error || 'Could not get a suggestion right now.');
    } else if (data.source === 'model') {
      showAiStatus('success', `AI Suggestion (not saved automatically): ${data.suggestion}`);
    } else {
      showAiStatus('warn', `${data.reason} Rule-based suggestion (not saved): ${data.fallback}`);
    }
  } catch {
    showAiStatus('error', 'Could not reach the suggestion service. The rest of the page still works.');
  } finally {
    suggestBtn.disabled = false;
  }
});

dateInput?.addEventListener('change', loadLabDetails);

window.addEventListener('lebooker:booking-updated', (event) => {
  const detail = event.detail;
  if (detail && Number(detail.labId) === Number(labId)) {
    if (detail.bookingDate && dateInput.value !== detail.bookingDate) {
      dateInput.value = detail.bookingDate;
    }
    loadLabDetails();
  }
});

(async () => {
  await fetchCurrentTeacher();
  await loadLabDetails();
})();
