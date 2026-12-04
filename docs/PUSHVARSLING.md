# Pushvarsling – Kristiansund Live

## Status 04.12.2026

Fase 1: bruker bekreftet mottak av reelt 50 NM-varsel FIN33V (43,6 NM) og 25 NM-varsel HKS483 (8,3 NM). Test med låst iPhone bekreftet tidligere. PR #141 bytter til eksisterende flydataserver 1/2. Langtidsstabilitet og reell reserveovergang gjenstår.

## Fase 2a – Politiloggen

Egen kategori, avslått som standard; eksisterende 50/25 NM-valg beholdes. Ved minst én abonnent leses eksisterende offentlige `/police` hvert femte minutt. Første gyldige snapshot etablerer baseline uten varsler. Kun nylig oppdatert, pågående, tidligere usett tråd gir ett generisk varsel; kjent ID beholdes i 48 timer. Etter kildegap over 15 minutter etableres baseline på nytt. Dette er ikke en garanti om full dekning eller faktisk første publiseringstid (tre nasjonale sider og `updated_at`). Avsluttede tråder og oppdateringer av kjente tråder gir ikke varsel. Maks 10 nye hendelser og 20 leveringsforsøk per kjøring; ingen forsøk på å spille av gammel kø. Push inneholder generell kategori og Kristiansund kommune, ikke personopplysninger, gateadresse, politioperasjon eller råtekst. Loggfilter: `Police push cycle`. Ingen nye betalte API-er. Avventer CI, eksplisitt publisering og reell mobiltest.

## Neste trinn (ikke implementert)

1. Vann og avløp – kildeverifiserte nye driftsmeldinger; skille oppdatering og avslutning.
2. Veistengninger – relevante offentlige trafikkmeldinger, ikke alle mindre forsinkelser.
3. MET-farevarsler og lyn – geografisk avgrensning, varslingsnivå og egen deduplisering.
4. Redningshelikopter og luftambulanse – egne frivillige kategorier, sikker identifisering, ikke utlede pågående nødsituasjon fra flyobservasjon eller sende sensitive posisjoner. Utforming og lokal avgrensning må kontrolleres før implementering.

Alle kategorier må ha uavhengig opt-in, kildefriskhet, deduplisering, begrenset varslingsmengde, test og produksjonskontroll. Strøm avventer verifisert datatilgang. Ikke endre 50/25 NM, VAPID, eksisterende flydataservere eller FlightAware-budsjett. Ikke bland kode med uavsluttet PR #140 om polititidsstempler; eventuelle konflikter må løses med begge endringer bevart.
