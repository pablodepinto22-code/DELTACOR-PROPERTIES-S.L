/* ==========================================================================
   DELTACOR PROPERTIES S.L. · Chat y calculadora (assets/js/app/chat.js)
   Botón flotante de contacto: consultas rápidas y calculadora de solvencia.
   ========================================================================== */
import { maxRentForIncome, meetsSolvency, minIncomeForRent, SOLVENCY_MAX_RENT_PCT } from '../../../src/config.js';
import { isNaveUnit } from '../../../src/units.js';
// El módulo anterior, antes que los demás de assets/js/app/: así se ejecutan en el mismo orden que cuando eran un solo archivo
import './enrutador.js';
import {
  $, checkRateLimit, eur, fmtNum, fmtPct, notify, safeDecodeParam, safeGetJson, safeSetItem,
  sendContactMessage, solvencyVerdict
} from './utilidades.js';
import { LOGO, syncCookieOffset } from './tema-y-cookies.js';
import { CURRENT_USER, isVerifiedAdmin } from './sesion.js';
import {
  getPublicUnits, isUnitBookable, isUnitPublic, unitOrigin, unitPlaceLabel, unitRoomsShort, V
} from './catalogo.js';
import { closeClientMenu } from './cabecera.js';
import { floorFullLabel, stLabel } from './tarjetas.js';

/* ==========================================================================
   ASISTENTE FLOTANTE: CHATBOT CALCULADORA + CONSULTAS RÁPIDAS (WEB3FORMS)
   ========================================================================== */
const CHAT_STORAGE_KEY = 'inv-chat-history-v1';
const CHAT_USER_KEY = 'inv-chat-user-v1';
const CALC_STORAGE_KEY = 'inv-calc-history-v1';
const CHAT_QUICK_PROMPTS = [
  '¿Cuáles son los requisitos de solvencia y documentación para alquilar?',
  '¿Las viviendas incluyen plaza de garaje y terraza?',
  '¿Cuándo son las próximas visitas y la fecha prevista de entrega?',
  '¿Qué pisos de 2 o 3 habitaciones siguen disponibles ahora mismo?'
];
const CALC_QUICK_ACTIONS = [
  { label: 'Cobro 2.400 € en 14 pagas, ¿qué piso encaja?', query: 'Cobro 2.400 € en 14 pagas' },
  { label: 'Gastos de entrada y fianza para 1.100 €/mes', query: 'Entrada para 1.100 €' },
  { label: 'Dividir 1.250 €/mes entre 2 + 140 € gastos', query: 'Dividir 1.250 € entre 2 con 140 € de gastos' },
  { label: 'Comparar pisos libres de 2, 3 y 4 hab.', query: 'Comparar pisos disponibles por habitaciones' }
];

function stripEsThousands(str) {
  let prev;
  let out = String(str || '');
  do {
    prev = out;
    out = out.replace(/(\d)\.(\d{3})(?=\D|$)/g, '$1$2');
  } while (out !== prev);
  return out;
}

