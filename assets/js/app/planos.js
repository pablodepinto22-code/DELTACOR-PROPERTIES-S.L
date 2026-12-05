/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Planos (assets/js/app/planos.js)
   Plano esquemático de cada vivienda y visor de planos.
   ========================================================================== */
import { esc, isSafeImageSrc } from '../../../src/security.js';
import {
  clampPlanPan, isNaveUnit, normalizePlanPdf, PLAN_ZOOM_MAX, PLAN_ZOOM_MIN, zoomPlanAroundPoint
} from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './navegacion.js';
import { $, safeShowModal } from './utilidades.js';
import { ICO } from './tema-y-cookies.js';
import { isSameOriginHref, planPdfHref } from './catalogo.js';

function buildPlanSvgSchematic(v, { fullSize = false } = {}) {
  const m2 = Number(v.m2) || 75;
  const svgStyle = fullSize
    ? 'background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:12px'
    : 'width:100%;max-width:410px;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:10px';
  if (isNaveUnit(v)) {
    const h = Number(v.h) || 0;
    const b = Number(v.b) || 0;
    const naveLabel = String(v.planSuiteLabel || 'NAVE DIÁFANA').trim().toUpperCase();
    const zoneLabel = String(v.planLeftLabel || (v.tr ? 'OFICINA / ALMACÉN' : (v.t ? 'PATIO / MUELLE' : 'ACCESO RODADO'))).trim().toUpperCase();
    const auxLine = [h > 0 ? `${h} DESPACHO${h > 1 ? 'S' : ''}` : 'ESPACIO DIÁFANO', b > 0 ? `${b} ASEO${b > 1 ? 'S' : ''}` : ''].filter(Boolean).join(' · ');
    return `<svg viewBox="0 0 420 220" style="${svgStyle}">
        <rect x="14" y="14" width="392" height="192" fill="#f7f9f5" stroke="#2b3844" stroke-width="3"/>
        <line x1="14" y1="152" x2="406" y2="152" stroke="#2b3844" stroke-width="1.5" stroke-dasharray="5 4"/>
        <text x="210" y="76" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="800" fill="#4f7d17">${esc(naveLabel)}</text>
        <text x="210" y="96" text-anchor="middle" font-family="sans-serif" font-size="9.5" fill="#5e6b75">${esc(auxLine)} · Orientación ${esc(v.ori || 'Sur')}</text>
        <text x="210" y="114" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#5e6b75">Superficie construida: ${esc(m2)} m² · ${esc(v.ref || '')}</text>
        <text x="210" y="182" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="#2b3844">${esc(zoneLabel)}${v.g ? ' · PARKING / CARGA' : ''}</text>
      </svg>`;
  }
  const h = Number(v.h) || 2;
  const b = Number(v.b) || 1;
  const salonM2 = Number(v.planSalonM2) > 0 ? Number(v.planSalonM2) : Math.round(m2 * 0.34);
  const leftLabel = String(v.planLeftLabel || (v.t ? 'TERRAZA EXTERIOR' : 'COCINA EQUIPADA')).trim().toUpperCase();
  const suiteLabel = String(v.planSuiteLabel || 'DORMITORIO SUITE').trim().toUpperCase();
  const extraDorms = Math.max(0, h - 1);
  const dormLine = extraDorms > 0
    ? `${extraDorms} DORMITORIO${extraDorms > 1 ? 'S' : ''} + ${b} BAÑO${b > 1 ? 'S' : ''}`
    : `${b} BAÑO${b > 1 ? 'S' : ''} · ZONA SERVICIO`;
  return `<svg viewBox="0 0 420 220" style="${svgStyle}">
      <rect x="14" y="14" width="392" height="192" fill="#f7f9f5" stroke="#2b3844" stroke-width="3"/>
      <line x1="175" y1="14" x2="175" y2="206" stroke="#2b3844" stroke-width="2"/>
      <line x1="175" y1="110" x2="406" y2="110" stroke="#2b3844" stroke-width="2"/>
      <line x1="14" y1="145" x2="175" y2="145" stroke="#2b3844" stroke-width="1.5" stroke-dasharray="4 3"/>
      <text x="94" y="82" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#4f7d17">SALÓN - COMEDOR</text>
      <text x="94" y="98" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#5e6b75">${esc(salonM2)} m² · Orientación ${esc(v.ori || 'Sur')}</text>
      <text x="94" y="179" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="#2b3844">${esc(leftLabel)}</text>
      <text x="290" y="62" text-anchor="middle" font-family="sans-serif" font-size="10.5" font-weight="700" fill="#2b3844">${esc(suiteLabel)}</text>
      <text x="290" y="78" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#5e6b75">Armario empotrado · Baño</text>
      <text x="290" y="158" text-anchor="middle" font-family="sans-serif" font-size="10.5" font-weight="700" fill="#2b3844">${esc(dormLine)}</text>
      <text x="290" y="174" text-anchor="middle" font-family="sans-serif" font-size="9" fill="#5e6b75">Total construido: ${esc(m2)} m² · ${esc(v.ref || '')}</text>
    </svg>`;
}

