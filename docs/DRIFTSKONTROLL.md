# Drifts- og publiseringskontroll – fase 1 (#18)

**Opprettet:** 24.11.2026. **Status:** Sjekkliste, ikke en attest på at live-testene er gjennomført.

## Før endring

- [ ] Noter `main`-commit/SHA og den siste bekreftet fungerende versjonen.
- [ ] Les `START-HER.md`, `docs/SYSTEMOPPSETT.md` og relevant issue.
- [ ] Avklar om endringen gjelder **kun Pages**, **kun Worker** eller **lokal Windows/Tailscale**. De publiseres og testes separat.
- [ ] Ta vare på eventuelle feilmeldinger og gjeldende kildestatus før tiltak.

## Sjekk i kode / test

- [ ] Kontroller JavaScript-syntaks for berørte filer.
- [ ] Kjør relevante `tests/*.test.cjs` i Node og noter resultat (ikke marker bestått ved manglende kjøring).
- [ ] For kartfokus: test KSU-fly på bakken, innflyging, valgt fly ca. 51,5 NM unna, fly utenfor 100 NM, manuell panorering og fokus på bevegelig fartøy.
- [ ] For ruter: test callsign uten datoprefiks, en kjent rute, ugyldig rute, manglende rute og sletting/utløp av cache.
- [ ] Kontroller at kilder, intervaller, FlightAware-kostgrenser og AIS-logikk ikke har endret seg utilsiktet.

## Etter publisering – Pages

- [ ] Kontroller at GitHub Pages-bygg og utrulling er vellykket, og noter commit.
- [ ] Åpne https://vidarskoglund-cloud.github.io/flyradar-ksu/ og kontroller at fly faktisk tegnes med tidsstempel/kildestatus.
- [ ] Kontroller `data/avinor-ksu.json`: `generated_at`, gyldig struktur og oppdatert tidspunkt.
- [ ] Kontroller flydetaljer, avgang/destinasjon, kartzoom, innstillinger, mobilvisning og manuell overstyring.
- [ ] Observer minst én reell flybevegelse og kartfokus. Ingen trafikk er ikke i seg selv en feil i integrasjonen.

## Etter publisering – Cloudflare Worker (bare ved Worker-endring)

- [ ] Bekreft egen Worker-deploy; en merge i GitHub beviser ikke deploy.
- [ ] Test `/health`, `/aircraft`, `/route` og AIS-/vær-endepunkter der de er berørt.
- [ ] Kontroller feilstatus og kostnader før nye API-oppslag.
- [ ] Bekreft at båtsporing virker uavhengig av eventuelle ADS-B-feil.

## Lokal server og varsler

- [ ] Kontroller Windows-oppstart, eventuell planlagt oppgave, lokal tjeneste og Tailscale-tilgang etter restart.
- [ ] Test ADS-B-dekning og hvordan ferske/gamle posisjoner vises ved bortfall.
- [ ] Test 50 NM-varsel, lyd og avvist nettlesertillatelse; noter mobilbegrensninger for bakgrunn/låst skjerm.
- [ ] Verifiser 30-minutters lokalt flyspor over refresh og ved signaltap.

## Feil og tilbakeføring

1. Stans nye endringer dersom fly, AIS eller kart blir ustabilt.
2. Noter tidspunkt, brukerobserverte symptomer, berørt endepunkt, relevant commit og gjeldende status.
3. For **Pages**: tilbakefør relevant merge/commit via egen PR, la Pages bygge på nytt, og test siden.
4. For **Worker**: vurder tidligere fungerende Worker-versjon separat, og bekreft deploy/helse etterpå.
5. For **lokal server**: bruk dokumentert tjeneste- og oppstartsprosedyre; ikke anta at GitHub-tilbakeføring endrer lokal server.
6. Dokumenter faktisk resultat og åpne avvik i issue #18.

## Neste produksjonskontroll – Kystekspressen PR #92

**Status:** GitHub `main` inneholder PR #92, men aktiv Cloudflare Worker-kode og AIS-produksjonsmålinger er ikke bekreftet. Ny kildekode i `worker/src/index.js` er **ikke** i seg selv en Worker-publisering. Kontrollmiljøet fikk ingen forbindelse til `/health` eller `/vessels` (DNS-/tilgangsfeil), som ikke beviser nedetid for andre brukere.

### Trygg kontroll i Cloudflare

1. Åpne **Workers & Pages → flyradar-ksu → Deployments**. Noter tidspunktet for siste aktive deploy og aktuell versjonsidentifikator. Lagre/identifiser siste fungerende deploy for rollback.
2. Åpne **Observability → Metrics/Logs** for **flyradar-ksu** (ikke kontosammendraget). Se spesielt CPU time, CPU limit exceeded, antall feil og eventuelle /vessels-feil siste døgn. Den tidligere kontoadvarselen dokumenterte minst 100 CPU-limit-brudd på tvers av Workers, ikke hvilken Worker som forårsaket dem.
3. Kontroller hvilke bundne ressurser og secrets som brukes. `worker/wrangler.jsonc` inneholder `TRACK_STORE`, `crons` og `keep_vars`; aldri erstatt bare en liten kodesnutt over en ukjent aktiv Worker-versjon.
4. Sammenlign **hele** aktiv Worker-kode med GitHub `main:worker/src/index.js` før publisering. Dersom den aktive Workeren inneholder uregistrerte produksjonsendringer, dokumenter disse og slå dem først sammen på egen branch i GitHub.
5. Bare når versjon, rollback og CPU-status er bekreftet: deploy den *komplette*, testede Worker-pakken fra riktig prosjektkonfigurasjon. Ikke overskriv secrets eller Durable Object-binding. GitHub-repositoriet har `worker/wrangler.jsonc` og `worker/package.json` med `wrangler deploy`; utfør dette bare fra et autorisert miljø med riktig Cloudflare-konto.
6. Test `/health` og `/vessels`, sammenlign svar og respons-/CPU-tid før/etter. Kontroller minst følgende AIS-scenarier uten å generere unødig last:
   - EKSPRESSEN, MMSI `258416000`: kategorisert hurtigbåt; ved fersk AIS-posisjon under 1 knop kan den vises i inntil 110 NM fra KSU
   - FJORDPRINSESSEN, MMSI `259604000`: samme regel
   - VINGTOR/NJORD/FRØYA: bare status `planned_dec_2026` i registeret; **ikke** automatisk behandlet som bekreftet rute 800-fartøy eller beholdt ved kai
   - Ukjente båter ved kai: fremdeles filtrert bort når de holder under 1 knop
   - Stillestående fartøy får ikke automatisk kartfokus
