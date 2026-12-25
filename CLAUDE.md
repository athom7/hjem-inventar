# Hjem-inventar – projektregler

Mobil web-app (PWA) til at gå rundt i boligen, indtale hvad der står i hvert rum og beslutte, hvad der skal
beholdes, smides ud, doneres eller sælges. Oversigten er boligens egen plantegning med rummene markeret.

## Teknik – faste rammer
- Kun HTML, CSS og vanilla JavaScript (ES-moduler). Ingen frameworks, ingen bundler, ingen build-step.
- Ingen backend, ingen login og ingen CDN-afhængigheder. Appen skal virke offline (service worker i `sw.js`).
- Statisk deploy på Netlify (`netlify.toml`, publish = ".").
- Kør lokalt: `python3 -m http.server 8080` i mappen → http://localhost:8080
- Tests: `node --test` (Nodes indbyggede testrunner finder `tests/*.test.js`, ingen npm-pakker).
- Nye afhængigheder kræver Andreas' godkendelse først.

## Sprog
- UI-tekster og README: dansk.
- Kode, kommentarer, commit-beskeder: engelsk.

## Data og privatliv
- Inventar og plantegninger ligger kun på telefonen (IndexedDB). De forlader den kun ved eksport/backup.
- **Kan de gemte data ikke læses, må appen aldrig fortsætte med et tomt dokument** – den første ændring ville overskrive
  de rigtige data. `start()` viser i stedet en fejlside med »Prøv igen«.
- **Ingen personlige data i repoet**: ingen rigtig plantegning, ingen rigtige inventarlister.
  `demo/eksempel-plan.svg` er en fiktiv bolig og bruges til demo og test. Skærmbilleder i `docs/` viser kun den.

## Arkitektur – lagdelingen må ikke brydes
- `js/model/`, `js/parse/`, `js/data/export.js` = rene funktioner. Ingen DOM, `window` eller IndexedDB. Testes i Node.
- `js/data/db.js` = eneste sted, der rører IndexedDB. `js/data/files.js` = browser-hjælpere (download, data-URL).
- `js/ui/` = visning. Kalder model og data. Ingen parse- eller statistiklogik i UI – den hører til i `model/`.
- Dokumentet (`doc`) ændres kun gennem funktionerne i `js/model/inventory.js`, og UI gemmer via `ctx.commit()`.

## Visning – ingen farver i JavaScript
- JS sætter kun tilstandsklasser: `room-empty`, `room-open`, `room-done`, `dec-<beslutning>`, `filter-<beslutning>`,
  `level-0` … `level-3`, `selected`. Alle farver er tokens i `css/app.css` under `:root` og
  `@media (prefers-color-scheme: dark)`. En test håndhæver det.
- Tankegang som ISA-101: det, der er færdigt, er roligt og gråt. Farve bruges til det, der kræver handling.
- Mobil først: store trykflader (min. 44 px), virker i 360 px bredde. Små knapper og chips ser 36 px høje ud, men får
  44 px via `::after` i `css/app.css`.

## Beslutninger
- `undecided` (Afgør senere), `keep` (Behold – skal med), `trash` (Smid ud), `donate` (Donér), `sell` (Sælg).
- Defineres ét sted: `js/model/decisions.js`, med dansk `labelDa` og `hintDa`.
- En post er en **beslutningsenhed** ("kasse med kabler"), ikke hver enkelt genstand. Antal (`qty`) tælles som "ting".

## Parseren (`js/parse/parse-da.js`)
- Deler på komma, punktum, linjeskift, " og ", "samt", "plus". Aldrig på "med" ("kasse med kabler" er én post).
- Fjerner fyldord ("jeg ser", "der står", "øh" …), læser antal (cifre, en/et … hundrede) og beslutning sidst i en post
  ("skal smides ud", "kan doneres", "sælges", "skal med"). "skal ikke …" er ikke en beslutning.
- En sætning, der kun beslutter ("den skal smides ud"), gælder den ting, der blev nævnt lige før – også i en tidligere
  sætning i gå-turen (`leadingDecision`). Den bliver aldrig til en post, der hedder "Den".
- Rumskift i gå-turen (`js/parse/rooms-da.js`): et rumnavn alene, eller en udløser (»nu er jeg i«, »ind i«, »videre
  til«, »i«) + rumnavn. En ting, der blot starter med et rumnavn (»stue lampe«), er en ting. Ukendt rum efter en
  tydelig udløser meldes, aldrig gemmes som ting. Gå-turen gemmer straks (`ctx.commit(…, { render: false })`).
- Parseren må gerne tage fejl – brugeren retter i preview før gem. Hver ny regel skal have en test.

## Service worker
- `sw.js` har en `ASSETS`-liste med alle filer. En test fejler, hvis en fil i `js/`, `css/`, `icons/` eller `demo/` mangler.
- Strategi: stale-while-revalidate. Hæv `CACHE`-versionen ved hver udgivelse: så hentes den nye version samlet, og
  en åben app tilbyder at genindlæse.

## Arbejdsgang
- Bygges i faser (se `PLAN.md`). Byg kun den aktuelle fase – spring ikke frem.
- Status: fase 1 (plantegning, hurtigstart, gå-tur, indtaling, beslutninger, eksport) er færdig. Fase 2 (flytning) er næste.
- Kør `node --test` og åbn siden lokalt uden konsolfejl før commit.
- Små, beskrivende commits på engelsk.
