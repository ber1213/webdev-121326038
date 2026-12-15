const STORAGE_KEY = 'lebooker_chat_history';

function loadHistory() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(-20) : [];
  } catch {
    return [];
  }
}

function saveHistory(history) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-20)));
  } catch {
    // Ignore storage quota errors
  }
}

function getPageContext() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  const labId = parts[0] === 'labs' && parts[1] && /^\d+$/.test(parts[1]) ? Number(parts[1]) : null;
  const dateInput = document.getElementById('booking-date');
  const now = new Date();
  const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const date = dateInput?.value || localToday;
  return { labId, date };
}

function createChatWidget() {
  const root = document.createElement('div');
  root.className = 'chat-widget';

  const panel = document.createElement('section');
  panel.id = 'chat-panel';
  panel.className = 'chat-panel card hidden';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'chat-title');

  const header = document.createElement('div');
  header.className = 'chat-header';

  const title = document.createElement('h2');
  title.id = 'chat-title';
  title.className = 'chat-title';
  title.textContent = 'Lab Assistant';

  const headerBtns = document.createElement('div');
  headerBtns.className = 'chat-header-actions';

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'btn btn-secondary chat-icon-btn';
  clearBtn.textContent = 'Clear';
  clearBtn.setAttribute('aria-label', 'Clear chat history');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-secondary chat-icon-btn';
  closeBtn.textContent = 'Close';
  closeBtn.setAttribute('aria-label', 'Close lab assistant');

  headerBtns.append(clearBtn, closeBtn);
  header.append(title, headerBtns);

  const messagesEl = document.createElement('div');
  messagesEl.className = 'chat-messages';
  messagesEl.setAttribute('role', 'log');
  messagesEl.setAttribute('aria-live', 'polite');

  const form = document.createElement('form');
  form.className = 'chat-form';

  const label = document.createElement('label');
  label.htmlFor = 'chat-input';
  label.textContent = 'Ask about labs or request a booking';

  const inputRow = document.createElement('div');
  inputRow.className = 'chat-input-row';

  const input = document.createElement('input');
  input.id = 'chat-input';
  input.type = 'text';
  input.maxLength = 500;
  input.autocomplete = 'off';
  input.placeholder = 'e.g. What is free in C305 today?';

  const sendBtn = document.createElement('button');
  sendBtn.type = 'submit';
  sendBtn.className = 'btn btn-primary';
  sendBtn.textContent = 'Send';

  inputRow.append(input, sendBtn);
  form.append(label, inputRow);

  panel.append(header, messagesEl, form);

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.id = 'chat-toggle';
  toggleBtn.className = 'btn btn-primary chat-toggle';
  toggleBtn.textContent = 'AI Assistant';
  toggleBtn.setAttribute('aria-expanded', 'false');
  toggleBtn.setAttribute('aria-controls', 'chat-panel');

  root.append(panel, toggleBtn);
  document.body.appendChild(root);

  let history = loadHistory();
  let sending = false;

  function setOpen(open) {
    panel.classList.toggle('hidden', !open);
    toggleBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      input.focus();
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  }

  function renderMessages() {
    messagesEl.innerHTML = '';
    if (!history.length) {
      const welcome = document.createElement('div');
      welcome.className = 'chat-msg chat-msg-assistant';
      const meta = document.createElement('div');
      meta.className = 'chat-meta muted';
      meta.textContent = 'Lab Assistant';
      const body = document.createElement('p');
      body.className = 'chat-body';
      body.textContent = 'Ask about lab specs, free timeslots, or say e.g. "Book C305 at 14:00 today". Bookings always ask for your confirmation first.';
      welcome.append(meta, body);
      messagesEl.appendChild(welcome);
      return;
    }

    for (const item of history) {
      const row = document.createElement('div');
      row.className = `chat-msg ${item.role === 'user' ? 'chat-msg-user' : 'chat-msg-assistant'}`;

      const meta = document.createElement('div');
      meta.className = 'chat-meta muted';
      meta.textContent = item.role === 'user'
        ? 'You'
        : item.source === 'model'
          ? 'AI Assistant (verify details)'
          : 'Rule-based Assistant';

      const body = document.createElement('p');
      body.className = 'chat-body';
      body.textContent = item.text;

      row.append(meta, body);

      if (item.reason) {
        const note = document.createElement('p');
        note.className = 'chat-note muted';
        note.textContent = item.reason;
        row.appendChild(note);
      }

      if (item.proposedAction && !item.actionResolved) {
        const actionBox = document.createElement('div');
        actionBox.className = 'chat-action-box';

        const summary = document.createElement('p');
        summary.className = 'chat-action-summary';
        summary.textContent = `Confirm: Lab ${item.proposedAction.labNumber} · ${item.proposedAction.bookingDate} · ${item.proposedAction.slotLabel}`;

        const btnGroup = document.createElement('div');
        btnGroup.className = 'chat-action-buttons';

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-primary';
        confirmBtn.textContent = 'Confirm booking';

        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'btn btn-secondary';
        dismissBtn.textContent = 'Dismiss';

        confirmBtn.addEventListener('click', () => confirmProposedBooking(item, confirmBtn, dismissBtn));
        dismissBtn.addEventListener('click', () => {
          item.actionResolved = 'dismissed';
          saveHistory(history);
          renderMessages();
        });

        btnGroup.append(confirmBtn, dismissBtn);
        actionBox.append(summary, btnGroup);
        row.appendChild(actionBox);
      }

      messagesEl.appendChild(row);
    }
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  async function confirmProposedBooking(item, confirmBtn, dismissBtn) {
    confirmBtn.disabled = true;
    dismissBtn.disabled = true;
    const action = item.proposedAction;
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          labId: action.labId,
          bookingDate: action.bookingDate,
          slotHour: action.slotHour,
        }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      item.actionResolved = res.ok ? 'confirmed' : 'failed';
      history.push({
        role: 'assistant',
        source: 'fallback',
        text: res.ok
          ? `Confirmed: booked Lab ${action.labNumber} for ${action.slotLabel} on ${action.bookingDate}.`
          : data.error || 'Could not complete this booking.',
      });
      saveHistory(history);
      renderMessages();
      if (res.ok) {
        window.dispatchEvent(new CustomEvent('lebooker:booking-updated', { detail: action }));
      }
    } catch {
      confirmBtn.disabled = false;
      dismissBtn.disabled = false;
      history.push({
        role: 'assistant',
        source: 'fallback',
        text: 'Network error while confirming booking. Please try again.',
      });
      saveHistory(history);
      renderMessages();
    }
  }

  async function sendMessage(text) {
    if (!text || sending) return;
    sending = true;
    sendBtn.disabled = true;
    input.value = '';

    const priorHistory = history.slice(-6).map(({ role, text: msgText }) => ({ role, text: msgText }));
    history.push({ role: 'user', text });
    saveHistory(history);
    renderMessages();

    const thinking = document.createElement('div');
    thinking.className = 'chat-msg chat-msg-assistant muted';
    thinking.textContent = 'Thinking...';
    messagesEl.appendChild(thinking);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: priorHistory,
          context: getPageContext(),
        }),
      });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        history.push({
          role: 'assistant',
          source: 'fallback',
          text: data.error || 'Unable to answer right now. Please try again.',
        });
      } else {
        history.push({
          role: 'assistant',
          source: data.source || 'fallback',
          text: data.reply,
          reason: data.reason || null,
          proposedAction: data.proposedAction || null,
          actionResolved: null,
        });
      }
    } catch {
      history.push({
        role: 'assistant',
        source: 'fallback',
        text: 'Could not reach the assistant service. The rest of the page still works.',
      });
    } finally {
      sending = false;
      sendBtn.disabled = false;
      saveHistory(history);
      renderMessages();
      input.focus();
    }
  }

  toggleBtn.addEventListener('click', () => {
    const isHidden = panel.classList.contains('hidden');
    setOpen(isHidden);
  });

  closeBtn.addEventListener('click', () => {
    setOpen(false);
    toggleBtn.focus();
  });

  clearBtn.addEventListener('click', () => {
    history = [];
    saveHistory(history);
    renderMessages();
    input.focus();
  });

  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      setOpen(false);
      toggleBtn.focus();
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage(input.value.trim());
  });

  renderMessages();
}

createChatWidget();
