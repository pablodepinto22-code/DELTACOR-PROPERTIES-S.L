// Pruebas de firestore.rules (visitas) contra el EMULADOR oficial de Firestore.
// No se ejecutan con `npm test` (necesitan Java + emulador). Ver `npm run test:rules` en package.json.
import test, { before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, writeBatch, collection, query, where, getDocs, Timestamp, deleteDoc } from 'firebase/firestore';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let env;

const HOUR = 3600 * 1000;
const ts = ms => Timestamp.fromMillis(ms);
const ANA = { email: 'ana@correo.es', email_verified: true };
const LUIS = { email: 'luis@correo.es', email_verified: true };
const ADMIN = { email: 'deltacor.properties@gmail.com', email_verified: true };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'deltacor-rules-test',
    firestore: { rules: fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 }
  });
});
after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    const slot = (id, promoId, startsMs, extra = {}) => setDoc(doc(db, 'visitSlots', id), {
      id, promoId, date: '2026-12-10', time: '10:00', duration: 30, startsAt: ts(startsMs), booked: false, inviteId: '', bookedAt: null, ...extra
    });
    const now = Date.now();
    await slot('S-FUT1', 'serencor', now + 72 * HOUR);
    await slot('S-FUT2', 'serencor', now + 96 * HOUR);
    await slot('S-SOON', 'serencor', now + 10 * HOUR);          // dentro de 24 h
    await slot('S-PAST', 'serencor', now - 2 * HOUR);           // ya pasado
    await slot('S-OTRA', 'cadmia', now + 72 * HOUR);            // otra promoción
    const invite = (id, email, extra = {}) => setDoc(doc(db, 'visitInvites', id), {
      id, solId: id.split('_')[0], ref: 'SER-01', promoId: 'serencor', email, nombre: 'X', status: 'pending',
      slotId: '', slotStartsAt: null, slotLabel: '', createdAt: ts(now), updatedAt: ts(now), ...extra
    });
    await invite('SOL-ANA_SER-01', 'ana@correo.es');
    await invite('SOL-LUIS_SER-02', 'luis@correo.es');
    await invite('SOL-DONE_SER-03', 'ana@correo.es', { status: 'done' });
  });
});

const bookBatch = (db, inviteId, slotId, startsAt, oldSlotId = '') => {
  const b = writeBatch(db);
  b.update(doc(db, 'visitSlots', slotId), { booked: true, inviteId, bookedAt: Timestamp.now() });
  if (oldSlotId) b.update(doc(db, 'visitSlots', oldSlotId), { booked: false, inviteId: '', bookedAt: null });
  b.update(doc(db, 'visitInvites', inviteId), { status: 'booked', slotId, slotStartsAt: startsAt, slotLabel: 'x', updatedAt: Timestamp.now() });
  return b.commit();
};
const startsOf = async (db, slotId) => (await getDoc(doc(db, 'visitSlots', slotId))).data().startsAt;

test('el candidato reserva un hueco libre y futuro de su promoción', async () => {
  const db = env.authenticatedContext('uid-ana', ANA).firestore();
  await assertSucceeds(bookBatch(db, 'SOL-ANA_SER-01', 'S-FUT1', await startsOf(db, 'S-FUT1')));
});

test('no se puede reservar un hueco ya reservado por otro (sin doble reserva)', async () => {
  const ana = env.authenticatedContext('uid-ana', ANA).firestore();
  const luis = env.authenticatedContext('uid-luis', LUIS).firestore();
  await assertSucceeds(bookBatch(ana, 'SOL-ANA_SER-01', 'S-FUT1', await startsOf(ana, 'S-FUT1')));
  await assertFails(bookBatch(luis, 'SOL-LUIS_SER-02', 'S-FUT1', await startsOf(luis, 'S-FUT1')));
});

test('no se puede reservar con la invitación de otra persona, ni sin sesión verificada', async () => {
  const luis = env.authenticatedContext('uid-luis', LUIS).firestore();
  await assertFails(bookBatch(luis, 'SOL-ANA_SER-01', 'S-FUT1', await startsOf(luis, 'S-FUT1')));
  const unverified = env.authenticatedContext('uid-ana2', { email: 'ana@correo.es', email_verified: false }).firestore();
  await assertFails(getDoc(doc(unverified, 'visitInvites', 'SOL-ANA_SER-01')));
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon, 'visitSlots', 'S-FUT1')));
});

test('no se puede reservar un hueco pasado, de otra promoción, ni con una invitación ya realizada', async () => {
  const ana = env.authenticatedContext('uid-ana', ANA).firestore();
  await assertFails(bookBatch(ana, 'SOL-ANA_SER-01', 'S-PAST', await startsOf(ana, 'S-PAST')));
  await assertFails(bookBatch(ana, 'SOL-ANA_SER-01', 'S-OTRA', await startsOf(ana, 'S-OTRA')));
  await assertFails(bookBatch(ana, 'SOL-DONE_SER-03', 'S-FUT1', await startsOf(ana, 'S-FUT1')));
});

