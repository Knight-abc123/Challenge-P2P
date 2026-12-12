const APP_VERSION = 'v2.0-p2p';
const systemDarkMQ = window.matchMedia('(prefers-color-scheme: dark)');

const THEME_BG_COLORS = {
  light: { standard: '#f4f4f6', high: '#ffffff', soft: '#ecebe7' },
  dark: { standard: '#09090b', high: '#000000', soft: '#18181b' }
};

function resolveEffectiveTheme() {
  const pref = localStorage.getItem('themePref') || 'auto';
  if (pref === 'light' || pref === 'dark') return pref;
  return systemDarkMQ.matches ? 'dark' : 'light';
}
function getThemePref() { return localStorage.getItem('themePref') || 'auto'; }
function getContrastPref() {
  const c = localStorage.getItem('contrastPref') || 'standard';
  return ['standard', 'high', 'soft'].includes(c) ? c : 'standard';
}
function getDisableAnimations() { return localStorage.getItem('disableAnimations') === '1'; }
function isAnimationsDisabled() { return getDisableAnimations() || matchMedia('(prefers-reduced-motion: reduce)').matches; }

function syncSystemBars(effTheme, contrast, overrideBg) {
  const theme = effTheme === 'dark' ? 'dark' : 'light';
  const c = ['standard', 'high', 'soft'].includes(contrast) ? contrast : 'standard';
  const bg = overrideBg || (THEME_BG_COLORS[theme] && THEME_BG_COLORS[theme][c]) || '#09090b';
  document.documentElement.style.backgroundColor = bg;
  if (document.body) document.body.style.backgroundColor = bg;

  const ensureMeta = (name, val) => {
    if (!document.head) return;
    let m = document.head.querySelector(`meta[name="${name}"]`);
    if (!m) { m = document.createElement('meta'); m.setAttribute('name', name); document.head.appendChild(m); }
    if (m.getAttribute('content') !== val) m.setAttribute('content', val);
  };
  ensureMeta('theme-color', bg);
  ensureMeta('color-scheme', theme);
  ensureMeta('apple-mobile-web-app-capable', 'yes');
  ensureMeta('apple-mobile-web-app-status-bar-style', theme === 'dark' ? 'black-translucent' : 'default');

  try {
    const ab = window.AndroidBridge;
    if (ab && typeof ab.setSystemBarsColor === 'function') ab.setSystemBarsColor(bg, theme === 'dark');
  } catch {}
}

function getMaterialYouPref() { return localStorage.getItem('materialYouPref') === '1'; }
function syncMaterialYouIcon(val) {
  try { if (window.AndroidBridge?.setMaterialYouEnabled) window.AndroidBridge.setMaterialYouEnabled(Boolean(val)); } catch {}
}
function setMaterialYouPref(enabled) {
  localStorage.setItem('materialYouPref', enabled ? '1' : '0');
  applyTheme();
  syncMaterialYouIcon(enabled);
}
function applyMaterialYouColors() {
  if (!getMaterialYouPref()) {
    document.documentElement.removeAttribute('data-material-you');
    ['--accent', '--accent-hover', '--bg', '--surface', '--surface-2', '--border'].forEach(p => document.documentElement.style.removeProperty(p));
    return null;
  }
  if (window.AndroidBridge?.getMaterialYouColors) {
    try {
      const c = JSON.parse(window.AndroidBridge.getMaterialYouColors(resolveEffectiveTheme() === 'dark'));
      if (c && c.accent && c.bg) {
        document.documentElement.setAttribute('data-material-you', '1');
        document.documentElement.style.setProperty('--accent', c.accent);
        document.documentElement.style.setProperty('--accent-hover', c.accentHover || c.accent);
        document.documentElement.style.setProperty('--bg', c.bg);
        document.documentElement.style.setProperty('--surface', c.surface);
        document.documentElement.style.setProperty('--surface-2', c.surface2);
        document.documentElement.style.setProperty('--border', c.border);
        return c.bg;
      }
    } catch {}
  }
  return null;
}

function applyTheme() {
  const effTheme = resolveEffectiveTheme();
  const contrast = getContrastPref();
  document.documentElement.setAttribute('data-theme', effTheme);
  document.documentElement.setAttribute('data-contrast', contrast);
  document.documentElement.setAttribute('data-no-anim', getDisableAnimations() ? '1' : '0');
  syncSystemBars(effTheme, contrast, applyMaterialYouColors());
}

function setThemePref(pref) { localStorage.setItem('themePref', ['auto', 'light', 'dark'].includes(pref) ? pref : 'auto'); applyTheme(); }
function setContrastPref(pref) { localStorage.setItem('contrastPref', ['standard', 'high', 'soft'].includes(pref) ? pref : 'standard'); applyTheme(); updateFooterContrastLabel(); }
function setDisableAnimations(disabled) { localStorage.setItem('disableAnimations', disabled ? '1' : '0'); applyTheme(); }
function updateFooterContrastLabel() {
  const lbl = document.getElementById('footerContrastLabel');
  if (lbl) lbl.textContent = { standard: 'Standard', high: 'High', soft: 'Soft' }[getContrastPref()] || 'Standard';
}

applyTheme();
document.addEventListener('DOMContentLoaded', () => {
  syncSystemBars(resolveEffectiveTheme(), getContrastPref(), applyMaterialYouColors());
  syncMaterialYouIcon(getMaterialYouPref());
});
if ((navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) || (navigator.deviceMemory && navigator.deviceMemory <= 4)) {
  document.documentElement.classList.add('low-end');
}
systemDarkMQ.addEventListener('change', () => { if (getThemePref() === 'auto') applyTheme(); });

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function downloadFile(filename, contentStr, mimeType = 'application/json') {
  if ((window.AndroidBridge || window.DesktopBridge) && typeof (window.AndroidBridge || window.DesktopBridge).saveDownload === 'function') {
    const bytes = new TextEncoder().encode(String(contentStr));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin);
    return (window.AndroidBridge || window.DesktopBridge).saveDownload(filename, mimeType, b64);
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contentStr], { type: mimeType }));
  a.download = filename;
  a.click();
  return true;
}

function getDynamicFontSize(text, mode = 'card') {
  const len = String(text || '').trim().length;
  if (mode === 'card') return len <= 14 ? '1.08rem' : len <= 28 ? '0.96rem' : len <= 48 ? '0.86rem' : '0.78rem';
  if (mode === 'question') return len <= 36 ? 'clamp(1.45rem, 3.8vw, 2.35rem)' : len <= 80 ? 'clamp(1.2rem, 2.9vw, 1.8rem)' : len <= 140 ? 'clamp(1.02rem, 2.3vw, 1.4rem)' : 'clamp(0.92rem, 1.9vw, 1.15rem)';
  if (mode === 'choice') return len <= 22 ? '1.05rem' : len <= 50 ? '0.94rem' : len <= 90 ? '0.84rem' : '0.76rem';
  if (mode === 'input') return len <= 40 ? '0.96rem' : len <= 90 ? '0.88rem' : '0.8rem';
  return '1rem';
}

