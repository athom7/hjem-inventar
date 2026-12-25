// Actions used from more than one view: adding a floor plan, loading the example home, export and backup.

import { h } from './dom.js';
import { ask, choose } from './dialog.js';
import * as db from '../data/db.js';
import { saveFile, blobToDataUrl, dataUrlToBlob, prepareImage } from '../data/files.js';
import { toCSV, toBackup, fromBackup, fileStamp } from '../data/export.js';
import { addFloor, adoptLooseRooms, newId, markExported, mergeDocs } from '../model/inventory.js';
import { addDemo, DEMO_PLAN_URL } from '../model/demo.js';

// A button that opens the file picker. The <input> sits inside the <label>, so a tap opens it on every phone.
export function fileButton({ label, accept, onFile, kind = null }) {
  const input = h('input', {
    type: 'file', accept, class: 'visually-hidden',
    onchange: () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) onFile(file);
    },
  });
  return h('label', { class: ['btn', kind && `btn-${kind}`, 'file-btn'] }, label, input);
}

export async function addPlanFromFile(ctx, file) {
  if (!file.type.startsWith('image/')) {
    ctx.toast('Vælg et billede (PNG eller JPG). Er plantegningen en PDF, så tag et skærmbillede af den først.');
    return;
  }
  const image = await prepareImage(file);
  if (!image) {
    ctx.toast('Billedet kan ikke vises her. Tag et skærmbillede af det, og vælg skærmbilledet i stedet.');
    return;
  }
  const name = await ask({
    title: 'Ny plantegning',
    label: 'Hvilken etage er det?',
    value: ctx.doc.floors.length ? '' : 'Stueetage',
    placeholder: 'Fx Stueetage, 1. sal, Kælder',
    ok: 'Læg ind',
  });
  if (!name) return;
  const imageId = newId();
  try {
    await db.putImage(imageId, image.blob);
  } catch {
    ctx.toast('Plantegningen kunne ikke gemmes. Er telefonens lager fuldt?');
    return;
  }
  ctx.images.set(imageId, URL.createObjectURL(image.blob));
  // The first plan takes the rooms made without one (quick start), so they can be marked on it straight away.
  const first = !ctx.doc.floors.length;
  const { floor, moved } = ctx.commit((doc) => {
    const f = addFloor(doc, { name, imageId, aspect: image.aspect });
    return { floor: f, moved: first ? adoptLooseRooms(doc, f.id) : [] };
  });
  ctx.setPref('floorId', floor.id);
  ctx.toast(moved.length
    ? `Plantegningen er lagt ind med dine ${moved.length} rum. Træk en firkant over hvert rum, og vælg hvilket det er.`
    : 'Plantegningen er lagt ind. Træk nu en firkant over hvert rum.');
  ctx.go(`#/plan/${floor.id}`);
}

export async function loadDemo(ctx) {
  try {
    const blob = await (await fetch(DEMO_PLAN_URL)).blob();
    const imageId = newId();
    await db.putImage(imageId, blob);
    ctx.images.set(imageId, URL.createObjectURL(blob));
    const floor = ctx.commit((doc) => addDemo(doc, imageId));
    ctx.setPref('floorId', floor.id);
    ctx.toast('Eksempel-boligen er indlæst. Du kan slette den igen under Indstillinger.');
    ctx.go('#/');
  } catch {
    ctx.toast('Eksempel-boligen kunne ikke indlæses.');
  }
}

export function exportCSV(ctx) {
  return saveFile(`inventar-${fileStamp()}.csv`, toCSV(ctx.doc), 'text/csv;charset=utf-8');
}

export async function exportBackup(ctx) {
  const images = {};
  let missing = 0;
  for (const f of ctx.doc.floors) {
    if (!f.imageId) continue;
    // A floor plan that cannot be read must not stop the rest of the inventory from being saved.
    const blob = await db.getImage(f.imageId).catch(() => null);
    if (blob) images[f.imageId] = await blobToDataUrl(blob);
    else missing++;
  }
  const now = Date.now();
  // The date goes into the file too, but only counts here once the file has been handed over.
  const text = toBackup({ ...ctx.doc, meta: { ...ctx.doc.meta, lastExportAt: now } }, images, now);
  if (!await saveFile(`inventar-backup-${fileStamp(now)}.json`, text, 'application/json')) return;
  ctx.commit((doc) => markExported(doc, now));
  ctx.toast(missing
    ? 'Backuppen er taget, men en plantegning kunne ikke læses og er ikke med.'
    : 'Backuppen er taget. Læg filen et sikkert sted, fx i iCloud eller Google Drev.');
}

export async function importBackup(ctx, file) {
  let backup;
  try {
    backup = fromBackup(await file.text());
  } catch (err) {
    ctx.toast(err.message);
    return;
  }
  const mode = await choose({
    title: 'Gendan backup',
    message: `Backuppen indeholder ${backup.doc.rooms.length} rum og ${backup.doc.items.length} poster.`,
    options: [
      { value: 'merge', label: 'Flet ind', hint: 'Behold det, der er her, og tilføj backuppen. Det nyeste vinder.' },
      { value: 'replace', label: 'Erstat alt', hint: 'Det, der er her nu, slettes og erstattes af backuppen.', kind: 'danger' },
    ],
  });
  if (!mode) return;
  if (mode === 'replace') {
    await db.clearImages();
    for (const url of ctx.images.values()) URL.revokeObjectURL(url);
    ctx.images.clear();
  }
  for (const [id, url] of Object.entries(backup.images)) {
    const blob = await dataUrlToBlob(url);
    await db.putImage(id, blob);
    if (ctx.images.has(id)) URL.revokeObjectURL(ctx.images.get(id));
    ctx.images.set(id, URL.createObjectURL(blob));
  }
  ctx.replaceDoc(mode === 'replace' ? backup.doc : mergeDocs(ctx.doc, backup.doc));
  ctx.toast(mode === 'replace' ? 'Backuppen er gendannet.' : 'Backuppen er flettet ind.');
  ctx.go('#/');
}
