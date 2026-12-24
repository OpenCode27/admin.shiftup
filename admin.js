(() => {
  const $root = document.getElementById('root');
  const $modalBg = document.getElementById('modal-bg');
  const $modalBox = document.getElementById('modal-box');
  const $toasts = document.getElementById('toasts');

  // ==================== ADMIN COOKIES & CONSENT MANAGER ====================
  const ADM_CK_LS = 'su_adm_cookie_consent_v1';
  const AdminCookies = {
    get(name) {
      try {
        const prefix = encodeURIComponent(name) + '=';
        const parts = (document.cookie || '').split(';');
        for (let i = 0; i < parts.length; i++) {
          const item = parts[i].trim();
          if (item.indexOf(prefix) === 0) return decodeURIComponent(item.slice(prefix.length));
        }
      } catch (e) {}
      return null;
    },
    set(name, value, days = 180) {
      try {
        const ms = Math.max(0, Math.floor(days * 86400 * 1000));
        const maxAge = Math.floor(ms / 1000);
        const expires = new Date(Date.now() + ms).toUTCString();
        const sec = (typeof location !== 'undefined' && location.protocol === 'https:') ? '; Secure' : '';
        document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(String(value))}; expires=${expires}; max-age=${maxAge}; path=/; SameSite=Lax${sec}`;
      } catch (e) {}
    },
    remove(name) {
      try {
        const sec = (typeof location !== 'undefined' && location.protocol === 'https:') ? '; Secure' : '';
        document.cookie = `${encodeURIComponent(name)}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/; SameSite=Lax${sec}`;
      } catch (e) {}
    },
    getConsent() {
      const raw = this.get('su_adm_cookie_consent');
      if (raw) { try { const p = JSON.parse(raw); if (p && typeof p.essential === 'boolean') return p; } catch (e) {} }
      try { const ls = localStorage.getItem(ADM_CK_LS); if (ls) { const p = JSON.parse(ls); if (p && typeof p.essential === 'boolean') return p; } } catch (e) {}
      return null;
    },
    saveConsent(prefsAllowed) {
      const c = { essential: true, prefs: !!prefsAllowed, updatedAt: Date.now(), v: 1 };
      const str = JSON.stringify(c);
      this.set('su_adm_cookie_consent', str, 365);
      try { localStorage.setItem(ADM_CK_LS, str); } catch (e) {}
      if (!c.prefs) {
        this.remove('su_adm_tab');
        this.remove('su_adm_acc_filter');
      } else {
        this.set('su_adm_tab', activeTab || 'console', 90);
      }
      return c;
    },
    resetConsent() {
      this.remove('su_adm_cookie_consent');
      this.remove('su_adm_tab');
      this.remove('su_adm_acc_filter');
      try { localStorage.removeItem(ADM_CK_LS); } catch (e) {}
    },
    saveTab(tab) {
      const c = this.getConsent();
      if (c && c.prefs) this.set('su_adm_tab', tab, 90);
    },
    listPairs() {
      const out = [];
      ['su_adm_cookie_consent', 'su_adm_tab', 'su_adm_acc_filter'].forEach(k => {
        const v = this.get(k);
        if (v !== null) out.push({ k, v: v.length > 42 ? v.slice(0, 41) + '…' : v });
      });
      return out;
    }
  };

  let serverUrl = (window.SHIFTUP_ADMIN_SERVER || localStorage.getItem('su_adm_srv') || '').replace(/\/+$/, '');
  let token = sessionStorage.getItem('su_adm_token') || '';
  let activeTab = AdminCookies.get('su_adm_tab') || 'console';
  let overview = null;
  let accSearch = '', accFilter = 'all';
  let logFilter = 'all', logSearch = '';
  let itemSearch = '', itemRar = 'ALL';
  let ticketFilter = 'open', ticketSearch = '';
  let refreshTimer = null;

  const IS_ADM_HTTP = typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:');
  const ADM_BASE_PATH = (() => {
    if (!IS_ADM_HTTP) return '/';
    try {
      const u = new URL(window.SU_ADMIN_BASE || './', location.href);
      return u.pathname.endsWith('/') ? u.pathname : (u.pathname + '/');
    } catch (e) { return '/'; }
  })();

  function syncAdminUrl(route, replace = false) {
    if (!IS_ADM_HTTP) return;
    const clean = route === 'admin' ? 'admin/' : 'auth/';
    const target = ADM_BASE_PATH + clean;
    if (window.location.pathname !== target) {
      try {
        if (replace) window.history.replaceState({ route }, '', target);
        else window.history.pushState({ route }, '', target);
      } catch (e) {}
    }
  }

  let chatMessages = [];
  let promoSearch = '';
  const consoleLines = [
    { txt: 'admin.shiftup Control Console (v21 • Промокоды + Защита от VPN + ID админов)', cls: 't-sys' },
    { txt: 'Команды: /set_promo <ID> <награды> <акт|*> <срок|*> <код>, /delete_promo <код>, /promos, /delete_acaunt_admin <ID>, /vpn [on|off|status], /add @a <сумма>', cls: 't-sys' }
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

  function openAdminCookieModal() {
    const cur = AdminCookies.getConsent();
    const prefsOn = cur ? !!cur.prefs : true;
    $modalBox.innerHTML = `
      <div class="row-between" style="margin-bottom:10px">
        <div style="font-size:18px;font-weight:900">🍪 Настройки Cookie (admin.shiftup)</div>
        <button id="ack-cls" class="btn btn-ghost">Закрыть</button>
      </div>
      <div style="font-size:12.5px;color:var(--sub);margin-bottom:12px">Обязательные cookie сохраняют ваш выбор согласия и работу сессии. Необязательные запоминают последнюю вкладку и фильтры админки.</div>
      <div class="card" style="background:var(--surface-2);padding:12px;margin-bottom:10px">
        <div class="row-between"><strong>Обязательные cookie</strong><span class="pill pill-on">Всегда вкл.</span></div>
        <div style="font-size:11.5px;color:var(--sub);margin-top:4px">su_adm_cookie_consent и технические параметры входа.</div>
      </div>
      <div class="card" style="background:var(--surface-2);padding:12px;margin-bottom:10px">
        <div class="row-between">
          <strong>Cookie настроек панели</strong>
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;font-weight:800">
            <input id="ack-prefs" type="checkbox" ${prefsOn ? 'checked' : ''} style="width:17px;height:17px;accent-color:#10E5A8" /> Вкл.
          </label>
        </div>
        <div style="font-size:11.5px;color:var(--sub);margin-top:4px">Запоминают открытую вкладку (su_adm_tab) и фильтры.</div>
      </div>
      <div class="card" style="background:var(--surface-2);padding:10px;margin-bottom:12px;font-family:monospace;font-size:11.5px">
        <div style="font-family:inherit;font-weight:800;margin-bottom:4px">Активные cookie:</div>
        ${(() => {
          const pairs = AdminCookies.listPairs();
          if (!pairs.length) return '<div style="color:var(--sub)">Пока не установлены</div>';
          return pairs.map(p => `<div style="color:var(--sub)"><strong style="color:var(--mint)">${esc(p.k)}</strong> = ${esc(p.v)}</div>`).join('');
        })()}
      </div>
      <div class="row">
        <button id="ack-save" class="btn" style="flex:1">Сохранить</button>
        <button id="ack-all" class="btn btn-mint" style="flex:1">Принять все</button>
        <button id="ack-reset" class="btn btn-danger">Сбросить</button>
      </div>`;
    $modalBg.classList.remove('hidden');
    document.getElementById('ack-cls').onclick = closeModal;
    document.getElementById('ack-save').onclick = () => {
      AdminCookies.saveConsent(!!document.getElementById('ack-prefs').checked);
      closeModal(); syncAdminCookieBanner(); toast('Настройки Cookie сохранены');
    };
    document.getElementById('ack-all').onclick = () => {
      AdminCookies.saveConsent(true);
      closeModal(); syncAdminCookieBanner(); toast('Все Cookie приняты');
    };
    document.getElementById('ack-reset').onclick = () => {
      AdminCookies.resetConsent();
      closeModal(); syncAdminCookieBanner(); toast('Согласие Cookie сброшено');
    };
  }

  function syncAdminCookieBanner() {
    let el = document.getElementById('adm-cookie-banner');
    if (AdminCookies.getConsent()) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'adm-cookie-banner';
      el.className = 'adm-cookie-banner';
      document.body.appendChild(el);
    }
    el.innerHTML = `
      <div class="row-between" style="margin-bottom:6px">
        <strong style="font-size:14px">🍪 Файлы Cookie в admin.shiftup</strong>
      </div>
      <div style="font-size:12px;color:var(--sub);margin-bottom:10px;line-height:1.45">Панель использует обязательные cookie для работы и необязательные cookie для запоминания открытой вкладки и фильтров.</div>
      <div class="row">
        <button id="acb-all" class="btn btn-mint" style="flex:1">Принять все</button>
        <button id="acb-ess" class="btn btn-ghost" style="flex:1">Только обязательные</button>
        <button id="acb-cfg" class="btn btn-ghost">Настроить</button>
      </div>`;
    document.getElementById('acb-all').onclick = () => { AdminCookies.saveConsent(true); syncAdminCookieBanner(); toast('Cookie приняты'); };
    document.getElementById('acb-ess').onclick = () => { AdminCookies.saveConsent(false); syncAdminCookieBanner(); toast('Только обязательные Cookie'); };
    document.getElementById('acb-cfg').onclick = () => openAdminCookieModal();
  }

  function inspectTicket(ticketNumber) {
    const t = (overview?.tickets || []).find(x => x.ticket_number === ticketNumber);
    if (!t) { toast('Обращение не найдено', true); return; }
    const isClosed = t.status === 'closed';
    const msgs = Array.isArray(t.messages) ? t.messages : [];
    $modalBox.innerHTML = `
      <div class="row-between" style="margin-bottom:10px">
        <div>
          <div style="font-size:18px;font-weight:900">
            Обращение <span style="color:var(--mint)">${esc(t.ticket_number)}</span>
            <span class="pill ${isClosed ? 'pill-ban' : 'pill-on'}">${isClosed ? 'ЗАКРЫТО' : 'ОТКРЫТО'}</span>
          </div>
          <div style="font-size:13px;font-weight:800;margin-top:3px">${esc(t.subject || 'Обращение')}</div>
          <div style="font-size:11.5px;color:var(--sub);margin-top:2px">Игрок: <strong>${esc(t.nickname)}</strong> (ID ${t.account_id}) • ${esc(t.email || '—')} • Хранится до ${fmtTime(t.expires_at)}</div>
        </div>
        <button id="tk-cls-md" class="btn btn-ghost">Закрыть</button>
      </div>

      <div id="tk-chat-out" class="adm-chat-box">
        ${msgs.map(m => {
          const cls = m.sender === 'admin' ? 'adm' : (m.sender === 'system' ? 'sys' : 'usr');
          return `<div class="adm-chat-msg ${cls}">
            ${m.sender !== 'system' ? `<div style="font-size:10.5px;opacity:.75;font-weight:800;margin-bottom:3px">${esc(m.name || m.sender)} • ${fmtTime(m.at)}</div>` : ''}
            <div style="white-space:pre-wrap">${esc(m.text)}</div>
          </div>`;
        }).join('')}
      </div>

      <div class="row" style="margin-top:10px;flex-wrap:nowrap">
        <input id="tk-reply-in" class="inp" placeholder="Написать ответ игроку..." />
        <button id="tk-reply-go" class="btn btn-mint" style="flex-shrink:0">Ответить</button>
      </div>

      <div class="row" style="margin-top:10px">
        <button id="tk-toggle" class="btn ${isClosed ? 'btn-mint' : 'btn-danger'}">${isClosed ? 'Открыть обращение снова' : 'Закрыть обращение'}</button>
        <button id="tk-open-acc" class="btn btn-ghost">Открыть профиль игрока (ID ${t.account_id})</button>
      </div>`;

    $modalBg.classList.remove('hidden');
    const out = document.getElementById('tk-chat-out');
    if (out) out.scrollTop = out.scrollHeight;
    document.getElementById('tk-cls-md').onclick = closeModal;
    document.getElementById('tk-open-acc').onclick = () => inspectAccount(t.account_id);

    const doReply = async () => {
      const inp = document.getElementById('tk-reply-in');
      const text = inp.value.trim();
      if (!text) return;
      const btn = document.getElementById('tk-reply-go');
      btn.disabled = true;
      const res = await api('/api/site-admin/ticket/reply', 'POST', { ticketNumber: t.ticket_number, text });
      btn.disabled = false;
      if (res && res.ok) {
        toast('Ответ отправлен игроку');
        await loadOverview();
        render();
        inspectTicket(t.ticket_number);
      } else {
        toast(res?.error || 'Ошибка ответа', true);
      }
    };
    document.getElementById('tk-reply-go').onclick = doReply;
    document.getElementById('tk-reply-in').onkeydown = e => { if (e.key === 'Enter') doReply(); };

    document.getElementById('tk-toggle').onclick = async () => {
      const nextStatus = isClosed ? 'open' : 'closed';
      const res = await api('/api/site-admin/ticket/status', 'POST', { ticketNumber: t.ticket_number, status: nextStatus });
      if (res && res.ok) {
        toast(nextStatus === 'closed' ? `Обращение ${t.ticket_number} закрыто` : `Обращение ${t.ticket_number} открыто`);
        await loadOverview();
        render();
        inspectTicket(t.ticket_number);
      } else {
        toast(res?.error || 'Ошибка', true);
      }
    };
  }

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
    syncAdminUrl('auth', true);
    serverUrl = (window.SHIFTUP_ADMIN_SERVER || 'https://opencode27-shiftup-server.onrender.com').replace(/\/+$/, '');
    $root.innerHTML = `
      <div class="wrap">
        <div class="card login-box">
          <div class="brand" style="justify-content:center;margin-bottom:6px">
            <span>admin.shiftup</span>
          </div>
          <div style="text-align:center;color:var(--sub);font-size:13px;margin-bottom:18px">Вход в панель управления</div>

          <div style="font-size:12px;color:var(--sub);font-weight:700;margin-bottom:4px">Логин</div>
          <input id="lg-user" class="inp" value="" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Введи логин" autocomplete="username" style="margin-bottom:10px" />

          <div style="font-size:12px;color:var(--sub);font-weight:700;margin-bottom:4px">Пароль</div>
          <input id="lg-pass" class="inp" type="password" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="Введи пароль администратора" autocomplete="current-password" style="margin-bottom:12px" />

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
    syncAdminCookieBanner();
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

  function inspectPromoUsers(codeUpper) {
    const p = (overview?.promos || []).find(x => x.code_upper === codeUpper);
    if (!p) { toast('Промокод не найден', true); return; }
    const users = Array.isArray(p.used_by) ? p.used_by : [];
    const lim = p.max_uses === -1 ? '∞' : String(p.max_uses);
    const expTxt = p.expires_at > 0 ? fmtTime(p.expires_at) : 'Бессрочно (∞)';
    $modalBox.innerHTML = `
      <div class="row-between" style="margin-bottom:10px">
        <div>
          <div style="font-size:19px;font-weight:900">🎟️ Промокод <span style="color:var(--mint);font-family:monospace">${esc(p.code)}</span></div>
          <div style="font-size:12.5px;color:var(--gold);font-weight:800;margin-top:3px">Награда: ${esc(p.rewardsText || p.rewards_raw || '—')}</div>
          <div style="font-size:12px;color:var(--sub);margin-top:2px">
            Владелец: ${p.owner_id > 0 ? `<strong>${esc(p.owner_nickname || 'Игрок')}</strong> (ID ${p.owner_id})` : 'общий'} •
            Ввели: <strong>${p.uses_count || 0} / ${lim}</strong> • Срок: ${esc(expTxt)}
          </div>
        </div>
        <button id="pm-cls" class="btn btn-ghost">Закрыть</button>
      </div>
      <div style="font-weight:900;font-size:14px;margin-bottom:8px">Кто ввёл этот промокод (${users.length})</div>
      <div style="max-height:360px;overflow-y:auto">
        ${users.length === 0
          ? '<div style="color:var(--sub);text-align:center;padding:24px">Пока никто не активировал этот промокод</div>'
          : users.map((u, idx) => `
            <div class="acc-row" data-pm-uid="${u.id}">
              <div>
                <div style="font-weight:900;font-size:14px">
                  <span style="color:var(--sub);margin-right:6px">#${idx + 1}</span>
                  ${esc(u.nickname || 'Player')}
                  <span class="pill pill-id" style="margin-left:6px">ID ${u.id}</span>
                </div>
              </div>
              <div style="font-size:11.5px;color:var(--sub)">${fmtTime(u.at)}</div>
            </div>`).join('')}
      </div>`;
    $modalBg.classList.remove('hidden');
    document.getElementById('pm-cls').onclick = closeModal;
    $modalBox.querySelectorAll('[data-pm-uid]').forEach(el => {
      el.onclick = () => inspectAccount(el.dataset.pmUid);
    });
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
          <button id="qa-top" class="btn btn-ghost">${a.topHidden ? "Топ: ВЫКЛ (вернуть)" : "Топ: ВКЛ (скрыть)"}</button>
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
          ${logs.length === 0 ? '<div style="color:var(--sub);font-size:12.5px">Игровых действий за последние 24 часа нет</div>' : logs.map(l => `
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
      document.getElementById('qa-top').onclick = async () => {
        const res = await api('/api/site-admin/top-toggle', 'POST', { target: String(a.id), enabled: !!a.topHidden });
        if (res && res.ok) { toast(res.lines?.[0] || 'Статус в топе обновлён'); await loadOverview(); render(); inspectAccount(a.id); }
        else toast(res?.error || 'Ошибка', true);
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
            ${['/help', '/promos', '/vpn status', '/admins', '/add @a 10000', '/give @a su_m11', '/items', '/tickets', '/online', '/clear'].map(q =>
              `<button class="btn btn-ghost" style="padding:6px 11px;font-size:11.5px;font-family:monospace" data-qc="${q}">${q}</button>`).join('')}
          </div>
          <div class="term">
            <div id="term-out" class="term-out">${consoleLines.map(l => `<div class="${l.cls}">${esc(l.txt)}</div>`).join('')}</div>
            <div class="row" style="flex-wrap:nowrap">
              <input id="cmd-in" class="inp" style="font-family:monospace;font-size:13px" placeholder="/set_promo 123456 5000,su_m11 * 7d NEWYEAR  •  /delete_promo NEWYEAR  •  /delete_acaunt_admin 1" />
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
        <div class="card" style="border-color:rgba(16,229,168,0.45);background:linear-gradient(135deg,rgba(16,229,168,0.08),rgba(116,102,255,0.08))">
          <div class="row-between" style="margin-bottom:8px">
            <div style="font-weight:900;font-size:14.5px;color:var(--mint)">🎁 Массовая выдача всем игрокам (@a)</div>
            <span style="font-size:11.5px;color:var(--sub)">Аккаунтов в БД: <strong>${(overview.accounts||[]).length}</strong></span>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <input id="all-amt" class="inp" type="number" min="1" placeholder="Сумма SU (например 10000)" style="flex:1;min-width:160px" />
            <button id="all-add-btn" class="btn btn-mint">+ Выдать SU всем (@a)</button>
            <button id="all-set-btn" class="btn btn-ghost">Установить баланс (@a)</button>
            <button id="all-giveall-btn" class="btn" style="background:linear-gradient(135deg,#F59E0B,#EC4899)">Выдать все 55 скинов (@a)</button>
          </div>
        </div>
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
                  ${a.topHidden ? '<span class="pill" style="background:rgba(148,163,184,0.22);color:#94A3B8">Скрыт в топе</span>' : ''}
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

      const allAddBtn = document.getElementById('all-add-btn');
      if (allAddBtn) allAddBtn.onclick = async () => {
        const amt = Math.floor(Number(document.getElementById('all-amt').value) || 0);
        if (amt <= 0) { toast('Укажи сумму больше 0', true); return; }
        if (!confirm(`Выдать +${fmt(amt)} SU ВСЕМ игрокам (@a)?`)) return;
        const r = await api('/api/site-admin/console', 'POST', { command: `/add @a ${amt}` });
        if (r && r.ok) { toast(r.lines?.[0] || 'Выдано всем'); await loadOverview(); render(); }
        else toast(r?.lines?.[0] || 'Ошибка', true);
      };
      const allSetBtn = document.getElementById('all-set-btn');
      if (allSetBtn) allSetBtn.onclick = async () => {
        const amt = Math.floor(Number(document.getElementById('all-amt').value));
        if (isNaN(amt) || amt < 0) { toast('Укажи корректную сумму', true); return; }
        if (!confirm(`Установить баланс ${fmt(amt)} SU ВСЕМ игрокам (@a)?`)) return;
        const r = await api('/api/site-admin/console', 'POST', { command: `/balans @a ${amt}` });
        if (r && r.ok) { toast(r.lines?.[0] || 'Баланс обновлён всем'); await loadOverview(); render(); }
        else toast(r?.lines?.[0] || 'Ошибка', true);
      };
      const allGiveAllBtn = document.getElementById('all-giveall-btn');
      if (allGiveAllBtn) allGiveAllBtn.onclick = async () => {
        if (!confirm('Точно выдать ВСЕ 55 скинов ВСЕМ игрокам (@a)?')) return;
        const r = await api('/api/site-admin/give-item', 'POST', { target: '@a', giveAll: true });
        if (r && r.ok) { toast(r.lines?.[0] || 'Все 55 скинов выданы всем'); await loadOverview(); render(); }
        else toast(r?.error || 'Ошибка', true);
      };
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
            <span style="font-size:11.5px;color:var(--sub)">Консоль: <code>/give ID|@a skin_id</code></span>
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
              <div class="row" style="gap:6px">
                <div style="font-weight:900;color:var(--gold);font-size:14px">${fmt(sk.price)} SU</div>
                <button class="btn btn-mint" style="padding:6px 10px;font-size:12px" data-cat-give="${esc(sk.id)}" data-cat-name="${esc(sk.ru)}">Игроку</button>
                <button class="btn" style="padding:6px 10px;font-size:12px;background:linear-gradient(135deg,#F59E0B,#EC4899)" data-cat-giveall="${esc(sk.id)}" data-cat-name="${esc(sk.ru)}">Всем (@a)</button>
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
          const target = prompt(`Кому выдать «${skinName}» (${skinId})? Введи ID, ник, почту или @a (всем):`, '');
          if (!target || !target.trim()) return;
          const qtyRaw = prompt('Сколько штук выдать (1–20):', '1');
          if (qtyRaw === null) return;
          const count = Math.max(1, Math.min(20, Number(qtyRaw) || 1));
          const res = await api('/api/site-admin/give-item', 'POST', { target: target.trim(), skinId, count });
          if (res && res.ok) { toast(res.lines?.[0] || 'Предмет выдан'); await loadOverview(); render(); }
          else toast(res?.error || 'Не удалось выдать предмет', true);
        };
      });
      body.querySelectorAll('[data-cat-giveall]').forEach(btn => {
        btn.onclick = async () => {
          const skinId = btn.dataset.catGiveall;
          const skinName = btn.dataset.catName;
          const qtyRaw = prompt(`Выдать «${skinName}» (${skinId}) ВСЕМ игрокам (@a). Сколько штук (1–20):`, '1');
          if (qtyRaw === null) return;
          const count = Math.max(1, Math.min(20, Number(qtyRaw) || 1));
          if (!confirm(`Подтверди выдачу «${skinName}» x${count} ВСЕМ игрокам (@a)?`)) return;
          const res = await api('/api/site-admin/give-item', 'POST', { target: '@a', skinId, count });
          if (res && res.ok) { toast(res.lines?.[0] || 'Выдано всем игрокам'); await loadOverview(); render(); }
          else toast(res?.error || 'Ошибка выдачи всем', true);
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
            <div style="font-weight:900;font-size:15px">Логи событий (игровые действия чистятся каждый день раз в 24 часа; аккаунты, тикеты и баны сохраняются)</div>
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
      const st = overview.stats || {};
      const vpnOn = st.vpnProtection !== false;
      const vpnAllowIps = Array.isArray(st.vpnAllowIps) ? st.vpnAllowIps : [];
      const adminsList = Array.isArray(overview.admins) ? overview.admins : [];
      const bans = overview.ipBans || [];
      const bannedAccounts = (overview.accounts || []).filter(a => a.ban_until === -1 || a.ban_until > Date.now());
      body.innerHTML = `
        <div class="card" style="margin-bottom:14px;border-color:${vpnOn ? 'rgba(245,158,11,0.55)' : 'var(--border)'}">
          <div class="row-between" style="margin-bottom:8px">
            <div>
              <div style="font-weight:900;font-size:15px">🛡️ Защита от VPN / Прокси
                <span class="pill ${vpnOn ? 'pill-on' : 'pill-ban'}" style="margin-left:6px">${vpnOn ? 'ВКЛЮЧЕНА' : 'ВЫКЛЮЧЕНА'}</span>
              </div>
              <div style="font-size:12px;color:var(--sub);margin-top:3px">Заблокировано попыток входа с VPN: <strong style="color:var(--gold)">${st.vpnBlockedCount || 0}</strong> (админка не блокируется)</div>
            </div>
            <button id="vpn-tgl" class="btn ${vpnOn ? 'btn-danger' : 'btn-mint'}">${vpnOn ? 'Выключить VPN-защиту' : 'Включить VPN-защиту'}</button>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
            <input id="vpn-ip-in" class="inp" style="flex:1;min-width:170px" placeholder="IP для белого списка или проверки..." />
            <button id="vpn-allow-btn" class="btn btn-mint">В белый список</button>
            <button id="vpn-chk-btn" class="btn btn-ghost">Проверить IP</button>
          </div>
          ${vpnAllowIps.length ? `<div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap">
            <span style="font-size:11.5px;color:var(--sub)">Белый список:</span>
            ${vpnAllowIps.map(ip => `<button class="btn btn-ghost" style="padding:4px 9px;font-size:11px;font-family:monospace" data-vpn-unallow="${esc(ip)}">${esc(ip)} ×</button>`).join('')}
          </div>` : ''}
        </div>

        <div class="card" style="margin-bottom:14px">
          <div class="row-between" style="margin-bottom:8px">
            <div style="font-weight:900;font-size:15px">👮 Аккаунты админки (${adminsList.length})</div>
            <span style="font-size:11.5px;color:var(--sub);font-family:monospace">/delete_acaunt_admin &lt;ID&gt;</span>
          </div>
          ${adminsList.map(ad => `
            <div class="acc-row" style="cursor:default">
              <div>
                <div style="font-weight:900;font-size:14px">
                  <span class="pill pill-id">ID ${ad.admin_id}</span>
                  <strong style="margin-left:6px">${esc(ad.login)}</strong>
                  ${ad.admin_id === 0 ? '<span class="pill pill-adm" style="margin-left:6px">Главный (нельзя удалить)</span>' : ''}
                </div>
                ${ad.created_at ? `<div style="font-size:11px;color:var(--sub);margin-top:2px">Создан: ${fmtTime(ad.created_at)} • Автор: ${esc(ad.created_by || 'admin')}</div>` : ''}
              </div>
              ${ad.admin_id === 0
                ? '<span style="font-size:11.5px;color:var(--sub);font-weight:800">Защищён</span>'
                : `<button class="btn btn-danger" style="padding:6px 10px;font-size:11.5px" data-del-admid="${ad.admin_id}" data-del-admlogin="${esc(ad.login)}">Удалить (ID ${ad.admin_id})</button>`}
            </div>`).join('')}
        </div>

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

      const vpnTgl = document.getElementById('vpn-tgl');
      if (vpnTgl) vpnTgl.onclick = async () => {
        const res = await api('/api/site-admin/vpn-toggle', 'POST', { enabled: !vpnOn });
        if (res && res.ok) { toast(res.enabled ? 'Защита от VPN включена' : 'Защита от VPN выключена'); await loadOverview(); render(); }
      };
      const vpnAllowBtn = document.getElementById('vpn-allow-btn');
      if (vpnAllowBtn) vpnAllowBtn.onclick = async () => {
        const ip = document.getElementById('vpn-ip-in').value.trim();
        if (!ip) { toast('Введи IP', true); return; }
        const res = await api('/api/site-admin/vpn-allow', 'POST', { ip, remove: false });
        if (res && res.ok) { toast(`IP ${ip} добавлен в белый список`); await loadOverview(); render(); }
        else toast(res?.error || 'Ошибка', true);
      };
      const vpnChkBtn = document.getElementById('vpn-chk-btn');
      if (vpnChkBtn) vpnChkBtn.onclick = async () => {
        const ip = document.getElementById('vpn-ip-in').value.trim();
        if (!ip) { toast('Введи IP для проверки', true); return; }
        const res = await api('/api/site-admin/vpn-check', 'POST', { ip });
        if (res && res.ok && res.info) {
          alert(`IP: ${res.info.ip}\nСтатус: ${res.info.blocked ? 'VPN / PROXY (ЗАБЛОКИРОВАН)' : 'ЧИСТЫЙ'}\nПровайдер: ${res.info.provider || '—'}\nСтрана: ${res.info.country || '—'}`);
        } else toast(res?.error || 'Ошибка проверки', true);
      };
      body.querySelectorAll('[data-vpn-unallow]').forEach(btn => {
        btn.onclick = async () => {
          const ip = btn.dataset.vpnUnallow;
          const res = await api('/api/site-admin/vpn-allow', 'POST', { ip, remove: true });
          if (res && res.ok) { toast(`IP ${ip} убран из белого списка`); await loadOverview(); render(); }
        };
      });
      body.querySelectorAll('[data-del-admid]').forEach(btn => {
        btn.onclick = async () => {
          const id = btn.dataset.delAdmid;
          const lg = btn.dataset.delAdmlogin;
          if (!confirm(`Удалить аккаунт админа '${lg}' [ID ${id}]?`)) return;
          const res = await api('/api/site-admin/console', 'POST', { command: `/delete_acaunt_admin ${id}` });
          if (res && res.ok) { toast(res.lines?.[0] || 'Админ удалён'); await loadOverview(); render(); }
          else toast(res?.lines?.[0] || 'Ошибка', true);
        };
      });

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

    else if (activeTab === 'support') {
      const allT = overview.tickets || [];
      const openCnt = allT.filter(t => t.status !== 'closed').length;
      const closedCnt = allT.length - openCnt;
      const list = allT.filter(t => {
        if (ticketFilter === 'open' && t.status === 'closed') return false;
        if (ticketFilter === 'closed' && t.status !== 'closed') return false;
        if (ticketSearch) {
          const q = ticketSearch.toLowerCase();
          const hay = `${t.ticket_number} ${t.nickname} ${t.account_id} ${t.email} ${t.subject}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      body.innerHTML = `
        <div class="card">
          <div class="row-between" style="margin-bottom:10px">
            <div style="font-weight:900;font-size:15px">Тех. поддержка — обращения игроков (хранение 6 месяцев)</div>
            <span style="font-size:11.5px;color:var(--sub)">Консоль: <code>/tickets</code> • <code>/reply #номер текст</code> • <code>/closeticket #номер</code></span>
          </div>
          <div class="row" style="margin-bottom:12px">
            <input id="tk-q" class="inp" style="flex:1;min-width:180px" placeholder="Поиск по #номеру, нику, ID или теме..." value="${esc(ticketSearch)}" />
            <button class="btn ${ticketFilter==='open'?'btn-mint':'btn-ghost'}" data-tf="open">Открытые (${openCnt})</button>
            <button class="btn ${ticketFilter==='closed'?'btn-danger':'btn-ghost'}" data-tf="closed">Закрытые (${closedCnt})</button>
            <button class="btn ${ticketFilter==='all'?'':'btn-ghost'}" data-tf="all">Все (${allT.length})</button>
          </div>
          ${list.length === 0 ? '<div style="color:var(--sub);text-align:center;padding:24px">Обращений нет</div>' : list.map(t => {
            const isClosed = t.status === 'closed';
            const msgs = Array.isArray(t.messages) ? t.messages : [];
            const last = msgs[msgs.length - 1];
            return `<div class="acc-row ${isClosed ? '' : ''}" style="border-left:4px solid ${isClosed ? 'var(--danger)' : 'var(--mint)'}" data-open-tk="${esc(t.ticket_number)}">
              <div style="min-width:0;flex:1">
                <div style="font-weight:900;font-size:14.5px;display:flex;flex-wrap:wrap;align-items:center;gap:6px">
                  <span style="color:var(--mint);font-family:monospace">${esc(t.ticket_number)}</span>
                  <span>${esc(t.subject || 'Обращение')}</span>
                  <span class="pill ${isClosed ? 'pill-ban' : 'pill-on'}">${isClosed ? 'Закрыто' : 'Открыто'}</span>
                </div>
                <div style="font-size:12px;color:var(--sub);margin-top:3px">От: <strong style="color:var(--text)">${esc(t.nickname)}</strong> (ID ${t.account_id}) • ${esc(t.email || '—')}</div>
                ${last ? `<div style="font-size:12px;color:var(--sub);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${last.sender === 'admin' ? '🛡️ ' : '👤 '}${esc(last.text)}</div>` : ''}
              </div>
              <div style="text-align:right;flex-shrink:0">
                <div style="font-size:11.5px;font-weight:800;color:var(--gold)">${msgs.length} сообщ.</div>
                <div style="font-size:11px;color:var(--sub)">${fmtTime(t.updated_at || t.created_at)}</div>
              </div>
            </div>`;
          }).join('')}
        </div>`;

      const tq = document.getElementById('tk-q');
      tq.oninput = e => { ticketSearch = e.target.value; renderTabBody(); const n = document.getElementById('tk-q'); n.focus(); n.setSelectionRange(ticketSearch.length, ticketSearch.length); };
      body.querySelectorAll('[data-tf]').forEach(b => b.onclick = () => { ticketFilter = b.dataset.tf; renderTabBody(); });
      body.querySelectorAll('[data-open-tk]').forEach(el => el.onclick = () => inspectTicket(el.dataset.openTk));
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

    else if (activeTab === 'promos') {
      const promos = (overview.promos || []).filter(p => {
        if (!promoSearch) return true;
        const q = promoSearch.toLowerCase();
        const hay = `${p.code} ${p.owner_id} ${p.owner_nickname} ${p.rewardsText || ''} ${p.rewards_raw || ''}`.toLowerCase();
        return hay.includes(q);
      });
      const totalUses = (overview.promos || []).reduce((s, p) => s + Number(p.uses_count || 0), 0);
      body.innerHTML = `
        <div class="card" style="border-color:rgba(16,229,168,0.45);background:linear-gradient(135deg,rgba(16,229,168,0.08),rgba(116,102,255,0.08))">
          <div class="row-between" style="margin-bottom:8px">
            <div style="font-weight:900;font-size:15px;color:var(--mint)">🎟️ Создать / обновить промокод</div>
            <span style="font-size:11px;color:var(--sub);font-family:monospace">/set_promo &lt;ID&gt; &lt;награда&gt; &lt;акт|*&gt; &lt;срок|*&gt; &lt;код&gt;</span>
          </div>
          <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <input id="pr-owner" class="inp" style="flex:1;min-width:135px" placeholder="ID владельца (или 0)" />
            <input id="pr-rew" class="inp" style="flex:1.8;min-width:190px" placeholder="Награда через , (напр. 5000,su_m11)" />
            <input id="pr-max" class="inp" style="flex:0.8;min-width:110px" placeholder="Активации (* = ∞)" value="*" />
            <input id="pr-dur" class="inp" style="flex:0.8;min-width:110px" placeholder="Срок (7d или *)" value="*" />
            <input id="pr-code" class="inp" style="flex:1.1;min-width:140px;font-family:monospace;text-transform:uppercase" placeholder="Сам промик" />
            <button id="pr-create" class="btn btn-mint">Создать промокод</button>
          </div>
          <div style="font-size:11.5px;color:var(--sub)">
            Владелец увидит привязанный промокод прямо у себя в Профиле. Награды можно перечислять через запятую: <code>5000,su_m11,su_l5*2</code>. Звёздочка <code>*</code> означает бесконечность.
          </div>
        </div>

        <div class="card">
          <div class="row-between" style="margin-bottom:10px">
            <div style="font-weight:900;font-size:15px">Статистика промокодов (${(overview.promos || []).length}) • Всего активаций: <span style="color:var(--mint)">${totalUses}</span></div>
            <input id="pr-q" class="inp" style="max-width:240px;padding:7px 10px;font-size:12.5px" placeholder="Поиск промокода / ID..." value="${esc(promoSearch)}" />
          </div>
          ${promos.length === 0
            ? '<div style="color:var(--sub);text-align:center;padding:24px">Промокодов пока нет</div>'
            : promos.map(p => {
                const isExp = p.expires_at > 0 && Date.now() > p.expires_at;
                const isExh = p.max_uses !== -1 && Number(p.uses_count || 0) >= Number(p.max_uses);
                const lim = p.max_uses === -1 ? '∞' : String(p.max_uses);
                const expTxt = p.expires_at > 0 ? (isExp ? 'ИСТЁК' : ('до ' + fmtTime(p.expires_at))) : 'Бессрочно (∞)';
                const usersCount = Array.isArray(p.used_by) ? p.used_by.length : Number(p.uses_count || 0);
                return `<div class="acc-row" style="cursor:default;border-left:4px solid ${(isExp || isExh) ? 'var(--danger)' : 'var(--mint)'}">
                  <div style="min-width:0;flex:1">
                    <div style="font-weight:900;font-size:15px;display:flex;flex-wrap:wrap;align-items:center;gap:6px">
                      <span style="color:var(--mint);font-family:monospace">${esc(p.code)}</span>
                      <span class="pill ${(isExp || isExh) ? 'pill-ban' : 'pill-on'}">${isExp ? 'Истёк' : (isExh ? 'Исчерпан' : 'Активен')}</span>
                      ${p.owner_id > 0
                        ? `<span class="pill pill-id">Владелец: ${esc(p.owner_nickname || 'Игрок')} (ID ${p.owner_id})</span>`
                        : '<span class="pill" style="background:rgba(148,163,184,0.2);color:var(--sub)">Общий</span>'}
                    </div>
                    <div style="font-size:13px;color:var(--gold);font-weight:800;margin-top:4px">🎁 ${esc(p.rewardsText || p.rewards_raw || '—')}</div>
                    <div style="font-size:11.5px;color:var(--sub);margin-top:3px">
                      Ввели: <strong style="color:var(--text)">${p.uses_count || 0} / ${lim}</strong> • Срок: ${esc(expTxt)} • Создал: ${esc(p.created_by || 'admin')}
                    </div>
                  </div>
                  <div class="row" style="gap:6px;flex-shrink:0">
                    <button class="btn btn-ghost" style="padding:7px 11px;font-size:12px" data-pr-users="${esc(p.code_upper)}">Кто ввёл (${usersCount})</button>
                    <button class="btn btn-danger" style="padding:7px 11px;font-size:12px" data-pr-del="${esc(p.code)}">Удалить</button>
                  </div>
                </div>`;
              }).join('')}
        </div>`;

      const pq = document.getElementById('pr-q');
      pq.oninput = e => { promoSearch = e.target.value; renderTabBody(); const n = document.getElementById('pr-q'); n.focus(); n.setSelectionRange(promoSearch.length, promoSearch.length); };

      document.getElementById('pr-create').onclick = async () => {
        const ownerId = document.getElementById('pr-owner').value.trim();
        const rewards = document.getElementById('pr-rew').value.trim();
        const maxUses = document.getElementById('pr-max').value.trim() || '*';
        const duration = document.getElementById('pr-dur').value.trim() || '*';
        const code = document.getElementById('pr-code').value.trim();
        if (!ownerId || !rewards || !code) { toast('Заполни ID владельца, награду и промокод', true); return; }
        const res = await api('/api/site-admin/promo/set', 'POST', { ownerId, rewards, maxUses, duration, code });
        if (res && res.ok) {
          toast(res.lines?.[0] || 'Промокод создан');
          await loadOverview();
          render();
        } else {
          toast(res?.error || res?.lines?.[0] || 'Ошибка создания промокода', true);
        }
      };

      body.querySelectorAll('[data-pr-users]').forEach(btn => {
        btn.onclick = () => inspectPromoUsers(btn.dataset.prUsers);
      });
      body.querySelectorAll('[data-pr-del]').forEach(btn => {
        btn.onclick = async () => {
          const code = btn.dataset.prDel;
          if (!confirm(`Удалить промокод «${code}»?`)) return;
          const res = await api('/api/site-admin/promo/delete', 'POST', { code });
          if (res && res.ok) { toast(`Промокод ${code} удалён`); await loadOverview(); render(); }
          else toast(res?.error || 'Ошибка удаления', true);
        };
      });
    }

    else if (activeTab === 'chat') {
      body.innerHTML = `
        <div class="card">
          <div class="row-between" style="margin-bottom:10px">
            <div style="font-weight:900;font-size:15px">💬 Онлайн-чат игроков</div>
            <div class="row" style="gap:6px">
              <button id="ach-ref" class="btn btn-ghost" style="padding:6px 11px;font-size:12px">Обновить</button>
              <button id="ach-clr" class="btn btn-danger" style="padding:6px 11px;font-size:12px">Очистить чат</button>
            </div>
          </div>
          <div id="ach-box" class="adm-chat-box" style="max-height:380px">
            ${chatMessages.length === 0
              ? '<div style="color:var(--sub);text-align:center;padding:24px">Сообщений в чате пока нет</div>'
              : chatMessages.map(m => `
                <div class="adm-chat-msg ${m.is_admin ? 'adm' : 'usr'}" style="max-width:96%">
                  <div class="row-between" style="gap:8px;margin-bottom:3px">
                    <div style="font-size:11px;font-weight:800;opacity:.85">
                      ${m.is_admin ? '🛡️ ' : ''}${esc(m.nickname || 'Player')} ${m.account_id ? `(ID ${m.account_id})` : ''} • ${esc(m.rank || '')} • ${fmtTime(m.created_at)}
                    </div>
                    <button class="btn btn-danger" style="padding:2px 7px;font-size:10.5px" data-del-msg="${m.id}">×</button>
                  </div>
                  <div style="white-space:pre-wrap">${esc(m.text || '')}</div>
                </div>`).join('')}
          </div>
          <div class="row" style="margin-top:10px;flex-wrap:nowrap">
            <input id="ach-in" class="inp" maxlength="300" placeholder="Написать в общий чат от имени Администратора..." />
            <button id="ach-go" class="btn btn-mint" style="flex-shrink:0">Отправить</button>
          </div>
        </div>`;

      const box = document.getElementById('ach-box');
      if (box) box.scrollTop = box.scrollHeight;

      async function reloadChat() {
        try {
          const r = await api('/api/site-admin/chat');
          if (r && r.ok && Array.isArray(r.messages)) {
            chatMessages = r.messages;
            if (activeTab === 'chat') renderTabBody();
          }
        } catch (e) {}
      }

      if (!body.dataset.chatLoadedOnce) {
        body.dataset.chatLoadedOnce = '1';
        reloadChat();
      }
      document.getElementById('ach-ref').onclick = () => { reloadChat(); toast('Чат обновлён'); };
      document.getElementById('ach-clr').onclick = async () => {
        if (!confirm('Очистить весь онлайн-чат для всех игроков?')) return;
        const r = await api('/api/site-admin/chat/clear', 'POST', {});
        if (r && r.ok) { chatMessages = []; renderTabBody(); toast('Чат очищен'); }
      };
      body.querySelectorAll('[data-del-msg]').forEach(btn => {
        btn.onclick = async () => {
          const id = Number(btn.dataset.delMsg || 0);
          const r = await api('/api/site-admin/chat/delete', 'POST', { id });
          if (r && r.ok) {
            chatMessages = chatMessages.filter(x => Number(x.id) !== id);
            renderTabBody();
            toast('Сообщение удалено');
          }
        };
      });
      const doSend = async () => {
        const inp = document.getElementById('ach-in');
        const txt = (inp.value || '').trim();
        if (!txt) return;
        const btn = document.getElementById('ach-go');
        btn.disabled = true;
        const r = await api('/api/site-admin/chat/send', 'POST', { text: txt });
        btn.disabled = false;
        if (r && r.ok && r.message) {
          inp.value = '';
          chatMessages.push(r.message);
          renderTabBody();
          toast('Отправлено в онлайн-чат');
        } else {
          toast(r?.error || 'Ошибка отправки', true);
        }
      };
      document.getElementById('ach-go').onclick = doSend;
      document.getElementById('ach-in').onkeydown = e => { if (e.key === 'Enter') doSend(); };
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
    if (!token || !overview) { renderLogin(); return; }
    syncAdminUrl('admin', false);
    const st = overview?.stats || {};
    $root.innerHTML = `
      <div class="wrap">
        <div class="topbar">
          <div class="brand">
            <span>admin.shiftup</span>
            <span class="brand-badge"><span class="pulse"></span>${st.realOnline || 0} онлайн</span>
          </div>
          <div class="row">
            <button id="tb-ck" class="btn btn-ghost">🍪 Cookie</button>
            <button id="tb-ref" class="btn btn-ghost">Обновить</button>
            <button id="tb-out" class="btn btn-danger">Выход</button>
          </div>
        </div>

        ${st.supabaseConnected === false ? `
          <div class="card" style="border:1.5px solid var(--danger);background:rgba(239,68,68,0.14);margin-bottom:14px">
            <div style="font-weight:900;color:var(--danger);font-size:15px">⚠️ ВНИМАНИЕ: Supabase НЕ подключён — аккаунты будут слетать при перезапуске Render!</div>
            <div style="font-size:12.5px;margin-top:5px;line-height:1.45">
              Причина: <code>${esc(st.supabaseError || 'не заданы SUPABASE_URL или SUPABASE_SERVICE_ROLE_KEY')}</code><br/>
              Тип ключа: <code>${esc(st.supabaseKeyType || 'missing')}</code>. Проверь <strong>Render → Environment</strong> (<code>SUPABASE_URL</code> и <code>SUPABASE_SERVICE_ROLE_KEY</code>) и выполни SQL из <code>supabase_schema.sql</code>.
            </div>
          </div>` : ''}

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
            <div class="kpi-sub">Игровые логи: 24ч</div>
          </div>
        </div>

        <div class="tabs">
          <button class="tab-btn ${activeTab==='console'?'active':''}" data-t="console">Консоль</button>
          <button class="tab-btn ${activeTab==='accounts'?'active':''}" data-t="accounts">Аккаунты</button>
          <button class="tab-btn ${activeTab==='items'?'active':''}" data-t="items">Предметы${(overview?.catalog||[]).length ? ` (${overview.catalog.length})` : ''}</button>
          <button class="tab-btn ${activeTab==='promos'?'active':''}" data-t="promos">🎟️ Промокоды${(overview?.promos||[]).length ? ` (${overview.promos.length})` : ''}</button>
          <button class="tab-btn ${activeTab==='logs'?'active':''}" data-t="logs">Логи</button>
          <button class="tab-btn ${activeTab==='ipbans'?'active':''}" data-t="ipbans">Баны и Разбан${((st.bannedCount||0)+(st.ipBannedCount||0)) ? ` (${(st.bannedCount||0)+(st.ipBannedCount||0)})` : ''}</button>
          <button class="tab-btn ${activeTab==='chat'?'active':''}" data-t="chat">💬 Чат</button>
          <button class="tab-btn ${activeTab==='support'?'active':''}" data-t="support">Поддержка${st.openTicketsCount ? ` (${st.openTicketsCount})` : ''}</button>
          <button class="tab-btn ${activeTab==='broadcast'?'active':''}" data-t="broadcast">Рассылка${st.marketingCount ? ` (${st.marketingCount})` : ''}</button>
          <button class="tab-btn ${activeTab==='stats'?'active':''}" data-t="stats">Статистика</button>
        </div>

        <div id="tab-body"></div>
      </div>`;

    document.getElementById('tb-ck').onclick = () => openAdminCookieModal();
    document.getElementById('tb-ref').onclick = async () => { await loadOverview(); render(); toast('Обновлено'); };
    document.getElementById('tb-out').onclick = () => { token = ''; overview = null; sessionStorage.removeItem('su_adm_token'); syncAdminUrl('auth', true); renderLogin(); };
    document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
      activeTab = b.dataset.t;
      AdminCookies.saveTab(activeTab);
      const tb = document.getElementById('tab-body');
      if (tb) delete tb.dataset.chatLoadedOnce;
      render();
    });

    renderTabBody();
    syncAdminCookieBanner();
    clearInterval(refreshTimer);
    refreshTimer = setInterval(async () => {
      if (!token || document.hidden || !$modalBg.classList.contains('hidden')) return;
      await loadOverview();
      if (activeTab === 'stats' || activeTab === 'support') render();
    }, 10000);
  }

  if (IS_ADM_HTTP) {
    window.addEventListener('popstate', () => {
      if (!token || !overview) renderLogin();
      else syncAdminUrl('admin', true);
    });
  }

  // Strict auth check on boot: verify token with server BEFORE ever showing /admin/
  if (token) {
    $root.innerHTML = '<div class="wrap"><div class="card login-box" style="text-align:center;color:var(--sub);font-weight:700">Проверка авторизации...</div></div>';
    loadOverview().then(() => {
      if (token && overview) {
        syncAdminUrl('admin', true);
        render();
      } else {
        token = '';
        overview = null;
        sessionStorage.removeItem('su_adm_token');
        renderLogin();
      }
    });
  } else {
    renderLogin();
  }
})();
