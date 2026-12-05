/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Formulario de candidatura (assets/js/app/formulario.js)
   Formulario único de solicitud y su validación.
   ========================================================================== */
import { maxRentForIncome, meetsSolvency, SOLVENCY_MAX_RENT_PCT } from '../../../src/config.js';
import { esc, isFlexibleDocValid, isValidDniNie, isValidPhone, normalizeDocNumber } from '../../../src/security.js';
import { isNaveUnit } from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import { floorFullLabel } from './tarjetas.js';
import { fbAuth } from './firebase.js';
import { getSolPromoLabel, syncToGoogleSheets, trackBgOp } from './integraciones.js';
import { $, eur, generateSolId, getCfg, notify, sendContactMessage } from './utilidades.js';
import { ICO } from './tema-y-cookies.js';
import { CURRENT_USER, isVerifiedAdmin } from './sesion.js';
import { isUnitBookable, saveSessionReceipt, SOLS, unitOrigin, unitRoomsShort, V } from './catalogo.js';
import { cloudSaveSol } from './nube.js';
import { addUnitsToSelection, MAX_SEL_UNITS, SEL, setSel } from './navegacion.js';

/* ==========================================================================
   FORMULARIO ÚNICO DE CANDIDATURA
   ========================================================================== */
export function renderUniqueForm(preselectedRef = null) {
  setSel(SEL.filter(r => V.some(v => v.ref === r && isUnitBookable(v))).slice(0, MAX_SEL_UNITS));
  if (preselectedRef) addUnitsToSelection(preselectedRef);
  const avail = V.filter(isUnitBookable);
  if (!avail.length) {
    return `
    <div style="padding:18px;border-radius:6px;background:var(--card2);border:1px solid var(--line)">
      <span class="st C" style="margin-bottom:8px">SIN VIVIENDAS DISPONIBLES AHORA</span>
      <h4 style="margin:4px 0 6px;font-size:1.02rem">Actualmente no hay viviendas abiertas para nueva candidatura</h4>
      <p class="m" style="margin:0 0 14px;font-size:.86rem">En cuanto liberemos nuevas unidades o próximas promociones abriremos el formulario de candidatura. Mientras tanto puedes apuntarte a los avisos prioritarios o escribirnos mediante la consulta rápida.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn sm" href="#promociones">${ICO('bell')} Apuntarme a avisos prioritarios</a>
        <a class="btn g sm" href="#viviendas">Ver catálogo publicado</a>
      </div>
    </div>`;
  }
  const preEmail = CURRENT_USER && CURRENT_USER.role === 'candidate' ? CURRENT_USER.email : '';
  const preName = CURRENT_USER && CURRENT_USER.role === 'candidate' ? CURRENT_USER.name : '';

  return `
  <form id="fm" novalidate>
    <input type="text" name="website_url" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
    <label>1. Tipología deseada (puedes marcar varias)</label>
    <div class="chips" id="roomFilterChecks">
      ${[2, 3, 4].map(n => `<label class="ck" style="margin:0;background:var(--card2);border:1px solid var(--line);padding:6px 14px;border-radius:4px"><input type="checkbox" name="hab" value="${n}"> ${n} hab.</label>`).join('')}
      ${avail.some(isNaveUnit) ? `<label class="ck" style="margin:0;background:var(--card2);border:1px solid var(--line);padding:6px 14px;border-radius:4px"><input type="checkbox" name="hab" value="nave"> Nave</label>` : ''}
    </div>

    <label>2. Viviendas de interés (añade todas las que desees; las reservadas se ocultan automáticamente)
      <input id="pick" list="dl" maxlength="40" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="Escribe REF-01 o selecciona del desplegable…">
    </label>
    <datalist id="dl">
      ${avail.map(v => `<option value="${esc(v.ref)}">${esc(v.ref)} · ${esc(unitOrigin(v))} · ${esc(unitRoomsShort(v))} · ${floorFullLabel(v.pl)} · ${Number(v.m2)} m² · ${eur(v.r)}/mes</option>`).join('')}
    </datalist>
    <div class="tags" id="tg"></div>

    <div class="row">
      <label>3. Nombre y apellidos del solicitante principal *
        <input id="nm" required minlength="2" maxlength="120" autocomplete="name" autocapitalize="words" value="${esc(preName)}" placeholder="Ej. Laura Gómez Martín">
      </label>
      <label>4. Tipo y número de documento (DNI / NIE / Pasaporte) *
        <div style="display:grid;grid-template-columns:112px minmax(0,1fr);gap:8px">
          <select id="docType" aria-label="Tipo de documento"><option value="DNI">DNI</option><option value="NIE">NIE</option><option value="Pasaporte">Pasaporte</option></select>
          <input id="dni" required minlength="5" maxlength="20" placeholder="12345678Z o X1234567L" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" style="text-transform:uppercase">
        </div>
        <span class="err-txt" id="dniErr" hidden>Introduce un DNI, NIE o Pasaporte válido (mín. 5 caracteres y 4 números; puedes incluir espacios o guiones).</span>
        <span class="m" id="dniHint" hidden style="display:block;font-size:.76rem;color:var(--warn-tx);margin-top:4px"></span>
      </label>
    </div>

    <div class="row">
      <label>5. Correo electrónico (servirá para entrar en "Área de clientes") *
        <input id="em" type="email" required maxlength="160" autocomplete="email" value="${esc(preEmail)}" placeholder="nombre@correo.com">
      </label>
      <label>Teléfono móvil *
        <input id="tl" type="tel" inputmode="tel" required minlength="9" maxlength="20" autocomplete="tel" placeholder="600 123 456">
      </label>
    </div>

    <div class="row row-compact-2">
      <label>6. Nº de adultos *
        <input id="ad" type="number" inputmode="numeric" min="1" max="10" value="1" required>
      </label>
      <label>Nº de niños
        <input id="ni" type="number" inputmode="numeric" min="0" max="10" value="0">
      </label>
    </div>

    <label>7. ¿Tienes mascotas? *
      <select id="ms"><option value="No">No</option><option value="Sí">Sí</option></select>
    </label>

    <label id="mw" hidden>Indica cantidad y tipo de mascotas (obligatorio) *
      <input id="mt" maxlength="160" placeholder="Ej. 1 perro pequeño de 8 kg">
    </label>

    <div class="row">
      <label>8. Ingresos netos mensuales totales (€) *
        <input id="in" type="number" inputmode="decimal" min="0" max="1000000" step="any" required placeholder="Ej. 3200">
      </label>
      <label>9. ¿Dispones de aval si no alcanzas solvencia? *
        <select id="av">
          <option value="No">No necesito / No dispongo</option>
          <option value="Aval bancario">Sí, dispongo de aval bancario</option>
          <option value="Avalista solvente">Sí, dispongo de avalista personal solvente</option>
        </select>
      </label>
    </div>

    <div class="solv-pill" id="liveSolv">Introduce tus ingresos netos mensuales para comprobar al instante tu solvencia frente a las viviendas elegidas.</div>

    <label class="ck">
      <input type="checkbox" id="ot" checked>
      <span><b>10. Autorizo recibir alternativas:</b> Deseo que me ofrezcáis otras viviendas libres de la promoción acordes a mis ingresos si las elegidas se reservan.</span>
    </label>

    <label>11. ¿En qué te podemos ayudar? (consulta opcional)
      <textarea id="tx" rows="3" maxlength="1200" placeholder="Indica fecha prevista de entrada, dudas sobre garaje o cualquier detalle adicional…"></textarea>
    </label>

    <label class="ck">
      <input type="checkbox" id="rgpd" required>
      <span><b>12. Protección de Datos (RGPD):</b> He leído y acepto la <a href="#privacidad" style="color:var(--b1)">Política de Privacidad</a> y consiento el tratamiento de mis datos por Deltacor Properties S.L. para el estudio de solvencia. *</span>
    </label>

    <button class="btn" style="width:100%;margin-top:8px;padding:14px" type="submit">Enviar candidatura única</button>
  </form>`;
}

