# Pushvarsling – Kristiansund Live

## Status 04.12.2026

Fase 1: bruker bekreftet mottak av reelt 50 NM-varsel FIN33V (43,6 NM) og 25 NM-varsel HKS483 (8,3 NM). Test med låst iPhone bekreftet tidligere. PR #141 bytter til eksisterende flydataserver 1/2. Langtidsstabilitet og reell reserveovergang gjenstår.

## Fase 2a – Politiloggen

Egen kategori, avslått som standard; eksisterende 50/25 NM-valg beholdes. Ved minst én abonnent leses eksisterende offentlige `/police` hvert femte minutt. Første gyldige snapshot etablerer baseline uten varsler. Kun nylig oppdatert, pågående, tidligere usett tråd gir ett generisk varsel; kjent ID beholdes i 48 timer. Etter kildegap over 15 minutter etableres baseline på nytt. Dette er ikke en garanti om full dekning eller faktisk første publiseringstid (tre nasjonale sider og `updated_at`). Avsluttede tråder og oppdateringer av kjente tråder gir ikke varsel. Maks 10 nye hendelser og 20 leveringsforsøk per kjøring; ingen forsøk på å spille av gammel kø. Push inneholder generell kategori og Kristiansund kommune, ikke personopplysninger, gateadresse, politioperasjon eller råtekst. Loggfilter: `Police push cycle`. Ingen nye betalte API-er. Avventer CI, eksplisitt publisering og reell mobiltest.

## Fase 2b – samlet utvidelse 04.12.2026

Bruker ønsker alle tilgjengelige kategorier implementert og testet samlet. Alle nye valg er uavhengige, avslått som standard.

| Kategori | Kilde / regel | Intervall |
| --- | --- | --- |
| Politiloggen | Nye pågående, nylig oppdaterte offentlige tråder | 5 min |
| Vann/avløp | Nye artikkel-ID-er fra kommunens eksisterende vannfeed; ingen påstand om aktiv hendelse | 5 min |
| Veistengninger | Eksisterende DATEX, aktiv gyldighet, start passert, ikke utløpt, eksplisitt stengningsmelding | 5 min |
| MET | Eksisterende lokale oransje/røde farevarsler, ikke utløpt | 10 min |
| Lyn | FROST-observasjoner innen 25 NM fra KSU, maks ett varsel per sammenhengende periode (30 min ro) | 5 min |
| Redningsluftfartøy | Eksplisitt kallesignal/operatørbeskrivelse, generisk observasjon i regionen, ikke oppdragsstatus | 1 min, samme flysnapshot |
| Luftambulanse | Eksplisitt kallesignal/operatørbeskrivelse, generisk observasjon i regionen, ikke oppdragsstatus | 1 min, samme flysnapshot |
| Strømbrudd | Avventer verifisert kilde; deaktivert i innstillinger | Ingen |

De nye lokale kildekontrollene forskyves på ulike minutter og kjøres bare ved opt-in, med eksisterende caches. Ved oppstart eller lengre kildegap etableres baseline; ingen historiske push-varsler. Vann-, vei- og MET-varsel dedupliseres per stabil hendelsesnøkkel i 14 døgn. Lyn grupperes etter 30 minutters ro. Nye spesialflyvarsler inneholder ikke identitet, avstand eller posisjon; eksisterende avstandsvarsler for ordinær flytrafikk beholdes, og valgt spesialkategori foretrekkes dersom samme fly utløser begge samtidig. Kildedekningen, klassifisering og aktive statuser har begrensninger. Ingen nye betalte API-er. Loggfilter: `Local push cycle`, `Police push cycle`, `Aircraft push cycle`. Reell produksjonstilgang, CPU og mobilmottak gjenstår. PR #140 om polititidsstempler er separat og ikke publisert her.