export function buildPlanSvg(v, { allowZoomBtn = true } = {}) {
  if (!v) return '';
  const hasImg = Boolean(v.customPlanUrl && isSafeImageSrc(v.customPlanUrl));
  const pdf = normalizePlanPdf(v.planPdf);
  const pdfUrl = pdf ? planPdfHref(pdf) : '';
  const zoomBtn = allowZoomBtn && v.ref
    ? `<button type="button" class="btn g sm" data-open-plan-zoom="${esc(v.ref)}" data-plan-mode="pdf">${ICO('search')} Zoom</button>`
    : '';
  const pdfBar = pdfUrl ? `
      <div class="plan-pdf-bar">
        <div class="plan-pdf-meta">
          <span class="cert-pdf-ico" aria-hidden="true">PDF</span>
          <span class="plan-pdf-name" title="${esc(pdf.name)}">${esc(pdf.name)}</span>
        </div>
        <div class="plan-pdf-acts">
          ${zoomBtn}
          <a class="btn sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Ver PDF</a>
          <a class="btn g sm" href="${esc(pdfUrl)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar</a>
        </div>
      </div>` : '';
  if (hasImg) {
    return `<div class="custom-plan-box" style="display:flex;flex-direction:column;align-items:center;gap:8px;width:100%">
      <img src="${esc(v.customPlanUrl)}" alt="Plano técnico ${esc(v.ref)}" loading="lazy" decoding="async" style="width:100%;max-width:560px;max-height:390px;object-fit:contain;background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:6px;display:block;margin:auto">
      ${pdfBar}
      ${v.planNote ? `<div class="m" style="font-size:.78rem;text-align:center">${esc(v.planNote)}</div>` : ''}
    </div>`;
  }
  if (pdfUrl) {
    const canEmbed = isSameOriginHref(pdfUrl);
    return `<div class="custom-plan-box ${canEmbed ? 'is-pdf-only' : ''}" style="display:flex;flex-direction:column;align-items:center;gap:8px;width:100%">
      ${canEmbed
        ? `<iframe class="plan-pdf-frame" src="${esc(pdfUrl)}#toolbar=0&navpanes=0&view=FitH" title="Plano técnico ${esc(v.ref)} (PDF)" loading="lazy"></iframe>${pdfBar}`
        : `<div class="plan-pdf-card">
            <span class="cert-pdf-ico" aria-hidden="true">PDF</span>
            <b style="font-size:.94rem">Plano técnico · ${esc(v.ref || '')}</b>
            <span class="m" style="font-size:.8rem;overflow-wrap:anywhere">${esc(pdf.name)}</span>
            <div class="plan-pdf-acts" style="justify-content:center">
              <a class="btn sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Abrir plano (PDF)</a>
              <a class="btn g sm" href="${esc(pdfUrl)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar</a>
            </div>
          </div>`}
      ${v.planNote ? `<div class="m" style="font-size:.78rem;text-align:center">${esc(v.planNote)}</div>` : ''}
    </div>`;
  }
  return `<div style="display:flex;flex-direction:column;align-items:center;gap:6px;width:100%">
    ${buildPlanSvgSchematic(v)}
    ${v.planNote ? `<div class="m" style="font-size:.78rem;text-align:center">${esc(v.planNote)}</div>` : ''}
  </div>`;
}