function attachDynamicInputSizing(inputEl) {
  if (!inputEl) return;
  const update = () => { inputEl.style.fontSize = getDynamicFontSize(inputEl.value, 'input'); };
  inputEl.addEventListener('input', update);
  update();
}

function showToast(msg, isError = false) {
  let el = document.getElementById('appToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'appToast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.toggle('is-error', Boolean(isError));
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), isError ? 3600 : 2200);
}

window.addEventListener('error', e => {
  if (e && e.message) showToast('Error: ' + e.message, true);
});

const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_SVG = `<svg viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

function initPasswordToggles(root = document) {
  root.querySelectorAll('input[type="password"]').forEach(inp => {
    if (inp.dataset.pwEnhanced === '1') return;
    inp.dataset.pwEnhanced = '1';
    const wrap = document.createElement('div');
    wrap.className = 'pw-wrap';
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye-btn';
    btn.innerHTML = EYE_OPEN_SVG;
    wrap.appendChild(btn);
    btn.addEventListener('click', () => {
      const showing = inp.type === 'text';
      inp.type = showing ? 'password' : 'text';
      btn.innerHTML = showing ? EYE_OPEN_SVG : EYE_OFF_SVG;
    });
  });
}
document.addEventListener('DOMContentLoaded', () => initPasswordToggles());
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
    document.querySelectorAll('.card-dropdown.open, .custom-select-menu.open, .notif-dropdown.open').forEach(d => d.classList.remove('open'));
    document.querySelectorAll('.custom-select.open').forEach(s => s.classList.remove('open'));
  }
});

function authHeaders(extra = {}) { return extra; }
function syncPreferencesToServer() {}

function requireP2PProfile(expectedRole) {
  const p = window.ChallengeP2P.getProfile();
  if (!p.displayName) { location.replace('/auth?choose=1'); return null; }
  if (expectedRole && p.role !== expectedRole) window.ChallengeP2P.setRole(expectedRole);
  return p;
}
async function requireTeacherAuth() { return requireP2PProfile('teacher'); }
async function fetchAuthState() { return { user: window.ChallengeP2P.getProfile() }; }

// Automatically keep live Auto-Pilot running on any non-host teacher page if a session is live
document.addEventListener('DOMContentLoaded', () => {
  const path = location.pathname;
  if (!path.startsWith('/host') && !path.startsWith('/challenges') && window.ChallengeP2P) {
    const p = window.ChallengeP2P.getProfile();
    if (p && p.role === 'teacher' && window.ChallengeP2P.Store.getHostSnapshot()) {
      window.ChallengeP2P.startTeacherDaemon();
    }
  }
});

function moveGlideIndicator(navEl, activeSelector = '.nav-pill.active') {
  if (!navEl) return;
  requestAnimationFrame(() => {
    const active = navEl.querySelector(activeSelector);
    let ind = navEl.querySelector('.nav-glide-indicator');
    if (!active || active.offsetWidth === 0) { if (ind) ind.style.opacity = '0'; return; }
    if (!ind) {
      ind = document.createElement('span');
      ind.className = 'nav-glide-indicator';
      ind.setAttribute('aria-hidden', 'true');
      navEl.prepend(ind);
      navEl.classList.add('has-glide');
      ind.style.transition = 'none';
      ind.style.width = active.offsetWidth + 'px';
      ind.style.height = active.offsetHeight + 'px';
      ind.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
      void ind.offsetWidth;
      ind.style.transition = '';
    } else {
      ind.style.opacity = '1';
      ind.style.width = active.offsetWidth + 'px';
      ind.style.height = active.offsetHeight + 'px';
      ind.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
    }
  });
}

function initCustomSelect(selectEl, options = {}) {
  if (!selectEl) return null;
  if (selectEl._syncCustomSelect) { selectEl._syncCustomSelect(); return selectEl._syncCustomSelect; }
  const isBox = Boolean(options.isBox || selectEl.classList.contains('input-box'));
  const isCompact = Boolean(options.compact);

  const wrap = document.createElement('div');
  wrap.className = 'custom-select' + (isCompact ? ' is-compact' : '');
  selectEl.parentNode.insertBefore(wrap, selectEl);
  selectEl.style.display = 'none';
  wrap.appendChild(selectEl);

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'custom-select-trigger' + (isBox ? ' is-box' : '') + (isCompact ? ' is-compact' : '');
  trigger.innerHTML = `<span class="custom-select-label"></span><svg class="custom-select-arrow" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
  wrap.appendChild(trigger);

  const menu = document.createElement('div');
  menu.className = 'custom-select-menu';
  document.body.appendChild(menu);

  const closeMenu = () => { wrap.classList.remove('open'); menu.classList.remove('open'); };
  const positionMenu = () => {
    const r = trigger.getBoundingClientRect();
    menu.style.minWidth = Math.max(r.width, isCompact ? 150 : r.width) + 'px';
    menu.style.maxWidth = Math.max(r.width, Math.min(340, window.innerWidth - 24)) + 'px';
    const spaceBelow = window.innerHeight - r.bottom - 12;
    const estH = Math.min(260, menu.scrollHeight || 180);
    if (spaceBelow < estH && r.top > estH + 12) {
      menu.style.top = (r.top - estH - 6) + 'px';
      menu.style.transformOrigin = 'bottom center';
    } else {
      menu.style.top = (r.bottom + 6) + 'px';
      menu.style.transformOrigin = 'top center';
    }
    menu.style.left = Math.max(12, Math.min(r.left, window.innerWidth - Math.max(r.width, menu.offsetWidth) - 12)) + 'px';
  };

  const sync = () => {
    const opts = Array.from(selectEl.options);
    let sel = opts.find(o => o.value === selectEl.value && !o.disabled);
    if (!sel) { sel = opts.find(o => !o.disabled) || opts[0]; if (sel && selectEl.value !== sel.value) selectEl.value = sel.value; }
    trigger.querySelector('.custom-select-label').textContent = sel ? sel.textContent : '';
    trigger.disabled = Boolean(selectEl.disabled);
    if (isCompact) trigger.classList.toggle('is-dm', Boolean(selectEl.value));
    menu.innerHTML = opts.map(o =>
      `<button type="button" class="custom-select-option ${o.value === selectEl.value && !o.disabled ? 'selected ' : ''}${o.disabled ? 'is-disabled' : ''}" data-val="${escapeHtml(o.value)}"${o.disabled ? ' disabled' : ''}><span>${escapeHtml(o.textContent)}</span>${o.value === selectEl.value && !o.disabled ? '<span>&#10003;</span>' : ''}</button>`
    ).join('');
    menu.querySelectorAll('.custom-select-option').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (btn.disabled) return;
        selectEl.value = btn.dataset.val; closeMenu(); sync();
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  };

  trigger.addEventListener('click', e => {
    e.stopPropagation();
    if (selectEl.disabled) return;
    const wasOpen = wrap.classList.contains('open');
    document.querySelectorAll('.custom-select.open, .custom-select-menu.open').forEach(x => x.classList.remove('open'));
    if (!wasOpen) { sync(); positionMenu(); wrap.classList.add('open'); menu.classList.add('open'); }
  });
  document.addEventListener('click', e => { if (!wrap.contains(e.target) && !menu.contains(e.target)) closeMenu(); });
  window.addEventListener('resize', () => { if (wrap.classList.contains('open')) positionMenu(); });
  window.addEventListener('scroll', () => { if (wrap.classList.contains('open')) closeMenu(); }, { passive: true });
  selectEl.addEventListener('change', sync);
  selectEl._syncCustomSelect = sync;
  sync();
  return sync;
}

