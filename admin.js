(() => {
  const $root = document.getElementById('root');
  const $modalBg = document.getElementById('modal-bg');
  const $modalBox = document.getElementById('modal-box');
  const $toasts = document.getElementById('toasts');

  let serverUrl = (window.SHIFTUP_ADMIN_SERVER || localStorage.getItem('su_adm_srv') || '').replace(/\/+$/, '');
  let token = sessionStorage.getItem('su_adm_token') || '';
  let activeTab = 'console'; // console, accounts, logs, stats
  let overview = null;
  let accSearch = '', accFilter = 'all';
  let logFilter = 'all', logSearch = '';
  let itemSearch = '', itemRar = 'ALL';
  let refreshTimer = null;

  const consoleLines = [
    { txt: 'admin.shiftup Control Console v1.0', cls: 't-sys' },
    { txt: 'Команды: /help, /items, /inv <ID>, /give <ID> <skin_id>, /giveall <ID>, /take <ID> <skin_id|all>, /ban, /unban, /id, /add, /balans, /minus, /delete, /reset_password, /testmail', cls: 't-sys' }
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
  function blueCheckBadge(showLabel = true) {
    const svg = '<svg viewBox="0 0 24 24" width="15" height="15" style="display:inline-block;vertical-align:middle;flex-shrink:0"><circle cx="12" cy="12" r="11" fill="#2563EB"/><path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    if (!showLabel) return `<span title="Согласен на рекламную рассылку" style="display:inline-flex;align-items:center">${svg}</span>`;
    return `<div style="display:inline-flex;align-items:center;gap:5px;background:rgba(37,99,235,0.18);border:1px solid rgba(59,130,246,0.55);color:#60A5FA;font-size:11px;font-weight:800;padding:2px 8px 2px 5px;border-radius:999px;margin-bottom:5px">${svg}<span>Рекламная рассылка</span></div>`;
  }
  const RAR_META = {
    COMMON:    { ru: 'Базовый',     col: '#64748B' },
    RARE:      { ru: 'Редкий',      col: '#2563EB' },
    EPIC:      { ru: 'Эпический',   col: '#8B5CF6' },
    LEGENDARY: { ru: 'Легендарный', col: '#EC4899' },
    MYTHIC:    { ru: 'Мифический',  col: '#F59E0B' }
  };
  function findCatalogSkin(sid) {
    const list = (overview && overview.catalog) || [];
    return list.find(x => String(x.id).toLowerCase() === String(sid || '').toLowerCase()) || null;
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
    serverUrl = (window.SHIFTUP_ADMIN_SERVER || 'https://opencode27-shiftup-server.onrender.com').replace(/\/+$/, '');
    $root.innerHTML = `
      <div class="wrap">
        <div class="card login-box">
          <div class="brand" style="justify-content:center;margin-bottom:6px">
            <span>admin.shiftup</span>
            <span class="brand-badge">v1.0</span>
          </div>
          <div style="text-align:center;color:var(--sub);font-size:13px;margin-bottom:18px">Вход в панель управления</div>

          <div style="font-size:12px;color:var(--sub);font-weight:700;margin-bottom:4px">Логин</div>
          <input id="lg-user" class="inp" value="admin" autocomplete="username" style="margin-bottom:10px" />

          <div style="font-size:12px;color:var(--sub);font-weight:700;margin-bottom:4px">Пароль</div>
          <input id="lg-pass" class="inp" type="password" placeholder="Введи пароль администратора" autocomplete="current-password" style="margin-bottom:12px" />

          <div id="lg-err" class="hidden" style="color:var(--danger);font-size:12.5px;font-weight:800;margin-bottom:10px"></div>
          <button id="lg-go" class="btn" style="width:100%;padding:12px">Войти</button>
        </div>
      </div>`;

    const doLogin = async () => {
      const login = (document.getElementById('lg-user').value || '').trim();
      const password = document.getElementById('lg-pass').value;
      const errEl = document.getElementById('lg-err');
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
          btn.disabled = false; btn.textContent = 'Войти';
          return;
        }
        token = data.token;
        sessionStorage.setItem('su_adm_token', token);
        await loadOverview();
        render();
      } catch (e) {
        errEl.textContent = 'Сервер недоступен или просыпается (~30 сек). Попробуй ещё раз.';
        errEl.classList.remove('hidden');
        btn.disabled = false; btn.textContent = 'Войти';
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
    if (clean.toLowerCase() === 'clear' || clean.toLowerCase() === '/clear') {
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
            ${a.marketingOptIn ? blueCheckBadge(true) : ''}
            <div style="font-size:19px;font-weight:900">${esc(a.nickname)} <span style="color:var(--accent);font-size:15px">(ранг: ${esc(a.rank || 'Новичок')})</span> <span class="pill pill-id">ID ${a.id}</span></div>
            <div style="font-size:13px;color:var(--mint);font-weight:700;margin-top:3px">${esc(a.email || a.email_lower || 'почта не указана')}</div>
            <div style="font-size:12px;color:var(--sub);margin-top:3px">IP: <code style="color:var(--txt)">${esc(a.ip || 'неизвестен')}</code> ${a.ipBanned ? '<span class="pill pill-ban">IP ЗАБАНЕН</span>' : ''} • IMEI: ${a.imeiEncrypted ? '🔐 зашифрован (соль)' : 'нет данных'}</div>
            <div style="font-size:11.5px;color:var(--sub);margin-top:2px">Последний вход: ${fmtTime(a.last_seen_at)}</div>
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
          ${isBanned ? `<button id="qa-unban" class="btn btn-mint">Разбанить аккаунт</button>` : ''}
          ${(isBanned && a.ipBanned) ? `<button id="qa-unbanall" class="btn btn-mint">Разбанить всё (акк + IP)</button>` : ''}
          <button id="qa-add" class="btn btn-mint">+10 000 SU</button>
          <button id="qa-sub" class="btn btn-ghost">-5 000 SU</button>
          <button id="qa-rank" class="btn btn-ghost">Сменить ранг</button>
          ${a.ip ? (a.ipBanned ? `<button id="qa-unbanip" class="btn btn-mint">Разбанить IP</button>` : `<button id="qa-banip" class="btn btn-danger">Бан IP</button>`) : ''}
          <button id="qa-resetpass" class="btn btn-ghost">Сменить пароль</button>
          <button id="qa-delacc" class="btn btn-danger">Удалить аккаунт</button>
        </div>

        <div class="row-between" style="margin-bottom:6px">
          <div style="font-weight:900;font-size:14px">Инвентарь игрока (${inv.length} шт. • <span style="color:var(--gold)">${fmt(inv.reduce((s, it) => s + (findCatalogSkin(it.skinId)?.price || 0), 0))} SU</span>)</div>
          <div class="row" style="gap:6px">
            <button id="qa-giveall" class="btn btn-mint" style="padding:4px 9px;font-size:11px">+ Все 55</button>
            ${inv.length ? '<button id="qa-clearinv" class="btn btn-danger" style="padding:4px 9px;font-size:11px">Очистить</button>' : ''}
          </div>
        </div>
        <div class="row" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">
          <select id="qa-skin-sel" class="inp" style="flex:2;min-width:170px;padding:8px 10px;font-size:12.5px">
            ${((overview && overview.catalog) || []).map(sk => {
              const rm = RAR_META[sk.rar] || { ru: sk.rar };
              return `<option value="${esc(sk.id)}">${esc(sk.id)} — ${esc(sk.ru)} [${rm.ru}] (${fmt(sk.price)} SU)</option>`;
            }).join('')}
          </select>
          <input id="qa-skin-qty" class="inp" type="number" min="1" max="20" value="1" style="width:62px;padding:8px;font-size:12.5px;text-align:center" />
          <button id="qa-give-one" class="btn btn-mint" style="padding:8px 12px;font-size:12px">Выдать</button>
        </div>
        <div style="max-height:190px;overflow-y:auto;background:var(--surface-2);border-radius:12px;padding:8px;margin-bottom:14px;font-size:12px">
          ${inv.length === 0 ? '<span style="color:var(--sub)">Инвентарь пуст</span>' : inv.map(it => {
            const sk = findCatalogSkin(it.skinId);
            const rm = sk ? (RAR_META[sk.rar] || { ru: sk.rar, col: '#64748B' }) : { ru: '?', col: '#64748B' };
            return `<div class="row-between" style="padding:5px 7px;border-radius:8px;background:rgba(255,255,255,0.03);border-left:3px solid ${rm.col};margin-bottom:4px">
              <div style="min-width:0">
                <strong style="font-size:12.5px">${esc(sk ? sk.ru : it.skinId)}</strong>
                <span class="pill pill-id" style="margin-left:4px;font-size:10px">${esc(it.skinId)}</span>
                <span style="font-size:11px;color:${rm.col};font-weight:800;margin-left:4px">${rm.ru}</span>
                <span style="font-size:11px;color:var(--gold);font-weight:800;margin-left:6px">${sk ? fmt(sk.price) + ' SU' : ''}</span>
              </div>
              <button class="btn btn-danger" style="padding:3px 8px;font-size:11px;flex-shrink:0" data-rm-uid="${esc(it.uid || '')}" data-rm-sid="${esc(it.skinId)}">×</button>
            </div>`;
          }).join('')}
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
      if (ub) ub.onclick = async () => {
        const res = await api('/api/site-admin/unban', 'POST', { target: String(a.id), mode: 'account' });
        if (res && res.ok) { toast(res.lines?.[0] || 'Аккаунт разбанен'); await loadOverview(); render(); inspectAccount(a.id); }
        else toast(res?.error || 'Ошибка разбана', true);
      };
      const uba = document.getElementById('qa-unbanall');
      if (uba) uba.onclick = async () => {
        const res = await api('/api/site-admin/unban', 'POST', { target: String(a.id), mode: 'all' });
        if (res && res.ok) { toast(res.lines?.[0] || 'Аккаунт и IP разбанены'); await loadOverview(); render(); inspectAccount(a.id); }
        else toast(res?.error || 'Ошибка разбана', true);
      };
      document.getElementById('qa-add').onclick = async () => { await runConsole(`add ${a.id} 10000`); inspectAccount(a.id); };
      document.getElementById('qa-sub').onclick = async () => { await runConsole(`minus ${a.id} 5000`); inspectAccount(a.id); };
      document.getElementById('qa-rank').onclick = async () => {
        const nextR = prompt('Введи новый ранг (или auto для автоматического):', a.customRank || a.rank || '');
        if (nextR !== null && nextR.trim()) { await runConsole(`rank ${a.id} ${nextR.trim()}`); inspectAccount(a.id); }
      };
      const bip = document.getElementById('qa-banip');
      if (bip) bip.onclick = async () => {
        const dur = prompt(`Бан IP ${a.ip}. Введи срок (например 30m, 12h, 7d) или ОСТАВЬ ПУСТЫМ чтобы забанить НАВСЕГДА:`, '');
        if (dur === null) return;
        const reason = prompt('Причина IP-бана:', 'нарушение правил ShiftUp');
        if (reason === null) return;
        const res = await api('/api/site-admin/ip-ban', 'POST', { target: a.ip, duration: dur.trim(), reason: reason.trim() });
        if (res && res.ok) { toast(res.lines?.[0] || 'IP забанен'); await loadOverview(); render(); inspectAccount(a.id); }
        else toast(res?.error || 'Ошибка IP-бана', true);
      };
      const ubip = document.getElementById('qa-unbanip');
      if (ubip) ubip.onclick = async () => {
        const res = await api('/api/site-admin/ip-unban', 'POST', { ip: a.ip });
        if (res && res.ok) { toast(`IP ${a.ip} разбанен`); await loadOverview(); render(); inspectAccount(a.id); }
        else toast(res?.error || 'Ошибка', true);
      };
      document.getElementById('qa-resetpass').onclick = async () => {
        const np = prompt(`Принудительная смена пароля для ${a.nickname} (ID ${a.id}). Введи новый пароль (6–32 симв.) или ОСТАВЬ ПУСТЫМ, чтобы сгенерировать случайный:`, '');
        if (np === null) return;
        const res = await api('/api/site-admin/reset-password', 'POST', { target: String(a.id), newPassword: np.trim() });
        if (res && res.ok) {
          alert(`Новый пароль для ${a.nickname} (ID ${a.id}):\n\n${res.newPassword}\n\nСохрани и передай игроку.`);
          toast('Пароль изменён');
          await loadOverview();
          render();
          inspectAccount(a.id);
        } else {
          toast(res?.error || 'Ошибка смены пароля', true);
        }
      };
      const giveOneBtn = document.getElementById('qa-give-one');
      if (giveOneBtn) giveOneBtn.onclick = async () => {
        const skinId = document.getElementById('qa-skin-sel').value;
        const count = Math.max(1, Math.min(20, Number(document.getElementById('qa-skin-qty').value) || 1));
        const res = await api('/api/site-admin/give-item', 'POST', { target: String(a.id), skinId, count });
        if (res && res.ok) { toast(res.lines?.[0] || 'Предмет выдан'); await loadOverview(); render(); inspectAccount(a.id); }
        else toast(res?.error || 'Ошибка выдачи', true);
      };
      const giveAllBtn = document.getElementById('qa-giveall');
      if (giveAllBtn) giveAllBtn.onclick = async () => {
        if (!confirm(`Выдать ВСЕ 55 скинов игроку ${a.nickname} (ID ${a.id})?`)) return;
        const res = await api('/api/site-admin/give-item', 'POST', { target: String(a.id), giveAll: true });
        if (res && res.ok) { toast('Выданы все 55 предметов'); await loadOverview(); render(); inspectAccount(a.id); }
        else toast(res?.error || 'Ошибка', true);
      };
      const clearInvBtn = document.getElementById('qa-clearinv');
      if (clearInvBtn) clearInvBtn.onclick = async () => {
        if (!confirm(`Очистить весь инвентарь игрока ${a.nickname} (ID ${a.id})?`)) return;
        const res = await api('/api/site-admin/remove-item', 'POST', { target: String(a.id), clearAll: true });
        if (res && res.ok) { toast('Инвентарь очищен'); await loadOverview(); render(); inspectAccount(a.id); }
        else toast(res?.error || 'Ошибка', true);
      };
      $modalBox.querySelectorAll('[data-rm-sid]').forEach(btn => {
        btn.onclick = async () => {
          const res = await api('/api/site-admin/remove-item', 'POST', {
            target: String(a.id),
            uid: btn.dataset.rmUid || '',
            skinId: btn.dataset.rmSid || ''
          });
          if (res && res.ok) { toast('Предмет удалён'); await loadOverview(); render(); inspectAccount(a.id); }
          else toast(res?.error || 'Ошибка', true);
        };
      });

      document.getElementById('qa-delacc').onclick = async () => {
        if (!confirm(`Точно удалить аккаунт ${a.nickname} (ID ${a.id})? Восстановить его будет нельзя!`)) return;
        const res = await api('/api/site-admin/delete-account', 'POST', { target: String(a.id) });
        if (res && res.ok) {
          toast(`Аккаунт ${a.nickname} удалён`);
          closeModal();
          await loadOverview();
          render();
        } else {
          toast(res?.error || 'Ошибка удаления', true);
        }
      };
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
            ${['/help', '/items', '/online', '/ipbans', '/stats', '/logs', '/clear'].map(q =>
              `<button class="btn btn-ghost" style="padding:6px 11px;font-size:11.5px;font-family:monospace" data-qc="${q}">${q}</button>`).join('')}
          </div>
          <div class="term">
            <div id="term-out" class="term-out">${consoleLines.map(l => `<div class="${l.cls}">${esc(l.txt)}</div>`).join('')}</div>
            <div class="row" style="flex-wrap:nowrap">
              <input id="cmd-in" class="inp" style="font-family:monospace;font-size:13px" placeholder="/give 1234567 su_m11  •  /inv 1234567  •  /items mythic  •  /ban 1234567 12h" />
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
        if (accFilter === 'marketing' && !a.marketingOptIn) return false;
        if (accSearch) {
          const q = accSearch.toLowerCase();
          const hay = `${a.id} ${a.nickname || ''} ${a.email || ''} ${a.ip || ''} ${a.rank || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      body.innerHTML = `
        <div class="card">
          <div class="row" style="margin-bottom:12px">
            <input id="ac-q" class="inp" style="flex:1;min-width:180px" placeholder="Поиск по ID, нику, почте, IP или рангу..." value="${esc(accSearch)}" />
            <button class="btn ${accFilter==='all'?'':'btn-ghost'}" data-af="all">Все (${(overview.accounts||[]).length})</button>
            <button class="btn ${accFilter==='online'?'btn-mint':'btn-ghost'}" data-af="online">Онлайн</button>
            <button class="btn ${accFilter==='banned'?'btn-danger':'btn-ghost'}" data-af="banned">В бане</button>
            <button class="btn ${accFilter==='marketing'?'':'btn-ghost'}" style="${accFilter==='marketing'?'background:#2563EB;color:#fff':''}" data-af="marketing">✓ Рассылка (${(overview.accounts||[]).filter(x => x.marketingOptIn).length})</button>
          </div>
          ${list.length === 0 ? '<div style="color:var(--sub);text-align:center;padding:24px">Аккаунтов не найдено</div>' : list.map(a => {
            const isBan = a.ban_until === -1 || a.ban_until > Date.now();
            const rankTxt = a.rank || 'Новичок';
            const emailTxt = a.email || 'почта не указана';
            return `<div class="acc-row ${isBan ? 'banned' : ''}" data-aid="${a.id}">
              <div>
                ${a.marketingOptIn ? blueCheckBadge(true) : ''}
                <div style="font-weight:900;font-size:14.5px;display:flex;flex-wrap:wrap;align-items:center;gap:6px">
                  <span>${esc(a.nickname)} <span style="color:var(--accent);font-weight:800">(ранг: ${esc(rankTxt)})</span></span>
                  <span class="pill pill-id">ID ${a.id}</span>
                  ${a.online ? '<span class="pill pill-on">Онлайн</span>' : ''}
                  ${isBan ? '<span class="pill pill-ban">БАН</span>' : ''}
                  ${a.ipBanned ? '<span class="pill pill-ban">IP БАН</span>' : ''}
                  ${a.hasAdminAlert ? '<span class="pill pill-adm">Вход в админку</span>' : ''}
                </div>
                <div style="font-size:13px;color:var(--mint);font-weight:700;margin-top:3px;word-break:break-all">${esc(emailTxt)}</div>
                <div style="font-size:11.5px;color:var(--sub);margin-top:3px">IP: <code style="color:var(--txt)">${esc(a.ip || 'неизвестен')}</code> • IMEI: ${a.imeiEncrypted ? '🔐 зашифрован (соль)' : '—'}</div>
                <div style="font-size:11.5px;color:var(--sub);margin-top:2px">Скинов: ${a.invCount || 0} • Кейсов: ${a.casesOpened || 0} • Игр: ${a.gamesPlayed || 0}</div>
              </div>
              <div style="text-align:right;display:flex;flex-direction:column;align-items:flex-end;gap:5px">
                <div style="font-weight:900;color:var(--gold);font-size:15px">${fmt(a.balance)} SU</div>
                <div style="font-size:11px;color:var(--sub)">${fmtTime(a.last_seen_at)}</div>
                ${(isBan || a.ipBanned) ? `<button class="btn btn-mint" style="padding:5px 10px;font-size:11.5px" data-quick-unban="${a.id}">${(isBan && a.ipBanned) ? 'Разбанить всё' : (a.ipBanned ? 'Разбанить IP' : 'Разбанить')}</button>` : ''}
              </div>
            </div>`;
          }).join('')}
        </div>`;

      const qEl = document.getElementById('ac-q');
      qEl.oninput = e => { accSearch = e.target.value; renderTabBody(); const n = document.getElementById('ac-q'); n.focus(); n.setSelectionRange(accSearch.length, accSearch.length); };
      body.querySelectorAll('[data-af]').forEach(b => b.onclick = () => { accFilter = b.dataset.af; renderTabBody(); });
      body.querySelectorAll('[data-quick-unban]').forEach(btn => {
        btn.onclick = async e => {
          e.stopPropagation();
          const aid = btn.dataset.quickUnban;
          const res = await api('/api/site-admin/unban', 'POST', { target: aid, mode: 'all' });
          if (res && res.ok) { toast(res.lines?.[0] || 'Разбанен'); await loadOverview(); render(); }
          else toast(res?.error || 'Ошибка разбана', true);
        };
      });
      body.querySelectorAll('[data-aid]').forEach(el => el.onclick = () => inspectAccount(el.dataset.aid));
    }

    else if (activeTab === 'items') {
      const cat = overview.catalog || [];
      const filtered = cat.filter(sk => {
        if (itemRar !== 'ALL' && sk.rar !== itemRar) return false;
        if (itemSearch) {
          const q = itemSearch.toLowerCase();
          const hay = `${sk.id} ${sk.ru} ${sk.en} ${sk.cat} ${sk.rar}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      body.innerHTML = `
        <div class="card">
          <div class="row-between" style="margin-bottom:10px">
            <div style="font-weight:900;font-size:15px">Каталог всех предметов (${filtered.length} / ${cat.length})</div>
            <span style="font-size:11.5px;color:var(--sub)">Консоль: <code>/give ID skin_id</code></span>
          </div>
          <div class="row" style="margin-bottom:10px;flex-wrap:wrap">
            <input id="it-q" class="inp" style="flex:1;min-width:170px" placeholder="Поиск по ID (su_m11) или названию..." value="${esc(itemSearch)}" />
            <button class="btn ${itemRar==='ALL'?'':'btn-ghost'}" data-ir="ALL">Все</button>
            ${Object.entries(RAR_META).map(([k, m]) =>
              `<button class="btn ${itemRar===k?'':'btn-ghost'}" style="${itemRar===k?'background:'+m.col+';color:#fff':''}" data-ir="${k}">${m.ru}</button>`
            ).join('')}
          </div>
          ${filtered.length === 0 ? '<div style="color:var(--sub);text-align:center;padding:24px">Предметов не найдено</div>' : filtered.map(sk => {
            const rm = RAR_META[sk.rar] || { ru: sk.rar, col: '#64748B' };
            return `<div class="acc-row" style="cursor:default;border-left:4px solid ${rm.col}">
              <div>
                <div style="font-weight:900;font-size:14px;display:flex;flex-wrap:wrap;align-items:center;gap:6px">
                  <span>${esc(sk.ru)}</span>
                  <span class="pill pill-id">${esc(sk.id)}</span>
                  <span class="pill" style="background:${rm.col}28;color:${rm.col}">${rm.ru}</span>
                </div>
                <div style="font-size:11.5px;color:var(--sub);margin-top:2px">${esc(sk.en)} • ${esc(sk.cat)}</div>
              </div>
              <div class="row" style="gap:8px">
                <div style="font-weight:900;color:var(--gold);font-size:14px">${fmt(sk.price)} SU</div>
                <button class="btn btn-mint" style="padding:6px 11px;font-size:12px" data-cat-give="${esc(sk.id)}" data-cat-name="${esc(sk.ru)}">Выдать игроку</button>
              </div>
            </div>`;
          }).join('')}
        </div>`;

      const iq = document.getElementById('it-q');
      iq.oninput = e => { itemSearch = e.target.value; renderTabBody(); const n = document.getElementById('it-q'); n.focus(); n.setSelectionRange(itemSearch.length, itemSearch.length); };
      body.querySelectorAll('[data-ir]').forEach(b => b.onclick = () => { itemRar = b.dataset.ir; renderTabBody(); });
      body.querySelectorAll('[data-cat-give]').forEach(btn => {
        btn.onclick = async () => {
          const skinId = btn.dataset.catGive;
          const skinName = btn.dataset.catName;
          const target = prompt(`Кому выдать «${skinName}» (${skinId})? Введи ID, ник или почту игрока:`, '');
          if (!target || !target.trim()) return;
          const qtyRaw = prompt('Сколько штук выдать (1–20):', '1');
          if (qtyRaw === null) return;
          const count = Math.max(1, Math.min(20, Number(qtyRaw) || 1));
          const res = await api('/api/site-admin/give-item', 'POST', { target: target.trim(), skinId, count });
          if (res && res.ok) { toast(res.lines?.[0] || 'Предмет выдан'); await loadOverview(); render(); }
          else toast(res?.error || 'Не удалось выдать предмет', true);
        };
      });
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

    else if (activeTab === 'ipbans') {
      const bans = overview.ipBans || [];
      const bannedAccounts = (overview.accounts || []).filter(a => a.ban_until === -1 || a.ban_until > Date.now());
      body.innerHTML = `
        <div class="card" style="margin-bottom:14px;border-color:rgba(16,185,129,0.35)">
          <div style="font-weight:900;font-size:15px;margin-bottom:10px;color:var(--mint)">Быстрый разбан</div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <input id="ub-target" class="inp" style="flex:1.6;min-width:190px" placeholder="ID, ник, почта или IP-адрес..." />
            <button id="ub-all" class="btn btn-mint">Разбанить (акк + IP)</button>
            <button id="ub-acc" class="btn btn-ghost">Только аккаунт</button>
          </div>
          <div style="font-size:11.5px;color:var(--sub);margin-top:8px">Можно ввести ID игрока, никнейм, почту или IP — блокировка снимется сразу в реальном времени.</div>
        </div>

        <div class="card" style="margin-bottom:14px">
          <div style="font-weight:900;font-size:15px;margin-bottom:10px">Забаненные аккаунты (${bannedAccounts.length})</div>
          ${bannedAccounts.length === 0 ? '<div style="color:var(--sub);text-align:center;padding:18px">Забаненных аккаунтов нет</div>' : bannedAccounts.map(a => {
            const untilTxt = a.ban_until === -1 ? 'НАВСЕГДА' : ('до ' + fmtTime(Number(a.ban_until)));
            return `<div class="acc-row banned" style="cursor:default">
              <div>
                <div style="font-weight:900;font-size:14.5px;display:flex;flex-wrap:wrap;align-items:center;gap:6px">
                  <span>${esc(a.nickname)} <span style="color:var(--accent);font-weight:800">(ранг: ${esc(a.rank || 'Новичок')})</span></span>
                  <span class="pill pill-id">ID ${a.id}</span>
                  <span class="pill pill-ban">${esc(untilTxt)}</span>
                  ${a.ipBanned ? '<span class="pill pill-ban">IP БАН</span>' : ''}
                </div>
                <div style="font-size:12.5px;color:var(--mint);font-weight:700;margin-top:3px">${esc(a.email || 'почта не указана')}</div>
                <div style="font-size:11.5px;color:var(--sub);margin-top:2px">Причина: ${esc(a.ban_reason || '—')} • IP: <code>${esc(a.ip || 'неизвестен')}</code></div>
              </div>
              <div class="row" style="gap:6px">
                <button class="btn btn-mint" data-unban-acc="${a.id}" data-unban-mode="all">${a.ipBanned ? 'Разбанить всё' : 'Разбанить'}</button>
              </div>
            </div>`;
          }).join('')}
        </div>

        <div class="card" style="margin-bottom:14px">
          <div style="font-weight:900;font-size:15px;margin-bottom:10px">Забанить IP-адрес</div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <input id="ipb-target" class="inp" style="flex:1.4;min-width:170px" placeholder="IP (напр. 185.12.34.56) или ID / ник / почта" />
            <input id="ipb-dur" class="inp" style="flex:1;min-width:160px" placeholder="Срок (пусто = НАВСЕГДА, или 30m, 12h, 7d)" />
            <input id="ipb-reason" class="inp" style="flex:1.4;min-width:170px" placeholder="Причина (необязательно)" />
            <button id="ipb-go" class="btn btn-danger">Забанить IP</button>
          </div>
          <div style="font-size:11.5px;color:var(--sub);margin-top:8px">Если поле «Срок» оставить пустым — IP будет заблокирован <strong>навсегда</strong>. Если указать <code>30m</code>, <code>12h</code>, <code>7d</code> — на этот срок.</div>
        </div>

        <div class="card">
          <div style="font-weight:900;font-size:15px;margin-bottom:10px">Активные IP-баны (${bans.length})</div>
          ${bans.length === 0 ? '<div style="color:var(--sub);text-align:center;padding:18px">Забаненных IP нет</div>' : bans.map(b => {
            const isPerm = Number(b.ban_until) === -1;
            const untilTxt = isPerm ? 'НАВСЕГДА' : ('до ' + fmtTime(Number(b.ban_until)));
            return `<div class="acc-row banned" style="cursor:default">
              <div>
                <div style="font-weight:900;font-size:14.5px">
                  <code>${esc(b.ip)}</code>
                  <span class="pill pill-ban">${esc(untilTxt)}</span>
                </div>
                <div style="font-size:12px;color:var(--sub);margin-top:3px">Причина: ${esc(b.ban_reason || '—')} • Выдан: ${fmtTime(b.created_at)}</div>
              </div>
              <button class="btn btn-mint" data-unban-ip="${esc(b.ip)}">Разбанить IP</button>
            </div>`;
          }).join('')}
        </div>`;

      async function doQuickUnban(mode) {
        const target = document.getElementById('ub-target').value.trim();
        if (!target) { toast('Введи ID, ник, почту или IP для разбана', true); return; }
        const res = await api('/api/site-admin/unban', 'POST', { target, mode });
        if (res && res.ok) {
          toast(res.lines?.[0] || 'Разбанен');
          await loadOverview();
          render();
        } else {
          toast(res?.error || 'Не удалось разбанить', true);
        }
      }
      document.getElementById('ub-all').onclick = () => doQuickUnban('all');
      document.getElementById('ub-acc').onclick = () => doQuickUnban('account');
      document.getElementById('ub-target').onkeydown = e => { if (e.key === 'Enter') doQuickUnban('all'); };

      body.querySelectorAll('[data-unban-acc]').forEach(btn => {
        btn.onclick = async () => {
          const res = await api('/api/site-admin/unban', 'POST', { target: btn.dataset.unbanAcc, mode: btn.dataset.unbanMode || 'all' });
          if (res && res.ok) { toast(res.lines?.[0] || 'Аккаунт разбанен'); await loadOverview(); render(); }
          else toast(res?.error || 'Ошибка разбана', true);
        };
      });

      document.getElementById('ipb-go').onclick = async () => {
        const target = document.getElementById('ipb-target').value.trim();
        const duration = document.getElementById('ipb-dur').value.trim();
        const reason = document.getElementById('ipb-reason').value.trim();
        if (!target) { toast('Укажи IP или ID/ник/почту игрока', true); return; }
        const res = await api('/api/site-admin/ip-ban', 'POST', { target, duration, reason });
        if (res && res.ok) {
          toast(res.lines?.[0] || 'IP забанен');
          await loadOverview();
          render();
        } else {
          toast(res?.error || 'Не удалось забанить IP', true);
        }
      };

      body.querySelectorAll('[data-unban-ip]').forEach(btn => {
        btn.onclick = async () => {
          const ip = btn.dataset.unbanIp;
          const res = await api('/api/site-admin/ip-unban', 'POST', { ip });
          if (res && res.ok) { toast(`IP ${ip} разбанен`); await loadOverview(); render(); }
          else toast(res?.error || 'Ошибка', true);
        };
      });
    }

    else if (activeTab === 'broadcast') {
      const st = overview.stats || {};
      const subs = (overview.accounts || []).filter(a => a.marketingOptIn && a.email);
      const provs = st.mailProviders || [];
      body.innerHTML = `
        <div class="card" style="margin-bottom:14px">
          <div class="row-between" style="margin-bottom:10px">
            <div style="font-weight:900;font-size:15px">Подключённые сервисы рассылки</div>
            <span class="pill" style="background:rgba(37,99,235,0.18);color:#60A5FA">Сегодня: ${st.mailSentToday || 0} / ${st.mailDailyLimit || 0}</span>
          </div>
          ${provs.length === 0
            ? '<div style="color:var(--danger);font-size:13px;font-weight:700">Нет подключённых провайдеров. Добавь BREVO_API_KEY или MAIL_SCRIPT_URL в Render -> Environment.</div>'
            : `<div class="row" style="gap:8px;flex-wrap:wrap">${provs.map(p =>
                `<div style="background:var(--surface-2);border-radius:10px;padding:8px 12px;font-size:12.5px;font-weight:800">${esc(p.name)}: <span style="color:var(--mint)">${p.sentToday} / ${p.dailyLimit}</span></div>`
              ).join('')}</div>`}
          <div style="font-size:11.5px;color:var(--sub);margin-top:8px">Сервер автоматически шлёт письма через первый доступный сервис и сам переключается на следующий, если дневная квота кончилась.</div>
        </div>

        <div class="card" style="margin-bottom:14px">
          <div class="row-between" style="margin-bottom:10px">
            <div style="font-weight:900;font-size:15px">Отправить рекламную рассылку</div>
            ${blueCheckBadge(true)}
          </div>
          <div style="font-size:12.5px;color:var(--sub);margin-bottom:10px">Получателей с синей галочкой: <strong style="color:#60A5FA">${subs.length}</strong> (письма уйдут строго тем, кто дал согласие).</div>
          <input id="bc-subj" class="inp" style="width:100%;margin-bottom:8px" placeholder="Тема письма, например: Новые кейсы и бонус в ShiftUp!" />
          <textarea id="bc-body" class="inp" rows="5" style="width:100%;margin-bottom:10px;resize:vertical;font-family:inherit" placeholder="Текст рекламного письма..."></textarea>
          <button id="bc-go" class="btn" style="background:#2563EB;color:#fff" ${subs.length ? '' : 'disabled'}>Отправить рассылку (${subs.length})</button>
          <div id="bc-res" style="font-size:12.5px;font-weight:800;margin-top:10px"></div>
        </div>

        <div class="card">
          <div style="font-weight:900;font-size:15px;margin-bottom:10px">Подписчики с синей галочкой (${subs.length})</div>
          ${subs.length === 0 ? '<div style="color:var(--sub);text-align:center;padding:18px">Пока никто не поставил галочку рекламной рассылки</div>' : subs.map(a => `
            <div class="acc-row" data-aid="${a.id}">
              <div>
                ${blueCheckBadge(true)}
                <div style="font-weight:900;font-size:14px">${esc(a.nickname)} <span style="color:var(--accent)">(ранг: ${esc(a.rank || 'Новичок')})</span> <span class="pill pill-id">ID ${a.id}</span></div>
                <div style="font-size:12.5px;color:var(--mint);font-weight:700;margin-top:2px">${esc(a.email)}</div>
              </div>
              <div style="font-weight:900;color:var(--gold)">${fmt(a.balance)} SU</div>
            </div>`).join('')}
        </div>`;

      body.querySelectorAll('[data-aid]').forEach(el => el.onclick = () => inspectAccount(el.dataset.aid));
      const bcBtn = document.getElementById('bc-go');
      if (bcBtn) bcBtn.onclick = async () => {
        const subject = document.getElementById('bc-subj').value.trim();
        const text = document.getElementById('bc-body').value.trim();
        const resBox = document.getElementById('bc-res');
        if (subject.length < 2 || text.length < 5) { toast('Заполни тему и текст рассылки', true); return; }
        if (!confirm(`Отправить письмо «${subject}» всем ${subs.length} подписчикам с синей галочкой?`)) return;
        bcBtn.disabled = true;
        resBox.style.color = 'var(--sub)';
        resBox.textContent = 'Отправляем рассылку...';
        try {
          const r = await api('/api/site-admin/broadcast', 'POST', { subject, body: text });
          if (r && r.ok) {
            resBox.style.color = 'var(--mint)';
            resBox.textContent = `Готово! Отправлено: ${r.sentCount} из ${r.totalSubscribers}` +
              (r.failCount ? ` • Ошибок: ${r.failCount}${r.lastErr ? ' (' + r.lastErr + ')' : ''}` : '') +
              (r.skippedByQuota ? ` • Отложено из-за лимита: ${r.skippedByQuota}` : '');
            toast(`Отправлено писем: ${r.sentCount}`);
            await loadOverview();
          } else {
            resBox.style.color = 'var(--danger)';
            resBox.textContent = r?.error || 'Ошибка рассылки';
            toast(r?.error || 'Ошибка рассылки', true);
          }
        } catch (e) {
          resBox.style.color = 'var(--danger)';
          resBox.textContent = e.message;
        }
        bcBtn.disabled = false;
      };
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
            <div class="kpi-sub" style="color:var(--danger)">Акк: ${st.bannedCount || 0} • IP-банов: ${st.ipBannedCount || 0}</div>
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
          <button class="tab-btn ${activeTab==='items'?'active':''}" data-t="items">Предметы${(overview?.catalog||[]).length ? ` (${overview.catalog.length})` : ''}</button>
          <button class="tab-btn ${activeTab==='logs'?'active':''}" data-t="logs">Логи</button>
          <button class="tab-btn ${activeTab==='ipbans'?'active':''}" data-t="ipbans">Баны и Разбан${((st.bannedCount||0)+(st.ipBannedCount||0)) ? ` (${(st.bannedCount||0)+(st.ipBannedCount||0)})` : ''}</button>
          <button class="tab-btn ${activeTab==='broadcast'?'active':''}" data-t="broadcast">Рассылка${st.marketingCount ? ` (${st.marketingCount})` : ''}</button>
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