let activePlanViewerCleanup = null;
export function openPlanViewerModal(v, { initialMode = '' } = {}) {
  if (!v) return;
  const dlg = $('dlg');
  if (!dlg) return;
  // Nunca sobrescribir un modal de edición de admin ya abierto
  if (dlg.open && !dlg.classList.contains('plan-modal')) return;
  if (activePlanViewerCleanup) {
    activePlanViewerCleanup();
    activePlanViewerCleanup = null;
  }

  const isNave = isNaveUnit(v);
  const safeRef = esc(v.ref || '');
  const hasImg = Boolean(v.customPlanUrl && isSafeImageSrc(v.customPlanUrl));
  const pdf = normalizePlanPdf(v.planPdf);
  const pdfUrl = pdf ? planPdfHref(pdf) : '';
  const canEmbedPdf = Boolean(pdfUrl && isSameOriginHref(pdfUrl));
  const hasBoth = Boolean(hasImg && pdfUrl);

  let mode = (initialMode === 'pdf' && pdfUrl)
    ? 'pdf'
    : (initialMode === 'img' && hasImg)
      ? 'img'
      : (hasImg ? 'img' : (pdfUrl ? 'pdf' : 'svg'));

  let scale = PLAN_ZOOM_MIN;
  let tx = 0;
  let ty = 0;
  let pdfZoom = 1;
  const PDF_MAX_ZOOM = 3;

  const draw = () => {
    const isPdfMode = mode === 'pdf';
    const zoomEnabled = !isPdfMode || canEmbedPdf;
    dlg.classList.add('wide', 'plan-modal');
    dlg.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
        <h3 style="margin:0;font-size:1.05rem">Plano Técnico · ${safeRef} (${isNave ? 'Nave' : `${Number(v.h)} Hab`} · ${Number(v.m2)} m²)</h3>
        <button type="button" class="icon-btn" data-close-dlg aria-label="Cerrar">✕</button>
      </div>
      <div class="plan-zoom-bar">
        ${hasBoth ? `
        <div class="plan-zoom-tabs" role="tablist" aria-label="Formato del plano">
          <button type="button" role="tab" class="plan-zoom-tab ${mode === 'img' ? 'on' : ''}" data-pz-mode="img" aria-selected="${mode === 'img'}">Imagen</button>
          <button type="button" role="tab" class="plan-zoom-tab ${mode === 'pdf' ? 'on' : ''}" data-pz-mode="pdf" aria-selected="${mode === 'pdf'}">PDF</button>
        </div>` : `<span class="m" style="font-size:.8rem;font-weight:700">${isPdfMode ? 'Documento PDF' : (hasImg ? 'Plano real' : 'Plano orientativo')}</span>`}
        ${zoomEnabled ? `
        <div class="plan-zoom-group" role="group" aria-label="Controles de zoom del plano">
          <button type="button" class="btn g sm plan-zoom-btn" id="pzOut" aria-label="Alejar" title="Alejar (−)">−</button>
          <span class="plan-zoom-lvl" id="pzLevel" aria-live="polite">100%</span>
          <button type="button" class="btn g sm plan-zoom-btn" id="pzIn" aria-label="Acercar" title="Acercar (+)">+</button>
          <button type="button" class="btn g sm" id="pzReset" title="Restablecer zoom (0)">Ajustar</button>
        </div>` : ''}
      </div>
      ${isPdfMode
        ? (canEmbedPdf
          ? `<div class="plan-zoom-stage is-pdf" id="pzStage">
              <iframe class="plan-zoom-pdf-frame" id="pzPdfFrame" src="${esc(pdfUrl)}#toolbar=1&navpanes=0&view=FitH" title="Plano técnico ${safeRef} (PDF)" style="width:100%;height:100%"></iframe>
            </div>`
          : `<div class="plan-zoom-stage" id="pzStage" style="cursor:default">
              <div class="plan-pdf-card">
                <span class="cert-pdf-ico" aria-hidden="true">PDF</span>
                <b style="font-size:.96rem">Plano técnico · ${safeRef}</b>
                <span class="m" style="font-size:.82rem;overflow-wrap:anywhere">${esc(pdf.name)}</span>
                <div class="plan-pdf-acts" style="justify-content:center">
                  <a class="btn sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Abrir plano (PDF)</a>
                  <a class="btn g sm" href="${esc(pdfUrl)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar</a>
                </div>
              </div>
            </div>`)
        : `<div class="plan-zoom-stage" id="pzStage">
            <div class="plan-zoom-content" id="pzContent">
              ${mode === 'img'
                ? `<img src="${esc(v.customPlanUrl)}" alt="Plano técnico ${safeRef}" draggable="false" decoding="async">`
                : buildPlanSvgSchematic(v, { fullSize: true })}
            </div>
          </div>`}
      ${v.planNote ? `<p class="m" style="font-size:.8rem;text-align:center;margin:8px 0 0">${esc(v.planNote)}</p>` : ''}
      ${zoomEnabled ? `<p class="plan-zoom-hint">${isPdfMode
        ? 'Usa − / + o la barra del visor PDF para ampliar con nitidez · Desplázate para recorrer el plano'
        : 'Usa − / +, la rueda del ratón o pellizco para hacer zoom · Arrastra para moverte · Doble clic para acercar'}</p>` : ''}
      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-top:12px">
        ${pdfUrl ? `<a class="btn g sm" href="${esc(pdfUrl)}" target="_blank" rel="noopener">${ICO('file')} Abrir PDF en pestaña nueva</a><a class="btn g sm" href="${esc(pdfUrl)}" download="${esc(pdf.name)}" target="_blank" rel="noopener">${ICO('download')} Descargar PDF</a>` : ''}
        <button type="button" class="btn sm" data-close-dlg>Cerrar</button>
      </div>`;

    if (!dlg.open) safeShowModal(dlg);

    dlg.querySelectorAll('[data-pz-mode]').forEach(btn => {
      btn.onclick = () => {
        const nextMode = btn.dataset.pzMode;
        if (nextMode === mode) return;
        mode = nextMode;
        scale = PLAN_ZOOM_MIN;
        tx = 0;
        ty = 0;
        pdfZoom = 1;
        draw();
      };
    });

    const stage = $('pzStage');
    const content = $('pzContent');
    const pdfFrame = $('pzPdfFrame');
    const lvlEl = $('pzLevel');
    const outBtn = $('pzOut');
    const inBtn = $('pzIn');
    const resetBtn = $('pzReset');

    const applyTransform = () => {
      if (isPdfMode) {
        if (pdfFrame && stage) {
          const prevPct = parseFloat(pdfFrame.style.width) || 100;
          const nextPct = Math.round(pdfZoom * 100);
          const ratio = nextPct / prevPct;
          const cx = stage.scrollLeft + stage.clientWidth / 2;
          const cy = stage.scrollTop + stage.clientHeight / 2;
          pdfFrame.style.width = `${nextPct}%`;
          pdfFrame.style.height = `${nextPct}%`;
          if (ratio !== 1) {
            stage.scrollLeft = Math.max(0, cx * ratio - stage.clientWidth / 2);
            stage.scrollTop = Math.max(0, cy * ratio - stage.clientHeight / 2);
          }
        }
        if (lvlEl) lvlEl.textContent = `${Math.round(pdfZoom * 100)}%`;
        if (outBtn) outBtn.disabled = pdfZoom <= 1.001;
        if (inBtn) inBtn.disabled = pdfZoom >= PDF_MAX_ZOOM - 0.001;
        if (resetBtn) resetBtn.disabled = pdfZoom <= 1.001;
        return;
      }
      if (content) {
        content.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
      }
      if (stage) {
        stage.classList.toggle('is-zoomed', scale > 1.001);
      }
      if (lvlEl) lvlEl.textContent = `${Math.round(scale * 100)}%`;
      if (outBtn) outBtn.disabled = scale <= PLAN_ZOOM_MIN + 0.001;
      if (inBtn) inBtn.disabled = scale >= PLAN_ZOOM_MAX - 0.001;
      if (resetBtn) resetBtn.disabled = scale <= PLAN_ZOOM_MIN + 0.001 && tx === 0 && ty === 0;
    };

    const zoomBy = (next, clientX = null, clientY = null) => {
      if (isPdfMode) {
        pdfZoom = Math.max(1, Math.min(PDF_MAX_ZOOM, Math.round(next * 100) / 100));
        applyTransform();
        return;
      }
      const rect = stage ? stage.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      const focalX = clientX !== null ? (clientX - rect.left - rect.width / 2) : 0;
      const focalY = clientY !== null ? (clientY - rect.top - rect.height / 2) : 0;
      const res = zoomPlanAroundPoint({
        scale, tx, ty, nextScale: next, focalX, focalY,
        stageW: rect.width, stageH: rect.height
      });
      scale = res.scale;
      tx = res.tx;
      ty = res.ty;
      applyTransform();
    };

    const resetZoom = () => {
      if (isPdfMode) {
        pdfZoom = 1;
        if (stage) { stage.scrollLeft = 0; stage.scrollTop = 0; }
      } else {
        scale = PLAN_ZOOM_MIN;
        tx = 0;
        ty = 0;
      }
      applyTransform();
    };

    if (inBtn) inBtn.onclick = () => zoomBy(isPdfMode ? pdfZoom + 0.25 : scale + 0.5);
    if (outBtn) outBtn.onclick = () => zoomBy(isPdfMode ? pdfZoom - 0.25 : scale - 0.5);
    if (resetBtn) resetBtn.onclick = resetZoom;

    if (!isPdfMode && stage) {
      stage.addEventListener('wheel', e => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        zoomBy(scale * factor, e.clientX, e.clientY);
      }, { passive: false });

      stage.addEventListener('dblclick', e => {
        e.preventDefault();
        if (scale > 1.05) resetZoom();
        else zoomBy(2.25, e.clientX, e.clientY);
      });

      const pointers = new Map();
      let dragStart = null;
      let pinchStart = null;

      stage.addEventListener('pointerdown', e => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        try { stage.setPointerCapture(e.pointerId); } catch {}
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 1) {
          pinchStart = null;
          if (scale > 1.001) {
            dragStart = { x: e.clientX, y: e.clientY, tx, ty };
            stage.classList.add('is-dragging');
          }
        } else if (pointers.size === 2) {
          dragStart = null;
          stage.classList.remove('is-dragging');
          const [p1, p2] = [...pointers.values()];
          pinchStart = {
            dist: Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1,
            midX: (p1.x + p2.x) / 2,
            midY: (p1.y + p2.y) / 2,
            scale,
            tx,
            ty
          };
        }
      });

      stage.addEventListener('pointermove', e => {
        if (!pointers.has(e.pointerId)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const rect = stage.getBoundingClientRect();
        if (pointers.size === 2 && pinchStart) {
          const [p1, p2] = [...pointers.values()];
          const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
          const midX = (p1.x + p2.x) / 2;
          const midY = (p1.y + p2.y) / 2;
          const res = zoomPlanAroundPoint({
            scale: pinchStart.scale,
            tx: pinchStart.tx + (midX - pinchStart.midX),
            ty: pinchStart.ty + (midY - pinchStart.midY),
            nextScale: pinchStart.scale * (dist / pinchStart.dist),
            focalX: midX - rect.left - rect.width / 2,
            focalY: midY - rect.top - rect.height / 2,
            stageW: rect.width,
            stageH: rect.height
          });
          scale = res.scale;
          tx = res.tx;
          ty = res.ty;
          applyTransform();
          return;
        }
        if (pointers.size === 1 && dragStart && scale > 1.001) {
          const clamped = clampPlanPan(
            dragStart.tx + (e.clientX - dragStart.x),
            dragStart.ty + (e.clientY - dragStart.y),
            scale, rect.width, rect.height
          );
          tx = clamped.tx;
          ty = clamped.ty;
          applyTransform();
        }
      });

      const endPointer = e => {
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinchStart = null;
        if (pointers.size === 1 && scale > 1.001) {
          const [rem] = [...pointers.values()];
          dragStart = { x: rem.x, y: rem.y, tx, ty };
        } else {
          dragStart = null;
          stage.classList.remove('is-dragging');
        }
      };
      stage.addEventListener('pointerup', endPointer);
      stage.addEventListener('pointercancel', endPointer);
    }

    applyTransform();
  };

  const onKey = e => {
    if (!dlg.open || !dlg.classList.contains('plan-modal')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); $('pzIn')?.click(); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); $('pzOut')?.click(); }
    else if (e.key === '0') { e.preventDefault(); $('pzReset')?.click(); }
  };
  const cleanup = () => {
    document.removeEventListener('keydown', onKey);
    dlg.removeEventListener('close', cleanup);
    dlg.classList.remove('plan-modal', 'wide');
    if (activePlanViewerCleanup === cleanup) activePlanViewerCleanup = null;
  };
  activePlanViewerCleanup = cleanup;
  document.addEventListener('keydown', onKey);
  dlg.addEventListener('close', cleanup, { once: true });

  draw();
}
