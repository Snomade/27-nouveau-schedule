
const STORAGE_KEY = '27-nouveau-schedule-v3';
const $ = id => document.getElementById(id);

const fields = [
  'category', 'contact', 'detail', 'location',
  'status', 'memo', 'finalCheck'
];

const holidayRanges = [
  ['2027-01-01','2027-01-03'],
  ['2027-02-04','2027-02-10'],
  ['2027-02-27','2027-03-01'],
  ['2027-04-03','2027-04-06'],
  ['2027-04-30','2027-05-02'],
  ['2027-10-09','2027-10-11'],
  ['2027-10-23','2027-10-25'],
  ['2027-12-24','2027-12-26'],
  ['2027-12-31','2028-01-02']
];

const pad = n => String(n).padStart(2, '0');

const dateKey = d =>
  `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;

const parseDate = s => {
  const [y,m,d] = s.split('-').map(Number);
  return new Date(y,m-1,d);
};

const zhDate = s => {
  const d = parseDate(s);
  return `${d.getFullYear()} 年 ${d.getMonth()+1} 月 ${d.getDate()} 日`;
};

const makeHolidays = () => {
  const a = [];
  for (const [s,e] of holidayRanges) {
    let d = parseDate(s);
    const end = parseDate(e);
    while (d <= end) {
      a.push(dateKey(d));
      d.setDate(d.getDate()+1);
    }
  }
  return [...new Set(a)];
};

let state = {
  events: [],
  holidays: makeHolidays(),
  tags: Object.fromEntries(fields.map(f => [f, []]))
};

let now = new Date();
let visibleMonth = new Date(2027, 0, 1);
let selectedDate = '2027-01-01';
let activeTagField = '';
let pendingFiles = [];

function eventStartDate(e) {
  return e.startDate || e.date || '';
}

function eventEndDate(e) {
  return e.endDate || eventStartDate(e);
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const v = JSON.parse(raw);

      state = {
        events: Array.isArray(v.events) ? v.events : [],
        holidays: Array.isArray(v.holidays) ? v.holidays : makeHolidays(),
        tags: {
          ...Object.fromEntries(fields.map(f => [f, []])),
          ...(v.tags || {})
        }
      };
    }
  } catch (e) {
    console.warn('Local data could not be read', e);
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    render();
    window.NouveauSync?.queueEvents(state.events);
  } catch (e) {
    alert('手機可用儲存空間可能不足。請先匯出備份，或減少附件大小。');
  }
}

function eventsOn(s) {
  return state.events
    .filter(e => {
      const start = eventStartDate(e);
      const end = eventEndDate(e);
      return start && end && s >= start && s <= end;
    })
    .sort((a,b) => {
      return (a.start || '').localeCompare(b.start || '');
    });
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;',
    '<':'&lt;',
    '>':'&gt;',
    '"':'&quot;',
    "'":'&#39;'
  }[c]));
}

function render() {
  $('monthTitle').textContent =
    `${visibleMonth.getFullYear()} 年 ${visibleMonth.getMonth()+1} 月`;

  const first = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth(),
    1
  );

  const start = new Date(first);
  start.setDate(1 - first.getDay());

  const today = dateKey(new Date());
  let html = '';

  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);

    const key = dateKey(d);
    const inMonth = d.getMonth() === visibleMonth.getMonth();
    const ev = eventsOn(key);
    const holiday = state.holidays.includes(key);

    const dots = ev.slice(0,12)
      .map(() => '<span class="event-dot"></span>')
      .join('');

    html += `
      <button
        class="day-cell ${inMonth ? '' : 'outside'} ${key === selectedDate ? 'selected' : ''} ${key === today ? 'today' : ''}"
        data-date="${key}"
        aria-label="${key}，${ev.length} 個行程${holiday ? '，假日' : ''}"
      >
        <span class="day-top">
          <span class="day-number">${d.getDate()}</span>
          ${holiday ? '<span class="holiday-line"></span>' : ''}
        </span>
        <span class="dot-grid">${dots}</span>
        ${ev.length > 12 ? `<span class="more-count">+${ev.length-12}</span>` : ''}
      </button>
    `;
  }

  $('calendarGrid').innerHTML = html;
  $('selectedDateTitle').textContent = zhDate(selectedDate);

  const list = eventsOn(selectedDate);

  $('agendaList').innerHTML = list.length
    ? list.map(e => {
        const timeText = [
          e.start || '',
          e.end || ''
        ].filter(Boolean).join(' – ');

        return `
          <article class="event-card">
            <span class="event-marker"></span>
            <div class="event-main">
              ${timeText ? `<div class="event-time">${escapeHtml(timeText)}</div>` : ''}
              <div class="event-title">${escapeHtml(e.name)}</div>
              ${e.category ? `<div class="event-meta">分類：${escapeHtml(e.category)}</div>` : ''}
              ${e.contact ? `<div class="event-meta">窗口：${escapeHtml(e.contact)}</div>` : ''}
              ${e.location ? `<div class="event-meta">地點：${escapeHtml(e.location)}</div>` : ''}
              ${e.status ? `<div class="event-meta">狀態：${escapeHtml(e.status)}</div>` : ''}
              ${e.detail ? `<div class="event-meta">${escapeHtml(e.detail)}</div>` : ''}
            </div>
            <button class="event-edit" data-edit="${escapeHtml(e.id)}">編輯</button>
          </article>
        `;
      }).join('')
    : '<div class="empty-state">這一天還沒有安排行程。<br>點選「新增行程」開始規劃。</div>';
}

function monthMove(delta) {
  visibleMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() + delta,
    1
  );
  render();
}

function setValue(id, v) {
  $(id).value = v || '';
}

function openEvent(e) {
  $('eventForm').reset();

  $('eventId').value = e?.id || '';
  setValue('eventName', e?.name);
  setValue('eventCategory', e?.category);

  setValue('eventDate', e ? eventStartDate(e) : selectedDate);
  setValue('eventEndDate', e?.endDate || '');

  setValue('eventStart', e?.start);
  setValue('eventEnd', e?.end);

  setValue('eventContact', e?.contact);
  setValue('eventDetail', e?.detail);
  setValue('eventLocation', e?.location);
  setValue('eventStatus', e?.status);
  setValue('eventMemo', e?.memo);
  setValue('eventFinalCheck', e?.finalCheck);

  pendingFiles = [...(e?.attachments || [])];

  $('eventDialogTitle').textContent = e ? '編輯行程' : '新增行程';
  $('deleteEventBtn').classList.toggle('hidden', !e);
  $('eventFiles').value = '';

  renderAttachments();
  renderTagSuggestions();
  $('eventDialog').showModal();
}

function renderAttachments() {
  $('attachmentList').innerHTML = pendingFiles.map((f,i) => `
    <span class="attachment-item">
      ${escapeHtml(f.name)}
      <button type="button" data-remove-file="${i}">×</button>
    </span>
  `).join('');
}

function renderTagSuggestions() {
  for (const f of fields) {
    const host = $(`tags-${f}`);
    host.innerHTML = (state.tags[f] || []).map((v,i) => `
      <button
        type="button"
        class="tag-chip"
        data-use-tag="${f}"
        data-tag-index="${i}"
      >
        ${escapeHtml(v.length > 30 ? v.slice(0,30)+'…' : v)}
      </button>
    `).join('');
  }
}

$('calendarGrid').addEventListener('click', ev => {
  const b = ev.target.closest('[data-date]');
  if (!b) return;

  selectedDate = b.dataset.date;

  const d = parseDate(selectedDate);
  if (
    d.getMonth() !== visibleMonth.getMonth() ||
    d.getFullYear() !== visibleMonth.getFullYear()
  ) {
    visibleMonth = new Date(d.getFullYear(), d.getMonth(), 1);
  }

  render();
});

$('agendaList').addEventListener('click', ev => {
  const b = ev.target.closest('[data-edit]');
  if (!b) return;

  const e = state.events.find(x => x.id === b.dataset.edit);
  if (e) openEvent(e);
});

$('prevMonth').onclick = () => monthMove(-1);
$('nextMonth').onclick = () => monthMove(1);
$('addEventBtn').onclick = () => openEvent();
$('closeDialog').onclick = () => $('eventDialog').close();

$('eventFiles').addEventListener('change', async ev => {
  for (const file of [...ev.target.files]) {
    if (file.size > 8 * 1024 * 1024) {
      alert(`「${file.name}」超過 8MB，暫不加入。`);
      continue;
    }

    const data = await new Promise((resolve,reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(file);
    });

    pendingFiles.push({
      name: file.name,
      type: file.type,
      data
    });
  }

  renderAttachments();
  ev.target.value = '';
});

$('attachmentList').addEventListener('click', ev => {
  const b = ev.target.closest('[data-remove-file]');
  if (b) {
    pendingFiles.splice(Number(b.dataset.removeFile), 1);
    renderAttachments();
  }
});

$('eventForm').addEventListener('submit', ev => {
  ev.preventDefault();

  const id = $('eventId').value || crypto.randomUUID();
  const startDate = $('eventDate').value;
  const endDate = $('eventEndDate').value;

  if (!startDate) {
    alert('請選擇開始日期。');
    return;
  }

  if (endDate && endDate < startDate) {
    alert('結束日期不能早於開始日期。');
    return;
  }

  const item = {
    id,
    name: $('eventName').value.trim(),
    category: $('eventCategory').value.trim(),

    date: startDate,
    startDate,
    endDate,

    start: $('eventStart').value,
    end: $('eventEnd').value,

    contact: $('eventContact').value.trim(),
    detail: $('eventDetail').value.trim(),
    location: $('eventLocation').value.trim(),
    status: $('eventStatus').value.trim(),
    memo: $('eventMemo').value.trim(),
    finalCheck: $('eventFinalCheck').value.trim(),

    attachments: pendingFiles
  };

  if (!item.name) {
    alert('請輸入行程主題。');
    return;
  }

  const index = state.events.findIndex(x => x.id === id);

  if (index >= 0) {
    state.events[index] = item;
  } else {
    state.events.push(item);
  }

  selectedDate = startDate;

  const d = parseDate(startDate);
  visibleMonth = new Date(d.getFullYear(), d.getMonth(), 1);

  $('eventDialog').close();
  persist();
});

$('deleteEventBtn').onclick = () => {
  const id = $('eventId').value;

  if (id && confirm('確定刪除這筆行程？')) {
    state.events = state.events.filter(e => e.id !== id);
    $('eventDialog').close();
    persist();
  }
};

$('eventDialog').addEventListener('click', ev => {
  const b = ev.target.closest('[data-tag-field]');
  if (!b) return;

  activeTagField = b.dataset.tagField;
  $('tagDialogTitle').textContent =
    `${labelName(activeTagField)}｜常用標籤`;

  $('newTagValue').value = '';
  renderTagManager();
  $('tagDialog').showModal();
});

function labelName(f) {
  return ({
    category: 'Select',
    contact: 'Contact',
    detail: 'Detail',
    location: 'Location',
    status: 'Status',
    memo: 'Memo',
    finalCheck: 'Final Check'
  })[f] || f;
}

function renderTagManager() {
  $('tagManagerList').innerHTML =
    (state.tags[activeTagField] || []).map((v,i) => `
      <div class="tag-manager-row">
        <span>${escapeHtml(v)}</span>
        <button type="button" data-delete-tag="${i}">刪除</button>
      </div>
    `).join('') ||
    '<p class="settings-copy">尚未建立常用標籤。</p>';
}

$('tagManagerList').addEventListener('click', ev => {
  const b = ev.target.closest('[data-delete-tag]');
  if (!b) return;

  state.tags[activeTagField].splice(Number(b.dataset.deleteTag), 1);
  persist();
  renderTagManager();
  renderTagSuggestions();
});

$('saveTagBtn').onclick = () => {
  const v = $('newTagValue').value.trim();
  if (!v) return;

  if (!state.tags[activeTagField].includes(v)) {
    state.tags[activeTagField].push(v);
  }

  persist();
  $('newTagValue').value = '';
  renderTagManager();
  renderTagSuggestions();
};

$('closeTagDialog').onclick = () => $('tagDialog').close();

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-use-tag]');
  if (!b) return;

  const f = b.dataset.useTag;
  const v = state.tags[f][Number(b.dataset.tagIndex)];

  const id = ({
    category: 'eventCategory',
    contact: 'eventContact',
    detail: 'eventDetail',
    location: 'eventLocation',
    status: 'eventStatus',
    memo: 'eventMemo',
    finalCheck: 'eventFinalCheck'
  })[f];

  $(id).value = v;
  $('tagDialog').close();
});

$('settingsBtn').onclick = () => $('settingsDialog').showModal();
$('closeSettings').onclick = () => $('settingsDialog').close();

$('exportBtn').onclick = () => {
  const blob = new Blob([
    JSON.stringify({
      version: 4,
      exportedAt: new Date().toISOString(),
      ...state
    }, null, 2)
  ], { type: 'application/json' });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');

  a.href = url;
  a.download = '27-nouveau-schedule-backup.json';
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $('settingsStatus').textContent = '備份檔已準備下載。';
};

$('importInput').onchange = async ev => {
  const f = ev.target.files[0];
  if (!f) return;

  try {
    const v = JSON.parse(await f.text());

    if (!Array.isArray(v.events) || !Array.isArray(v.holidays)) {
      throw Error('bad');
    }

    state = {
      events: v.events,
      holidays: v.holidays,
      tags: {
        ...Object.fromEntries(fields.map(x => [x, []])),
        ...(v.tags || {})
      }
    };

    persist();
    $('settingsStatus').textContent = '資料匯入完成。';
  } catch (e) {
    $('settingsStatus').textContent = '無法匯入：檔案格式不正確。';
  }

  ev.target.value = '';
};

let touchX = null;

$('calendarSurface').addEventListener('touchstart', e => {
  touchX = e.changedTouches[0].clientX;
}, { passive: true });

$('calendarSurface').addEventListener('touchend', e => {
  if (touchX === null) return;

  const dx = e.changedTouches[0].clientX - touchX;

  if (Math.abs(dx) > 55) {
    monthMove(dx < 0 ? 1 : -1);
  }

  touchX = null;
}, { passive: true });

load();
render();
window.NouveauSync?.initialize(state.events);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .catch(err => console.log('Service worker registration failed', err));
  });
}
