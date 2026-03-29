/* ── Bar Scheduler — SPA ─────────────────────────────────────────────────── */
'use strict';

const API = './api';
let TOKEN    = localStorage.getItem('bs_token')  || '';
let USER     = JSON.parse(localStorage.getItem('bs_user') || 'null');
let DAYS     = [];   // [{day_id, day_name}]
let FEATURES = {};   // {route: boolean} — empty = dev (all open)

// ── API helpers ───────────────────────────────────────────────────────────────

async function api(method, path, body = null) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${TOKEN}` },
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`${API}/${path}`, opts);
  const json = await res.json();
  if (!res.ok) throw new Error(json.message || `HTTP ${res.status}`);
  return json.data;
}

const GET    = (path)        => api('GET',    path);
const POST   = (path, body)  => api('POST',   path, body);
const PUT    = (path, body)  => api('PUT',    path, body);
const PATCH  = (path, body)  => api('PATCH',  path, body);
const DELETE = (path)        => api('DELETE', path);

// ── Date formatting ───────────────────────────────────────────────────────────
function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}
function fmtDateTime(dt) {
  if (!dt) return '—';
  const [date, time] = dt.split(' ');
  return `${fmtDate(date)}${time ? ' ' + time.slice(0, 5) : ''}`;
}

// ── Feature flags ─────────────────────────────────────────────────────────────

async function load_features() {
  try {
    FEATURES = await GET('feature_flags.php');
  } catch(_) {
    FEATURES = {}; // fail open
  }
}

// Returns true if the route is accessible for the current user.
// Dev always has access; empty FEATURES (dev) = all open.
function is_enabled(route) {
  if (USER?.role === 'dev') return true;
  if (Object.keys(FEATURES).length === 0) return true; // not loaded yet — open
  if (!(route in FEATURES)) return true; // not in flags — open
  return !!FEATURES[route];
}

// ── Alert ─────────────────────────────────────────────────────────────────────

function alert_show(msg, type = 'success') {
  const bar = document.getElementById('alert-bar');
  const el  = document.createElement('div');
  el.className = `alert alert-${type}`;
  el.textContent = msg;
  bar.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ── Modal ─────────────────────────────────────────────────────────────────────

function modal_open(title, bodyHtml, onSubmit, submitLabel = 'Salva') {
  close_modal();
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.id = 'active-modal';
  ov.innerHTML = `
    <div class="modal">
      <div class="modal-head">
        <h3>${title}</h3>
        <button class="modal-close" onclick="close_modal()">×</button>
      </div>
      <div class="modal-body">
        <form id="modal-form">
          ${bodyHtml}
          <div class="form-actions">
            <button type="button" class="btn btn-ghost" onclick="close_modal()">Annulla</button>
            <button type="submit" class="btn btn-primary">${submitLabel}</button>
          </div>
        </form>
      </div>
    </div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', e => { if (e.target === ov) close_modal(); });
  document.getElementById('modal-form').addEventListener('submit', async e => {
    e.preventDefault();
    try {
      await onSubmit();
    } catch (err) {
      alert_show(err.message, 'error');
    }
  });
}

function close_modal() {
  document.getElementById('active-modal')?.remove();
}

// ── Router ────────────────────────────────────────────────────────────────────

const ROUTES = {
  dashboard:         render_dashboard,
  employees:         render_employees,
  coverage:          render_coverage,
  runs:              render_runs,
  hour_bank:         render_hour_bank,
  my_schedule:       render_my_schedule,
  my_requests:       render_my_requests,
  admin_requests:    render_admin_requests,
  consuntivo:        render_consuntivo,
  ore:               render_ore,
  admin_consuntivo:  render_admin_consuntivo,
  admin_archive:     render_admin_archive,
  my_archive:        render_my_archive,
  feature_flags:     render_feature_flags,
};

let current_route = '';

function navigate(route) {
  if (current_route !== route) _ore_tab = 'consuntivo'; // reset tab on nav change
  current_route = route;
  document.querySelectorAll('#main-nav a').forEach(a => {
    a.classList.toggle('active', a.dataset.route === route);
  });
  document.querySelectorAll('#bottom-nav .bnav-item').forEach(b => {
    b.classList.toggle('active', b.dataset.route === route);
  });
  document.getElementById('page-title').textContent = {
    dashboard:         'Dashboard',
    employees:         'Dipendenti',
    coverage:          'Zone di Copertura',
    runs:              'Turni',
    hour_bank:         'Banca Ore',
    my_schedule:       'I miei turni',
    my_requests:       'Richieste',
    admin_requests:    'Richieste',
    consuntivo:        'Le mie ore',
    ore:               'Ore & Presenze',
    admin_consuntivo:  'Ore & Presenze',
    admin_archive:     'Archivio',
    my_archive:        'Archivio',
    feature_flags:     'Accessi & Ruoli',
  }[route] || '';
  // Block disabled routes (feature_flags is always accessible to admin/dev)
  if (!is_enabled(route) && route !== 'feature_flags') {
    document.getElementById('content').innerHTML = `
      <div class="empty-msg">
        <div style="font-size:52px;margin-bottom:16px">🔒</div>
        <div style="font-weight:700;font-size:16px;color:var(--text)">Funzionalità non disponibile</div>
        <div style="font-size:13px;margin-top:8px">
          Questa sezione non è attualmente abilitata per il tuo profilo.
        </div>
      </div>`;
    return;
  }
  const fn = ROUTES[route];
  if (fn) fn();
}

// ── Auth ──────────────────────────────────────────────────────────────────────

async function login(username, password) {
  const data = await api('POST', 'auth.php', { username, password });
  TOKEN = data.access_token;
  USER  = { username: data.username, role: data.role, employee_id: data.employee_id ?? null };
  localStorage.setItem('bs_token', TOKEN);
  localStorage.setItem('bs_user',  JSON.stringify(USER));
}

async function logout() {
  try { await DELETE('auth.php'); } catch (_) {}
  TOKEN = ''; USER = null;
  localStorage.removeItem('bs_token');
  localStorage.removeItem('bs_user');
  show_login();
}

// ── App shell ─────────────────────────────────────────────────────────────────

// Admin sidebar — grouped with section separators
const NAV_ADMIN_ITEMS = [
  { route: 'dashboard',        icon: '📊', label: 'Dashboard' },
  { sep: 'Pianificazione' },
  { route: 'runs',             icon: '⚙️', label: 'Turni & Schedule' },
  { route: 'coverage',         icon: '🗓', label: 'Zone di Copertura' },
  { sep: 'Team' },
  { route: 'employees',        icon: '👥', label: 'Dipendenti' },
  { route: 'hour_bank',        icon: '⏱', label: 'Banca Ore' },
  { sep: 'Presenze' },
  { route: 'admin_consuntivo', icon: '📋', label: 'Ore & Timbrature' },
  { route: 'admin_requests',   icon: '📬', label: 'Richieste' },
  { route: 'admin_archive',    icon: '🗂', label: 'Archivio storico' },
  { sep: 'Sistema' },
  { route: 'feature_flags',    icon: '🛡', label: 'Accessi & Ruoli' },
];

// Bottom nav — 5 most-used daily admin routes
const BNAV_ADMIN_ITEMS = [
  { route: 'dashboard',        icon: '📊', label: 'Home' },
  { route: 'admin_consuntivo', icon: '📋', label: 'Ore' },
  { route: 'admin_requests',   icon: '📬', label: 'Richieste' },
  { route: 'admin_archive',    icon: '🗂', label: 'Archivio' },
  { route: 'runs',             icon: '⚙️', label: 'Turni' },
];

// Employee — 3 items; archivio integrato nella pagina Ore
const NAV_EMPLOYEE_ITEMS = [
  { route: 'my_schedule', icon: '📅', label: 'I miei turni' },
  { route: 'ore',         icon: '📋', label: 'Le mie ore' },
  { route: 'my_requests', icon: '📝', label: 'Richieste' },
];

function _build_sidebar_nav(items) {
  return items.map(it => {
    if (it.sep) return `<span class="nav-group-label">${it.sep}</span>`;
    const disabled = !is_enabled(it.route);
    return `<a href="#" data-route="${it.route}" ${disabled ? 'class="nav-disabled"' : ''}>
       <span class="nav-icon">${it.icon}</span>${it.label}
       ${disabled ? '<span class="nav-lock">🔒</span>' : ''}
     </a>`;
  }).join('');
}

function _build_bottom_nav(items) {
  return items.map(it => {
    const disabled = !is_enabled(it.route);
    return `<button class="bnav-item${disabled ? ' nav-disabled' : ''}" data-route="${it.route}">
       <span class="bnav-icon">${it.icon}</span>${it.label}
     </button>`;
  }).join('');
}

async function show_app() {
  await load_features();
  document.getElementById('login-page').style.display = 'none';
  document.getElementById('app').style.display = 'flex';

  const name      = USER?.username || '—';
  const roleLabel = USER?.role === 'employee' ? 'Dipendente' : USER?.role === 'dev' ? 'Dev' : 'Admin';
  const initial   = name.charAt(0).toUpperCase();

  // Sidebar user card
  const sbAvatar = document.getElementById('sidebar-avatar');
  const sbName   = document.getElementById('sidebar-username');
  const sbRole   = document.getElementById('sidebar-role');
  if (sbAvatar) sbAvatar.textContent = initial;
  if (sbName)   sbName.textContent   = name;
  if (sbRole)   sbRole.textContent   = roleLabel;

  // Topbar avatar (mobile)
  const tbAvatar = document.getElementById('topbar-avatar');
  if (tbAvatar) tbAvatar.textContent = initial;

  const isEmployee = USER?.role === 'employee' || USER?.role === 'dev';
  const sideItems  = isEmployee ? NAV_EMPLOYEE_ITEMS  : NAV_ADMIN_ITEMS;
  const bnavItems  = isEmployee ? NAV_EMPLOYEE_ITEMS  : BNAV_ADMIN_ITEMS;

  // Sidebar nav
  const nav = document.getElementById('main-nav');
  nav.innerHTML = _build_sidebar_nav(sideItems);
  nav.querySelectorAll('a').forEach(a => {
    a.addEventListener('click', e => { e.preventDefault(); navigate(a.dataset.route); });
  });

  // Bottom nav (mobile)
  const bnav = document.getElementById('bottom-nav');
  if (bnav) {
    bnav.innerHTML = _build_bottom_nav(bnavItems);
    bnav.querySelectorAll('.bnav-item').forEach(b => {
      b.addEventListener('click', () => navigate(b.dataset.route));
    });
  }

  navigate(isEmployee ? 'my_schedule' : 'dashboard');
}

function show_login() {
  document.getElementById('login-page').style.display = 'flex';
  document.getElementById('app').style.display = 'none';
}

// ── Dashboard ─────────────────────────────────────────────────────────────────

async function render_dashboard() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';
  const d = await GET('dashboard.php').catch(e => { c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null; });
  if (!d) return;

  const latest = d.latest_run;
  c.innerHTML = `
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">Dipendenti</div>
        <div class="stat-value">${d.employees_count}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Zone Copertura</div>
        <div class="stat-value">${d.zones_count}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Schedule Runs</div>
        <div class="stat-value">${d.runs_count}</div>
        <div class="stat-sub">${d.published_count} pubblicati</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Miglior Fitness</div>
        <div class="stat-value" style="font-size:20px">${d.best_fitness !== null ? d.best_fitness.toFixed(1) : '—'}</div>
      </div>
    </div>

    ${latest ? `
    <div class="table-wrap" style="margin-bottom:24px">
      <div class="table-header"><h3>Ultimo Run</h3></div>
      <table>
        <tr><th>Run ID</th><th>Settimana</th><th>Fitness</th><th>Stato</th><th>Creato</th></tr>
        <tr>
          <td>#${latest.run_id}</td>
          <td>${latest.week_start} → ${latest.week_end}</td>
          <td>${latest.fitness_score ?? '—'}</td>
          <td>${badge_status(latest.status || (latest.is_published ? 'confermato' : 'proposta'))}</td>
          <td>${latest.created_at}</td>
        </tr>
      </table>
    </div>` : ''}

    ${d.top_balance.length ? `
    <div class="table-wrap">
      <div class="table-header"><h3>Saldo Ore Maggiore (pubblicati)</h3></div>
      <table>
        <tr><th>Dipendente</th><th>Run Pubblicati</th><th>Saldo Cumulativo</th></tr>
        ${d.top_balance.map(b => `
          <tr>
            <td>${b.employee_name}</td>
            <td>${b.published_runs_count}</td>
            <td class="${delta_class(b.cumulative_balance)}">${fmt_delta(b.cumulative_balance)}</td>
          </tr>`).join('')}
      </table>
    </div>` : ''}
  `;
}

// ── Employees ─────────────────────────────────────────────────────────────────

