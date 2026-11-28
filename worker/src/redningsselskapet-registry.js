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
 "258073000":{rs:"RS 126",name:"Harald V",source:"https://rs.no/om-oss/redningsskoytene/rs-126-harald-v/"}
});
export function rescueIdentity(v){
 const mmsi=String(v?.mmsi??"").trim();
 return REDNINGSSELSKAPET_MMSI[mmsi]||null;
}