function getDisplayScale() {
  let s = parseFloat(localStorage.getItem('uiScale') || '1');
  return (Number.isNaN(s) || s < 0.7 || s > 1.5) ? 1 : s;
}
function applyDisplayScale(scale, notify = false) {
  document.documentElement.style.setProperty('--ui-scale', scale.toFixed(2));
  document.documentElement.setAttribute('data-high-scale', scale >= 1.25 ? '1' : '0');
  const accVal = document.getElementById('accScaleValue');
  if (accVal) accVal.textContent = `${Math.round(scale * 100)}%`;
  [document.getElementById('scaleMinusBtn'), document.getElementById('accScaleMinusBtn')].forEach(b => { if (b) b.disabled = scale <= 0.7; });
  [document.getElementById('scalePlusBtn'), document.getElementById('accScalePlusBtn')].forEach(b => { if (b) b.disabled = scale >= 1.5; });
  document.querySelectorAll('.nav-pills, .segmented-pills').forEach(el => moveGlideIndicator(el));
  if (notify) showToast(`Display size: ${Math.round(scale * 100)}%`);
}
function adjustDisplayScale(delta) {
  let scale = Math.max(0.7, Math.min(1.5, +(getDisplayScale() + delta).toFixed(2)));
  localStorage.setItem('uiScale', scale);
  applyDisplayScale(scale, true);
  return scale;
}
window.adjustDisplayScale = adjustDisplayScale;

function isRunningAsApp() {
  try {
    if (window.AndroidBridge || window.DesktopBridge) return true;
    if (window.navigator?.standalone) return true;
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  } catch {}
  return false;
}

function initDisplayControls(onViewChange) {
  applyDisplayScale(getDisplayScale(), false);
  const minusBtn = document.getElementById('scaleMinusBtn');
  const plusBtn = document.getElementById('scalePlusBtn');
  const gridBtn = document.getElementById('viewGridBtn');
  const menuBtn = document.getElementById('viewMenuBtn');
  const contrastBtn = document.getElementById('footerContrastBtn');

  if (minusBtn) minusBtn.addEventListener('click', e => { e.preventDefault(); adjustDisplayScale(-0.1); });
  if (plusBtn) plusBtn.addEventListener('click', e => { e.preventDefault(); adjustDisplayScale(0.1); });
  if (contrastBtn) {
    updateFooterContrastLabel();
    contrastBtn.addEventListener('click', () => {
      const order = ['standard', 'high', 'soft'], names = { standard: 'Standard', high: 'High Contrast', soft: 'Soft Contrast' };
      const next = order[(order.indexOf(getContrastPref()) + 1) % order.length];
      setContrastPref(next);
      showToast(`Contrast: ${names[next]}`);
    });
  }

  let viewMode = localStorage.getItem('viewMode') || 'grid';
  function applyViewMode(mode) {
    viewMode = mode;
    localStorage.setItem('viewMode', mode);
    if (gridBtn) gridBtn.classList.toggle('active', mode === 'grid');
    if (menuBtn) menuBtn.classList.toggle('active', mode === 'menu');
    if (typeof onViewChange === 'function') onViewChange(mode);
  }
  if (gridBtn) gridBtn.addEventListener('click', () => applyViewMode('grid'));
  if (menuBtn) menuBtn.addEventListener('click', () => applyViewMode('menu'));
  applyViewMode(viewMode);

  const fl = document.querySelector('.footer-left-links');
  if (fl) {
    const existing = fl.querySelector('a[href="/install"]');
    if (isRunningAsApp()) {
      if (existing) existing.remove();
    } else if (!existing) {
      const inst = document.createElement('a');
      inst.className = 'footer-link';
      inst.href = '/install';
      inst.textContent = 'Install App';
      fl.appendChild(inst);
    }
  }

  const f = document.querySelector('.site-footer'), c = document.querySelector('.footer-controls');
  if (f && c && !document.getElementById('footerMinBtn')) {
    const b = document.createElement('button');
    b.id = 'footerMinBtn'; b.type = 'button'; b.className = 'ctrl-btn';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" fill="none" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg>';
    const d = document.createElement('span');
    d.className = 'footer-divider'; d.setAttribute('aria-hidden', 'true');
    c.prepend(d); c.prepend(b);
    const setMin = m => { f.classList.toggle('minimized', m); b.title = m ? 'Expand footer' : 'Minimize footer'; };
    let min = localStorage.getItem('footerMinimized') === '1';
    const inner = f.querySelector('.footer-inner');
    setMin(min);
    b.onclick = () => {
      min = !min; localStorage.setItem('footerMinimized', min ? '1' : '0');
      if (!inner || isAnimationsDisabled()) { setMin(min); return; }
      inner.style.transition = 'transform 0.13s ease, opacity 0.13s ease';
      inner.style.opacity = '0'; inner.style.transform = 'translate3d(0, 8px, 0) scale(0.97)';
      setTimeout(() => {
        setMin(min); void inner.offsetWidth;
        inner.style.transition = 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease';
        inner.style.opacity = '1'; inner.style.transform = 'translate3d(0, 0, 0) scale(1)';
      }, 130);
    };
  }
}