async function render_employees() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';
  const [emps] = await Promise.all([
    GET('employees.php'),
    load_days(),
  ]).catch(e => { c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return [null]; });
  if (!emps) return;

  c.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <h3>Dipendenti (${emps.length})</h3>
        <button class="btn btn-primary btn-sm" onclick="emp_create()">+ Nuovo</button>
      </div>
      <table>
        <tr>
          <th>Nome</th>
          <th>Ore</th>
          <th>Giorni</th>
          <th>Account</th>
          <th>Azioni</th>
        </tr>
        ${emps.map(e => {
          const st = e.account_status; // 'none' | 'pending' | 'expired' | 'active' | 'manual'
          const accountBadge =
            st === 'active'  ? `<span class="badge badge-success">✓ Attivo</span>` :
            st === 'pending' ? `<span class="badge badge-warning">⏳ Invito inviato</span>` :
            st === 'expired' ? `<span class="badge badge-danger">⚠ Invito scaduto</span>` :
            st === 'manual'  ? `<span class="badge badge-accent">⚙ Manuale</span>` :
                               `<span class="badge badge-storico">✗ Nessun accesso</span>`;
          const credLabel =
            st === 'active'  ? 'Credenziali' :
            st === 'pending' ? 'Reinvia invito' :
            st === 'expired' ? 'Reinvia invito' :
                               'Crea accesso';
          const credBtn = `<button class="btn btn-subtle btn-sm"
                             onclick="emp_invite_modal(${e.employee_id},'${e.name.replace(/'/g,"\\'")}','${(e.email||'').replace(/'/g,"\\'")}','${(e.username||'').replace(/'/g,"\\'")}','${st}',${st==='pending'?1:0})">
                             🔑 ${credLabel}</button>`;
          const switchBtn = (st === 'active' || st === 'manual')
            ? `<button class="btn btn-subtle btn-sm"
                        onclick="impersonate(${e.employee_id},'${e.name.replace(/'/g,"\\'")}')">
                        👁 Entra come</button>`
            : '';
          return `
          <tr>
            <td>
              <strong>${e.name}</strong>
              ${e.email ? `<div style="font-size:11px;color:var(--text-muted)">${e.email}</div>` : ''}
            </td>
            <td>
              ${e.contracted_hours}h
              ${e.min_hours ? `<span class="badge badge-warning" style="margin-left:4px">${e.min_hours}h min</span>` : ''}
            </td>
            <td style="font-size:12px;color:var(--text-muted)">${e.available_days_str || '—'}</td>
            <td>${accountBadge}</td>
            <td>
              <div style="display:flex;gap:4px;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="emp_edit(${e.employee_id})">✏️ Modifica</button>
                ${credBtn}
                ${switchBtn}
                <button class="btn btn-danger btn-sm" onclick="emp_delete(${e.employee_id},'${e.name.replace(/'/g,"\\'")}')">🗑</button>
              </div>
            </td>
          </tr>`;
        }).join('')}
      </table>
    </div>`;
}

function emp_form_html(emp = null) {
  const days_html = DAYS.map(d => `
    <label class="day-check">
      <input type="checkbox" name="avail_day" value="${d.day_id}"
        ${emp && emp.available_days?.some(x => x.day_id == d.day_id) ? 'checked' : ''}>
      ${d.day_name}
    </label>`).join('');

  return `
    <div class="form-row">
      <div class="form-group">
        <label>Nome</label>
        <input type="text" id="f-name" value="${emp?.name ?? ''}" required>
      </div>
      <div class="form-group">
        <label>Ore Contratto / settimana</label>
        <input type="number" id="f-hours" value="${emp?.contracted_hours ?? 40}" min="1" max="100" step="0.5" required>
      </div>
    </div>
    <div class="form-group">
      <label>Ore Minime / settimana <small style="color:var(--text-dim)">(lascia vuoto = uguale al contratto)</small></label>
      <input type="number" id="f-min-hours" value="${emp?.min_hours ?? ''}" min="1" max="100" step="0.5" placeholder="es. 48">
    </div>
    <div class="form-group">
      <label>Giorni Disponibili</label>
      <div class="day-grid">${days_html}</div>
    </div>

    <div id="windows-section">
      <label style="margin-bottom:8px;display:block">Finestre Orarie (opzionale)</label>
      <div id="windows-list"></div>
      <button type="button" class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="add_window_row()">+ Aggiungi Finestra</button>
    </div>
    <div id="fixed-section" style="margin-top:16px">
      <label style="margin-bottom:8px;display:block">Turno Fisso (opzionale)</label>
      <div id="fixed-list"></div>
      <button type="button" class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="add_fixed_row()">+ Aggiungi Turno Fisso</button>
    </div>`;
}

window.add_window_row = function(day_id='', start='', end='') {
  const cont = document.getElementById('windows-list');
  const row  = document.createElement('div');
  row.className = 'form-row'; row.style.cssText = 'margin-bottom:8px;align-items:end';
  row.innerHTML = `
    <div class="form-group" style="margin:0">
      <label>Giorno</label>
      <select class="win-day">${DAYS.map(d=>`<option value="${d.day_id}" ${d.day_id==day_id?'selected':''}>${d.day_name}</option>`).join('')}</select>
    </div>
    <div class="form-group" style="margin:0">
      <label>Inizio (h)</label>
      <input type="number" class="win-start" value="${start}" min="4" max="22" step="0.5">
    </div>
    <div class="form-group" style="margin:0">
      <label>Fine (h)</label>
      <input type="number" class="win-end" value="${end}" min="4" max="22" step="0.5">
    </div>
    <button type="button" class="btn btn-danger btn-sm" style="margin-bottom:0" onclick="this.parentElement.remove()">✕</button>`;
  cont.appendChild(row);
};

window.add_fixed_row = function(day_id='', start='', end='') {
  const cont = document.getElementById('fixed-list');
  const row  = document.createElement('div');
  row.className = 'form-row'; row.style.cssText = 'margin-bottom:8px;align-items:end';
  row.innerHTML = `
    <div class="form-group" style="margin:0">
      <label>Giorno</label>
      <select class="fix-day">${DAYS.map(d=>`<option value="${d.day_id}" ${d.day_id==day_id?'selected':''}>${d.day_name}</option>`).join('')}</select>
    </div>
    <div class="form-group" style="margin:0">
      <label>Inizio (h)</label>
      <input type="number" class="fix-start" value="${start}" min="4" max="22" step="0.5">
    </div>
    <div class="form-group" style="margin:0">
      <label>Fine (h)</label>
      <input type="number" class="fix-end" value="${end}" min="4" max="22" step="0.5">
    </div>
    <button type="button" class="btn btn-danger btn-sm" style="margin-bottom:0" onclick="this.parentElement.remove()">✕</button>`;
  cont.appendChild(row);
};

function collect_emp_body() {
  const name     = document.getElementById('f-name').value.trim();
  const hours    = parseFloat(document.getElementById('f-hours').value);
  const minHours = document.getElementById('f-min-hours').value.trim();
  const avail_days = [...document.querySelectorAll('input[name=avail_day]:checked')].map(x => +x.value);
  const windows = [...document.querySelectorAll('#windows-list .form-row')].map(r => ({
    day_id:     +r.querySelector('.win-day').value,
    start_time: +r.querySelector('.win-start').value,
    end_time:   +r.querySelector('.win-end').value,
  }));
  const fixed = [...document.querySelectorAll('#fixed-list .form-row')].map(r => ({
    day_id:     +r.querySelector('.fix-day').value,
    start_time: +r.querySelector('.fix-start').value,
    end_time:   +r.querySelector('.fix-end').value,
  }));
  return { name, contracted_hours: hours,
           min_hours: minHours !== '' ? parseFloat(minHours) : '',
           available_days: avail_days,
           availability_windows: windows, fixed_schedules: fixed };
}

window.emp_create = function() {
  modal_open('Nuovo Dipendente', emp_form_html(), async () => {
    await POST('employees.php', collect_emp_body());
    close_modal(); alert_show('Dipendente creato'); render_employees();
  });
};

window.emp_edit = async function(id) {
  const emp = await GET(`employees.php?id=${id}`).catch(e => { alert_show(e.message,'error'); return null; });
  if (!emp) return;
  modal_open(`Modifica: ${emp.name}`, emp_form_html(emp), async () => {
    await PUT(`employees.php?id=${id}`, collect_emp_body());
    close_modal(); alert_show('Dipendente aggiornato'); render_employees();
  });
  // Pre-fill windows & fixed
  (emp.availability_windows || []).forEach(w => add_window_row(w.day_id, w.start_time, w.end_time));
  (emp.fixed_schedules       || []).forEach(f => add_fixed_row(f.day_id, f.start_time, f.end_time));
};

window.emp_delete = async function(id, name) {
  if (!confirm(`Eliminare ${name}? Questa azione è irreversibile.`)) return;
  try {
    await DELETE(`employees.php?id=${id}`);
    alert_show(`${name} eliminato`);
    render_employees();
  } catch (e) { alert_show(e.message, 'error'); }
};

// ── Employee invite / credential management ───────────────────────────────────

window.emp_invite_modal = function(emp_id, emp_name, emp_email, emp_username, st, invitePending) {
  const suggested_user = emp_username || emp_name.toLowerCase()
    .replace(/\s+/g, '.').replace(/[^a-z0-9.]/g, '').slice(0, 20);

  // ── State: password set via invite (truly active) ─────────────────────────
  if (st === 'active') {
    modal_open(`🔑 Credenziali — ${emp_name}`, `
      <div style="display:flex;align-items:center;gap:10px;padding:14px;
                  background:var(--success-bg);border:1px solid var(--success);
                  border-radius:var(--r-sm);margin-bottom:20px">
        <span style="font-size:22px">✅</span>
        <div>
          <div style="font-weight:600;color:var(--success)">Account attivo</div>
          <div style="font-size:12px;color:var(--text-muted)">
            Username: <strong>${emp_username}</strong>
            ${emp_email ? ` · Email: ${emp_email}` : ''}
          </div>
        </div>
      </div>
      <div class="form-group">
        <label>Nuova email (opzionale, aggiorna e reinvia)</label>
        <input type="email" id="inv-email" value="${emp_email}" placeholder="nome@esempio.com">
      </div>
      <div class="form-group">
        <label>Username</label>
        <input type="text" id="inv-username" value="${emp_username}" placeholder="es. mario.rossi">
      </div>
      <div style="background:var(--warning-bg);border:1px solid var(--warning);
                  border-radius:var(--r-sm);padding:12px;font-size:12px;color:var(--text-muted)">
        ⚠️ Reimpostare la password invierà un nuovo link via email. La password attuale rimarrà valida fino a quando il dipendente non usa il link.
      </div>`,
    async () => {
      const email    = document.getElementById('inv-email').value.trim();
      const username = document.getElementById('inv-username').value.trim();
      if (!email || !username) throw new Error('Email e username sono obbligatori');
      const res = await POST('invite.php', { employee_id: emp_id, email, username });
      close_modal();
      render_employees();
      _show_invite_result(res, email);
    }, 'Reimposta password');
    return;
  }

  // ── State: invite sent but not yet accepted ───────────────────────────────
  // ── State: no account yet ─────────────────────────────────────────────────
  const infoBox = invitePending ? `
    <div style="display:flex;align-items:center;gap:10px;padding:14px;
                background:var(--warning-bg);border:1px solid var(--warning);
                border-radius:var(--r-sm);margin-bottom:20px">
      <span style="font-size:22px">⏳</span>
      <div>
        <div style="font-weight:600;color:var(--warning)">Invito in attesa</div>
        <div style="font-size:12px;color:var(--text-muted)">Il dipendente non ha ancora impostato la password.</div>
      </div>
    </div>` : '';

  modal_open(`🔑 Credenziali — ${emp_name}`, `
    ${infoBox}
    <div class="form-group">
      <label>Email dipendente</label>
      <input type="email" id="inv-email" value="${emp_email}" placeholder="nome@esempio.com" required>
    </div>
    <div class="form-group">
      <label>Username (per il login)</label>
      <input type="text" id="inv-username" value="${suggested_user}" placeholder="es. mario.rossi" required>
    </div>
    <div style="background:var(--accent-bg);border:1px solid var(--accent-border);
                border-radius:var(--r-sm);padding:12px;font-size:12px;color:var(--text-muted)">
      📧 Verrà inviata una email con un link per impostare la password (valido 3 giorni).
    </div>`,
  async () => {
    const email    = document.getElementById('inv-email').value.trim();
    const username = document.getElementById('inv-username').value.trim();
    if (!email || !username) throw new Error('Email e username sono obbligatori');
    const res = await POST('invite.php', { employee_id: emp_id, email, username });
    close_modal();
    render_employees();
    _show_invite_result(res, email);
  }, invitePending ? 'Reinvia invito' : 'Invia invito');
};

function _show_invite_result(res, email) {
  const emailStatus = res.sent
    ? `<div style="color:var(--success);font-size:13px;margin-bottom:12px">✅ Email inviata a <strong>${email}</strong></div>`
    : `<div style="color:var(--warning);font-size:13px;margin-bottom:12px">⚠️ Email non recapitata — condividi il link manualmente</div>`;

  // Show a modal with the link and a copy button
  close_modal();
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.id = 'active-modal';
  ov.innerHTML = `
    <div class="modal">
      <div class="modal-head">
        <h3>🔑 Link di accesso creato</h3>
        <button class="modal-close" onclick="close_modal()">×</button>
      </div>
      <div class="modal-body">
        ${emailStatus}
        <div style="font-size:13px;color:var(--text-muted);margin-bottom:8px">
          Condividi questo link con il dipendente per impostare la password:
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <input type="text" id="invite-url-input" value="${res.setup_url}" readonly
                 style="font-size:12px;font-family:monospace;background:var(--bg)">
          <button class="btn btn-primary btn-sm" style="flex-shrink:0"
                  onclick="_copy_invite_url()">📋 Copia</button>
        </div>
        <div style="font-size:11px;color:var(--text-dim);margin-top:8px">
          Il link è valido per 3 giorni.
        </div>
        <div class="form-actions" style="margin-top:20px">
          <button class="btn btn-ghost" onclick="close_modal()">Chiudi</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', e => { if (e.target === ov) close_modal(); });
}

window._copy_invite_url = function() {
  const input = document.getElementById('invite-url-input');
  if (!input) return;
  navigator.clipboard?.writeText(input.value).then(() => {
    alert_show('Link copiato negli appunti');
  }).catch(() => {
    input.select();
    document.execCommand('copy');
    alert_show('Link copiato');
  });
};

// ── Impersonation ─────────────────────────────────────────────────────────────

window.impersonate = async function(employee_id, emp_name) {
  if (!confirm(`Vuoi navigare come "${emp_name}"? Potrai tornare all'admin in qualsiasi momento.`)) return;
  try {
    const data = await POST('impersonate.php', { employee_id });
    // Save current admin token
    localStorage.setItem('bs_admin_token', TOKEN);
    localStorage.setItem('bs_admin_user',  JSON.stringify(USER));

    // Switch to employee session
    TOKEN = data.access_token;
    USER  = { username: data.username, role: data.role, employee_id: data.employee_id };
    localStorage.setItem('bs_token', TOKEN);
    localStorage.setItem('bs_user',  JSON.stringify(USER));

    show_app();
    _render_impersonation_banner(emp_name);
  } catch(e) { alert_show(e.message, 'error'); }
};

window.exit_impersonation = function() {
  const adminToken = localStorage.getItem('bs_admin_token');
  const adminUser  = JSON.parse(localStorage.getItem('bs_admin_user') || 'null');
  if (!adminToken || !adminUser) { logout(); return; }

  TOKEN = adminToken;
  USER  = adminUser;
  localStorage.setItem('bs_token', TOKEN);
  localStorage.setItem('bs_user',  JSON.stringify(USER));
  localStorage.removeItem('bs_admin_token');
  localStorage.removeItem('bs_admin_user');

  document.getElementById('impersonation-bar')?.remove();
  show_app();
};

function _render_impersonation_banner(emp_name) {
  document.getElementById('impersonation-bar')?.remove();
  const bar = document.createElement('div');
  bar.id = 'impersonation-bar';
  bar.style.cssText = [
    'position:fixed;top:0;left:0;right:0;z-index:500',
    'background:var(--warning);color:#111',
    'display:flex;align-items:center;justify-content:center;gap:12px',
    'padding:8px 16px;font-size:13px;font-weight:600',
  ].join(';');
  bar.innerHTML = `
    <span>👁 Stai navigando come <strong>${emp_name}</strong></span>
    <button onclick="exit_impersonation()"
            style="background:#111;color:var(--warning);border:none;border-radius:6px;
                   padding:5px 12px;cursor:pointer;font-weight:600;font-size:12px">
      ← Torna all'admin
    </button>`;
  document.body.prepend(bar);
  // Push content down
  document.getElementById('app').style.marginTop = bar.offsetHeight + 'px';
}

// ── Coverage Zones ────────────────────────────────────────────────────────────

async function render_coverage() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';
  const [zones] = await Promise.all([GET('coverage_zones.php'), load_days()])
    .catch(e => { c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return [null]; });
  if (!zones) return;

  c.innerHTML = `
    <div class="table-wrap">
      <div class="table-header">
        <h3>Zone di Copertura (${zones.length})</h3>
        <button class="btn btn-primary btn-sm" onclick="zone_create()">+ Nuova</button>
      </div>
      <table>
        <tr><th>ID</th><th>Giorno</th><th>Nome</th><th>Inizio</th><th>Fine</th><th>Min Staff</th><th>Azioni</th></tr>
        ${zones.map(z => `
          <tr>
            <td>${z.zone_id}</td>
            <td>${z.day_name}</td>
            <td>${z.zone_name}</td>
            <td>${fmt_time(z.start_time)}</td>
            <td>${fmt_time(z.end_time)}</td>
            <td><span class="badge badge-accent">${z.min_staff}</span></td>
            <td>
              <button class="btn btn-ghost btn-sm" onclick="zone_edit(${z.zone_id})">✏️</button>
              <button class="btn btn-danger btn-sm" style="margin-left:6px" onclick="zone_delete(${z.zone_id})">🗑</button>
            </td>
          </tr>`).join('')}
      </table>
    </div>`;
}

function zone_form_html(z = null) {
  return `
    <div class="form-row">
      <div class="form-group">
        <label>Giorno</label>
        <select id="z-day">
          ${DAYS.map(d => `<option value="${d.day_id}" ${z && z.day_id==d.day_id?'selected':''}>${d.day_name}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label>Nome Zona</label>
        <input type="text" id="z-name" value="${z?.zone_name ?? ''}" required>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Inizio (h, es. 7.5 = 07:30)</label>
        <input type="number" id="z-start" value="${z?.start_time ?? 7}" min="4" max="22" step="0.5" required>
      </div>
      <div class="form-group">
        <label>Fine (h)</label>
        <input type="number" id="z-end" value="${z?.end_time ?? 15}" min="4" max="22" step="0.5" required>
      </div>
    </div>
    <div class="form-group">
      <label>Min Staff</label>
      <input type="number" id="z-staff" value="${z?.min_staff ?? 1}" min="1" max="20" required>
    </div>`;
}

function collect_zone() {
  return {
    day_id:     +document.getElementById('z-day').value,
    zone_name:   document.getElementById('z-name').value.trim(),
    start_time: +document.getElementById('z-start').value,
    end_time:   +document.getElementById('z-end').value,
    min_staff:  +document.getElementById('z-staff').value,
  };
}

window.zone_create = () => modal_open('Nuova Zona', zone_form_html(), async () => {
  await POST('coverage_zones.php', collect_zone());
  close_modal(); alert_show('Zona creata'); render_coverage();
});

window.zone_edit = async id => {
  const z = await GET(`coverage_zones.php?id=${id}`).catch(e => { alert_show(e.message,'error'); return null; });
  if (!z) return;
  modal_open(`Modifica Zona #${id}`, zone_form_html(z), async () => {
    await PUT(`coverage_zones.php?id=${id}`, collect_zone());
    close_modal(); alert_show('Zona aggiornata'); render_coverage();
  });
};

window.zone_delete = async id => {
  if (!confirm(`Eliminare zona #${id}?`)) return;
  try { await DELETE(`coverage_zones.php?id=${id}`); alert_show('Zona eliminata'); render_coverage(); }
  catch(e) { alert_show(e.message,'error'); }
};

// ── Schedule Runs ─────────────────────────────────────────────────────────────

function badge_status(s) {
  const map = {
    proposta:   ['badge-warning',  'Proposta'],
    revisione:  ['badge-revisione','In revisione'],
    confermato: ['badge-success',  'Confermato'],
    scartati:   ['badge-storico',  'Scartato'],
  };
  const [cls, label] = map[s] || ['badge-warning', s];
  return `<span class="badge ${cls}">${label}</span>`;
}

function run_actions(r) {
  const s = r.status || (r.is_published ? 'confermato' : 'proposta');
  const btns = [
    `<button class="btn btn-ghost btn-sm" onclick="view_run_stats(${r.run_id})">📊 Statistiche</button>`,
    `<button class="btn btn-ghost btn-sm" onclick="view_assignments(${r.run_id})">📋 Turni</button>`,
    `<button class="btn btn-ghost btn-sm" onclick="view_run_bank(${r.run_id})">⏱ Ore</button>`,
  ];
  if (s === 'proposta') {
    btns.push(`<button class="btn btn-success btn-sm" onclick="run_set_status(${r.run_id},'confermato')">✅ Conferma</button>`);
    btns.push(`<button class="btn btn-danger btn-sm" onclick="run_set_status(${r.run_id},'scartati')">🗑 Scarta</button>`);
  } else if (s === 'revisione') {
    btns.push(`<button class="btn btn-success btn-sm" onclick="run_set_status(${r.run_id},'confermato')">✅ Ri-conferma</button>`);
    btns.push(`<button class="btn btn-danger btn-sm" onclick="run_set_status(${r.run_id},'scartati')">🗑 Scarta</button>`);
  } else if (s === 'confermato') {
    btns.push(`<button class="btn btn-warning btn-sm" onclick="run_set_status(${r.run_id},'revisione')">🔄 Metti in revisione</button>`);
  } else if (s === 'scartati') {
    btns.push(`<button class="btn btn-ghost btn-sm" onclick="run_set_status(${r.run_id},'proposta')">↩ Ripristina</button>`);
    btns.push(`<button class="btn btn-danger btn-sm" onclick="run_delete(${r.run_id})">🗑 Elimina</button>`);
  }
  return btns.join(' ');
}

function runs_section(label, runs) {
  if (!runs.length) return '';
  return `
    <div class="table-wrap" style="margin-bottom:24px">
      <div class="table-header"><h3>${label} (${runs.length})</h3></div>
      <table>
        <tr><th>ID</th><th>Settimana</th><th>Seed</th><th>Fitness</th><th>Stato</th><th>Richieste</th><th>Creato</th><th>Azioni</th></tr>
        ${runs.map(r => {
          const total   = r.total_requests || 0;
          const unsat   = r.unsatisfied_requests || 0;
          const sat     = total - unsat;
          const details = r.unsatisfied_details || [];
          let reqBadge;
          if (!total) {
            reqBadge = '<span style="color:var(--text-dim);font-size:12px">—</span>';
          } else {
            const onclick = `onclick="view_run_requests(${r.run_id})"`;
            const detailLines = details.length
              ? `<div style="margin-top:4px">${details.map(d =>
                  `<div style="font-size:11px;color:var(--text-dim)">• ${d}</div>`
                ).join('')}</div>`
              : '';
            const redBadge   = unsat > 0
              ? `<span class="badge badge-danger"  style="cursor:pointer;display:block;margin-bottom:2px" ${onclick}>⚠ ${unsat} non soddisfatta/e</span>${detailLines}`
              : '';
            const greenBadge = sat > 0
              ? `<span class="badge badge-success" style="cursor:pointer;display:block;margin-top:${unsat>0?'4':'0'}px" ${onclick}>✓ ${sat} soddisfatta/e</span>`
              : '';
            reqBadge = redBadge + greenBadge;
          }
          return `
          <tr class="run-row-${r.status || 'proposta'}">
            <td><strong>#${r.run_id}</strong></td>
            <td>${r.week_start}<br><small style="color:var(--text-dim)">${r.week_end}</small></td>
            <td style="font-size:12px">${r.ga_seed}</td>
            <td style="font-family:monospace;font-size:12px">${r.fitness_score ?? '—'}</td>
            <td>${badge_status(r.status || (r.is_published?'confermato':'proposta'))}</td>
            <td>${reqBadge}</td>
            <td style="font-size:12px">${fmtDateTime(r.created_at)}</td>
            <td class="actions-cell">${run_actions(r)}</td>
          </tr>`;
        }).join('')}
      </table>
    </div>`;
}

