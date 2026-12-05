/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Cabecera (assets/js/app/cabecera.js)
   Cabecera de usuario, ventana de acceso y menú del Área de clientes.
   ========================================================================== */
import { signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { esc, isClientAreaHash } from '../../../src/security.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './qr.js';
import { AUTH_INITIALIZED, fbAuth } from './firebase.js';
import { $, GOOGLE_ICON, notify, safeShowModal } from './utilidades.js';
import { ICO } from './tema-y-cookies.js';
import {
  CURRENT_USER, isVerifiedAdmin, loginUser, registerWithEmail, requestPasswordReset, setSession,
  signInWithGoogle
} from './sesion.js';
import { refreshAllPropertyViews } from './catalogo.js';
import { route } from './enrutador.js';

/* Normalización y validación de DNI / NIE / Pasaporte importada desde src/security.js */

/* ==========================================================================
   CABECERA DE USUARIO Y DESPLEGABLE DINÁMICO POR ROL (Sin enlaces admin visibles)
   ========================================================================== */
export function updateUserHeader() {
  const btn = $('userBtn');
  const lbl = $('userBtnLabel');
  const menu = $('userMenu');

  if (!CURRENT_USER) {
    btn.classList.remove('is-admin');
    lbl.innerHTML = !AUTH_INITIALIZED
      ? `${ICO('user')} <span class="lbl-full">Verificando…</span><span class="lbl-short">…</span>`
      : `${ICO('user')} <span class="lbl-full">Iniciar sesión</span><span class="lbl-short">Acceder</span>`;
    menu.classList.remove('open');
    menu.innerHTML = '';
    btn.setAttribute('aria-expanded', 'false');
    return;
  }

  const isAdmin = isVerifiedAdmin();
  btn.classList.toggle('is-admin', isAdmin);
  lbl.innerHTML = `${ICO(isAdmin ? 'shield' : 'user')} <span>${esc((CURRENT_USER.name || 'Usuario').split(' ')[0])}</span> ${ICO('chevron')}`;

  if (isAdmin) {
    menu.innerHTML = `
      <div class="user-menu-head">
        <b>${esc(CURRENT_USER.name)}</b>
        <small>${esc(CURRENT_USER.email)}</small>
        <span class="role-tag">Administrador</span>
      </div>
      <a href="#admin/promociones" data-menu-close>${ICO('building')} Promociones</a>
      <a href="#admin/inventario" data-menu-close>${ICO('building')} Inventario</a>
      <a href="#admin/candidatos" data-menu-close>${ICO('users')} Candidaturas y Solvencia</a>
      <a href="#admin/visitas" data-menu-close>${ICO('clock')} Visitas</a>
      <a href="#admin/archivo" data-menu-close>${ICO('file')} Archivo</a>
      <a href="#admin/suscriptores" data-menu-close>${ICO('bell')} Suscriptores (Alertas)</a>
      <a href="#admin/qrs" data-menu-close>${ICO('qr')} Generador Códigos QR</a>
      <a href="#admin/blog" data-menu-close>${ICO('edit')} Consejos / Blog</a>
      <a href="#admin/web" data-menu-close>${ICO('file')} Contenido Web y Textos</a>
      <a href="#admin/usuarios" data-menu-close>${ICO('lock')} Usuarios y Roles</a>
      <a href="#admin/config" data-menu-close>${ICO('sliders')} Integraciones y Google Sheets</a>
      <hr>
      <a href="#area-clientes" data-menu-close>${ICO('search')} Área de clientes (vista candidato)</a>
      <button type="button" class="danger" id="menuLogoutBtn">${ICO('logout')} Cerrar sesión</button>
    `;
  } else {
    const needsVerify = CURRENT_USER.emailVerified !== true;
    menu.innerHTML = `
      <div class="user-menu-head">
        <b>${esc(CURRENT_USER.name)}</b>
        <small>${esc(CURRENT_USER.email)}</small>
        ${needsVerify
          ? '<span class="role-tag" style="background:var(--warn-tx)">Verifica tu correo</span>'
          : '<span class="role-tag">Área de clientes</span>'}
      </div>
      <a href="#area-clientes" data-menu-close>${ICO('file')} ${needsVerify ? 'Verificar correo / Mis solicitudes' : 'Mis solicitudes'}</a>
      <a href="#area-clientes/visitas" data-menu-close>${ICO('clock')} Mis visitas</a>
      <a href="#area-clientes/historial" data-menu-close>${ICO('clock')} Historial</a>
      <a href="#contacto" data-menu-close>${ICO('plus')} Nueva candidatura</a>
      <hr>
      <button type="button" class="danger" id="menuLogoutBtn">${ICO('logout')} Cerrar sesión</button>
    `;
  }

  const logoutBtn = $('menuLogoutBtn');
  if (logoutBtn) {
    logoutBtn.onclick = async () => {
      try { await signOut(fbAuth); } catch (_) {}
      setSession(null);
      if (window.__syncFloatingChatUser) window.__syncFloatingChatUser();
      notify('Sesión cerrada');
      if (location.hash.startsWith('#admin')) location.hash = 'inicio';
      else {
        route({ silent: true });
        refreshAllPropertyViews();
      }
    };
  }
}

export function openAuthModal(defaultEmail = '', { startInSignup = false } = {}) {
  let isSignup = Boolean(startInSignup);
  const draw = () => {
    $('dlg').classList.remove('wide');
    $('dlg').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <h3>${isSignup ? 'Crear cuenta de candidato' : 'Acceso de Usuario'}</h3>
        <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
      </div>
      <p class="m" style="margin-bottom:14px">${isSignup
        ? 'Regístrate para consultar el estado de tus solicitudes desde cualquier dispositivo.'
        : 'Inicia sesión con tu cuenta de Google o correo para consultar tu candidatura o gestionar la promoción.'}</p>
      <button type="button" class="btn btn-google" id="modalGoogleBtn">${GOOGLE_ICON} Continuar con Google</button>
      <div class="auth-sep">o con correo y contraseña</div>
      <form id="modalLoginForm">
        ${isSignup ? `<label>Nombre y apellidos<input id="mLoginName" required maxlength="120" autocomplete="name" autocapitalize="words" placeholder="Tu nombre completo"></label>` : ''}
        <label>Correo electrónico
          <input id="mLoginEmail" type="email" autocomplete="email" maxlength="160" required value="${esc(defaultEmail)}" placeholder="tu@correo.com">
        </label>
        <label>Contraseña
          <input id="mLoginPass" type="password" autocomplete="${isSignup ? 'new-password' : 'current-password'}" required minlength="${isSignup ? 8 : 6}" maxlength="128" placeholder="${isSignup ? 'Mínimo 8 caracteres' : 'Tu contraseña'}">
        </label>
        <div class="err-txt" id="mLoginErr" style="margin-bottom:10px" hidden></div>
        <button class="btn" id="mLoginSubmit" style="width:100%" type="submit">${isSignup ? 'Crear cuenta' : 'Entrar'}</button>
      </form>
      <div style="display:flex;flex-direction:column;align-items:center;gap:8px;margin-top:12px;font-size:.82rem">
        ${!isSignup ? `<button type="button" id="mForgotPassBtn" style="background:none;border:0;color:var(--mut);font-weight:600;cursor:pointer;text-decoration:underline">¿Has olvidado tu contraseña?</button>` : ''}
        <button type="button" id="toggleAuthMode" style="background:none;border:0;color:var(--b1);font-weight:700;cursor:pointer">
          ${isSignup ? '¿Ya tienes cuenta? Inicia sesión' : '¿Primera vez? Crear cuenta de candidato'}
        </button>
      </div>
    `;
    safeShowModal($('dlg'));

    $('toggleAuthMode').onclick = () => { isSignup = !isSignup; draw(); };

    const forgotBtn = $('mForgotPassBtn');
    if (forgotBtn) {
      forgotBtn.onclick = async () => {
        if ($('mLoginErr')) $('mLoginErr').hidden = true;
        const res = await requestPasswordReset($('mLoginEmail')?.value || '');
        if (!res.ok) {
          if ($('mLoginErr')) {
            $('mLoginErr').textContent = res.msg;
            $('mLoginErr').hidden = false;
          }
        } else {
          notify(res.msg);
        }
      };
    }

    $('modalGoogleBtn').onclick = () => {
      const gBtn = $('modalGoogleBtn');
      gBtn.disabled = true;
      signInWithGoogle(user => {
        if ($('dlg')?.open) $('dlg').close();
        const isAdm = isVerifiedAdmin();
        notify(isAdm
          ? `Bienvenido, ${user.name}. Desplegable de administración activado.`
          : `Bienvenido, ${user.name}`);
        if (isClientAreaHash(location.hash) || location.hash.startsWith('#admin') || location.hash.startsWith('#ficha')) route({ silent: true });
        else refreshAllPropertyViews();
        if (isAdm) {
          requestAnimationFrame(() => {
            $('userMenu')?.classList.add('open');
            $('userBtn')?.setAttribute('aria-expanded', 'true');
          });
        }
      }).finally(() => { if (gBtn) gBtn.disabled = false; });
    };

    $('modalLoginForm').onsubmit = async e => {
      e.preventDefault();
      if ($('mLoginErr')) $('mLoginErr').hidden = true;
      const btn = $('mLoginSubmit');
      const prevText = btn.textContent;
      btn.disabled = true;
      btn.textContent = isSignup ? 'Creando cuenta…' : 'Entrando…';

      const res = isSignup
        ? await registerWithEmail($('mLoginName')?.value || '', $('mLoginEmail')?.value || '', $('mLoginPass')?.value || '')
        : await loginUser($('mLoginEmail')?.value || '', $('mLoginPass')?.value || '');

      if (!res.ok) {
        if (btn) { btn.disabled = false; btn.textContent = prevText; }
        if ($('mLoginErr')) {
          $('mLoginErr').textContent = res.msg;
          $('mLoginErr').hidden = false;
        }
        return;
      }
      if ($('dlg')?.open) $('dlg').close();
      if (res.needsVerification) {
        notify(isSignup
          ? `Cuenta creada. Verifica el enlace enviado a ${res.user.email} para activar tu acceso.`
          : `Verifica tu correo (${res.user.email}) para acceder a tus datos privados.`);
        if (!isClientAreaHash(location.hash)) location.hash = 'mi-solicitud';
        else route({ silent: true });
        return;
      }
      const isAdm = isVerifiedAdmin();
      notify(isAdm
        ? `Bienvenido, ${res.user.name}. Desplegable de administración activado.`
        : `Bienvenido, ${res.user.name}`);
      if (isClientAreaHash(location.hash) || location.hash.startsWith('#admin') || location.hash.startsWith('#ficha')) route({ silent: true });
      else refreshAllPropertyViews();
      if (isAdm) {
        requestAnimationFrame(() => {
          $('userMenu')?.classList.add('open');
          $('userBtn')?.setAttribute('aria-expanded', 'true');
        });
      }
    };
  };
  draw();
}

const ensureClientMenu = () => {
  const menu = $('clientAreaMenu');
  if (!menu || menu.childElementCount) return menu;
  menu.innerHTML = `
    <a class="client-opt" id="clientOptSolicitudes" href="#area-clientes" role="menuitem" data-client-close>
      <svg class="client-opt-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h.01M13 12h2M9 16h.01M13 16h2"/></svg>
      <span class="client-opt-body">
        <b class="client-opt-title">Mis solicitudes</b>
        <small class="client-opt-sub">Consulta el estado actual de tus candidaturas en curso en Deltacor.</small>
      </span>
      <svg class="client-opt-end" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>
    </a>
    <hr class="client-sep">
    <a class="client-opt" id="clientOptVisitas" href="#area-clientes/visitas" role="menuitem" data-client-close>
      <svg class="client-opt-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
      <span class="client-opt-body">
        <b class="client-opt-title">Mis visitas</b>
        <small class="client-opt-sub">Elige día y hora para visitar tus viviendas preseleccionadas.</small>
      </span>
      <svg class="client-opt-end" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>
    </a>
    <hr class="client-sep">
    <a class="client-opt" id="clientOptHistorial" href="#area-clientes/historial" role="menuitem" data-client-close>
      <svg class="client-opt-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>
      <span class="client-opt-body">
        <b class="client-opt-title">Historial</b>
        <small class="client-opt-sub">Recopila tus solicitudes pasadas, cerradas o archivadas.</small>
      </span>
      <svg class="client-opt-end" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>
    </a>`;
  return menu;
};
export const closeClientMenu = () => {
  $('clientAreaMenu')?.classList.remove('open');
  $('clientAreaBtn')?.setAttribute('aria-expanded', 'false');
};
const positionClientMenu = () => {
  const menu = $('clientAreaMenu');
  const btn = $('clientAreaBtn');
  const nav = btn?.closest('.nav');
  if (!menu || !btn || !nav) return;
  if (window.innerWidth <= 1150) {
    menu.style.left = '';
    menu.style.right = '';
    return;
  }
  const navRect = nav.getBoundingClientRect();
  const btnRect = btn.getBoundingClientRect();
  const menuW = Math.min(392, window.innerWidth - 24);
  const desiredLeft = btnRect.right - navRect.left - menuW;
  const clampedLeft = Math.max(12, Math.min(navRect.width - menuW - 12, desiredLeft));
  menu.style.left = `${Math.round(clampedLeft)}px`;
  menu.style.right = 'auto';
};

if ($('clientAreaBtn')) {
  $('clientAreaBtn').onclick = e => {
    e.preventDefault();
    e.stopPropagation();
    window.__closeFloatingChat?.();
    $('userMenu')?.classList.remove('open');
    $('userBtn')?.setAttribute('aria-expanded', 'false');
    if (window.innerWidth <= 1150) {
      $('nl')?.classList.remove('open');
      $('bur')?.setAttribute('aria-expanded', 'false');
    }
    const menu = ensureClientMenu();
    if (!menu) return;
    const willOpen = !menu.classList.contains('open');
    if (willOpen) {
      positionClientMenu();
      menu.classList.add('open');
      $('clientAreaBtn').setAttribute('aria-expanded', 'true');
    } else {
      closeClientMenu();
    }
  };
}
{
  let cmResizeRaf = 0;
  window.addEventListener('resize', () => {
    if (!$('clientAreaMenu')?.classList.contains('open') || cmResizeRaf) return;
    cmResizeRaf = requestAnimationFrame(() => { cmResizeRaf = 0; positionClientMenu(); });
  }, { passive: true });
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('clientAreaMenu')?.classList.contains('open')) {
    closeClientMenu();
    $('clientAreaBtn')?.focus();
  }
});

$('userBtn').onclick = e => {
  e.stopPropagation();
  window.__closeFloatingChat?.();
  closeClientMenu();
  $('nl')?.classList.remove('open');
  $('bur')?.setAttribute('aria-expanded', 'false');
  if (!CURRENT_USER) {
    openAuthModal();
  } else {
    const open = $('userMenu').classList.toggle('open');
    $('userBtn').setAttribute('aria-expanded', open);
  }
};

document.addEventListener('click', e => {
  if (!e.target.closest('.nav-acts') || e.target.closest('[data-menu-close]')) {
    $('userMenu').classList.remove('open');
    $('userBtn').setAttribute('aria-expanded', 'false');
  }
  if ((!e.target.closest('#clientAreaMenu') && !e.target.closest('#clientAreaBtn')) || e.target.closest('[data-client-close]')) {
    closeClientMenu();
  }
  if (!e.target.closest('header')) {
    $('nl')?.classList.remove('open');
    $('bur')?.setAttribute('aria-expanded', 'false');
  }
});
