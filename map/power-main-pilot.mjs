import {powerMapModel,renderPowerPilot,powerIconPoint} from './power-pilot.mjs';

// Separate layer/controller, disabled unless an explicitly authorized adapter is attached.
// No timers, network requests, map focus, or changes to existing traffic layers.
export function attachPowerLayer({L,map,input,enabled=false}) {
  const layer=L.layerGroup();
  let model=powerMapModel(null);
  const apply=()=>{
    if(enabled&&input?.checked){if(!map.hasLayer(layer))layer.addTo(map);}
    else if(map.hasLayer(layer))map.removeLayer(layer);
  };
  if(input){
    input.disabled=!enabled;
    if(!enabled)input.checked=false;
    input.addEventListener('change',apply);
  }
  apply();
  return {
    setFeed(feed){
      model=powerMapModel(enabled?feed:null);
      renderPowerPilot(L,layer,model);
      return model;
    },
    getFocusRows(){
      if(!enabled||!input?.checked)return [];
      return model.groups.flatMap(g=>{const point=powerIconPoint(g.polygons);return point?[{key:JSON.stringify([g.from,g.to,g.description]),from:g.from,to:g.to,point}]:[];});
    },
    getState(){return enabled?model.state:'not-connected';},
    dispose(){input?.removeEventListener('change',apply);if(map.hasLayer(layer))map.removeLayer(layer);layer.clearLayers();}
  };
}