/* Evaluador aritmético seguro (sin eval / Function) con límite de profundidad */
function safeEvalMath(raw) {
  const src = String(raw || '');
  if (src.length > 140) return null;
  let cleaned = stripEsThousands(
    src
      .replace(/€/g, '')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
  )
    .replace(/,/g, '.')
    .trim();

  // Soporta "15% de 1200" -> "(15/100)*1200"
  const pctOf = cleaned.match(/^(\d+(?:\.\d+)?)\s*%\s*de\s*(\d+(?:\.\d+)?)$/i);
  if (pctOf) {
    cleaned = `(${pctOf[1]}/100)*${pctOf[2]}`;
  } else {
    // Soporta "1100 + 10%" o "1100 - 15%"
    cleaned = cleaned.replace(/(\d+(?:\.\d+)?)\s*([+-])\s*(\d+(?:\.\d+)?)%/g, '($1 $2 ($1 * $3 / 100))');
  }

  if (!cleaned || cleaned.length > 200 || !/^[0-9+\-*/().\s]+$/.test(cleaned)) return null;
  if (!/[+\-*/]/.test(cleaned)) return null;

  const tokens = cleaned.match(/\d+(?:\.\d+)?|[+\-*/()]/g);
  if (!tokens || tokens.length > 80 || tokens.join('') !== cleaned.replace(/\s+/g, '')) return null;

  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr() {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }
  function parseTerm() {
    let val = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const rhs = parseFactor();
      if (op === '/') {
        if (rhs === 0) throw new Error('div0');
        val /= rhs;
      } else {
        val *= rhs;
      }
    }
    return val;
  }
  function parseFactor() {
    if (++depth > 16) throw new Error('depth');
    try {
      if (peek() === '+') { consume(); return parseFactor(); }
      if (peek() === '-') { consume(); return -parseFactor(); }
      if (peek() === '(') {
        consume();
        const val = parseExpr();
        if (consume() !== ')') throw new Error('paren');
        return val;
      }
      const tok = consume();
      const num = Number(tok);
      if (!Number.isFinite(num)) throw new Error('nan');
      return num;
    } finally {
      depth--;
    }
  }

  try {
    const result = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

function extractCalcAmounts(text) {
  const normalized = stripEsThousands(
    String(text || '')
      .replace(/\bref[-\s]?\d{1,3}\b/gi, ' ')
      .replace(/\b(?:12|14)\s*pagas?\b/gi, ' ')
      .replace(/\b[1-9]\s*(?:hab(?:itaciones)?|dorm(?:itorios)?|cuartos?)\b/gi, ' ')
      .replace(/\b(?:entre|para)\s*\d+\s*(?:personas?|inquilinos?|titulares?|compa[nñ]eros?)?\b/gi, ' ')
      .replace(/\b\d+\s*(?:personas?|inquilinos?|titulares?|meses)\b/gi, ' ')
  ).replace(/(\d),(\d{1,2})(?=\D|$)/g, '$1.$2');
  const matches = normalized.match(/\d+(?:\.\d+)?/g) || [];
  return matches.map(Number).filter(n => Number.isFinite(n) && n > 0);
}

function fmtCalcNum(n) {
  const rounded = Math.round(n * 100) / 100;
  return fmtNum(rounded, { maximumFractionDigits: 2 });
}

export function initFloatingChat() {
  const fab = $('chatFab');
  const panel = $('chatPanel');
  const backdrop = $('chatBackdrop');
  const closeBtn = $('chatClose');
  const clearBtn = $('chatClear');
  const titleEl = $('chatTitle');
  const subEl = $('chatSubtitle');
  const tabCalc = $('chatTabCalc');
  const tabMail = $('chatTabMail');
  const paneCalc = $('chatPaneCalc');
  const paneMail = $('chatPaneMail');
  const calcBody = $('calcBody');
  const calcForm = $('calcForm');
  const calcInput = $('calcInput');
  const calcSimBox = $('calcSimBox');
  const calcSimToggle = $('calcSimToggle');
  const calcSimForm = $('calcSimForm');
  const simIncome = $('simIncome');
  const simPagas = $('simPagas');
  const simPeople = $('simPeople');
  const simHabs = $('simHabs');
  const body = $('chatBody');
  const form = $('chatForm');
  const nameIn = $('chatName');
  const emailIn = $('chatEmail');
  const phoneIn = $('chatPhone');
  const msgIn = $('chatMsg');
  const sendBtn = $('chatSend');
  const errBox = $('chatErr');
  const idSummary = $('chatIdSummary');
  const idSummaryText = $('chatIdSummaryText');
  const editIdBtn = $('chatEditId');
  const idFields = $('chatIdFields');
  const ctxBar = $('chatCtx');
  const ctxText = $('chatCtxText');
  const ctxUnlink = $('chatCtxUnlink');
  const chatLogo = $('chatLogo');
  if (!fab || !panel || !form || !calcForm) return;

  if (chatLogo) chatLogo.innerHTML = LOGO();

  let isOpen = false;
  let activeTab = 'calc';
  let isSending = false;
  let linkedRef = '';
  let unlinkedManually = false;
  let editingIdentity = true;
  let lastCalcIncome = 0;

  const ALLOWED_CHAT_ROLES = new Set(['user', 'ok', 'err', 'bot']);
  const loadHistory = () => {
    const parsed = safeGetJson(sessionStorage, CHAT_STORAGE_KEY, []);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(item => item && typeof item.text === 'string' && ALLOWED_CHAT_ROLES.has(item.role))
      .slice(-20)
      .map(item => ({ role: item.role, text: item.text.slice(0, 1500), time: typeof item.time === 'string' ? item.time.slice(0, 16) : '' }));
  };
  let history = loadHistory();

  const loadCalcHistory = () => {
    const parsed = safeGetJson(sessionStorage, CALC_STORAGE_KEY, []);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => item && (item.role === 'user' || item.role === 'calc')).slice(-24);
  };
  let calcHistory = loadCalcHistory();

  const saveHistory = () => safeSetItem(sessionStorage, CHAT_STORAGE_KEY, JSON.stringify(history.slice(-20)));
  const saveCalcHistory = () => safeSetItem(sessionStorage, CALC_STORAGE_KEY, JSON.stringify(calcHistory.slice(-24)));
  const loadSavedContact = () => safeGetJson(sessionStorage, CHAT_USER_KEY, {});

  const prefillIdentity = () => {
    const saved = loadSavedContact();
    if (!nameIn.value.trim()) nameIn.value = saved.name || (CURRENT_USER?.name || '');
    if (!emailIn.value.trim()) emailIn.value = saved.email || (CURRENT_USER?.email || '');
    if (!phoneIn.value.trim() && saved.phone) phoneIn.value = saved.phone;
    if (history.some(m => m.role === 'user') && nameIn.value.trim() && emailIn.value.trim()) {
      editingIdentity = false;
    }
    syncIdentityView();
  };

  const syncIdentityView = () => {
    const hasContact = Boolean(nameIn.value.trim() && emailIn.value.trim());
    const compact = !editingIdentity && hasContact;
    idSummary.hidden = !compact;
    idFields.hidden = compact;
    if (compact) {
      idSummaryText.textContent = `${nameIn.value.trim()} · ${emailIn.value.trim()}`;
    }
  };

  const formatNow = () => {
    const d = new Date();
    return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  };

  const syncFloatingOffsets = () => {
    const cmpBar = $('compareBar');
    const waFab = $('waFab');
    const igFab = $('igFab');
    const cmpActive = Boolean(cmpBar && !cmpBar.hidden);
    fab.classList.toggle('has-cmp', cmpActive);
    waFab?.classList.toggle('has-cmp', cmpActive);
    igFab?.classList.toggle('has-cmp', cmpActive);
    panel.classList.toggle('has-cmp', cmpActive);
    syncCookieOffset();
  };

  const syncClearButton = () => {
    clearBtn.hidden = activeTab === 'calc' ? calcHistory.length === 0 : history.length === 0;
  };

  const setActiveTab = tab => {
    activeTab = tab === 'mail' ? 'mail' : 'calc';
    const isCalc = activeTab === 'calc';
    tabCalc.classList.toggle('on', isCalc);
    tabMail.classList.toggle('on', !isCalc);
    tabCalc.setAttribute('aria-selected', String(isCalc));
    tabMail.setAttribute('aria-selected', String(!isCalc));
    paneCalc.hidden = !isCalc;
    paneMail.hidden = isCalc;
    titleEl.textContent = isCalc ? 'Calculadora · Deltacor' : 'Consultas · Deltacor';
    subEl.textContent = isCalc
      ? 'Solvencia (renta ≤ 40 %), pagas, fianza y cuotas al instante'
      : 'Respuesta directa por correo · Alquiler directo';
    syncClearButton();
    if (isOpen) {
      setTimeout(() => {
        if (isCalc) {
          calcBody.scrollTop = calcHistory.length ? calcBody.scrollHeight : 0;
          if (window.innerWidth > 768) calcInput.focus();
        } else {
          body.scrollTop = history.length ? body.scrollHeight : 0;
          if (window.innerWidth > 768) {
            if (!editingIdentity) msgIn.focus();
            else if (!nameIn.value.trim()) nameIn.focus();
            else if (!emailIn.value.trim()) emailIn.focus();
            else msgIn.focus();
          }
        }
      }, 40);
    }
  };

  const syncRouteContext = () => {
    const raw = location.hash.slice(1) || 'inicio';
    const [routeName, rawParam] = raw.split('/');
    const param = safeDecodeParam(rawParam || '').trim().toUpperCase();
    if (routeName === 'ficha' && param) {
      const unit = V.find(v => String(v.ref || '').toUpperCase() === param);
      if (unit && (isUnitPublic(unit) || isVerifiedAdmin()) && (!unlinkedManually || linkedRef !== unit.ref)) {
        if (linkedRef !== unit.ref) unlinkedManually = false;
        linkedRef = unit.ref;
        ctxText.textContent = '';
        const prefix = document.createTextNode('Vivienda activa: ');
        const strong = document.createElement('b');
        strong.textContent = `${unit.ref} · ${unitRoomsShort(unit)} (${eur(unit.r)}/mes)`;
        ctxText.append(prefix, strong);
        ctxBar.hidden = false;
        return;
      }
    }
    if (routeName !== 'ficha') {
      linkedRef = '';
      unlinkedManually = false;
      ctxBar.hidden = true;
    }
  };

  const setError = msg => {
    if (!msg) {
      errBox.textContent = '';
      errBox.hidden = true;
    } else {
      errBox.textContent = msg;
      errBox.hidden = false;
    }
  };

  const handoffToMail = summaryText => {
    msgIn.value = summaryText;
    setError('');
    setActiveTab('mail');
  };

  /* Simulación completa por ingresos (soporta 12 pagas, 14 pagas, anual, personas y filtro habitaciones) */
  function buildIncomeSimulation({ rawAmount, pagasMode = '12', people = 1, habFilter = 0, labelOverride = '' }) {
    const availAll = V.filter(isUnitBookable).sort((a, b) => a.r - b.r);
    const availUnits = habFilter ? availAll.filter(v => v.h === habFilter) : availAll;

    let monthlyIncome = rawAmount;
    let sourceLabel = labelOverride || 'Ingresos netos mensuales (12 pagas)';
    if (pagasMode === '14') {
      monthlyIncome = (rawAmount * 14) / 12;
      sourceLabel = `${eur(Math.round(rawAmount))}/mes en 14 pagas (prorrateado)`;
    } else if (pagasMode === 'anual') {
      monthlyIncome = rawAmount / 12;
      sourceLabel = `${eur(Math.round(rawAmount))}/año (÷ 12 meses)`;
    }

    const monthlyRounded = Math.round(monthlyIncome);
    lastCalcIncome = monthlyRounded;

    const maxDirect = maxRentForIncome(monthlyRounded);
    const matching = availUnits.filter(v => meetsSolvency(monthlyRounded, v.r));
    const refRent = matching.length ? matching[matching.length - 1].r : maxDirect;

    const rows = [
      { label: sourceLabel, value: `${eur(monthlyRounded)}/mes` },
      { label: `Renta máxima (${SOLVENCY_MAX_RENT_PCT}% de tus ingresos)`, value: `${eur(maxDirect)}/mes`, em: true },
      { label: 'Entrada estimada (1.er mes + fianza + garantía)', value: eur(refRent * 3) },
      { label: 'Margen libre mensual tras renta máx.', value: `${eur(monthlyRounded - maxDirect)}/mes` }
    ];

    if (people > 1) {
      rows.push({
        label: `Cuota orientativa por persona (${people} pers.)`,
        value: `${fmtCalcNum(refRent / people)} €/mes · entrada ${fmtCalcNum((refRent * 3) / people)} €`
      });
    }

    rows.push({
      label: habFilter ? `Disponibles de ${habFilter} hab. compatibles` : 'Viviendas disponibles compatibles',
      value: `${matching.length}`
    });

    let status;
    if (matching.length > 0) {
      status = {
        cls: 'ok',
        text: `Cumples la solvencia en ${matching.length} ${matching.length === 1 ? 'vivienda disponible' : 'viviendas disponibles'}${habFilter ? ` de ${habFilter} hab.` : ''} (desde ${eur(matching[0].r)}/mes): la renta no supera el ${SOLVENCY_MAX_RENT_PCT}% de tus ingresos.`
      };
    } else {
      const cheapest = availUnits[0] || availAll[0];
      status = {
        cls: cheapest ? 'warn' : 'bad',
        text: cheapest
          ? `Tu renta máxima es ${eur(maxDirect)}/mes. La vivienda libre más económica${habFilter && availUnits.length ? ` de ${habFilter} hab.` : ''} es ${cheapest.ref} (${eur(cheapest.r)}/mes) y requiere ingresos de al menos ${eur(minIncomeForRent(cheapest.r))}/mes: puedes sumarlos con un cotitular o aportar aval.`
          : 'Actualmente no hay viviendas libres en ese rango.'
      };
    }

    const bestUnits = matching.slice(0, 4).map(u => ({ ref: u.ref, h: u.h, m2: u.m2, r: u.r }));
    return {
      title: habFilter ? `Simulación de solvencia · ${habFilter} habitaciones` : 'Simulación de solvencia y cuotas',
      rows,
      status,
      units: bestUnits,
      handoff: `Hola, con unos ingresos equivalentes a ${eur(monthlyRounded)}/mes (renta máxima del ${SOLVENCY_MAX_RENT_PCT}%: ${eur(maxDirect)}/mes${people > 1 ? `, para ${people} personas` : ''}${habFilter ? `, buscando ${habFilter} habitaciones` : ''}) me gustaría consultar las viviendas disponibles que mejor encajan.`
    };
  }

  /* Motor instantáneo de cálculos inmobiliarios y aritméticos (100% local, sin dependencias externas) */
  function evaluateCalcQuery(rawQuery) {
    const q = String(rawQuery || '').trim();
    const low = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const activeUnit = linkedRef ? V.find(v => v.ref === linkedRef) : null;
    const availUnits = V.filter(isUnitBookable).sort((a, b) => a.r - b.r);

    // 1. Expresión aritmética pura o porcentaje (ej: "1200 * 12", "(1800 + 1600) / 3", "15% de 1200")
    const mathVal = safeEvalMath(q);
    if (mathVal !== null) {
      const rows = [
        { label: 'Operación', value: q },
        { label: 'Resultado', value: fmtCalcNum(mathVal), em: true }
      ];
      if (mathVal >= 1500 && mathVal <= 25000) {
        rows.push({ label: `Si son ingresos/mes → renta máx. (${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(maxRentForIncome(mathVal))}/mes` });
      } else if (mathVal >= 600 && mathVal < 1500) {
        rows.push({ label: 'Coste anual (× 12 meses)', value: eur(Math.round(mathVal * 12)) });
        rows.push({ label: 'Entrada a la firma (× 3 meses)', value: eur(Math.round(mathVal * 3)) });
        rows.push({ label: `Si es la renta → ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(minIncomeForRent(mathVal))}/mes` });
      }
      return {
        title: 'Resultado del cálculo',
        rows,
        handoff: `Hola, he realizado el cálculo (${q} = ${fmtCalcNum(mathVal)}) y me gustaría consultar opciones disponibles en Deltacor Properties.`
      };
    }

    // 2. Referencia concreta (REF-XX o referencias personalizadas de cualquier promoción) y habitaciones
    const visibleUnits = V.filter(v => isUnitPublic(v) || isVerifiedAdmin());
    const qUpper = q.toUpperCase();
    let foundUnit = null;
    let qForAmounts = q;
    const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const byRefLen = [...visibleUnits].sort((a, b) => String(b.ref || '').length - String(a.ref || '').length);
    for (const u of byRefLen) {
      const refKey = String(u.ref || '').trim().toUpperCase();
      if (!refKey) continue;
      const re = new RegExp(`(^|[^A-Z0-9])${escRe(refKey)}($|[^A-Z0-9])`, 'i');
      if (re.test(qUpper)) {
        foundUnit = u;
        qForAmounts = q.replace(new RegExp(escRe(refKey), 'ig'), ' ');
        break;
      }
    }
    if (!foundUnit) {
      const refMatch = q.match(/\bREF[-\s]?(\d{1,3})\b/i);
      if (refMatch) {
        const refRawNum = String(Number(refMatch[1]));
        const refPadded = `REF-${refRawNum.padStart(2, '0')}`;
        const refExact = `REF-${refRawNum}`;
        foundUnit = visibleUnits.find(v => v.ref === refPadded || v.ref === refExact) || null;
      }
    }
    const habMatch = low.match(/\b([1-9])\s*(?:hab(?:itaciones)?|dorm(?:itorios)?|cuartos?)\b/);
    const targetH = habMatch ? Number(habMatch[1]) : 0;
    const has14Pagas = /\b14\s*pagas?\b/.test(low);
    const isAnnual = /\b(anual|anuales|al ano|al año|por ano|por año)\b/.test(low);

    // 3. Reparto entre varias personas (con soporte de gastos/suministros opcionales)
    const splitMatch = low.match(/(?:entre|para|dividir\s+entre|compartir\s+entre)\s*(\d+)\b/);
    if (splitMatch || /\b(dividir|compartir|por persona|compañer|companer)\b/.test(low)) {
      const people = Math.min(8, Math.max(2, Number(splitMatch ? splitMatch[1] : 2)));
      const nums = extractCalcAmounts(qForAmounts);
      const rentNums = nums.filter(n => n >= 400);
      const extraNums = nums.filter(n => n >= 20 && n < 400);
      const targetUnit = foundUnit || activeUnit || availUnits[0];
      const rent = rentNums[0] || (targetUnit ? targetUnit.r : 1150);
      const extras = /\b(gasto|suministr|luz|agua|internet|wifi|factura)\b/.test(low) ? (extraNums[0] || 0) : 0;
      const totalMonthly = rent + extras;
      const perPerson = totalMonthly / people;
      const totalEntry = rent * 3;
      const entryPerPerson = totalEntry / people;
      const rows = [
        { label: 'Alquiler mensual total', value: `${eur(rent)}/mes` },
        ...(extras ? [{ label: 'Suministros / gastos añadidos', value: `${eur(extras)}/mes` }] : []),
        { label: `Cuota mensual por persona (${people} pers.)`, value: `${fmtCalcNum(perPerson)} €/mes`, em: true },
        { label: 'Total a la firma (1.er mes + fianza + garantía)', value: eur(totalEntry) },
        { label: 'Entrada inicial por persona', value: `${fmtCalcNum(entryPerPerson)} €` },
        { label: `Ingresos conjuntos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(minIncomeForRent(rent))}/mes · ${fmtCalcNum(minIncomeForRent(rent) / people)} € por persona` }
      ];
      return {
        title: `Reparto de ${eur(rent)}/mes entre ${people} personas`,
        rows,
        units: targetUnit && !rentNums[0] ? [{ ref: targetUnit.ref, h: targetUnit.h, m2: targetUnit.m2, r: targetUnit.r }] : [],
        handoff: `Hola, estamos valorando compartir un alquiler de ${eur(rent)}/mes entre ${people} personas (${fmtCalcNum(perPerson)} €/persona${extras ? ` incluyendo ${eur(extras)} de gastos` : ''}). ¿Qué viviendas disponibles nos recomendáis?`
      };
    }

    // 4. Comparación directa ingresos vs alquiler concreto (ej: "gano 3000 y el piso cuesta 1050")
    const allNums = extractCalcAmounts(qForAmounts);
    if (!foundUnit && allNums.length >= 2 && /\b(sobra|queda|esfuerzo|cuesta|piso de|alquiler de|renta de)\b/.test(low)) {
      const sorted = [...allNums].sort((a, b) => b - a);
      const incomeRaw = sorted[0];
      const rentVal = sorted[sorted.length - 1];
      if (incomeRaw >= 1200 && rentVal >= 500 && rentVal < incomeRaw) {
        const income = has14Pagas ? Math.round((incomeRaw * 14) / 12) : (isAnnual && incomeRaw > 12000 ? Math.round(incomeRaw / 12) : incomeRaw);
        const verdict = solvencyVerdict(rentVal, income);
        const leftover = income - rentVal;
        const req = minIncomeForRent(rentVal);
        return {
          title: `Esfuerzo financiero · ${eur(rentVal)}/mes`,
          rows: [
            { label: has14Pagas ? 'Ingresos mensuales prorrateados (14 pagas)' : 'Ingresos netos mensuales', value: `${eur(income)}/mes` },
            { label: 'Renta mensual del alquiler', value: `${eur(rentVal)}/mes` },
            { label: 'Porcentaje de esfuerzo', value: `${fmtPct(verdict.pct)} de tus ingresos (máx. ${SOLVENCY_MAX_RENT_PCT}%)`, em: true },
            { label: 'Te sobra al mes tras alquiler', value: `${eur(leftover)}/mes`, em: true },
            { label: 'Coste entrada a la firma (3 meses)', value: eur(rentVal * 3) },
            { label: `Ingresos mínimos para esta renta (≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(req)}/mes` }
          ],
          status: { cls: verdict.cls, text: verdict.text },
          handoff: `Hola, con unos ingresos de ${eur(income)}/mes estoy valorando un alquiler de ${eur(rentVal)}/mes (esfuerzo ${fmtPct(verdict.pct)}). ¿Qué viviendas disponibles encajan?`
        };
      }
    }

    // 5. Ficha o simulación de una referencia concreta (REF-XX o vivienda activa)
    if (foundUnit || (activeUnit && /\b(esta vivienda|este piso|ficha|encaj|solvencia|entrada|fianza|gano|cobro|sueldo|ingres)\b/.test(low))) {
      const unit = foundUnit || activeUnit;
      const nums = extractCalcAmounts(qForAmounts).filter(n => n >= 500);
      let income = nums.length ? nums.reduce((a, b) => a + b, 0) : lastCalcIncome;
      if (nums.length) {
        if (has14Pagas) income = Math.round((income * 14) / 12);
        else if (isAnnual && income > 10000) income = Math.round(income / 12);
        lastCalcIncome = income;
      }
      const entrada = unit.r * 3; // 1.er mes + fianza + garantía (no es la solvencia)
      const reqIncome = minIncomeForRent(unit.r);
      const pm2 = unit.m2 > 0 ? (unit.r / unit.m2).toFixed(1) : '0.0';
      const rows = [
        { label: isNaveUnit(unit) ? 'Nave' : 'Vivienda', value: [unitPlaceLabel(unit), unitRoomsShort(unit), `${unit.m2} m²`].filter(Boolean).join(' · ') },
        { label: unit.g ? 'Renta mensual (garaje incl.)' : 'Renta mensual', value: `${eur(unit.r)}/mes (${pm2} €/m²)`, em: true },
        { label: 'Firma (1.er mes + fianza + garantía)', value: eur(entrada) },
        { label: 'Coste anual (12 meses)', value: eur(unit.r * 12) },
        { label: `Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(reqIncome)}/mes` }
      ];
      let status = null;
      if (income > 0) {
        const verdict = solvencyVerdict(unit.r, income);
        rows.push({ label: `Esfuerzo con ${eur(income)}/mes`, value: `${fmtPct(verdict.pct)} · sobran ${eur(income - unit.r)}/mes`, em: true });
        status = { cls: verdict.cls, text: verdict.text };
      }
      return {
        title: `${unit.ref} · ${stLabel(unit.st)}`,
        rows,
        status,
        units: [{ ref: unit.ref, h: unit.h, m2: unit.m2, r: unit.r }],
        handoff: `Hola, he calculado las condiciones de ${unit.ref} (${eur(unit.r)}/mes, entrada ${eur(entrada)})${income ? ` con ingresos de ${eur(income)}/mes` : ''} y me gustaría recibir más información.`
      };
    }

    // 6. Gastos de entrada, fianza, garantía o coste anual
    if (/\b(entrada|fianza|garantia|firma|inicial|deposito|desembolso)\b/.test(low)) {
      const nums = extractCalcAmounts(qForAmounts).filter(n => n >= 400);
      const unitForEntry = !nums.length ? (activeUnit || availUnits[0]) : null;
      const rent = nums[0] || (unitForEntry ? unitForEntry.r : 1100);
      const total = rent * 3;
      const nearUnits = availUnits.filter(u => Math.abs(u.r - rent) <= 120).slice(0, 3).map(u => ({ ref: u.ref, h: u.h, m2: u.m2, r: u.r }));
      return {
        title: `Desglose de entrada para ${eur(rent)}/mes`,
        rows: [
          { label: '1.ª mensualidad', value: eur(rent) },
          { label: 'Fianza legal (1 mes · AVS Madrid)', value: eur(rent) },
          { label: 'Garantía adicional (1 mes)', value: eur(rent) },
          { label: 'Total estimado a la firma (3 meses)', value: eur(total), em: true },
          { label: 'Coste anual de renta (12 meses)', value: eur(rent * 12) },
          { label: `Ingresos mínimos (renta ≤ ${SOLVENCY_MAX_RENT_PCT}%)`, value: `${eur(minIncomeForRent(rent))}/mes`, em: true }
        ],
        units: unitForEntry ? [{ ref: unitForEntry.ref, h: unitForEntry.h, m2: unitForEntry.m2, r: unitForEntry.r }] : nearUnits,
        handoff: `Hola, he calculado los gastos de entrada para una renta de ${eur(rent)}/mes (total estimado ${eur(total)}) y me gustaría confirmar condiciones.`
      };
    }

    // 7. Comparativa de viviendas disponibles por habitaciones (cuando no se indica salario)
    if ((targetH || /\b(habitacion|dormitorio|precio|barat|disponible|catalogo|compar)\b/.test(low)) && !allNums.some(n => n >= 600)) {
      const dynGroups = [...new Set(availUnits.map(v => Number(v.h)).filter(n => n > 0))].sort((a, b) => a - b);
      const groups = targetH ? [targetH] : (dynGroups.length ? dynGroups : [2, 3, 4]);
      const rows = [];
      groups.forEach(h => {
        const list = availUnits.filter(v => Number(v.h) === h);
        if (list.length) {
          const minR = list[0].r;
          const maxR = list[list.length - 1].r;
          const avgR = Math.round(list.reduce((s, u) => s + u.r, 0) / list.length);
          const range = minR === maxR ? `${eur(minR)}/mes` : `${eur(minR)} – ${eur(maxR)}/mes`;
          rows.push({
            label: `${h} hab. (${list.length} libres · media ${eur(avgR)})`,
            value: `${range} · ingresos desde ${eur(minIncomeForRent(minR))}`
          });
        } else {
          rows.push({ label: `${h} hab.`, value: 'Sin unidades libres ahora' });
        }
      });
      const sample = (targetH ? availUnits.filter(v => Number(v.h) === targetH) : availUnits)
        .slice(0, 4)
        .map(u => ({ ref: u.ref, h: u.h, m2: u.m2, r: u.r }));
      return {
        title: targetH ? `Disponibles de ${targetH} habitaciones` : 'Comparativa de viviendas disponibles',
        text: 'Precios en vivo de las viviendas activas de Deltacor Properties:',
        rows,
        units: sample,
        handoff: `Hola, he revisado los precios de viviendas ${targetH ? `de ${targetH} habitaciones` : 'disponibles'} en Deltacor Properties y me gustaría consultar disponibilidad.`
      };
    }

    // 8. Ingresos mensuales / 14 pagas / salario anual -> Simulación completa de solvencia (renta ≤ 40 %)
    if (allNums.length > 0) {
      const totalRaw = allNums.reduce((sum, n) => sum + n, 0);
      if (totalRaw < 400) {
        return {
          title: 'Indica tus ingresos o una renta',
          text: 'Usa el simulador superior o escribe tus ingresos netos (ej: "2.400 en 14 pagas", "3.200 €" o "1.800 + 1.500").'
        };
      }
      const pagasMode = has14Pagas ? '14' : (isAnnual || totalRaw >= 15000 ? 'anual' : '12');
      const labelOverride = allNums.length > 1 && pagasMode === '12'
        ? `Ingresos sumados (${allNums.map(eur).join(' + ')})`
        : '';
      return buildIncomeSimulation({
        rawAmount: totalRaw,
        pagasMode,
        people: allNums.length > 1 ? allNums.length : 1,
        habFilter: targetH,
        labelOverride
      });
    }

    // 9. Guía rápida de ejemplos
    return {
      title: '¿Qué puedes calcular aquí?',
      text: 'Usa el simulador rápido de arriba o escribe cualquier consulta:',
      rows: [
        { label: 'Ingresos 12 o 14 pagas', value: '"2.400 en 14 pagas" o "36.000 anual"' },
        { label: 'Varios titulares', value: '"1.800 + 1.500" o "3.300 € 3 hab"' },
        { label: 'Gastos de entrada', value: '"Entrada para 1.100 €"' },
        { label: 'Compartir piso', value: '"1.250 entre 2 con 140 gastos"' },
        { label: 'Vivienda concreta', value: '"REF-05 con 3.400 €"' },
        { label: 'Cuentas y porcentajes', value: '"(1800+1500)/3" o "15% de 1200"' }
      ]
    };
  }

  const renderCalcMessages = () => {
    calcBody.textContent = '';

    const welcome = document.createElement('div');
    welcome.className = 'chat-msg bot';
    welcome.textContent = 'Calcula al instante tu renta máxima (40 % de tus ingresos), prorrateo de 14 pagas, gastos de entrada, cuota por persona o cualquier operación para nuestras viviendas.';
    calcBody.appendChild(welcome);

    calcHistory.forEach(item => {
      if (item.role === 'user') {
        const el = document.createElement('div');
        el.className = 'chat-msg user';
        el.textContent = item.text;
        if (item.time) {
          const meta = document.createElement('span');
          meta.className = 'chat-msg-meta';
          meta.textContent = item.time;
          el.appendChild(meta);
        }
        calcBody.appendChild(el);
        return;
      }

      const card = document.createElement('div');
      card.className = 'chat-msg bot';
      const data = item.data || {};
      if (data.title) {
        const t = document.createElement('span');
        t.className = 'calc-title';
        t.textContent = data.title;
        card.appendChild(t);
      }
      if (data.text) {
        const p = document.createElement('div');
        p.textContent = data.text;
        card.appendChild(p);
      }
      if (Array.isArray(data.rows) && data.rows.length) {
        const rowsWrap = document.createElement('div');
        rowsWrap.className = 'calc-rows';
        data.rows.forEach(r => {
          const rowEl = document.createElement('div');
          rowEl.className = 'calc-row' + (r.em ? ' em' : '');
          const lbl = document.createElement('span');
          lbl.textContent = r.label;
          const val = document.createElement('b');
          val.textContent = r.value;
          rowEl.append(lbl, val);
          rowsWrap.appendChild(rowEl);
        });
        card.appendChild(rowsWrap);
      }
      if (data.status && data.status.text) {
        const st = document.createElement('div');
        const cls = ['ok', 'warn', 'bad'].includes(data.status.cls) ? data.status.cls : 'ok';
        st.className = `calc-status ${cls}`;
        st.textContent = data.status.text;
        card.appendChild(st);
      }
      if (Array.isArray(data.units) && data.units.length) {
        const links = document.createElement('div');
        links.className = 'calc-links';
        data.units.forEach(u => {
          if (!u || !u.ref) return;
          const a = document.createElement('a');
          a.className = 'calc-unit-link';
          a.href = `#ficha/${encodeURIComponent(u.ref)}`;
          a.onclick = () => { if (window.innerWidth <= 768) closeChat(); };
          const fullU = V.find(x => x.ref === u.ref) || u;
          const left = document.createElement('span');
          left.textContent = `${u.ref} · ${unitRoomsShort(fullU)} · ${u.m2} m²`;
          const right = document.createElement('small');
          right.textContent = `${eur(u.r)}/mes →`;
          a.append(left, right);
          links.appendChild(a);
        });
        card.appendChild(links);
      }
      if (data.handoff) {
        const acts = document.createElement('div');
        acts.className = 'calc-actions';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chat-link-btn';
        btn.textContent = 'Consultar esto por correo →';
        btn.onclick = () => handoffToMail(data.handoff);
        acts.appendChild(btn);
        card.appendChild(acts);
      }
      if (item.time) {
        const meta = document.createElement('span');
        meta.className = 'chat-msg-meta';
        meta.textContent = item.time;
        card.appendChild(meta);
      }
      calcBody.appendChild(card);
    });

    if (!calcHistory.length) {
      const quickWrap = document.createElement('div');
      quickWrap.className = 'chat-quick';
      const lbl = document.createElement('span');
      lbl.className = 'chat-quick-lbl';
      lbl.textContent = 'Cálculos rápidos';
      const grid = document.createElement('div');
      grid.className = 'chat-quick-grid';

      CALC_QUICK_ACTIONS.forEach(act => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chat-quick-btn';
        const txt = document.createElement('span');
        txt.textContent = act.label;
        const arrow = document.createElement('span');
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '→';
        btn.append(txt, arrow);
        btn.onclick = () => runCalcPrompt(act.query);
        grid.appendChild(btn);
      });

      quickWrap.append(lbl, grid);
      calcBody.appendChild(quickWrap);
    }

    syncClearButton();
    calcBody.scrollTop = calcHistory.length ? calcBody.scrollHeight : 0;
  };

  const pushCalcEntry = (userLabel, resultData) => {
    const now = formatNow();
    calcHistory.push({ role: 'user', text: userLabel, time: now });
    calcHistory.push({ role: 'calc', data: resultData, time: now });
    saveCalcHistory();
    renderCalcMessages();
  };

  const runCalcPrompt = text => {
    const clean = String(text || '').trim();
    if (!clean) return;
    const result = evaluateCalcQuery(clean);
    pushCalcEntry(clean, result);
  };

  if (calcSimToggle && calcSimBox) {
    calcSimToggle.onclick = () => {
      const collapsed = calcSimBox.dataset.collapsed === 'true';
      calcSimBox.dataset.collapsed = String(!collapsed);
      calcSimToggle.textContent = collapsed ? 'Ocultar' : 'Mostrar';
    };
  }

  if (calcSimForm) {
    calcSimForm.onsubmit = e => {
      e.preventDefault();
      const rawVal = Number(simIncome?.value || 0);
      if (!Number.isFinite(rawVal) || rawVal < 300 || rawVal > 10000000) {
        notify('Introduce unos ingresos válidos (mínimo 300 €)');
        simIncome?.focus();
        return;
      }
      const pagasMode = simPagas?.value || '12';
      const people = Math.max(1, Math.min(8, Number(simPeople?.value || 1)));
      const habFilter = Number(simHabs?.value || 0);
      const pagasTxt = pagasMode === '14' ? 'en 14 pagas' : pagasMode === 'anual' ? 'anuales' : 'al mes';
      const summaryLabel = `Simulación: ${eur(rawVal)} ${pagasTxt}${people > 1 ? ` · ${people} pers.` : ''}${habFilter ? ` · ${habFilter} hab.` : ''}`;
      const result = buildIncomeSimulation({ rawAmount: rawVal, pagasMode, people, habFilter });
      pushCalcEntry(summaryLabel, result);
      if (calcSimBox) {
        calcSimBox.dataset.collapsed = 'true';
        if (calcSimToggle) calcSimToggle.textContent = 'Mostrar';
      }
    };
  }

  // El saludo cuenta las viviendas activas. Al abrir la web solo están las de ejemplo o las guardadas:
  // refreshChatWelcome() lo actualiza cuando llegan los datos reales (refreshAllPropertyViews)
  const chatWelcomeText = () => `Hola. Escríbenos cualquier duda rápida sobre las ${getPublicUnits().length} viviendas activas de Deltacor Properties y te responderemos directamente por correo electrónico.`;
  const renderMessages = () => {
    body.textContent = '';

    const welcome = document.createElement('div');
    welcome.className = 'chat-msg bot chat-welcome';
    welcome.textContent = chatWelcomeText();
    body.appendChild(welcome);

    history.forEach(item => {
      const el = document.createElement('div');
      el.className = `chat-msg ${item.role}`;
      el.textContent = item.text;
      if (item.time) {
        const meta = document.createElement('span');
        meta.className = 'chat-msg-meta';
        meta.textContent = item.time;
        el.appendChild(meta);
      }
      body.appendChild(el);
    });

    if (!history.some(m => m.role === 'user')) {
      const quickWrap = document.createElement('div');
      quickWrap.className = 'chat-quick';
      const lbl = document.createElement('span');
      lbl.className = 'chat-quick-lbl';
      lbl.textContent = 'Preguntas frecuentes rápidas';
      const grid = document.createElement('div');
      grid.className = 'chat-quick-grid';

      CHAT_QUICK_PROMPTS.forEach(promptText => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chat-quick-btn';
        const txt = document.createElement('span');
        txt.textContent = promptText;
        const arrow = document.createElement('span');
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '→';
        btn.append(txt, arrow);
        btn.onclick = () => {
          msgIn.value = promptText;
          setError('');
          if (!nameIn.value.trim()) nameIn.focus();
          else if (!emailIn.value.trim()) emailIn.focus();
          else msgIn.focus();
        };
        grid.appendChild(btn);
      });

      quickWrap.append(lbl, grid);
      body.appendChild(quickWrap);
    }

    syncClearButton();
    body.scrollTop = history.length ? body.scrollHeight : 0;
  };

  const openChat = () => {
    isOpen = true;
    closeClientMenu();
    $('userMenu')?.classList.remove('open');
    $('userBtn')?.setAttribute('aria-expanded', 'false');
    $('nl')?.classList.remove('open');
    $('bur')?.setAttribute('aria-expanded', 'false');
    prefillIdentity();
    syncRouteContext();
    syncFloatingOffsets();
    panel.hidden = false;
    if (backdrop) backdrop.hidden = false;
    requestAnimationFrame(() => {
      panel.classList.add('open');
      backdrop?.classList.add('open');
    });
    fab.setAttribute('aria-expanded', 'true');
    setActiveTab(activeTab);
  };

  const closeChat = () => {
    isOpen = false;
    panel.classList.remove('open');
    backdrop?.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    setTimeout(() => {
      if (!isOpen) {
        panel.hidden = true;
        if (backdrop) backdrop.hidden = true;
      }
    }, 190);
  };

  // Botón «Contacto»: si el panel está abierto lo cierra; si no, despliega el menú de opciones
  const fabMenu = $('fabMenu');
  let fabMenuOpen = false;
  const placeFabMenu = () => {
    const r = fab.getBoundingClientRect();
    fabMenu.style.right = `${Math.max(8, Math.round(window.innerWidth - r.right))}px`;
    fabMenu.style.bottom = `${Math.max(8, Math.round(window.innerHeight - r.top + 8))}px`;
  };
  const closeFabMenu = (focusFab = false) => {
    if (!fabMenuOpen) return;
    fabMenuOpen = false;
    fabMenu.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    if (focusFab) fab.focus();
  };
  const openFabMenu = () => {
    const wa = $('waFab');
    const menuWa = $('fabMenuWa');
    if (menuWa) {
      const waHref = wa && !wa.hidden ? wa.getAttribute('href') : '';
      menuWa.hidden = !waHref || waHref === '#';
      if (!menuWa.hidden) menuWa.setAttribute('href', waHref);
    }
    const ig = $('igFab');
    if (ig && $('fabMenuIg')) $('fabMenuIg').setAttribute('href', ig.getAttribute('href'));
    fabMenu.hidden = false;
    placeFabMenu();
    fabMenuOpen = true;
    fab.setAttribute('aria-expanded', 'true');
    fabMenu.querySelector('.fab-menu-item:not([hidden])')?.focus();
  };
  fab.onclick = () => {
    if (isOpen) { closeChat(); return; }
    if (fabMenuOpen) closeFabMenu(); else openFabMenu();
  };
  fabMenu.onclick = e => {
    const item = e.target.closest('.fab-menu-item');
    if (!item) return;
    const act = item.dataset.fabAct;
    closeFabMenu();
    if (act === 'calc' || act === 'mail') {
      setActiveTab(act);
      openChat();
    }
  };
  fabMenu.onkeydown = e => {
    const items = [...fabMenu.querySelectorAll('.fab-menu-item:not([hidden])')];
    const idx = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(idx + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(idx - 1 + items.length) % items.length]?.focus(); }
  };
  document.addEventListener('click', e => {
    if (fabMenuOpen && !e.target.closest('#fabMenu') && !e.target.closest('#chatFab')) closeFabMenu();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && fabMenuOpen) closeFabMenu(true);
  });
  window.addEventListener('resize', () => { if (fabMenuOpen) placeFabMenu(); });
  addEventListener('hashchange', () => closeFabMenu());
  closeBtn.onclick = closeChat;
  if (backdrop) backdrop.onclick = closeChat;
  tabCalc.onclick = () => setActiveTab('calc');
  tabMail.onclick = () => setActiveTab('mail');

  clearBtn.onclick = () => {
    if (activeTab === 'calc') {
      calcHistory = [];
      lastCalcIncome = 0;
      saveCalcHistory();
      if (calcSimBox) {
        calcSimBox.dataset.collapsed = 'false';
        if (calcSimToggle) calcSimToggle.textContent = 'Ocultar';
      }
      renderCalcMessages();
      calcInput.focus();
    } else {
      history = [];
      saveHistory();
      editingIdentity = true;
      syncIdentityView();
      setError('');
      renderMessages();
    }
  };

  editIdBtn.onclick = () => {
    editingIdentity = true;
    syncIdentityView();
    nameIn.focus();
  };

  ctxUnlink.onclick = () => {
    linkedRef = '';
    unlinkedManually = true;
    ctxBar.hidden = true;
  };

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && isOpen) {
      closeChat();
      fab.focus();
    }
  });

  calcForm.onsubmit = e => {
    e.preventDefault();
    const val = calcInput.value.trim();
    if (!val) return;
    calcInput.value = '';
    runCalcPrompt(val);
    if (window.innerWidth > 768) calcInput.focus();
  };

  msgIn.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.onsubmit = async e => {
    e.preventDefault();
    if (isSending) return;
    setError('');

    if ($('chatBotcheck')?.value) return;

    const name = nameIn.value.trim();
    const email = emailIn.value.trim();
    const phone = phoneIn.value.trim();
    const message = msgIn.value.trim();

    if (name.length < 2 || name.length > 120) {
      editingIdentity = true;
      syncIdentityView();
      setError('Indica tu nombre para poder dirigirnos a ti.');
      nameIn.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 180) {
      editingIdentity = true;
      syncIdentityView();
      setError('Introduce un correo electrónico válido para recibir respuesta.');
      emailIn.focus();
      return;
    }
    if (message.length < 5 || message.length > 1500) {
      setError('Escribe tu consulta (mínimo 5 caracteres).');
      msgIn.focus();
      return;
    }

    const lim = checkRateLimit('chat-mail', 8000);
    if (!lim.allowed) {
      setError(`Espera ${lim.waitSec}s antes de enviar otra consulta.`);
      return;
    }

    isSending = true;
    sendBtn.disabled = true;
    sendBtn.textContent = 'Enviando…';

    try {
      sessionStorage.setItem(CHAT_USER_KEY, JSON.stringify({ name, email, phone }));
    } catch {}

    const activeUnit = linkedRef ? V.find(v => v.ref === linkedRef) : null;
    const unitTag = activeUnit ? ` [${activeUnit.ref}]` : '';
    const unitDetails = activeUnit
      ? [activeUnit.ref, unitOrigin(activeUnit), unitPlaceLabel(activeUnit, floorFullLabel), unitRoomsShort(activeUnit), `${eur(activeUnit.r)}/mes`].filter(Boolean).join(' · ')
      : 'Consulta general Deltacor Properties';

    history.push({ role: 'user', text: message, time: formatNow() });
    saveHistory();
    renderMessages();

    const res = await sendContactMessage({
      tipo: 'chat',
      nombre: name,
      email,
      telefono: phone || '',
      referencia: activeUnit ? unitDetails : '',
      mensaje: message,
      origen: `Chat de la web (${location.hash || '#inicio'})`
    }, {
      subject: `Consulta Deltacor Properties${unitTag} - ${name}`,
      name,
      email,
      replyto: email,
      telefono: phone || 'No indicado',
      vivienda_consultada: unitDetails,
      origen: 'Widget consulta · Deltacor Properties',
      seccion_web: location.hash || '#inicio',
      message
    });

    isSending = false;
    sendBtn.disabled = false;
    sendBtn.textContent = 'Enviar';

    if (res.ok) {
      msgIn.value = '';
      editingIdentity = false;
      syncIdentityView();
      history.push({
        role: 'ok',
        text: `Consulta recibida. Te responderemos al correo ${email} lo antes posible.`,
        time: formatNow()
      });
      saveHistory();
      renderMessages();
      notify('Consulta enviada por correo al equipo de Deltacor Properties');
    } else {
      history.push({
        role: 'err',
        text: 'No se pudo completar el envío ahora mismo. Comprueba tu conexión o inténtalo de nuevo en unos segundos.',
        time: formatNow()
      });
      saveHistory();
      renderMessages();
      setError('Error al enviar con Web3Forms. Puedes volver a intentarlo.');
    }
  };

  addEventListener('hashchange', syncRouteContext);
  const floatObserver = new MutationObserver(syncFloatingOffsets);
  if ($('compareBar')) floatObserver.observe($('compareBar'), { attributes: true, attributeFilter: ['hidden'] });
  if ($('cookieBar')) floatObserver.observe($('cookieBar'), { attributes: true, attributeFilter: ['hidden'] });
  if ($('waFab')) floatObserver.observe($('waFab'), { attributes: true, attributeFilter: ['hidden'] });

  renderCalcMessages();
  renderMessages();
  syncRouteContext();
  syncFloatingOffsets();
  window.__syncFloatingChatUser = prefillIdentity;
  window.__refreshChatWelcome = () => {
    const welcome = body.querySelector('.chat-welcome');
    if (welcome) welcome.textContent = chatWelcomeText();
  };
  window.__closeFloatingChat = () => { if (isOpen) closeChat(); };
}
