/* Optional smilefjes layer. Does not change map focus or other layers. */
(function(root){
  'use strict';
  const grades = Object.freeze([
    {face:'smile',label:'Smilefjes – ingen brudd funnet',color:'#16803c'},
    {face:'smile',label:'Smilefjes – mindre brudd',color:'#16803c'},
    {face:'neutral',label:'Strekmunn – brudd som krever oppfølging',color:'#a16207'},
    {face:'sad',label:'Sur munn – alvorlig brudd',color:'#b91c1c'}
  ]);
  function parse(data){
    if(!data || data.schemaVersion!==1 || data.municipality!=='1505' || data.source!=='Mattilsynet' || !Array.isArray(data.places)) throw Error('Ugyldig smilefjesdatasett');
    if(data.mappedCount!==data.places.length || data.candidateCount!==data.mappedCount+data.omittedCount) throw Error('Ugyldig antall spisesteder');
    const ids=new Set();
    for(const p of data.places){
      if(!p || typeof p.id!=='string'||!p.id||ids.has(p.id)||p.municipality!=='1505'||typeof p.name!=='string'||!p.name.trim()||typeof p.address!=='string'||!p.address.trim()||!Number.isInteger(p.grade)||!grades[p.grade]||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||p.lat<=62.9||p.lat>=63.3||p.lon<=7.5||p.lon>=8.1||typeof p.inspectionDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(p.inspectionDate)||!Number.isFinite(Date.parse(p.inspectionDate))||new Date(p.inspectionDate).toISOString().slice(0,10)!==p.inspectionDate) throw Error('Ugyldig tilsynspost');
      ids.add(p.id);
    }
    return data;
  }
  function verifiedViolations(p,key){
    const rows=p[key];
    if(!Array.isArray(rows)||rows.some(v=>!v||typeof v.name!=='string'||!v.name.trim()||!Number.isInteger(v.grade)||v.grade<1||v.grade>3||v.grade>p.grade))return null;
    if(p.grade>0&&(!rows.length||Math.max(...rows.map(v=>v.grade))!==p.grade))return null;
    return rows;
  }
  function groupPlaces(data){
    const groups=new Map();
    for(const p of parse(data).places){
      const key=p.lat+','+p.lon;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(p);
    }
    return Array.from(groups.values());
  }
  // Group only nearby screen positions; never move the map during automatic rendering.
  function clusterPlaces(data,project,zoom){
    const exact=groupPlaces(data);
    if(zoom>=17)return exact;
    const result=[];
    for(const group of exact){
      const p=project(group[0]);
      let target=result.find(g=>g.points.every(q=>Math.hypot(q.x-p.x,q.y-p.y)<=32));
      if(!target){target={places:[],points:[]};result.push(target);}
      target.places.push(...group);target.points.push(p);
    }
    return result.map(g=>g.places);
  }
  function faceSvg(grade,count){
    const g=grades[grade];
    const mouth=g.face==='smile'?'M9 16 Q16 24 23 16':g.face==='neutral'?'M9 19 H23':'M9 22 Q16 14 23 22';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="'+g.color+'" stroke="#fff" stroke-width="1.5"/><circle cx="11" cy="11" r="1.6" fill="#fff"/><circle cx="21" cy="11" r="1.6" fill="#fff"/><path d="'+mouth+'" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>'+(count>1?'<span style="position:absolute;right:-4px;top:-4px;background:#fff;color:#172b3b;border-radius:8px;padding:0 4px;font:700 11px system-ui">'+count+'</span>':'');
  }
  function restaurantUrl(p){
    const id=typeof p.id==='string'&&/^([A-Za-z0-9]+)_Tilsynsobjekt$/.exec(p.id);
    if(!id||typeof p.restaurantUrl!=='string')return null;
    const match=/^https:\/\/smilefjes\.mattilsynet\.no\/spisested\/[A-Za-z0-9_%.-]+\/[A-Za-z0-9_%.-]+\.([A-Za-z0-9]+)\/?$/.exec(p.restaurantUrl);
    return match&&match[1]===id[1]?p.restaurantUrl:null;
  }
  function dateText(value){
    if(!value||!Number.isFinite(Date.parse(value)))return 'Ukjent';
    return new Intl.DateTimeFormat('nb-NO',{dateStyle:'medium',timeZone:'Europe/Oslo'}).format(new Date(value));
  }
  function create(L,map,input,status,options={}){
    const layer=L.layerGroup();
    let data=null,pending=null,lastError=false,lastAttempt=0;
    const key='ksu-map-layer-smilefjes';
    function setStatus(msg){if(status)status.textContent=msg;}
    function popup(group){
      const node=document.createElement('div');
      const add=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;if(tag==='small'){el.style.display='block';el.style.marginTop='6px';}node.appendChild(el);};
      for(const [index,p] of group.entries()){
        if(index){const hr=document.createElement('hr');node.appendChild(hr);}
        add('strong',p.name);add('div',[p.address,p.postalCode,p.postalPlace].filter(Boolean).join(' '));
        add('div',grades[p.grade].label);add('div','Tilsyn: '+dateText(p.inspectionDate));
        const details=verifiedViolations(p,'violations');
        const themes=verifiedViolations(p,'violationThemes');
        if(p.grade>0){
          if(details && details.length){
            add('strong','Kontrollpunkter med registrerte brudd');
            for(const v of details)add('div','• '+v.name+(v.grade===p.grade?'':' (karakter '+v.grade+')'));
          }else if(themes && themes.length){
            add('strong','Områder med registrerte brudd');
            for(const v of themes)add('div','• '+v.name+(v.grade===p.grade?'':' (karakter '+v.grade+')'));
            add('small','Detaljerte kontrollpunkter er ikke tilgjengelige.');
          }else add('small','Nærmere opplysninger om bruddene er ikke tilgjengelige.');
        }
        const url=restaurantUrl(p);
        const a=document.createElement('a');a.href=url||'https://smilefjes.mattilsynet.no/kommune/kristiansund/';a.target='_blank';a.rel='noopener noreferrer';a.textContent=url?'Se fullstendig tilsynsrapport':'Finn spisestedet hos Mattilsynet';a.style.display='block';a.style.marginTop='6px';node.appendChild(a);
      }
      add('small','Kilde: Mattilsynet · '+dateText(data.sourceLastModified)+'. Resultatet gjelder tilsynsdatoen.');
      return node;
    }
    function render(){
      const zoom=map.getZoom();
      const groups=clusterPlaces(data,p=>map.project([p.lat,p.lon],zoom),zoom);
      layer.clearLayers();
      for(const group of groups){
        const first=group[0], grade=Math.max(...group.map(p=>p.grade));
        const icon=L.divIcon({className:'smilefjes-map-marker',html:faceSvg(grade,group.length),iconSize:[24,24],iconAnchor:[12,12]});
        const distinct=group.some(p=>p.lat!==first.lat||p.lon!==first.lon);
        const marker=L.marker([first.lat,first.lon],{icon,title:distinct?group.length+' spisesteder – zoom inn':group.map(p=>p.name).join(', '),keyboard:true,zIndexOffset:-300});
        if(distinct){
          marker.on('click',()=>map.setView([first.lat,first.lon],Math.min(map.getMaxZoom(),Math.max(zoom+2,17))));
        }else marker.bindPopup(()=>popup(group),{maxWidth:280,maxHeight:300});
        marker.addTo(layer);
      }
      setStatus((data.preview?'Testdata · ':'')+data.mappedCount+' av '+data.candidateCount+' steder · Kildedato '+dateText(data.sourceLastModified)+(lastError?' · Oppdatering feilet':''));
    }
    async function refresh(){
      if(pending)return pending;
      lastAttempt=Date.now();
      if(!data)setStatus('Henter Mattilsynets tilsynsdata…');
      pending=(async()=>{
        try{
          const response=await fetch(options.url||'data/smilefjes.json',{cache:'no-cache'});
          if(!response.ok)throw Error('HTTP '+response.status);
          const next=parse(await response.json());
          if(next.preview&&!options.allowPreview)throw Error('Testdata');
          data=next;lastError=false;render();
        }catch(e){
          lastError=true;
          if(data)render();else setStatus('Mattilsynets data er midlertidig utilgjengelige. Prøver igjen automatisk.');
        }
      })();
      try{await pending;}finally{pending=null;}
    }
    function apply(){
      if(input.checked){if(!map.hasLayer(layer))layer.addTo(map);if(!data)refresh();}
      else if(map.hasLayer(layer))map.removeLayer(layer);
    }
    input.checked=false;
    try{input.checked=localStorage.getItem(key)==='on';}catch(e){}
    input.addEventListener('change',()=>{try{localStorage.setItem(key,input.checked?'on':'off');}catch(e){}apply();});
    apply();
    const onZoom=()=>{if(input.checked&&data)render();};
    if(typeof map.on==='function')map.on('zoomend',onZoom);
    const timer=setInterval(()=>{if(input.checked && !pending && Date.now()-lastAttempt >= (lastError?30000:300000))refresh();},30000);
    if(typeof timer.unref==='function')timer.unref();
    return {layer,refresh,getFocusRows:()=>input.checked&&data&&!lastError?data.places.map(({id,name,lat,lon})=>({id,name,lat,lon})):[],dispose:()=>{clearInterval(timer);if(typeof map.off==='function')map.off('zoomend',onZoom);}};
  }
  const api={parse,groupPlaces,grades,create,verifiedViolations,clusterPlaces,restaurantUrl};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.KsuSmilefjes=api;
})(typeof globalThis!=='undefined'?globalThis:this);