async function initNotifications(options = {}) {
  const bellBtn = document.getElementById('notifBellBtn');
  const dropdown = document.getElementById('notifDropdown');
  const badge = document.getElementById('notifBadge');
  const listEl = document.getElementById('notifList');
  const clearBtn = document.getElementById('notifClearBtn');
  if (!bellBtn || !dropdown) return null;

  function renderNotifications(items) {
    const list = items || window.ChallengeP2P.Store.getNotifications();
    const inAppOff = localStorage.getItem('inAppNotifsOff') === '1';
    const unread = inAppOff ? 0 : list.filter(n => !n.read).length;
    if (badge) { badge.textContent = unread > 9 ? '9+' : String(unread); badge.classList.toggle('show', unread > 0 && !inAppOff); }
    if (!listEl) return;
    if (list.length === 0) {
      listEl.innerHTML = '<div style="padding:18px 8px;text-align:center;color:var(--text-muted);font-size:0.84rem;">No notifications yet</div>';
      return;
    }
    listEl.innerHTML = list.map(n => `
      <button type="button" class="notif-item ${n.read ? '' : 'unread'}" data-id="${escapeHtml(n.id)}" data-ch="${escapeHtml(n.challengeId || '')}">
        <div class="notif-item-msg">${escapeHtml(n.message)}</div>
        <div class="notif-item-time">${new Date(n.createdAt).toLocaleString()}</div>
      </button>
    `).join('');
    listEl.querySelectorAll('.notif-item').forEach(btn => btn.onclick = () => {
      const all = window.ChallengeP2P.Store.getNotifications();
      const it = all.find(x => x.id === btn.dataset.id);
      if (it) { it.read = true; window.ChallengeP2P.Store.saveNotifications(all); }
      if (options.onNotificationClick) options.onNotificationClick(btn.dataset.ch);
      else if (btn.dataset.ch) location.href = `/results?id=${encodeURIComponent(btn.dataset.ch)}`;
    });
  }
  bellBtn.addEventListener('click', e => { e.stopPropagation(); dropdown.classList.toggle('open'); });
  document.addEventListener('click', e => { if (!dropdown.contains(e.target) && e.target !== bellBtn) dropdown.classList.remove('open'); });
  if (clearBtn) clearBtn.addEventListener('click', () => { window.ChallengeP2P.Store.saveNotifications([]); renderNotifications([]); });
  renderNotifications();
  return { renderNotifications, fetchNotifications: renderNotifications };
}

const NOOR_FACE_SVG = `<svg viewBox="0 0 100 100" style="display:block;width:100%;height:100%;margin:0 auto;" aria-hidden="true"><circle cx="50" cy="50" r="47" fill="var(--surface)" stroke="var(--text)" stroke-width="4.5"/><path d="M50 20 C34 20 27 34 27 50 C27 68 37 77 50 77 C63 77 73 68 73 50 C73 34 66 20 50 20 Z" fill="#ffffff" stroke="#09090b" stroke-width="4"/><circle cx="41" cy="48" r="4" fill="#09090b"/><circle cx="59" cy="48" r="4" fill="#09090b"/><circle cx="42.5" cy="46.5" r="1.3" fill="#ffffff"/><circle cx="60.5" cy="46.5" r="1.3" fill="#ffffff"/><path d="M47 56 Q50 60 53 56" stroke="#09090b" stroke-width="3" stroke-linecap="round" fill="none"/><ellipse cx="36" cy="53" rx="2.8" ry="1.4" fill="#d4d4d8"/><ellipse cx="64" cy="53" rx="2.8" ry="1.4" fill="#d4d4d8"/></svg>`;