async function render_runs() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';
  const runs = await GET('schedule_runs.php').catch(e => { c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null; });
  if (!runs) return;

  const proposta   = runs.filter(r => (r.status||'proposta') === 'proposta');
  const revisione  = runs.filter(r => (r.status||'proposta') === 'revisione');
  const confermato = runs.filter(r => (r.status||'proposta') === 'confermato');
  const scartati   = runs.filter(r => (r.status||'proposta') === 'scartati');

  c.innerHTML =
    runs_section('🟢 Confermato', confermato) +
    runs_section('🟡 Proposte', proposta) +
    runs_section('🔄 In Revisione', revisione) +
    runs_section('🗄 Scartati', scartati) +
    (!runs.length ? '<div class="empty-msg">Nessun run trovato.</div>' : '');
}

window.view_run_requests = async id => {
  const reqs = await GET(`run_requests.php?run_id=${id}`).catch(e => { alert_show(e.message,'error'); return null; });
  if (!reqs) return;
  if (!reqs.length) { alert_show('Nessuna richiesta registrata per questo run'); return; }

  function build_rows(list) {
    return list.map(r => {
      const ok   = r.satisfied == 1;
      const icon = ok ? '✅' : '❌';
      const esito = ok
        ? '<span class="badge badge-success" style="font-size:11px">Soddisfatta</span>'
        : '<span class="badge badge-danger"  style="font-size:11px">Non soddisfatta</span>';
      const nota_admin = r.note_admin
        ? `<div style="font-size:11px;color:var(--text-dim);margin-top:3px">💬 ${r.note_admin}</div>`
        : '';
      const date = r.date_to && r.date_to !== r.request_date ? `${fmtDate(r.request_date)} → ${fmtDate(r.date_to)}` : fmtDate(r.request_date);
      const tipo = r.type === 'ferie' ? '🏖 Ferie' : `⏰ Fascia oraria${r.time_from ? ` (${r.time_from.slice(0,5)}–${r.time_to.slice(0,5)})` : ''}`;
      const rid  = r.request_id;

      let actions = '';
      if (!ok && r.req_status !== 'rifiutata') {
        const acceptBtn = r.req_status !== 'accettata'
          ? `<button type="button" class="btn btn-success btn-sm" onclick="run_req_set_status(${rid},'accettata',${id})">Accetta</button>`
          : '';
        // Rifiuta opens inline note form
        const rifiutaBtn = `<button type="button" class="btn btn-danger btn-sm" onclick="run_req_show_rifiuta(${rid},${id})">Rifiuta</button>`;
        actions = acceptBtn + ' ' + rifiutaBtn;
      }

      return `<tr id="req-row-${rid}">
        <td style="font-size:18px">${icon}</td>
        <td><strong>${r.employee_name}</strong></td>
        <td style="white-space:nowrap">${date}</td>
        <td>${tipo}</td>
        <td>${badge_request_status(r.req_status)}</td>
        <td>${esito}${nota_admin}</td>
        <td class="actions-cell" id="req-actions-${rid}">${actions}</td>
      </tr>`;
    }).join('');
  }

  window.run_req_show_rifiuta = (rid, run_id) => {
    document.getElementById(`req-actions-${rid}`).innerHTML = `
      <div style="display:flex;flex-direction:column;gap:4px;min-width:180px">
        <textarea id="note-rifiuto-${rid}" rows="2" style="width:100%;font-size:12px;padding:4px;border:1px solid var(--border);border-radius:4px;resize:vertical" placeholder="Motivazione (opzionale)"></textarea>
        <div style="display:flex;gap:4px">
          <button type="button" class="btn btn-danger btn-sm" onclick="run_req_conferma_rifiuto(${rid},${run_id})">Conferma rifiuto</button>
          <button type="button" class="btn btn-ghost btn-sm" onclick="render_modal(window._run_req_list)">Annulla</button>
        </div>
      </div>`;
  };

  window.run_req_conferma_rifiuto = async (rid, run_id) => {
    const note = document.getElementById(`note-rifiuto-${rid}`)?.value?.trim() || null;
    try {
      await PATCH(`requests.php?id=${rid}`, { status: 'rifiutata', note_admin: note });
      alert_show('Richiesta rifiutata');
      const updated = await GET(`run_requests.php?run_id=${run_id}`);
      render_modal(updated);
    } catch(e) { alert_show(e.message, 'error'); }
  };

  function render_modal(list) {
    modal_open(`Richieste — Run #${id}`, `
      <table>
        <tr><th></th><th>Dipendente</th><th>Periodo</th><th>Tipo</th><th>Stato richiesta</th><th>Esito</th><th>Azione</th></tr>
        ${build_rows(list)}
      </table>`, async () => close_modal());
    document.querySelector('.form-actions').innerHTML =
      '<button type="button" class="btn btn-ghost" onclick="close_modal()">Chiudi</button>';
  }

  render_modal(reqs);

  // Expose refresh so status-change buttons can reload in place
  window._run_req_list = reqs;
  window.run_req_set_status = async (req_id, status, run_id) => {
    try {
      await PATCH(`requests.php?id=${req_id}`, { status });
      alert_show(`Richiesta → ${status}`);
      // Refresh modal with updated data
      const updated = await GET(`run_requests.php?run_id=${run_id}`);
      render_modal(updated);
    } catch(e) { alert_show(e.message, 'error'); }
  };
};

window.run_set_status = async (id, status) => {
  const labels = { confermato: 'confermare', storico: 'archiviare', proposta: 'riportare a proposta' };
  if (!confirm(`Vuoi ${labels[status] || status} il run #${id}?`)) return;
  try {
    await PATCH(`schedule_runs.php?id=${id}`, { status });
    alert_show(`Run #${id} → ${status}`);
    render_runs();
  } catch(e) { alert_show(e.message,'error'); }
};

window.run_delete = async id => {
  if (!confirm(`Eliminare run #${id} e tutti i dati collegati?`)) return;
  try { await DELETE(`schedule_runs.php?id=${id}`); alert_show('Run eliminato'); render_runs(); }
  catch(e) { alert_show(e.message,'error'); }
};

// ── Run Statistics ────────────────────────────────────────────────────────────

window.view_run_stats = async id => {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento statistiche…</div>';
  const d = await GET(`run_stats.php?run_id=${id}`).catch(e => { alert_show(e.message,'error'); render_runs(); return null; });
  if (!d) return;

  const run = d.run;
  const s   = d.summary;

  // Hours table
  const hoursRows = d.hours.map(h => {
    const min    = h.min_hours ?? h.contracted_hours_snapshot;
    const target = Math.max(h.contracted_hours_snapshot, parseFloat(min));
    const ot     = Math.max(0, h.scheduled_hours - target);
    const under  = h.scheduled_hours < parseFloat(min);
    const cls    = ot > 0 ? 'delta-pos' : (under ? 'delta-neg' : 'delta-zero');
    const stato  = under ? '⚠ Sotto min' : (ot > 0 ? `⚠ +${ot.toFixed(1)}h straord` : '✓ OK');
    return `<tr>
      <td><strong>${h.employee_name}</strong></td>
      <td>${h.contracted_hours_snapshot}h</td>
      <td>${min !== h.contracted_hours_snapshot ? min+'h' : '—'}</td>
      <td>${h.scheduled_hours}h</td>
      <td class="${cls}">${fmt_delta(h.delta_hours)}</td>
      <td>${stato}</td>
    </tr>`;
  }).join('');

  // Coverage deficits
  const covHtml = d.coverage_deficits.length === 0
    ? '<p style="color:var(--success);margin:8px 0">✓ Copertura completa in tutti i giorni</p>'
    : `<table style="margin-top:8px">
        <tr><th>Giorno</th><th>Ora</th><th>Presenti</th><th>Richiesti</th><th>Deficit</th></tr>
        ${d.coverage_deficits.map(def => `
          <tr>
            <td>${def.day_name}</td>
            <td>${fmt_time(def.slot_hour)}</td>
            <td style="color:var(--danger)">${def.covered}</td>
            <td>${def.required}</td>
            <td class="delta-neg">-${def.deficit}</td>
          </tr>`).join('')}
      </table>`;

  // Summary pills
  const pillOk   = `<span class="badge badge-success">`;
  const pillWarn = `<span class="badge badge-warning">`;
  const pillDng  = `<span class="badge badge-danger">`;

  const covBadge = s.coverage_ok
    ? pillOk + 'Copertura OK</span>'
    : pillDng + `${s.total_deficit_slots} deficit slot</span>`;
  const otBadge  = s.total_overtime === 0
    ? pillOk + '0h straordinari</span>'
    : pillWarn + `+${parseFloat(s.total_overtime).toFixed(1)}h straord</span>`;

  c.innerHTML = `
    <div style="margin-bottom:16px;display:flex;align-items:center;gap:12px">
      <button class="btn btn-ghost btn-sm" onclick="render_runs()">← Indietro</button>
      <strong>Statistiche Run #${id} — ${run.week_start} → ${run.week_end}</strong>
      ${badge_status(run.status)}
      ${covBadge} ${otBadge}
    </div>

    <div class="stats-grid" style="margin-bottom:24px">
      <div class="stat-card">
        <div class="stat-label">Ore totali schedulate</div>
        <div class="stat-value">${parseFloat(s.total_scheduled).toFixed(1)}h</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Ore totali contratto</div>
        <div class="stat-value">${parseFloat(s.total_contracted).toFixed(1)}h</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Straordinari totali</div>
        <div class="stat-value" style="color:${s.total_overtime>0?'var(--danger)':'var(--success)'}">${parseFloat(s.total_overtime).toFixed(1)}h</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Dipendenti ≥ min ore</div>
        <div class="stat-value">${s.employees_over_min} / ${d.hours.length}</div>
      </div>
    </div>

    <div class="table-wrap" style="margin-bottom:24px">
      <div class="table-header"><h3>Ore per Dipendente</h3></div>
      <table>
        <tr><th>Dipendente</th><th>Contratto</th><th>Min ore</th><th>Schedulato</th><th>Delta</th><th>Stato</th></tr>
        ${hoursRows}
      </table>
    </div>

    <div class="table-wrap" style="margin-bottom:24px">
      <div class="table-header"><h3>Copertura</h3></div>
      <div style="padding:0 16px 16px">${covHtml}</div>
    </div>

    <div style="display:flex;gap:10px">
      <button class="btn btn-ghost" onclick="view_assignments(${id})">📋 Vedi Turni Completi</button>
      <button class="btn btn-ghost" onclick="view_run_bank(${id})">⏱ Banca Ore</button>
    </div>`;
};

window.view_assignments = async id => {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento turni…</div>';
  const d = await GET(`assignments.php?run_id=${id}`).catch(e => { alert_show(e.message,'error'); render_runs(); return null; });
  if (!d) return;

  const days = Object.values(d.days);
  const rows = Object.entries(d.grid).map(([name, emp]) => {
    const cells = days.map((_, di) => {
      const v = emp.days[di] ?? '—';
      const cls = v === 'Riposo' ? 'shift-cell-rest' : 'shift-cell-work';
      return `<td class="${cls}">${v}</td>`;
    }).join('');
    return `<tr><td><strong>${name}</strong></td>${cells}</tr>`;
  }).join('');

  c.innerHTML = `
    <div style="margin-bottom:16px">
      <button class="btn btn-ghost btn-sm" onclick="render_runs()">← Indietro</button>
      <strong style="margin-left:12px">Turni Run #${id} — ${d.run.week_start} → ${d.run.week_end}</strong>
    </div>
    <div class="table-wrap">
      <table class="schedule-table">
        <tr><th>Dipendente</th>${days.map(n=>`<th>${n}</th>`).join('')}</tr>
        ${rows}
      </table>
    </div>`;
};

window.view_run_bank = async id => {
  const data = await GET(`hour_bank.php?run_id=${id}`).catch(e => { alert_show(e.message,'error'); return null; });
  if (!data) return;
  const rows = data.map(r => `
    <tr>
      <td>${r.employee_name}</td>
      <td>${r.contracted_hours_snapshot}h</td>
      <td>${r.scheduled_hours}h</td>
      <td class="${delta_class(r.delta_hours)}">${fmt_delta(r.delta_hours)}</td>
    </tr>`).join('');
  modal_open(`Banca Ore — Run #${id}`, `
    <table>
      <tr><th>Dipendente</th><th>Contratto</th><th>Schedulato</th><th>Delta</th></tr>
      ${rows}
    </table>
  `, async () => close_modal());
  // remove submit / replace form actions
  document.querySelector('.form-actions').innerHTML =
    '<button type="button" class="btn btn-ghost" onclick="close_modal()">Chiudi</button>';
};

// ── Vista Dipendente ──────────────────────────────────────────────────────────

async function render_my_schedule() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento turni…</div>';
  const d = await GET('employee_schedule.php').catch(e => {
    c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null;
  });
  if (!d) return;

  const today = new Date().toISOString().slice(0, 10);

  // Current week = week_start <= today <= week_end
  // Future weeks = week_start > today
  // Past weeks are shown in Archivio
  const current = d.runs.filter(r => r.week_start <= today && r.week_end >= today);
  const future  = d.runs.filter(r => r.week_start > today);

  // If no current/future, show most recent past as reference
  const past = d.runs.filter(r => r.week_end < today);
  const reference = (!current.length && !future.length && past.length) ? [past[0]] : [];

  const allToShow = [...current, ...future, ...reference];

  if (!allToShow.length) {
    c.innerHTML = '<div class="empty-msg">Nessun turno disponibile. Le settimane passate sono in <a href="#" onclick="navigate(\'my_archive\')">Archivio</a>.</div>';
    return;
  }

  function _ms_card(run, expanded, isCurrent, isRef) {
    const days = [...run.days].sort((a,b) => a.day_id - b.day_id);
    const rows = days.map(day => {
      const isRest = day.shift === 'Riposo';
      return `<tr>
        <td><strong>${day.day_name}</strong></td>
        <td class="${isRest ? 'shift-cell-rest' : 'shift-cell-work'}">${day.shift}</td>
        <td style="color:var(--text-dim)">${isRest ? '—' : day.hours + 'h'}</td>
      </tr>`;
    }).join('');

    const badge = isCurrent
      ? '<span class="badge badge-warning">Settimana corrente</span>'
      : (isRef ? '<span class="badge badge-storico">Riferimento</span>'
               : '<span class="badge badge-accent">Futura</span>');

    return `
      <div class="run-card" style="margin-bottom:10px" id="ms-card-${run.run_id}">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;cursor:pointer"
             onclick="_ms_toggle(${run.run_id})">
          <div>
            <strong>📅 ${run.week_start} → ${run.week_end}</strong>
            <span style="margin-left:12px;color:var(--text-dim);font-size:13px">
              Totale: <strong style="color:var(--accent)">${run.total_hours}h</strong>
            </span>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            ${badge}
            <span id="ms-chev-${run.run_id}" style="color:var(--text-dim);font-size:18px">${expanded ? '▲' : '▼'}</span>
          </div>
        </div>
        <div id="ms-detail-${run.run_id}" style="display:${expanded ? 'block' : 'none'};margin-top:14px">
          <table style="width:100%">
            <tr><th>Giorno</th><th>Turno</th><th>Ore</th></tr>
            ${rows}
          </table>
        </div>
      </div>`;
  }

  c.innerHTML = [
    ...current.map(r => _ms_card(r, true,  true,  false)),
    ...future.map(r  => _ms_card(r, false, false, false)),
    ...reference.map(r => _ms_card(r, true, false, true)),
  ].join('') +
  (past.length && !reference.length
    ? `<p style="margin-top:16px;color:var(--text-dim);font-size:13px;text-align:center">
        Le settimane passate sono in <a href="#" onclick="navigate('ore')" style="color:var(--accent)">Archivio</a>.
       </p>` : '');
}

function _ms_toggle(run_id) {
  const det  = document.getElementById(`ms-detail-${run_id}`);
  const chev = document.getElementById(`ms-chev-${run_id}`);
  if (!det) return;
  const open = det.style.display === 'none';
  det.style.display = open ? 'block' : 'none';
  if (chev) chev.textContent = open ? '▲' : '▼';
}

// ── Archivio dipendente ────────────────────────────────────────────────────────

