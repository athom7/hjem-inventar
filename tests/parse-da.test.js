// The Danish dictation parser. Each rule in CLAUDE.md has an example here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDa, decisionOnly, leadingDecision } from '../js/parse/parse-da.js';

const names = (text) => parseDa(text).map((i) => `${i.name}×${i.qty}${i.decision ? `:${i.decision}` : ''}`);

test('splits on comma and "og", reads number words, keeps "med" inside an item', () => {
  assert.deepEqual(names('en sofa, to lamper og en kasse med gamle kabler'), ['Sofa×1', 'Lamper×2', 'Kasse med gamle kabler×1']);
});

test('removes spoken lead-ins and splits on full stops', () => {
  assert.deepEqual(names('Jeg ser et spisebord og seks stole. Der står en reol.'), ['Spisebord×1', 'Stole×6', 'Reol×1']);
  assert.deepEqual(names('og så ligger der to tæpper\nher hænger et maleri'), ['Tæpper×2', 'Maleri×1']);
  assert.deepEqual(names('står der også en lampe'), ['Lampe×1']);
});

test('digits and "stk"/"x" as quantity, but not digits inside a name', () => {
  assert.deepEqual(names('3 bøger, 10 stk. bøjler, 2x puder'), ['Bøger×3', 'Bøjler×10', 'Puder×2']);
  assert.deepEqual(names('3d-printer'), ['3d-printer×1']);
});

test('vague amounts stay part of the description', () => {
  assert.deepEqual(names('en masse bøger, et par sko'), ['En masse bøger×1', 'Par sko×1']);
});

test('a decision said at the end of an item', () => {
  assert.deepEqual(names('gammel printer skal smides ud'), ['Gammel printer×1:trash']);
  assert.deepEqual(names('sofaen skal med, lampen sælges, to stole doneres, kommoden beholdes'), [
    'Sofaen×1:keep', 'Lampen×1:sell', 'Stole×2:donate', 'Kommoden×1:keep',
  ]);
  assert.deepEqual(names('kasse med kabler – smid ud'), ['Kasse med kabler×1:trash']);
  assert.deepEqual(names('en kaffemaskine der skal med, en stol som skal sælges'), ['Kaffemaskine×1:keep', 'Stol×1:sell']);
});

test('"med" and "ud" alone are not decisions', () => {
  assert.deepEqual(names('en kasse med'), ['Kasse med×1']);
  assert.deepEqual(names('gardiner ud'), ['Gardiner ud×1']);
});

test('empty input and leftover fragments give nothing', () => {
  assert.deepEqual(parseDa(''), []);
  assert.deepEqual(parseDa('  ,, og . '), []);
  assert.deepEqual(parseDa('jeg ser'), []);
  assert.deepEqual(parseDa('skal smides ud'), []);
});

test('Danish letters and capitalisation are kept', () => {
  assert.deepEqual(names('ældre fjernsyn, øreklapstol'), ['Ældre fjernsyn×1', 'Øreklapstol×1']);
  assert.deepEqual(names('IKEA-reol'), ['IKEA-reol×1']);
});

test('number words above twelve, "stykker" and "cirka"', () => {
  assert.deepEqual(names('femten tallerkener, tyve bøger, femogtredive glas, hundrede søm'), ['Tallerkener×15', 'Bøger×20', 'Glas×35', 'Søm×100']);
  assert.deepEqual(names('tre stykker lamper, cirka ti kasser, ca. 12 bøjler'), ['Lamper×3', 'Kasser×10', 'Bøjler×12']);
});

test('hesitation and more lead-ins are left out', () => {
  assert.deepEqual(names('øh en lampe, øhm to stole'), ['Lampe×1', 'Stole×2']);
  assert.deepEqual(names('så har vi en reol, her har vi et skab'), ['Reol×1', 'Skab×1']);
});

test('a decision about the thing just mentioned goes to that thing', () => {
  assert.deepEqual(names('en gammel brødrister. Den skal smides ud. En sofa, den skal med'), ['Gammel brødrister×1:trash', 'Sofa×1:keep']);
  assert.deepEqual(names('en gammel brødrister den skal smides ud'), ['Gammel brødrister×1:trash']);
  assert.deepEqual(names('en reol\nskal sælges'), ['Reol×1:sell']);
  assert.deepEqual(names('den skal smides ud'), [], 'never an item called "Den"');
});

test('a phrase that only decides is recognised, a phrase that names a thing is not', () => {
  assert.equal(decisionOnly('den skal smides ud'), 'trash');
  assert.equal(decisionOnly('de kan sælges'), 'sell');
  assert.equal(decisionOnly('sofaen skal med'), null);
  assert.equal(decisionOnly('den blå lampe skal med'), null);
  assert.equal(decisionOnly('den skal ikke smides ud'), null);
  assert.equal(leadingDecision('Den skal doneres. En lampe'), 'donate');
  assert.equal(leadingDecision('En lampe. Den skal doneres'), null);
  assert.equal(leadingDecision(''), null);
});

test('more ways to decide', () => {
  assert.deepEqual(names('printeren kan smides ud, tæppet ryger ud, cyklen foræres væk, sofaen er til salg, reolen beholder vi'), [
    'Printeren×1:trash', 'Tæppet×1:trash', 'Cyklen×1:donate', 'Sofaen×1:sell', 'Reolen×1:keep',
  ]);
});

test('"skal ikke smides ud" is not a decision to throw away', () => {
  assert.deepEqual(names('printeren skal ikke smides ud, sofaen skal ikke med'), ['Printeren×1', 'Sofaen×1']);
});

test('a decision starts at a word, so names ending in "der" or "den" stay whole', () => {
  assert.deepEqual(names('kalender skal smides ud, gården skal sælges'), ['Kalender×1:trash', 'Gården×1:sell']);
});
