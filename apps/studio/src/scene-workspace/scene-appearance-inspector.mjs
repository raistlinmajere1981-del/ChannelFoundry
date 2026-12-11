// Pure inspector DOM for scene appearance; changes are performed only through
// the editor's validated presentation mutation callback.
import {el,button} from './dom.mjs';
import {numberInput,checkField} from './scene-inspector-controls.mjs';
import {STATIC_AQUARIUM,AQUARIUM_LIMITS,aquariumSettings} from '../../../../packages/effect-engine/src/model/scene-presentation.mjs';
import {APPEARANCE_LIMITS,SCENE_APPEARANCE_PRESETS,defaultSceneAppearance}
  from '../../../../packages/effect-engine/src/model/scene-appearance.mjs';

export function renderSceneAppearanceInspector(host,{appearance,mutatePresentation,round}){
  const current={...defaultSceneAppearance(),...appearance};
  host.append(el('h3',{text:'Sahne ışığı ve ton'}));
  const presets=el('div',{class:'scene-background-controls'});
  for(const [id,label] of [['coolClear','Soğuk · berrak'],['neutral','Nötr']]){
    presets.append(button(label,()=>mutatePresentation(next=>{
      next.appearance={...SCENE_APPEARANCE_PRESETS[id]};
    },'appearance:preset'),{id:'scene-tone-preset-'+id}));
  }
  host.append(presets);
  for(const [key,label] of [
    ['brightness','Oda parlaklığı (×)'],
    ['contrast','Oda kontrastı (×)'],
    ['saturation','Oda doygunluğu (×)'],
    ['coolTint','Soğuk ışık katkısı'],
    ['vignette','Kenar gölgesi'],
    ['materialBrightness','Bağımsız malzeme parlaklığı (×)'],
  ]){
    const [min,max]=APPEARANCE_LIMITS[key];
    host.append(numberInput(label,current[key],value=>{
      mutatePresentation(next=>{
        next.appearance={...defaultSceneAppearance(),...next.appearance,[key]:round(value)};
      },'appearance:'+key);
    },{id:'scene-tone-'+key,min,max,step:.01}));
  }
}

export function renderAquariumInspector(host,settings=STATIC_AQUARIUM,mutatePresentation){
  const current=aquariumSettings(settings);
  host.append(el('h3',{text:'Tavan akvaryumu'}));
  const change=(key,value)=>mutatePresentation(next=>{
    next.aquarium={...(next.aquarium??STATIC_AQUARIUM),[key]:value};
  },'aquarium:'+key);
  host.append(checkField('Canlı akvaryum',current.enabled,value=>change('enabled',value),
    {id:'aquarium-enabled'}));
  const groups=[
    [null,[['speed','Genel hareket hızı (×)'],['intensity','Hareket mesafesi'],['body','Gövde esnemesi'],['depth','Derinlik etkisi'],['light','Su ışığı'],['particles','Su parçacıkları']]],
    ['Kabarcıklar',[['bubbleIntensity','Kabarcık yoğunluğu'],['bubbleFrequency','Kabarcık sıklığı (×)'],['bubbleDistance','Kabarcık iniş mesafesi (px)'],['bubbleSize','Kabarcık boyutu (×)']]],
    ['Bakır canlı',[['mantleCount','Adet'],['mantleSpeed','Hız (×)'],['mantleSize','Boyut (×)']]],
    ['Gümüş canlı',[['coilCount','Adet'],['coilSpeed','Hız (×)'],['coilSize','Boyut (×)']]],
    ['Saydam canlı',[['veilCount','Adet'],['veilSpeed','Hız (×)'],['veilSize','Boyut (×)']]],
  ];
  for(const [title,fields] of groups){
    if(title)host.append(el('h4',{text:title}));
    if(title==='Kabarcıklar')host.append(checkField('Ters kabarcık akışı',current.bubblesEnabled,
      value=>change('bubblesEnabled',value),{id:'aquarium-bubblesEnabled'}));
    for(const [key,label] of fields){
      const [min,max]=AQUARIUM_LIMITS[key];
      host.append(numberInput(label,current[key],value=>change(key,key.endsWith('Count')?Math.round(value):value),
        {id:'aquarium-'+key,min,max,step:key.endsWith('Count')||key==='bubbleDistance'?1:.05}));
    }
  }
  host.append(button('Akvaryum ayarlarını sıfırla',()=>mutatePresentation(next=>{
    next.aquarium={...STATIC_AQUARIUM,enabled:current.enabled};
  },'aquarium:reset'),{id:'aquarium-reset'}));
}