async function render_my_archive(el) {
  const c = el || document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento archivio…</div>';

  const data = await GET('archivio.php').catch(e => {
    c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null;
  });
  if (!data) return;

  const { runs, stats, contracted_hours: arch_ch = 0, contracted_days: arch_days = 6, available_days: arch_avail = [] } = data;
  const arch_num_days = arch_avail.length > 0 ? arch_avail.length : arch_days;
  const arch_per_day  = arch_ch > 0 ? arch_ch / arch_num_days : null;

  if (!runs.length) {
    c.innerHTML = '<div class="empty-msg">Nessuna settimana passata nell\'archivio.</div>';
    return;
  }

  // ── Stats grid ──────────────────────────────────────────────────────────────
  const deltaLabel = stats.total_delta_h != null
    ? `<span class="${stats.total_delta_h > 0 ? 'delta-pos' : stats.total_delta_h < 0 ? 'delta-neg' : ''}">${fmt_delta_hm(stats.total_delta_h)}</span>`
    : '—';

  const statsGrid = `
    <div class="stats-grid" style="margin-bottom:24px">
      <div class="stat-card">
        <div class="stat-label">Settimane archiviate</div>
        <div class="stat-value">${stats.total_weeks}</div>
        <div class="stat-sub">${stats.weeks_approved} chiuse · ${stats.weeks_pending} in attesa</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Ore teoriche totali</div>
        <div class="stat-value" style="font-size:22px">${fmt_hm(stats.total_proposed_h)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Ore effettive totali</div>
        <div class="stat-value" style="font-size:22px">${stats.total_actual_h != null ? fmt_hm(stats.total_actual_h) : '—'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Saldo cumulativo</div>
        <div class="stat-value" style="font-size:22px">${deltaLabel}</div>
        <div class="stat-sub">
          <span class="delta-pos">▲ ${stats.weeks_plus}</span> ·
          <span class="delta-neg">▼ ${stats.weeks_minus}</span> ·
          <span style="color:var(--text-dim)">= ${stats.weeks_balanced}</span>
        </div>
      </div>
    </div>`;

  // ── Weekly cards ─────────────────────────────────────────────────────────────
  const cards = runs.map(run => {
    const eff_ph = run.total_proposed_hours > 0 ? run.total_proposed_hours : arch_ch;
    const ah_val = run.total_actual_hours;
    const delta  = run.delta_hours;

    const statusBadge = run.all_approved
      ? '<span class="badge badge-success">✓ Chiusa</span>'
      : (run.pending_days > 0
          ? `<span class="badge badge-warning">${run.pending_days} in attesa</span>`
          : '<span class="badge badge-accent">Incompleta</span>');

    const summary = ah_val != null
      ? `${fmt_hm(ah_val)} / ${fmt_hm(eff_ph)} &nbsp;<span class="${delta > 0.009 ? 'delta-pos' : delta < -0.009 ? 'delta-neg' : ''}">${fmt_delta_hm(delta)}</span>`
      : (eff_ph > 0 ? `${fmt_hm(eff_ph)} ${run.total_proposed_hours > 0 ? 'teoriche' : 'contrattuali'}` : '');

    const rows = run.days.map(day => {
      const t    = day.timbratura;
      const type = t?.actual_start2 != null ? 'spezzato' : (t?.type || 'lavoro');
      const isWorkDayArch    = arch_avail.length > 0 ? arch_avail.includes(day.day_id) : day.day_id < arch_days;
      const day_ref_arch     = isWorkDayArch ? arch_per_day : 0;
      const eff_ph_d         = day.proposed_start ? (day.proposed_hours > 0 ? parseFloat(day.proposed_hours) : null) : day_ref_arch;
      let declaredCell, deltaCell, archCorrBadge = null;

      if (!t) {
        declaredCell = '<span style="color:var(--text-dim);font-size:12px">—</span>';
        deltaCell    = '<span style="color:var(--text-dim)">—</span>';
      } else if (type === 'ferie') {
        declaredCell = '<span style="color:var(--accent)">🏖 Ferie</span>';
        deltaCell    = '<span style="color:var(--text-dim)">—</span>';
      } else if (type === 'malattia') {
        declaredCell = '<span style="color:var(--warning)">🤒 Malattia</span>';
        deltaCell    = '<span style="color:var(--text-dim)">—</span>';
      } else if (type === 'bar_chiuso') {
        declaredCell = '<span style="color:var(--text-dim)">🚫 Bar chiuso</span>';
        deltaCell    = '<span style="color:var(--text-dim)">—</span>';
      } else if (type === 'riposo') {
        declaredCell = '<span style="color:var(--text-dim)">😴 Riposo</span>';
        deltaCell    = '<span style="color:var(--text-dim)">—</span>';
      } else if (type === 'spezzato') {
        const same   = !!+t.confirmed_as_proposed;
        const corr   = t.status === 'corretto';
        const effS   = corr ? t.actual_start  : (same ? day.proposed_start : t.actual_start);
        const effE   = corr ? t.actual_end    : (same ? day.proposed_end   : t.actual_end);
        const effS2  = t.actual_start2;
        const effE2  = t.actual_end2;
        const empS   = t.employee_actual_start  ?? (corr ? null : t.actual_start);
        const empE   = t.employee_actual_end    ?? (corr ? null : t.actual_end);
        const empS2  = t.employee_actual_start2 ?? (corr ? null : t.actual_start2);
        const empE2  = t.employee_actual_end2   ?? (corr ? null : t.actual_end2);
        const _p     = (s,e) => s != null ? `${fmt_time(s)}–${fmt_time(e)}` : null;
        const empStr = same ? 'Come proposto' : ([_p(empS,empE),_p(empS2,empE2)].filter(Boolean).join(' + ') || '—');
        let ah_d = effS != null && effE != null ? parseFloat(effE) - parseFloat(effS) : null;
        if (ah_d != null && effS2 != null && effE2 != null) ah_d += parseFloat(effE2) - parseFloat(effS2);
        const admStr = ah_d != null
          ? ([_p(effS,effE),_p(effS2,effE2)].filter(Boolean).join(' + ') + ` (${fmt_hm(ah_d)})`)
          : '—';
        declaredCell = corr
          ? `<strong>${admStr}</strong>`
          : `${empStr}${!same && ah_d != null ? ` <span style="color:var(--text-dim)">(${fmt_hm(ah_d)})</span>` : ''}`;
        if (corr) archCorrBadge = _corr_badge(t.id, empStr, admStr);
        const d_d = ah_d != null && (corr || eff_ph_d != null) ? ah_d - (eff_ph_d ?? 0) : null;
        deltaCell = d_d != null
          ? `<span class="${d_d > 0.009 ? 'delta-pos' : d_d < -0.009 ? 'delta-neg' : ''}">${fmt_delta_hm(d_d)}</span>`
          : '<span style="color:var(--text-dim)">—</span>';
      } else {
        const same   = !!+t.confirmed_as_proposed;
        const corr   = t.status === 'corretto';
        const empS   = same ? day.proposed_start : (t.employee_actual_start ?? (corr ? null : t.actual_start));
        const empE   = same ? day.proposed_end   : (t.employee_actual_end   ?? (corr ? null : t.actual_end));
        const effS   = corr ? t.actual_start : (same ? day.proposed_start : t.actual_start);
        const effE   = corr ? t.actual_end   : (same ? day.proposed_end   : t.actual_end);
        const ah_d   = effS != null && effE != null ? parseFloat(effE) - parseFloat(effS) : null;
        const d_d    = ah_d != null && (corr || eff_ph_d != null) ? ah_d - (eff_ph_d ?? 0) : null;
        const empStr = same ? 'Come proposto' : (empS != null ? `${fmt_time(empS)}–${fmt_time(empE)}` : '—');
        const admStr = ah_d != null ? `${fmt_time(effS)}–${fmt_time(effE)} (${fmt_hm(ah_d)})` : '—';
        declaredCell = corr
          ? `<strong>${admStr}</strong>`
          : `${empStr}${!same && ah_d != null ? ` <span style="color:var(--text-dim)">(${fmt_hm(ah_d)})</span>` : ''}`;
        if (corr) archCorrBadge = _corr_badge(t.id, empStr, admStr);
        deltaCell = d_d != null
          ? `<span class="${d_d > 0.009 ? 'delta-pos' : d_d < -0.009 ? 'delta-neg' : ''}">${fmt_delta_hm(d_d)}</span>`
          : '<span style="color:var(--text-dim)">—</span>';
      }

      const propCell = day.proposed_start
        ? `${fmt_time(day.proposed_start)}–${fmt_time(day.proposed_end)} <span style="color:var(--text-dim)">${fmt_hm(day.proposed_hours)}</span>`
        : (isWorkDayArch && arch_per_day
            ? `<span style="color:var(--text-dim)">${fmt_hm(arch_per_day)} <span style="font-size:11px">(contr.)</span></span>`
            : `<span style="color:var(--text-dim)">0h</span>`);

      return `<tr>
        <td><strong>${day.day_name}</strong><br><span style="color:var(--text-dim);font-size:11px">${fmtDate(day.date)}</span></td>
        <td style="white-space:nowrap">${propCell}</td>
        <td>${declaredCell}</td>
        <td>${deltaCell}</td>
        <td>${archCorrBadge ?? (t ? cons_status_badge(t.status) : '<span style="color:var(--text-dim);font-size:12px">—</span>')}</td>
      </tr>`;
    }).join('');

    const awid = run.run_id ?? ('v-' + run.week_start);
    return `
      <div class="run-card" style="margin-bottom:10px" id="arch-card-${awid}">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;cursor:pointer"
             onclick="_arch_toggle('${awid}')">
          <div>
            <strong>📅 ${run.week_start} → ${run.week_end}</strong>
            <span style="margin-left:12px;color:var(--text-dim);font-size:13px">${summary}</span>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            ${statusBadge}
            <span id="arch-chev-${awid}" style="color:var(--text-dim);font-size:18px">▼</span>
          </div>
        </div>
        <div id="arch-detail-${awid}" style="display:none;margin-top:14px">
          <table style="width:100%">
            <tr><th>Giorno</th><th>Proposto</th><th>Effettivo</th><th>Δ ore</th><th>Stato</th></tr>
            ${rows}
          </table>
        </div>
      </div>`;
  }).join('');

  c.innerHTML = statsGrid + cards;
}

function _arch_toggle(run_id) {
  const det  = document.getElementById(`arch-detail-${run_id}`);
  const chev = document.getElementById(`arch-chev-${run_id}`);
  if (!det) return;
  const open = det.style.display === 'none';
  det.style.display = open ? 'block' : 'none';
  if (chev) chev.textContent = open ? '▲' : '▼';
}

// ── Richieste dipendente (my_requests) ───────────────────────────────────────

function badge_request_status(s) {
  const map = {
    inviata:        ['badge-accent',   'Inviata'],
    in_valutazione: ['badge-warning',  'In valutazione'],
    accettata:      ['badge-success',  'Accettata'],
    rifiutata:      ['badge-storico',  'Rifiutata'],
  };
  const [cls, label] = map[s] || ['badge-accent', s];
  return `<span class="badge ${cls}">${label}</span>`;
}