function initMascotCompanion() {
  if (document.getElementById('mascotWidget') || !document.body) return;
  const mascotEl = document.createElement('div');
  mascotEl.id = 'mascotWidget'; mascotEl.className = 'mascot-container';
  mascotEl.innerHTML = '<div class="mascot-avatar" id="mascotAvatar" role="button" tabindex="0" aria-label="NOOR-O companion"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M50 15 C28 15 20 32 20 54 C20 74 32 85 50 85 C68 85 80 74 80 54 C80 32 72 15 50 15 Z" fill="#ffffff" stroke="#09090b" stroke-width="5"/><circle cx="38" cy="48" r="5" fill="#09090b"/><circle cx="62" cy="48" r="5" fill="#09090b"/><circle cx="40" cy="46" r="1.5" fill="#ffffff"/><circle cx="64" cy="46" r="1.5" fill="#ffffff"/><path d="M46 58 Q50 63 54 58" stroke="#09090b" stroke-width="4" stroke-linecap="round" fill="none"/><ellipse cx="32" cy="55" rx="3" ry="1.5" fill="#d4d4d8"/><ellipse cx="68" cy="55" rx="3" ry="1.5" fill="#d4d4d8"/></svg></div><div class="mascot-bubble" id="mascotBubble"><span id="mascotText"></span></div>';
  document.body.appendChild(mascotEl);
  const avatar = document.getElementById('mascotAvatar'), bubble = document.getElementById('mascotBubble'), textEl = document.getElementById('mascotText');
  let bubbleTimer = null, hopTimer = null, sessionActive = false, hostMode = false, lastMsg = '', lastMsgAt = 0;
  const seenKeys = new Set(), lastPicked = {};
  const POOLS = {
    lobby: ['Warming up! Stay sharp.', 'Lock in\u2014it\'s almost go time!', 'Ready to climb to #1?'],
    double_anim: ['DOUBLE POINTS! Make it count!', '2x points incoming\u2014focus up!'],
    correct: ['Boom! Spot on!', 'Clean hit! Keep that rolling!', 'Nailed it! Big points!'],
    streak: ['On fire! {streak} in a row!', 'Unstoppable! {streak}-question streak!'],
    wrong: ['Shake it off\u2014next one\'s yours!', 'Keep your head up, lots of game left!'],
    timeout: ['Time flew! Ready up for the next!', 'Catch the next one early!'],
    lb_rise: ['+{delta} pts! Moving up to #{rank}!', 'Climbing the board! +{delta} pts at #{rank}!'],
    lb_podium: ['Top 3 energy! Holding #{rank} (+{delta} pts)!', 'Leading the pack at #{rank}!'],
    lb_dip: ['Dipped to #{rank}\u2014next round is yours!', 'One big answer flips this!'],
    end_great: ['Phenomenal work! Elite accuracy!', 'Masterclass! GG!'],
    end_good: ['Solid effort! Nice job!', 'Good game\u2014keep building on it!'],
    end_try: ['Good try! Review your misses and bounce back!', 'Your comeback starts next game!'],
    tap: ['You\'ve got this!', 'Stay locked in!', 'Fast fingers win rounds!'],
    host_lobby: ['Lobby is open! Ready for a mesh showdown?', 'Waiting for peers to lock in!'],
    host_double: ['DOUBLE POINTS! The leaderboard could flip!'],
    host_bd_perfect: ['100% accuracy! Everyone nailed that one!'],
    host_bd_tough: ['Ooh, tricky question! Only {pct}% got that right!'],
    host_bd_good: ['{pct}% got it right! Let\'s see the standings!'],
    host_lead_change: ['{name} is taking the lead!', 'New leader! {name} jumps to #1!'],
    host_catchup_streak: ['{name} is catching up with a streak of {streak}!'],
    host_streak_leader: ['{name} is unstoppable with a streak of {streak}!'],
    host_close_race: ['Neck and neck! Only {gap} pts between {name} and {name2}!'],
    host_lb_climber: ['Big climb! {name} jumps up to #{rank}!'],
    host_lb_hold: ['{name} holds onto 1st place!'],
    host_podium: ['What a finish! Congrats {name} on #1!'],
    host_tap: ['Great energy in the room!', 'Watch those answer streaks!']
  };
  function pickLine(ev, data) {
    const list = POOLS[ev] || POOLS.tap;
    let idx = Math.floor(Math.random() * list.length);
    if (list.length > 1 && idx === lastPicked[ev]) idx = (idx + 1) % list.length;
    lastPicked[ev] = idx;
    return list[idx].replace(/\{streak\}/g, String(data?.streak || 2)).replace(/\{rank\}/g, String(data?.rank || 1)).replace(/\{delta\}/g, String(data?.delta || 0)).replace(/\{name\}/g, String(data?.name || 'Player')).replace(/\{name2\}/g, String(data?.name2 || 'Player')).replace(/\{gap\}/g, String(data?.gap || 0)).replace(/\{pct\}/g, String(data?.pct || 0));
  }
  function hideBubble() { clearTimeout(bubbleTimer); bubble.classList.remove('show'); }
  function refreshVisibility() { const h = localStorage.getItem('hideMascot') === '1'; mascotEl.classList.toggle('visible', sessionActive && !h); mascotEl.classList.toggle('hidden', !sessionActive || h); if (!sessionActive || h) hideBubble(); }
  function setVisible(show) { sessionActive = Boolean(show); refreshVisibility(); }
  function setHostMode(flag) { hostMode = Boolean(flag); }
  function say(msg, duration = 3800, opts = {}) {
    if (localStorage.getItem('hideMascot') === '1' || (!sessionActive && !opts.forceShow)) return false;
    const clean = String(msg || '').trim(); if (!clean) return false;
    if (opts.key) { if (seenKeys.has(opts.key)) return false; seenKeys.add(opts.key); }
    const now = Date.now(), cd = opts.cooldown !== undefined ? opts.cooldown : 8000;
    if (!opts.force && clean === lastMsg && (now - lastMsgAt) < cd) return false;
    lastMsg = clean; lastMsgAt = now;
    mascotEl.classList.add('visible'); mascotEl.classList.remove('hidden');
    textEl.textContent = clean; bubble.classList.add('show');
    if (!isAnimationsDisabled()) { avatar.classList.remove('is-talking'); void avatar.offsetWidth; avatar.classList.add('is-talking'); clearTimeout(hopTimer); hopTimer = setTimeout(() => avatar.classList.remove('is-talking'), 450); }
    clearTimeout(bubbleTimer); bubbleTimer = setTimeout(() => bubble.classList.remove('show'), duration);
    return true;
  }
  function react(ev, data = {}, duration = 3800) { if (data?.key && seenKeys.has(data.key)) return false; return say(pickLine(ev, data), duration, { key: data?.key, force: Boolean(data?.force), cooldown: data?.cooldown ?? 3500 }); }
  function resetSession() { seenKeys.clear(); lastMsg = ''; lastMsgAt = 0; hideBubble(); }
  bubble.addEventListener('click', e => { e.stopPropagation(); hideBubble(); });
  avatar.addEventListener('click', e => { e.stopPropagation(); if (!sessionActive) return; if (bubble.classList.contains('show')) hideBubble(); else react(hostMode ? 'host_tap' : 'tap', { force: true, cooldown: 0 }, 3000); });
  window.__mascot = { setVisible, setHostMode, refreshVisibility, say, react, hideBubble, resetSession };
}
if (document.body) initMascotCompanion(); else document.addEventListener('DOMContentLoaded', () => initMascotCompanion());

