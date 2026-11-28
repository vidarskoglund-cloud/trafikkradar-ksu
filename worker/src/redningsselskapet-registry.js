// Redningsselskapet AIS identifiers verified against individual official RS vessel pages.
// National scope: any listed MMSI is recognized when it appears in existing AIS coverage.
// No classification by "RS" prefixes, names, AIS type, or presumed rescue missions.
// Additional fleet vessels must be added only after their MMSI is verified.
export const REDNINGSSELSKAPET_MMSI=Object.freeze({
 "257641000":{rs:"RS 160",name:"Horn Rescue",source:"https://rs.no/om-oss/redningsskoytene/rs-160-horn-rescue/"},
 "259343000":{rs:"RS 111",name:"Peter Henry von Koss",source:"https://rs.no/om-oss/redningsskoytene/rs-111-peter-henry-von-koss/"},
 "257904900":{rs:"RS 128",name:"Gideon",source:"https://rs.no/om-oss/redningsskoytene/rs-128-gideon/"},
 "258235500":{rs:"RS 142",name:"Horn Flyer",source:"https://rs.no/om-oss/redningsskoytene/rs-142-horn-flyer/"},
 "257918900":{rs:"RS 129",name:"Une Amundsen",source:"https://rs.no/om-oss/redningsskoytene/rs-129-kjopstad/"},
 "258150500":{rs:"RS 140",name:"Bjarne Kyrkjebø",source:"https://rs.no/om-oss/redningsskoytene/rs-140-bjarne-kyrkjebo/"},
 "257432460":{rs:"RS 178",name:"Gjert Wilhelmsen II",source:"https://rs.no/om-oss/redningsskoytene/rs-178-tbn/"},
 "258005500":{rs:"RS 132",name:"Gjert Wilhelmsen",source:"https://rs.no/om-oss/redningsskoytene/rs-132-gjert-wilhelmsen/"},
 "258027670":{rs:"RS 175",name:"Wilhelm Wilhelmsen",source:"https://rs.no/om-oss/redningsskoytene/rs-175/"},
 "257959900":{rs:"RS 130",name:"Utvær",source:"https://rs.no/om-oss/redningsskoytene/rs-130-utvaer/"},
 "257964900":{rs:"RS 131",name:"Polar Bear",source:"https://rs.no/om-oss/redningsskoytene/rs-131-uni/"},
 "258073000":{rs:"RS 126",name:"Harald V",source:"https://rs.no/om-oss/redningsskoytene/rs-126-harald-v/"},
 "258012170":{rs:"RS 808",name:"Sjøvekteren",source:"https://rs.no/om-oss/redningsskoytene/rs-808-sjovekteren/"},
 "257003550":{rs:"RS 164",name:"Jens Bye",source:"https://rs.no/om-oss/redningsskoytene/rs-164-tbn/"},
 "257393000":{rs:"RS 158",name:"Idar Ulstein",source:"https://rs.no/om-oss/redningsskoytene/rs-158-idar-ulstein-2/"},
 "257035500":{rs:"RS 169",name:"Odd Fellow III",source:"https://rs.no/om-oss/redningsskoytene/rs-169-odd-fellow-iii/"},
 "257035360":{rs:"RS 168",name:"Hans Herman Horn",source:"https://rs.no/om-oss/redningsskoytene/rs-168-hans-herman-horn/"},
 "259028400":{rs:"RS 177",name:"Einar Helsing UNI",source:"https://rs.no/om-oss/redningsskoytene/rs-177-tbn/"},
 "259024040":{rs:"RS 176",name:"Leif-Erik Simonsen",source:"https://rs.no/om-oss/redningsskoytene/rs-176-leif-erik-simonsen/"},
 "259005900":{rs:"RS 174",name:"Oscar Tybring V",source:"https://rs.no/om-oss/redningsskoytene/rs-174-oscar-tybring-v/"},
 "257089480":{rs:"RS 171",name:"Ivar Formo",source:"https://rs.no/om-oss/redningsskoytene/rs-171-tbn/"},
 "257067640":{rs:"RS 170",name:"Prinsesse Ragnhild",source:"https://rs.no/om-oss/redningsskoytene/rs-170-prinsesse-ragnhild/"},
 "258002830":{rs:"RS 173",name:"Erling Skjalgsson",source:"https://rs.no/om-oss/redningsskoytene/rs-173-tbn/"},
 "259193000":{rs:"RS 125",name:"Det Norske Veritas",source:"https://rs.no/om-oss/redningsskoytene/rs-125-det-norske-veritas/"},
 "259004550":{rs:"RS 810",name:"Berge liv",source:"https://rs.no/om-oss/redningsskoytene/rs-810-tbn/"}
});
export function rescueIdentity(v){
 const mmsi=String(v?.mmsi??"").trim();
 return REDNINGSSELSKAPET_MMSI[mmsi]||null;
}