async function render_my_requests() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';
  const reqs = await GET('requests.php').catch(e => { c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null; });
  if (!reqs) return;

  const today = new Date().toISOString().slice(0, 10);

  // min date = tomorrow
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const minDate = tomorrow.toISOString().slice(0, 10);

  const rows = reqs.length ? reqs.map(r => {
    const canCancel = r.status === 'inviata';
    let dateLabel, typeLabel;
    if (r.type === 'ferie') {
      dateLabel  = r.date_to && r.date_to !== r.request_date ? `${fmtDate(r.request_date)} → ${fmtDate(r.date_to)}` : fmtDate(r.request_date);
      typeLabel  = '🏖 Ferie';
    } else {
      const times = r.time_from ? ` (${r.time_from.slice(0,5)}–${r.time_to.slice(0,5)})` : '';
      dateLabel  = fmtDate(r.request_date);
      typeLabel  = `⏰ Fascia oraria${times}`;
    }
    const motiv = r.note_admin
      ? `<div style="font-size:11px;color:var(--danger);margin-top:2px">💬 ${r.note_admin}</div>`
      : '';
    return `<tr>
      <td>${dateLabel}</td>
      <td>${typeLabel}</td>
      <td style="max-width:200px;font-size:12px;color:var(--text-dim)">${r.note || '—'}</td>
      <td>${badge_request_status(r.status)}${motiv}</td>
      <td style="font-size:12px;color:var(--text-dim)">${fmtDateTime(r.created_at)}</td>
      <td>${canCancel ? `<button class="btn btn-danger btn-sm" onclick="my_req_cancel(${r.request_id})">✕ Annulla</button>` : ''}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" style="text-align:center;color:var(--text-dim)">Nessuna richiesta inviata.</td></tr>';

  c.innerHTML = `
    <div class="table-wrap" style="margin-bottom:24px">
      <div class="table-header"><h3>Nuova richiesta</h3></div>
      <div style="padding:16px">
        <form id="req-form" style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end">
          <div class="form-group" style="margin:0;min-width:160px">
            <label>Tipo</label>
            <select id="req-type" onchange="req_toggle_fields()">
              <option value="ferie">🏖 Ferie</option>
              <option value="fascia_oraria">⏰ Fascia oraria</option>
            </select>
          </div>
          <div id="req-ferie-wrap" style="display:flex;gap:12px;flex-wrap:wrap">
            <div class="form-group" style="margin:0">
              <label>Dal</label>
              <input type="date" id="req-date-from" min="${minDate}">
            </div>
            <div class="form-group" style="margin:0">
              <label>Al</label>
              <input type="date" id="req-date-to" min="${minDate}">
            </div>
          </div>
          <div id="req-fascia-wrap" style="display:none;gap:12px;flex-wrap:wrap">
            <div class="form-group" style="margin:0">
              <label>Data</label>
              <input type="date" id="req-date" min="${minDate}">
            </div>
            <div class="form-group" style="margin:0">
              <label>Dalle</label>
              <input type="time" id="req-from">
            </div>
            <div class="form-group" style="margin:0">
              <label>Alle</label>
              <input type="time" id="req-to">
            </div>
          </div>
          <div class="form-group" style="margin:0;flex:1;min-width:200px">
            <label>Note (opzionale)</label>
            <input type="text" id="req-note" placeholder="Motivazione…">
          </div>
          <button type="submit" class="btn btn-primary">Invia richiesta</button>
        </form>
      </div>
    </div>

    <div class="table-wrap">
      <div class="table-header"><h3>Le mie richieste (${reqs.length})</h3></div>
      <table>
        <tr><th>Periodo</th><th>Tipo</th><th>Note</th><th>Stato</th><th>Inviata il</th><th></th></tr>
        ${rows}
      </table>
    </div>`;

  document.getElementById('req-form').addEventListener('submit', async e => {
    e.preventDefault();
    const type = document.getElementById('req-type').value;
    let body;
    if (type === 'ferie') {
      const from = document.getElementById('req-date-from').value;
      const to   = document.getElementById('req-date-to').value;
      if (!from || !to) { alert_show('Inserisci entrambe le date', 'error'); return; }
      if (to < from)    { alert_show('La data finale deve essere >= quella iniziale', 'error'); return; }
      body = { request_date: from, date_to: to, type, note: document.getElementById('req-note').value.trim() };
    } else {
      body = {
        request_date: document.getElementById('req-date').value,
        type,
        note:      document.getElementById('req-note').value.trim(),
        time_from: document.getElementById('req-from').value,
        time_to:   document.getElementById('req-to').value,
      };
    }
    try {
      await POST('requests.php', body);
      alert_show('Richiesta inviata');
      render_my_requests();
    } catch(err) { alert_show(err.message, 'error'); }
  });
}

window.req_toggle_fields = function() {
  const isFerie = document.getElementById('req-type').value === 'ferie';
  document.getElementById('req-ferie-wrap').style.display  = isFerie ? 'flex' : 'none';
  document.getElementById('req-fascia-wrap').style.display = isFerie ? 'none' : 'flex';
};

window.my_req_cancel = async function(id) {
  if (!confirm('Annullare questa richiesta?')) return;
  try {
    await DELETE(`requests.php?id=${id}`);
    alert_show('Richiesta annullata');
    render_my_requests();
  } catch(e) { alert_show(e.message, 'error'); }
};

// ── Richieste admin (admin_requests) ─────────────────────────────────────────

async function render_admin_requests() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';
  const reqs = await GET('requests.php').catch(e => { c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null; });
  if (!reqs) return;

  const STATUS_OPTIONS = ['inviata','in_valutazione','accettata','rifiutata'];

  const rows = reqs.length ? reqs.map(r => {
    let dateLabel, typeLabel;
    if (r.type === 'ferie') {
      dateLabel = r.date_to && r.date_to !== r.request_date ? `${fmtDate(r.request_date)} → ${fmtDate(r.date_to)}` : fmtDate(r.request_date);
      typeLabel = '🏖 Ferie';
    } else {
      const times = r.time_from ? ` (${r.time_from.slice(0,5)}–${r.time_to.slice(0,5)})` : '';
      dateLabel = fmtDate(r.request_date);
      typeLabel = `⏰ Fascia oraria${times}`;
    }
    const btns = STATUS_OPTIONS
      .filter(s => s !== r.status)
      .map(s => {
        const label = { inviata:'Inviata', in_valutazione:'In valutazione', accettata:'Accetta', rifiutata:'Rifiuta' }[s];
        const cls   = s === 'accettata' ? 'btn-success' : s === 'rifiutata' ? 'btn-danger' : 'btn-ghost';
        const onclick = s === 'rifiutata'
          ? `admin_req_show_rifiuta(${r.request_id})`
          : `admin_req_set(${r.request_id},'${s}')`;
        return `<button class="btn ${cls} btn-sm" onclick="${onclick}">${label}</button>`;
      }).join(' ');
    const noteAdmin = r.note_admin
      ? `<div style="font-size:11px;color:var(--danger);margin-top:2px">💬 ${r.note_admin}</div>`
      : '';
    return `<tr id="admin-req-row-${r.request_id}">
      <td><strong>${r.employee_name}</strong></td>
      <td>${dateLabel}</td>
      <td>${typeLabel}</td>
      <td style="max-width:180px;font-size:12px;color:var(--text-dim)">${r.note || '—'}</td>
      <td>${badge_request_status(r.status)}${noteAdmin}</td>
      <td style="font-size:12px;color:var(--text-dim)">${fmtDateTime(r.created_at)}</td>
      <td class="actions-cell" id="admin-req-actions-${r.request_id}">${btns}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="7" style="text-align:center;color:var(--text-dim)">Nessuna richiesta.</td></tr>';

  c.innerHTML = `
    <div class="table-wrap">
      <div class="table-header"><h3>Richieste dipendenti (${reqs.length})</h3></div>
      <table>
        <tr><th>Dipendente</th><th>Data</th><th>Tipo</th><th>Note</th><th>Stato</th><th>Ricevuta</th><th>Azioni</th></tr>
        ${rows}
      </table>
    </div>`;
}

window.admin_req_show_rifiuta = function(id) {
  document.getElementById(`admin-req-actions-${id}`).innerHTML = `
    <div style="display:flex;flex-direction:column;gap:4px;min-width:180px">
      <textarea id="admin-note-rifiuto-${id}" rows="2" style="width:100%;font-size:12px;padding:4px;border:1px solid var(--border);border-radius:4px;resize:vertical" placeholder="Motivazione (opzionale)"></textarea>
      <div style="display:flex;gap:4px">
        <button type="button" class="btn btn-danger btn-sm" onclick="admin_req_conferma_rifiuto(${id})">Conferma</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick="render_admin_requests()">Annulla</button>
      </div>
    </div>`;
};

window.admin_req_conferma_rifiuto = async function(id) {
  const note = document.getElementById(`admin-note-rifiuto-${id}`)?.value?.trim() || null;
  try {
    await PATCH(`requests.php?id=${id}`, { status: 'rifiutata', note_admin: note });
    alert_show('Richiesta rifiutata');
    render_admin_requests();
  } catch(e) { alert_show(e.message, 'error'); }
};

window.admin_req_set = async function(id, status) {
  try {
    await PATCH(`requests.php?id=${id}`, { status });
    alert_show(`Richiesta → ${status}`);
    render_admin_requests();
  } catch(e) { alert_show(e.message, 'error'); }
};

// ── Hour Bank ─────────────────────────────────────────────────────────────────

async function render_hour_bank() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';
  const data = await GET('hour_bank.php').catch(e => { c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null; });
  if (!data) return;

  c.innerHTML = `
    <div class="table-wrap">
      <div class="table-header"><h3>Saldo Ore Cumulativo (run pubblicati)</h3></div>
      <table>
        <tr><th>Dipendente</th><th>Ore Contratto</th><th>Run Pubblicati</th><th>Ore Totali Contratto</th><th>Ore Totali Schedulato</th><th>Saldo</th></tr>
        ${data.map(r => `
          <tr>
            <td><strong>${r.employee_name}</strong></td>
            <td>${r.current_contracted_hours}h/sett.</td>
            <td>${r.published_runs_count || 0}</td>
            <td>${r.total_contracted_hours_snapshot ?? '—'}</td>
            <td>${r.total_scheduled_hours ?? '—'}</td>
            <td class="${delta_class(r.cumulative_balance)}">${fmt_delta(r.cumulative_balance)}</td>
          </tr>`).join('')}
      </table>
    </div>`;
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function fmt_time(h) {
  const hour = Math.floor(h);
  const min  = Math.round((h - hour) * 60);
  return `${String(hour).padStart(2,'0')}:${String(min).padStart(2,'0')}`;
}

function fmt_delta(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = parseFloat(v);
  if (isNaN(n)) return '—';
  return (n >= 0 ? '+' : '') + n.toFixed(2) + 'h';
}

// Format decimal hours as "Xh Ym" (e.g. 6.667 → "6h 40m")
function fmt_hm(h) {
  if (h == null || isNaN(h)) return '—';
  const total_min = Math.round(parseFloat(h) * 60);
  const hh = Math.floor(total_min / 60);
  const mm = total_min % 60;
  return mm > 0 ? `${hh}h ${mm}m` : `${hh}h`;
}

// Format delta in hours/minutes (e.g. 0.833 → "+50m", -1.5 → "-1h 30m")
function fmt_delta_hm(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  const n = parseFloat(v);
  const sign = n >= 0 ? '+' : '-';
  const abs_min = Math.round(Math.abs(n) * 60);
  const hh = Math.floor(abs_min / 60);
  const mm = abs_min % 60;
  const str = hh > 0 ? (mm > 0 ? `${hh}h ${mm}m` : `${hh}h`) : `${mm}m`;
  return sign + str;
}

function delta_class(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = parseFloat(v);
  if (n > 0) return 'delta-pos';
  if (n < 0) return 'delta-neg';
  return 'delta-zero';
}

function badge_published(v) {
  return badge_status(v ? 'confermato' : 'proposta');
}

// ── Consuntivo – helpers comuni ───────────────────────────────────────────────

function cons_status_badge(s) {
  if (!s) return '<span class="badge badge-accent">Non dichiarato</span>';
  const map = {
    inviato:   ['badge-warning', 'Inviato'],
    approvato: ['badge-success', '✓ Approvato'],
    corretto:  ['badge-success', '✓ Approvato'],
  };
  const [cls, label] = map[s] || ['badge-accent', s];
  const corrTag = s === 'corretto' ? ' <span class="badge badge-storico" style="font-size:10px">Corretto</span>' : '';
  return `<span class="badge ${cls}">${label}</span>${corrTag}`;
}

// ── Corretto popup ─────────────────────────────────────────────────────────────

function _corr_badge(t_id, empLabel, admLabel) {
  const esc = s => s.replace(/"/g, '&quot;');
  return `<span class="badge badge-success">✓ Approvato</span> ` +
    `<span class="badge badge-storico" style="font-size:10px;cursor:pointer;pointer-events:auto" ` +
    `data-emp="${esc(empLabel)}" data-adm="${esc(admLabel)}" ` +
    `onclick="_corr_popup(this)">Corretto ⓘ</span>`;
}

function _corr_popup(el) {
  const emp = el.dataset.emp || '—';
  const adm = el.dataset.adm || '—';
  close_modal();
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.id = 'active-modal';
  ov.innerHTML = `
    <div class="modal">
      <div class="modal-head">
        <h3>Dettaglio correzione</h3>
        <button class="modal-close" onclick="close_modal()">×</button>
      </div>
      <div class="modal-body">
        <div style="margin-bottom:16px">
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:4px">Dichiarato dal dipendente</div>
          <div style="font-size:15px">${emp}</div>
        </div>
        <div>
          <div style="font-size:12px;color:var(--text-dim);margin-bottom:4px">Corretto dall'admin</div>
          <div style="font-size:15px;font-weight:600">${adm}</div>
        </div>
        <div style="margin-top:20px;text-align:right">
          <button class="btn btn-ghost" onclick="close_modal()">Chiudi</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', e => { if (e.target === ov) close_modal(); });
}

function parse_time(str) {
  if (!str) return null;
  const [h, m] = str.split(':').map(Number);
  return h + (m || 0) / 60;
}

function fmt_time_input(h) {
  if (h == null || h === '') return '';
  const hh = Math.floor(h);
  const mm  = Math.round((h - hh) * 60);
  return String(hh).padStart(2,'0') + ':' + String(mm).padStart(2,'0');
}

// ── Ore (tab wrapper: Consuntivo + Archivio) ─────────────────────────────────

let _ore_tab = 'consuntivo';

async function render_ore() {
  const c = document.getElementById('content');
  _ore_tab = _ore_tab || 'consuntivo';
  c.innerHTML = `
    <div class="tabs" id="ore-tabs">
      <div class="tab ${_ore_tab === 'consuntivo' ? 'active' : ''}"
           onclick="_ore_switch('consuntivo')">📋 In compilazione</div>
      <div class="tab ${_ore_tab === 'archivio' ? 'active' : ''}"
           onclick="_ore_switch('archivio')">🗂 Storico</div>
    </div>
    <div id="ore-panel"></div>`;
  _ore_render_panel();
}

function _ore_switch(tab) {
  _ore_tab = tab;
  document.querySelectorAll('#ore-tabs .tab').forEach(t => {
    t.classList.toggle('active', t.textContent.includes(tab === 'consuntivo' ? 'corrente' : 'Storico'));
  });
  _ore_render_panel();
}

function _ore_render_panel() {
  const panel = document.getElementById('ore-panel');
  if (!panel) return;
  if (_ore_tab === 'consuntivo') render_consuntivo(panel);
  else render_my_archive(panel);
}

// ── Consuntivo dipendente (settimanale) ─────────────────────────────────────

let _cons_runs = [];
let _cons_contracted_hours = 0;
let _cons_contracted_days  = 6;
let _cons_available_days   = [];

async function render_consuntivo(el) {
  const c = el || document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';

  const resp = await GET('consuntivo.php').catch(e => {
    c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null;
  });
  if (!resp) return;
  const runs = Array.isArray(resp) ? resp : (resp.runs ?? []);
  _cons_contracted_hours = Array.isArray(resp) ? 0 : (resp.contracted_hours ?? 0);
  _cons_contracted_days  = Array.isArray(resp) ? 6 : (resp.contracted_days  ?? 6);
  _cons_available_days   = Array.isArray(resp) ? [] : (resp.available_days   ?? []);

  const today = new Date().toISOString().slice(0, 10);
  // Tutte le settimane non ancora completamente approvate restano attive
  const openRuns = runs.filter(r => !r.all_approved);
  _cons_runs = openRuns;

  const activeRun = openRuns.find(r => r.week_start <= today && r.week_end >= today)
                 || openRuns[0]
                 || null;

  const schedEnabled = is_enabled('my_schedule');

  let totalPending = 0;
  if (schedEnabled)
    for (const run of openRuns)
      for (const day of run.days)
        if (day.date <= today && !day.timbratura) totalPending++;

  const topBar = `
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:20px;
                padding:12px 16px;background:var(--surface);border:1px solid var(--border);
                border-radius:8px">
      <strong style="flex:1;min-width:140px">⏱ Timbrature</strong>
      ${schedEnabled ? `
      <button type="button" class="btn btn-secondary"
        onclick="_cons_conferma_tutti()" ${totalPending === 0 ? 'disabled' : ''}>
        ✅ Conferma tutti come da turno${totalPending > 0 ? ` (${totalPending})` : ''}
      </button>
      <div style="position:relative" id="cons-dd-wrap">
        <button type="button" class="btn btn-primary"
          onclick="_cons_toggle_dd(event)" ${totalPending === 0 ? 'disabled' : ''}>
          📋 Da completare${totalPending > 0 ? ` (${totalPending})` : ''} ▾
        </button>
        <div id="cons-dd" style="display:none;position:absolute;top:calc(100% + 6px);right:0;
          z-index:200;background:var(--surface);border:1px solid var(--border);border-radius:8px;
          box-shadow:0 6px 24px rgba(0,0,0,.35);min-width:430px;max-height:420px;overflow-y:auto">
        </div>
      </div>` : ''}
    </div>`;

  const cards = openRuns.map(r => {
    const rid = r.run_id ?? ('v-' + r.week_start);
    return _build_run_card(r, activeRun ? (r.week_start === activeRun.week_start) : false, today);
  }).join('');
  c.innerHTML = topBar + (cards || '<div class="empty-msg">Nessuna settimana attiva.</div>');
  if (activeRun) {
    const rid = activeRun.run_id ?? ('v-' + activeRun.week_start);
    _toggle_run(rid, true);
  }
}


function _build_run_card(run, isActive, today) {
  const rid  = run.run_id ?? ('v-' + run.week_start);
  const ch   = _cons_contracted_hours;

  // Saldo sempre rispetto alle ore contrattuali; fallback su proposto se contracted non disponibile
  const eff_ph = ch > 0 ? ch : run.total_proposed_hours;
  const ah_raw = run.total_actual_hours;
  const delta  = (ah_raw != null && eff_ph > 0) ? ah_raw - eff_ph : null;

  // Stats: count day statuses
  const da_compilare = run.days.filter(d => d.date <= today && !d.timbratura).length;
  const inviati      = run.days.filter(d => d.timbratura?.status === 'inviato').length;
  const approvati    = run.days.filter(d => d.timbratura?.status === 'approvato').length;
  const corretti     = run.days.filter(d => d.timbratura?.status === 'corretto').length;

  const chip = (icon, n, color, label) => n > 0
    ? `<span title="${label}" style="display:inline-flex;align-items:center;gap:3px;padding:3px 8px;
        border-radius:12px;font-size:12px;font-weight:600;background:${color}20;color:${color};
        border:1px solid ${color}40">${icon} ${n}</span>`
    : '';

  const statsChips = [
    chip('○', da_compilare, 'var(--text-dim)', 'Da compilare'),
    chip('⏳', inviati,      'var(--warning)',  'Inviati, in attesa di approvazione'),
    chip('✓',  approvati,    'var(--success)',  'Approvati'),
    chip('✏',  corretti,     'var(--accent)',   'Approvati con correzione'),
  ].filter(Boolean).join('');

  // Hours line (shown only when there's something to show)
  let hoursLine = '';
  if (ah_raw != null && eff_ph > 0) {
    const dCls = delta > 0.009 ? 'delta-pos' : delta < -0.009 ? 'delta-neg' : '';
    hoursLine = `<span style="color:var(--text-dim);font-size:12px">${fmt_hm(ah_raw)} / ${fmt_hm(eff_ph)} &nbsp;<span class="${dCls}">${fmt_delta_hm(delta)}</span></span>`;
  } else if (eff_ph > 0 && !run.all_approved) {
    const label = run.run_id ? 'teoriche' : 'contrattuali';
    hoursLine = `<span style="color:var(--text-dim);font-size:12px">${fmt_hm(eff_ph)} ${label}</span>`;
  }

  const currentBadge = isActive
    ? '<span style="margin-left:8px;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;background:var(--accent);color:#fff">Settimana corrente</span>'
    : '';

  return `
    <div class="run-card" style="margin-bottom:10px" id="cons-card-${rid}">
      <div style="display:flex;justify-content:space-between;align-items:center;
                  flex-wrap:wrap;gap:8px;cursor:pointer;padding:2px 0"
           onclick="_toggle_run('${rid}')">
        <div>
          <span><strong>📅 ${run.week_start} → ${run.week_end}</strong>${currentBadge}</span>
          ${hoursLine ? `<div style="margin-top:3px">${hoursLine}</div>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${statsChips}
          <span id="cons-chev-${rid}" style="color:var(--text-dim);font-size:18px;margin-left:4px">▼</span>
        </div>
      </div>
      <div id="cons-detail-${rid}" style="display:none;margin-top:14px">
        ${_build_run_detail(run, today)}
      </div>
    </div>`;
}

function _build_run_detail(run, today) {
  let hasMissing = false;
  const showProposed = is_enabled('my_schedule');
  const rid = run.run_id ?? ('v-' + run.week_start);
  const per_day_contracted = _cons_contracted_hours > 0 ? _cons_contracted_hours / _cons_contracted_days : null;

  const rows = run.days.map(day => {
    const t         = day.timbratura;
    const isPast    = day.date <= today;
    const isToday   = day.date === today;
    const locked    = t && (t.status === 'approvato' || t.status === 'corretto');
    const hasShift  = showProposed && day.proposed_start != null;
    const ph        = hasShift ? (parseFloat(day.proposed_end) - parseFloat(day.proposed_start)) : null;

    // Giorni lavorativi: usa available_days se disponibile, altrimenti contracted_days count
    const _avail = _cons_available_days;
    const isWorkDay = _avail.length > 0 ? _avail.includes(day.day_id) : day.day_id < _cons_contracted_days;
    const per_day_contr = (_cons_contracted_hours > 0 && (_avail.length || _cons_contracted_days) > 0)
      ? _cons_contracted_hours / (_avail.length || _cons_contracted_days) : null;
    // eff_ph: shift se schedulato, contracted se giorno lavorativo, 0 se non lavorativo
    const eff_ph = hasShift ? ph : (isWorkDay ? per_day_contr : 0);

    // Proposto cell: shift se schedulato, ore contrattuali/die se giorno lavorativo, 0h se non lavorativo
    const propCell = hasShift
      ? `${fmt_time(day.proposed_start)}–${fmt_time(day.proposed_end)} <span style="color:var(--text-dim)">${ph.toFixed(1)}h</span>`
      : (isWorkDay && per_day_contr
          ? `<span style="color:var(--text-dim)">${fmt_hm(per_day_contr)} <span style="font-size:11px">(contr.)</span></span>`
          : `<span style="color:var(--text-dim)">0h</span>`);

    if (isPast && !locked && !t) hasMissing = true;

    // Delta
    let deltaCell = '<span style="color:var(--text-dim)">—</span>';
    if (t) {
      const type = t.actual_start2 != null ? 'spezzato' : (t.type || 'lavoro');
      if (type === 'lavoro') {
        const same   = !!+t.confirmed_as_proposed;
        const corr_d = t.status === 'corretto' && t.actual_start != null;
        const es = corr_d ? t.actual_start : (same ? (hasShift ? day.proposed_start : null) : t.actual_start);
        const ee = corr_d ? t.actual_end   : (same ? (hasShift ? day.proposed_end   : null) : t.actual_end);
        if (es != null && ee != null && (corr_d || eff_ph != null)) {
          const ref = eff_ph ?? 0;
          const d   = (parseFloat(ee) - parseFloat(es)) - ref;
          deltaCell = `<span class="${d > 0.009 ? 'delta-pos' : d < -0.009 ? 'delta-neg' : ''}">${fmt_delta_hm(d)}</span>`;
        }
      } else if (type === 'spezzato') {
        const es  = t.actual_start;
        const ee  = t.actual_end;
        const es2 = t.actual_start2;
        const ee2 = t.actual_end2;
        if (es != null && ee != null) {
          let ah = parseFloat(ee) - parseFloat(es);
          if (es2 != null && ee2 != null) ah += parseFloat(ee2) - parseFloat(es2);
          const ref = eff_ph ?? 0;
          const d   = ah - ref;
          deltaCell = `<span class="${d > 0.009 ? 'delta-pos' : d < -0.009 ? 'delta-neg' : ''}">${fmt_delta_hm(d)}</span>`;
        }
      } else if ((t.status === 'approvato' || t.status === 'corretto') && eff_ph !== null) {
        // non-lavoro: effettivo = 0 ore lavorate, ref = ore contrattuali del giorno
        const d = -(eff_ph);
        deltaCell = `<span class="${d > 0.009 ? 'delta-pos' : d < -0.009 ? 'delta-neg' : ''}">${fmt_delta_hm(d)}</span>`;
      }
    }

    // ── Admin-locked ────────────────────────────────────────────────────────
    if (locked) {
      const same     = !!+t.confirmed_as_proposed;
      const type     = t.actual_start2 != null ? 'spezzato' : (t.type || 'lavoro');
      const corr   = t.status === 'corretto';
      const nonWorkType = ['ferie','malattia','bar_chiuso','riposo'].includes(type);
      const empRaw = same ? 'Come proposto'
        : type === 'ferie'      ? '🏖 Ferie'
        : type === 'malattia'   ? '🤒 Malattia'
        : type === 'bar_chiuso' ? '🚫 Bar chiuso'
        : type === 'riposo'     ? '😴 Riposo'
        : type === 'spezzato'   ? (() => {
            const s  = t.employee_actual_start  ?? (corr ? null : t.actual_start);
            const e  = t.employee_actual_end    ?? (corr ? null : t.actual_end);
            const s2 = t.employee_actual_start2 ?? (corr ? null : t.actual_start2);
            const e2 = t.employee_actual_end2   ?? (corr ? null : t.actual_end2);
            const p1 = s  != null ? `${fmt_time(s)}–${fmt_time(e)}`   : null;
            const p2 = s2 != null ? `${fmt_time(s2)}–${fmt_time(e2)}` : null;
            return [p1,p2].filter(Boolean).join(' + ') || '—';
          })()
        : (() => { const s = t.employee_actual_start ?? (corr ? null : t.actual_start);
                   const e = t.employee_actual_end   ?? (corr ? null : t.actual_end);
                   return s != null ? `${fmt_time(s)}–${fmt_time(e)}` : '—'; })();
      const admVal = type === 'spezzato'
        ? (() => {
            const p1 = t.actual_start  != null ? `${fmt_time(t.actual_start)}–${fmt_time(t.actual_end)}`   : null;
            const p2 = t.actual_start2 != null ? `${fmt_time(t.actual_start2)}–${fmt_time(t.actual_end2)}` : null;
            return [p1,p2].filter(Boolean).join(' + ') || empRaw;
          })()
        : (!nonWorkType && t.actual_start != null)
          ? `${fmt_time(t.actual_start)}–${fmt_time(t.actual_end)}` : empRaw;
      const declLabel = corr && t.actual_start != null
        ? (type === 'spezzato'
            ? `<strong>${admVal}</strong>`
            : `<strong>${fmt_time(t.actual_start)}–${fmt_time(t.actual_end)}</strong>`)
        : empRaw;
      const statusBadge = corr
        ? _corr_badge(t.id, empRaw, admVal)
        : cons_status_badge(t.status);
      return `<tr>
        <td><strong>${day.day_name}</strong>${isToday ? ' <span style="color:var(--accent);font-size:10px">OGGI</span>' : ''}
            <br><span style="color:var(--text-dim);font-size:11px">${fmtDate(day.date)}</span></td>
        <td style="white-space:nowrap">${propCell}</td>
        <td>${declLabel}</td>
        <td>${deltaCell}</td>
        <td>${statusBadge}</td>
      </tr>`;
    }

    // ── Future ──────────────────────────────────────────────────────────────
    if (!isPast) {
      return `<tr style="opacity:.4">
        <td><strong>${day.day_name}</strong>
            <br><span style="color:var(--text-dim);font-size:11px">${fmtDate(day.date)}</span></td>
        <td style="white-space:nowrap">${propCell}</td>
        <td colspan="3" style="color:var(--text-dim);font-size:12px">Non ancora disponibile</td>
      </tr>`;
    }

    // ── Editable ────────────────────────────────────────────────────────────
    const cid = `cons-cell-${rid}-${day.day_id}`;
    return `<tr${isToday ? ' style="background:rgba(99,102,241,.06)"' : ''}>
      <td><strong>${day.day_name}</strong>${isToday ? ' <span style="color:var(--accent);font-size:10px">OGGI</span>' : ''}
          <br><span style="color:var(--text-dim);font-size:11px">${fmtDate(day.date)}</span></td>
      <td style="white-space:nowrap">${propCell}</td>
      <td id="${cid}">${_cons_cell_html(rid, day, t)}</td>
      <td>${deltaCell}</td>
      <td>${t ? cons_status_badge(t.status) : '<span style="color:var(--text-dim);font-size:12px">—</span>'}</td>
    </tr>`;
  }).join('');

  const missingBtn = hasMissing
    ? `<button type="button" class="btn btn-secondary btn-sm"
         onclick="_submit_cons_missing('${rid}')">
         ✅ Conferma mancanti come da turno
       </button>` : '';

  return `
    <table style="width:100%">
      <tr><th>Giorno</th><th>Proposto</th><th>Effettivo</th><th>Δ ore</th><th>Stato</th></tr>
      ${rows}
    </table>
    ${missingBtn ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)">${missingBtn}</div>` : ''}`;
}

// Build the content of an editable "Dichiarato" cell
function _cons_cell_html(run_id, day, t) {
  if (!t) {
    const hasShift = is_enabled('my_schedule') && day.proposed_start != null;
    if (!hasShift) {
      return `<button type="button" class="btn btn-sm btn-ghost"
        onclick="_cons_mostra_form('${run_id}',${day.day_id},'${day.date}',null,null,null,null)">＋ Aggiungi</button>`;
    }
    return `<div style="display:flex;gap:6px;flex-wrap:wrap">
      <button type="button" class="btn btn-sm btn-success"
        onclick="_cons_conferma_giorno('${run_id}',${day.day_id},'${day.date}')">✓ Conferma</button>
      <button type="button" class="btn btn-sm btn-secondary"
        onclick="_cons_mostra_form('${run_id}',${day.day_id},'${day.date}',${day.proposed_start},${day.proposed_end},null,null)">↕ Variazione</button>
    </div>`;
  }
  // Already submitted (inviato) — show value + Modifica
  const same  = !!+t.confirmed_as_proposed;
  const _eff_type = t.actual_start2 != null ? 'spezzato' : (t.type || 'lavoro');
  const _rng = (s, e) => s != null ? `${fmt_time(s)}–${fmt_time(e)}` : null;
  const label = same ? '<span style="color:var(--text-dim)">Come proposto</span>'
    : (_eff_type === 'spezzato'
        ? `<span>${[_rng(t.actual_start, t.actual_end), _rng(t.actual_start2, t.actual_end2)].filter(Boolean).join(' + ') || '—'}</span>`
        : `<span>${fmt_time(t.actual_start)}–${fmt_time(t.actual_end)}</span>`);
  const typeLabel = t.type === 'ferie' ? ' 🏖 Ferie' : t.type === 'malattia' ? ' 🤒 Malattia'
    : t.type === 'bar_chiuso' ? ' 🚫 Bar chiuso' : t.type === 'riposo' ? ' 😴 Riposo' : '';
  return `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
    ${label}${typeLabel}
    <button type="button" class="btn btn-sm btn-secondary"
      onclick="_cons_mostra_form('${run_id}',${day.day_id},'${day.date}',${day.proposed_start},${day.proposed_end},${t.actual_start ?? 'null'},${t.actual_end ?? 'null'},'${t.actual_start2 != null ? 'spezzato' : (t.type || 'lavoro')}',${t.actual_start2 ?? 'null'},${t.actual_end2 ?? 'null'})">✏️ Modifica</button>
  </div>`;
}

// Show inline time-input form inside the cell
function _cons_mostra_form(run_id, day_id, date, ps, pe, as_, ae, cur_type, as2, ae2) {
  const cell = document.getElementById(`cons-cell-${run_id}-${day_id}`);
  if (!cell) return;
  const sv  = fmt_time_input(as_ != null ? as_ : ps);
  const ev  = fmt_time_input(ae  != null ? ae  : pe);
  const sv2 = fmt_time_input(as2 ?? null);
  const ev2 = fmt_time_input(ae2 ?? null);
  const typ = cur_type || 'lavoro';
  const tid = `ct-${run_id}-${day_id}`;
  const wid = `cw-${run_id}-${day_id}`;
  cell.innerHTML = `
    <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap">
      <select id="${tid}" onchange="_vt_type_ch('${tid}','${wid}')"
        style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;
               background:var(--surface);color:var(--text);font-size:13px">
        <option value="lavoro"     ${typ==='lavoro'     ? 'selected' : ''}>🕐 Orario</option>
        <option value="spezzato"   ${typ==='spezzato'   ? 'selected' : ''}>⏰ Spezzato</option>
        <option value="ferie"      ${typ==='ferie'      ? 'selected' : ''}>🏖 Ferie</option>
        <option value="malattia"   ${typ==='malattia'   ? 'selected' : ''}>🤒 Malattia</option>
        <option value="bar_chiuso" ${typ==='bar_chiuso' ? 'selected' : ''}>🚫 Bar chiuso</option>
        <option value="riposo"     ${typ==='riposo'     ? 'selected' : ''}>😴 Riposo</option>
      </select>
      <span id="${wid}" style="display:${(typ==='lavoro'||typ==='spezzato') ? 'flex' : 'none'};gap:5px;align-items:center;flex-wrap:wrap">
        <input type="time" id="cs-${run_id}-${day_id}" value="${sv}"
          style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;
                 background:var(--surface);color:var(--text);font-size:13px;width:92px">
        <span>–</span>
        <input type="time" id="ce-${run_id}-${day_id}" value="${ev}"
          style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;
                 background:var(--surface);color:var(--text);font-size:13px;width:92px">
        <span id="${wid}-2" style="display:${typ==='spezzato' ? 'flex' : 'none'};gap:5px;align-items:center">
          <span style="color:var(--text-dim);font-size:12px">+</span>
          <input type="time" id="cs2-${run_id}-${day_id}" value="${sv2}" style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text);font-size:13px;width:92px">
          <span>–</span>
          <input type="time" id="ce2-${run_id}-${day_id}" value="${ev2}" style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text);font-size:13px;width:92px">
        </span>
      </span>
      <button type="button" class="btn btn-sm btn-primary"
        onclick="_cons_salva_variazione('${run_id}',${day_id},'${date}')">💾 Salva</button>
      <button type="button" class="btn btn-sm btn-secondary"
        onclick="_cons_ripristina_cella('${run_id}',${day_id})">✕</button>
    </div>`;
}

function _vt_type_ch(tid, wid) {
  const val   = document.getElementById(tid)?.value;
  const wrap  = document.getElementById(wid);
  const wrap2 = document.getElementById(wid + '-2');
  if (wrap)  wrap.style.display  = (val === 'lavoro' || val === 'spezzato') ? 'flex' : 'none';
  if (wrap2) wrap2.style.display = val === 'spezzato' ? 'flex' : 'none';
}

function _cons_ripristina_cella(run_id, day_id) {
  const cell = document.getElementById(`cons-cell-${run_id}-${day_id}`);
  if (!cell) return;
  const run = _cons_runs.find(r => (r.run_id ?? ('v-' + r.week_start)) == run_id);
  const day = run?.days.find(d => d.day_id == day_id);
  if (day) cell.innerHTML = _cons_cell_html(run_id, day, day.timbratura);
}

// ── Submit helpers ─────────────────────────────────────────────────────────────

async function _cons_conferma_giorno(run_id, day_id, date) {
  await _cons_post(run_id, [{ date, confirmed_as_proposed: true, actual_start: null, actual_end: null }]);
}

async function _cons_salva_variazione(run_id, day_id, date) {
  const type = document.getElementById(`ct-${run_id}-${day_id}`)?.value || 'lavoro';
  if (type !== 'lavoro' && type !== 'spezzato') {
    await _cons_post(run_id, [{ date, confirmed_as_proposed: false, type, actual_start: null, actual_end: null }]);
    return;
  }
  const sv = document.getElementById(`cs-${run_id}-${day_id}`)?.value;
  const ev = document.getElementById(`ce-${run_id}-${day_id}`)?.value;
  if (!sv || !ev) { alert_show('Inserisci orario inizio e fine', 'error'); return; }
  const a_s = parse_time(sv), a_e = parse_time(ev);
  if (a_e <= a_s) { alert_show('Orario di fine deve essere dopo l\'inizio', 'error'); return; }
  if (type === 'spezzato') {
    const sv2 = document.getElementById(`cs2-${run_id}-${day_id}`)?.value;
    const ev2 = document.getElementById(`ce2-${run_id}-${day_id}`)?.value;
    if (!sv2 || !ev2) { alert_show('Inserisci anche il secondo orario per turno spezzato', 'error'); return; }
    const a_s2 = parse_time(sv2), a_e2 = parse_time(ev2);
    if (a_e2 <= a_s2) { alert_show('Il secondo orario di fine deve essere dopo l\'inizio', 'error'); return; }
    await _cons_post(run_id, [{ date, confirmed_as_proposed: false, type: 'spezzato', actual_start: a_s, actual_end: a_e, actual_start2: a_s2, actual_end2: a_e2 }]);
    return;
  }
  await _cons_post(run_id, [{ date, confirmed_as_proposed: false, type: 'lavoro', actual_start: a_s, actual_end: a_e }]);
}

// ── Dropdown "Da completare" ──────────────────────────────────────────────────

function _cons_dd_content(runs, today) {
  const items = [];
  const DAYS  = ['Lun','Mar','Mer','Gio','Ven','Sab'];
  for (const run of runs) {
    for (const day of run.days) {
      if (day.date <= today && !day.timbratura)
        items.push({ run, day });
    }
  }
  if (!items.length)
    return '<div style="padding:16px;color:var(--text-dim);text-align:center">Nessun giorno da completare</div>';

  return items.map(({ run, day }) => {
    const rid = run.run_id ?? ('v-' + run.week_start);
    return `
    <div style="padding:10px 14px;border-bottom:1px solid var(--border)">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <div>
          <strong>${DAYS[day.day_id] ?? day.day_id}</strong>
          <span style="color:var(--text-dim);font-size:13px"> ${fmtDate(day.date)}</span>
          <span style="margin-left:8px;color:var(--text-dim);font-size:13px">
            ${fmt_time(day.proposed_start)}–${fmt_time(day.proposed_end)}
          </span>
        </div>
        <div id="dd-cell-${rid}-${day.day_id}" style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm btn-success"
            onclick="_dd_conferma('${rid}',${day.day_id},'${day.date}')">✓ Conferma</button>
          <button type="button" class="btn btn-sm btn-secondary"
            onclick="_dd_variazione('${rid}',${day.day_id},'${day.date}',${day.proposed_start},${day.proposed_end})">↕ Variazione</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

function _cons_toggle_dd(e) {
  e.stopPropagation();
  const dd = document.getElementById('cons-dd');
  if (!dd) return;
  const open = dd.style.display === 'none';
  dd.style.display = open ? 'block' : 'none';
  if (open) {
    // Populate lazily with fresh data each time
    const today = new Date().toISOString().slice(0, 10);
    dd.innerHTML = _cons_dd_content(_cons_runs, today);
    const handler = ev => {
      if (!document.getElementById('cons-dd-wrap')?.contains(ev.target)) {
        dd.style.display = 'none';
        document.removeEventListener('click', handler);
      }
    };
    setTimeout(() => document.addEventListener('click', handler), 0);
  }
}

async function _dd_conferma(run_id, day_id, date) {
  await _cons_post(run_id, [{ date, confirmed_as_proposed: true, actual_start: null, actual_end: null }]);
  // dropdown re-renders via render_consuntivo inside _cons_post
}

function _dd_variazione(run_id, day_id, date, ps, pe) {
  const cell = document.getElementById(`dd-cell-${run_id}-${day_id}`);
  if (!cell) return;
  const tid = `ddt-${run_id}-${day_id}`;
  const wid = `ddw-${run_id}-${day_id}`;
  cell.innerHTML = `
    <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap">
      <select id="${tid}" onchange="_vt_type_ch('${tid}','${wid}')"
        style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;
               background:var(--surface);color:var(--text);font-size:13px">
        <option value="lavoro">🕐 Orario</option>
        <option value="spezzato">⏰ Spezzato</option>
        <option value="ferie">🏖 Ferie</option>
        <option value="malattia">🤒 Malattia</option>
        <option value="bar_chiuso">🚫 Bar chiuso</option>
        <option value="riposo">😴 Riposo</option>
      </select>
      <span id="${wid}" style="display:flex;gap:5px;align-items:center;flex-wrap:wrap">
        <input type="time" id="dd-s-${run_id}-${day_id}" value="${fmt_time_input(ps)}"
          style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;
                 background:var(--surface);color:var(--text);font-size:13px;width:92px">
        <span>–</span>
        <input type="time" id="dd-e-${run_id}-${day_id}" value="${fmt_time_input(pe)}"
          style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;
                 background:var(--surface);color:var(--text);font-size:13px;width:92px">
        <span id="${wid}-2" style="display:none;gap:5px;align-items:center">
          <span style="color:var(--text-dim);font-size:12px">+</span>
          <input type="time" id="dd-s2-${run_id}-${day_id}" value=""
            style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;
                   background:var(--surface);color:var(--text);font-size:13px;width:92px">
          <span>–</span>
          <input type="time" id="dd-e2-${run_id}-${day_id}" value=""
            style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;
                   background:var(--surface);color:var(--text);font-size:13px;width:92px">
        </span>
      </span>
      <button type="button" class="btn btn-sm btn-primary"
        onclick="_dd_salva('${run_id}',${day_id},'${date}')">💾</button>
      <button type="button" class="btn btn-sm btn-secondary"
        onclick="_dd_reset_cell('${run_id}',${day_id},'${date}',${ps},${pe})">✕</button>
    </div>`;
}

async function _dd_salva(run_id, day_id, date) {
  const type = document.getElementById(`ddt-${run_id}-${day_id}`)?.value || 'lavoro';
  if (type !== 'lavoro' && type !== 'spezzato') {
    await _cons_post(run_id, [{ date, confirmed_as_proposed: false, type, actual_start: null, actual_end: null }]);
    return;
  }
  const sv = document.getElementById(`dd-s-${run_id}-${day_id}`)?.value;
  const ev = document.getElementById(`dd-e-${run_id}-${day_id}`)?.value;
  if (!sv || !ev) { alert_show('Inserisci orario inizio e fine', 'error'); return; }
  const a_s = parse_time(sv), a_e = parse_time(ev);
  if (a_e <= a_s) { alert_show('Fine deve essere dopo l\'inizio', 'error'); return; }
  if (type === 'spezzato') {
    const sv2 = document.getElementById(`dd-s2-${run_id}-${day_id}`)?.value;
    const ev2 = document.getElementById(`dd-e2-${run_id}-${day_id}`)?.value;
    if (!sv2 || !ev2) { alert_show('Inserisci anche il secondo orario per turno spezzato', 'error'); return; }
    const a_s2 = parse_time(sv2), a_e2 = parse_time(ev2);
    if (a_e2 <= a_s2) { alert_show('Il secondo orario di fine deve essere dopo l\'inizio', 'error'); return; }
    await _cons_post(run_id, [{ date, confirmed_as_proposed: false, type: 'spezzato', actual_start: a_s, actual_end: a_e, actual_start2: a_s2, actual_end2: a_e2 }]);
    return;
  }
  await _cons_post(run_id, [{ date, confirmed_as_proposed: false, type: 'lavoro', actual_start: a_s, actual_end: a_e }]);
}

function _dd_reset_cell(run_id, day_id, date, ps, pe) {
  const cell = document.getElementById(`dd-cell-${run_id}-${day_id}`);
  if (!cell) return;
  cell.innerHTML = `
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button type="button" class="btn btn-sm btn-success"
        onclick="_dd_conferma('${run_id}',${day_id},'${date}')">✓ Conferma</button>
      <button type="button" class="btn btn-sm btn-secondary"
        onclick="_dd_variazione('${run_id}',${day_id},'${date}',${ps},${pe})">↕ Variazione</button>
    </div>`;
}

// Top-bar: "Conferma tutti come da turno" — all past/today missing days
async function _cons_conferma_tutti() {
  const today = new Date().toISOString().slice(0, 10);
  const byRun = {};
  for (const run of _cons_runs) {
    const rid = run.run_id ?? ('v-' + run.week_start);
    for (const day of run.days) {
      if (day.date > today) continue;
      if (day.proposed_start == null) continue; // no shift — skip
      if (day.timbratura) continue; // already sent
      if (!byRun[rid]) byRun[rid] = [];
      byRun[rid].push({ date: day.date, confirmed_as_proposed: true, actual_start: null, actual_end: null });
    }
  }
  if (!Object.keys(byRun).length) { alert_show('Nessun giorno mancante', 'info'); return; }
  let total = 0;
  for (const [rid, rows] of Object.entries(byRun)) {
    const res = await POST('consuntivo.php', { rows }).catch(e => { alert_show(e.message,'error'); return null; });
    if (res) total += res.inserted;
  }
  alert_show(`${total} timbratur${total === 1 ? 'a confermata' : 'e confermate'} come da turno`);
  await render_consuntivo();
  // Re-expand runs that had changes
  for (const rid of Object.keys(byRun)) _toggle_run(rid, true);
}

// Per-week "Conferma mancanti" button
async function _submit_cons_missing(run_id) {
  const today = new Date().toISOString().slice(0, 10);
  const run   = _cons_runs.find(r => (r.run_id ?? ('v-' + r.week_start)) === run_id);
  if (!run) return;
  const rows  = run.days
    .filter(d => d.date <= today && d.proposed_start != null && !d.timbratura)
    .map(d => ({ date: d.date, confirmed_as_proposed: true, actual_start: null, actual_end: null }));
  if (!rows.length) { alert_show('Nessun giorno mancante in questa settimana', 'info'); return; }
  await _cons_post(run_id, rows);
}

async function _cons_post(run_id, rows) {
  try {
    const res = await POST('consuntivo.php', { rows }); // run_id resolved server-side
    alert_show(`${res.inserted} timbratur${res.inserted === 1 ? 'a salvata' : 'e salvate'}`);
    const resp2 = await GET('consuntivo.php');
    const runs  = Array.isArray(resp2) ? resp2 : (resp2.runs ?? []);
    if (!Array.isArray(resp2)) _cons_contracted_hours = resp2.contracted_hours ?? 0;
    if (!Array.isArray(resp2)) _cons_contracted_days  = resp2.contracted_days  ?? 6;
    if (!Array.isArray(resp2)) _cons_available_days   = resp2.available_days   ?? [];
    _cons_runs = runs;
    const today = new Date().toISOString().slice(0, 10);
    const run   = runs.find(r => (r.run_id ?? ('v-' + r.week_start)) == run_id);
    const card  = document.getElementById(`cons-card-${run_id}`);
    const activeRun = runs.find(r => r.week_start <= today && r.week_end >= today)
                   || runs.find(r => !r.all_approved) || null;
    const activeRid = activeRun ? (activeRun.run_id ?? ('v-' + activeRun.week_start)) : null;
    if (card && run) {
      card.outerHTML = _build_run_card(run, activeRid === run_id, today);
      _toggle_run(run_id, true);
      // Refresh top-bar pending count
      let totalPending = 0;
      for (const r of runs)
        for (const d of r.days)
          if (d.date <= today && d.proposed_start != null && !d.timbratura) totalPending++;
      const btn = document.querySelector('button[onclick="_cons_conferma_tutti()"]');
      if (btn) {
        btn.disabled = totalPending === 0;
        btn.textContent = `✅ Conferma tutti come da turno${totalPending > 0 ? ` (${totalPending})` : ''}`;
      }
      // Refresh dropdown if open
      const dd = document.getElementById('cons-dd');
      if (dd && dd.style.display !== 'none') dd.innerHTML = _cons_dd_content(runs, today);
    } else {
      await render_consuntivo();
      _toggle_run(run_id, true);
    }
  } catch(e) {
    alert_show(e.message, 'error');
  }
}

function _toggle_run(run_id, forceOpen) {
  const det  = document.getElementById(`cons-detail-${run_id}`);
  const chev = document.getElementById(`cons-chev-${run_id}`);
  if (!det) return;
  const open = forceOpen !== undefined ? forceOpen : det.style.display === 'none';
  det.style.display = open ? 'block' : 'none';
  if (chev) chev.textContent = open ? '▲' : '▼';
}


// ── Admin Consuntivo — weekly card view ───────────────────────────────────────

let _adm_cons_runs = []; // summary list cache

async function render_admin_consuntivo() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';

  const runs = await GET('consuntivo.php?runs=1').catch(e => {
    c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null;
  });
  if (!runs) return;
  _adm_cons_runs = runs;

  if (!runs.length) {
    c.innerHTML = `<div class="empty-msg">
      <div>Nessun turno confermato attivo.</div>
      <button class="btn btn-primary" style="margin-top:14px" onclick="navigate('runs')">⚙️ Vai a Turni &amp; Schedule</button>
    </div>`;
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const hasCurrentWeek = runs.some(r => r.week_start <= today && r.week_end >= today);

  // Auto-open: current week or first with pending timbrature
  const autoOpen = runs.find(r => r.week_start <= today && r.week_end >= today)
                || runs.find(r => r.pending_count > 0)
                || runs[0];

  const noCurrentBanner = !hasCurrentWeek
    ? `<div style="margin-bottom:16px;padding:12px 16px;background:var(--warning-bg,#332900);
                   border:1px solid var(--warning,#f5a623);border-radius:8px;font-size:13px;
                   display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <span style="flex:1">⚠️ <strong>Nessun turno confermato per la settimana corrente.</strong>
        I dipendenti vedono la settimana come "turni non ancora confermati" e possono solo inserire timbrature manuali.</span>
        <button class="btn btn-primary btn-sm" onclick="navigate('runs')">⚙️ Vai a Turni &amp; Schedule</button>
       </div>`
    : '';

  c.innerHTML = noCurrentBanner + runs.map(r => _adm_run_card_shell(r, r.run_id === autoOpen.run_id, today)).join('');

  if (autoOpen) await _adm_load_week(autoOpen, true);
}

function _adm_run_card_shell(run, isOpen, today) {
  const wid = run.run_id ?? ('v-' + run.week_start);

  const isCurrentWeek = today >= run.week_start && today <= run.week_end;
  const currentBadge  = isCurrentWeek
    ? '<span style="font-size:11px;padding:2px 8px;border-radius:10px;background:var(--accent);color:#fff;font-weight:600">Settimana corrente</span>'
    : '';

  const chip = (icon, n, color) => n > 0
    ? `<span style="font-size:11px;padding:2px 8px;border-radius:10px;background:${color}20;color:${color};border:1px solid ${color}40">${icon} ${n}</span>`
    : '';
  const chips = [
    chip('✓',  run.emp_confirmed,        'var(--success)'),
    chip('⏳', run.emp_waiting_admin,    'var(--warning)'),
    chip('🕐', run.emp_waiting_employee, 'var(--text-dim)'),
  ].filter(Boolean).join('');

  const noRunBadge = run.run_id == null
    ? '<span class="badge badge-accent" style="font-size:11px">Senza turno</span>' : '';
  const sub = `${run.employees_count} dipendenti`;

  return `
    <div class="run-card" style="margin-bottom:10px" id="admc-card-${wid}">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;cursor:pointer"
           onclick="_adm_toggle_week('${wid}','${run.week_start}')">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <strong>📅 ${run.week_start} → ${run.week_end}</strong>
          ${currentBadge}
          <span style="color:var(--text-dim);font-size:13px">${sub}</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          ${noRunBadge}${chips}
          <span id="admc-chev-${wid}" style="color:var(--text-dim);font-size:18px;margin-left:4px">${isOpen ? '▲' : '▼'}</span>
        </div>
      </div>
      <div id="admc-detail-${wid}" style="display:${isOpen ? 'block' : 'none'};margin-top:14px">
        <div class="loading-msg" style="padding:12px">Caricamento…</div>
      </div>
    </div>`;
}

async function _adm_toggle_week(wid, week_start) {
  const det  = document.getElementById(`admc-detail-${wid}`);
  const chev = document.getElementById(`admc-chev-${wid}`);
  if (!det) return;
  const open = det.style.display === 'none';
  det.style.display = open ? 'block' : 'none';
  if (chev) chev.textContent = open ? '▲' : '▼';
  const run = _adm_cons_runs.find(r => r.week_start === week_start) || null;
  if (open && det.querySelector('.loading-msg')) await _adm_load_week(run, true);
}

async function _adm_load_week(run, forceOpen) {
  if (!run) return;
  const wid = run.run_id ?? ('v-' + run.week_start);
  const det = document.getElementById(`admc-detail-${wid}`);
  if (!det) return;
  if (forceOpen) { det.style.display = 'block'; const chev = document.getElementById(`admc-chev-${wid}`); if (chev) chev.textContent = '▲'; }

  const url = run.run_id
    ? `consuntivo.php?run_id=${run.run_id}`
    : `consuntivo.php?week_start=${run.week_start}`;
  const d = await GET(url).catch(e => {
    det.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null;
  });
  if (!d) return;

  det.innerHTML = _adm_week_detail_html(d);
}

function _adm_week_detail_html(d) {
  const { run, employees } = d;
  if (!employees.length)
    return '<div class="empty-msg" style="padding:12px">Nessun dipendente ha ancora inviato timbrature per questa settimana.</div>';

  return employees.map(emp => _adm_emp_section(run, emp)).join('');
}

function _adm_emp_section(run, emp) {
  const wid = run.run_id ?? ('v-' + run.week_start);
  const statusBadge = emp.all_approved
    ? '<span class="badge badge-success">✓ Confermato</span>'
    : (emp.pending_count > 0
        ? `<span class="badge badge-warning">⏳ ${emp.pending_count} in attesa admin</span>`
        : '<span class="badge badge-storico">🕐 In attesa dip.</span>');

  const contracted_weekly = (emp.contracted_hours ?? 0);
  const avail_emp_w  = emp.available_days ?? [];
  const num_days_emp = avail_emp_w.length > 0 ? avail_emp_w.length : (emp.contracted_days ?? 6);
  const per_day_emp  = contracted_weekly > 0 ? contracted_weekly / num_days_emp : null;
  const ph_ref  = contracted_weekly > 0 ? contracted_weekly : emp.total_proposed_hours;
  const ah      = emp.total_actual_hours;
  const delta   = ah != null ? ah - ph_ref : null;
  const summary = ah != null
    ? `${fmt_hm(ah)} / ${fmt_hm(ph_ref)} &nbsp;<span class="${delta > 0.01 ? 'delta-pos' : delta < -0.01 ? 'delta-neg' : ''}">${fmt_delta_hm(delta)}</span>`
    : `${fmt_hm(ph_ref)} teoriche`;

  const dayRows = emp.days.map(day => {
    const t      = day.timbratura;
    const type   = t?.actual_start2 != null ? 'spezzato' : (t?.type || 'lavoro');
    const locked = t && (t.status === 'approvato' || t.status === 'corretto');
    const ph_d   = parseFloat(day.proposed_hours).toFixed(1);

    // Declared cell
    const corrAdm = t?.status === 'corretto';
    let declCell, admCorrBadge = null;
    if (!t) {
      declCell = '<span style="color:var(--text-dim);font-size:12px">Non inviato</span>';
    } else if (type === 'ferie') {
      declCell = '<span style="color:var(--accent)">🏖 Ferie</span>';
    } else if (type === 'malattia') {
      declCell = '<span style="color:var(--warning)">🤒 Malattia</span>';
    } else if (type === 'bar_chiuso') {
      declCell = '<span style="color:var(--text-dim)">🚫 Bar chiuso</span>';
    } else if (type === 'riposo') {
      declCell = '<span style="color:var(--text-dim)">😴 Riposo</span>';
    } else if (type === 'spezzato') {
      const same2 = !!+t.confirmed_as_proposed;
      const empS  = t.employee_actual_start  ?? (corrAdm ? null : t.actual_start);
      const empE  = t.employee_actual_end    ?? (corrAdm ? null : t.actual_end);
      const empS2 = t.employee_actual_start2 ?? (corrAdm ? null : t.actual_start2);
      const empE2 = t.employee_actual_end2   ?? (corrAdm ? null : t.actual_end2);
      const spFmt = (s,e,s2,e2) => {
        const p1 = s  != null ? `${fmt_time(s)}–${fmt_time(e)}`   : null;
        const p2 = s2 != null ? `${fmt_time(s2)}–${fmt_time(e2)}` : null;
        return [p1,p2].filter(Boolean).join(' + ') || '—';
      };
      const empTime = same2 ? 'Come proposto' : spFmt(empS,empE,empS2,empE2);
      const admP1 = t.actual_start  != null ? `${fmt_time(t.actual_start)}–${fmt_time(t.actual_end)}`   : null;
      const admP2 = t.actual_start2 != null ? `${fmt_time(t.actual_start2)}–${fmt_time(t.actual_end2)}` : null;
      const admTime = [admP1,admP2].filter(Boolean).join(' + ') || empTime;
      declCell = corrAdm ? `<strong>${admTime}</strong>` : empTime;
      if (corrAdm) admCorrBadge = _corr_badge(t.id, empTime, admTime);
    } else {
      const same    = !!+t.confirmed_as_proposed;
      const empS2   = same ? null : (t.employee_actual_start ?? (corrAdm ? null : t.actual_start));
      const empE2   = same ? null : (t.employee_actual_end   ?? (corrAdm ? null : t.actual_end));
      const empTime = same ? 'Come proposto' : (empS2 != null ? `${fmt_time(empS2)}–${fmt_time(empE2)}` : '—');
      const admTime = (t.actual_start != null) ? `${fmt_time(t.actual_start)}–${fmt_time(t.actual_end)}` : empTime;
      declCell = corrAdm
        ? `<strong>${admTime}</strong>`
        : empTime;
      if (corrAdm) admCorrBadge = _corr_badge(t.id, empTime, admTime);
    }
    // Per tipi non-lavoro corretti, mostra il badge ⓘ e la correzione nella colonna Effettivo
    if (corrAdm && !admCorrBadge) {
      const typeLabel = {ferie:'🏖 Ferie',malattia:'🤒 Malattia',bar_chiuso:'🚫 Bar chiuso',riposo:'😴 Riposo'}[type] || type;
      const admVal   = t.actual_start != null ? `${fmt_time(t.actual_start)}–${fmt_time(t.actual_end)}` : typeLabel;
      admCorrBadge = _corr_badge(t.id, typeLabel, admVal);
      if (t.actual_start != null) declCell = `<strong>${admVal}</strong>`;
    }

    const hasShift = day.proposed_start != null;

    // Giorni lavorativi: usa available_days se disponibile, altrimenti contracted_days count
    const avail_emp     = emp.available_days ?? [];
    const cdEmp         = emp.contracted_days ?? 6;
    const isWorkDayEmp  = avail_emp.length > 0 ? avail_emp.includes(day.day_id) : day.day_id < cdEmp;
    const eff_emp_ph    = hasShift
      ? (day.proposed_hours > 0 ? parseFloat(day.proposed_hours) : null)
      : (isWorkDayEmp ? per_day_emp : 0);
    let deltaCell = '<span style="color:var(--text-dim)">—</span>';
    if (t && type === 'lavoro') {
      const same   = !!+t.confirmed_as_proposed;
      const corr_d = corrAdm && t.actual_start != null;
      const es     = corr_d ? t.actual_start : (same ? day.proposed_start : (t.actual_start ?? day.proposed_start));
      const ee     = corr_d ? t.actual_end   : (same ? day.proposed_end   : (t.actual_end   ?? day.proposed_end));
      if (es != null && ee != null && (corr_d || eff_emp_ph != null)) {
        const ref  = eff_emp_ph ?? 0;
        const ah_d = parseFloat(ee) - parseFloat(es);
        const d_d  = ah_d - ref;
        deltaCell  = `<span class="${d_d > 0.01 ? 'delta-pos' : d_d < -0.01 ? 'delta-neg' : ''}">${fmt_delta_hm(d_d)}</span>`;
      }
    } else if (t && type === 'spezzato') {
      const es  = t.actual_start;
      const ee  = t.actual_end;
      const es2 = t.actual_start2;
      const ee2 = t.actual_end2;
      if (es != null && ee != null) {
        let ah_d = parseFloat(ee) - parseFloat(es);
        if (es2 != null && ee2 != null) ah_d += parseFloat(ee2) - parseFloat(es2);
        const ref  = eff_emp_ph ?? 0;
        const d_d  = ah_d - ref;
        deltaCell  = `<span class="${d_d > 0.01 ? 'delta-pos' : d_d < -0.01 ? 'delta-neg' : ''}">${fmt_delta_hm(d_d)}</span>`;
      }
    } else if (t && (t.status === 'approvato' || t.status === 'corretto') && eff_emp_ph !== null) {
      // non-lavoro: effettivo = 0 ore lavorate, ref = ore contrattuali del giorno
      const d_d = -(eff_emp_ph);
      deltaCell = `<span class="${d_d > 0.01 ? 'delta-pos' : d_d < -0.01 ? 'delta-neg' : ''}">${fmt_delta_hm(d_d)}</span>`;
    }

    // Action cell
    let actionCell;
    if (!t) {
      actionCell = '<span style="color:var(--text-dim);font-size:12px">—</span>';
    } else if (locked) {
      const statusPart = admCorrBadge ?? cons_status_badge(t.status);
      const recorrBtn = ` <button type="button" class="btn btn-sm btn-secondary" style="font-size:11px"
        onclick="_adm_show_recorr(${t.id},'${emp.name.replace(/'/g,"\\'")}','${wid}',${t.actual_start ?? 'null'},${t.actual_end ?? 'null'},'${t.actual_start2 != null ? 'spezzato' : (t.type || 'lavoro')}',${t.actual_start2 ?? 'null'},${t.actual_end2 ?? 'null'})">✏️ Correggi</button>`;
      actionCell = `<div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">${statusPart}${recorrBtn}</div>`;
    } else {
      // inviato — show compact buttons; form appears only after clicking Correggi
      const eff_s  = t.actual_start  != null ? t.actual_start  : day.proposed_start;
      const eff_e  = t.actual_end    != null ? t.actual_end    : day.proposed_end;
      const eff_s2 = t.actual_start2 ?? null;
      const eff_e2 = t.actual_end2   ?? null;
      const inv_type = t.actual_start2 != null ? 'spezzato' : (t.type || 'lavoro');
      const esc_inv  = emp.name.replace(/'/g, "\\'");
      actionCell = `
        <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap">
          <button type="button" class="btn btn-sm btn-success"
            onclick="admin_accept_timbratura(${t.id},'${esc_inv}','${wid}')">✓ Accetta</button>
          <button type="button" class="btn btn-sm btn-warning"
            onclick="_adm_show_recorr(${t.id},'${esc_inv}','${wid}',${eff_s ?? 'null'},${eff_e ?? 'null'},'${inv_type}',${eff_s2 ?? 'null'},${eff_e2 ?? 'null'})">✏️ Correggi</button>
        </div>`;
    }

    return `<tr>
      <td><strong>${day.day_name}</strong><br><span style="color:var(--text-dim);font-size:11px">${fmtDate(day.date)}</span></td>
      <td style="white-space:nowrap">${hasShift
        ? `${fmt_time(day.proposed_start)}–${fmt_time(day.proposed_end)} <span style="color:var(--text-dim)">${fmt_hm(day.proposed_hours)}</span>`
        : (isWorkDayEmp && per_day_emp
            ? `<span style="color:var(--text-dim)">${fmt_hm(per_day_emp)} <span style="font-size:11px">(contr.)</span></span>`
            : `<span style="color:var(--text-dim)">0h</span>`)}</td>
      <td>${declCell}</td>
      <td>${deltaCell}</td>
      <td${t ? ` id="adm-act-${t.id}"` : ''}>${actionCell}</td>
    </tr>`;
  }).join('');

  return `
    <div style="margin-bottom:14px;border:1px solid var(--border);border-radius:6px;overflow:hidden"
         id="admc-emp-${wid}-${emp.employee_id}">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;
                  padding:8px 12px;background:rgba(0,0,0,.15);cursor:pointer"
           onclick="_adm_toggle_emp('${wid}',${emp.employee_id})">
        <div>
          <strong>${emp.name}</strong>
          <span style="margin-left:10px;color:var(--text-dim);font-size:13px">${summary}</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          ${statusBadge}
          <span id="admc-emp-chev-${wid}-${emp.employee_id}" style="color:var(--text-dim)">▼</span>
        </div>
      </div>
      <div id="admc-emp-detail-${wid}-${emp.employee_id}"
           style="display:none;padding:10px 12px">
        <table style="width:100%">
          <tr><th>Giorno</th><th>Proposto</th><th>Effettivo</th><th>Δ</th><th>Azione</th></tr>
          ${dayRows}
        </table>
      </div>
    </div>`;
}

function _adm_toggle_emp(wid, emp_id) {
  const det  = document.getElementById(`admc-emp-detail-${wid}-${emp_id}`);
  const chev = document.getElementById(`admc-emp-chev-${wid}-${emp_id}`);
  if (!det) return;
  const open = det.style.display === 'none';
  det.style.display = open ? 'block' : 'none';
  if (chev) chev.textContent = open ? '▲' : '▼';
}

function _adm_show_recorr(id, name, wid, cur_s, cur_e, cur_type, cur_s2, cur_e2) {
  const cell = document.getElementById(`adm-act-${id}`);
  if (!cell) return;
  cell.dataset.orig = cell.innerHTML;
  const esc  = name.replace(/'/g, "\\'");
  const typ  = cur_type || 'lavoro';
  const sv2  = fmt_time_input(cur_s2 ?? null);
  const ev2  = fmt_time_input(cur_e2 ?? null);
  const rtid = `adm-type-${id}`;
  const rtwid = `adm-tw-${id}`;
  cell.innerHTML = `
    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
      <select id="${rtid}" onchange="_adm_type_ch('${rtid}','${rtwid}')"
        style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text);font-size:12px">
        <option value="lavoro"     ${typ==='lavoro'     ? 'selected' : ''}>🕐 Orario</option>
        <option value="spezzato"   ${typ==='spezzato'   ? 'selected' : ''}>⏰ Spezzato</option>
        <option value="ferie"      ${typ==='ferie'      ? 'selected' : ''}>🏖 Ferie</option>
        <option value="malattia"   ${typ==='malattia'   ? 'selected' : ''}>🤒 Malattia</option>
        <option value="bar_chiuso" ${typ==='bar_chiuso' ? 'selected' : ''}>🚫 Bar chiuso</option>
        <option value="riposo"     ${typ==='riposo'     ? 'selected' : ''}>😴 Riposo</option>
      </select>
      <span id="${rtwid}" style="display:${(typ==='lavoro'||typ==='spezzato') ? 'flex' : 'none'};gap:4px;align-items:center;flex-wrap:wrap">
        <input type="time" id="adm-s-${id}" value="${fmt_time_input(cur_s)}"
          style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text);font-size:12px;width:90px">
        <span>–</span>
        <input type="time" id="adm-e-${id}" value="${fmt_time_input(cur_e)}"
          style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text);font-size:12px;width:90px">
        <span id="${rtwid}-2" style="display:${typ==='spezzato' ? 'flex' : 'none'};gap:4px;align-items:center">
          <span style="color:var(--text-dim);font-size:12px">+</span>
          <input type="time" id="adm-s2-${id}" value="${sv2}" style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text);font-size:12px;width:90px">
          <span>–</span>
          <input type="time" id="adm-e2-${id}" value="${ev2}" style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text);font-size:12px;width:90px">
        </span>
      </span>
      <input type="text" id="adm-note-${id}" placeholder="Nota (opzionale)"
        style="padding:3px 5px;border:1px solid var(--border);border-radius:4px;background:var(--surface);color:var(--text);font-size:12px;width:110px">
      <button type="button" class="btn btn-sm btn-warning"
        onclick="admin_correct_timbratura(${id},'${esc}','${wid}')">Salva</button>
      <button type="button" class="btn btn-sm btn-ghost"
        onclick="_adm_hide_recorr(${id})">✕</button>
    </div>`;
}

function _adm_type_ch(tid, wid) {
  const val   = document.getElementById(tid)?.value;
  const wrap  = document.getElementById(wid);
  const wrap2 = document.getElementById(wid + '-2');
  if (wrap)  wrap.style.display  = (val === 'lavoro' || val === 'spezzato') ? 'flex' : 'none';
  if (wrap2) wrap2.style.display = val === 'spezzato' ? 'flex' : 'none';
}

function _adm_hide_recorr(id) {
  const cell = document.getElementById(`adm-act-${id}`);
  if (cell && cell.dataset.orig) cell.innerHTML = cell.dataset.orig;
}

function _adm_save_open_emps(wid) {
  return [...document.querySelectorAll(`[id^="admc-emp-detail-${wid}-"]`)]
    .filter(el => el.style.display !== 'none')
    .map(el => el.id.replace(`admc-emp-detail-${wid}-`, ''));
}

function _adm_restore_open_emps(wid, openEmps) {
  openEmps.forEach(empId => {
    const det  = document.getElementById(`admc-emp-detail-${wid}-${empId}`);
    const chev = document.getElementById(`admc-emp-chev-${wid}-${empId}`);
    if (det)  det.style.display = 'block';
    if (chev) chev.textContent  = '▲';
  });
}

async function admin_accept_timbratura(id, name, wid) {
  try {
    const run = _adm_cons_runs.find(r => String(r.run_id ?? ('v-' + r.week_start)) === String(wid)) || null;
    const open = _adm_save_open_emps(wid);
    await PATCH(`consuntivo.php?id=${id}`, { status: 'approvato' });
    alert_show(`${name}: timbratura approvata`);
    await _adm_load_week(run, false);
    _adm_restore_open_emps(wid, open);
  } catch(e) { alert_show(e.message, 'error'); }
}

async function admin_correct_timbratura(id, name, wid) {
  const type_inp = document.getElementById(`adm-type-${id}`)?.value || 'lavoro';
  const note_inp = document.getElementById(`adm-note-${id}`)?.value?.trim() || null;
  try {
    const run  = _adm_cons_runs.find(r => String(r.run_id ?? ('v-' + r.week_start)) === String(wid)) || null;
    const open = _adm_save_open_emps(wid);
    if (type_inp === 'spezzato') {
      const s_inp  = document.getElementById(`adm-s-${id}`)?.value;
      const e_inp  = document.getElementById(`adm-e-${id}`)?.value;
      const s2_inp = document.getElementById(`adm-s2-${id}`)?.value;
      const e2_inp = document.getElementById(`adm-e2-${id}`)?.value;
      if (!s_inp || !e_inp || !s2_inp || !e2_inp) { alert_show('Inserisci entrambi gli orari per turno spezzato', 'error'); return; }
      const a_s = parse_time(s_inp), a_e = parse_time(e_inp);
      const a_s2 = parse_time(s2_inp), a_e2 = parse_time(e2_inp);
      if (a_e <= a_s) { alert_show('Il primo orario di fine deve essere dopo l\'inizio', 'error'); return; }
      if (a_e2 <= a_s2) { alert_show('Il secondo orario di fine deve essere dopo l\'inizio', 'error'); return; }
      await PATCH(`consuntivo.php?id=${id}`, { status: 'corretto', type: 'spezzato', admin_start: a_s, admin_end: a_e, admin_start2: a_s2, admin_end2: a_e2, note_admin: note_inp });
    } else if (type_inp !== 'lavoro') {
      await PATCH(`consuntivo.php?id=${id}`, { status: 'corretto', type: type_inp, note_admin: note_inp });
    } else {
      const s_inp = document.getElementById(`adm-s-${id}`)?.value;
      const e_inp = document.getElementById(`adm-e-${id}`)?.value;
      if (!s_inp || !e_inp) { alert_show('Inserisci orario inizio e fine corretti', 'error'); return; }
      const a_s = parse_time(s_inp), a_e = parse_time(e_inp);
      if (a_e <= a_s) { alert_show('L\'orario di fine deve essere dopo l\'inizio', 'error'); return; }
      await PATCH(`consuntivo.php?id=${id}`, { status: 'corretto', type: 'lavoro', admin_start: a_s, admin_end: a_e, note_admin: note_inp });
    }
    alert_show(`${name}: timbratura corretta`);
    await _adm_load_week(run, false);
    _adm_restore_open_emps(wid, open);
  } catch(e) { alert_show(e.message, 'error'); }
}

// ── Admin Archivio ─────────────────────────────────────────────────────────────

async function render_admin_archive() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento archivio…</div>';

  const data = await GET('archivio_admin.php').catch(e => {
    c.innerHTML = `<div class="empty-msg">${e.message}</div>`; return null;
  });
  if (!data) return;

  const { runs, stats } = data;

  if (!runs.length) {
    c.innerHTML = '<div class="empty-msg">Nessuna settimana passata nell\'archivio.</div>';
    return;
  }

  // ── Stats grid ──────────────────────────────────────────────────────────────
  const deltaLabel = stats.total_delta_h != null
    ? `<span class="${stats.total_delta_h > 0 ? 'delta-pos' : stats.total_delta_h < 0 ? 'delta-neg' : ''}">${fmt_delta_hm(stats.total_delta_h)}</span>`
    : '—';

  const statsGrid = `
    <div class="stats-grid" style="margin-bottom:24px">
      <div class="stat-card">
        <div class="stat-label">Settimane archiviate</div>
        <div class="stat-value">${stats.total_weeks}</div>
        <div class="stat-sub">${stats.weeks_closed} chiuse · ${stats.weeks_partial} parziali</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Ore teoriche totali</div>
        <div class="stat-value" style="font-size:22px">${fmt_hm(stats.total_proposed_h)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Ore effettive totali</div>
        <div class="stat-value" style="font-size:22px">${stats.total_actual_h != null ? fmt_hm(stats.total_actual_h) : '—'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Saldo cumulativo</div>
        <div class="stat-value" style="font-size:22px">${deltaLabel}</div>
        <div class="stat-sub">
          <span class="delta-pos">▲ ${stats.weeks_plus}</span> ·
          <span class="delta-neg">▼ ${stats.weeks_minus}</span> ·
          <span style="color:var(--text-dim)">= ${stats.weeks_balanced}</span>
        </div>
      </div>
    </div>`;

  // ── Weekly cards ─────────────────────────────────────────────────────────────
  const cards = runs.map(run => {
    const del = run.delta_hours;

    const badge = run.all_closed
      ? '<span class="badge badge-success">✓ Chiusa</span>'
      : (run.run_pending > 0
          ? `<span class="badge badge-warning">${run.run_pending} da approvare</span>`
          : `<span class="badge badge-storico">${run.run_missing} mancanti</span>`);

    const summary = run.total_actual_hours != null
      ? `${fmt_hm(run.total_actual_hours)} / ${fmt_hm(run.total_proposed_hours)} &nbsp;<span class="${del > 0.009 ? 'delta-pos' : del < -0.009 ? 'delta-neg' : ''}">${fmt_delta_hm(del)}</span>`
      : `${fmt_hm(run.total_proposed_hours)} teoriche · ${run.employees_count} dip.`;

    const empRows = run.employees.map(emp => {
      const ede = emp.delta_hours;

      const empStatus = emp.all_approved
        ? '<span class="badge badge-success">✓</span>'
        : (emp.pending_count > 0
            ? `<span class="badge badge-warning">${emp.pending_count} att.</span>`
            : `<span class="badge badge-storico">${emp.missing_count} manc.</span>`);

      const delaCell = emp.total_actual_hours != null
        ? `<span class="${ede > 0.009 ? 'delta-pos' : ede < -0.009 ? 'delta-neg' : ''}">${fmt_delta_hm(ede)}</span>`
        : '—';

      return `<tr>
        <td><strong>${emp.name}</strong></td>
        <td>${fmt_hm(emp.total_proposed_hours)}</td>
        <td>${emp.total_actual_hours != null ? fmt_hm(emp.total_actual_hours) : '—'}</td>
        <td>${delaCell}</td>
        <td>${empStatus}</td>
      </tr>`;
    }).join('');

    return `
      <div class="run-card" style="margin-bottom:10px" id="adma-card-${run.run_id}">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;cursor:pointer"
             onclick="_adma_toggle(${run.run_id})">
          <div>
            <strong>📅 ${run.week_start} → ${run.week_end}</strong>
            <span style="margin-left:12px;color:var(--text-dim);font-size:13px">${summary}</span>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            ${badge}
            <span id="adma-chev-${run.run_id}" style="color:var(--text-dim);font-size:18px">▼</span>
          </div>
        </div>
        <div id="adma-detail-${run.run_id}" style="display:none;margin-top:12px">
          <table style="width:100%">
            <tr><th>Dipendente</th><th>Teoriche</th><th>Effettive</th><th>Δ ore</th><th>Stato</th></tr>
            ${empRows}
          </table>
        </div>
      </div>`;
  }).join('');

  c.innerHTML = statsGrid + cards;
}

function _adma_toggle(run_id) {
  const det  = document.getElementById(`adma-detail-${run_id}`);
  const chev = document.getElementById(`adma-chev-${run_id}`);
  if (!det) return;
  const open = det.style.display === 'none';
  det.style.display = open ? 'block' : 'none';
  if (chev) chev.textContent = open ? '▲' : '▼';
}

// ── Feature Flags Panel ────────────────────────────────────────────────────────

const _FF_DEFS = {
  employee: [
    { key: 'my_schedule', label: 'I miei turni',  desc: 'Visualizzazione turni correnti e futuri' },
    { key: 'ore',         label: 'Le mie ore',     desc: 'Consuntivo ore e archivio storico' },
    { key: 'my_requests', label: 'Richieste',      desc: 'Invio richieste (ferie, cambi turno...)' },
  ],
  admin: [
    { key: 'dashboard',        label: 'Dashboard',         desc: 'Panoramica generale e statistiche' },
    { key: 'employees',        label: 'Dipendenti',         desc: 'Anagrafica, account e inviti' },
    { key: 'coverage',         label: 'Zone di Copertura',  desc: 'Configurazione zone e orari' },
    { key: 'runs',             label: 'Turni & Schedule',   desc: 'Generazione schedule settimanali' },
    { key: 'hour_bank',        label: 'Banca Ore',          desc: 'Saldo ore e straordinari' },
    { key: 'admin_requests',   label: 'Richieste',          desc: 'Approvazione richieste dipendenti' },
    { key: 'admin_consuntivo', label: 'Ore & Timbrature',   desc: 'Gestione presenze settimanali' },
    { key: 'admin_archive',    label: 'Archivio storico',   desc: 'Consultazione dati passati' },
    { key: 'feature_flags',    label: 'Accessi & Ruoli',    desc: 'Gestione funzionalità per ruolo' },
  ],
};

async function _barconfig_save_activation() {
  const val = document.getElementById('barconfig-activation-date')?.value;
  if (!val) return;
  try {
    await PUT('barconfig.php', { key: 'activation_date', value: val });
    alert_show('Data di attivazione salvata: ' + val);
  } catch(e) { alert_show(e.message, 'error'); }
}

async function render_feature_flags() {
  const c = document.getElementById('content');
  c.innerHTML = '<div class="loading-msg">Caricamento…</div>';

  const [all, cfg] = await Promise.all([
    GET('feature_flags.php?all=1').catch(e => null),
    GET('barconfig.php').catch(() => ({})),
  ]);
  if (!all) { c.innerHTML = '<div class="empty-msg">Errore caricamento</div>'; return; }

  let activeRole = 'employee';

  function row_html(role) {
    const defs  = _FF_DEFS[role] || [];
    const flags = all[role] || {};
    return defs.map(f => {
      const on = flags[f.key] !== false;
      return `
        <div class="ff-row">
          <div>
            <div class="ff-row-label">${f.label}</div>
            <div class="ff-row-desc">${f.desc}</div>
          </div>
          <label class="toggle">
            <input type="checkbox" ${on ? 'checked' : ''}
                   onchange="_ff_toggle('${f.key}','${role}',this.checked)">
            <span class="toggle-slider"></span>
          </label>
        </div>`;
    }).join('');
  }

  function render() {
    c.innerHTML = `
      <div class="page-header">
        <div class="page-title">🛡 Accessi & Ruoli</div>
        <div class="page-sub">Gestisci le funzionalità disponibili per ogni ruolo</div>
      </div>
      <div style="background:var(--accent-bg);border:1px solid var(--accent-border);
                  border-radius:var(--r-sm);padding:12px 16px;font-size:13px;
                  color:var(--text-muted);margin-bottom:20px">
        ℹ️ Gli utenti <strong style="color:var(--text)">dev</strong> hanno sempre accesso
        a tutte le funzionalità, indipendentemente da queste impostazioni.
      </div>
      <div class="card" style="margin-bottom:20px">
        <div style="padding:16px 20px;border-bottom:1px solid var(--border)">
          <div style="font-weight:600;margin-bottom:4px">⚙️ Impostazioni bar</div>
        </div>
        <div style="padding:16px 20px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <div style="flex:1;min-width:200px">
            <div style="font-weight:500;font-size:14px">Data di attivazione servizio</div>
            <div style="font-size:12px;color:var(--text-dim);margin-top:2px">
              Le timbrature vengono generate ogni settimana a partire da questa data.
            </div>
          </div>
          <input type="date" id="barconfig-activation-date" value="${cfg.activation_date || '2026-03-16'}"
                 style="padding:6px 10px;border:1px solid var(--border);border-radius:4px;
                        background:var(--surface);color:var(--text)">
          <button class="btn btn-primary btn-sm" onclick="_barconfig_save_activation()">Salva</button>
        </div>
      </div>
      <div class="card">
        <div class="card-header" style="padding:0 20px">
          <div class="tabs" style="border:none;margin:0" id="ff-tabs">
            <div class="tab ${activeRole==='employee'?'active':''}" onclick="_ff_role('employee')">👤 Dipendenti</div>
            <div class="tab ${activeRole==='admin'?'active':''}"    onclick="_ff_role('admin')">👑 Admin</div>
          </div>
        </div>
        <div id="ff-body">${row_html(activeRole)}</div>
      </div>`;
  }

  window._ff_role = role => {
    activeRole = role;
    render();
  };

  window._ff_toggle = async (feature, role, enabled) => {
    try {
      await PUT('feature_flags.php', { feature, role, enabled });
      if (!all[role]) all[role] = {};
      all[role][feature] = enabled;
      // Refresh local FEATURES if toggling own role
      if (role === USER?.role) await load_features();
      alert_show(`${_FF_DEFS[role]?.find(f=>f.key===feature)?.label || feature}: ${enabled ? 'abilitato' : 'disabilitato'}`);
    } catch(e) {
      alert_show(e.message, 'error');
      render(); // revert UI
    }
  };

  render();
}

async function load_days() {
  if (DAYS.length) return;
  DAYS = await GET('days.php');
}

// ── Init ──────────────────────────────────────────────────────────────────────

document.getElementById('login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const username = document.getElementById('login-username').value;
  const password = document.getElementById('login-password').value;
  try {
    await login(username, password);
    show_app();
  } catch(err) {
    document.getElementById('login-error').textContent = err.message;
  }
});

document.getElementById('logout-btn')?.addEventListener('click', logout);

// Check existing token via /me (works for all roles)
if (TOKEN) {
  GET('me.php')
    .then(me => {
      USER = { username: me.username, role: me.role, employee_id: me.employee_id ?? null };
      localStorage.setItem('bs_user', JSON.stringify(USER));
      show_app();
      // Restore impersonation banner if admin was impersonating before reload
      if (localStorage.getItem('bs_admin_token')) {
        const adminUser = JSON.parse(localStorage.getItem('bs_admin_user') || 'null');
        _render_impersonation_banner(me.username);
      }
    })
    .catch(() => { TOKEN = ''; localStorage.removeItem('bs_token'); show_login(); });
} else {
  show_login();
}
