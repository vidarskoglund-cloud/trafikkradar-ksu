# START HER – Kristiansund Live

**Sist gjennomgått:** 10.12.2026  
**Status:** Pågående stabilisering og strukturering. Kodeobservert status er ikke det samme som test av publisert drift.

Kristiansund Live er det nye profilnavnet for tidligere Kristiansund Trafikkradar / Flyradar KSU. Tjenesten viser trafikk, vær og lokale hendelser, med Kristiansund som fast kartanker. Behold eksisterende repo og nettadresse.

**Historisk checkpoint 03.12.2026:** Se [Driftskontroll](docs/DRIFTSKONTROLL.md) for lyn, vann, strøm, 25/50 NM-regler og feilrettingen ved tom flyliste. Bruker har bekreftet at siden fungerer igjen etter feilrettingen. Eldre status nedenfor er historisk der den er erstattet.

## Gjeldende checkpoint 10.12.2026

- Kontrollert mot main ved commit c3f84e74. GitHub Pages-utrulling bestod; kontrollert kjøring startet 10.12 kl. 07.16 norsk tid. Dette er ikke full nettleser- eller datakildetest.
- Kartmeny: behold Auto, Sentrum, Manuell og standardprofilene Kvernberget, Havna, Buss, Spisesteder, Veitrafikk, Lokale hendelser og Oversikt. Kartlag styres uavhengig. Personlige profiler, egne områder, favoritter og import/eksport er avsluttet (merge 1a8a7e5b). Se ROADMAP.
- Mellom: begrenset pilot for planlagte strømstanser er aktivert i kildekoden (frontend og Worker); klikkbart strømikon er innført. Uplanlagte brudd, vilkår for viderebruk og faktisk Worker-utrulling må kontrolleres separat.
- Cloudflare Web Analytics: offentlig nettstedstoken er konfigurert; faktiske besøksmålinger er ikke kontrollert.
- Nyere endringer omfatter jevnere AIS-bevegelse, roterende bussymbol og automatisert Mattilsynet-oppdatering.
- [PR #172 – AIS-resiliens](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/pull/172) slått sammen 10.12 (a9ebfdeb); GitHub Pages, Worker og kartregresjoner bestod. Bruker bekreftet zoom, fartøy og bevegelse på Sundbåten. Håndtering av faktisk kildeutfall er fortsatt ikke live-verifisert. Ved tom nasjonal AIS-feed beholdes siste bekreftede posisjoner i opptil ti minutter med forsinket status og stopp i animasjon/havnefokus.
- AIS: PR #174 (b6f7849b) reduserte animasjon fra 20 til 5 sekunder. Pages og regresjonstestene bestod. Bruker anslo ca. 30 sekunder posisjonsavvik og observerte ca. 44 sekunder mellom nye posisjoner; ikke instrumenterte målinger. Aktiv pilot: 15 s polling og cache, lokal sekundvisning av posisjonsalder, ingen overlappende oppslag. Felles historikkoppslag beholdes på minst 30 s. PR #176 (5e1d88e7) publisert med grønne tester, Pages og Worker; måling av faktisk forsinkelse/belastning gjenstår.
- 10.12: bruker bekreftet at Cloudflare «Builds for Preview branches» er slått av. Bygglogg for PR #172 viste Wrangler 4.172.1 og feil i `wrangler preview` knyttet til previews-konfigurasjon; produksjonskommandoen `cd worker && npx wrangler deploy` ble ikke endret. Gamle check-resultater kan fortsatt vises. Ny kontroll kreves før publisering.
- Lyn: PR #175 (489e6bff) er publisert; Pages, Cloudflare og kartregresjoner bestod. Skjermvarsel og 30 s automatisk fokus på tvers av profiler er implementert. Reell lynhendelse på PC/mobil gjenstår å verifisere.
- Sentrum: PR #177 (216bc890) er publisert; Pages, Cloudflare og kartregresjoner bestod. KSU/ENKB-koordinatene var allerede korrigert. Visuell markørkontroll gjenstår.
- Mellom: PR #178 (78e687d5) slått sammen; kartregresjoner og Pages deploy-jobb bestod, endelig Pages-arbeidsflytstatus sist pågående. Praktisk kilde- og visuell kontroll gjenstår.
- Aktiv kandidat: Politiloggen viser første melding, siste oppdatering og status separat i kartpopup. Eksisterende stedfesting, kategori, ikon og varslingsregler beholdes. CI, Worker/Pages og live-kontroll gjenstår. Eldre #140 skal ikke slås sammen ukritisk.
- Eldre opplysninger beholdes som historikk der de er erstattet av dette checkpointet.

## Viktige lenker

- [Publisert nettside](https://vidarskoglund-cloud.github.io/trafikkradar-ksu/)
- [Systemoppsett – gjeldende kilde- og intervalloversikt](docs/SYSTEMOPPSETT.md)
- [Driftskontroll – test og tilbakeføring](docs/DRIFTSKONTROLL.md)
- [Utviklingsplan](docs/ROADMAP.md)
- [Endringshistorikk – tidligere fullstendig START HER](docs/ENDRINGSHISTORIKK.md)
- [#18 Stabilisering og driftssikkerhet](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/18)
- [#19 Kodeoppdeling](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/19)
- [#20 AIS og havn](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/20)
- [#21 Visning og varsler](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/21)

## Historisk status (kodekontroll 24.11.2026)

- Fly: én aktiv ADS-B-posisjonskilde, adsb.fi. `app.js` angir 5 sekunders pause mellom fullførte oppslag; reell datatilgjengelighet kan være tregere.
- Fartøy: Kystverkets AIS via Worker, frontend-oppslag hvert 30. sekund.
- Avinor KSU: GitHub Pages henter XML og bygger JSON etter en 10-minutters plan; frontend leser hvert 10. minutt.
- Automatisk fokus, varsler, rutetjenester, spor og fartøyvisning er implementert, men full live-verifikasjon gjenstår.
- PR #59 rettet callsign ved ruteoppslag og avvisning av ugyldig rutecache. PR #60 utvidet inkludering av valgt fly i kartutsnittet til 100 NM. Koden er slått sammen i `main`; brukeropplevelse mot faktiske fly må fortsatt observeres.
- Tidligere opplysninger om 15 eller 60 sekunders flyoppdatering er historiske og skal ikke styre ny konfigurering.

## Fremdrift kodeoppdeling (24.11.2026)

- PR #64: trafikkmelding-hjelpere flyttet til `map/traffic-notice-utils.js`.
- PR #65: målrettet GitHub Actions-testworkflow opprettet.
- PR #66: lokal sporhistorikk flyttet til `aircraft/track-history.js`, med versjonsoppdatering av `app.js` for å unngå gammel nettlesercache.
- PR #68: rutecache flyttet til `aircraft/route-cache.js`, med lagring, validering, utløp og regresjonstester; live-kontroll etter sammenslåing gjenstår.
- PR #70: rene geometrihjelpere for kartfokus flyttet til `map/focus-geometry.js` med egne tester. Selve kartprioriteringen er uendret.
- PR #72: poengberegningen for automatisk flyfokus skilt ut til `map/aircraft-focus-priority.js`. 416 kombinasjoner sammenlignet mot gammel logikk, uten avvik. AIS- og kartstyring er ikke endret.
- PR #74: valg av automatisk kartmål og 30-sekunders sperre skilt ut til `map/focus-target.js`. 1 920 sammenligninger mot tidligere kode uten avvik. Selve zoomen, manuell styring og AIS-prioritet er uendret.
- PR #76: beslutningen om å flytte/holde kartet skilt ut til `map/focus-motion-decision.js`. 4 000 direkte sammenligninger uten avvik; Leaflet, zoom, manuell styring og fokusgrenser beholdt.
- PR #78: automatisk rutekontroll gjeninnført for KSU-fly inntil 50 NM eller sterke observerte innflyginger innen 25 NM, med høyest ett forsøk per kallesignal/dag i nettleseren. Workerens månedlige FlightAware-grense på 4,50 USD er uendret.
- PR #79: fjernsporing ved BGO/OSL og KSU bruker adsb.fi-kallesignal- og radiusoppslag. Identitetsbekreftelse med maks to nye rutekandidater per oppdagelsesrunde; bekreftet rute må omfatte både opprinnelsesflyplassen og KSU.
- PR #83: WIF5AD (LN-WDI) kobles til Avinors WF571 KSU→BGO ved bekreftet avgang, riktig tid og flyregistrering. Tidligere innflyging WIF5DY/WF570 beholdes separat; gammel ankomstkobling fjernes når ny operativ avgang identifiseres. Åtte isolerte funksjonskontroller bestått; live-kontroll gjenstår.
- Bruker meldte at nettsiden fungerte etter PR #77. PR #78–79 må testes mot ekte kommende BGO/OSL-fly, inkludert taksing og flyrute; full GitHub Actions-kjøring er ikke bekreftet.

## Besøksstatistikk – oppsett 24.11.2026

- PR #86: Klargjort Cloudflare Web Analytics for GitHub Pages med utelating av eierbesøk per nettleser i administrasjonssiden. Ingen endringer i fly/AIS/Worker.
- Historisk første status: nettstedstoken manglet. Oppdatert 10.12: token er konfigurert; faktiske besøkstall er ikke verifisert.
- Oppsett og test: [Besøksstatistikk](docs/BESOKSSTATISTIKK.md). Må ikke forveksles med lokal driftshistorikk i admin.

## Tidligere utviklingsrekkefølge (se gjeldende checkpoint først)

1. Fullfør test- og driftskontroll i #18, herunder publisert Pages, separat Worker, Tailscale/lokal server, AIS og manuell kartzoom.
2. Start deretter #19 med små, testbare kodeflyttinger. Ingen stor omskriving.
3. Arbeid videre med #20 og #21 uten å redusere eksisterende funksjoner.

## Regler for videre arbeid

- Les først denne siden, `docs/SYSTEMOPPSETT.md`, `docs/ROADMAP.md`, relevant issue og nyeste commit.
- Skill mellom bekreftede live-resultater, kodeobservasjoner, planer og historikk.
- Behold datakilder, polling, API-kostnadsgrenser, AIS og varslingslogikk med mindre egen endring er godkjent og testet.
- Bruk en avgrenset PR per oppgave. Dokumenter tester, feil og mulighet for tilbakeføring.
- Historisk tekst er bevart ordrett i `docs/ENDRINGSHISTORIKK.md`.
