(() => {
  const $root = document.getElementById('root');
  const $modalBg = document.getElementById('modal-bg');
  const $modalBox = document.getElementById('modal-box');
  const $toasts = document.getElementById('toasts');

  let serverUrl = (localStorage.getItem('su_adm_srv') || window.SHIFTUP_ADMIN_SERVER || '').replace(/\/+$/, '');
  let token = sessionStorage.getItem('su_adm_token') || '';
  let activeTab = 'console'; // console, accounts, logs, stats
  let overview = null;
  let accSearch = '', accFilter = 'all';
  let logFilter = 'all', logSearch = '';
  let refreshTimer = null;

  const consoleLines = [
    { txt: 'admin.shiftup Control Console v1.0', cls: 't-sys' },
    { txt: 'Команды: help, online, stats, logs, info <id>, ban <id|nick> 12h <причина>, ban <id|nick> perm <причина>, unban <id>, add/minus/set <id> <сумма>', cls: 't-sys' }
  ];

  function fmt(n) { return Math.floor(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function fmtDur(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60), r = s % 60;
    return m >= 60 ? `${Math.floor(m / 60)}ч ${m % 60}м` : `${m}м ${r}с`;
  }
  function fmtTime(iso) {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString('ru-RU'); } catch (e) { return String(iso); }
  }
  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
  }
  function toast(msg, isErr = false) {
    const el = document.createElement('div');
    el.className = 'toast' + (isErr ? ' err' : '');
    el.textContent = msg;
    $toasts.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }
  function closeModal() { $modalBg.classList.add('hidden'); $modalBox.innerHTML = ''; }
  $modalBg.onclick = e => { if (e.target === $modalBg) closeModal(); };

  async function api(path, method = 'GET', body = null) {
    if (!serverUrl) throw new Error('Укажи адрес сервера');
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' }
    };
    if (token) opts.headers['Authorization'] = 'Bearer ' + token;
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(serverUrl + path, opts);
    const data = await res.json();
    if (res.status === 401) {
      token = ''; sessionStorage.removeItem('su_adm_token');
      render();
      throw new Error('Сессия истекла, войди снова');
    }
    return data;
  }

  // ==================== LOGIN SCREEN ====================
  function renderLogin() {
    clearInterval(refreshTimer);
    $root.innerHTML = `
      <div class="wrap">
        <div class="card login-box">
          <div class="brand" style="justify-content:center;margin-bottom:6px">
            <span>admin.shiftup</span>
            <span class="brand-badge">v1.0</span>
          </div>
          <div style="text-align:center;color:var(--sub);font-size:13px;margin-bottom:18px">Вход в панель управления и консоль банов</div>

          <div style="font-size:12px;color:var(--sub);font-weight:700;margin-bottom:4px">Адрес сервера ShiftUp</div>
          <input id="lg-srv" class="inp" placeholder="https://shiftup-server.onrender.com" value="${esc(serverUrl)}" style="margin-bottom:10px" />

          <div style="font-size:12px;color:var(--sub);font-weight:700;margin-bottom:4px">Логин</div>
          <input id="lg-user" class="inp" value="admin" style="margin-bottom:10px" />

          <div style="font-size:12px;color:var(--sub);font-weight:700;margin-bottom:4px">Пароль</div>
          <input id="lg-pass" class="inp" type="password" placeholder="Введи пароль администратора" style="margin-bottom:12px" />

          <div id="lg-err" class="hidden" style="color:var(--danger);font-size:12.5px;font-weight:800;margin-bottom:10px"></div>
          <button id="lg-go" class="btn" style="width:100%;padding:12px">Войти в админ-панель</button>
        </div>
      </div>`;

    const doLogin = async () => {
      const srv = document.getElementById('lg-srv').value.trim().replace(/\/+$/, '');
      const login = document.getElementById('lg-user').value.trim();
      const password = document.getElementById('lg-pass').value;
      const errEl = document.getElementById('lg-err');
      if (!srv) { errEl.textContent = 'Впиши адрес своего сервера Render'; errEl.classList.remove('hidden'); return; }
      serverUrl = srv.startsWith('http') ? srv : 'https://' + srv;
      localStorage.setItem('su_adm_srv', serverUrl);
      const btn = document.getElementById('lg-go');
      btn.disabled = true; btn.textContent = 'Проверка...';
      try {
        const res = await fetch(serverUrl + '/api/site-admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ login, password })
        });
        const data = await res.json();
        if (!data.ok || !data.token) {
          errEl.textContent = data.error || 'Неверный логин или пароль';
          errEl.classList.remove('hidden');
          btn.disabled = false; btn.textContent = 'Войти в админ-панель';
          return;
        }
        token = data.token;
        sessionStorage.setItem('su_adm_token', token);
        await loadOverview();
        render();
      } catch (e) {
        errEl.textContent = 'Нет связи с сервером. Проверь адрес Render (сервер может просыпаться ~30 сек).';
        errEl.classList.remove('hidden');
        btn.disabled = false; btn.textContent = 'Войти в админ-панель';
      }
    };

    document.getElementById('lg-go').onclick = doLogin;
    document.getElementById('lg-pass').onkeydown = e => { if (e.key === 'Enter') doLogin(); };
  }

  async function loadOverview() {
    try {
      const data = await api('/api/site-admin/overview');
      if (data && data.ok) overview = data;
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function runConsole(cmd) {
    const clean = cmd.trim();
    if (!clean) return;
    consoleLines.push({ txt: '> ' + clean, cls: 't-cmd' });
    if (clean.toLowerCase() === 'clear') {
      consoleLines.length = 0;
      consoleLines.push({ txt: 'Консоль очищена.', cls: 't-sys' });
      renderTabBody();
      return;
    }
    try {
      const res = await api('/api/site-admin/console', 'POST', { command: clean });
      (res.lines || [res.error || 'OK']).forEach(line => {
        consoleLines.push({ txt: line, cls: res.ok ? 't-sys' : 't-err' });
      });
      await loadOverview();
      render();
    } catch (e) {
      consoleLines.push({ txt: 'ERR: ' + e.message, cls: 't-err' });
      renderTabBody();
    }
  }

  async function inspectAccount(id) {
    try {
      const data = await api(`/api/site-admin/account/${id}`);
      if (!data || !data.ok || !data.account) { toast('Аккаунт не найден', true); return; }
      const a = data.account;
      const logs = data.logs || [];
      const isBanned = a.ban_until === -1 || (a.ban_until > Date.now());
      const inv = Array.isArray(a.inventory) ? a.inventory : [];
      const stats = a.stats || {};

      $modalBox.innerHTML = `
        <div class="row-between" style="margin-bottom:12px">
          <div>
            <div style="font-size:20px;font-weight:900">${esc(a.nickname)} <span class="pill pill-id">ID ${a.id}</span></div>
            <div style="font-size:11.5px;color:var(--sub);margin-top:3px">Устройство: <code>${esc((a.device_hash || '').slice(0, 18))}...</code> • Вход: ${fmtTime(a.last_seen_at)}</div>
          </div>
          <button id="md-cls" class="btn btn-ghost">Закрыть</button>
        </div>

        ${isBanned ? `<div class="card" style="border-color:var(--danger);background:rgba(239,68,68,0.12);padding:11px">
          <div style="font-weight:900;color:var(--danger)">ЗАБАНЕН ${a.ban_until === -1 ? 'НАВСЕГДА' : 'до ' + fmtTime(a.ban_until)}</div>
          <div style="font-size:13px;margin-top:3px">Причина: ${esc(a.ban_reason || '—')}</div>
        </div>` : ''}

        <div class="kpi-grid" style="margin-bottom:12px">
          <div class="kpi"><div class="kpi-lbl">Баланс</div><div class="kpi-val" style="color:var(--gold);font-size:18px">${fmt(a.balance)} SU</div></div>
          <div class="kpi"><div class="kpi-lbl">Скинов</div><div class="kpi-val" style="font-size:18px">${inv.length} шт.</div></div>
          <div class="kpi"><div class="kpi-lbl">Кейсов / Игр</div><div class="kpi-val" style="font-size:18px">${stats.casesOpened || 0} / ${stats.gamesPlayed || 0}</div></div>
          <div class="kpi"><div class="kpi-lbl">Апгрейды</div><div class="kpi-val" style="font-size:18px">${stats.upgradesWon || 0} / ${stats.upgradesTotal || 0}</div></div>
        </div>

        <div class="row" style="margin-bottom:14px">
          <button id="qa-ban12" class="btn btn-danger">Бан 12ч</button>
          <button id="qa-banperm" class="btn btn-danger">Бан навсегда</button>
          ${isBanned ? `<button id="qa-unban" class="btn btn-mint">Разбанить</button>` : ''}
          <button id="qa-add" class="btn btn-mint">+10 000 SU</button>
          <button id="qa-sub" class="btn btn-ghost">-5 000 SU</button>
        </div>

        <div style="font-weight:900;font-size:14px;margin-bottom:6px">Инвентарь (${inv.length})</div>
        <div style="max-height:140px;overflow-y:auto;background:var(--surface-2);border-radius:12px;padding:8px;margin-bottom:14px;font-size:12px">
          ${inv.length === 0 ? '<span style="color:var(--sub)">Пусто</span>' : inv.map(it => `<span class="pill pill-id" style="margin:3px">${esc(it.skinId)}</span>`).join('')}
        </div>

        <div style="font-weight:900;font-size:14px;margin-bottom:6px">Последние действия игрока (включая вход в админ-панель)</div>
        <div style="max-height:240px;overflow-y:auto">
          ${logs.length === 0 ? '<div style="color:var(--sub);font-size:12.5px">Действий за последние 3 дня нет</div>' : logs.map(l => `
            <div class="log-row cat-${esc(l.category)}">
              <div class="row-between">
                <strong>${esc(l.action)}</strong>
                <span style="font-size:11px;color:var(--sub)">${fmtTime(l.created_at)}</span>
              </div>
              ${l.details ? `<div style="color:var(--sub);font-size:11.5px;margin-top:2px">${esc(l.details)}</div>` : ''}
            </div>`).join('')}
        </div>`;

      $modalBg.classList.remove('hidden');
      document.getElementById('md-cls').onclick = closeModal;
      document.getElementById('qa-ban12').onclick = async () => {
        const reason = prompt('Причина бана на 12ч:', 'получил несанкционированный доступ к админ панели');
        if (reason !== null) { await runConsole(`ban ${a.id} 12h ${reason}`); inspectAccount(a.id); }
      };
      document.getElementById('qa-banperm').onclick = async () => {
        const reason = prompt('Причина вечного бана:', 'нарушение правил ShiftUp');
        if (reason !== null) { await runConsole(`ban ${a.id} perm ${reason}`); inspectAccount(a.id); }
      };
      const ub = document.getElementById('qa-unban');
      if (ub) ub.onclick = async () => { await runConsole(`unban ${a.id}`); inspectAccount(a.id); };
      document.getElementById('qa-add').onclick = async () => { await runConsole(`add ${a.id} 10000`); inspectAccount(a.id); };
      document.getElementById('qa-sub').onclick = async () => { await runConsole(`minus ${a.id} 5000`); inspectAccount(a.id); };
    } catch (e) {
      toast(e.message, true);
    }
  }

  function renderTabBody() {
    const body = document.getElementById('tab-body');
    if (!body || !overview) return;

    if (activeTab === 'console') {
      body.innerHTML = `
        <div class="card">
          <div class="row" style="margin-bottom:10px">
            ${['help', 'online', 'stats', 'logs', 'clearlogs', 'clear'].map(q =>
              `<button class="btn btn-ghost" style="padding:6px 11px;font-size:11.5px;font-family:monospace" data-qc="${q}">${q}</button>`).join('')}
          </div>
          <div class="term">
            <div id="term-out" class="term-out">${consoleLines.map(l => `<div class="${l.cls}">${esc(l.txt)}</div>`).join('')}</div>
            <div class="row" style="flex-wrap:nowrap">
              <input id="cmd-in" class="inp" style="font-family:monospace;font-size:13px" placeholder="ban 1234567 12h получил несанкционированный доступ к админ панели" />
              <button id="cmd-go" class="btn btn-mint" style="flex-shrink:0">RUN</button>
            </div>
          </div>
        </div>`;
      const out = document.getElementById('term-out'); out.scrollTop = out.scrollHeight;
      body.querySelectorAll('[data-qc]').forEach(b => b.onclick = () => runConsole(b.dataset.qc));
      const run = () => { const v = document.getElementById('cmd-in').value; document.getElementById('cmd-in').value = ''; runConsole(v); };
      document.getElementById('cmd-go').onclick = run;
      document.getElementById('cmd-in').onkeydown = e => { if (e.key === 'Enter') run(); };
    }

    else if (activeTab === 'accounts') {
      const list = (overview.accounts || []).filter(a => {
        const isBan = a.ban_until === -1 || a.ban_until > Date.now();
        if (accFilter === 'online' && !a.online) return false;
        if (accFilter === 'banned' && !isBan) return false;
        if (accSearch) {
          const q = accSearch.toLowerCase();
          if (!String(a.id).includes(q) && !String(a.nickname || '').toLowerCase().includes(q)) return false;
        }
        return true;
      });
      body.innerHTML = `
        <div class="card">
          <div class="row" style="margin-bottom:12px">
            <input id="ac-q" class="inp" style="flex:1;min-width:180px" placeholder="Поиск по ID или никнейму..." value="${esc(accSearch)}" />
            <button class="btn ${accFilter==='all'?'':'btn-ghost'}" data-af="all">Все (${(overview.accounts||[]).length})</button>
            <button class="btn ${accFilter==='online'?'btn-mint':'btn-ghost'}" data-af="online">Онлайн</button>
            <button class="btn ${accFilter==='banned'?'btn-danger':'btn-ghost'}" data-af="banned">В бане</button>
          </div>
          ${list.length === 0 ? '<div style="color:var(--sub);text-align:center;padding:24px">Аккаунтов не найдено</div>' : list.map(a => {
            const isBan = a.ban_until === -1 || a.ban_until > Date.now();
            return `<div class="acc-row ${isBan ? 'banned' : ''}" data-aid="${a.id}">
              <div>
                <div style="font-weight:900;font-size:14.5px">
                  ${esc(a.nickname)}
                  <span class="pill pill-id">ID ${a.id}</span>
                  ${a.online ? '<span class="pill pill-on">Онлайн</span>' : ''}
                  ${isBan ? '<span class="pill pill-ban">БАН</span>' : ''}
                  ${a.hasAdminAlert ? '<span class="pill pill-adm">Вход в админку</span>' : ''}
                </div>
                <div style="font-size:11.5px;color:var(--sub);margin-top:3px">Скинов: ${a.invCount || 0} • Кейсов: ${a.casesOpened || 0} • Игр: ${a.gamesPlayed || 0}</div>
              </div>
              <div style="text-align:right">
                <div style="font-weight:900;color:var(--gold);font-size:15px">${fmt(a.balance)} SU</div>
                <div style="font-size:11px;color:var(--sub)">${fmtTime(a.last_seen_at)}</div>
              </div>
            </div>`;
          }).join('')}
        </div>`;

      const qEl = document.getElementById('ac-q');
      qEl.oninput = e => { accSearch = e.target.value; renderTabBody(); const n = document.getElementById('ac-q'); n.focus(); n.setSelectionRange(accSearch.length, accSearch.length); };
      body.querySelectorAll('[data-af]').forEach(b => b.onclick = () => { accFilter = b.dataset.af; renderTabBody(); });
      body.querySelectorAll('[data-aid]').forEach(el => el.onclick = () => inspectAccount(el.dataset.aid));
    }

    else if (activeTab === 'logs') {
      const logs = (overview.logs || []).filter(l => {
        if (logFilter === 'admin' && l.category !== 'admin_attempt' && l.category !== 'admin_ok') return false;
        if (logFilter === 'ban' && l.category !== 'ban') return false;
        if (logFilter === 'auth' && l.category !== 'auth' && l.category !== 'session') return false;
        if (logSearch) {
          const q = logSearch.toLowerCase();
          const hay = `${l.account_id} ${l.nickname} ${l.action} ${l.details}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      body.innerHTML = `
        <div class="card">
          <div class="row-between" style="margin-bottom:10px">
            <div style="font-weight:900;font-size:15px">Логи событий (автоочистка каждые 3 дня)</div>
            <button id="lg-clr" class="btn btn-ghost" style="padding:6px 11px;font-size:12px">Очистить логи</button>
          </div>
          <div class="row" style="margin-bottom:12px">
            <input id="lg-q" class="inp" style="flex:1;min-width:180px" placeholder="Фильтр по ID, нику, событию..." value="${esc(logSearch)}" />
            <button class="btn ${logFilter==='all'?'':'btn-ghost'}" data-lf="all">Все</button>
            <button class="btn ${logFilter==='admin'?'btn-danger':'btn-ghost'}" data-lf="admin">Админка</button>
            <button class="btn ${logFilter==='ban'?'btn-danger':'btn-ghost'}" data-lf="ban">Баны</button>
            <button class="btn ${logFilter==='auth'?'btn-mint':'btn-ghost'}" data-lf="auth">Сессии и входы</button>
          </div>
          ${logs.length === 0 ? '<div style="color:var(--sub);text-align:center;padding:24px">Логов пока нет</div>' : logs.map(l => `
            <div class="log-row cat-${esc(l.category)}">
              <div class="row-between">
                <div>
                  <span class="pill pill-id">ID ${l.account_id || 0}</span>
                  <strong>${esc(l.nickname || 'Guest')}</strong> — ${esc(l.action)}
                </div>
                <span style="font-size:11px;color:var(--sub)">${fmtTime(l.created_at)}</span>
              </div>
              ${l.details ? `<div style="color:var(--sub);font-size:11.5px;margin-top:3px">${esc(l.details)}</div>` : ''}
            </div>`).join('')}
        </div>`;
      const qEl = document.getElementById('lg-q');
      qEl.oninput = e => { logSearch = e.target.value; renderTabBody(); const n = document.getElementById('lg-q'); n.focus(); n.setSelectionRange(logSearch.length, logSearch.length); };
      body.querySelectorAll('[data-lf]').forEach(b => b.onclick = () => { logFilter = b.dataset.lf; renderTabBody(); });
      document.getElementById('lg-clr').onclick = () => runConsole('clearlogs');
    }

    else if (activeTab === 'stats') {
      const st = overview.stats || {};
      const sessions = overview.recentSessions || [];
      body.innerHTML = `
        <div class="card">
          <div style="font-weight:900;font-size:16px;margin-bottom:12px">Статистика сайта и сессий</div>
          <div class="kpi-grid">
            <div class="kpi"><div class="kpi-lbl">Онлайн сейчас</div><div class="kpi-val" style="color:var(--mint)">${st.realOnline || 0}</div></div>
            <div class="kpi"><div class="kpi-lbl">Средний онлайн</div><div class="kpi-val">${(st.avgOnline || 0).toFixed(1)}</div></div>
            <div class="kpi"><div class="kpi-lbl">Пиковый онлайн</div><div class="kpi-val" style="color:var(--gold)">${st.peakOnline || 0}</div></div>
            <div class="kpi"><div class="kpi-lbl">Средняя сессия</div><div class="kpi-val">${fmtDur(st.avgSessionSec)}</div></div>
            <div class="kpi"><div class="kpi-lbl">Макс. сессия</div><div class="kpi-val">${fmtDur(st.maxSessionSec)}</div></div>
            <div class="kpi"><div class="kpi-lbl">Хранилище БД</div><div class="kpi-val" style="font-size:15px;color:var(--mint)">${esc(st.storageMode || 'Vault')}</div></div>
          </div>
          <div style="font-weight:900;font-size:14px;margin:10px 0 8px">Последние завершённые сессии</div>
          ${sessions.length === 0 ? '<div style="color:var(--sub);font-size:13px">Сессий пока нет</div>' : sessions.map(ss => `
            <div class="log-row cat-auth">
              <div class="row-between">
                <div><span class="pill pill-id">ID ${ss.account_id || 0}</span> <strong>${esc(ss.nickname || 'Guest')}</strong></div>
                <span style="font-weight:900;color:var(--mint)">${fmtDur(ss.duration_sec)}</span>
              </div>
              <div style="font-size:11px;color:var(--sub);margin-top:2px">Старт: ${fmtTime(ss.started_at)} • Выход: ${fmtTime(ss.ended_at)}</div>
            </div>`).join('')}
        </div>`;
    }
  }

  function render() {
    if (!token) { renderLogin(); return; }
    const st = overview?.stats || {};
    $root.innerHTML = `
      <div class="wrap">
        <div class="topbar">
          <div class="brand">
            <span>admin.shiftup</span>
            <span class="brand-badge"><span class="pulse"></span>${st.realOnline || 0} онлайн</span>
          </div>
          <div class="row">
            <button id="tb-ref" class="btn btn-ghost">Обновить</button>
            <button id="tb-out" class="btn btn-danger">Выход</button>
          </div>
        </div>

        <div class="kpi-grid">
          <div class="kpi">
            <div class="kpi-lbl">Реальный онлайн</div>
            <div class="kpi-val" style="color:var(--mint)">${st.realOnline || 0}</div>
            <div class="kpi-sub">Сред: ${(st.avgOnline || 0).toFixed(1)} • Пик: ${st.peakOnline || 0}</div>
          </div>
          <div class="kpi">
            <div class="kpi-lbl">Длительность 1 сессии</div>
            <div class="kpi-val">${fmtDur(st.avgSessionSec)}</div>
            <div class="kpi-sub">Макс: ${fmtDur(st.maxSessionSec)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-lbl">Всего аккаунтов</div>
            <div class="kpi-val">${st.totalAccounts || 0}</div>
            <div class="kpi-sub" style="color:var(--danger)">Забанено: ${st.bannedCount || 0}</div>
          </div>
          <div class="kpi">
            <div class="kpi-lbl">Событий в логах</div>
            <div class="kpi-val">${(overview?.logs || []).length}</div>
            <div class="kpi-sub">Автоочистка: 3 дня</div>
          </div>
        </div>

        <div class="tabs">
          <button class="tab-btn ${activeTab==='console'?'active':''}" data-t="console">Консоль</button>
          <button class="tab-btn ${activeTab==='accounts'?'active':''}" data-t="accounts">Аккаунты</button>
          <button class="tab-btn ${activeTab==='logs'?'active':''}" data-t="logs">Логи</button>
          <button class="tab-btn ${activeTab==='stats'?'active':''}" data-t="stats">Статистика</button>
        </div>

        <div id="tab-body"></div>
      </div>`;

    document.getElementById('tb-ref').onclick = async () => { await loadOverview(); render(); toast('Обновлено'); };
    document.getElementById('tb-out').onclick = () => { token = ''; sessionStorage.removeItem('su_adm_token'); render(); };
    document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { activeTab = b.dataset.t; render(); });

    renderTabBody();
    clearInterval(refreshTimer);
    refreshTimer = setInterval(async () => {
      if (!token || !$modalBg.classList.contains('hidden')) return;
      await loadOverview();
      if (activeTab === 'stats') render();
    }, 8000);
  }

  if (token) loadOverview().then(() => render());
  else render();
})();