function initNoorAiAssistant(options = {}) {
  if (document.getElementById('noorAiFab')) return window.__noorAi;
  const role = options.role === 'teacher' ? 'teacher' : 'student';
  const STORAGE_KEY = `noor_ai_chats_v1_${role}`;
  const FIFTEEN_DAYS_MS = 15 * 24 * 60 * 60 * 1000;
  let visibleAllowed = options.initialVisible !== false, isFullscreen = false, sidebarCollapsed = window.innerWidth <= 720, isSending = false, conversations = [], activeConvId = null, closeResetTimer = null;

  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'), now = Date.now();
    conversations = Array.isArray(raw) ? raw.filter(c => c && c.id && Array.isArray(c.messages) && (now - (c.updatedAt || c.createdAt || now)) < FIFTEEN_DAYS_MS) : [];
  } catch { conversations = []; }

  function saveConversations() {
    const now = Date.now();
    conversations = conversations.filter(c => c && c.id && Array.isArray(c.messages) && (now - (c.updatedAt || c.createdAt || now)) < FIFTEEN_DAYS_MS).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 40);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations)); } catch {}
  }
  function getActiveConversation() { return activeConvId ? (conversations.find(c => c.id === activeConvId) || null) : null; }
  function ensureActiveConversation(title) {
    let conv = getActiveConversation();
    if (!conv) { conv = { id: `nc_${Date.now().toString(36)}`, title: String(title || 'New Chat').slice(0, 48), createdAt: Date.now(), updatedAt: Date.now(), messages: [] }; conversations.unshift(conv); activeConvId = conv.id; }
    return conv;
  }

  const fab = document.createElement('button');
  fab.id = 'noorAiFab'; fab.type = 'button'; fab.className = 'noor-ai-fab'; fab.title = 'NOOR-O AI'; fab.innerHTML = NOOR_FACE_SVG;
  document.body.appendChild(fab);

  const panel = document.createElement('div');
  panel.id = 'noorAiPanel'; panel.className = 'noor-ai-panel' + (sidebarCollapsed ? ' sidebar-collapsed' : '');
  panel.innerHTML = `
    <div class="noor-ai-header">
      <div class="noor-ai-title-wrap">
        <button id="noorAiHistoryToggleBtn" type="button" class="noor-ctrl-btn" style="display:none;"><svg viewBox="0 0 24 24"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></button>
        <span class="noor-ai-mini-face">${NOOR_FACE_SVG}</span>
        <strong style="font-size:0.92rem;">NOOR-O</strong>
        <span class="badge">${role === 'teacher' ? 'Teacher AI' : 'Study Buddy'}</span>
      </div>
      <div class="noor-ai-header-actions">
        <button id="noorAiExpandBtn" type="button" class="noor-ctrl-btn" title="Fullscreen"><svg id="noorAiExpandIcon" viewBox="0 0 24 24"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg></button>
        <button id="noorAiMinBtn" type="button" class="noor-ctrl-btn" title="Minimize"><svg viewBox="0 0 24 24"><line x1="5" y1="12" x2="19" y2="12"/></svg></button>
        <button id="noorAiCloseBtn" type="button" class="noor-ctrl-btn noor-close-btn" title="Exit NOOR-O"><svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      </div>
    </div>
    <div class="noor-ai-body-layout">
      <aside id="noorAiSidebar" class="noor-ai-sidebar">
        <div class="noor-sidebar-head"><strong style="font-size:0.8rem;">Chat History</strong><button id="noorAiNewChatBtn" type="button" class="btn btn-primary btn-sm" style="padding:0.2rem 0.55rem;font-size:0.7rem;">+ New Chat</button></div>
        <div id="noorAiConvList" class="noor-conv-list"></div>
      </aside>
      <div class="noor-ai-main-chat">
        <div class="noor-ai-disclaimers">
          <div>&bull; Messages sent to NOOR-O AI may use external services if configured.</div>
          <div>&bull; NOOR-O is an AI and can make mistakes.</div>
        </div>
        <div id="noorAiMessages" class="noor-ai-messages"></div>
        <div>
          <div class="chat-input-bar">
            <textarea id="noorAiInput" rows="1" maxlength="1800" class="chat-textarea" placeholder="${role === 'teacher' ? 'Ask for mesh help or generate a quiz...' : 'Ask a study question or mesh help...'}"></textarea>
            <button id="noorAiSendBtn" type="button" class="chat-send-btn"><svg viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg></button>
          </div>
          <div class="noor-bottom-disclaimer">Chats are automatically deleted after 15 days.</div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(panel);

  const msgsEl = document.getElementById('noorAiMessages'), inputEl = document.getElementById('noorAiInput'), sendBtn = document.getElementById('noorAiSendBtn');
  const expandBtn = document.getElementById('noorAiExpandBtn'), expandIcon = document.getElementById('noorAiExpandIcon'), historyToggleBtn = document.getElementById('noorAiHistoryToggleBtn'), convListEl = document.getElementById('noorAiConvList');

  function formatAiText(raw, stripJsonCard) {
    let text = String(raw || '');
    if (stripJsonCard) { text = text.replace(/```json[\s\S]*?```/gi, '').trim(); if (!text) text = 'Here is your generated challenge! Upload or download below.'; }
    return escapeHtml(text).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`\n]+)`/g, '<code style="background:var(--surface-2);padding:0.08rem 0.3rem;border-radius:4px;">$1</code>').replace(/\n/g, '<br>');
  }

  function downloadGeneratedJson(ch) {
    const safeName = String(ch.name || 'challenge').replace(/[^a-z0-9_-]+/gi, '_');
    downloadFile(`${safeName}.json`, JSON.stringify({ format: 'challenges-v2', name: ch.name, challengeType: ch.challengeType || 'mcq', quizDuration: ch.quizDuration, questions: ch.questions || [] }, null, 2));
  }

  function renderSidebar() {
    convListEl.innerHTML = !conversations.length ? '<div style="padding:1rem 0.5rem;text-align:center;color:var(--text-muted);font-size:0.76rem;">No saved chats yet.</div>' : conversations.map(c => `<div class="noor-conv-item ${c.id === activeConvId ? 'active' : ''}" data-cid="${escapeHtml(c.id)}" style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:0.4rem;"><div style="min-width:0;flex:1;"><div class="noor-conv-title">${escapeHtml(c.title || 'Chat')}</div><div class="noor-conv-time">${new Date(c.updatedAt || c.createdAt).toLocaleDateString()}</div></div><button type="button" class="noor-conv-del" data-del-cid="${escapeHtml(c.id)}" style="border:none;background:transparent;color:var(--text-muted);cursor:pointer;">&times;</button></div>`).join('');
    convListEl.querySelectorAll('.noor-conv-item').forEach(r => r.onclick = e => { e.stopPropagation(); activeConvId = r.dataset.cid; if (window.innerWidth <= 720) { sidebarCollapsed = true; panel.classList.add('sidebar-collapsed'); } renderSidebar(); renderMessages(); });
    convListEl.querySelectorAll('.noor-conv-del').forEach(b => b.onclick = e => { e.stopPropagation(); conversations = conversations.filter(c => c.id !== b.dataset.delCid); if (activeConvId === b.dataset.delCid) activeConvId = null; saveConversations(); renderSidebar(); renderMessages(); });
  }

  function renderMessages() {
    const conv = getActiveConversation(), msgList = conv ? conv.messages : [];
    if (!msgList.length && !isSending) {
      const chips = role === 'teacher' ? ['How does the P2P Mesh work?', 'How do I host a game?'] : ['How do I add a teacher?', 'How do I join a 6-digit mesh game?'];
      msgsEl.innerHTML = `<div class="noor-msg model"><div class="noor-msg-bubble">Hi! I'm <strong>NOOR-O</strong>. ${role === 'teacher' ? 'Ask me about Challenge-P2P hosting or generate questions.' : 'Ask me study questions or mesh help.'}</div><div class="noor-chips">${chips.map(c => `<button type="button" class="noor-chip">${escapeHtml(c)}</button>`).join('')}</div></div>`;
      msgsEl.querySelectorAll('.noor-chip').forEach(b => b.onclick = e => { e.stopPropagation(); inputEl.value = b.textContent; sendMessage(); });
      return;
    }
    msgsEl.innerHTML = '';
    msgList.forEach(item => {
      const wrap = document.createElement('div'); wrap.className = `noor-msg ${item.role}`;
      const bubble = document.createElement('div'); bubble.className = 'noor-msg-bubble';
      bubble.innerHTML = item.role === 'user' ? escapeHtml(item.text).replace(/\n/g, '<br>') : formatAiText(item.text, Boolean(item.generatedChallenge));
      wrap.appendChild(bubble);
      if (role === 'teacher' && item.generatedChallenge) {
        const ch = item.generatedChallenge, card = document.createElement('div'); card.className = 'noor-challenge-card';
        card.innerHTML = `<div style="display:flex;justify-content:space-between;gap:0.4rem;"><strong>${escapeHtml(ch.name)}</strong><span class="badge">${ch.challengeType === 'quiz' ? 'Quiz' : 'MCQ'}</span></div><div class="noor-challenge-actions"><button type="button" class="btn btn-primary btn-sm noor-upload-btn" ${item.uploaded ? 'disabled' : ''}>${item.uploaded ? 'Uploaded &#10003;' : 'Upload to Challenges'}</button><button type="button" class="btn btn-secondary btn-sm noor-dl-btn">Download .json</button></div>`;
        card.querySelector('.noor-upload-btn').onclick = e => {
          e.stopPropagation();
          const list = window.ChallengeP2P.Store.getChallenges();
          list.push({ id: window.ChallengeP2P.genId('ch'), name: ch.name, challengeType: ch.challengeType || 'mcq', quizDuration: ch.quizDuration, questions: ch.questions, createdAt: Date.now(), updatedAt: Date.now() });
          window.ChallengeP2P.Store.saveChallenges(list);
          item.uploaded = true; saveConversations(); renderMessages();
          showToast(`"${ch.name}" uploaded!`);
          window.dispatchEvent(new CustomEvent('noorChallengeUploaded'));
        };
        card.querySelector('.noor-dl-btn').onclick = e => { e.stopPropagation(); downloadGeneratedJson(ch); };
        wrap.appendChild(card);
      }
      msgsEl.appendChild(wrap);
    });
    if (isSending) { const th = document.createElement('div'); th.className = 'noor-msg model'; th.innerHTML = '<div class="noor-msg-bubble" style="color:var(--text-muted);">NOOR-O is thinking...</div>'; msgsEl.appendChild(th); }
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  function localHelpFallback(q) {
    const l = q.toLowerCase();
    if (l.includes('host')) return 'Tap "+" on Challenges -> Create MCQ or Quiz -> click the card -> choose Registered Students or Public Mesh + 6-Digit Code -> Start the game!';
    if (l.includes('teacher') || l.includes('add')) return 'Open Settings or the Students sidebar to copy your 16-character User ID. Students tap "+ Add Teacher" and enter that ID!';
    if (l.includes('mesh') || l.includes('offline') || l.includes('6-digit')) return 'Challenge-P2P works both offline over local Wi-Fi/Hotspot TLS Mesh and online over decentralized WebRTC P2P!';
    return 'NOOR-O is running in offline standalone mode inside Challenge-P2P. Ask me about hosting, joining with a 6-digit mesh code, or adding teachers!';
  }

  async function sendMessage() {
    const txt = inputEl.value.trim(); if (!txt || isSending) return;
    const conv = ensureActiveConversation(txt);
    conv.messages.push({ role: 'user', text: txt }); conv.updatedAt = Date.now();
    if (conv.messages.length === 1) conv.title = txt.slice(0, 48);
    inputEl.value = ''; inputEl.style.height = 'auto'; isSending = true; saveConversations(); renderSidebar(); renderMessages();
    let reply = localHelpFallback(txt), generatedChallenge = null;
    try {
      const res = await fetch('/api/noor/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: txt, role, history: conv.messages.slice(-6) }) });
      if (res.ok) { const d = await res.json(); if (d?.reply && !d.reply.includes('offline')) { reply = d.reply; generatedChallenge = d.generatedChallenge || null; } }
    } catch {}
    conv.messages.push({ role: 'model', text: reply, generatedChallenge, uploaded: false });
    conv.updatedAt = Date.now(); isSending = false; saveConversations(); renderSidebar(); renderMessages();
  }

  function syncFullscreenUI() {
    panel.classList.toggle('is-fullscreen', isFullscreen);
    historyToggleBtn.style.display = isFullscreen ? 'inline-flex' : 'none';
    expandIcon.innerHTML = isFullscreen ? '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>' : '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>';
    if (isFullscreen) renderSidebar();
  }

  function closePanelSmooth(resetConv) {
    clearTimeout(closeResetTimer); panel.classList.remove('open');
    const done = () => { if (panel.classList.contains('open')) return; isFullscreen = false; syncFullscreenUI(); if (resetConv) { activeConvId = null; renderMessages(); } };
    if (isAnimationsDisabled()) done(); else closeResetTimer = setTimeout(done, 250);
  }

  function refreshVisibility() { const show = visibleAllowed && localStorage.getItem('disableNoorAi') !== '1'; fab.classList.toggle('visible', show); if (!show) closePanelSmooth(false); }
  fab.onclick = e => { e.stopPropagation(); clearTimeout(closeResetTimer); const opening = !panel.classList.contains('open'); if (opening) { renderMessages(); if (isFullscreen) renderSidebar(); panel.classList.add('open'); setTimeout(() => inputEl.focus(), 60); } else closePanelSmooth(false); };
  document.getElementById('noorAiMinBtn').onclick = e => { e.stopPropagation(); closePanelSmooth(false); };
  document.getElementById('noorAiCloseBtn').onclick = e => { e.stopPropagation(); closePanelSmooth(true); };
  expandBtn.onclick = e => { e.stopPropagation(); isFullscreen = !isFullscreen; if (isFullscreen && window.innerWidth > 720) { sidebarCollapsed = false; panel.classList.remove('sidebar-collapsed'); } syncFullscreenUI(); };
  historyToggleBtn.onclick = e => { e.stopPropagation(); sidebarCollapsed = !sidebarCollapsed; panel.classList.toggle('sidebar-collapsed', sidebarCollapsed); };
  document.getElementById('noorAiNewChatBtn').onclick = e => { e.stopPropagation(); activeConvId = null; renderSidebar(); renderMessages(); inputEl.focus(); };
  inputEl.oninput = () => { inputEl.style.height = 'auto'; inputEl.style.height = Math.min(110, inputEl.scrollHeight) + 'px'; };
  inputEl.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } };
  sendBtn.onclick = e => { e.stopPropagation(); sendMessage(); };
  document.addEventListener('click', e => { if (panel.classList.contains('open') && !isFullscreen && !panel.contains(e.target) && e.target !== fab) closePanelSmooth(false); });
  renderMessages(); refreshVisibility();
  window.__noorAi = { setVisible: v => { visibleAllowed = Boolean(v); refreshVisibility(); }, refreshVisibility };
  return window.__noorAi;
}

