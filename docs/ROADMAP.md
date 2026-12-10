# Flyradar KSU – utviklingsplan

**Sist gjennomgått:** 24. november 2026  
**Status:** Plan og prioriteringer; ikke en liste over ferdigtestede funksjoner.

## Formål

Videreutvikle Flyradar KSU fra et kart for fly rundt Kristiansund/Kvernberget til en oversiktlig kart- og sporingsplattform for **Kristiansund og Nordmøre**. Fly, helikoptre og båter kan dele kart, men ha separate datakilder, status, spor og varsler. KSU og Kristiansund havn er prioriterte områder.

**Hovedregel:** Stabilitet og lesbarhet foran flest mulig funksjoner. Behold et ryddig kart, og forbedre i små, kontrollerte endringer.

## Dagens implementasjon (kontrollert i `main` 22.11.2026)

| Tema | Implementert / observert | Begrensning / kontrollbehov |
| --- | --- | --- |
| Fly/helikopter | Én aktiv ADS-B-posisjonskilde (adsb.fi); `app.js` venter 5 sekunder etter fullført oppslag før neste | Avhengig av Windows-server, internett og mottakerdekning; test automatisk omstart |
| Båter | AIS fra Kystverket via Cloudflare Worker; frontend oppdaterer hvert 30. sekund | Faktisk AIS-posisjonsoppdatering kan være tregere |
| Kartfokus | KSU-innflyging, landing/taksing og lokale fly; bevegelige fartøy ved Kristiansund havn | Må testes ved faktiske samtidige hendelser og manuell zoom |
| Sporhistorikk | Flyspor lagres lokalt i nettleseren, planlagt tidsvindu 30 minutter | Lokal lagring er per nettleser/enhet; må verifiseres etter refresh og signaltap |
| Flyruter | Avinor-ruter, ekstra rutekilder og lagret informasjon per flynummer/dag | Rutedata kan mangle eller være usikre; test feiltilfeller og utløp |
| Varsler | 50 NM-varsel, nærhetslyd, operativ status på kartet | Mobilbakgrunn og lyd avhenger av OS/nettlesertillatelser |
| Flyfoto og fartøyinfo | Flytypekort, noen registreringsbilder, AIS-detaljer | Bilder/lisenser må verifiseres; ikke forveksle typefoto med individuelt fartøy |
| Administrasjon | Teknisk status og FlightAware-forbruk | Gjennomgå om logg og kostgrenser er korrekt og lett forståelige |

### Viktige eksisterende valg

- **KSU:** 63.1118, 7.8245; Kristiansund havn er sekundært fokusområde.
- **Oppdatering (kodekontroll 24.11.2026):** Flyoppslag starter 5 sekunder etter forrige fullførte oppslag (`nextRefreshMs()`); AIS forsøkes hvert 30. sekund. Avinor hentes hvert 10. minutt. Dette er ikke en live-måling av faktisk leveransefrekvens. Eldre 15/60-sekundersverdier er historiske.
- **Kilder:** Kun én ADS-B-kilde for posisjoner. Ikke introduser nye kilder uten vurdering.
- **Zoom:** Manuell styring skal overstyre automatikk en periode. KSU-landinger skal kunne følges tett.
- **Båtfokus:** Bare fartøy med faktisk posisjonsendring og tilstrekkelig hastighet. Fly med relevant KSU-aktivitet har forrang.
- **Historikk:** Ikke slett fungerende logikk, tidligere designvalg eller kildeinformasjon uten å dokumentere endringen.

## Utviklingsfaser

