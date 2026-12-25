// Dictated Danish text → items. "Jeg ser en sofa, to lamper og en kasse med gamle kabler. Printeren skal smides ud."
// becomes Sofa ×1, Lamper ×2, Kasse med gamle kabler ×1, Printeren ×1 (Smid ud).
//
// Deliberately simple and predictable: the user checks the result in a preview before saving, so a wrong split
// costs one tap. Splits on commas, full stops, line breaks, " og ", " samt ", " plus " – never on "med".

export const NUMBER_WORDS = {
  en: 1, et: 1, 'én': 1, 'ét': 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7, otte: 8, ni: 9, ti: 10, elleve: 11, tolv: 12,
  tretten: 13, fjorten: 14, femten: 15, seksten: 16, sytten: 17, atten: 18, nitten: 19,
  tyve: 20, tredive: 30, fyrre: 40, halvtreds: 50, tres: 60, halvfjerds: 70, firs: 80, halvfems: 90, hundrede: 100,
};
// enogtyve, femogtredive … nioghalvfems
for (const unit of ['en', 'to', 'tre', 'fire', 'fem', 'seks', 'syv', 'otte', 'ni']) {
  for (const ten of ['tyve', 'tredive', 'fyrre', 'halvtreds', 'tres', 'halvfjerds', 'firs', 'halvfems']) {
    NUMBER_WORDS[`${unit}og${ten}`] = NUMBER_WORDS[unit] + NUMBER_WORDS[ten];
  }
}

// "en masse bøger", "en del kabler": the quantity word is part of the description, not a count.
const VAGUE_AFTER_EN = /^(?:en|et)\s+(?:masse|del|hel\s+del|bunke|stak|sjat)\b/i;

// Spoken lead-ins that are not part of the item: "øh", "jeg ser", "der står", "og så ligger der", "her har vi" …
const LEAD_IN = new RegExp(
  '^(?:(?:og|så|også|samt|plus|men|øh+m*|ehm*|hmm*|altså)\\s+)*' +
  '(?:(?:jeg|vi)\\s+(?:ser|kan\\s+se|har)|(?:her\\s+)?har\\s+(?:jeg|vi)|der\\s+(?:er|står|ligger|hænger)|her\\s+(?:er|står|ligger|hænger)|' +
  '(?:står|ligger|hænger)\\s+der|er\\s+der)?\\s*(?:(?:også|så|øh+m*)\\s+)*',
  'i',
);

// A decision said at the end of an item, also as a clause ("… der skal med", "… den kan smides ud").
// Checked in order; first match wins. "med" and "ud" alone are descriptions ("kasse med", "gardiner ud mod gaden"),
// so they only count after a verb ("skal med", "skal ud").
const VERB = '(?:skal|kan|må(?:\\s+gerne)?|bør)\\s+';
const NOT = '(ikke\\s+)?';
const suffix = (words, afterVerb = null) => new RegExp(
  '(?:^|\\s+|\\s*[-–:]\\s*)' + // a decision starts at a word: "kalender skal smides ud" is not "kalen, der skal …"
  '(?:(?:som|der|den|det|de)\\s+)?' +
  `(?:(?:${VERB}|er\\s+)?${NOT}(?:${words})${afterVerb ? `|${VERB}${NOT}(?:${afterVerb})` : ''})$`,
  'i',
);

const DECISION_SUFFIXES = [
  ['trash', suffix('smides\\s+ud|smid\\s+ud|smides|kasseres|ryger\\s+ud|i\\s+skraldespanden|på\\s+genbrugspladsen', 'ud')],
  ['donate', suffix('doneres|donér|doner|gives\\s+væk|foræres\\s+væk|til\\s+genbrug')],
  ['sell', suffix('sælges|sælg|på\\s+dba|til\\s+salg')],
  ['keep', suffix('beholdes|behold|beholder\\s+(?:vi|jeg)', 'med(?:\\s+i\\s+flytningen)?')],
];

// What can be left of "den skal smides ud" when the decision is taken away: nothing that names a thing.
const ONLY_POINTING = /^(?:(?:den|det|de|dem|denne|dette|disse|skal|kan|må|gerne|bør)\s*)*$/i;

export function splitSegments(text) {
  return String(text ?? '')
    .replace(/\r/g, '')
    .split(/[,;\n]+|(?<!\b(?:stk|ca|fx|evt|inkl))\.(?=\s|$)|\s+(?:og|samt|plus)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

// "skal ikke smides ud" says what will not happen, not what will: the words go, and the item stays undecided.
function takeDecision(segment) {
  for (const [decision, re] of DECISION_SUFFIXES) {
    const m = segment.match(re);
    if (!m) continue;
    const negated = m.slice(1).some(Boolean);
    return { rest: segment.slice(0, m.index).trim(), decision: negated ? undefined : decision };
  }
  return { rest: segment, decision: undefined };
}

// The decision in a phrase that names nothing itself ("den skal smides ud", "skal sælges"), otherwise null.
// People pause before they decide, so such a phrase is about the thing they mentioned just before.
export function decisionOnly(segment) {
  const { rest, decision } = takeDecision(segment.replace(LEAD_IN, '').trim());
  return decision && ONLY_POINTING.test(rest) ? decision : null;
}

// The same for the start of a longer text: the decision belongs to an item from the phrase before this one.
export const leadingDecision = (text) => decisionOnly(splitSegments(text)[0] ?? '');

function takeQuantity(segment) {
  if (VAGUE_AFTER_EN.test(segment)) return { rest: segment, qty: 1 };
  const s = segment.replace(/^(?:ca\.?|cirka|omkring)\s+(?=\S)/i, '');
  const m = s.match(/^(\S+?)(?:\s*(?:stk\.?|stykker|x|×))?\s+(.+)$/i);
  const word = m?.[1].toLocaleLowerCase('da-DK');
  if (m && /^\d{1,4}$/.test(word)) return { rest: m[2], qty: Number(word) };
  if (m && Object.hasOwn(NUMBER_WORDS, word)) return { rest: m[2], qty: NUMBER_WORDS[word] };
  return { rest: segment, qty: 1 };
}

const capitalize = (s) => s.charAt(0).toLocaleUpperCase('da-DK') + s.slice(1);

export function parseItem(segment) {
  let s = segment.replace(LEAD_IN, '').trim();
  const { rest: withoutDecision, decision } = takeDecision(s);
  s = withoutDecision.replace(LEAD_IN, '').trim();
  const { rest, qty } = takeQuantity(s);
  const name = rest.replace(/^[\s\-–:]+|[\s.,!?\-–:]+$/g, '').trim();
  if (!name || ONLY_POINTING.test(name)) return null;
  const item = { name: capitalize(name), qty };
  if (decision) item.decision = decision;
  return item;
}

export function parseDa(text) {
  const items = [];
  for (const segment of splitSegments(text)) {
    const decision = decisionOnly(segment);
    if (decision) {
      if (items.length) items.at(-1).decision = decision; // nothing before it: see leadingDecision()
      continue;
    }
    const item = parseItem(segment);
    if (item) items.push(item);
  }
  return items;
}