7. Kontroller på nettstedet at flysporingen og andre båter fortsatt vises, og følg med på Worker CPU/feilrate. Ved regresjon: **Rollback** til identifisert fungerende Worker-deploy, og noter resultatet i [#89](https://github.com/vidarskoglund-cloud/flyradar-ksu/issues/89).

**Gjeldende begrensninger:** Ingen Cloudflare-konto-/dashboardtilgang gjennom denne chatten, og ingen bekreftet live-svar fra Worker. Ingen Worker-deploy er utført her. Ikke merk testen eller publiseringen som fullført uten reelle målinger.

## AIS CPU-optimalisering – PR #94 (24.11.2026)

**Observerte feil før endring:** Cloudflare Observability logget flere `GET /vessels` med `Worker exceeded CPU time limit` 24.11.2026 kl. 20:23–20:25 CET. En tidligere Worker-oversikt viste 23,4 % feilrate; dette er ikke bevist som samlet AIS-feilprosent.

**Kodeendring:** `/vessels` går gjennom AIS-responsen én gang, regner avstand én gang per gyldig fartøy, og kategoriserer bare fartøy inntil 110 NM. Suksessfulle AIS-svar kan gjenbrukes med Cloudflare edge cache (30 sekunders s-maxage). Feilsvar lagres ikke. Kystekspressen og kaiunntak, kildene, fly/kart og frontend AIS-intervallet på 30 sekunder er uendret.

**Verifisert:** Målrettet `Map regression smoke tests` på PR #94 har bestått (GitHub run 45471257380). Separat `Map focus regression tests` har eldre feil i testoppsettet som ikke er løst i denne oppgaven.

**Produksjonsforbehold:** Cloudflare viste tidligere flere GitHub-merkede `Build/main` deployments, så push til `main` kan utløse automatisk Worker-utrulling i denne kontoen. Ikke anta at kildekode-merge er kun dokumentasjon. Bekreft aktiv versjon i Cloudflare Deployment etter merge, kontroller `/health` og `/vessels`, og sammenlign CPU-limit-feilrate/antall forespørsler før/etter. Gå tilbake til siste fungerende deployment hvis AIS-feilene øker. Unngå ekstra gjentatte kall for testing.

## Verifikasjonslogg

| Dato | Miljø | Kontroll | Resultat | Kilde/bevis |
| --- | --- | --- | --- | --- |
| 24.11.2026 | GitHub-kode | Gjennomgang av kildebeskrivelse og polling | Kodeobservert, ikke live-testet | `app.js`, `docs/SYSTEMOPPSETT.md` |
| 24.11.2026 | Ekstern live-tilgang | Forsøk på Pages, Worker `/health` og Avinor JSON | Ikke tilgjengelig fra kontrollmiljø; resultat ukjent | Kontrollen kunne ikke fullføres |

**Neste steg:** Kjør faktisk test på publisert side og maskinen med lokal ADS-B/Tailscale, og noter målte resultater her og i issue #18. Først deretter større kodeoppdeling (#19).


## Status 02.12.2026 – lyn, vann og strøm

### Bekreftet drift og endringer

| Område | Status og bevis |
| --- | --- |
| Lyn og torden | Worker `/thunder`: MET MetAlerts og Frost Lightning. Brukerrespons 02.12 kl. 23:14:28 CET: `lightning.state=ok`, HTTP 200 fra Frost, reelle posisjoner, UTC-tider og kA. Siste observasjon i responsen kl. 22:40:27 CET. Bruker viste kart med lynsymboler. Ingen full verifikasjon av automatisk zoom eller skjermmeldinger. |
| Frost | Cloudflare Secret `FROST_CLIENT_ID` inneholder Frost Client ID, ikke Client Secret. Først 401 med feil verdi; korrigert av bruker, deretter HTTP 200. Ingen nøkkelverdier skal dokumenteres. |
| Lynvisning | 150 km radius, siste 60 min, farger etter alder; fokus innen 75 km ved observasjoner siste 15 min, ca. 30 sekunder, 120 sekunders sperre mellom fokus, Kristiansund som anker. Kartlag kan slås av. `app.js`, `traffic-headline.js`, `index.html`. Commits 365b9d5, 3403dd0, 487260b, 36054ed, 5e02c1b, 0351d49. |
| Vann | Worker `/water-notices` leser kommunens offentlige Aktuelt-side og inntil fire artikler, cache 300 s. Brukerrespons 23:32:27 CET bekreftet HTTP 200 og artikkeltekst selv med cookie-banner. Respons 23:33:42 CET: artikkel 73582, `incident_status=boil_advisory_reported`, `display_title=Vannet er tilbake – kokeanbefaling gjelder`. `status_verified=false`: automatisk tolket sist meldte status, ikke bekreftelse på nåværende drift. |
| Vannvisning | Meldingsfelt med kilde og artikkellenke; blå markering. Kartlag bruker eksakt gatenavn i Kartverkets adresseregister, kommune 1505; omtrentlig gateposisjon, ikke områdegrense. Kartfokus 30 s med Kristiansund i utsnitt. Kun rapportert kokeanbefaling er kartlagt i første versjon. GitHub Pages deploy for 6ae04aa bekreftet vellykket; adresseoppslag, visning og zoom ikke funksjonstestet. Commits 50d36a4, 43ea102, 74af40c, 444add9, a2146a6, eee729f, feff168, b032c57, 6ae04aa. |

Kommunens testartikkel: https://www.kristiansund.kommune.no/aktuelt/oppdatering-vannet-stenges-i-helsings-gate-klokken-17-00.73582.aspx . Ikke bruk gammel overskrift som bevis for aktiv vannavstenging. Kokeanbefalingen er sist meldt gjeldende; sjekk eventuell senere opphevelse i egen melding. Statustolkningen må testes mot opphevede varsler og andre artikkelstrukturer.

### Strøm – pågående kildekartlegging, ikke aktiv integrasjon

- Offentlig kilde: https://mellom.no/driftsmeldinger/ . QuantInsight har separate outage- og announcement-apper. Worker `/power-source-check` er midlertidig diagnostikk; ikke en hendelsesfeed.
- Brukerrespons 02.12 kl. 23:40:05 CET: begge appene HTTP 200; JavaScript nødvendig. 23:41:35: begge offentlige JS-filer lest; outage-appen refererer til `/outage/properties.json`.
- Brukerrespons 23:43:36 CET: offentlig konfigurasjon HTTP 200, JSON, 130 tegn, nøklene ApiUrl og MapApiUrl. Identifiserte baser: `https://powerapi.prod.hub.quant.embriq.no/outage/` og `https://powerapi.prod.hub.quant.embriq.no/mapdata/`. Ikke bekreftet at basene gir offentlig hendelsesdata. Ingen nøkler, tilgangskontroll eller private nettdata skal omgås.
- Commits 69e7bdb, e5483ec, 89812ae. Worker og Pages for sistnevnte bekreftet deploy success. Ingen strømbruddvisning, avtale eller betalt API.
- Neste steg: avklare dokumentert offentlig endepunkt og viderebruksrett med Mellom/Embriq. Ikke gjett hendelsesstatus fra HTTP 200 på appens HTML. Fjern eller avgrens diagnostikk når kartleggingen er ferdig.

### Åpne driftsavvik / neste kontroll

1. `Map regression smoke tests` feiler gjentatte ganger. Logg for run 46978665093 viste blant annet eldre forventninger til police-status.js og rute-logikk. Feilene er ikke ferdig klassifisert; ikke erklær dem ufarlige eller endre testene bare for å få grønt. Sammenlign mot siste kjente stabile commit og kjør målrettede syntaks- og funksjonstester for nye endringer.
2. Verifiser live vannsymbol, oppdatert overskrift, utløp/opphevelse og manuell overstyring; kontroller lynmeldinger og zoom ved ferske observasjoner.
3. Kontroller Worker CPU og feilrate (særlig midlertidig diagnostikk av store JS-filer). Behold eksisterende fly/AIS, API-budsjetter og datakilder. Pages- og Worker-publisering dokumenteres separat.
4. Historikk: lokale kameraikoner fjernet (b31bc5e, 7cd991b). Bildefiler beholdt. LN-OQU-galleri har åtte registrerte WebP-filer; nye fartøybilder ble ikke publisert. Separat oppgave.

**Arbeidsform:** Oppdater denne loggen og systemoppsettet ved vesentlige endringer, med commit, faktisk API-respons, teststatus, forbehold og neste konkrete steg. Ingen private nøkler i GitHub. Dette er prosjektets tekniske dokumentasjon, ikke en separat arkivering i privat Google Drive.


## Ny automatisk kartprioritering – 02.12.2026

Brukerbeslutning: Kristiansund skal være kartets faste holdepunkt. Hendelser innen 25 NM prioriteres, og fly utenfor 50 NM skal ikke utløse automatisk utzooming. Dette erstatter tidligere krav om å inkludere valgt fly inntil 100 NM og eldre automatisk fjern-/rutevisning.

- `app.js` (2ad83a0): lokal prioritet innen 25 NM fra sentrum, flygrense 50 NM fra både KSU og sentrum. Fly mellom 25 og 50 NM er sekundære. Lokal politihendelse, lyn, vann og havnebevegelse kan få fokus; bysentrum inkluderes i automatisk utsnitt også ved finale/taksing og havnefokus. Lynobservasjoner utenfor lokalgrensen er fortsatt synlige i kartlaget. Ruteoversikt utløser ikke lenger automatisk zoom til andre flyplasser.
- Manuell kartstyring med eksisterende pause beholdes. Fjernsporing, datakilder, kartlag og ruteinformasjon beholdes; dette er ikke endring av API-budsjett eller dekningsområde.
- `index.html` (d64a803): cacheversjon `20261202-local-focus25`.
- `tests/focused-aircraft-auto-map.test.cjs` (7c23ea4): erstatter foreldet 100 NM-krav med grensekontroll 49,9/50/50,1 NM, lokal lynhendelse mot 40 NM-ankomst, byanker, mistet signal og manuell kontroll. Nye testresultater ennå ikke verifisert.
- Forrige testkjøring 46988350827: 70 bestått, 39 feilet av 109, herunder alle syv Kystekspressen/AIS-registertester bestått etter 2e9c818. CPU-testoppsett oppdatert i 21f9d17, resultat gjenstår å kontrollere. Eldre regresjonsfeil må fortsatt gjennomgås.

Neste: verifiser Pages-deploy og de nye karttestene, deretter faktisk kartvisning ved lokal hendelse, lokal innflyging og fly >50 NM. Strømfeed avventer avklart tilgang. Ikke endre Worker for denne kartoppgaven.


### 02.12.2026 kl. 23:55 – tom flyliste / feilaktig kildefeil

- Brukers skjermbilde viser 0 fly, 74 AIS-fartøy, synlig vannmarkør i sentrum og Safari-feil `Flydata feilet: null is not an object (evaluating 'p.lat')`. Dette er ikke bevis på nedetid hos flydataserverne.
- Konkret kodefeil: `queueOverflightRouteLookup()` kaller `isHighOverflight(selected)` også når `selected=null`. Sistnevnte kaller `ksuDistanceNm(p)` før null-kontroll. Tom flyliste kan derfor feilaktig rapporteres som datakildefeil.
- e7a025b: skiller datakilde, behandling, kartvisning og ruteoppfølging; beholder opprinnelig serverfeil under retry-pause; planlegger neste oppdatering i finally. bf3f414: null-sikret avstandsfunksjon, overflight-kø og filtrering av ugyldige posisjonsrader. 0502cb9: cacheversjon. 9a2fe3a: regresjonstest for tomt valg.
- Tidligere karttestkjøring 46989292426: 82/117 bestått, 35 feilet; alle nye 25/50 NM-karttester bestod. Pages publisert. Ny feilretting må fortsatt verifiseres i CI og på brukerens enhet.
- Vannmarkør er nå brukerobservert. Dette bekrefter plasseringens visning, ikke aktiv kokeanbefaling.


### 03.12.2026 – Politiloggen, navngitte vegobjekter

- Brukerens originalmelding 08.09 (ID 26k4lw) gjaldt farlig forbikjøring i Atlanterhavstunnelen, uten rapportert kollisjon. Hendelsen er avsluttet.
- Tidligere API klassifiserte feil som trafikkulykke. Korrigert negasjon/unngått kollisjon, bestemt form av forbikjøring og gjenkjenning av navngitte tunneler/bruer. Commits 148dbe7, 1d97507, bdb1077.
- Brukerbekreftet API 08.35.25 CET: label=Farlig forbikjøring, landmark=Atlanterhavstunnelen, active=false, street=null. Kildeuttrekket er fortsatt partial=true.
- Kartkode 915b831 og d0746d8: grå markering for avsluttede hendelser i tre timer, Kartverket-oppslag for navngitt tunnel/bru; ikke eksakt hendelsessted. Cacheversjon 20261203-police-landmarks. Ingen automatisk zoom for avsluttet hendelse.
- Gjenstår: bekrefte faktisk Kartverket-oppslag og synlig kartmarkering. Regresjonstester fortsatt ikke samlet grønne.


**Verifisert 03.12.2026 kl. 08.39 CET:** Brukers skjermbilde fra mobil/fullskjerm viser grå politimarkering ved Atlanterhavstunnelen og åpnet popup med «Farlig forbikjøring», 08.09, avsluttet, Kartverket-forbehold og lenke til originalmelding. Stedsoppslag og visning er dermed bekreftet for hendelse 26k4lw. Det er ikke bekreftet at markeringen forsvinner etter tre timer, eller at aktive hendelser får riktig automatisk fokus. Oppdateringsbanneret viste fortsatt gammelt navn; teksten er korrigert i site-update.js, commit cf38bca. Publisering av bannerendring gjenstår å verifisere.


### 03.12.2026 – Kristiansund Live, ny hovedside fase 1

Bruker godkjente kart-først-design og lokal situasjonsoversikt. 9b7bb50: større kart på mobil, hendelser øverst, navigasjon Kart/Hendelser/Vær/Rutetider, innstillinger i toppfelt, teknisk flykildeetikett skjult i vanlig nettleservisning, hendelser/vær først i desktop-sidepanel. 331bb5b: Politiloggen eksponerer nylige hendelser med landmark, status og originalmelding. 66d7c52: felles hendelsesliste (maks seks) gjenbruker politi-, vann-, DATEX- og lyn-snapshots; kildestatus for politi, vei og vann, ingen nye forespørsler. da5f922: script-cacheversjoner. Eksisterende immersive/fullskjerm, Worker og 25/50 NM-policy ikke funksjonelt endret. Pages deploy og CI var pågående ved kontroll. Gjenstår: faktisk visuell kontroll på mobil/PC/nettbrett, kilde- og layouttester, bedre symboler, samlet værvarselvisning, mindre duplisering, profil/logo. Eldre fullskjerm og tekniske kildevalg skal bevares. Ikke erklær full funksjonsverifikasjon før test.


### 03.12.2026 – visuell profil fase 2

Bruker godkjente videre sammenhengende utvikling (F = fortsett). Første hovedside da5f922: Pages success, regresjonstester failure. 55967f5 innførte felles lokale hendelsessymboler, KsuThunderStatus og 25 NM radius for lynoverskrifter. 4cfefb5 la til symbol-CSS og logo i header, Pages success; regresjonstester fortsatt failure. fb86b79 oppdaterte eksisterende SVG-appikon med stilisert kystkart, sentrum og grønt profilelement (ikke faktisk kildestatus). App-ID, start-URL og ikonfilnavn beholdt. aba76c3 og e3389d9 gjenbruker eksisterende MET farevarsel-polling (oransje/rød), merker planlagt/aktiv, utløp og kildeutilgjengelighet; delvis DATEX-datasett og lynkildestatus synlig. 48a5148 aktiverte scriptversjoner. Ingen ekstra API-kall, ingen Worker-endringer. Sluttpublisering og faktisk visuell kontroll ikke bekreftet. Samlede regresjonstester må stabiliseres; neste steg er kontroll av mobil/PC, forenkle dupliserte paneler og forbedre hendelsesdetaljer. Strømdata fortsatt avventer avklaring. Ikke likestill grønne profilelementer med bekreftet kildedrift.


### 03.12.2026 – forenklet hendelsesoversikt fase 3

48a5148: Pages success, CI 79/118 bestått, 39 feilet (run 47068739663). Ikke alle feil er ferdig klassifisert; flere er eldre avhengighets-/versjonsassertions. dc38705: kildepanelene for politi og vei er tilgjengelige under Vis kildedetaljer i vanlig nettleservisning, men skjules først etter vellykket rendering av samlet oversikt (e2db4ae/257fc11). 8ad4adc: Politiloggen viser partial og friskhet. dd4b3c5: fire hendelser som standard, Vis alle/Vis færre; separat tekst om utilgjengelige eller delvise kilder. 693299a: cacheversjon headline v9/politi v7. Syntakskontroll av begge JS-filer bestod. Isolert JS-test med simulert DOM bestod: fire av fem meldinger, ekspander/kollaps, partial-flagg for DATEX og Politiloggen samt guard for kompakt layout. Nye ID-er i HTML bekreftet unike. Ikke full nettlesertest; ny Pages-deploy må kontrolleres. Ingen Worker-, kartfokus- eller API-intervallendringer. Neste: visuell test, tilgjengelighet og kart-/kildepanelforbedringer; eldre CI-feil gjenstår.


### 03.12.2026 – kartbetjening og hendelsesdetaljer fase 4

693299a: Pages success, samlet CI failure. 77e557d/8e5044a/d18467f: Vis på kart for politi- og vannhendelser med faktisk eksisterende geokodet markør og eksakt kilde-ID; ingen kartknapp for uavklarte steder. Eksplisitt klikk kan aktivere det aktuelle kartlaget, stoppe autoovergang og bruke eksisterende 120 sek manuell pause; viser markør og popup. 06534b6: felles popup-typografi, knapper og cacheversjoner. d6a41a3: uendrede politimeldinger gjenbruker markører, utløpte hendelser avvises fra kartnavigering. 1aa95aa: cacheversjon event-navigation2. Isolert test av faktisk JS-funksjon bestått med gyldig ID, ugyldig ID uten kartendring, utløpt hendelse, aktivering av kartlag, stopp av automatisk overgang, manuell pause, zoom og popup. JS-syntaks bestått. Ingen nye datakilder/forespørsler, ingen Worker-endring. Vei/lyn/farevarsel har foreløpig ikke direkte kartknapp. Ny Pages-publisering og faktisk nettleserprøve gjenstår. Videre: test mobil/PC, øvrige hendelsestyper og regresjonsstabilisering.


### 03.12.2026 – kartkoblinger fase 5

Fase 4: Pages-publisering for 1aa95aa ble kansellert av nyere kjøring; dokumentasjonscommit faf03a1 publisert med success (run 47071512904). a968bdb utvider kartnavigering med DATEX-kildekoordinat og identitet, kontroll av utløp og tilgjengelig snapshot, prioriterer eksplisitt valgt vei innen mobilgrensen åtte markører, unngår rekonstruksjon ved uendret synlig datasett. Lyn kobles til sist viste observasjons-ID, med alder/friskhetskontroll; farevarsler kan zoome til offisiell eksisterende MET-tordenpolygon ved eksakt ID-match (ingen punktgjetting). c497f6d/f74b0d6/25bbe25: sammendrag og knapper Vis på kart/Vis siste lyn/Vis varselområde. Generelle MET-farevarsler uten tilsvarende polygon i /thunder har foreløpig ingen kartknapp; /weather-alerts inneholder ikke geometri. Ingen nye forespørsler eller Worker-endringer. 46026eb: tre nye permanente tester tests/local-event-navigation.test.cjs. Alle tre bestod i isolert JS-harness med simulerte Leaflet-kall; faktisk Node CI og nettlesertest gjenstår. fe0fa9d: cacheversjoner event-navigation3, headline v11, weather v4. Pages pending, samlet CI in progress ved kontroll. Neste: direkte kartkontroller (til sentrum/auto), visuell mobil/PC-test, fullstendig farevarselgeometri etter eventuell kildekontroll og stabilisering av eksisterende regresjonstester.


### 03.12.2026 – kartstyring og teststabilisering fase 6

Bruker bekreftet at siden ser bra ut og godkjente videre arbeid. Fase 5 e7be771 Pages success (47072513884). 2775ccb og 72ecc8d: Leaflet-kontroller Sentrum og Start auto/Auto på, også fullskjerm; Sentrum bruker byens eksisterende koordinater og 3 NM utsnitt med manuell pause i to minutter. Start auto fjerner pausen og nullstiller tidligere fokus før eksisterende fitMap evalueres; blokkert ved kamera/aktiv gest. Ingen endring i auto-fokusprioritering, kilder eller API-intervaller. 9327cfb: tre tester for kartstyring. f1b077e: CI kjører begge nye testfiler og syntakskontroller av vær/politi/overskrift; Pages success. CI 47073036827: alle seks nye tester bestått, 85/124 totalt, 39 feilet. Ni eldre testfiler korrigert fra hardkodet app.js?v=223 til kontroll av app.js?v= (bevarer rekkefølge/øvrige assertions); 387da39 og 8335afd oppdaterer road-renderer-fixture, utløpstest og tester aktiv police-status-v6.js inkl. partial. Endelig ny CI 47073219019 pågående ved kontroll. Brukerbekreftet visuell status gjelder før disse siste knappene. Gjenstår: visuell kontroll av knappene og videre diagnostisering av resterende CI-feil, generelle farevarselpolygoner.


### 03.12.2026 – regresjonsstabilisering fase 7

Fase 6 dokumentasjonscommit f2cf90f publisert med success (47073306912). CI 47073219019: 100/126 bestått, 26 feil. cd39e96: flysymboltestene fikk manglende remoteGround-fixture, cacheuavhengig scriptassertion og ny test av fjern-bakkevisning; CI 47073927999 113/127, 14 feil, alle flysymboltester bestod. 8bd1058: fartøysymboltestene fikk kartzoom/stationary/escape-fixtures, korrigerte rotasjonsregex og forventninger for eksisterende hurtigbåt/kystskip-prioritetsikoner, test av regional skalering og stationary. CI 47073970078 123/128, 5 feil; alle fartøysymboltester bestod. 39466fa/076b38b/e10d148/e0d4fcd: oppdaterte siste fem utdaterte assertions for nullguard, cacheversjon, godkjent lokal-først (ingen automatisk fullruteframing, sentrum/25/50 NM), flyplass/byestimat og eksisterende Worker-budsjett/free_only/Durable Object-vern. Ingen produksjonskode, Worker, datakilder eller betalte oppslag endret i denne fasen. Endelig CI 47074206539 var i kø ved kontroll; ikke erklær grønn før logg er verifisert. Visuell kontroll av siste kartknapper og generell farevarselgeometri gjenstår.

**Sluttverifisering fase 7:** GitHub Actions run 47074206539 fullført success: 128 tester, 128 bestått, 0 feil, 03.12.2026. Dette bekrefter automatiserte tester, ikke full visuell nettleserverifikasjon. Ingen produksjonskodeendringer i fase 7.


### 03.12.2026 – offisielle farevarselområder fase 8

7064daf: eksisterende /weather-alerts beholder MET Polygon/MultiPolygon (maks 50 000 koordinater, validerte grenser/lukkede ringer; ugyldig/manglende geometri gir tekstvarsel uten kartområde). Bufringsnøkkel v2; samme MET-oppslag og 600 s cache. Worker deploy success 47077056681. MET dokumentasjon: https://api.met.no/weatherapi/metalerts/2.0/documentation (GeoJSON er beta; geografisk filtrering og caching viktig). 774ec4f/f7e0462/3d07893: gjenbruker eksisterende værvarsel-snapshot, tegner offisielle røde/oransje varselområder med periode/kilde, ingen punktgjetting eller automatisk zoom. Samme ID i tordenlaget dedupliseres; eksplisitt Vis varselområde bruker eksisterende manuell kartpause. Felles kartlag Lyn og farevarsler, 4d2c938. Omfang fortsatt MET landvarsler for koordinat ved Kristiansund og eksisterende regionale tordenvarsler; ikke alle varsler i 25 NM, ikke marine/NVE-varsler. 7695a58 og 9eccb6e: fire nye permanente tester; alle bestått i isolert testharness. CI 47077307884 pågående og Pages 47077307897 pending ved kontroll. Faktisk live-varsel med polygon og visuell test ikke verifisert. Ingen nye API-forespørsler, betalte tjenester eller endring av 25/50 NM-policy.


### 03.12.2026 – værvisning og kildehelse fase 9

Fase 8 dokumentasjonscommit 1c5049e: Pages success (47077390367). 7a40596: tydeligere værkort, separate Kvernberget-observasjoner og sentrumsprognose, temperatur/vind primære, Oslo-tid, snapshot-friskhet 25 min med eksisterende 2t METAR / 3t prognosetidsvindu. 82ed819: KsuTrafficHealth basert på eksisterende fly/AIS-status, ingen serverdetaljer. ac73d9f/c3fe816: utvidbar Datakilder og tilgjengelighet med ti kilder (fly, AIS, politi, DATEX, vann, MET-prognose, METAR, røde/oransje farevarsler, lyn, tordenvarsler). Status Data mottatt/Begrenset/Ikke bekreftet/Kontrollerer/Pauset, ikke garanti for full dekning. Vanlig nettleser får fremhevede værkort, eksisterende fullskjermlayout beholdt. Ingen nye nettverksoppslag, Worker-endringer eller endret kartfokus. ea763a1 og c3adbf9: tre nye permanente tester for friskhet, delvise kilder og trafikkstatus, alle bestått isolert. CI 47078289686 pågående ved kontroll. Pages 47078289827 pending. Gjenstår visuell kontroll, eventuelt justering av rutetider og detaljpaneler.


### 03.12.2026 – samordnet rutetavle fase 10

Fase 9 08925b7: Pages success (47078363855). 31edb67/d90015e: Avinor-tavlen validerer generated_at og skiller mottatt, begrenset (over 25 min eller oppslagsfeil) og utilgjengelig (over 2 timer/ugyldig tid). Beholder eksisterende flymatch og lokal kartlogikk. Oslo-tid og escaping av fly/rutelabel. afacfca: Entur 800/805 viser bekreftet innstilt avgang, ingen gjetting om fartøy; utgåtte rutetider filtreres fortsatt. Feilstatus beholdes ved minuttvis rendering; etter 30 minutter vises ikke gamle tider. 4743b65: felles Rutetider på mobil og desktop, bevarer egne Avinor/Entur-ID-er og fullskjerm via display:contents. fface33/94f9fef/7b79649: kildestatus utvidet til 12, cacheversjoner. 366b987/f6d1083/3e25025: eksisterende Entur-tester oppdatert og to nye friskhetstester, inkludert i CI. Alle fem relevante HTML-ID-er er unike. Siste CI 47079323511 pågående ved kontroll; Pages 47079323350 i kø. Ingen nye forespørsler eller Worker-endringer. Praktisk visuell kontroll av rutetavle og faktisk kildestatus gjenstår. Neste: detaljer for valgt fly/fartøy og kontroll av kompakt/fullskjerm.


### 03.12.2026 – kompakte detaljpaneler fase 11

Fase 10 dokumentasjonscommit 9c7f667: Pages success (47079394543), CI 144/144. b7bbb1d/5582ef3: valgte fly viser rute, bevegelsesstatus, høyde/fart/kurs/vertikalhastighet før utvidbare Flere flydetaljer (registrering, ICAO, posisjonsalder, kilde og ruteoppslagsdiagnostikk). Samme fly beholder åpen/lukket detaljvisning ved oppdatering; fokus på summary forsøkes bevart. Fartøy viser navn, type, fart/kurs eller observert opphold, AIS-tid og eksisterende foto; tekniske felt er utvidbare også for fartøy i bevegelse. Manglende felt kan fylles ved senere AIS-oppdatering, quay-estimat bevarer merking. Samme fartøy beholder montert foto og åpne detaljer ved kompakt overgang. Ingen endringer i datakilder, kartprioritet, fotooppslag eller Worker. 7db9d51/09dc01a: tre nye permanente tester bestått isolert; CI 47079907993 pågående og Pages 47079907918 pending ved kontroll. Faktisk nettlesertest og fullskjerm/berøring gjenstår. Neste: visuell kontroll av detaljpaneler, tilgjengelighet og tilpasning av fullskjerm/liggende visning.


### 03.12.2026 – fase 12–14: kartlesbarhet og ny brukerbeslutning om prioritet

- Fase 12 PR #103, main 9e99817: 148/148 smoke, 118/118 ordinære utvidede tester; seks eldre motion-avvik er fortsatt ikke-blokkerende. Pages 47086616880 success. Brukerens PC-skjermbilde bekreftet ryddigere hovedvisning, ikke klikk, nærzoom eller fullskjerm.
- Fase 13 PR #105, main ac75183: kompakt kildefelt, hendelsesliste og værkort, prioriterte overskrifter. 151/151 smoke, 118/118 ordinære tester; Pages bekreftet success. Visuell kontroll av denne layouten gjenstår.
- Fase 14 brukerbeslutning: redningshelikopter/SAR, politi og luftambulanse samt lyn/torden, vann og strøm skal ha høy prioritet. Ordinær båt-, fly- og helikoptertrafikk likestilles. Skille mellom faktisk observert fartøy/fly og bekreftet nødsituasjon.
- Ny kartpolicy: ordinær kvalifisert trafikk rang 3, identifisert SAR/politi/luftambulanse og lokal lyn/torden/vann rang 20. Eksisterende geografisk tillegg +10 innen 25 NM består, slik at høyt prioritert fly innen 50 NM kan slå ordinær lokal trafikk. Første fokus på fersk stedfestet politihendelse har fortsatt egen kort overstyring. Fartøyets bevegelses-/6 NM-krav, flyets 50 NM-grense (fra KSU og sentrum), eksisterende zoom og manuell pause beholdes. Sikkerhetshendelser starter fokusvindu først ved valgt fokus. Vannkart begrenset til eksisterende stedfestede kokeanbefalinger.
- Toppfelt: høyprioritetsmeldinger får 3 av 4 12-sekunders visninger når ordinære meldinger også finnes; rotasjon innen gruppene. Avsluttede meldinger får ikke høyeste prioritet. Lokale hendelser sorteres etter samme sikkerhetsprioritet, inkludert identifisert nødtjenestefly uten å hevde at oppdrag pågår. Ordinære kvalifiserte trafikkmeldinger har lik grunnprioritet.
- Strøm: prioritet klar for senere verifisert hendelsesfeed; ingen strømdata tilkoblet. Kildestatus viser Ikke tilkoblet. Ingen nye nettverksoppslag, Worker- eller kostnadsendring. Ikke påstå at strømbrudd er kjent uten data.
- Fase 14 utviklingsgren ui/priority-emergency-local-events-20261203, avventer CI og PC-kontroll. Rollback: tilbakefør fase-PR. Prioritering, zoomgrenser og dataoppslag testes separat.

### 03.12.2026 – fase 15: én skjermside på PC

Brukerbeslutning etter nye skjermbilder: kun vesentlig informasjon i normal PC-visning, mål om én side uten rulling. Fase 14 PR #106: 154/154 smoke og 121/121 ordinære utvidede tester, seks tidligere motion-avvik. Merge 4463417. Fase 15 branch ui/one-screen-overview-20261203:
- Normal desktop: vis to hendelser som utgangspunkt, men behold alle høyprioriterte sikkerhetsmeldinger. Sekundære meldingsdetaljer åpnes ved behov. Kildebegrensninger markeres i kildesammendrag; full forklaring beholdes.
- Rekkefølge: hendelser, aktivt objekt, vær, rutetider. Behold kartstørrelse og rulling som sikkerhetsventil ved små vinduer eller åpne detaljer; faktisk skjermtilpasning må kontrolleres.
- Fartøyfoto og flytypeinformasjon bak native details; AIS-tid og sentrale statusfelt beholdes. Bildelookup og identitetspolicy uendret. Værkort i sidepanelet beholder temperatur, vind og vindkast, måling/prognose skilt; øvrige mål og kilde bak detaljer, manglende data fortsatt synlig. Mobilens separate værseksjon uendret.
- Neste to rutetider per transporttype som før; ekstra fly (inntil fire totalt) og hurtigbåt (inntil seks totalt) fra eksisterende datasett kan utvides. Ingen ekstra forespørsler. Bilde-/vær-/rutetidsdetaljer har native betjening. Enkelte detaljvalg gjelder også mobil/fullskjerm; disse må kontrolleres for regresjoner.
- Ingen Worker-, kartprioritet-, API-intervall- eller kostnadsendring. Avventer CI, Pages og faktisk PC-visning. Rollback: revert fase-PR.

### 03.12.2026 – mobiltilpasning etter godkjent PC-oversikt

- PC-hovedvisning og justert kameramarkør i Vågen visuelt godkjent av bruker. Kartposisjon er omtrentlig, ikke et verifisert kamerastativ. PR #118 er slått sammen.
- PR #119: av/på for nettleservarsler, uavhengig av nærhetslyd. Begge CI-jobber godkjent, merge 242f60d. Reell push-avmelding og påmelding i nettleser gjenstår å verifisere.
- Ny mobilvisning på samme URL, vanlig nettleser under 900 px. Kart med flystatus øverst, snarveier Kart/Hendelser/Fly/Sjø/Vær, to ordinære hendelser som utgangspunkt (alle høyprioriterte beholdes), samme aktive objekt og rutetidsgrupper som PC, kompakt vær, stor innstillingsdialog. Skjul duplikate rutetids-/værpaneler, behold utvidede vei- og politidata via innstillinger. Fullskjermmodus og installert app har fortsatt tidligere egne oppsett.
- Ingen endringer i Worker, kilder, kartprioritet eller oppdateringsintervall. Avventer CI og faktisk mobiltest (stående/liggende, berøring, snarveier, fullskjerm, varsler og dialog). PC-regresjon må kontrolleres. Rollback: revert fase-PR.


### 04.12.2026 – Mellom: offline pilot (testgren, ikke produksjon)

- Bruker bekreftet direkte nettlesertilgang til offentlig kart-endepunkt med HTTP 200 og JSON. Responsen hadde tom `outages` og ni `plannedOutages`, fordelt på tre vedlikeholdsarbeider. Polygoner er [lat, lon], tider UTC, og `showOnOutageMap` styrer visning. Ingen autentiseringskrav observert i brukerens direkte test; anonym tilgang fra Worker ikke verifisert.
- Brukeren sendte forespørsel til Mellom 04.12 om API og viderebruk. Avventer svar. Ingen automatisk ekstern innhenting, offentlig publisering eller kostnad godkjent i denne piloten.
- Testgren `test/mellom-power-20261204`, basert på 538dd289. Normalisering, fem minutters lokal cache, deaktivert Worker-rute /power-outages (503 ved deaktivert), og separat Leaflet-presentasjonsmodul med oransje polygoner, gruppering, Oslo-tid og ingen automatisk zoom. Ikke koblet til aktiv kartside. Ingen faktiske nettstasjonsdata lagret i testene.
- GitHub Actions run 47364836345 bestod 17/17 offline tester. Kartmodulen og fem nye tester er lagt til; samlet 22-testresultat ikke bekreftet ved dette notatet. Testene er ikke en Cloudflare live-test eller faktisk Leaflet-visuell test.
- Neste: sjekk samlet testkjøring, vurder visuell test med syntetiske data. Aktivt strømbruddformat, tillatelse, oppdateringsintervall og Worker-tilgang må avklares før aktivering. Ved kildefeil skal status være ukjent, ikke normal. Ingen automatisk fokus ved planlagte hendelser. Produksjon/main uendret.


### 04.12.2026 – visuell pilot og klargjort hovedkart

- PR #144 (fa60dc4) publiserte kun den separate, fiktive testsiden /preview/power/. Brukerens iPhone-skjermbilde bekreftet kartgrunnlag, to oransje områder og én gruppert hendelse; bruker meldte at det så bra ut. Andre scenarioer og popup er ikke individuelt bekreftet i nettleseren. Ingen Mellom-oppslag fra testsiden.
- 22/22 offline tester bestod i run 47365052735 og 47365099229.
- På testgrenen, ikke main: separat kontrollmodul map/power-main-pilot.mjs (a05974d), app.js (e5fd4af) og index.html (5868ccb) klargjør et deaktivert kartlag. Eksisterende kildestatus Strøm · Mellom forblir not-connected. Ingen polling eller automatisk fokus tilkoblet. Tre nye tester i 065ee4d; workflow 57c4c94 kjører samlet 25 tester, resultat ikke verifisert ved dette notatet.
- Neste: bekreft testkjøring og full kartregresjon før eventuell merge. Avvent Mellom om tillatelse og intervall, og verifiser aktivt strømbruddformat samt Worker-tilgang. Ikke aktiver strømdata, røde områder eller pushvarsler før dette. Hovedkart i produksjon uendret; kun separat fiktiv testside publisert.


### 04.12.2026 kl. 17.27 – reell Cloudflare-forbindelse bekreftet

- Engangstest 47375907589 kl. 17.26 feilet med TypeError i fetch; HTTP 502 var vår egen respons, ingen bekreftet upstream-status. Årsak ikke fastslått.
- Revidert diagnose 6bd630b / dbb7898 bruker redirect:manual og avgrenset feilkategori. GitHub Actions run 47376081770 logget 16:27:33.089Z: ok=true, stage=json, http_status=200, content_type=application/json, expected_arrays=true, active_entries=0, planned_entries=9. Ingen omdirigering fulgt, ingen autentiseringsomgåelse og ingen rådata logget. Midlertidig remote preview, ikke produksjonsdeploy.
- Offline testserie 25/25 bestod i run 47376081516. Gmail-søk etter svar fra Mellom ga ingen treff ved kontroll. Faktisk aktivt strømbruddformat er fortsatt ikke observert. Før produksjonsaktivering: avklar viderebruk og intervall, full regresjonstest og integrasjonstest; ingen kontinuerlig innhenting aktivert.


### 04.12.2026 – full dataflyt klargjort, fortsatt deaktivert

- Mellom-reader 18f0154 og Worker-tilkobling 55e416d bruker verifisert offentlig kart-endepunkt, GET, redirect:manual, JSON-validering, 12 s timeout, fem minutters cache per Worker-instans og fem minutters pause ved feil. Eksplisitt enabled:false. Ingen nye reelle kildeoppslag i denne fasen.
- Frontend polling 968adde og app.js bde4044 klargjør oppslag mot egen /power-outages hvert femte minutt, men POWER_PILOT_ENABLED=false. Ingen automatisk kartfokus eller push. Kildestatus forblir not-connected.
- Syv nye tester; workflow ddeed6e kjører 32 isolerte tester. Resultat ikke bekreftet ved dette notatet. Full kartregresjon og end-to-end-integrasjon er fortsatt utestet; per-instans cache er ikke en garanti for global kildefrekvens. Før aktivering: avklar vilkår/frekvens med Mellom, vurder delt cache/overordnet begrensning, verifiser aktivt strømbruddformat og test hele dataflyten. Hovedgren og produksjons-Worker uendret.


### 04.12.2026 – integrasjons- og regresjonstest

- 14bc22d: to nye integrasjonstester med fiktiv upstream, faktisk Worker-ruteblokk, polling og kartkontroller; kontroll av kildeutfall, cache, ukjent aktivt format og isolasjon av eksisterende kartlag. 34/34 strømpilottester og syntakskontroller bestod i 47376840754.
- Samme kjøring av eksisterende CJS-testfiler feilet på flere eksisterende funksjonsområder. Årsak ikke fastslått. 20f4618 starter sammenligning med eksakt opprinnelig main 538dd289, samme testkommando, uten å endre gamle tester. Resultat ikke bekreftet ved dokumentasjon. Ingen nye reelle Mellom-oppslag, ingen produksjonsendring. Gmail-søk etter svar fra Mellom uten treff.


### 04.12.2026 kl. 17.32 – regresjonssammenligning fullført

- Sammenligningsskriptet i 20f4618 hadde en regex-sitatfeil (run 47376956384); rettet i 8ade7a9 uten å endre noen eksisterende tester.
- Run 47377119960: success. Eksakt baseline 538dd289 og pilotkandidat: begge 369 eksisterende tester, 356 bestått, 13 feilet, 0 avbrutt/hoppet over. Identisk sett av 13 feilnavn; ingen nye feil. 34/34 separate strømtester bestod. Dette dokumenterer ingen ekstra observerte testfeil, ikke at eksisterende funksjoner er feilfrie. Behandle eksisterende feil separat (kartfokus/fartøy/flybevegelse/rute/politi). Full live-integrasjon er ikke aktivert. Ingen nye kildeoppslag eller produksjonsdeploy. Avventer avklaring fra Mellom; før aktivering må global oppslagsbegrensning og aktivt format avklares.


### 04.12.2026 – felles oppslagsbegrensning

- 0c1cfcf / 7505e29: persistent oppslagsbudsjett i egen globalt navngitt PowerStore (mellom-global-v1). Reservasjon lagres før kildeoppslag, minst fem minutter mellom forsøk; feil, samtidige klienter og restart håndteres uten lokal fallback. Bare normalisert resultat lagres. Utgåtte planlagte områder filtreres ved lesing.
- 2509ca9 / 6843071: separat POWER_STORE-binding og v2 SQLite-migrasjon klargjort på testgren, eksisterende TRACK_STORE beholdt. POWER_SOURCE_ENABLED=false, frontend fortsatt deaktivert. Ingen Cloudflare-deploy, ingen nye Mellom-oppslag. Faktisk global garanti er avhengig av korrekt utrulling av én Durable Object-identitet; dette er ikke verifisert i Cloudflare ennå. Engangsdiagnostikk separat, ikke del av ordinær innhenting.
- 6 nye tester i b770074, workflow 329df34, integrasjon utvidet gjennom simulert felles binding i 6738db6. Samlet 40 strømtester planlagt kjørt; resultat ikke verifisert ved notatet. Gmail-søk uten svar fra Mellom. Viderebruk og intervall må avklares, og aktive strømbrudd har fortsatt ukjent format.


### 04.12.2026 – siste integrasjonskontroll og aktiveringsstopp

- 47377643178 (6738db6) og 47377697032 (5ad6966): begge success; 40/40 strømtester, inkludert simulert komplett kjede gjennom felles oppslagsbudsjett, og sammenligning med baseline uten nye feil. De 13 eksisterende testfeilene er ikke rettet.
- Ingen svar fra Mellom ved Gmail-kontroll. Ikke start flere rutinemessige kildeoppslag eller deploy før avklaring. Foreslått femminutters intervall er ikke godkjent av kilden. Aktive strømbrudd, global begrensning i utrullet Cloudflare og faktisk hovedkartvisning er ikke ferdig verifisert.
- Ved avklaring: kontroller vilkår og intervall, gjennomgå testgren mot da gjeldende main, verifiser separat PowerStore-migrasjon og global begrensning med fiktiv upstream først; kontroller kildehelse, kartlag og deaktivering før godkjent begrenset live-aktivering. Ukjent aktivt format skal fortsatt gi begrenset status, ikke røde områder eller automatisk fokus. Behold begge gates av frem til aktivering er godkjent. Ved feil: deaktiver først frontend og upstream, behold eksisterende kart og TRACK_STORE. Ikke reverser migrasjonen ved å slette lagrede objekter.


### 04.12.2026 kl. 17.38 – praktisk runtimekontroll og kildestatus

- Etter brukerens ønske fortsetter teknisk klargjøring parallelt med avklaring fra Mellom. Run 47378125383 (fc88a98) bestod: Wrangler dry-run av faktisk Worker-bundle og bindingene, inkludert POWER_STORE, uten opplasting. Separat lokal workerd-runtime med faktisk SQLite Durable Object-lagring og fiktiv kilde: 20 samtidige forespørsler ga ett kildeoppslag; cache og budsjett overlevde prosessomstart. Ingen reelle kildeoppslag, ingen ekstern Cloudflare-migrasjon/deploy. Dette er lokal runtimeverifikasjon, ikke verifikasjon av global produksjonsdrift.
- 750aacc / 2643dec / 0c1a074: kartlagets valg huskes når funksjonen aktiveres, kildestatus koblet til faktisk frontendmodell. Av som standard, viser ikke tilkoblet. CI for disse siste endringene ikke verifisert ved notatet. Planlagt neste praktiske kontroll: integrert kartvisning og aktiveringsplan; ordinær Mellom-polling fortsatt av.


### 04.12.2026 kl. 17.43 – integrert hovedkart-forhåndsvisning

- Browser integration run 47378627417 (f928327) bestod i Chromium med simulert power-feed. 40/40 strømtester og ingen nye regresjonsfeil i 47378627529. Skjermbilde i Actions artifact 15861283740 (7 dager).
- PR #145, squash 216c1feec61a7e35cb9405a990e056e8752659db, kun seks nye filer under preview/main-power/. Hovedkart og Worker-kode uendret. Forhåndsvisningen bruker hovedkartets utforming, to syntetiske strømområder, tydelig testbanner, CSP connect-src none, ingen PWA-registrering, varsling eller analytics, minnebasert settings-isolasjon. Øvrige livekilder ikke tilgjengelige i denne forhåndsvisningen; kartfliser tillatt. URL https://vidarskoglund-cloud.github.io/trafikkradar-ksu/preview/main-power/. Pages-utrulling og faktisk nettleserverifisering av den publiserte varianten ikke bekreftet ved notatet. Bruker kan teste visning, popup og kartlag. Ingen reelle Mellom-data publisert.

- Pages run 47379167567 completed success for commit 216c1feec. Publisering bekreftet av GitHub, men direkte åpning via chat-verktøyet utilgjengelig. Brukertest av publisert side gjenstår. Ingen produksjons-Worker endret.


### 09.12.2026 – AIS: tomt nasjonalt datasett

Bruker observerte ingen fartøy i Havna, selv om laget var aktivert. Direkte Worker-svar 15:10:13 UTC hadde ok=true, upstream_rows=0, parsed_coordinates=0 og count=0. Senere samme kveld bekreftet bruker at fartøyene var tilbake på mobil. Årsaken hos kilden er ikke verifisert. Kartmenyen er praktisk testet og godkjent av bruker; ingen menyendring.

Tiltak på egen gren: Worker avviser tomt nasjonalt datasett, ugyldig datasett og null brukbare koordinater før mellomlagring og felles havne-/sporobservasjoner. Ny cache-nøkkel. Gyldig nasjonalt datasett med null lokale fartøy er fortsatt gyldig. Frontend avviser også eldre Worker-svar med diagnostikk som viser tom kilde, beholder siste bekreftede posisjoner i opptil 10 minutter med forsinket status, stanser animasjon og hindrer automatisk havnefokus på utdaterte AIS-data. Etter tidsgrensen fjernes gamle markører. Ingen nye kilder, endrede intervaller eller ekstra forespørsler innført. Automatiske tester, Pages-publisering og separat Worker-utrulling må bekreftes. Neste: samsvar mellom kartmarkører og automatisk fokus, deretter lokale hendelser. Tilbakeføring: revert av avgrenset PR og separat Worker-versjon dersom nødvendig.


### 10.12.2026 – Cloudflare-bygg avklart

Byggloggen for d1c5202a viste Wrangler 4.172.1 og feil knyttet til previews-konfigurasjon ved `npx wrangler preview`. Brukeren slo av Builds for Preview branches. Produksjonskommando og øvrige innstillinger ble beholdt. Cloudflare Workers Builds, Pages build og Pages deploy er bekreftet success på main 3baac67a etter dokumentasjonsmerge #173. Begge karttestene på tidligere AIS-commit bestod. Ny commit på AIS-grenen utløser ny kontroll; ingen funksjonell kodeendring i denne commit. Etter merge må Pages, Worker og faktisk AIS-respons kontrolleres separat.


### 10.12.2026 – Sundbåten: redusert visuell AIS-forsinkelse

PR #172 er slått sammen (a9ebfdeb). Pages, Cloudflare Worker og automatiske kartkontroller bestod. Bruker bekreftet fungerende zoom, synlige fartøy og bevegelse på Sundbåten, men anslo omtrent 30 sekunder etter faktisk plassering i havna; ikke en instrumentert måling. Kildealder, 30 s polling og 20–30 s cache kan bidra. Godkjent første tiltak: reduser VESSEL_TWEEN_MS fra 20000 til 5000, uten å endre datakilde, polling, Worker-cache, kartfokus, feilfallback eller innføre fremtidsprediksjon. Oppdater cacheversjon og regresjonstester, inkludert bruk av produksjonskonstanten fremfor tidligere hardkodet 24 s i test. Målet er opptil 15 s kortere overgang, ikke garanti om faktisk total forsinkelse. Ny test/publisering og praktisk kontroll gjenstår. Ved behov revert av avgrenset PR.


### 10.12.2026 – Lyn: felles skjermvarsel og profiloverstyring

Bruker rapporterte mottatt mobilvarsel uten automatisk kartfokus. Konkret observasjon og valgt profil er ikke verifisert. Koden viste ulike geografiske fokusgrenser og at profilmodus returnerte før Auto-kandidatene ble vurdert. Godkjent løsning: gjenbruk eksisterende Frost-snapshot hvert 60. sekund, vis skjermvarsel uavhengig av push-abonnement i 30 s med faktisk observasjonstid og avstand fra sentrum. Episodeutvalg samsvarer med pushens radius 25 NM fra Kvernberget, fersk observasjon maks 10 min, og ny episode etter mer enn 30 min uten lyn. Klientbasert deduplisering i åpen side (ikke mellom faner eller omlasting). Midlertidig zoom viser Kristiansund og relevante ferske lynpunkter i alle automatiske kartprofiler; tidligere valgt profil beholdes. Manuell/pause/gest, aktivt popupvindu og avslått lynlag hindrer automatisk zoom, men ikke skjermmelding. Brukerens eksplisitte profilvalg avbryter midlertidig fokus. Vis på kart bruker eksisterende hendelsesnavigasjon, som kan aktivere laget ved eksplisitt klikk. I Auto beholdes prioritet for aktive politi-/beredskapsflyfokus. Ingen nye datakall, Worker- eller push-endringer. Ved kildefeil fjernes aktivt skjermvarsel. Kandidat må testes og publiseres; reelt lyn og visuell kontroll på PC/mobil/immersive gjenstår. Tilbakeføring: revert PR. AIS 15 s polling/cache er ikke innført.


### 10.12.2026 – AIS: kandidat for raskere oppdatering

PR #175 er publisert (489e6bff), med grønne Pages-, Cloudflare- og regresjonskontroller; reelt lynvarsel på skjerm gjenstår. Brukeren observerte tidligere ca. 44 s mellom endrede Sundbåt-posisjoner og ca. 30 s posisjonsavvik. Dette er visuelle anslag, ikke en måling av kildeforsinkelsen. Kandidaten endrer nettleserens AIS-intervall og Worker-cache fra 30 til 15 s, med ny cache-nøkkel v4, sperre mot overlappende nettleseroppslag, uendret 5 s interpolasjon og uendrede feilhåndteringsregler. Delte havne-/sporhistorikkoppslag fra nettleseren er begrenset til minst 30 s mellom oppslag. Valgt fartøys AIS-alder oppdateres lokalt hvert sekund. Worker kan ved kontinuerlig bruk hente nasjonal feed og skrive delte observasjoner opptil dobbelt så ofte per aktiv edge; faktisk belastning må kontrolleres i Cloudflare. Kystdatahusets API-side oppgir ingen fast bruksgrense, men ber om hensyn til høy belastning: https://kystdatahuset.kystverket.no/artikkel/api-tilgang. Ingen nye leverandører eller betalte tjenester. Ved feil/økt belastning revert PR. Kontroller CI, Pages, Worker, CPU/feilrate og faktisk posisjonsalder før piloten regnes som godkjent. 


### 10.12.2026 – Separat Sentrum-markør

PR #176 (5e1d88e7) er publisert med grønne Worker-, Pages- og regresjonskontroller. Faktisk AIS-posisjonsforsinkelse og driftsbelastning gjenstår. KSU/ENKB-rutepunkter er allerede korrigert i main via airportCoords(). Kandidaten fullfører gjenværende del av #143: nøytral, ikke-klikkbar Sentrum-etikett på eksisterende byreferanse, zoom 10–15. Flyplassmarkør, rutegeometri, fokus, AIS, lyn og Worker beholdes. CI og visuell kontroll gjenstår.


### 10.12.2026 – Mellom i Lokale hendelser

PR #177 (216bc890) publisert med grønne kontroller. Visuell kontroll gjenstår. Kandidaten gjenbruker den eksisterende planlagte strømstansmodellen fra samme 300 s polling, og viser et kompakt, utvidbart sammendrag i Lokale hendelser uavhengig av kartlagets synlighet. Teller planlagte polygoner, grupperer meldinger etter eksisterende modell, viser norsk tid, planlagt tidsrom og kilde. Tom liste over uplanlagte brudd merkes «0 uplanlagte brudd meldt», ikke bekreftet normal strømforsyning; ukjent aktiv status vises uttrykkelig. Kildeutfall fjerner listen og viser utilgjengelig. Ingen ekstra oppslag, Worker-endring, nye varsler eller fokusendringer. CI, publisering, faktisk kilde og visuell kontroll gjenstår. Erstatter gjenværende funksjon i eldre #148 ved verifisert publisering.


### 10.12.2026 – Politiloggen: første melding og siste oppdatering

Kandidat viderefører gjenværende oppgave fra #140 på gjeldende main. Worker legger til `first_at` fra tidligste gyldige publiserings-/opprettelsestid i meldinger, med trådens opprettelsestid som reserve; siste oppdatering brukes aldri alene som første melding. Feltet er null hvis ukjent. Cache-nøkkel politiloggen v11. Kartpopup viser første melding, siste oppdatering, pågående/avsluttet status i Oslo-tid; dato ved eldre eller dagsskiftende hendelser. Eksisterende offentlig kortversjon, stedfestingsforbehold, kilde, kartikon og varsler beholdes. Ingen endret polling eller nye kilder. CI og live-verifisering gjenstår; syntetiske testdata er ikke bekreftelse på reelle hendelser.


### 10.12.2026 – Samlet publiseringskontroll og stabiliseringsfase

PR #175 (489e6bff), #176 (5e1d88e7), #177 (216bc890), #178 (78e687d5) og #179 (3515083f) er publisert. PR-testene bestod. For #179: kartregresjon 48548762584, Pages 48548762577, Worker 48548762570, Mattilsynet 48548762509 alle completed success; Cloudflare Workers Builds også success. Main c8ef70f6 har grønne Pages-/Workers-kontroller. Direkte nettlesertilgang manglet og HTTP-åpning av offentlig nettside og Worker /health var utilgjengelig fra chat; dette er en verktøybegrensning, ikke påvist produksjonsfeil. Ingen nye funksjonelle endringer planlagt i stabiliseringsfasen.

Praktisk kontroll gjenstår:
- AIS: observer minst flere reelle posisjonsendringer på Sundbåten; sammenlign med tidligere visuell observasjon på ca. 44 s. Noter alder og tid mellom nye posisjoner; 15 s polling garanterer ikke kildefrekvens. Kontroller Cloudflare CPU, forespørsler og feilrate før permanent godkjenning.
- Sentrum: synlig ved zoom 10–15, skjult utenfor; KSU-rutepunkt forblir Kvernberget.
- Mellom: se faktisk kildehelse, utvidbar oversikt og klart skille mellom planlagt tidsrom, ukjent uplanlagt status og kildeutfall; avklar fortsatt vilkår for viderebruk. Ingen økning i polling.
- Politiloggen: sammenlign faktiske første/siste tidspunkter med originalmeldingen; behold forbehold ved manglende tidspunkt.
- Lyn: neste reelle hendelse; kontroller skjermvarsel og fokus i automatisk profil samt respekt for manuell modus.
- Eldre PR #140, #143, #148 holdes åpne frem til praktisk kontroll, skal ikke merges ukritisk. #1 og #25 vurderes separat.

Dette checkpointet erstatter eldre kandidat-/publiseringsstatus, men ikke historiske testfunn eller uavklarte kildevilkår.


**Brukerobservasjon 10.12.2026 kl. 14.39 (Europe/Oslo):** Bruker rapporterte «alt ser normalt ut». Første generelle visuelle kontroll godkjent. Ingen påvist feil som krever kodeendring. Dette erstatter ikke måling av AIS-forsinkelse og Cloudflare-belastning eller hendelsesspesifikke tester av lyn, politi og Mellom. Behold gjeldende versjon i normal drift. Ingen nye funksjoner nå.


### 11.12.2026 – Offentlig forsvarsinformasjon (kandidat)

Bruker ønsket tydeligere militær kategori og godtok avgrenset presentasjon. Eksisterende flysymboler beholdes. Fartøy som allerede vises og har kildeoppgitt AIS-type 35 får en dempet, separat typefarge og kildepresisert detaljtekst; ikke en bekreftet identitet, et oppdrag eller et nytt sporingsfilter. Kystvakten gis ikke en antatt identitet uten eksplisitte data. Ingen endring i prioritering, bevegelseslogikk, dekning, kilder, polling eller push. Ny statisk oversikt under Lokale hendelser for generelle, manuelt kvalitetssikrede kunngjøringer fra Forsvarets offisielle nettside, med datointervall og kilde. Listen er tom ved etablering, og tom liste betyr ikke at ingen øvelser pågår. Ingen automatisert posisjonsbasert varsling. CI, publisering og praktisk visning gjenstår.


### 13.12.2026 – Lokale politihendelser, PR #188

Bruker ønsker at alle offentlig publiserte politihendelser i Kristiansund kommune vises i hendelsesoversikten, også avsluttede ordenshendelser. Publisering skilles fra kartprioritering. PR #188 beholder godkjente brede stedsnavn og avgrenset generisk kontekst for ordenshendelsen på Rensvik, uten privatadresse eller personopplysninger. Eksisterende 24-timersvindu, kartfokus og pushregler er uendret. Cache v12. Første testkjøring feilet; cacheassertion rettet og egen konteksttest lagt til. Begge PR-tester bestått. Merge bfffe5112bcb3b441a25e83dd71aa5359e4edd9d. Worker 49040198784, Pages 49040198771 og regresjon 49040198761 alle fullført med success. Faktisk visning av Rensvik-meldingen og andre lokale hendelser er ikke verifisert i nettleser eller live Worker-respons. Kontekstregelen er foreløpig avgrenset, ikke generell automatisk oppsummering. Neste steg: praktisk kontroll av sted, beskrivelse og avsluttet status uten automatisk zoom.


### 13.12.2026 – Passive politimarkører, PR #189

Brukeren så ingen markør på Rensvik etter PR #188 og godkjente passive områdemarkører uten autozoom/push. PR #189 innfører area_only separat fra map_eligible for ordenshendelser og andre kategorier med godkjent, bredt stedsnavn. Rensvik, Frei og Gomalandet bruker Kartverkets offentlige SSR-referansepunkter (219855, 922313, 73278), Nordlandet/Kvernberget eksisterende områdepunkter; øvrige godkjente navn krever entydig, lokal, bred navnetype fra Kartverket. Ingen private adresser geokodes. Rensvik kan beholdes når strukturert område er Frei og den avgrensede meldingsregelen uttrykkelig bekrefter Rensvik. Grå områdemarkør med kilde, tidslinje og uttrykkelig forbehold; manuell visning begrenset til zoom 13. Alle tre automatiske politifokusveier ekskluderer nye områdemarkører. Ingen endring i pushregler eller tidsvindu (avsluttet 24t, aktiv 6t i kartet; kontroller uendret). Cache v13, police UI v12. Første CI feilet på testisolasjon; rettet, begge PR-tester bestått. Merge d56f137633fa34444250083f24c83308ab6933c5, Worker-jobb 49041334332 bestått, Pages 49041334316 bestått, regresjon 49041334407 bestått. Direkte nettleser/Worker-respons kunne ikke åpnes fra chat, så faktisk live-visning er ikke bekreftet. En utløpt hendelse gjeninnføres ikke. Praktisk kontroll ved neste offentlig publiserte lokale ordenshendelse med godkjent område. Ingen endring i tidsgrensen.