export function bindUniqueForm(hostRoot = document) {
  const fm = hostRoot ? hostRoot.querySelector('#fm') : $('fm');
  if (!fm) return;
  const q = sel => fm.querySelector(sel);
  const avail = V.filter(isUnitBookable);

  const elTg = q('#tg');
  const elIn = q('#in');
  const elLiveSolv = q('#liveSolv');
  const elRooms = q('#roomFilterChecks');
  const elDl = q('#dl');
  const elPick = q('#pick');
  const elMs = q('#ms');
  const elMw = q('#mw');
  const elMt = q('#mt');
  const elDocType = q('#docType');
  const elDni = q('#dni');
  const elDniErr = q('#dniErr');
  const elDniHint = q('#dniHint');
  const elNm = q('#nm');
  const elEm = q('#em');
  const elTl = q('#tl');
  const elAd = q('#ad');
  const elNi = q('#ni');
  const elAv = q('#av');
  const elOt = q('#ot');
  const elTx = q('#tx');

  const renderTags = () => {
    elTg.innerHTML = SEL.length
      ? SEL.map(r => {
          const v = V.find(x => x.ref === r);
          const sr = esc(r);
          return `<span>${sr}${v ? ` (${isNaveUnit(v) ? 'Nave' : `${Number(v.h)}h`} · ${eur(v.r)})` : ''}<button type="button" data-x="${sr}" aria-label="Quitar ${sr}">✕</button></span>`;
        }).join('')
      : '<span style="background:var(--card2);color:var(--mut);border:1px dashed var(--line)">Ninguna vivienda seleccionada todavía</span>';
    updateLiveSolvency();
  };

  const updateLiveSolvency = () => {
    const inc = Number(elIn.value || 0);
    if (!Number.isFinite(inc) || inc <= 0) {
      elLiveSolv.textContent = 'Introduce tus ingresos netos mensuales para comprobar al instante tu solvencia frente a las viviendas elegidas.';
      return;
    }
    const maxRent = maxRentForIncome(inc);
    const matching = avail.filter(v => v.r <= maxRent);
    if (!SEL.length) {
      elLiveSolv.innerHTML = `Con <b>${eur(inc)}/mes</b> alcanzas solvencia directa para rentas de hasta <b>${eur(maxRent)}/mes</b> (${matching.length} viviendas disponibles).`;
      return;
    }
    const okRefs = SEL.filter(r => { const v = V.find(x => x.ref === r); return v && meetsSolvency(inc, v.r); });
    const warnRefs = SEL.filter(r => !okRefs.includes(r));
    elLiveSolv.innerHTML = `Renta máxima (${SOLVENCY_MAX_RENT_PCT}% de tus ingresos): <b>${eur(maxRent)}/mes</b>. ` +
      (okRefs.length ? `<span style="color:var(--ok-tx)">${ICO('check')} Cumples solvencia directa en: ${okRefs.map(esc).join(', ')}.</span> ` : '') +
      (warnRefs.length ? `<span style="color:var(--warn-tx)">${ICO('warn')} Requerirá aval en: ${warnRefs.map(esc).join(', ')}.</span>` : '');
  };

  elRooms.onchange = () => {
    const checkedVals = [...fm.querySelectorAll('input[name="hab"]:checked')].map(c => c.value);
    const checkedRooms = checkedVals.filter(v => v !== 'nave').map(Number);
    const wantNave = checkedVals.includes('nave');
    const filtered = checkedVals.length
      ? avail.filter(v => (wantNave && isNaveUnit(v)) || (!isNaveUnit(v) && checkedRooms.includes(Number(v.h))))
      : avail;
    elDl.innerHTML = filtered.map(v => `<option value="${esc(v.ref)}">${esc(v.ref)} · ${esc(unitOrigin(v))} · ${esc(unitRoomsShort(v))} · ${floorFullLabel(v.pl)} · ${Number(v.m2)} m² · ${eur(v.r)}/mes</option>`).join('');
  };

  elTg.onclick = e => {
    const btn = e.target.closest('button[data-x]');
    const x = btn?.dataset.x;
    if (x) { setSel(SEL.filter(r => r !== x)); renderTags(); }
  };

  elPick.onchange = () => {
    const r = elPick.value.trim().toUpperCase();
    if (avail.some(v => v.ref === r) && !SEL.includes(r)) {
      if (SEL.length >= 10) {
        notify('Puedes seleccionar un máximo de 10 viviendas por candidatura');
      } else {
        SEL.push(r);
        renderTags();
      }
    } else if (r && !avail.some(v => v.ref === r)) {
      notify('Esa referencia no está disponible o ya está reservada');
    }
    elPick.value = '';
  };

  elMs.onchange = () => {
    const isYes = elMs.value === 'Sí';
    elMw.hidden = !isYes;
    elMt.required = isYes;
  };

  const syncDocTypeAndValidate = (showErr = true, normalizeInput = false, autoDetectType = true) => {
    const rawTrim = elDni.value.trim();
    let clean = normalizeDocNumber(rawTrim, elDocType.value);
    if (autoDetectType && elDocType.value !== 'Pasaporte') {
      if (/^[XYZ][0-9]/.test(clean)) elDocType.value = 'NIE';
      else if (/^[0-9]/.test(clean)) elDocType.value = 'DNI';
      clean = normalizeDocNumber(rawTrim, elDocType.value);
    }
    if (normalizeInput && clean && rawTrim.toUpperCase() !== clean) {
      elDni.value = clean;
    }
    const valid = isFlexibleDocValid(clean, elDocType.value);
    if (showErr) {
      elDni.classList.toggle('invalid', rawTrim.length > 0 && !valid);
      elDniErr.hidden = !rawTrim.length || valid;
      if (elDniHint) {
        const looksLikeSpanishDoc = elDocType.value !== 'Pasaporte' && /^[0-9XYZ][0-9]{7}[A-Z]$/.test(clean);
        if (valid && looksLikeSpanishDoc && !isValidDniNie(clean)) {
          elDniHint.textContent = 'Revisa la letra por si hubiera una errata (puedes enviar la solicitud igualmente).';
          elDniHint.hidden = false;
        } else {
          elDniHint.hidden = true;
        }
      }
    }
    return valid;
  };

  elDni.oninput = () => {
    if (elDocType.value !== 'Pasaporte') {
      const clean = normalizeDocNumber(elDni.value, elDocType.value);
      if (/^[XYZ][0-9]/.test(clean)) elDocType.value = 'NIE';
      else if (/^[0-9]/.test(clean)) elDocType.value = 'DNI';
    }
    if (!elDniErr.hidden || (elDniHint && !elDniHint.hidden)) syncDocTypeAndValidate(true, false, true);
  };
  elDni.onblur = () => syncDocTypeAndValidate(true, true, true);
  elDocType.onchange = () => {
    elDni.placeholder = elDocType.value === 'Pasaporte'
      ? 'Ej. PAA123456'
      : (elDocType.value === 'NIE' ? 'Ej. X1234567L' : 'Ej. 12345678Z');
    if (elDni.value.trim()) syncDocTypeAndValidate(true, false, false);
  };

  elIn.oninput = updateLiveSolvency;
  renderTags();

  fm.onsubmit = async e => {
    e.preventDefault();
    if (fm.website_url && fm.website_url.value) return;
    if (!SEL.length) { notify('Selecciona al menos una vivienda disponible'); elPick.focus(); return; }
    const cleanName = elNm.value.trim().slice(0, 120);
    if (cleanName.length < 2) {
      notify('Introduce tu nombre y apellidos completos (mín. 2 caracteres)'); elNm.focus(); return;
    }
    if (!syncDocTypeAndValidate(true, true)) {
      elDni.classList.add('invalid'); elDniErr.hidden = false; elDni.focus();
      notify('Introduce un DNI, NIE o Pasaporte válido (mín. 5 caracteres)'); return;
    }
    const cleanEmail = elEm.value.trim().toLowerCase().slice(0, 160);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length < 5) {
      notify('Introduce un correo electrónico válido'); elEm.focus(); return;
    }
    const authUser = fbAuth.currentUser;
    if (authUser && !isVerifiedAdmin()) {
      if (authUser.emailVerified !== true) {
        notify('Verifica primero el correo de tu cuenta desde Área de clientes (o cierra sesión para enviar como invitado)');
        return;
      }
      const authEm = String(authUser.email || '').trim().toLowerCase();
      if (authEm && cleanEmail !== authEm) {
        notify(`Con sesión iniciada usa tu correo verificado (${authEm}) o cierra sesión para enviar con otro correo`);
        elEm.focus();
        return;
      }
    }
    const cleanPhone = elTl.value.trim().slice(0, 20);
    if (!isValidPhone(cleanPhone) || cleanPhone.length < 9) {
      notify('Introduce un teléfono de contacto válido (mín. 9 dígitos)'); elTl.focus(); return;
    }
    if (elMs.value === 'Sí' && !elMt.value.trim()) {
      notify('Indica cuántas mascotas tienes y de qué tipo'); elMt.focus(); return;
    }
    const incVal = Number(elIn.value);
    if (!Number.isFinite(incVal) || incVal < 0 || incVal > 1000000) {
      notify('Introduce unos ingresos netos mensuales válidos'); elIn.focus(); return;
    }
    if (!fm.checkValidity()) { fm.reportValidity(); return; }

    const submitBtn = fm.querySelector('button[type="submit"]');
    if (submitBtn?.disabled) return;

    const habs = [...fm.querySelectorAll('input[name="hab"]:checked')]
      .map(c => (c.value === 'nave' ? 'Nave' : String(Number(c.value))))
      .filter(v => v && v !== 'NaN');
    const resolvedDocType = ['DNI', 'NIE', 'Pasaporte'].includes(elDocType.value) ? elDocType.value : 'DNI';
    const cleanDoc = normalizeDocNumber(elDni.value, resolvedDocType).slice(0, 20);
    const payload = {
      id: generateSolId(),
      fecha: new Date().toLocaleString('es-ES'),
      nombre: cleanName,
      tipoDoc: resolvedDocType,
      dni: cleanDoc,
      email: cleanEmail,
      telefono: cleanPhone,
      adultos: Math.max(1, Math.min(10, Math.round(Number(elAd.value) || 1))),
      ninos: Math.max(0, Math.min(10, Math.round(Number(elNi.value) || 0))),
      mascotas: elMs.value === 'Sí' ? elMt.value.trim().slice(0, 160) : 'No',
      ingresos: Math.round(incVal),
      aval: ['No', 'Aval bancario', 'Avalista solvente'].includes(elAv.value) ? elAv.value : 'No',
      otrasOpciones: elOt.checked ? 'Sí' : 'No',
      habitacionesDeseadas: habs.length ? habs.join(', ') : 'Indiferente',
      comentario: elTx.value.trim().slice(0, 1200),
      selecciones: SEL.slice(0, MAX_SEL_UNITS).map(r => ({ ref: r, estado: 'En estudio' }))
    };
    if (authUser && authUser.emailVerified === true && cleanEmail === String(authUser.email || '').trim().toLowerCase() && authUser.uid) {
      payload.ownerUid = String(authUser.uid);
    }
    // firestore.rules limita promoName a 200 caracteres: varias promociones con nombres largos no deben bloquear la candidatura
    payload.promoName = String(getSolPromoLabel(payload) || '').slice(0, 200);

    const prevBtnTxt = submitBtn ? submitBtn.textContent : '';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Enviando candidatura…'; }

    const cfg = getCfg();
    const refsStr = payload.selecciones.map(s => s.ref).join(', ');

    const resumenMensaje = [
      `ID solicitud: ${payload.id}`,
      `Fecha: ${payload.fecha}`,
      `Viviendas seleccionadas: ${refsStr}`,
      `Solicitante: ${payload.nombre}`,
      `Documento: ${payload.tipoDoc} ${payload.dni}`,
      `Email: ${payload.email}`,
      `Teléfono: ${payload.telefono}`,
      `Ocupantes: ${payload.adultos} adultos, ${payload.ninos} niños`,
      `Mascotas: ${payload.mascotas}`,
      `Ingresos mensuales netos: ${payload.ingresos} €`,
      `Aval: ${payload.aval}`,
      `Habitaciones deseadas: ${payload.habitacionesDeseadas}`,
      `Acepta otras opciones: ${payload.otrasOpciones}`,
      `Comentarios: ${payload.comentario || '(Sin comentarios)'}`
    ].join('\n');

    const avisoCandidatura = resumenMensaje
      .split('\n')
      .map(l => (l.startsWith('Documento: ') ? `Documento: ${payload.tipoDoc} (número completo en la hoja de candidaturas)` : l))
      .join('\n');
    const [cloudOk, mailRes] = await Promise.all([
      cloudSaveSol(payload),
      sendContactMessage({
        tipo: 'candidatura',
        nombre: payload.nombre,
        email: payload.email,
        telefono: payload.telefono,
        referencia: `${payload.id} · ${refsStr}`.slice(0, 160),
        mensaje: avisoCandidatura,
        origen: 'Formulario de candidatura'
      }, {
        subject: `Nueva candidatura Deltacor Properties (${refsStr}) - ${payload.nombre}`,
        name: payload.nombre,
        email: payload.email,
        replyto: payload.email,
        message: resumenMensaje,
        id_solicitud: payload.id,
        fecha: payload.fecha,
        documento: `${payload.tipoDoc}: ${payload.dni}`,
        telefono: payload.telefono,
        viviendas: refsStr,
        adultos: payload.adultos,
        ninos: payload.ninos,
        mascotas: payload.mascotas,
        ingresos_mensuales: `${payload.ingresos} €`,
        aval: payload.aval,
        otras_opciones: payload.otrasOpciones,
        habitaciones_deseadas: payload.habitacionesDeseadas
      })
    ]);

    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = prevBtnTxt; }

    if (!cloudOk && !mailRes.ok) {
      notify('No se pudo enviar la candidatura ahora mismo. Comprueba tu conexión y vuelve a intentarlo.');
      return;
    }

    SOLS.unshift(payload);
    saveSessionReceipt(payload);
    if (cfg.appsScriptUrl) {
      trackBgOp(syncToGoogleSheets('upsert', payload));
    }

    notify(cloudOk && mailRes.ok
      ? `¡Candidatura ${payload.id} registrada y enviada! Redirigiendo…`
      : cloudOk
        // Guardada en la base de datos aunque falle el aviso por correo: el equipo la ve en el panel
        ? `Candidatura ${payload.id} registrada correctamente. Puedes seguirla en tu área de clientes.`
        : `Candidatura ${payload.id} enviada a Deltacor Properties. Guarda este número de referencia.`);
    const savedEmail = payload.email;
    const savedId = payload.id;
    setSel([]);
    fm.reset();
    elDni.classList.remove('invalid');
    elDniErr.hidden = true;
    if (elDniHint) elDniHint.hidden = true;
    elMw.hidden = true;
    elMt.required = false;
    setTimeout(() => {
      location.hash = 'area-clientes';
      setTimeout(() => {
        if ($('quickLookupEmail')) $('quickLookupEmail').value = savedEmail;
        if ($('quickLookupCode')) $('quickLookupCode').value = savedId;
        if ($('quickLookupEmail') && $('quickLookupCode')) $('quickLookupBtn')?.click();
      }, 80);
    }, 650);
  };
}