### 1. Stabilisering først
**Oppgave:** [#18 – Stabilisering, tester og driftssikkerhet](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/18)

Test faktisk trafikk, Windows-oppstart, Tailscale/ADS-B, AIS, 50 NM-varsler, lyd, lagrede spor og bilder. Lag en enkel test- og rollbackrutine.

### 2. Ryddigere arkitektur
**Oppgave:** [#19 – Kodeoppdeling og kartprioritering](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/19)

Splitt gradvis den store `app.js` i moduler for datakilder, kart/fokus, fly, båter, varsler, historikk og UI. Test samme atferd før/etter; ikke gjennomfør en stor samtidig omskriving.

### 3. Bedre AIS og Kristiansund havn
**Oppgave:** [#20 – Havne- og AIS-sporing](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/20)

Avklar havneområder, prioritering av inn-/utseilinger, fartøyinfo og mulig sporhistorikk; unngå fokus på stillestående båter.

### 4. Enklere visning og personlige innstillinger
**Oppgave:** [#21 – Visning og varsler](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/21)

Enkel navigasjon for Fly/Båter/Områder, lokale valg, tydelig faktisk varslingsstatus, og teknisk informasjon under administrasjon.

### Neste oppgave: felles register for prioritert trafikk

**Oppgave:** [#89 – prioritert fly- og fartøytrafikk](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/89). Kartlegging dokumentert i [PRIORITERT-TRAFIKK.md](PRIORITERT-TRAFIKK.md). Vi begynner med verifisert Kystekspressen-flåte og karakteriseringstester; identitet, ikon, dekning og kartfokus holdes adskilt. Ingen aktiv kodeendring eller Cloudflare Worker-deploy er utført som del av kartleggingen.

## Planlagt teknisk oppdeling (ikke gjennomført)

```text
Datakilder:     ADS-B / AIS / Avinor / eksterne ruteoppslag
Domenemodeller: fly, helikoptre, skip, områder og historikk
Kart:           symboler, sporing, automatisk fokus og manuell overstyring
Varsling:       50 NM, lyd, nettleser/push og deduplisering
Presentasjon:   høyrepanel, typekort, rutelister og mobilvisning
Drift:          feillogger, kildehelse, tilgang og API-kostnader
```

Innfas moduler trinnvis for å bevare den publiserte nettsidens funksjonalitet.

## Arbeidsregler for nye endringer

1. Beskriv målet og berørte funksjoner i et GitHub-issue.
2. Gjør én avgrenset endring på egen branch / pull request.
3. Kontroller syntaks, relevante scenarier, mobilvisning og eventuelle API-kall.
4. Publiser kun etter kontroll. Verifiser live og noter eventuelle åpne feil.
5. Dokumenter viktige beslutninger og oppdater dette dokumentet ved endret retning.

**Ikke gjør:** Automatisk ombygging av produksjonsserver, endring av ADS-B-kilder, flere API-oppslag eller sletting av historikk som del av en dokumentasjonsoppgave.

## Gjeldende status og neste steg

- **Besluttet:** Fortsette å utvikle Flyradar KSU som én oversiktlig plattform, med KSU og Kristiansund havn som hovedområder.
- **Dokumentert:** Dagens struktur, datakilder og fire prioriterte utviklingsfaser.
- **Ikke gjennomført:** Full ende-til-ende-test og arkitekturrefaktorering.
- **Neste konkrete steg:** Begynn med [fase 1, issue #18](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/18). Dokumenter testresultater før kodeoppdeling.

**Arkivering:** Planen ligger i GitHub sammen med prosjektets kode. Privat Google Drive og arbeidsområder brukes ikke til denne dokumentasjonsjobben.


## Kontrollpanel og personlig kartstyring – plan 09.12.2026

Mål: enkel standardvisning, med flere muligheter bak sammenleggbare menyer. Kartet er hovedflaten.

1. Sammenleggbart kontrollpanel til venstre, uavhengige grupper for kartmodus og kartlag. Husk menyvalg lokalt. Behold Auto, Sentrum og Manuell.
2. Direkte kartlagsstyring fra panelet. Eksisterende innstillinger er autoritative; ingen nye datakilder eller ekstra oppslag.
3. Felles prioriteringsmotor og ferdige fokusprofiler: Kvernberget (fly og helikopter), Havna (fartøy), Buss, Spisesteder, Trafikk, Lokale hendelser, Oversikt. Fokus og synlige kartlag skal kunne styres uavhengig. Bevar dagens fungerende Auto og Sentrum som referanse.
4. Personlige profiler med prioritet 0–5, der 0 betyr kun kartlag. Avanserte valg for zoom, varighet og geografiske grenser skjules som standard. Kopiering og tilbakestilling til standard.
5. Favoritter/hurtigknapper, egne geografiske områder og eventuell profilimport/-eksport. Alternative bakgrunnskart vurderes særskilt.

Fase 1–2 er implementert på utviklingsgrenen, men skal ikke regnes som godkjent før CI, publisering og visuell brukertest er bekreftet. Fase 3–5 er planlagt, ikke implementert i denne endringen.


### Fase 3 – standardprofiler (09.12.2026)

Fase 1–2 er publisert og panelet er sett i brukerens kart. Fase 3 er implementert på utviklingsgrenen: felles kategorivekter (0–5), geografisk avgrensning, holdeperiode, rotasjon og oversiktsretur. Standardprofiler: Kvernberget, Havna, Buss, Spisesteder, Veitrafikk, Lokale hendelser og Oversikt. Spisesteder og Oversikt har fast geografisk utsnitt. Andre profiler følger ferske relevante mål eller meldinger. Synlige lag endres ikke av profilvalg; skjulte lag deltar ikke i fokus. Auto og Sentrum beholdes. Profiler åpnes i egen sammenleggbar meny. Personlig redigering av vekter, egne områder og profiler er neste fase; ikke implementert ennå. CI, publisering og live-verifikasjon av fase 3 gjenstår.


### Fase 4 – personlige fokusprofiler (09.12.2026)

Fase 3 er publisert, og menyen med standardprofiler er observert av brukeren; full praktisk test av dynamisk fokus gjenstår. Fase 4 er implementert på utviklingsgrenen: Mine profiler åpner et eget redigeringsvindu med balansert mal og kopier av standardprofilene. Opptil åtte egne profiler lagres lokalt i nettleseren med navn, eksisterende geografisk område, kategori-prioriteter 0–5 og valgfrie varighets-/zoominnstillinger per nivå (10–90 sekunder, 1–4 zoomtrinn innenfor området). Endringer gjøres i utkast før lagring; brukeren kan kopiere, redigere, slette og bruke profilene. Nivå 0 påvirker ikke automatisk fokus. Skjulte lag følges ikke; kartlag endres ikke automatisk. Standardprofiler, Auto og Sentrum beholdes. Spisesteder kan inngå i personlige profiler basert på allerede lastede Mattilsynet-data. Ingen nye API-oppslag. Valg av fritt tegnet geografisk område, favorittknapper og profilimport/-eksport er senere arbeid. CI, publisering og praktisk brukertest gjenstår.


### Fase 5a – favoritter og hurtigknapper (09.12.2026)

Fase 4 er publisert med beståtte CI-tester; brukeren har sett profilredigeringen og godkjent utformingen. Full praktisk verifikasjon av dynamisk personlig fokus gjenstår. Fase 5a legger til en uavhengig sammenleggbar Favoritter-gruppe øverst i kartpanelet, med opptil seks valgfri hurtigknapper for Auto/Sentrum/Manuell, standardprofiler, egne profiler og eksisterende kartlag. Ingen forhåndsvalgte favoritter; gruppen er sammenlagt som standard. Redigering skjer i et eget utkastvindu med legg til, fjern og flytt opp/ned. Favorittene lagres lokalt, og slettede profilreferanser ryddes bort. Lagknapper bruker de eksisterende innstillingene, og aktiv status synkroniseres. Ingen endringer i fokusmotoren eller ekstra datakall. CI, publisering og brukertest av fase 5a gjenstår. Neste: egne geografiske områder og deretter import/eksport.


### Fase 5b – egne kartområder (09.12.2026)

Fase 5a er publisert med bestått CI; praktisk brukertest gjenstår. Fase 5b lar brukeren flytte og zoome kartet til ønsket utsnitt og velge Fokusprofiler → Egne områder. Ved åpning går kartet til Manuell; utsnittet lagres først etter eksplisitt lagring med navn. Opptil 12 rektangulære områder lagres lokalt, med validerte koordinater. Områder kan vises på kart, gis nytt navn og slettes dersom ingen personlig profil bruker området. Personlige profiler kan velge standardområde eller eget område. Bare kandidater innenfor rektangelet kan utløse automatisk fokus. Detaljutsnitt avgrenses til området der skjermformat og zoom tillater det; ved avvikende skjermformat kan noe av omgivelsene være synlig. Eksisterende profiler og favoritter beholdes. Ingen nye API-kall. Første versjon lagrer kartutsnitt, ikke fritt tegnede polygoner. CI, publisering og praktisk brukertest gjenstår. Neste fase: import/eksport av personlige kartoppsett.


### Revidert beslutning – avslutt personlig karttilpasning (09.12.2026)

Brukeren ønsker ikke å fortsette med egne profiler. Fase 4, 5a og 5b trekkes tilbake: personlige fokusprofiler, egne kartområder, favorittredigering og personlige hurtigknapper fjernes fra kode og brukergrensesnitt. Import/eksport av personlige kartoppsett utgår. Den historiske dokumentasjonen ovenfor beholdes som historikk, ikke gjeldende plan. Behold fase 1–3: sammenleggbart kartpanel, uavhengige kartlag, Auto, Sentrum, Manuell og de sju standardprofilene. Behold relevante rettelser i kategorivalg for standardprofilene. Tidligere lokale personaliseringsdata leses ikke lenger; eksisterende lagvalg og menyinnstillinger beholdes. Ingen endring i datakilder, API-kall eller øvrig kartfunksjonalitet. CI, publisering og visuell verifikasjon av forenklingen gjenstår.

### Gjeldende status 10.12.2026

Forenklingen er slått sammen i `main` (1a8a7e5b); nyere Pages-utrulling er bekreftet vellykket. Dette erstatter tidligere plan om personlig karttilpasning. Neste arbeid er stabilisering, først åpen [PR #172](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/pull/172) om tom nasjonal AIS-feed. Begge karttestene bestod, Cloudflare Workers Builds feilet. Avklar byggfeilen før sammenslåing; kontroller Pages og Worker separat. Deretter samsvar mellom kartmarkører og automatisk fokus, så lokale hendelser. Ingen nye kilder eller endrede intervaller i denne oppgaven.
