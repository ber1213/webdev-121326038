import assert from 'node:assert/strict';
import test from 'node:test';

test('R1 renderSlots escapes bookedByName instead of injecting raw HTML via innerHTML', async () => {
  const xssPayload = '<img src=x onerror=alert(1)>';
  const innerHtmlWrites = [];

  function makeElement(tagName) {
    let htmlValue = '';
    const el = {
      tagName: tagName.toUpperCase(),
      className: '',
      textContent: '',
      value: '',
      type: '',
      disabled: false,
      children: [],
      dataset: {},
      classList: {
        add() {},
        remove() {},
        toggle() {},
        contains() {
          return false;
        },
      },
      addEventListener() {},
      append(...nodes) {
        for (const n of nodes) {
          this.children.push(typeof n === 'string' ? { textContent: n } : n);
        }
      },
      appendChild(node) {
        this.children.push(node);
        return node;
      },
      get innerHTML() {
        return htmlValue;
      },
      set innerHTML(val) {
        htmlValue = String(val);
        innerHtmlWrites.push({ tagName: this.tagName, html: htmlValue });
        if (!val) this.children = [];
      },
    };
    return el;
  }

  const elements = new Map([
    ['status-banner', makeElement('div')],
    ['lab-title', makeElement('h1')],
    ['lab-capacity', makeElement('p')],
    ['lab-specs', makeElement('ul')],
    ['slots-list', makeElement('div')],
    ['booking-date', makeElement('input')],
    ['suggest-btn', makeElement('button')],
    ['ai-status', makeElement('div')],
    ['logout-btn', makeElement('button')],
    ['theme-toggle', makeElement('button')],
  ]);

  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origLocalStorage = globalThis.localStorage;
  const origFetch = globalThis.fetch;

  try {
    globalThis.window = {
      location: { pathname: '/labs/1', href: '' },
      addEventListener() {},
    };
    globalThis.localStorage = {
      getItem: () => null,
      setItem() {},
    };
    globalThis.document = {
      title: '',
      documentElement: { dataset: {} },
      getElementById: (id) => elements.get(id) || null,
      createElement: (tag) => makeElement(tag),
      createTextNode: (text) => ({ textContent: String(text) }),
    };
    globalThis.fetch = async (url) => {
      if (String(url).startsWith('/api/auth/me')) {
        return { status: 200, ok: true, json: async () => ({ teacher: { id: 1 } }) };
      }
      return {
        status: 200,
        ok: true,
        json: async () => ({
          lab: { id: 1, labNumber: 'B101', seatCapacity: 24, hasPcs: true, hasProjector: false, hasLargeScreen: true, hasWifi: true },
          bookingDate: '2026-12-20',
          slots: [
            {
              slotHour: 10,
              label: '10:00–11:00',
              available: false,
              bookingId: 1,
              bookedByTeacherId: 2,
              bookedByName: xssPayload,
            },
          ],
        }),
      };
    };

    await import(`../public/lab.js?t=${Date.now()}`);
    await new Promise((resolve) => setTimeout(resolve, 25));

    const slotsList = elements.get('slots-list');
    assert.equal(slotsList.children.length, 1);

    const injected = innerHtmlWrites.some((entry) => entry.html.includes('<img'));
    assert.equal(injected, false, 'bookedByName must not be interpolated into innerHTML');

    const infoDiv = slotsList.children[0].children[0];
    const textCombined = infoDiv.children.map((c) => c.textContent).join('');
    assert.match(textCombined, /Booked by <img src=x onerror=alert\(1\)>/);
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    globalThis.localStorage = origLocalStorage;
    globalThis.fetch = origFetch;
  }
});
