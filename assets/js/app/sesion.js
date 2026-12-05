/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Sesión y roles (assets/js/app/sesion.js)
   Usuario actual, roles (administrador/candidato) e inicio de sesión con Firebase Auth.
   ========================================================================== */
import {
  createUserWithEmailAndPassword, GoogleAuthProvider, sendEmailVerification, sendPasswordResetEmail,
  signInWithEmailAndPassword, signInWithPopup, updateProfile
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { BOOTSTRAP_ADMIN_HASHES } from '../../../src/config.js';
import { isClientAreaHash, sha256Hex } from '../../../src/security.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './tema-y-cookies.js';
import {
  AUTH_BUSY, AUTH_INITIALIZED, AUTO_REPAIR_RAN, CLOUD_ADMINS, ensurePersistentAuth, FB_DB_ONLINE, fbAuth, fbDb,
  PUBLIC_SYNC_DONE, setAuthBusy, setAuthInitialized, setAutoRepairRan, setCloudAdmins, setFbDbOnline
} from './firebase.js';
import { getActiveSols, getArchivedSols, SHEET_SYNC_CACHE_KEY } from './integraciones.js';
import { $, checkRateLimit, notify, safeGetJson, safeSetItem } from './utilidades.js';
import { refreshAllPropertyViews, setSols, setSubs, SOLS, SUBS } from './catalogo.js';
import { ensureCadmiaUnitsAndPromos, syncProtectedData } from './nube.js';
import { updateUserHeader } from './cabecera.js';
import { adminTab } from './navegacion.js';
import { admTabLabelHtml } from './panel.js';
import { route } from './enrutador.js';

/* ==========================================================================
   SISTEMA DE USUARIOS, ROLES Y SINCRONIZACIÓN SEGURA FIREBASE AUTH + FIRESTORE
   ========================================================================== */
// Purgar claves heredadas inseguras (evita escalada de privilegios o persistencia de PII en localStorage)
(() => {
  try {
    localStorage.removeItem('inv-role-cache');
    localStorage.removeItem('inv-sols');
    localStorage.removeItem('inv-sheets-synced-v4');
    sessionStorage.removeItem('inv-session');
  } catch {}
})();

export let CURRENT_USER = null;

export function isVerifiedAdmin() {
  const fbUser = fbAuth.currentUser;
  if (!CURRENT_USER || CURRENT_USER.role !== 'admin' || !fbUser) return false;
  if (fbUser.emailVerified !== true) return false;
  return fbUser.uid === CURRENT_USER.uid && String(fbUser.email || '').trim().toLowerCase() === CURRENT_USER.email;
}

function clearSensitiveSessionState({ preserveGuestReceipts = false } = {}) {
  setSols([]);
  setSubs([]);
  setCloudAdmins([]);
  try {
    localStorage.removeItem('inv-sols');
    localStorage.removeItem('inv-role-cache');
    localStorage.removeItem('inv-sheets-synced-v4');
    localStorage.removeItem(SHEET_SYNC_CACHE_KEY);
    sessionStorage.removeItem('inv-session');
    if (!preserveGuestReceipts) {
      sessionStorage.removeItem('dc-my-receipts-v1');
      sessionStorage.removeItem('inv-chat-user-v1');
    }
    const prevCfg = safeGetJson(localStorage, 'inv-cfg', null);
    if (prevCfg && prevCfg.googleSheetUrl) {
      safeSetItem(localStorage, 'inv-cfg', JSON.stringify({ ...prevCfg, googleSheetUrl: '' }));
    }
  } catch {}
}

export function setSession(user, opts = {}) {
  CURRENT_USER = user
    ? {
        uid: String(user.uid || ''),
        email: String(user.email || '').trim().toLowerCase(),
        name: String(user.name || '').trim().slice(0, 120),
        emailVerified: user.emailVerified === true,
        role: (user.role === 'admin' && user.emailVerified === true) ? 'admin' : 'candidate',
        isFirebase: true
      }
    : null;
  if (!CURRENT_USER) clearSensitiveSessionState(opts);
  updateUserHeader();
  if (window.renderBlogList) renderBlogList();
}

function isConfiguredAdminEmail(email) {
  const em = String(email || '').trim().toLowerCase();
  if (!em) return false;
  return BOOTSTRAP_ADMIN_HASHES.includes(sha256Hex(em)) || CLOUD_ADMINS.some(a => String(a.email || '').toLowerCase() === em);
}

async function fetchRoleFromFirestore(email) {
  const em = String(email || '').trim().toLowerCase();
  if (!em) return 'candidate';
  if (isConfiguredAdminEmail(em)) return 'admin';
  try {
    const snap = await getDoc(doc(fbDb, 'admins', em));
    setFbDbOnline(true);
    const isAdminDoc = snap.exists() && String(snap.data()?.role || 'admin').trim().toLowerCase() === 'admin';
    return isAdminDoc ? 'admin' : 'candidate';
  } catch (_) {
    return isConfiguredAdminEmail(em) ? 'admin' : 'candidate';
  }
}

async function hasAdminCustomClaimClient(fbUser) {
  if (!fbUser || typeof fbUser.getIdTokenResult !== 'function') return false;
  try {
    const tokenRes = await fbUser.getIdTokenResult();
    const claims = tokenRes?.claims || {};
    return claims.admin === true || String(claims.role || '').trim().toLowerCase() === 'admin';
  } catch (_) {
    return false;
  }
}

export async function resolveUserRoleFast(email, isVerified = true, fbUser = null) {
  const em = String(email || '').trim().toLowerCase();
  if (!em || isVerified !== true) return 'candidate';
  if (await hasAdminCustomClaimClient(fbUser || fbAuth.currentUser)) return 'admin';
  if (isConfiguredAdminEmail(em)) return 'admin';
  const remotePromise = fetchRoleFromFirestore(em);
  const resolved = await Promise.race([
    remotePromise,
    new Promise(r => setTimeout(() => r(null), 5000))
  ]);
  if (resolved !== null) return resolved;
  // Si Firestore tarda más de 5s en arrancar, actualizamos el rol en cuanto responda
  remotePromise.then(freshRole => {
    if (freshRole === 'admin' && CURRENT_USER && CURRENT_USER.email === em && CURRENT_USER.emailVerified === true && CURRENT_USER.role !== 'admin') {
      setSession({ ...CURRENT_USER, role: 'admin', emailVerified: true });
      refreshAllPropertyViews();
      triggerBackgroundSync();
      route({ silent: true });
    }
  });
  return isConfiguredAdminEmail(em) ? 'admin' : 'candidate';
}

/* isClientAreaHash importada desde src/security.js */

export function triggerBackgroundSync() {
  if (!CURRENT_USER || CURRENT_USER.emailVerified !== true) return;
  const prevOnline = FB_DB_ONLINE;
  const prevProtectedSig = JSON.stringify({ s: SOLS, a: CLOUD_ADMINS, u: SUBS });
  syncProtectedData().then(async () => {
    if (isVerifiedAdmin() && PUBLIC_SYNC_DONE && !AUTO_REPAIR_RAN) {
      setAutoRepairRan(true);
      await ensureCadmiaUnitsAndPromos({ persistToCloud: true });
    }
    const nextProtectedSig = JSON.stringify({ s: SOLS, a: CLOUD_ADMINS, u: SUBS });
    const protectedChanged = nextProtectedSig !== prevProtectedSig || FB_DB_ONLINE !== prevOnline;
    const h = (location.hash || '').replace(/^#/, '');
    if (isClientAreaHash(h)) {
      if (protectedChanged) route({ silent: true });
      return;
    }
    if (h.startsWith('admin') && isVerifiedAdmin()) {
      const activeSub = (h.split('/')[1] || adminTab || 'promociones').toLowerCase();
      const needsFullAdminRedraw = ['candidatos', 'archivo', 'suscriptores', 'usuarios', 'config'].includes(activeSub) || !$('admTabs');
      if (needsFullAdminRedraw) {
        if (protectedChanged || !$('admTabs')) route({ silent: true });
      } else if (protectedChanged) {
        const activeSolsCount = getActiveSols().length;
        const archivedSolsCount = getArchivedSols().length;
        const activeSubsCount = SUBS.filter(s => s && s.estado !== 'Baja').length;
        if ($('admStatActive')) $('admStatActive').textContent = String(activeSolsCount);
        if ($('admStatArch')) $('admStatArch').textContent = String(archivedSolsCount);
        if ($('admTabCand')) $('admTabCand').innerHTML = admTabLabelHtml('admTabCand', activeSolsCount);
        if ($('admTabArch')) $('admTabArch').innerHTML = admTabLabelHtml('admTabArch', archivedSolsCount);
        if ($('admTabSubs')) $('admTabSubs').innerHTML = admTabLabelHtml('admTabSubs', activeSubsCount);
      }
    }
  });
}

export async function loginUser(email, pass) {
  const em = String(email || '').trim().toLowerCase();
  setAuthBusy(true);
  try {
    await ensurePersistentAuth();
    const cred = await signInWithEmailAndPassword(fbAuth, em, pass);
    const userEmail = cred.user.email.toLowerCase();
    const emailVerified = cred.user.emailVerified === true;
    const role = emailVerified ? await resolveUserRoleFast(userEmail, true, cred.user) : 'candidate';
    const u = { uid: cred.user.uid, email: userEmail, name: cred.user.displayName || userEmail.split('@')[0], role, emailVerified, isFirebase: true };
    setAuthInitialized(true);
    setSession(u);
    if (emailVerified) triggerBackgroundSync();
    return { ok: true, user: u, needsVerification: !emailVerified };
  } catch (err) {
    // Mensaje genérico para credenciales erróneas (evita enumeración de cuentas)
    const msgMap = {
      'auth/invalid-credential': 'Correo o contraseña incorrectos.',
      'auth/user-not-found': 'Correo o contraseña incorrectos.',
      'auth/wrong-password': 'Correo o contraseña incorrectos.',
      'auth/invalid-email': 'Introduce un correo electrónico válido.',
      'auth/user-disabled': 'Esta cuenta está deshabilitada. Contacta con Deltacor Properties.',
      'auth/network-request-failed': 'Sin conexión con el servidor de autenticación. Comprueba tu red e inténtalo de nuevo.',
      'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.',
      'auth/operation-not-allowed': 'El acceso con correo y contraseña no está habilitado.'
    };
    return { ok: false, msg: msgMap[err.code] || 'No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.' };
  } finally {
    setAuthBusy(false);
  }
}

export async function registerWithEmail(name, email, pass) {
  const em = String(email || '').trim().toLowerCase();
  if (String(pass || '').length < 8) {
    return { ok: false, msg: 'Por seguridad, la contraseña debe tener al menos 8 caracteres.' };
  }
  setAuthBusy(true);
  try {
    await ensurePersistentAuth();
    const cred = await createUserWithEmailAndPassword(fbAuth, em, pass);
    const cleanName = String(name || '').trim().slice(0, 120);
    if (cleanName) updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
    const emailVerified = cred.user.emailVerified === true;
    if (!emailVerified && typeof sendEmailVerification === 'function') {
      try { await sendEmailVerification(cred.user); } catch (_) {}
    }
    const role = emailVerified ? await resolveUserRoleFast(em, true, cred.user) : 'candidate';
    const u = { uid: cred.user.uid, email: em, name: cleanName || em.split('@')[0], role, emailVerified, isFirebase: true };
    setAuthInitialized(true);
    setSession(u);
    if (emailVerified) triggerBackgroundSync();
    return { ok: true, user: u, needsVerification: !emailVerified };
  } catch (err) {
    const msgMap = {
      'auth/email-already-in-use': 'Ese correo ya está registrado. Inicia sesión o recupera tu contraseña.',
      'auth/weak-password': 'La contraseña debe tener al menos 8 caracteres.',
      'auth/invalid-email': 'Introduce un correo electrónico válido.',
      'auth/network-request-failed': 'Sin conexión de red. Comprueba tu conexión e inténtalo de nuevo.',
      'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.',
      'auth/operation-not-allowed': 'El registro con correo no está habilitado.'
    };
    return { ok: false, msg: msgMap[err.code] || 'No se pudo crear la cuenta en este momento.' };
  } finally {
    setAuthBusy(false);
  }
}

export async function resendVerificationEmail() {
  const fbUser = fbAuth.currentUser;
  if (!fbUser) return { ok: false, msg: 'Inicia sesión primero.' };
  if (fbUser.emailVerified) return { ok: true, msg: 'Tu correo ya está verificado.' };
  const lim = checkRateLimit('email-verify', 30000);
  if (!lim.allowed) return { ok: false, msg: `Espera ${lim.waitSec}s antes de reenviar el enlace de verificación.` };
  try {
    await sendEmailVerification(fbUser);
    return { ok: true, msg: `Enlace de verificación enviado a ${fbUser.email}. Revisa también tu carpeta de spam.` };
  } catch (_) {
    return { ok: false, msg: 'No se pudo reenviar el correo ahora. Inténtalo en un minuto.' };
  }
}

export async function refreshVerificationStatus() {
  const fbUser = fbAuth.currentUser;
  if (!fbUser) return { ok: false, verified: false };
  try {
    if (typeof fbUser.reload === 'function') await fbUser.reload();
    if (typeof fbUser.getIdToken === 'function') await fbUser.getIdToken(true);
    const verified = fbUser.emailVerified === true;
    if (!verified) return { ok: true, verified: false };
    const em = (fbUser.email || '').toLowerCase();
    const role = await resolveUserRoleFast(em, true, fbUser);
    setSession({ uid: fbUser.uid, email: em, name: fbUser.displayName || em.split('@')[0], role, emailVerified: true, isFirebase: true });
    if (role === 'admin') refreshAllPropertyViews();
    triggerBackgroundSync();
    route({ silent: true });
    return { ok: true, verified: true, role };
  } catch (_) {
    return { ok: false, verified: false };
  }
}

export async function requestPasswordReset(email) {
  const em = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) {
    return { ok: false, msg: 'Introduce primero un correo electrónico válido.' };
  }
  const lim = checkRateLimit('pw-reset', 20000);
  if (!lim.allowed) {
    return { ok: false, msg: `Espera ${lim.waitSec}s antes de solicitar otro correo de recuperación.` };
  }
  try {
    await sendPasswordResetEmail(fbAuth, em);
  } catch (_) {
    // Respuesta uniforme para evitar enumeración de correos registrados
  }
  return { ok: true, msg: 'Si existe una cuenta asociada a ese correo, recibirás un enlace para restablecer tu contraseña.' };
}

export async function signInWithGoogle(onSuccess) {
  setAuthBusy(true);
  try {
    // Sin await antes del popup (ver AUTH_PERSISTENCE_READY): conserva el gesto del usuario
    const provider = new GoogleAuthProvider();
    const res = await signInWithPopup(fbAuth, provider);
    const em = (res.user.email || '').toLowerCase();
    const emailVerified = res.user.emailVerified === true;
    const role = emailVerified ? await resolveUserRoleFast(em, true, res.user) : 'candidate';
    const user = { uid: res.user.uid, email: em, name: res.user.displayName || em.split('@')[0], role, emailVerified, isFirebase: true };
    setAuthInitialized(true);
    setSession(user);
    if (window.__syncFloatingChatUser) window.__syncFloatingChatUser();
    if (emailVerified) triggerBackgroundSync();
    if (onSuccess) onSuccess(user);
  } catch (err) {
    if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') return;
    if (err.code === 'auth/popup-blocked') {
      notify('Tu navegador bloqueó la ventana de Google. Permite ventanas emergentes o entra con correo y contraseña.');
    } else if (err.code === 'auth/network-request-failed') {
      notify('Sin conexión de red al conectar con Google. Revisa tu conexión e inténtalo de nuevo.');
    } else if (err.code === 'auth/operation-not-allowed' || err.code === 'auth/unauthorized-domain') {
      notify('Activa Google en Firebase Auth y autoriza este dominio (' + (location.hostname || 'localhost') + ').');
    } else {
      notify('No se pudo completar el acceso con Google. Inténtalo de nuevo.');
    }
  } finally {
    setAuthBusy(false);
  }
}

// Asignación desde otros módulos (un import solo se puede leer)
export function setCurrentUser(value) { CURRENT_USER = value; return value; }