const ICONS = {
  dots: `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>`
};

function launchPodiumConfetti() {
  if (isAnimationsDisabled()) return;
  const canvas = document.createElement('canvas'); canvas.className = 'podium-confetti-canvas'; document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1), w = window.innerWidth, h = window.innerHeight;
  canvas.width = w * dpr; canvas.height = h * dpr; ctx.scale(dpr, dpr);
  const colors = ['#facc15', '#38bdf8', '#f43f5e', '#4ade80', '#a78bfa', '#fb923c'];
  const pieces = Array.from({ length: 85 }, () => ({ x: w * (0.15 + Math.random() * 0.7), y: h * (0.2 + Math.random() * 0.25), vx: (Math.random() - 0.5) * 9, vy: -4 - Math.random() * 7, sz: 5 + Math.random() * 6, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.25, col: colors[Math.floor(Math.random() * colors.length)] }));
  const start = performance.now();
  function tick(now) {
    const elapsed = now - start; ctx.clearRect(0, 0, w, h); ctx.globalAlpha = elapsed > 2000 ? Math.max(0, 1 - (elapsed - 2000) / 700) : 1;
    for (const p of pieces) { p.x += p.vx; p.y += p.vy; p.vy += 0.26; p.vx *= 0.99; p.rot += p.vr; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.col; ctx.fillRect(-p.sz / 2, -p.sz / 4, p.sz, p.sz * 0.55); ctx.restore(); }
    if (elapsed < 2700 && canvas.parentNode) requestAnimationFrame(tick); else if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
  }
  requestAnimationFrame(tick);
}

