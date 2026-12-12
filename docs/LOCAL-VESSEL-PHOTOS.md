# Lokale fartøybilder – Kristiansund Live

Kontrollgrunnlag: 5. desember 2026. Del av [havne- og AIS-arbeidet, issue #20](https://github.com/vidarskoglund-cloud/trafikkradar-ksu/issues/20).

## Bilder og identiteter

De fem JPEG-filene i `images/vessels/` er fotografiene brukeren leverte for publisering. De er gjenbrukt fra den tidligere klargjorte bildepakken, uten ny bildebehandling. Fotograf krediteres som **Vidar Skoglund**. Ingen Commons-lisens eller tillatelse til fri viderebruk er lagt til. Det felles originalbildet av Vågøy og Tarefjord har separate, allerede klargjorte utsnitt.

| Fil | Fartøy | MMSI | IMO | Vist type |
| --- | --- | --- | --- | --- |
| `aqua-king.jpg` | Aqua King | 257037570 | Ikke verifisert | Servicefartøy (havbruk) |
| `multi-electric.jpg` | Multi Electric | 259014530 | 9923683 | Servicefartøy (havbruk) |
| `froy-junior.jpg` | Frøy Junior | 257096170 | 9894911 | Servicefartøy (havbruk) |
| `tarefjord.jpg` | Tarefjord, nybygg 2026 | 259047520 | 1061116 | Taretråler |
| `vaagoy.jpg` | Vågøy | 257066890 | Ikke verifisert | Taretråler |

Navnene Aqua King, Frøy Junior, Tarefjord og Vågøy kan leses på brukerbildene. Multi Electric er identifisert gjennom skrog-/designopplysninger og fartøydata. Tarefjord og Vågøy er i tillegg visuelt sammenlignet med henholdsvis verftets publiserte nybyggfoto og designerens fartøyfoto. Referansebildene inngår ikke i publiseringen. Tarefjord-koblingen gjelder 2026-nybygget, ikke eldre fartøy med samme navn.

### Kilder

- Aqua King: [Heimli, designer og fartøyrolle](https://www.heimli.com/referanser/ms-aqua-king-w15x12), [AIS-identitet og LH2606](https://wingo-marine.com/ship/aqua-king-257037570).
- Multi Electric: [FSV Groups flåte](https://www.fsvgroup.com/en/fleet1), [MarineTraffic, MMSI/IMO](https://www.marinetraffic.com/en/ais/details/ships/shipid:7482423/mmsi:259014530/vessel:MULTI%20ELECTRIC), [Skipsrevyen, design S-1787-SV og IMO](https://batomtaler.skipsrevyen.no/fsv-group-multi-electric-sletta-verft/ms-multi-electric/1502108).
- Frøy Junior: [rederiets servicebåtside og LGBX](https://froygruppen.no/fleet/froy-junior/), [Uavpic, MMSI/IMO og AIS-navnet FROEY JUNIOR](https://uavpic.com/froy-junior/).
- Vågøy: [Møre Maritime, MachoTrawl15 og foto](https://moremaritime.no/vagoy/), [Global Fishing Watch, VAAGOEY / 257066890 / LF6448](https://globalfishingwatch.org/platform/vessel/061d3bf0c-c922-8b01-7f94-46530e3fea66), [Fleetphoto, design og identitet](https://fleetphoto.ru/vessel/133716/).
- Tarefjord: [Maritimt Magasin, 2026-nybygget og foto fra Moen Verft](https://maritimt.com/tarefjord-2026-05), [VesselFinder, IMO 1061116 / MMSI 259047520](https://www.vesselfinder.com/vessels/details/1061116).
- [Sjøfartsdirektoratet](https://www.sdir.no/naringsfartoy/fartoystyper/fiskefartoy/taretralere/) klassifiserer taretrålere som fiske- og fangstfartøy. Derfor brukes eksisterende grønt fiskefartøysymbol med den mer presise teksten «Taretråler».

## Virkemåte og avgrensning

`local-vessels.js` er ett felles register for bilde, typebetegnelse og kartsymbol. Det krever eksakt MMSI, eller kjent eksakt IMO når MMSI mangler. Oppgitt avvikende MMSI, motstridende kjent IMO eller motstridende navn avvises. Navn alene gir aldri treff. Eksplisitte AIS-skrivemåter, inkludert FROEY JUNIOR og VAAGOEY, støttes. IMO-verdi 0 behandles som manglende.

`vessel-photos.js` bruker det lokale bildet før Commons-oppslag og tidligere positive eller negative søkeresultater. Bildet vises i kartets popup og valgt fartøys detaljkort. Portrettutsnittene vises i sin helhet med `object-fit: contain`. Feil ved bildelasting beholder en nøytral reservevisning. Utdaterte asynkrone svar eller bildehendelser kan ikke overskrive et nytt valg.

Typen justeres bare i presentasjonen. Original AIS-kategori, posisjoner, dimensjoner, oppdateringsintervall, utvalg av fartøy og automatisk kartfokus beholdes. Bildene oppretter ingen statiske kartposisjoner og hentes først når fartøyets bildevisning åpnes. Servicefartøyene får et kompakt oransje symbol. Worker-endringer er ikke nødvendige.

## Kontroll og videreføring

- Alle fem JPEG-er er åpnet visuelt og validert som lesbare bilder uten EXIF-data. De er til sammen 768 740 byte.
- GitHub-blobenes SHA-1 er kontrollert mot lokale Git-objekthasher; alle fem er identiske med de klargjorte filene.
- 59 målrettede tester er bestått for identiteter, lokal bildeprioritet, feilidentiteter, Commons-kreditering, gamle bildehendelser, reservevisning, fartøykort og eksisterende fartøysymboler.
- Første PR-kjøring avdekket utdatert testoppsett i `flight-status-button` og `header-map-focus`: 4 av 15 tilfeller feilet identisk både på endringen og på urørt base `01e71bed9ed6646d3fc1d6fc78b9f771593b781f`. Berørte produksjonsfunksjoner var byte-identiske. Testoppsettene er ajourført med dagens fokusstyrte banner og nødvendige avhengigheter; fly- og kartlogikken er ikke endret som følge av dette.
- De nye testene inngår i pull request-kontrollen `Map focus regression tests`. Publisert versjon og Pages-resultat kontrolleres ved sammenslåing; lokal test alene er ikke live-verifikasjon.

Tilbakeføring: reverser denne avgrensede endringen samlet, inkludert skriptreferansen i `index.html`. Datakildene og Worker krever ingen tilbakeføring. For nye fotografier: identifiser fartøyet, kontroller kilder og eventuelle navnebrødre, legg til originalt fotografi og én registeroppføring, og utvid de målrettede identitetstestene.


## BB Orca – 11.12.2026

Bruker levert eget foto (IMG_1753.jpeg), navn lesbart på skroget. Identitet kildekontrollert: BB Orca, MMSI 257812000, IMO 9367011, kallesignal LGWC, norsk flagg. Buksér og Berging AS, bygget 2007 ved Aker Aukra, tidligere Olympic Elena. Ombygging ved Fiskerstrand Verft startet 2021 og overlevering omtalt i februar 2022. Avlusningsfartøy i havbruksnæringen. Lengde over alt 74,30 m og bredde 16,40 m oppgitt i rederiets flåteliste og verftets ombyggingsbeskrivelse. AIS-identitet støttes av iJetty; ingen antakelse om aktuell AIS-posisjon.

Kilder: [Buksér og Berging – flåte](https://www.bube.no/our-vessels/), [rederiets havbrukstjenester](https://www.bube.no/services/fish-farming-support/), [Fiskerstrand Verft – ombygging](https://www.fiskerstrand.no/ombygging-av-bb-orca-til-servicebat-for-bukser-og-berging/), [iJetty – identitet](https://ijetty.com/Vessel/bb-orca/), [Maritimt Magasin – ombygging og tidligere navn](https://www.maritimt.com/bb-orca-03-2022).

Registeret kobler `images/vessels/bb-orca.jpg` til eksakt MMSI/IMO. Fotograf: **Vidar Skoglund**. Utsnittet er 1100 × 718 piksler, 98 772 byte, uten EXIF. Endringen gjelder bildevisningen, ikke AIS, fokus eller Worker.

### Slik overføres et JPEG-bilde uten manuell opplasting

1. Hent det klargjorte utsnittet fra ChatGPT-biblioteket til arbeidsområdet. Kontroller filtype, dimensjoner og EXIF, og kjør `git hash-object bb-orca.jpg`.
2. Send filbytene som Base64 til GitHubs Git Blob API med `encoding: base64`. Sjekk at blob-ID-en som GitHub returnerer, er lik den lokale Git-hashen. For BB Orca: `dc851e6339a78597b1dacb5ec5e4409fe8c64b41`.
3. Legg bloben i `images/vessels/` med filmodus `100644`, koble registeret til filen og oppdater identitetstesten. Commit på den eksisterende utviklingsgrenen, og les bildet tilbake fra commit-en for å verifisere blob-ID-en.
4. Sjekk PR-testene. Etter en eventuell sammenslåing, sjekk også bildelenken på Pages og at fotografen er kreditert i fartøykortet.


## MS Kvikk – 12.12.2026

Brukerfoto IMG_1785.jpeg viser navnet KVIKK. Kristiansund kommunale Sundbåtvesen: bygget som ambulansebåt i 1987 ved Brødrene Aa, ombygget og forlenget 2008–2009 til passasjerbåt. Lengde 20 m, 48 passasjerer, 50 bruttotonn, 20 knop, 1000 HK. Brukes på Gripruta, charter og arrangementer. AIS: MMSI 257398700, kallesignal JXSV, bredde 5 m, ingen verifisert IMO. Kategori lokalferge, detaljtekst Lokalt passasjerfartøy (Gripruta); ingen automatisk antakelse om aktiv rute eller posisjon. Kilder: [Sundbåtvesenet](https://www.sundbaten.no/historie/dagens-sundbater), [Shiptrail AIS-identitet](https://shiptrail.io/vessel/257398700-kvikk), [Wingo Marine AIS-identitet](https://wingo-marine.com/ship/kvikk-257398700).

Foto klargjort som kvikk.jpg, 1400 × 1050 piksler, 280 973 byte, uten EXIF. Lokal Git-blob SHA-1: 1e32da08923fb24ce52f5700ab23d8f8a9114148. Fotograf Vidar Skoglund. Git-blob er opprettet og kontrollert mot den lokale SHA-1. Bildet kobles til `images/vessels/kvikk.jpg` i felles register. PR/Pages og visuell kontroll må verifiseres separat. Ingen endring i AIS-kilder, dekning, fokus eller Worker.

### Verifisert overføringsbro fra vanlig ChatGPT til GitHub – 12.12.2026

Når GitHub-verktøyet ikke kan lese lokal JPEG direkte, bruk følgende dokumenterte arbeidsflyt. Dette er transport av én klargjort fil, ikke arkivering eller endring i bildearkitekturen.

1. Klargjør fotografiet lokalt (JPEG, korrekt orientering, ingen EXIF, passende størrelse). Behold originalen. Beregn Git-objekthash med `git hash-object <fil>.jpg`. Lagre eksakt filreferanse for den genererte filen.
2. Bruk Files-funksjonen for opplasting med `source_file_ref.file_id` til en unik midlertidig fil i privat Google Drive, eksisterende `00 Innboks`. Ikke bruk GitHubs tekstfilfunksjon for JPEG. Ingen deling eller endring av rettigheter. Eksempel på midlertidig navn: `_MIDLERTIDIG_GITHUB_KVIKK_PR183.jpg`. Dette mellomleddet brukes bare til byteoverføring; permanent bilde ligger i GitHub.
3. Bruk den konkrete Drive-fil-ID-en fra opplastingsresultatet (filnavnsøk kan være forsinket). Les metadata med get_file_metadata og kontroller navn, privat deling, MIME og størrelse. Hent rå fil med Drive fetch, `download_raw_file: true, include_base64: true`, som avgrenset kompatibilitetsvei for Git Blob API. Behold Base64 internt i samme verktøykjøring; ikke skriv den ut i chatten.
4. Send Base64 direkte til GitHub create_blob med `encoding: base64`. Kontroller dekodet byteantall og at returnert blob-SHA er identisk med lokal Git-objekthash. For Kvikk: 280 973 byte og `1e32da08923fb24ce52f5700ab23d8f8a9114148` – begge kontrollert 12.12.2026. Ved avvik, stopp.
5. Les gjeldende head og tree på riktig utviklingsgren. Opprett tree med base_tree_sha og JPEG som blob med mode 100644. Legg inn registerkobling, cacheversjon og målrettede tester, behold alle andre filer. Opprett commit med gjeldende head som parent; oppdater ref uten force og med forventet head. Les tilbake JPEG med GitHub fetch_file encoding base64 og kontroller blob-SHA mot lokal hash. Behold eksisterende foto-/AIS-logikk.
6. Flytt kun den konkrete midlertidige Drive-kopien til papirkurven etter verifisert tilbake-lesing fra GitHub. Ikke slett originalen eller andre filer. Kontroller at kopien er fjernet fra innboksen. Kontroller PR-testene og publisering før jobben avsluttes; visuell kontroll når fartøyet faktisk vises.

Denne overføringsbroen ble brukt med verifisert blob-hash for Kvikk. Tidligere forsøk med direkte Drive-upload fra sandboxsti ga ikke bekreftelse; bruk eksakt eksportert filreferanse via Files-opplasting i stedet.


## Lilfix og Framnæs – 12.12.2026

Begge brukerfoto er klargjort som JPEG uten EXIF, med originaler beholdt. Fotograf: Vidar Skoglund. Eksakt MMSI og AIS-navn kreves som for øvrige fartøy. Ingen endring i AIS-kilder, dekning, kartfokus eller Worker.

- **Lilfix** (IMG_1788.jpeg): MMSI 257086160, kallesignal LH3650, AIS-mål 14 × 6 m. Submara beskriver fartøyet som arbeidsbåt; AIS-type er slepebåt. Bruk eksisterende slepebåtsymbol og teksten «Arbeidsbåt / slepebåt». Byggeår og IMO ikke verifisert. Kilder: [Submara](https://www.submara.no/utstyrsutleie), [AIS Trail](https://map.aistrail.com/vessels/257086160-lilfix), [Shiptrail](https://shiptrail.io/vessel/257086160-lilfix). Bilde `images/vessels/lilfix.jpg`, 1050 × 1400 px, 301735 byte, Git-blob SHA-1 `8981429ef0a8818361ac8ec3f61e980f6c6d70f0`.
- **Framnæs** (IMG_1789.jpeg): MMSI 257083000, kallesignal LAXE, AIS-navn FRAMNAES, lengde 17,25 m (operatør), bredde 5 m (AIS), bygget 2012 ved Klevset Båt og industriservice, 47 passasjerer, 7 knop. Etterligning av den historiske sundbåten. Eierskap overført fra Stiftelsen Framnæs til Kristiansund kommunale sundbåtvesen KF 18.11.2026 ifølge operatørens pressemelding; dette erstatter eldre eierskapsopplysning. Eksisterende lokalfergesymbol og teksten «Sundbåt – Framnæs», uten ny særskilt fokusregel. Kilder: [Dagens sundbåter](https://www.sundbaten.no/historie/dagens-sundbater), [pressemelding 18.11.2026](https://www.sundbaten.no/b/pressemelding-en-historisk-dag-for-ms-framnaes-og-sundbaaten), [AIS-identitet](https://wingo-marine.com/ship/framnaes-257083000). Bilde `images/vessels/framnaes.jpg`, 1400 × 1050 px, 329479 byte, Git-blob SHA-1 `b0b25d156b933931b1ff0e0f3d30ce197beeb44e`.

Begge blob-hasher kontrollert mot lokale filer ved overføring via dokumentert privat midlertidig Drive-bro. PR-tester, publisering og visuell kontroll verifiseres separat.


## Ro Chief – 12.12.2026

Eget foto IMG_1791.jpeg viser navnet RO CHIEF på det blå fartøyet. Identitet: MMSI 258375000, IMO 9267596, kallesignal LLVU. Rostein, brønnbåt bygget 2002 ved Aas Mek. Verksted, største lengde 53,30 m, bredde 12,00 m, brønnkapasitet 1200 m³. Kilder: [Rostein](https://www.rostein.no/fartoy/ro-chief), [Voydar AIS-identitet](https://www.voydar.com/vessel/9267596-ro-chief). Eksisterende servicefartøysymbol, detaljtekst «Brønnbåt (havbruk)». Beskåret JPEG 556 × 323 piksler, 64 156 byte, uten EXIF. Foto: Vidar Skoglund. Original beholdt. Fil `images/vessels/ro-chief.jpg`, Git-blob SHA-1 `0e765bc5457f3ab2a3a50fd970ac736441f6de7a` samsvarer med lokal fil etter dokumentert privat Drive-overføring. Rødt fartøy bak Ro Chief viser rederimerkingen Aqua Seawork, men fartøynavnet er ikke bekreftet; ikke koble dette til en AIS-identitet. Ingen endring i AIS-kilder, Worker eller fokus. PR, publisering og visuell kontroll kontrolleres separat.