test('las dos partes deben cuadrar: no vale marcar solo el hueco ni solo la invitación', async () => {
  const ana = env.authenticatedContext('uid-ana', ANA).firestore();
  await assertFails(updateDoc(doc(ana, 'visitSlots', 'S-FUT1'), { booked: true, inviteId: 'SOL-ANA_SER-01', bookedAt: Timestamp.now() }));
  await assertFails(updateDoc(doc(ana, 'visitInvites', 'SOL-ANA_SER-01'), { status: 'booked', slotId: 'S-FUT1', slotStartsAt: await startsOf(ana, 'S-FUT1'), slotLabel: 'x', updatedAt: Timestamp.now() }));
  // Hora falsificada en la invitación
  const b = writeBatch(ana);
  b.update(doc(ana, 'visitSlots', 'S-FUT1'), { booked: true, inviteId: 'SOL-ANA_SER-01', bookedAt: Timestamp.now() });
  b.update(doc(ana, 'visitInvites', 'SOL-ANA_SER-01'), { status: 'booked', slotId: 'S-FUT1', slotStartsAt: ts(Date.now() + 500 * HOUR), slotLabel: 'x', updatedAt: Timestamp.now() });
  await assertFails(b.commit());
  // El candidato no puede tocar otros campos del hueco ni de la invitación
  await assertFails(updateDoc(doc(ana, 'visitSlots', 'S-FUT1'), { time: '23:00' }));
  await assertFails(updateDoc(doc(ana, 'visitInvites', 'SOL-ANA_SER-01'), { promoId: 'cadmia' }));
  await assertFails(updateDoc(doc(ana, 'visitInvites', 'SOL-ANA_SER-01'), { status: 'done' }));
});

test('cambiar de hueco: solo liberando el anterior en la misma escritura', async () => {
  const ana = env.authenticatedContext('uid-ana', ANA).firestore();
  await assertSucceeds(bookBatch(ana, 'SOL-ANA_SER-01', 'S-FUT1', await startsOf(ana, 'S-FUT1')));
  // Intentar quedarse con dos huecos (sin liberar el primero)
  await assertFails(bookBatch(ana, 'SOL-ANA_SER-01', 'S-FUT2', await startsOf(ana, 'S-FUT2')));
  // Cambio correcto
  await assertSucceeds(bookBatch(ana, 'SOL-ANA_SER-01', 'S-FUT2', await startsOf(ana, 'S-FUT2'), 'S-FUT1'));
  const s1 = (await getDoc(doc(ana, 'visitSlots', 'S-FUT1'))).data();
  if (s1.booked !== false || s1.inviteId !== '') throw new Error('El hueco anterior debería quedar libre');
});

test('cancelar: permitido con más de 24 h; con menos de 24 h solo el admin', async () => {
  const ana = env.authenticatedContext('uid-ana', ANA).firestore();
  await assertSucceeds(bookBatch(ana, 'SOL-ANA_SER-01', 'S-FUT1', await startsOf(ana, 'S-FUT1')));
  const cancel = (db, slotId) => {
    const b = writeBatch(db);
    b.update(doc(db, 'visitSlots', slotId), { booked: false, inviteId: '', bookedAt: null });
    b.update(doc(db, 'visitInvites', 'SOL-ANA_SER-01'), { status: 'pending', slotId: '', slotStartsAt: null, slotLabel: '', updatedAt: Timestamp.now() });
    return b.commit();
  };
  await assertSucceeds(cancel(ana, 'S-FUT1'));
  // Reserva a menos de 24 h (hecha por el admin) → el candidato ya no puede cancelarla
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await updateDoc(doc(db, 'visitSlots', 'S-SOON'), { booked: true, inviteId: 'SOL-ANA_SER-01' });
    await updateDoc(doc(db, 'visitInvites', 'SOL-ANA_SER-01'), { status: 'booked', slotId: 'S-SOON', slotStartsAt: (await getDoc(doc(db, 'visitSlots', 'S-SOON'))).data().startsAt });
  });
  await assertFails(cancel(ana, 'S-SOON'));
  // Un tercero tampoco puede liberar la reserva de Ana
  const luis = env.authenticatedContext('uid-luis', LUIS).firestore();
  await assertFails(updateDoc(doc(luis, 'visitSlots', 'S-FUT2'), { booked: false, inviteId: '', bookedAt: null }));
});

test('lecturas: cada candidato solo ve sus invitaciones; crear/borrar huecos e invitaciones solo el admin', async () => {
  const ana = env.authenticatedContext('uid-ana', ANA).firestore();
  await assertSucceeds(getDocs(query(collection(ana, 'visitInvites'), where('email', '==', 'ana@correo.es'))));
  await assertFails(getDocs(query(collection(ana, 'visitInvites'), where('email', '==', 'luis@correo.es'))));
  await assertFails(getDoc(doc(ana, 'visitInvites', 'SOL-LUIS_SER-02')));
  await assertSucceeds(getDocs(query(collection(ana, 'visitSlots'), where('promoId', '==', 'serencor'))));
  await assertFails(setDoc(doc(ana, 'visitSlots', 'S-NUEVO'), { promoId: 'serencor', booked: false, inviteId: '', startsAt: ts(Date.now() + 99 * HOUR) }));
  await assertFails(deleteDoc(doc(ana, 'visitSlots', 'S-FUT1')));
  await assertFails(setDoc(doc(ana, 'visitInvites', 'FALSA'), { email: 'ana@correo.es', status: 'pending', slotId: '', promoId: 'serencor' }));
  const admin = env.authenticatedContext('uid-admin', ADMIN).firestore();
  await assertSucceeds(setDoc(doc(admin, 'visitSlots', 'S-NUEVO'), { promoId: 'serencor', booked: false, inviteId: '', startsAt: ts(Date.now() + 99 * HOUR) }));
  await assertSucceeds(getDocs(collection(admin, 'visitInvites')));
  await assertSucceeds(updateDoc(doc(admin, 'visitInvites', 'SOL-ANA_SER-01'), { status: 'done' }));
});