window.renderPodiumAndLeaderboard = function renderPodiumAndLeaderboard(container, data, opts = {}) {
  if (!container || !data) return;
  if (Array.isArray(container._podiumTimers)) container._podiumTimers.forEach(clearTimeout);
  container._podiumTimers = [];
  const all = (Array.isArray(data.participants) && data.participants.length) ? data.participants : (data.top5 || []);
  const connected = all.filter(p => !p.disconnected);
  const top3 = connected.slice(0, 3), topIds = new Set(top3.map(p => p.id)), rest = all.filter(p => !topIds.has(p.id));
  const totalQ = Math.max(1, Number(data.totalQuestions) || 1);
  const medals = { 1: String.fromCodePoint(0x1F947), 2: String.fromCodePoint(0x1F948), 3: String.fromCodePoint(0x1F949) };
  const order = top3.length >= 3 ? [top3[1], top3[0], top3[2]] : (top3.length === 2 ? [top3[1], top3[0]] : top3.slice());
  const me = opts.myStudentId ? all.find(p => p.id === opts.myStudentId) : null;

  container.innerHTML = [
    '<div class="podium-stage">',
    '  <button type="button" id="podiumSkipBtn" class="btn btn-secondary btn-sm podium-skip-btn">Skip</button>',
    '  <div class="podium-header"><span class="podium-title-pill">' + escapeHtml(data.challengeName || 'Challenge') + '</span><span class="podium-sub-pill">Podium</span></div>',
    '  <div class="podium-pillars">' + order.map(p => {
      const r = p.rank || 1;
      return '<div class="podium-col podium-rank-' + r + '" data-prank="' + r + '">' + (r === 1 ? '<div class="podium-spotlight"></div>' : '') + '<div class="podium-player-name">' + escapeHtml(p.name) + (opts.myStudentId && p.id === opts.myStudentId ? ' (You)' : '') + '</div><div class="podium-pillar"><div class="podium-medal">' + (medals[r] || ('#' + r)) + '</div><div class="podium-pts">' + (p.points || 0) + ' pts</div><div class="podium-acc">' + (p.correctCount || 0) + ' out of ' + totalQ + '</div>' + ((p.streak || 0) >= 3 ? '<span class="lb-streak-badge">&#128293; ' + p.streak + '</span>' : '') + '</div></div>';
    }).join('') + '</div>',
    '  <div id="podiumRestWrap" class="podium-rest-wrap">',
    (me ? '<div style="text-align:center;"><div class="podium-me-banner">' + (me.disconnected ? 'Disconnected' : ('You finished #' + me.rank + ' with ' + (me.points || 0) + ' pts!')) + '</div></div>' : ''),
    (rest.length ? '<h3 style="margin:0 0 0.6rem;font-size:0.95rem;color:var(--text-secondary);">Rest of Leaderboard</h3><div class="leaderboard-list" style="margin-top:0;">' + rest.map(p => '<div class="lb-row"><div class="lb-left"><span class="lb-rank">' + (p.disconnected ? '&mdash;' : ('#' + p.rank)) + '</span><span class="lb-name">' + escapeHtml(p.name) + (opts.myStudentId && p.id === opts.myStudentId ? ' (You)' : '') + '</span>' + ((!p.disconnected && (p.streak || 0) >= 3) ? '<span class="lb-streak-badge">&#128293; ' + p.streak + '</span>' : '') + '</div><span class="lb-points">' + (p.disconnected ? '<span class="status-disconnected">Disconnected</span>' : ((p.points || 0) + ' pts')) + '</span></div>').join('') + '</div>' : ''),
    '    <div style="display:flex;justify-content:center;gap:0.65rem;flex-wrap:wrap;margin-top:1.2rem;">' + (opts.actionsHtml || '') + '</div>',
    '  </div>',
    '</div>'
  ].join('');

  const restWrap = document.getElementById('podiumRestWrap'), skipBtn = document.getElementById('podiumSkipBtn');
  function revealAllInstant(withConfetti) {
    container._podiumTimers.forEach(clearTimeout); container._podiumTimers = [];
    container.querySelectorAll('.podium-col').forEach(c => c.classList.add('is-risen', 'is-name-shown'));
    if (restWrap) restWrap.classList.add('is-visible');
    if (skipBtn) skipBtn.style.display = 'none';
    if (withConfetti) launchPodiumConfetti();
    if (opts.onTop1Revealed && top3[0]) opts.onTop1Revealed(top3[0]);
    if (opts.onComplete) opts.onComplete();
  }
  if (skipBtn) skipBtn.addEventListener('click', () => revealAllInstant(false));
  if (isAnimationsDisabled() || top3.length === 0) { revealAllInstant(false); return; }
  const seq = [3, 2, 1].filter(rk => top3.some(p => p.rank === rk));
  let delay = 420;
  seq.forEach(rk => {
    const col = container.querySelector('.podium-col[data-prank="' + rk + '"]');
    container._podiumTimers.push(setTimeout(() => {
      if (col) col.classList.add('is-risen');
      container._podiumTimers.push(setTimeout(() => {
        if (col) col.classList.add('is-name-shown');
        if (rk === 1) { launchPodiumConfetti(); if (opts.onTop1Revealed && top3[0]) opts.onTop1Revealed(top3[0]); }
      }, 420));
    }, delay));
    delay += (rk === 1 ? 1250 : 1050);
  });
  container._podiumTimers.push(setTimeout(() => { if (restWrap) restWrap.classList.add('is-visible'); if (skipBtn) skipBtn.style.display = 'none'; if (opts.onComplete) opts.onComplete(); }, delay + 520));
};