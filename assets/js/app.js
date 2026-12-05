/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Arranque de la web (assets/js/app.js)
   El código está dividido por temas en assets/js/app/. Cada módulo importa primero el anterior,
   así que se ejecutan en este orden, el mismo que cuando todo estaba en este archivo:
     firebase.js         Inicio de Firebase (Auth, Firestore, Analytics) y estado de conexión y sincronización.
     integraciones.js    Google Sheets, Apps Script y correos automáticos de cambio de estado.
     utilidades.js       Lectura segura de localStorage, configuración, envío de formularios, formatos y avisos.
     tema-y-cookies.js   Logotipo, iconos, fotos de ejemplo, modo claro/oscuro y barra de cookies.
     sesion.js           Usuario actual, roles (administrador/candidato) e inicio de sesión con Firebase Auth.
     catalogo.js         Promociones, viviendas, textos de la web y consejos: datos de ejemplo, lectura y reglas de publicación.
     nube.js             Guardado y borrado en Firestore y sincronización de datos públicos y protegidos.
     visitas.js          Huecos e invitaciones de visita (lógica pura en src/visits.js).
     qr.js               Entrada por código QR y generador de códigos QR (SVG y PNG).
     cabecera.js         Cabecera de usuario, ventana de acceso y menú del Área de clientes.
     navegacion.js       Menú público, viviendas elegidas, favoritos, documentación, lista de espera y estado de filtros.
     planos.js           Plano esquemático de cada vivienda y visor de planos.
     tarjetas.js         Etiquetas de estado y planta, y tarjeta de vivienda del catálogo.
     formulario.js       Formulario único de solicitud y su validación.
     vistas.js           Portada, promociones, catálogo, alzado, condiciones, consejos y contacto (renderApp).
     area-clientes.js    Mis solicitudes, justificantes y Mis visitas.
     ficha.js            Ficha individual (#ficha/REF): galería, datos, plano, 3D y solicitud.
     panel.js            Puente con assets/js/admin.js, que solo se descarga cuando entra un administrador.
     enrutador.js        Rutas de la web (#inicio, #viviendas, #ficha/REF…) y títulos de página.
     chat.js             Botón flotante de contacto: consultas rápidas y calculadora de solvencia.
   Aquí solo queda el arranque: primera pintura, enrutador, chat, datos públicos y sesión.
   El panel de administración (assets/js/admin.js) se carga aparte, solo para administradores.
   ========================================================================== */
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { isClientAreaHash } from '../../src/security.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import { initFloatingChat } from './app/chat.js';
import { AUTH_BUSY, AUTH_INITIALIZED, fbAuth, setAuthInitialized } from './app/firebase.js';
import { notify } from './app/utilidades.js';
import { CURRENT_USER, resolveUserRoleFast, setSession, triggerBackgroundSync } from './app/sesion.js';
import { refreshAllPropertyViews } from './app/catalogo.js';
import { ensureCadmiaUnitsAndPromos, syncPublicData } from './app/nube.js';
import { updateUserHeader } from './app/cabecera.js';
import { renderApp } from './app/vistas.js';
import { route } from './app/enrutador.js';

ensureCadmiaUnitsAndPromos({ persistToCloud: false });
renderApp();
updateUserHeader();
route();
initFloatingChat();
syncPublicData();

const AUTH_INIT_TIMER = setTimeout(() => {
  if (!AUTH_INITIALIZED) {
    setAuthInitialized(true);
    updateUserHeader();
    if (location.hash.startsWith('#admin') || isClientAreaHash(location.hash)) route({ silent: true });
  }
}, 4500);

onAuthStateChanged(fbAuth, async fbUser => {
  clearTimeout(AUTH_INIT_TIMER);
  const firstInit = !AUTH_INITIALIZED;
  setAuthInitialized(true);
  if (AUTH_BUSY) {
    updateUserHeader();
    return;
  }
  if (!fbUser) {
    const hadUser = Boolean(CURRENT_USER);
    const wasAdmin = CURRENT_USER?.role === 'admin';
    setSession(null, { preserveGuestReceipts: !hadUser });
    if (wasAdmin) refreshAllPropertyViews();
    if (hadUser || firstInit) {
      if (location.hash.startsWith('#admin')) {
        notify('Inicia sesión con una cuenta de administrador para acceder');
        location.hash = 'mi-solicitud';
      } else if (hadUser || isClientAreaHash(location.hash)) {
        route({ silent: true });
      }
    }
    return;
  }
  const em = (fbUser.email || '').toLowerCase();
  const emailVerified = fbUser.emailVerified === true;
  const h = location.hash || '';
  const needsRouteRefresh = h.startsWith('#admin') || isClientAreaHash(h) || h.startsWith('#ficha');
  if (CURRENT_USER && CURRENT_USER.uid === fbUser.uid && CURRENT_USER.emailVerified === emailVerified) {
    updateUserHeader();
    if (emailVerified) triggerBackgroundSync();
    if (firstInit && needsRouteRefresh) route({ silent: true });
    return;
  }
  const role = emailVerified ? await resolveUserRoleFast(em, true, fbUser) : 'candidate';
  setSession({ uid: fbUser.uid, email: em, name: fbUser.displayName || em.split('@')[0], role, emailVerified, isFirebase: true });
  if (window.__syncFloatingChatUser) window.__syncFloatingChatUser();
  if (role === 'admin') refreshAllPropertyViews();
  if (emailVerified) triggerBackgroundSync();
  if (needsRouteRefresh) route({ silent: true });
});
