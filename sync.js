(() => {
  const ENDPOINT = 'https://27-nouveau-backup.amateur-vin.workers.dev';
  const QUEUE_KEY = '27-nouveau-sync-queue-v1';
  const SECRET_KEY = '27-nouveau-sync-secret-v1';
  const $ = id => document.getElementById(id);

  const read = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  };
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

  let queue = read(QUEUE_KEY, { upserts: {}, deleted: [] });
  let secret = localStorage.getItem(SECRET_KEY) || '';
  let busy = false;
  const BATCH_SIZE = 5;

  function saveQueue() { write(QUEUE_KEY, queue); }
  function status(message) {
    const el = $('syncStatus');
    if (el) el.textContent = message;
  }
  function safeEvent(e) {
    const { attachments, ...data } = e;
    return data;
  }
  function queueEvents(events) {
    const current = new Set(events.map(e => e.id));
    const known = new Set(queue.knownIds || []);
    for (const id of known) {
      if (!current.has(id)) {
        delete queue.upserts[id];
        if (!queue.deleted.includes(id)) queue.deleted.push(id);
      }
    }
    for (const e of events) {
      // A restored/imported event must cancel an older pending delete tombstone.
      queue.deleted = queue.deleted.filter(id => id !== e.id);
      queue.upserts[e.id] = safeEvent(e);
    }
    queue.knownIds = [...current];
    saveQueue();
    if (secret && navigator.onLine) flush();
    else if (!navigator.onLine) status('目前離線，行程已保留在手機，連線後會自動同步。');
  }
  function initialize(events) {
    if (!Array.isArray(queue.knownIds)) {
      queue.knownIds = events.map(e => e.id);
      for (const e of events) queue.upserts[e.id] = safeEvent(e);
      saveQueue();
    } else {
      queueEvents(events);
    }
    if (secret && navigator.onLine) flush();
  }
  async function send(body) {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sync-Secret': secret
      },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) {
      throw new Error(data.error || data.message || ('HTTP ' + response.status));
    }
    return data;
  }
  async function flush() {
    if (busy || !secret || !navigator.onLine) return;
    const ids = Object.keys(queue.upserts || {}).slice(0, BATCH_SIZE);
    const deleted = [...(queue.deleted || [])].slice(0, BATCH_SIZE);
    if (!ids.length && !deleted.length) {
      status('Notion 同步完成，沒有待傳資料。');
      return;
    }
    busy = true;
    status('正在同步至 Notion…');
    try {
      const snapshot = Object.fromEntries(ids.map(id => [id, queue.upserts[id]]));
      const events = ids.map(id => snapshot[id]);
      const deletedSnapshot = [...deleted];
      const result = await send({ events, deletedIds: deletedSnapshot });
      // The Worker returns one result per item. A missing item stays queued for retry.
      // Older Worker versions returning only { ok: true } acknowledge the whole batch.
      const hasItemResults = Array.isArray(result.results);
      const completed = hasItemResults
        ? new Set(result.results
            .filter(x => x && x.id && ['created', 'updated', 'deleted', 'not_found'].includes(x.result))
            .map(x => x.id))
        : new Set([...ids, ...deletedSnapshot]);
      // Never clear a newer edit that arrived while this request was in flight.
      for (const id of ids) {
        if (completed.has(id) && JSON.stringify(queue.upserts[id]) === JSON.stringify(snapshot[id])) {
          delete queue.upserts[id];
        }
      }
      queue.deleted = queue.deleted.filter(id => !completed.has(id) || !deletedSnapshot.includes(id));
      saveQueue();
      const remaining = Object.keys(queue.upserts).length + queue.deleted.length;
      status(remaining ? '正在分批同步，尚有資料待處理…' : 'Notion 同步完成。');
    } catch (err) {
      status('同步未完成，資料仍保留在手機。請檢查同步設定後重試。');
      console.warn('27 Nouveau sync failed:', err);
    } finally {
      busy = false;
      if (navigator.onLine && secret && (Object.keys(queue.upserts || {}).length || queue.deleted.length)) {
        setTimeout(flush, 500);
      }
    }
  }
  function mountSettings() {
    const dialog = $('settingsDialog');
    const actions = dialog?.querySelector('.settings-actions');
    if (!actions || $('syncPanel')) return;
    const panel = document.createElement('section');
    panel.id = 'syncPanel';
    panel.className = 'sync-panel';
    panel.innerHTML = `
      <h3>Notion 雲端備份</h3>
      <p>同步只傳送行程文字與日期，不會上傳附件。同步密鑰只保存在這台裝置，不會匯出到備份檔。</p>
      <label for="syncSecret">同步密鑰</label>
      <input id="syncSecret" type="password" autocomplete="off" placeholder="請在此輸入 Cloudflare 同步密鑰">
      <div class="sync-buttons">
        <button type="button" id="saveSyncSecret">儲存同步設定</button>
        <button type="button" id="testSyncConnection">測試連線</button>
        <button type="button" id="syncNow">立即同步</button>
      </div>
      <p id="syncStatus" aria-live="polite"></p>
    `;
    actions.after(panel);
    $('syncSecret').value = secret;
    $('saveSyncSecret').onclick = () => {
      secret = $('syncSecret').value.trim();
      if (secret) localStorage.setItem(SECRET_KEY, secret);
      else localStorage.removeItem(SECRET_KEY);
      status(secret ? '同步設定已儲存。' : '已清除同步密鑰。');
      if (secret && navigator.onLine) flush();
    };
    $('testSyncConnection').onclick = async () => {
      const candidate = $('syncSecret').value.trim() || secret;
      if (!candidate) return status('請先輸入同步密鑰。');
      secret = candidate;
      localStorage.setItem(SECRET_KEY, secret);
      status('正在測試 Cloudflare 與 Notion 連線…');
      try {
        const result = await send({ action: 'ping' });
        status(result.notion === 'connected' ? '連線成功：Cloudflare 與 Notion 已連通。' : 'Cloudflare 已回應，但 Notion 連線狀態尚未確認。');
      } catch (err) {
        status('連線測試失敗，尚未傳送或修改任何行程資料。請檢查同步設定。');
        console.warn('27 Nouveau connection test failed:', err);
      }
    };
    $('syncNow').onclick = () => {
      secret = $('syncSecret').value.trim() || secret;
      if (!secret) return status('請先輸入同步密鑰。');
      localStorage.setItem(SECRET_KEY, secret);
      flush();
    };
    status(secret ? '同步設定已儲存。' : '尚未設定同步密鑰。');
  }
  window.NouveauSync = { initialize, queueEvents, flush };
  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) flush();
  });
  document.addEventListener('DOMContentLoaded', mountSettings);
  if (document.readyState !== 'loading') mountSettings();
})();