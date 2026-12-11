// Studio-owned scene editor. The shared effect-engine remains a runtime/model dependency,
// but no longer owns the desktop editing UI or its lifecycle.
import {el,button,field,download,readFile} from './dom.mjs';
import {numberInput,checkField} from './scene-inspector-controls.mjs';
import {adaptSceneImage,sceneImageProfile,SCENE_IMAGE_MODES,summarizeSceneImage} from './scene-image-optimizer.mjs';
import {renderCompositionOverlay,renderEffectMarkerOverlay} from './scene-overlays.mjs';
import {renderSceneAppearanceInspector,renderAquariumInspector} from './scene-appearance-inspector.mjs';
import {mountRoomDetails} from '../../../../channels/birdesengor/web/src/effects/aquarium/roomDetails.js';
import {roomDetailArt} from '../../../../channels/birdesengor/web/src/effects/aquarium/art.js';
import {renderObjectFamilyInspector as renderFamilyPanel} from './scene-object-family-inspector.mjs';
import {layoutSceneViewport,renderViewportControls} from './scene-viewport-layout.mjs';
import {sceneProfiles,profileForEffect,applySceneProfile,basicControls,assertSiteStructure} from './scene-ux.mjs';
import {History} from './history.mjs';
import {sceneEditMode,sceneBoxMove,sceneBoxResize} from './scene-editing.mjs';
import {bookStageArea,bookPlacementFromArea,linkedArea,bookMarkerPoint} from './scene-book-area.mjs';
import {deviceRoomBox,deviceVisibleBox,deviceVisibleFoundation,devicePlacementFromVisibleBox,deviceStageHit,deviceNativeHit,deviceStagePoint} from './scene-room-geometry.mjs';
import {areaFromPose,areaFitInside,devicePlacementInside} from './scene-area-sync.mjs';
import {stoneVisibleArea,stonePoseFromVisibleArea} from './scene-stone-bounds.mjs';
import {validateProject,importProject,exportProject,MAX_FILE_BYTES} from '../../../../packages/effect-engine/src/model/project.mjs';
import {objectEffectRegistry,defaultObjectParams,effectTrigger,allowedEffectTriggers} from '../../../../packages/effect-engine/src/registry/effects.mjs';
import {anchorScenePoint,effectScenePoint} from '../../../../packages/effect-engine/src/runtime/object-scene.mjs';
import {bindObjectScene} from '../../../../packages/effect-engine/src/runtime/object-overlay.mjs';
import {drawRefractedSilhouette,drawRobeSilhouetteEdge} from '../../../../packages/effect-engine/src/runtime/robe-refraction.mjs';
import {canCropVisual,visualClipStyle,EMPTY_CROP} from '../../../../packages/effect-engine/src/model/visual-crop.mjs';
import {SCENE_SCREEN_OPTIONS,sceneScreenProfile} from './scene-viewport-profiles.mjs';
import {defaultLanguageSwitchLayout} from '../../../../packages/effect-engine/src/model/language-switch-layout.mjs';
import {defaultRoomDevicePlacement,roomDevicePlacement} from '../../../../packages/effect-engine/src/model/scene-presentation.mjs';
import {COMPOSITION_MODES,compositionGuideForScene} from './composition-plan-v4.mjs';
import {OBJECT_FAMILIES_V4,objectFamilyReport,familyForObject} from './object-families-v4.mjs';
import {sceneAppearanceStyle} from '../../../../packages/effect-engine/src/model/scene-appearance.mjs';
import {materialGroundingStyle,materialToneForStudio} from '../../../../packages/effect-engine/src/model/material-grounding.mjs';
import {defaultScenePresentation,defaultClosedBookPlacement,validateScenePresentation,FOCUS_OBJECT_IDS,BOOK_OBJECT_IDS,PHYSICAL_DEVICE_IDS} from '../../../../packages/effect-engine/src/model/scene-presentation.mjs';
import {projectorLayout,projectorBeam,projectorFocusPose,projectorRect} from '../../../../packages/effect-engine/src/model/projector-layout.mjs';
import {trustedThumbnailUrl} from '../../../../channels/birdesengor/web/src/camera/videoCatalog.js';

export function mountSceneEditor(root,options={}){
const $=selector=>root.querySelector(selector);
const surface=root===document?document.body:root;
const disposers=[];
let scene=null,objectId=null,effectId=null,anchorId=null,playing=true;
let presentation=defaultScenePresentation(),presentationDevice='desktop';
let activeControl=null,controlDevice='desktop',controlLanguage='tr',controlDrag=null;
const switchLayout=()=>siteSource?presentation?.controls?.languageSwitch:null;
let focusTargets=new Map(),focusPreview=false,focusStage='room',roomObjects=new Map(),showRoomObjects=true;
let previewCameraCover=null;
let captureRunning=false,captureSequence=0,liveSessionId=null;
const previewHiddenObjects=new Set(),previewShownObjects=new Set(); // Editor-local only.
const dragLockedObjects=new Set();let soloObjectId=null; // Unsaved editor-only affordances.
const isDragLocked=id=>dragLockedObjects.has(id);
function toggleDragLock(id){
  if(isDragLocked(id))dragLockedObjects.delete(id);
  else dragLockedObjects.add(id);
  draw();status(isDragLocked(id)?'Sürükleme kilitlendi · yalnız bu oturumda.':'Sürükleme kilidi açıldı.');
}
function toggleSoloObject(id){
  soloObjectId=soloObjectId===id?null:id;
  draw();status(soloObjectId?'Yalnız seçilen nesne önizlemede gösteriliyor.':'Tüm önizleme nesneleri geri geldi.');
}
function hiddenInRoom(id){
  if(soloObjectId)return id!==soloObjectId;
  const item=scene?.objects.find(entry=>entry.id===id);
  const published=!(siteSource&&FOCUS_OBJECT_IDS.includes(id)&&presentation?.objects?.[id]?.roomVisible===false)
    && item?.visible!==false;
  return previewHiddenObjects.has(id)||(!previewShownObjects.has(id)&&!published);
}
function togglePreviewObject(id){
  if(hiddenInRoom(id)){previewHiddenObjects.delete(id);previewShownObjects.add(id);}
  else {previewShownObjects.delete(id);previewHiddenObjects.add(id);}
  draw();
  status(hiddenInRoom(id)?'Nesne yalnız çalışma tuvalinde gizlendi; site taslağı değişmedi.':'Nesne çalışma tuvalinde gösteriliyor; site taslağı değişmedi.');
}
function togglePublishedObject(id){
  if(!siteSource)return togglePreviewObject(id);
  const current=scene?.objects.find(item=>item.id===id);
  if(!current)return;
  const next=current.visible===false;
  previewHiddenObjects.delete(id);
  previewShownObjects.delete(id);
  const changed=mutate(draft=>{
    draft.objects.find(item=>item.id===id).visible=next;
  },'object:'+id+':visible');
  if(changed)status(next
    ?'Nesne sitede görünür olarak işaretlendi. Kaydet → Siteye hazırla → Ön kontrol → Canlı yayın.'
    :'Nesne sitede gizlenecek. Kaydet → Siteye hazırla → Ön kontrol → Canlı yayın.');
}
let objectVisualSources=[];
let previewHandle=null,previewFrame=null;
let previewObjects=new Map(),assetReplacements=new Map(),assetChoices=new Map(),artworkSlots=new Map();
let imageOptimizationSettings={mode:'balanced',maxEdge:0,quality:0},latestImageReport=null;
let siteSource=false,sourceScene=null,showPhoto=true,showEffects=true,objectFilter='all';
let zoom=1,visualMode=false,editMode='select',linkVisual=true,previewRobeVeiled=false;
let compositionMode='off';
let backgroundMeta=null,backgroundOriginal='',screenPreset='room',
  screenWidth=390,screenHeight=844;
let backgroundAssetsExpanded=false; // transient inspector disclosure state
const detailLayer=el('div',{class:'room-details',id:'scene-room-details','aria-hidden':'true'});
$('#scene-photo').after(detailLayer);
let roomDetails=null;
function syncRoomDetails(){
  if(!roomDetails)return;
  detailLayer.hidden=!showPhoto||assetReplacements.has(backgroundMeta.asset);
  const settings=presentation?.aquarium;
  roomDetails.update(settings&&{...settings,enabled:settings.enabled && showEffects},
    playing && !focusPreview && !detailLayer.hidden);
}
function syncBackgroundPhoto(){
  if(!backgroundMeta)return;
  const photo=$('#scene-photo'),src=replacementSource(backgroundMeta.asset,backgroundOriginal);
  if(src&&photo.getAttribute('src')!==src)photo.src=src;
}
function syncAppearancePreview(){
  const style=sceneAppearanceStyle(presentation?.appearance);
  const viewport=$('#scene-viewport');
  if(viewport)for(const [name,value] of Object.entries(style))
    viewport.style.setProperty(name,String(value));
}
function renderCompositionGuide(){
  compositionMode=renderCompositionOverlay({
    host:$('#scene-composition-guide'),toggle:$('#scene-plan-toggle'),
    mode:compositionMode,available:Boolean(siteSource&&backgroundMeta),
    zones:compositionGuideForScene(scene,compositionMode,{
      areaFor:item=>visualAreaFor(item),visible:item=>!hiddenInRoom(item.id)
    })
  });
}
function screenPreviewProfile(){
  if(!backgroundMeta)return null;
  return sceneScreenProfile(screenPreset,screenWidth,screenHeight,backgroundMeta.aspect);
}
function screenPreviewGeometry(){
  return screenPreviewProfile()?.geometry??null;
}
// One preview choice controls the room frame, native language switch and focus
// device consistently; these are Studio-only values and never enter scene JSON.
function applyScreenProfile(key,{width,height}={}){
  const next=sceneScreenProfile(key,width??screenWidth,height??screenHeight,backgroundMeta?.aspect??2);
  screenPreset=key;
  if(key!=='room'){screenWidth=next.width;screenHeight=next.height;}
  presentationDevice=key==='room'?'desktop':next.device;
  controlDevice=presentationDevice;
  fitStage();
  if(scene)draw();
  else renderViewportToolbar();
}
function openLanguageInspector(){
  if(!switchLayout())return;
  activeControl='languageSwitch';
  setInspectorTab('control');
  if(root.classList.contains('scene-inspector-collapsed')){
    root.classList.remove('scene-inspector-collapsed');
    fitStage();
  }
  draw();
}
function renderViewportToolbar(){
  renderViewportControls({get:$,profile:screenPreviewProfile(),screenPreset,
    presentationDevice,languageAvailable:Boolean(switchLayout()),siteSource,
    captureEnabled:Boolean(options.onCapture&&!captureRunning&&
      focusTargets.has(objectId)&&!activeControl)});
}
const INDEPENDENT_ROOM_MATERIALS=new Set(['water-basin','guardian-sword-left','guardian-sword-right','candle','incense-holder']);
const editableVisual=item=>Boolean(item&&(canCropVisual(item)||INDEPENDENT_ROOM_MATERIALS.has(item.id))
  &&(!siteSource||previewObjects.has(item.id)));
const visualBase=item=>sourceScene?.objects.find(entry=>entry.id===item?.id)?.pose??item.pose;
const selectedBookArea=id=>bookStageArea(presentation.objects[id].closedBook);
const selectedDeviceArea=id=>deviceVisibleBox(presentation,id,roomObjects);
const replacementSource=(asset,original)=>assetReplacements.get(asset)?.dataUrl??original;
function visualAssetSlots(item){
  const artwork=previewObjects.get(item?.id);
  const detached=artwork
    ?[{path:artwork.asset,label:'Temel görsel',image:artwork.image,warning:''},
      ...(artwork.layers??[]).filter(layer=>item?.kind!=='artwork'||item.motionLayers?.includes(layer.id))
        .sort((a,b)=>item?.kind!=='artwork'?0:item.motionLayers.indexOf(a.id)-item.motionLayers.indexOf(b.id)).map(layer=>({
        path:layer.asset,label:'Hareketli katman · '+layer.id,image:layer.image,warning:''
      }))]
    :[];
  return [...detached,...(artworkSlots.get(item?.id)??[])];
}
function selectedVisualAsset(item){
  const slots=visualAssetSlots(item);
  const path=assetChoices.get(item?.id);
  return slots.find(entry=>entry.path===path)??slots.find(entry=>entry.label.startsWith('Hareketli'))??slots[0];
}

// Binary data is stored once per revision. History snapshots retain only
// lightweight references so thirty undo steps do not copy every WebP.
const assetPayloads=new Map();
function setAssetReplacement(path,dataUrl){
  const version=uid();
  assetPayloads.set(version,dataUrl);
  assetReplacements.set(path,{path,dataUrl,version});
}
function currentAssetRefs(){
  const activeCustom=new Set((scene?.objects??[]).filter(o=>o.kind==='artwork')
    .flatMap(o=>[o.visual.asset,...(o.visual.layers??[]).map(layer=>layer.asset)]));
  return [...assetReplacements].filter(([path])=>
    !path.startsWith('/scene-assets/custom/')||activeCustom.has(path))
    .map(([path,entry])=>[path,entry.version]);
}
function restoreAssetRefs(refs){
  assetReplacements=new Map((refs??[]).map(([path,version])=>{
    const dataUrl=assetPayloads.get(version);
    if(!dataUrl)throw Error('Görsel geçmişi bulunamadı: '+path);
    return [path,{path,dataUrl,version}];
  }));
}
const objectElements=new Map(),markerElements=new Map();
const history=new History();
function pruneArtworkHistory(){
  const states=[...history.past,...history.future];
  const activeIds=new Set((scene?.objects??[]).map(o=>o.id));
  for(const entry of states)for(const o of entry.scene?.objects??[])activeIds.add(o.id);
  for(const id of previewObjects.keys())
    if(id.startsWith('artwork-')&&!activeIds.has(id))previewObjects.delete(id);
  const activeVersions=new Set([
    ...currentAssetRefs().map(([,version])=>version),
    ...states.flatMap(entry=>(entry.assets??[]).map(([,version])=>version)),
  ]);
  for(const version of assetPayloads.keys())
    if(!activeVersions.has(version))assetPayloads.delete(version);
  const activePaths=new Set([
    ...currentAssetRefs().map(([path])=>path),
    ...states.flatMap(entry=>(entry.assets??[]).map(([path])=>path)),
  ]);
  for(const [path] of assetReplacements)
    if(path.startsWith('/scene-assets/custom/')&&!activePaths.has(path))
      assetReplacements.delete(path);
}
// This controller has no window-message transport; only the React host owns dirty state.
const standalone=root===document;
const embedded=!standalone;
const notify=(type)=>{if(type==='studio:dirty')options.onDirty?.();};
const changed=()=>notify('studio:dirty');
const status=(message,isError=false)=>{const node=$('#status');node.textContent=message;node.classList.toggle('error',isError);};
const error=e=>{const message=e?.message||String(e);status(message,true);};
const object=()=>scene?.objects.find(item=>item.id===objectId);
const effect=()=>scene?.effects.find(item=>item.id===effectId);
const anchor=()=>object()?.anchors.find(item=>item.id===anchorId);
const effectsForObject=()=>scene?.effects.filter(item=>item.target.objectId===objectId)??[];
const uid=()=>crypto.randomUUID();
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const round=value=>Math.round(value*1e4)/1e4;
const isObjectScene=value=>value?.version===2&&value?.kind==='objectScene';

function validateScene(next){
  validateProject(next);
  if(!isObjectScene(next))throw new Error('Bu düzenleyici yalnız version 2 objectScene sahnelerini açar.');
  if(siteSource&&sourceScene)assertSiteStructure(next,sourceScene);
  return next;
}

function uniqueEffectId(type){
  for(let i=0;i<100;i++){
    const id=`${type}-${uid().slice(0,8)}`;
    if(!scene.objects.some(item=>item.id===id)&&!scene.effects.some(item=>item.id===id))return id;
  }
  throw new Error('Benzersiz efekt kimliği üretilemedi.');
}
function selectObject(id){
  activeControl=null;
  if(id===objectId){draw();return;}
  objectId=id;
  const target=object();
  anchorId=target?.anchors[0]?.id??null;
  effectId=scene.effects.find(item=>item.target.objectId===id)?.id??null;
  draw();if($('#object-search'))setInspectorTab(focusTargets.has(id)?'focus':'visual');
}
function selectEffect(id){
  activeControl=null;
  const next=scene.effects.find(item=>item.id===id);
  if(!next)return;
  effectId=next.id;objectId=next.target.objectId;anchorId=next.target.anchorId;
  draw();if($('#object-search'))setInspectorTab('effect');
}
function selectForDrag(next){
  activeControl=null;
  effectId=next.id;objectId=next.target.objectId;anchorId=next.target.anchorId;
  renderLists();renderObjectInspector();renderEffectInspector();renderStageSelection();
}
function recordHistory(before,key=null,assets=currentAssetRefs()){history.record({scene:before,presentation,assets},key);}
function mutatePresentation(action,key=null){
  if(!siteSource||!presentation)return false;
  try{
    const next=structuredClone(presentation);
    action(next);validateScenePresentation(next);
    recordHistory(scene,key);presentation=next;draw();
    status('Odak görünümü güncellendi; ayarlar taslakta.');changed();return true;
  }catch(e){error(e);draw();return false;}
}
function mutateBookArea(id,box,key='book:'+id+':area',fromHit=null){
  if(!siteSource||!BOOK_OBJECT_IDS.includes(id)||isDragLocked(id))return false;
  try{
    const nextPresentation=structuredClone(presentation),nextScene=structuredClone(scene);
    const original=bookStageArea(presentation.objects[id].closedBook);
    const next=bookPlacementFromArea(presentation.objects[id].closedBook,box);
    Object.assign(nextPresentation.objects[id].closedBook,next);
    const owner=nextScene.objects.find(item=>item.id===id);
    if(linkVisual&&owner.hitArea)owner.hitArea=fromHit??linkedArea(original,box,owner.hitArea);
    validateScenePresentation(nextPresentation);validateScene(nextScene);
    recordHistory(scene,key);presentation=nextPresentation;scene=nextScene;
    draw();changed();status('Nesne alanı güncellendi; tıklama alanı '+(linkVisual?'birlikte':'bağımsız')+'.');
    return true;
  }catch(e){error(e);draw();return false;}
}
function mutateDeviceArea(id,box,key='device:'+id+':area'){
  if(!siteSource||!PHYSICAL_DEVICE_IDS.includes(id)||isDragLocked(id))return false;
  try{
    const source=roomObjects.get(id),before=deviceStageHit(presentation,id,scene.objects.find(o=>o.id===id).hitArea);
    if(source?.kind!=='device')throw Error('Cihazın oda alanı bulunamadı.');
    const nextPresentation=structuredClone(presentation),nextScene=structuredClone(scene);
    const placement=devicePlacementFromVisibleBox(presentation,id,box,roomObjects);
    nextPresentation.objects[id].roomPlacement=placement;
    const owner=nextScene.objects.find(o=>o.id===id);
    // A disconnected click box retains its visible position after a device move.
    if(!linkVisual&&owner.hitArea)owner.hitArea=deviceNativeHit(nextPresentation,id,before);
    validateScenePresentation(nextPresentation);validateScene(nextScene);
    recordHistory(scene,key);presentation=nextPresentation;scene=nextScene;
    draw();changed();status('Cihaz alanı güncellendi; tıklama alanı '+(linkVisual?'birlikte':'bağımsız')+'.');
    return true;
  }catch(e){error(e);draw();return false;}
}
function visualAreaFor(item){
  if(!item)return null;
  if(item.editorArea)return item.editorArea;
  if(siteSource&&BOOK_OBJECT_IDS.includes(item.id))return selectedBookArea(item.id);
  if(siteSource&&PHYSICAL_DEVICE_IDS.includes(item.id))return selectedDeviceArea(item.id);
  if(siteSource&&item.id==='stone-specimen')return stoneVisibleArea(item.pose);
  return areaFromPose(item.pose);
}
function canSyncVisualArea(item){
  return Boolean(item?.hitArea&&!isDragLocked(item.id)&&
    (item.editorArea||editableVisual(item)||(siteSource&&BOOK_OBJECT_IDS.includes(item.id))||
      (siteSource&&PHYSICAL_DEVICE_IDS.includes(item.id))));
}
// One explicit copy, unlike the checkbox's proportional linked movement.
// All mutation is validated/undoable; live site remains untouched.
function syncArea(id,direction){
  const item=scene?.objects.find(entry=>entry.id===id);
  if(!item?.hitArea||isDragLocked(id))return false;
  if(direction==='visual-from-hit'&&!canSyncVisualArea(item))return false;
  try{
    const beforeHit=deviceStageHit(presentation,id,item.hitArea);
    const beforeVisual=visualAreaFor(item);
    if(!beforeVisual)throw Error('Nesnenin görsel alanı bulunamadı.');
    const nextScene=structuredClone(scene),nextPresentation=structuredClone(presentation);
    const owner=nextScene.objects.find(entry=>entry.id===id);
    let exact=true;
    if(direction==='visual-from-hit'){
      if(item.editorArea){
        // An editor-only bound can be copied exactly without scaling any art.
        owner.editorArea=structuredClone(beforeHit);
      }else if(siteSource&&BOOK_OBJECT_IDS.includes(id)){
        Object.assign(nextPresentation.objects[id].closedBook,
          bookPlacementFromArea(presentation.objects[id].closedBook,beforeHit));
      }else if(siteSource&&PHYSICAL_DEVICE_IDS.includes(id)){
        const record=roomObjects.get(id);
        if(record?.kind!=='device')throw Error('Cihazın oda alanı bulunamadı.');
        const fitted=devicePlacementInside(beforeHit,deviceVisibleFoundation(id,record.foundation));
        nextPresentation.objects[id].roomPlacement=devicePlacementFromVisibleBox(
          presentation,id,fitted.box,roomObjects);
        // A device hit is stored relative to its own placement. Keep the
        // on-screen hit rectangle stationary after moving the device.
        owner.hitArea=deviceNativeHit(nextPresentation,id,beforeHit);
        exact=fitted.exact;
      }else if(siteSource&&id==='stone-specimen'){
        // Sync the actual visible rock+plate, not the old tall native canvas.
        // Unlike device cutouts, its two dimensions may be edited separately.
        moveVisual(nextScene,id,stonePoseFromVisibleArea(item.pose,beforeHit),false);
        owner.hitArea=structuredClone(item.hitArea);
      }else{
        const target=item.kind==='artwork'?beforeHit:
          areaFitInside(beforeHit,item.pose.width/item.pose.height);
        moveVisual(nextScene,id,target,true);
        // The sync source (hit area) must not be stretched by moveVisual.
        owner.hitArea=structuredClone(item.hitArea);
        exact=Math.abs(target.width-beforeHit.width)<.00001&&
          Math.abs(target.height-beforeHit.height)<.00001;
      }
    }else if(direction==='hit-from-visual'){
      owner.hitArea=deviceNativeHit(presentation,id,beforeVisual);
    }else throw Error('Alan eşitleme yönü geçersiz.');
    validateScene(nextScene);validateScenePresentation(nextPresentation);
    if(JSON.stringify(nextScene)===JSON.stringify(scene)&&
      JSON.stringify(nextPresentation)===JSON.stringify(presentation)){
      status('Alanlar zaten eşit.');return true;
    }
    recordHistory(scene,'area-sync:'+id+':'+direction);
    scene=nextScene;presentation=nextPresentation;
    draw();changed();
    status(direction==='hit-from-visual'?'Tıklama alanı nesne alanıyla eşitlendi.':
      exact?'Nesne alanı tıklama alanıyla eşitlendi.':
      'Nesne tıklama alanına sığdırıldı; görselin en-boy oranı korundu.');
    return true;
  }catch(e){error(e);draw();return false;}
}
function mutateEditorArea(id,area,key='editor-area:'+id+':bounds'){
  const current=scene?.objects.find(item=>item.id===id);
  if(!current?.editorArea||isDragLocked(id))return false;
  try{
    const next=structuredClone(scene),owner=next.objects.find(item=>item.id===id);
    owner.editorArea=structuredClone(area);
    if(linkVisual&&owner.hitArea){
      const before=deviceStageHit(presentation,id,current.hitArea);
      owner.hitArea=deviceNativeHit(presentation,id,linkedArea(current.editorArea,area,before));
    }
    validateScene(next);
    recordHistory(scene,key);scene=next;draw();changed();
    status('Bağımsız nesne alanı güncellendi. Görselin boyutu ve efektleri değişmedi.');
    return true;
  }catch(e){error(e);draw();return false;}
}
function addVisualSyncAction(host,item,context='visual'){
  if(!item?.hitArea)return;
  host.append(button('Nesne alanını tıklama alanına eşitle',
    ()=>syncArea(item.id,'visual-from-hit'),{
      id:'sync-visual-from-hit-'+context,class:'scene-area-sync-button',
      disabled:!canSyncVisualArea(item),
      title:'Tıklama kutusunu referans alarak nesne alanını hizala. İşlem geri alınabilir.'}));
}
function updateHitArea(id,visible,key='hit:'+id+':area'){
  const original=scene.objects.find(item=>item.id===id);
  if(!original?.hitArea||isDragLocked(id))return false;
  try{
    const beforeHit=deviceStageHit(presentation,id,original.hitArea);
    const nextScene=structuredClone(scene),nextPresentation=structuredClone(presentation);
    const target=nextScene.objects.find(item=>item.id===id);
    target.hitArea=deviceNativeHit(presentation,id,visible);
    if(linkVisual&&original.editorArea){
      target.editorArea=linkedArea(beforeHit,visible,original.editorArea);
    }else if(linkVisual&&siteSource&&BOOK_OBJECT_IDS.includes(id)){
      const cover=bookStageArea(presentation.objects[id].closedBook);
      const changedCover=linkedArea(beforeHit,visible,cover);
      Object.assign(nextPresentation.objects[id].closedBook,
        bookPlacementFromArea(presentation.objects[id].closedBook,changedCover));
    }else if(linkVisual&&siteSource&&PHYSICAL_DEVICE_IDS.includes(id)){
      const shown=deviceVisibleBox(presentation,id,roomObjects);
      const changed=linkedArea(beforeHit,visible,shown);
      nextPresentation.objects[id].roomPlacement=devicePlacementFromVisibleBox(
        presentation,id,changed,roomObjects);
      target.hitArea=deviceNativeHit(nextPresentation,id,visible);
    }else if(linkVisual&&siteSource&&id==='stone-specimen'){
      const shown=stoneVisibleArea(original.pose);
      const changed=linkedArea(beforeHit,visible,shown);
      moveVisual(nextScene,id,stonePoseFromVisibleArea(original.pose,changed),false);
      target.hitArea=deviceNativeHit(presentation,id,visible);
    }else if(linkVisual&&editableVisual(original)&&!PHYSICAL_DEVICE_IDS.includes(id)){
      const pose=linkedArea(beforeHit,visible,original.pose);
      moveVisual(nextScene,id,pose,false);
      target.hitArea=deviceNativeHit(presentation,id,visible);
    }
    validateScene(nextScene);validateScenePresentation(nextPresentation);
    recordHistory(scene,key);scene=nextScene;presentation=nextPresentation;
    draw();changed();status('Tıklama alanı güncellendi; nesne alanı '+(linkVisual?'bağlıysa birlikte':'bağımsız')+'.');
    return true;
  }catch(e){error(e);draw();return false;}
}
function mutate(action,key=null,assetsBefore=null){
  if(!scene)return false;
  try{
    const next=structuredClone(scene);
    action(next);
    validateScene(next);
    recordHistory(scene,key,assetsBefore??currentAssetRefs());
    scene=next;
    draw();
    pruneArtworkHistory();
    status(embedded?'Değişiklik yapıldı.':'Değişiklik uygulandı. JSON dışa aktararak kaydedin.');
    changed();
    return true;
  }catch(e){error(e);draw();return false;}
}

// Studio V3: hierarchical view derived from canonical records, never saved into the scene JSON.
const treeExpanded=new Map();
let inspectorTab='effect';
function setInspectorTab(tab){
  if(!$('#scene-inspector-tabs')&&!root.querySelector('[data-inspector-tab]'))return;
  inspectorTab=tab;
  for(const button of root.querySelectorAll('[data-inspector-tab]')){
    const active=button.dataset.inspectorTab===tab;
    button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
    if(button.dataset.inspectorTab==='focus')button.hidden=Boolean(activeControl)||!focusTargets.has(objectId);
    if(button.dataset.inspectorTab==='control')button.hidden=!switchLayout();
  }
  for(const page of root.querySelectorAll('[data-inspector-page]'))page.hidden=page.dataset.inspectorPage!==tab;
  const name=$('#selected-object-name');
  if(name)name.textContent=tab==='background'?(siteSource?'Oda arka planı':'Sahne arka planı')
    :tab==='control'?'Dil anahtarı':object()?.name??'Bir nesne seçin';
  if($('#open-background'))$('#open-background').setAttribute('aria-pressed',String(tab==='background'));
  if(tab==='background')renderBackgroundInspector();
  renderViewportToolbar();
}
function groupFor(item){
  return item.group?.trim()||'Nesneler';
}
function renderTreeLists(){
  const host=$('#object-list'),term=$('#object-search').value.toLocaleLowerCase('tr').trim();
  const groups=new Map();
  for(const item of scene.objects){
    const effects=scene.effects.filter(e=>e.target.objectId===item.id);
    if(objectFilter==='effects'&&!effects.length)continue;
    if(term&&!item.name.toLocaleLowerCase('tr').includes(term)&&!effects.some(e=>objectEffectRegistry[e.type]?.label.toLocaleLowerCase('tr').includes(term)))continue;
    const group=groupFor(item);
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push({item,effects});
  }
  const order=[...groups.keys()].sort((a,b)=>a==='Nesneler'?-1:b==='Nesneler'?1:a.localeCompare(b,'tr'));
  const children=[];
  for(const name of order){
    if(!groups.has(name))continue;
    const entries=groups.get(name),group=el('details',{class:'scene-tree-group','data-tree-group':name});
    group.open=term?true:(treeExpanded.get(name)??true);
    group.addEventListener('toggle',()=>{if(group.isConnected&&!term)treeExpanded.set(name,group.open);});
    group.append(el('summary',{},el('span',{text:name}),el('span',{class:'scene-count',text:String(entries.length)})));
    for(const {item,effects} of entries){
      const groupNode=el('div',{class:'scene-tree-object'+(item.id===objectId?' is-current':'')
        +(item.visible===false?' is-site-hidden':hiddenInRoom(item.id)?' is-preview-hidden':'')
        +(isDragLocked(item.id)?' is-drag-locked':'')});
      const active=effects.filter(e=>e.enabled).length;
      const row=el('div',{class:'scene-tree-object-head','data-tree-object':item.id},
        el('button',{type:'button',id:'object-select-'+item.id,class:'scene-tree-select',text:item.name,'aria-current':String(item.id===objectId),onclick:()=>{selectObject(item.id);setInspectorTab(focusTargets.has(item.id)?'focus':'visual');}}),
        el('button',{type:'button',class:'scene-tree-eye',id:(siteSource?'site-eye-':'preview-eye-')+item.id,
          'aria-label':item.name+(siteSource
            ?(item.visible===false?' · sitede göster':' · sitede gizle')
            :(hiddenInRoom(item.id)?' · yalnız önizlemede göster':' · yalnız önizlemede gizle')),
          title:siteSource?'Kalıcı site görünürlüğü · Kaydet ve Canlı yayın gerekir':'Yalnız çalışma tuvalinde görünürlük',
          'aria-pressed':String(siteSource?item.visible!==false:!hiddenInRoom(item.id)),
          text:(siteSource?item.visible===false:hiddenInRoom(item.id))?'◌':'◉',
          onclick:event=>{event.stopPropagation();togglePublishedObject(item.id);}}),
        el('span',{class:'scene-tree-meta',text:effects.length?active+'/'+effects.length:'—'}));
      groupNode.append(row);
      if(effects.length){
        const children=el('div',{class:'scene-tree-effects'});
        for(const eff of effects){
          const entry=el('div',{class:'scene-tree-effect'+(eff.id===effectId?' is-current':'')+'','data-tree-effect':eff.id},
            el('button',{type:'button',class:'scene-tree-effect-select',text:'✦ '+objectEffectRegistry[eff.type].label,onclick:()=>{selectEffect(eff.id);setInspectorTab('effect');}}),
            el('input',{type:'checkbox',checked:eff.enabled,'aria-label':objectEffectRegistry[eff.type].label+' etkin',onchange:e=>mutate(s=>{s.effects.find(entry=>entry.id===eff.id).enabled=e.target.checked;})}));
          children.append(entry);
        }
        groupNode.append(children);
      }
      group.append(groupNode);
    }
    children.push(group);
  }
  if(switchLayout()&&objectFilter==='all'&&(!term||'dil anahtarı arayüz kontrolü language switch'.includes(term))){
    const details=el('details',{class:'scene-tree-group','data-tree-group':'Sahne kontrolleri'});
    details.open=term?true:(treeExpanded.get('Sahne kontrolleri')??true);
    details.addEventListener('toggle',()=>{if(details.isConnected&&!term)treeExpanded.set('Sahne kontrolleri',details.open);});
    const row=el('div',{class:'scene-tree-control'+(activeControl?' is-current':'')},
      el('button',{type:'button',id:'scene-control-select-languageSwitch',class:'scene-tree-select',
        text:'Dil anahtarı','aria-current':String(Boolean(activeControl)),onclick:()=>{
          activeControl='languageSwitch';setInspectorTab('control');draw();
        }}),
      el('span',{class:'scene-tree-meta',text:'TR / EN'}));
    details.append(el('summary',{},el('span',{text:'Sahne kontrolleri'}),el('span',{class:'scene-count',text:'1'})),row);
    children.push(details);
  }
  host.replaceChildren(...(children.length?children:[el('p',{class:'scene-empty',text:'Eşleşen nesne bulunamadı.'})]));
  // Focus controls only exist for supported room objects. Keep the user's selected page when possible.
  if(inspectorTab==='focus'&&!focusTargets.has(objectId))inspectorTab='visual';
  if(inspectorTab==='control'&&!switchLayout())inspectorTab='visual';
  setInspectorTab(inspectorTab);
}
function renderLists(){
  if(!scene)return;
  $('#object-count').textContent=String(scene.objects.length);
  const rows=scene.objects.filter(item=>objectFilter==='all'||scene.effects.some(entry=>entry.target.objectId===item.id)).map(item=>{
    const effects=scene.effects.filter(entry=>entry.target.objectId===item.id),enabled=effects.filter(entry=>entry.enabled).length;
    const state=effects.length?`${effects.length} efekt · ${enabled?`${enabled} açık`:'kapalı'}`:'Efekt yok';
    return el('div',{class:`scene-list-row ${item.id===objectId?'selected':''}`},
      el('button',{type:'button',id:`object-select-${item.id}`,class:'scene-row-select','aria-pressed':String(item.id===objectId),onclick:()=>selectObject(item.id)},
        el('span',{text:item.name}),el('span',{class:'scene-row-meta',text:`${state}${item.visible?'':' · gizli'}`})));
  });
  $('#object-list').replaceChildren(...(rows.length?rows:[el('p',{class:'scene-empty',text:'Filtreye uygun nesne yok.'})]));
  const effects=effectsForObject();
  if($('#effect-count'))$('#effect-count').textContent=String(effects.length);
  $('#selected-object-name').textContent=object()?.name??'Bir nesne seçin';
  const effectRows=effects.map(item=>el('div',{class:`scene-list-row ${item.id===effectId?'selected':''}`},
    button(objectEffectRegistry[item.type].label,()=>selectEffect(item.id),{id:`effect-select-${item.id}`,class:'scene-row-select','aria-pressed':String(item.id===effectId)}),
    el('label',{class:'scene-row-check',title:`${objectEffectRegistry[item.type].label} etkin`},
      el('input',{type:'checkbox',id:`effect-list-enabled-${item.id}`,checked:item.enabled,'aria-label':`${objectEffectRegistry[item.type].label} etkin`,onchange:event=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).enabled=event.target.checked;})}))
  ));
  $('#effect-list').replaceChildren(...(effectRows.length?effectRows:[el('p',{class:'scene-empty',text:siteSource?'Bu nesneye bağlı site efekti yok.':'Bu nesnede efekt yok; desteklenen bir tür ekleyin.'})]));
  $('#add-effect-controls').hidden=siteSource&&object()?.kind!=='artwork';
  const permitted=Object.entries(objectEffectRegistry).filter(([,info])=>
    info.output!=='motion'||(object()?.motionLayers?.length??0)>0);
  const typeControl=$('#add-effect-type'),currentType=typeControl.value;
  typeControl.replaceChildren(...permitted.map(([type,info])=>
    el('option',{value:type,text:info.label,selected:type===currentType})));
  $('#add-effect').disabled=!object()?.anchors.length;
  $('#source-note').hidden=true;
  $('#site-effects-note').hidden=true;
  const badge=root.querySelector('.scene-local-badge');if(badge)badge.textContent=siteSource?'Site kaynağı':'Yerel';
  if($('#object-search'))renderTreeLists();
}
function moveVisual(sceneCopy,id,nextPose,linked=linkVisual){
  const target=sceneCopy.objects.find(o=>o.id===id);
  if(!target||!editableVisual(target))throw Error('Bu nesnede bağımsız görsel yerleşimi yok.');
  const before={...target.pose};
  const pose={...before,...nextPose};
  pose.x=round(clamp(pose.x,0,1-pose.width));
  pose.y=round(clamp(pose.y,0,1-pose.height));
  if(linked&&target.hitArea){
    const hit=target.hitArea,ratioX=pose.width/before.width,ratioY=pose.height/before.height;
    const width=round(hit.width*ratioX),height=round(hit.height*ratioY);
    hit.x=round(clamp(pose.x+(hit.x-before.x)*ratioX,0,1-width));
    hit.y=round(clamp(pose.y+(hit.y-before.y)*ratioY,0,1-height));
    hit.width=width;hit.height=height;
  }
  if(!linked){
    for(const fx of sceneCopy.effects.filter(e=>e.target.objectId===id)){
      const point=effectScenePoint(target,fx);
      const a=target.anchors.find(entry=>entry.id===fx.target.anchorId);
      fx.target.offset.x=round((point.x-pose.x)/pose.width-a.x);
      fx.target.offset.y=round((point.y-pose.y)/pose.height-a.y);
    }
  }
  target.pose=pose;
}
function renderVisualInspector(){
  const root=$('#visual-placement-settings'),host=$('#visual-inspector'),item=object();
  const isBook=Boolean(siteSource&&item&&BOOK_OBJECT_IDS.includes(item.id));
  const isDevice=Boolean(siteSource&&item&&PHYSICAL_DEVICE_IDS.includes(item.id));
  root.hidden=!(editableVisual(item)||isBook||isDevice);host.replaceChildren();
  if(item)root.hidden=false;
  if(root.hidden)return;
  host.append(checkField('Nesne alanını görselden bağımsız düzenle',Boolean(item.editorArea),
    enabled=>{
      if(isDragLocked(item.id)){status('Önce sürükleme kilidini açın.',true);return;}
      const initial=visualAreaFor(item);
      const previousLink=linkVisual;
      if(enabled)linkVisual=false;
      const done=mutate(next=>{
        const target=next.objects.find(entry=>entry.id===item.id);
        if(enabled)target.editorArea=structuredClone(initial);
        else delete target.editorArea;
      },'editor-area:'+item.id+':toggle');
      if(!done)linkVisual=previousLink;
      if(done)setInspectorTab('visual');
    },{id:'editor-area-independent',
       title:'Görsel, hareket katmanları ve efektler aynı kalır; sadece Studio seçim çerçevesi taşınır ve boyutlanır.'}));
  if(item.editorArea){
    host.append(el('p',{class:'scene-visual-tip',text:
      'Bağımsız seçim alanı · Köşelerden veya aşağıdaki alanlardan düzenlenir. Kaynak resim, efektler ve odak görünümü aynı kalır.'}));
    const area=item.editorArea;
    for(const [key,label] of [['x','Sol X (%)'],['y','Üst Y (%)'],
      ['width','Seçim genişliği (%)'],['height','Seçim yüksekliği (%)']])
      host.append(numberInput(label,round(area[key]*100),value=>
        mutateEditorArea(item.id,{...area,[key]:round(value/100)},
          'editor-area:'+item.id+':'+key),
        {id:'editor-area-'+key,min:key==='width'||key==='height'?.1:0,max:100,step:.1}));
    host.append(el('label',{class:'scene-visual-check'},
      el('input',{type:'checkbox',id:'visual-linked',checked:linkVisual,
        onchange:event=>{linkVisual=event.target.checked;}}),
      el('span',{text:'Seçim alanı değişince tıklama alanı da taşınsın'})));
    addVisualSyncAction(host,item);
    return;
  }
  if(isBook){
    host.append(el('p',{class:'scene-visual-tip',text:
      'Varsayılan alan kitaba bağlıdır. Çerçeveyi resmi değiştirmeden daraltmak için üstteki bağımsız alan seçeneğini açın.'}));
    const area=selectedBookArea(item.id);
    host.append(el('label',{class:'scene-visual-check'},
      el('input',{type:'checkbox',id:'visual-linked',checked:linkVisual,
        onchange:event=>{linkVisual=event.target.checked;}}),
      el('span',{text:'Nesne ve tıklama alanını birlikte düzenle'})));
    addVisualSyncAction(host,item);
    for(const [key,label] of [['x','Sol X (%)'],['y','Üst Y (%)'],['width','Genişlik (%)'],['height','Yükseklik (%)']]){
      host.append(numberInput(label,round(area[key]*100),value=>{
        const box={...area,[key]:round(value/100)};
        mutateBookArea(item.id,box,'book:'+item.id+':area:'+key);
      },{id:'book-area-'+key,min:key==='width'||key==='height'?.1:0,max:100,step:.1}));
    }
    host.append(el('p',{class:'scene-visual-tip',text:'Görsel modunda kitabı sürükleyin, köşelerinden boyutlandırın. Alan modunda tıklama sınırını ayrı düzenleyebilirsiniz.'}));
    return;
  }
  if(isDevice){
    const area=selectedDeviceArea(item.id),p=roomDevicePlacement(presentation,item.id);
    host.append(el('label',{class:'scene-visual-check'},
      el('input',{type:'checkbox',id:'visual-linked',checked:linkVisual,
        onchange:event=>{linkVisual=event.target.checked;}}),
      el('span',{text:'Nesne ve tıklama alanını birlikte düzenle'})));
    addVisualSyncAction(host,item);
    for(const [key,label] of [['x','Sol X (%)'],['y','Üst Y (%)']]){
      host.append(numberInput(label,round(area[key]*100),value=>mutateDeviceArea(item.id,{
        ...area,[key]:round(value/100)},'device:'+item.id+':'+key),
        {id:'device-area-'+key,min:0,max:100,step:.1}));
    }
    host.append(numberInput('Nesne ölçeği (%)',round(p.scale*100),value=>{
      const s=value/100,present=deviceVisibleFoundation(item.id,roomObjects.get(item.id).foundation),
        w=present.width*s,h=present.height*s,
        center={x:area.x+area.width/2,y:area.y+area.height/2};
      mutateDeviceArea(item.id,{x:center.x-w/2,y:center.y-h/2,width:w,height:h},'device:'+item.id+':scale');
    },{id:'device-area-scale',min:55,max:175,step:1}));
    host.append(el('p',{class:'scene-visual-tip',text:item.id==='vefk-stand'
      ?'Çizim tahtasında nesne çerçevesi, kaynak görselin şeffaf alt boşluğu hariç gerçek gövdeyi izler. Köşelerden ölçeklenir; en-boy oranı korunur.'
      :'Görsel modunda cihazı sürükleyip köşeden ölçekleyin. En-boy oranı korunur.'}));
    return;
  }
  if(siteSource&&item.id==='stone-specimen'){
    const area=stoneVisibleArea(item.pose);
    const update=(fields,key)=>mutate(s=>moveVisual(s,item.id,
      stonePoseFromVisibleArea(item.pose,{...area,...fields})),key);
    for(const [key,label] of [['x','Sol X (%)'],['y','Üst Y (%)'],
      ['width','Görünür genişlik (%)'],['height','Görünür yükseklik (%)']]){
      host.append(numberInput(label,round(area[key]*100),value=>
        update({[key]:round(value/100)},'visual:stone-specimen:visible:'+key),
        {id:'stone-visible-'+key,min:key==='width'||key==='height'?.1:0,max:100,step:.1}));
    }
    host.append(el('label',{class:'scene-visual-check'},
      el('input',{type:'checkbox',id:'visual-linked',checked:linkVisual,
        onchange:event=>{linkVisual=event.target.checked;}}),
      el('span',{text:'Nesne ve tıklama alanını birlikte düzenle'})));
    addVisualSyncAction(host,item);
    host.append(el('p',{class:'scene-visual-tip',text:
      'Taş ve bakır plakanın gerçek görünen sınırını düzenlersiniz. Genişlik ve yükseklik birbirinden bağımsızdır; eski uzun kaynak tuvalinin oranı kilitlenmez.'}));
    return;
  }
  const base=visualBase(item);
  const adjust=(fields,key)=>mutate(s=>moveVisual(s,item.id,fields),key);
  host.title='Taşı modunda sürükleyin. Ok tuşları: %0,1; Shift+ok: %1.';
  for(const [key,label] of [['x','Sol X (%)'],['y','Üst Y (%)']]){
    host.append(numberInput(label,round(item.pose[key]*100),value=>adjust({[key]:round(value/100)},'visual:'+item.id+':'+key),
      {id:'visual-'+key,min:0,max:100,step:.1,'data-testid':'visual-'+key}));
  }
  const scale=round(item.pose.width/base.width*100);
  host.append(numberInput('Görsel ölçeği (%)',scale,value=>{
    const factor=clamp(value,30,250)/100,width=round(base.width*factor),height=round(base.height*factor);
    const cx=item.pose.x+item.pose.width/2,cy=item.pose.y+item.pose.height/2;
    adjust({width,height,x:round(cx-width/2),y:round(cy-height/2)},'visual:'+item.id+':scale');
  },{id:'visual-scale',min:30,max:250,step:1,'data-testid':'visual-scale'}));
  if(item.kind==='artwork'){
    host.append(numberInput('Dönüş (°)',item.pose.rotation,
      value=>adjust({rotation:value},'visual:'+item.id+':rotation'),
      {id:'visual-rotation',min:-360,max:360,step:1}));
    host.append(numberInput('Katman derinliği',item.pose.depth,
      value=>adjust({depth:value},'visual:'+item.id+':depth'),
      {id:'visual-depth',min:-100,max:100,step:1}));
    for(const [key,label] of [['width','Genişlik (%)'],['height','Yükseklik (%)']])
      host.append(numberInput(label,round(item.pose[key]*100),value=>{
        adjust({[key]:round(value/100)},'visual:'+item.id+':'+key);
      },{id:'visual-'+key,min:.1,max:100,step:.1}));
  }
  host.append(el('label',{class:'scene-visual-check'},
    el('input',{type:'checkbox',id:'visual-linked',checked:linkVisual,
      onchange:event=>{linkVisual=event.target.checked;}}),
    el('span',{text:'Efekt ve tıklama alanını birlikte taşı'})));
  addVisualSyncAction(host,item);
  host.append(el('div',{class:'scene-visual-actions'},
    button('−0,1% Y',()=>adjust({y:round(item.pose.y-.001)},'visual:'+item.id+':y'),{id:'visual-up'}),
    button('+0,1% Y',()=>adjust({y:round(item.pose.y+.001)},'visual:'+item.id+':y'),{id:'visual-down'})));
  host.append(button('Yerleşimi sıfırla',()=>adjust({...base},'visual:'+item.id+':reset'),{id:'visual-reset'}));
}
function renderControlInspector(){
  const host=$('#scene-control-inspector');if(!host)return;
  host.replaceChildren();
  const layout=switchLayout();
  if(!layout||activeControl!=='languageSwitch')return;
  const view=layout[controlDevice],defaults=defaultLanguageSwitchLayout()[controlDevice];
  const set=(key,value)=>mutatePresentation(next=>{
    next.controls.languageSwitch[controlDevice][key]=value;
  },'control:languageSwitch:'+controlDevice+':'+key);
  if(id!=='camera')host.append(field('Cihaz görünümü',el('select',{
    id:'language-device','aria-label':'Dil anahtarı cihaz görünümü',
    onchange:event=>{
      applyScreenProfile(event.target.value==='mobile'?'390x844':'1366x768');
    }},...['desktop','mobile'].map(device=>el('option',{
      value:device,text:device==='desktop'?'Masaüstü':'Mobil',
      selected:controlDevice===device,
    })))));
  for(const [key,label,min,max,step] of [
    ['x','Sol konum X (%)',5,85,.1],
    [controlDevice==='mobile'?'bottom':'y',
      controlDevice==='mobile'?'Alt kenar mesafesi (px)':'Üst konum Y (%)',
      controlDevice==='mobile'?22:60,controlDevice==='mobile'?90:96,.1],
    ['plateScale','Plaka ve anahtar ölçeği (%)',45,225,1],
    ['skew','Bakır plaka perspektif eğimi (°)',-55,15,1],
    ['hitWidth','Tıklama alanı genişliği (%)',100,170,1],
    ['hitHeight','Tıklama alanı yüksekliği (%)',100,170,1],
  ]){
    const ratio=['plateScale','hitWidth','hitHeight'].includes(key);
    host.append(numberInput(label,ratio?round(view[key]*100):view[key],
      value=>set(key,ratio?round(value/100):value),
      {id:'language-'+key,min,max,step,'data-testid':'language-'+key}));
  }
  host.append(el('div',{class:'scene-control-quick-actions'},
    button('TR',()=>{controlLanguage='tr';renderControlStage();},{
      id:'language-preview-tr','aria-pressed':String(controlLanguage==='tr')}),
    button('EN',()=>{controlLanguage='en';renderControlStage();},{
      id:'language-preview-en','aria-pressed':String(controlLanguage==='en')})
  ));
  host.append(button('Cihaz yerleşimini sıfırla',()=>mutatePresentation(next=>{
    next.controls.languageSwitch[controlDevice]=structuredClone(defaults);
  },'control:languageSwitch:'+controlDevice+':reset'),{id:'language-reset'}));

}
function renderObjectFamilyInspector(){
  renderFamilyPanel({
    parent:$('#scene-family-settings'),host:$('#scene-family-inspector'),
    report:siteSource&&scene?objectFamilyReport(scene,objectVisualSources):null,
    objectId
  });
}
function renderPresentationInspector(){
  const item=object(),parent=$('#focus-presentation-settings'),host=$('#focus-presentation-inspector');
  parent.hidden=!(siteSource&&presentation&&FOCUS_OBJECT_IDS.includes(item?.id));
  // Re-rendering a control value must not collapse the currently edited group.
  const expanded=new Map(host.dataset.activeObject===item?.id
    ?[...host.querySelectorAll('details[data-panel-key]')].map(node=>[node.dataset.panelKey,node.open])
    :[]);
  host.dataset.activeObject=item?.id??'';
  host.replaceChildren();
  if(parent.hidden)return;
  const details=(key,label,open=true)=>el('details',{
    class:'scene-book-controls','data-panel-key':key,
    open:expanded.has(key)?expanded.get(key):open,
  },el('summary',{text:label}));
  const id=item.id,profile=presentation.objects[id],view=profile[presentationDevice];
  const set=(key,value,device=null)=>mutatePresentation(data=>{
    if(device)data.objects[id][device][key]=value;
    else data.objects[id][key]=value;
  },'presentation:'+id+':'+(device??'time')+':'+key);
  host.append(checkField('Sitede oda görünümünde göster',profile.roomVisible!==false,
    checked=>{previewHiddenObjects.delete(id);previewShownObjects.delete(id);
      mutatePresentation(next=>{next.objects[id].roomVisible=checked;},
        'presentation:'+id+':roomVisible');},
    {id:'presentation-roomVisible'}));
  if(PHYSICAL_DEVICE_IDS.includes(id)){
    const room=roomDevicePlacement(presentation,id);
    const group=details('device-room','Oda üzerinde konum ve boyut',true);
    group.append(el('p',{class:'scene-help',text:'Görsel Taşı açıkken odadaki cihazı sürükleyebilirsin. Bu yerleşim masaüstü ve mobil oda sahnesinde ortaktır; yakın görünüm değişmez.'}));
    for(const [key,label,min,max,step,percent] of [
      ['x','Oda X merkezi (%)',5,96,.1,true],
      ['y','Oda Y merkezi (%)',4,96,.1,true],
      ['scale','Cihaz ölçeği (%)',55,175,1,true],
    ])group.append(numberInput(label,percent?round(room[key]*100):room[key],
      value=>mutatePresentation(next=>{
        next.objects[id].roomPlacement??=defaultRoomDevicePlacement(id);
        next.objects[id].roomPlacement[key]=percent?round(value/100):value;
      },'roomPlacement:'+id+':'+key),
      {id:'device-room-'+key,min,max,step}));
    group.append(button('Oda yerleşimini sıfırla',()=>mutatePresentation(next=>{
      delete next.objects[id].roomPlacement;
    },'roomPlacement:'+id+':reset'),{id:'device-room-reset'}));
    host.append(group);
  }
  if(id!=='camera')host.append(field('Cihaz görünümü',el('select',{
    id:'presentation-device','aria-label':'Sunum cihaz görünümü',
    onchange:event=>{presentationDevice=event.target.value;renderPresentationInspector();}
  },...[['desktop','Masaüstü'],['mobile','Mobil']].map(([value,label])=>
    el('option',{value,text:label,selected:value===presentationDevice})))));
  const transitions=details('focus-transitions','Geçiş süreleri');
  for(const [key,label] of [
    ['focusMs','Yaklaşma süresi (ms)'],['returnMs','Odaya dönüş (ms)'],
    ...(id==='camera'?[]:[['detailMs',id==='vefk-stand'?'Katalog geçişi (ms)':'Kapak açılışı (ms)']])
  ])transitions.append(numberInput(label,profile[key],value=>set(key,value),
    {id:'presentation-'+key,min:key==='detailMs'?100:300,max:key==='detailMs'?2000:1800,step:20}));
  host.append(transitions);
  const framing=details('focus-framing','Kadraj ve yakınlık');
  for(const [key,label,min,max] of [
    ['roomZoom','Oda yakınlığı (%)',75,160],['nearZoom','Nesne yakınlığı (%)',70,140]
  ])framing.append(numberInput(label,round(view[key]*100),value=>set(key,round(value/100),presentationDevice),
    {id:'presentation-'+key,min,max,step:1}));
  for(const [key,label] of [
    ['roomShiftX','Oda kaydırma X (%)'],['roomShiftY','Oda kaydırma Y (%)'],
    ['nearShiftX','Nesne kaydırma X (%)'],['nearShiftY','Nesne kaydırma Y (%)']
  ])framing.append(numberInput(label,view[key],value=>set(key,round(value),presentationDevice),
    {id:'presentation-'+key,min:-15,max:15,step:.1}));
  if(id!=='camera')host.append(framing);
  if(BOOK_OBJECT_IDS.includes(id)){
    const book=profile.book,device=presentationDevice;
    const editBook=(key,value,child=null)=>mutatePresentation(data=>{
      const target=data.objects[id].book;
      if(child)target[child][key]=value;
      else target[key]=value;
    },'book:'+id+':'+(child??'paper')+':'+key);
    const physical=details('book-cover','Kapak ve sayfalar');
    for(const [key,label,min,max,step] of [
      ['turnMs','Sayfa çevirme (ms)',300,1600,20],
      ['thickness','Grabfold yaprak kalınlığı',10,50,1],
      ['pageRatio','Masaüstü sayfa oranı (%)',70,93,1],
      ['mobilePageRatio','Mobil sayfa oranı (%)',50,68,1],
      ['coverBrightness','Deri kapak parlaklığı (%)',52,105,1],
      ['depthDesktop','Masaüstü kapak derinliği (px)',32,72,1],
      ['depthMobile','Mobil kapak derinliği (px)',14,30,1],
    ]){
      const ratio=key.includes('Ratio')||key==='coverBrightness';
      physical.append(numberInput(label,ratio?round(book[key]*100):book[key],
        value=>editBook(key,ratio?round(value/100):value),{
          id:'book-'+key,min,max,step,
        }));
    }
    host.append(physical);
    const placement=details('book-desk','Kapalı kitabın masa yerleşimi');
    placement.append(el('p',{class:'scene-visual-tip',text:'Oda görünümünde konum, açı ve yatıklık. Taşı modu ile kapalı kitabı doğrudan sürükleyebilirsiniz.'}));
    const current=profile.closedBook??defaultClosedBookPlacement(id);
    for(const [key,label,min,max,step,percent] of [
      ['x','Masa X (%)',8,92,.1,true],['y','Masa Y (%)',18,95,.1,true],
      ['width','Genişlik (%)',10,50,.1,true],['angle','Dönüş açısı (°)',-30,30,.5,false],
      ['surfaceScaleY','Yüzey yatıklığı (%)',70,125,1,true],
    ])placement.append(numberInput(label,percent?round((current?.[key]??0)*100):current?.[key],
      value=>mutatePresentation(next=>{
        next.objects[id].closedBook??=defaultClosedBookPlacement(id);
        next.objects[id].closedBook[key]=percent?round(value/100):value;
      },'book:'+id+':desk:'+key),{id:'book-desk-'+key,min,max,step}));
    host.append(placement);
    const reading=details('book-reading','Okuma alanı · '+(device==='desktop'?'Masaüstü':'Mobil'));
    for(const [axis,label,min,max] of [
      ['X','Yatay iç boşluk (%)',5,13],
      ['Y','Dikey iç boşluk (%)',device==='mobile'?5:4,device==='mobile'?12:11]
    ]){
      const key='readingPad'+axis+(device==='desktop'?'Desktop':'Mobile');
      reading.append(numberInput(label,book[key],value=>editBook(key,round(value)),{
        id:'book-'+key,min,max,step:.5,
      }));
    }
    host.append(reading);
    const adornment=details('book-adornment',id==='research-journal'?'Yeşil/kırmızı ayraçlar':'Deri kenar indeksleri');
    if(id==='research-journal'){
      const key=device==='desktop'?'Desktop':'Mobile';
      for(const [name,label,min,max,step] of [
        ['offset'+key,'Yatay konum farkı (px)',-20,20,1],
        ['width'+key,'Kumaş genişliği (px)',device==='desktop'?42:35,device==='desktop'?60:48,1],
      ])adornment.append(numberInput(label,book.ribbon[name],value=>editBook(name,value,'ribbon'),{
        id:'book-ribbon-'+name,min,max,step,
      }));
    }else{
      const key=device==='desktop'?'Desktop':'Mobile';
      for(const [name,label,min,max,step] of [
        ['top'+key,'Üstten yerleşim (%)',device==='desktop'?8:2,device==='desktop'?42:30,.5],
        ['gap'+key,'İndeks aralığı (px)',device==='desktop'?4:6,device==='desktop'?24:28,1],
      ])adornment.append(numberInput(label,book.indexes[name],value=>editBook(name,value,'indexes'),{
        id:'book-index-'+name,min,max,step,
      }));
    }
    host.append(adornment);
  }
  if(PHYSICAL_DEVICE_IDS.includes(id)){
    const device=presentationDevice,physical=profile.physical[device];
    const setPhysical=(key,value)=>mutatePresentation(data=>{
      data.objects[id].physical[device][key]=value;
    },'physical:'+id+':'+device+':'+key);
    const group=(name,settings,opened=false)=>{
      const section=details('physical-'+name,name,opened);
      for(const [key,label,min,max,step,percent] of settings){
        section.append(numberInput(label,percent?round(physical[key]*100):physical[key],
          value=>setPhysical(key,percent?round(value/100):value),
          {id:'physical-'+key,min,max,step}));
      }
      host.append(section);
    };
    if(id==='camera'){
      const section=details('projector-layout','Yansıtma perdesi ve ışık',true);
      const layout=projectorLayout(presentation);
      for(const [key,label,min,max,step] of [
        ['x','Perde sol X (%)',0,90,.1],['y','Perde üst Y (%)',0,92,.1],
        ['width','Perde genişliği (%)',10,100,.1],['height','Perde yüksekliği (%)',8,100,.1],
        ['beamOpacity','Işık huzmesi şiddeti (%)',0,100,1],
      ])section.append(numberInput(label,round(layout[key]*100),value=>mutatePresentation(data=>{
        data.objects.camera.projection={...projectorLayout(data),[key]:round(value/100)};
      },'projector:'+key),{id:'projector-'+key,min,max,step}));
      host.append(section);
    }else{
      group('Parşömen ve mürekkep',[
        ['paperX','Parşömen X (px)',-28,28,1,false],
        ['paperY','Parşömen Y (px)',-28,28,1,false],
        ['paperScale','Parşömen ölçeği (%)',92,108,1,true],
      ],true);
      group('Donanım yerleşimi',[
        ['inkwellX','Mürekkep kabı X (px)',-28,28,1,false],
        ['inkwellY','Mürekkep kabı Y (px)',-28,28,1,false],
        ['topRailX','Üst düğmeler X (px)',-22,22,1,false],
        ['topRailY','Üst düğmeler Y (px)',-18,18,1,false],
        ['rulerX','Zaman cetveli X (px)',-22,22,1,false],
        ['rulerY','Zaman cetveli Y (px)',-18,18,1,false],
      ]);
      group('Divit dinlenme konumu',[
        ['quillDockX','Divit ucu X (px)',-24,24,1,false],
        ['quillDockY','Divit ucu Y (px)',-24,24,1,false],
        ['quillRestAngle','Dinlenme açısı (°)',0,30,.5,false],
      ]);
      group('Katalog kapağı',[
        ['catalogX','Katalog X (px)',-24,24,1,false],
        ['catalogY','Katalog Y (px)',-24,24,1,false],
      ]);
    }
  }
  host.append(el('div',{class:'scene-visual-actions'},
    button(focusPreview?'2B önizlemeyi kapat':'2B oda yaklaşmasını göster',()=>{
      focusStage=focusPreview?'room':'approach';focusPreview=focusStage!=='room';draw();
    },{id:'presentation-preview',disabled:!focusTargets.has(id),'aria-pressed':String(focusPreview)})));
  host.append(el('div',{class:'scene-visual-actions'},
    button(id==='camera'?'Kamera geçiş ve cihaz ayarlarını sıfırla':'Bu nesneyi sıfırla',()=>mutatePresentation(s=>{
      const {projection,roomPlacement}=s.objects[id];
      s.objects[id]=structuredClone(defaultScenePresentation().objects[id]);
      if(PHYSICAL_DEVICE_IDS.includes(id)&&roomPlacement)s.objects[id].roomPlacement=roomPlacement;
      if(id==='camera'&&projection)s.objects[id].projection=projection;
    },'presentation:'+id+':reset'),{id:'presentation-reset'})));
}
function exportSelectedAsset(slot,data,suffix=''){
  if(!slot||!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(data??''))throw Error('Dışa aktarılabilir WebP kaynağı bulunamadı.');
  const basename=(slot.path.split('/').pop()??'nesne').replace(/\.webp$/,'');
  const link=el('a',{href:data,download:basename+suffix+'.webp'});
  root.append(link);link.click();link.remove();
  status('WebP kaynak görsel dışa aktarıldı.');
}
function imageOptimizationControls(path){
  const onUpdate=()=>inspectorTab==='background'?renderBackgroundInspector():renderSourceInspector();
  const group=el('section',{class:'scene-image-optimizer',id:'scene-image-optimizer'});
  const mode=el('select',{id:'scene-image-optimization-mode',
    'aria-label':'Görsel optimizasyon modu',
    onchange:event=>{imageOptimizationSettings.mode=event.target.value;onUpdate();}},
    ...Object.entries(SCENE_IMAGE_MODES).map(([value,item])=>
      el('option',{value,text:item.label,selected:imageOptimizationSettings.mode===value})));
  const maxEdge=el('select',{id:'scene-image-optimization-maxedge',
    'aria-label':'Görsel uzun kenarı üst sınırı',
    onchange:event=>{imageOptimizationSettings.maxEdge=Number(event.target.value);onUpdate();}},
    ...[0,1024,1536,2048,3072,4096].map(value=>
      el('option',{value:String(value),
        text:value===0?'Otomatik':value+' px',selected:imageOptimizationSettings.maxEdge===value})));
  const quality=el('select',{id:'scene-image-optimization-quality',
    'aria-label':'Görsel WebP kalite seviyesi',
    onchange:event=>{imageOptimizationSettings.quality=Number(event.target.value);onUpdate();}},
    ...[0,86,90,92,94,96,98].map(value=>
      el('option',{value:String(value),text:value===0?'Otomatik':'Q'+value,
        selected:imageOptimizationSettings.quality===value})));
  group.append(el('h4',{text:'Görsel uyarlama · yüklerken'}),field('Kalite profili',mode),
    field('En uzun kenar',maxEdge),field('WebP kalitesi',quality));
  const profile=sceneImageProfile(path,imageOptimizationSettings);
  group.append(el('p',{class:'scene-visual-tip scene-image-optimizer-hint',
    text:'Varsayılan: WebP Q'+profile.quality+' · '+profile.maxEdge
      +' px. Saydam kenarlar korunur; yeterli kazanç yoksa uygun WebP dosyası değiştirilmez.'}));
  if(latestImageReport?.path===path){
    group.append(el('p',{id:'scene-image-last-report',class:'scene-image-last-report',
      text:summarizeSceneImage(latestImageReport.report)}));
  }
  return group;
}
function renderSourceInspector(){
  const item=object(),parent=$('#visual-source-settings'),host=$('#visual-source-inspector');
  parent.hidden=!visualAssetSlots(item).length;
  host.replaceChildren();
  if(parent.hidden)return;
  const slots=visualAssetSlots(item),chosen=selectedVisualAsset(item);
  host.append(field('Kaynak katman',el('select',{id:'visual-source-slot',
    'aria-label':'Değiştirilecek görsel katmanı',
    onchange:event=>{assetChoices.set(item.id,event.target.value);renderSourceInspector();}},
    ...slots.map(entry=>el('option',{value:entry.path,text:entry.label,selected:entry.path===chosen.path})))));
  host.append(el('p',{class:'scene-visual-tip',text:chosen.path}));
  const source=replacementSource(chosen.path,chosen.image);
  if(source&&/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(source)){
    host.append(el('div',{class:'scene-source-preview'},
      el('img',{src:source,alt:chosen.label,decoding:'async',draggable:false})));
  }
  if(chosen.warning)host.append(el('p',{class:'scene-source-warning',text:chosen.warning}));
  host.append(imageOptimizationControls(chosen.path));
  if(['archive-chest','ceremonial-dagger'].includes(item.id))parent.title='Bu görselin efekt maskesi ayrıdır; yeni siluette maske de güncellenmelidir.';
  const modified=assetReplacements.has(chosen.path);
  host.dataset.modified=String(modified);
  host.append(el('div',{class:'scene-visual-actions'},
    button('Resim seç…',()=>$('#visual-source-file').click(),{id:'visual-source-import',title:'PNG, JPEG veya WebP içe aktar'}),
    button('Aktifi dışa aktar',()=>exportSelectedAsset(chosen,source,modified?'-taslak':''),{id:'visual-source-export',title:'Atölyede seçili WebP görselini dışa aktar'}),
    button('Orijinali dışa aktar',()=>exportSelectedAsset(chosen,chosen.image),{id:'visual-source-export-original',title:'Kaydedilmiş WebP görselini dışa aktar'}),
    button('Taslak değişimini kaldır',()=>{
      if(assetReplacements.has(chosen.path)){
        recordHistory(scene,'asset:'+chosen.path+':restore');
        assetReplacements.delete(chosen.path);
        changed();draw();pruneArtworkHistory();
        status('Kaynak değişikliği taslaktan kaldırıldı.');
      }
    },{id:'visual-source-restore',disabled:!modified})));
}
function renderLayerInspector(){
  const item=object(),panel=$('#visual-layers-settings'),host=$('#visual-layers-inspector');
  if(!panel||!host)return;
  panel.hidden=item?.kind!=='artwork';
  host.replaceChildren();
  if(panel.hidden)return;
  const layers=item.visual.layers??[];
  host.append(button('＋ Hareketli katman ekle',()=>$('#visual-layer-file').click(),
    {id:'add-visual-layer',title:'İkinci WebP görselini ayrı hareket/efekt katmanı olarak ekle',disabled:layers.length>=8}));
  for(const [index,layer] of layers.entries()){
    const entry=el('div',{class:'scene-layer-entry'});
    entry.append(el('div',{class:'scene-layer-heading'},
      el('strong',{text:layer.id}),
      ...[-1,1].map(delta=>button(delta===-1?'↑':'↓',()=>{
        mutate(s=>{
          const target=s.objects.find(o=>o.id===item.id),list=target.visual.layers;
          const other=index+delta;
          [list[index],list[other]]=[list[other],list[index]];
          target.motionLayers=list.map(l=>l.id);
        },'layer:'+item.id+':order');
      },{disabled:index+delta<0||index+delta>=layers.length,
         'aria-label':delta===-1?'Katmanı üste taşı':'Katmanı alta taşı',
         title:'Görsel katmanının çizim sırasını değiştir'})),
      button('Sil',()=>{
        const id=layer.id,path=layer.asset;
        const ok=mutate(s=>{
          const target=s.objects.find(o=>o.id===item.id);
          target.motionLayers=target.motionLayers.filter(v=>v!==id);
          target.visual.layers=target.visual.layers.filter(l=>l.id!==id);
          s.effects=s.effects.filter(e=>e.target.objectId!==item.id||e.target.layerId!==id);
          if(effectId&&!s.effects.some(e=>e.id===effectId))effectId=null;
        },'layer:'+item.id+':delete');
        if(!ok)return;
        // Keep deleted artwork in the temporary registry so Undo can restore
        // its pixels; snapshot() filters unreachable sources.
        if(assetChoices.get(item.id)===path)assetChoices.delete(item.id);
        draw();
      },{class:'scene-danger',title:'Katman ve ona bağlı hareket efektlerini kaldır'})));
    for(const [key,label] of [['x','Sol X'],['y','Üst Y'],['width','Genişlik'],['height','Yükseklik']]){
      entry.append(numberInput(label+' (%)',round(layer.box[key]*100),value=>{
        const ok=mutate(s=>{
          const target=s.objects.find(o=>o.id===item.id);
          target.visual.layers.find(l=>l.id===layer.id).box[key]=round(value/100);
        },'layer:'+item.id+':'+layer.id+':'+key);
        if(ok){
          const preview=previewObjects.get(item.id)?.layers.find(l=>l.id===layer.id);
          if(preview)preview.box[key]=round(value/100);
          draw();
        }
      },{min:key==='width'||key==='height'?.1:0,max:100,step:.1,
         'data-layer':layer.id,'data-field':key}));
    }
    host.append(entry);
  }
}
function renderAppearanceInspector(host){
  if(!siteSource||!presentation)return;
  if(roomDetails&&!assetReplacements.has(backgroundMeta.asset))
    renderAquariumInspector(host,presentation.aquarium,mutatePresentation);
  renderSceneAppearanceInspector(host,{
    appearance:presentation.appearance,mutatePresentation,round
  });
}
function renderBackgroundInspector(){
  const host=$('#scene-background-inspector');
  if(!host||inspectorTab!=='background')return;
  host.replaceChildren();
  if(!backgroundMeta){
    host.append(el('p',{class:'scene-empty',text:'Bu sahnede arka plan kaynağı bağlı değil.'}));
    return;
  }
  const {asset,aspect}=backgroundMeta;
  const photo=$('#scene-photo'),original=backgroundMeta;
  const source=replacementSource(asset,backgroundOriginal);
  const modified=assetReplacements.has(asset);
  const originalText=original.width+' × '+original.height;
  const currentText=photo.naturalWidth&&photo.naturalHeight
    ?photo.naturalWidth+' × '+photo.naturalHeight:originalText;
  host.append(el('div',{class:'scene-background-stats'},
    el('div',{class:'scene-background-stat'},'Orijinal kaynak',
      el('strong',{id:'background-original-dimensions',text:originalText+' px'})),
    el('div',{class:'scene-background-stat'},'Etkin görsel',
      el('strong',{id:'background-active-dimensions',text:currentText+' px'})),
    el('div',{class:'scene-background-stat'},'Oda kadrajı',
      el('strong',{id:'background-ratio',text:aspect+':1'})),
    el('div',{class:'scene-background-stat'},'Normal odada görünen',
      el('strong',{id:'background-visible-fraction',text:'%100'}))));
  host.append(el('div',{class:'scene-source-preview scene-background-source-preview'},
    el('img',{src:source,alt:'Odanın kırpılmamış kaynak görseli',draggable:false,decoding:'async'})));
  host.append(el('p',{class:'scene-background-source',text:asset+' · kaynak '+Math.round(original.bytes/1024)+' KB'}));
  host.append(imageOptimizationControls(asset));
  host.append(el('div',{class:'scene-background-controls'},
    button('Görsel seç',()=>$('#scene-background-file').click(),{
      id:'background-import',title:'Yeni resim 2:1 oranında olmalı.'}),
    button('Etkin görseli indir',()=>exportSelectedAsset({path:asset},source,modified?'-taslak':''),{
      id:'background-export',title:'Önizlemede kullanılan kırpılmamış WebP dosyası'})));
  host.append(el('div',{class:'scene-background-controls'},
    button('Orijinali indir',()=>exportSelectedAsset({path:asset},backgroundOriginal,'-orijinal'),
      {id:'background-original-export'}),
    button('Taslağı kaldır',()=>{
      if(!assetReplacements.has(asset))return;
      recordHistory(scene,'asset:'+asset+':restore');
      assetReplacements.delete(asset);
      syncBackgroundPhoto();draw();pruneArtworkHistory();changed();
      status('Oda arka planı orijinal kaynağa döndü.');
    },{id:'background-restore',disabled:!modified})));
  const assetGroup=el('details',{id:'scene-background-assets',class:'scene-background-assets'});
  assetGroup.open=backgroundAssetsExpanded;
  assetGroup.append(el('summary',{text:'Kaynak fotoğraf · '+originalText+' px',
    title:'Kaynak önizleme, görsel değiştirme ve indirme araçları'}),...host.childNodes);
  assetGroup.addEventListener('toggle',()=>{
    if(assetGroup.isConnected)backgroundAssetsExpanded=assetGroup.open;
  });
  host.replaceChildren();
  host.append(el('h3',{text:'Ekran ve kadraj'}));
  host.append(el('div',{class:'scene-screen-quick'},
    button('Fotoğraf',()=>{
      backgroundAssetsExpanded=true;assetGroup.open=true;
      assetGroup.scrollIntoView({block:'nearest'});
    },{id:'scene-screen-photo',title:'Orijinal ve etkin görseli aç'}),
    button('Dil anahtarı',()=>openLanguageInspector(),
      {id:'scene-screen-language',disabled:!switchLayout(),
        title:'TR/EN fiziksel anahtarın masaüstü ve mobil yerleşimi'}),
    button('Gerçek web',()=>void captureRealWeb(),
      {id:'scene-screen-real',disabled:!siteSource||!options.onCapture||
        !focusTargets.has(objectId)||Boolean(activeControl),
        title:'Seçili ana nesne için gerçek web görünümü'})));
  const screenOptions=SCENE_SCREEN_OPTIONS;
  host.append(field('Cihaz / çözünürlük',el('select',{id:'background-screen-preset',
    onchange:event=>{
      applyScreenProfile(event.target.value);
    }},...screenOptions.map(([key,name])=>el('option',{value:key,text:name,selected:screenPreset===key})))));
  if(screenPreset==='custom')host.append(el('div',{class:'scene-background-dimensions'},
    numberInput('Ekran genişliği',screenWidth,value=>{
      if(value<240||value>4096||!Number.isFinite(value))return;
      applyScreenProfile('custom',{width:Math.round(value)});
    },{id:'background-screen-width',min:240,max:4096,step:1}),
    numberInput('Ekran yüksekliği',screenHeight,value=>{
      if(value<240||value>4096||!Number.isFinite(value))return;
      applyScreenProfile('custom',{height:Math.round(value)});
    },{id:'background-screen-height',min:240,max:4096,step:1})));
  const geometry=screenPreviewGeometry();
  if(geometry){
    const fmt=value=>Number.isInteger(value)?String(value):value.toFixed(1);
    const g=geometry;
    host.append(el('div',{class:'scene-background-stats'},
      el('div',{class:'scene-background-stat'},'Ekranda oda',
        el('strong',{id:'background-room-geometry',text:fmt(g.room.width)+' × '+fmt(g.room.height)+' px'})),
      el('div',{class:'scene-background-stat'},'Görüntü dışındaki alan',
        el('strong',{id:'background-letterbox',text:g.empty.top>0
          ?'Üst/alt '+fmt(g.empty.top)+' px':g.empty.left>0
          ?'Sol/sağ '+fmt(g.empty.left)+' px':'Yok'})),
      el('div',{class:'scene-background-stat'},'Ekrana uyarlama ölçeği',
        el('strong',{id:'background-image-scale',text:screenPreset==='room'?'—'
          :Math.round(g.room.width/(photo.naturalWidth||original.width)*100)+'%'}))));
    const screenScale=Math.min(210/g.screen.width,130/g.screen.height);
    const screen=el('div',{class:'scene-screen-outline'});
    Object.assign(screen.style,{width:Math.max(1,g.screen.width*screenScale)+'px',
      height:Math.max(1,g.screen.height*screenScale)+'px'});
    const visible=el('div',{class:'scene-screen-image',
      title:'Fotoğraf: kaynak görselin %100’ü, kırpma yok'},
      el('img',{src:source,alt:'',draggable:false,decoding:'async'}));
    Object.assign(visible.style,{left:g.room.x*screenScale+'px',
      top:g.room.y*screenScale+'px',width:g.room.width*screenScale+'px',
      height:g.room.height*screenScale+'px'});
    screen.append(visible);
    host.append(el('div',{id:'scene-screen-figure',class:'scene-screen-figure',
      role:'img','aria-label':'Ekran kadrajı: oda resmi tamamı görünür, ekranın geri kalanı boş'},
      screen));
    const fill=screenPreviewProfile().screenFillFraction;
    const details=[
      ['Sol / sağ',''+fmt(g.empty.left)+' / '+fmt(g.empty.right)+' px'],
      ['Üst / alt',''+fmt(g.empty.top)+' / '+fmt(g.empty.bottom)+' px'],
      ['Kaynak görünürlüğü','%100 · kırpma yok'],
      ['Ekran doluluğu','%'+(fill*100).toFixed(1)],
    ];
    host.append(el('div',{class:'scene-screen-details'},
      ...details.map(([label,text])=>el('div',{},el('span',{text:label}),
        el('strong',{text})))));
  }
  host.append(el('p',{class:'scene-screen-figure-caption',text:
    'Kaynak fotoğrafın tamamı korunur. Koyu bölge ekranın boş kalan alanıdır; fotoğraf kırpılmaz. Yakın nesne görünümü ayrı bir önizlemedir.'}));
  host.append(assetGroup);
  renderAppearanceInspector(host);
}
function renderCropInspector(){
  const item=object(),parent=$('#visual-crop-settings'),host=$('#visual-crop-inspector');
  parent.hidden=!editableVisual(item)||!canCropVisual(item);host.replaceChildren();
  if(parent.hidden)return;
  const crop=item.crop??EMPTY_CROP;
  const update=(key,value)=>mutate(s=>{
    const target=s.objects.find(o=>o.id===item.id);
    target.crop={...EMPTY_CROP,...target.crop,[key]:value};
  },'crop:'+item.id+':'+key);
  parent.title='Görselin kenarlarını tahribatsız kırpın. Örtme sınırı sahne koordinatını izler.';
  for(const [key,label] of [['top','Üstten'],['right','Sağdan'],['bottom','Alttan'],['left','Soldan']]){
    host.append(numberInput(label+' (%)',Math.round(crop[key]*1000)/10,
      value=>update(key,round(value/100)),{id:'visual-crop-'+key,min:0,max:95,step:.5}));
  }
  host.append(checkField('Örtme sınırı (Y)',crop.cutoffY!==null,
    checked=>update('cutoffY',checked?round(Math.min(1,item.pose.y+item.pose.height)):null),{id:'visual-crop-cutoff-enabled',title:'Nesnenin bu sahne çizgisinin altında kalan kısmını gizler.'}));
  if(crop.cutoffY!==null)host.append(numberInput('Sahne Y (%)',
    round(crop.cutoffY*100),value=>update('cutoffY',round(value/100)),
    {id:'visual-crop-cutoff-y',min:0,max:100,step:.5,title:'Sahne yüksekliğinin yüzdesi.'}));
  host.append(button('Kırpmayı sıfırla',()=>mutate(s=>{
    delete s.objects.find(o=>o.id===item.id).crop;
  },'crop:'+item.id+':reset'),{id:'visual-crop-reset'}));
}
function renderVeilInspector(){
  const item=object(),host=$('#robe-veil-inspector'),parent=$('#robe-veil-settings');
  parent.hidden=!(siteSource&&item?.id==='ceremonial-robe');
  host.replaceChildren();
  if(parent.hidden)return;
  const settings=item.veil;
  host.append(el('label',{class:'scene-visual-check'},
    el('input',{type:'checkbox',id:'robe-veil-enabled',checked:settings.enabled,
      onchange:event=>mutate(s=>{s.objects.find(o=>o.id===item.id).veil.enabled=event.target.checked;})}),
    el('span',{text:'Tıklama ile görünmezlik etkin'})));
  for(const [key,label,min,max,step] of [
    ['transitionMs','Geçiş süresi (ms)',0,3000,50],
    ['residualOpacity','Kumaş izi (0–0,30)',0,.3,.005],
    ['distortionPx','Optik kırılma (piksel)',0,7,.1],
    ['edgeOpacity','Siluet kenarı (0–0,35)',0,.35,.01]
  ])host.append(numberInput(label,settings[key],
      value=>mutate(s=>{s.objects.find(o=>o.id===item.id).veil[key]=value;},'robe:veil:'+key),
      {id:'robe-veil-'+key,min,max,step}));
  host.append(button(previewRobeVeiled?'Görünür durumu dene':'Görünmezliği dene',
    ()=>{previewRobeVeiled=!previewRobeVeiled;draw();},
    {id:'robe-veil-preview'}));
  host.append(el('p',{class:'scene-visual-tip',text:'Önizleme durumu kayda girmez. Askı ve masa fotoğrafı sabit kalır.'}));
}
function duplicateArtwork(item){
  if(item?.kind!=='artwork')return false;
  const original=previewObjects.get(item.id);
  if(!original)throw Error('Kopyalanacak görsel bulunamadı.');
  const copy=structuredClone(item);
  copy.id='artwork-'+uid().replaceAll('-','').slice(0,12);
  copy.name=(item.name+' kopyası').slice(0,160);
  copy.pose.x=round(clamp(copy.pose.x+.025,0,1-copy.pose.width));
  copy.pose.y=round(clamp(copy.pose.y+.025,0,1-copy.pose.height));
  const beforeAssets=currentAssetRefs();
  const replicated={objectId:copy.id,asset:'/scene-assets/custom/'+copy.id+'.webp',layers:[]};
  for(const [originalPath,newPath] of [
    [item.visual.asset,replicated.asset],
    ...(item.visual.layers??[]).map(layer=>[layer.asset,'/scene-assets/custom/'+copy.id+'-'+layer.id+'.webp']),
  ]){
    const slot=[original,...original.layers].find(entry=>entry.asset===originalPath);
    const dataUrl=replacementSource(originalPath,slot?.image);
    if(!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(dataUrl??''))
      throw Error('Nesnenin kopyalanabilir WebP kaynağı eksik.');
    setAssetReplacement(newPath,dataUrl);
    if(originalPath===item.visual.asset)replicated.image=dataUrl;
    else {
      const sourceLayer=item.visual.layers.find(layer=>layer.asset===originalPath);
      replicated.layers.push({...structuredClone(sourceLayer),asset:newPath,image:dataUrl});
    }
  }
  copy.visual.asset=replicated.asset;
  copy.visual.layers=replicated.layers.map(({id,asset,box})=>({id,asset,box}));
  const effects=scene.effects.filter(fx=>fx.target.objectId===item.id)
    .map(fx=>{const next=structuredClone(fx);next.id=fx.type+'-'+uid().slice(0,8);
      next.seed=fx.seed+'-copy';next.target.objectId=copy.id;return next;});
  previewObjects.set(copy.id,replicated);
  const ok=mutate(next=>{
    next.objects.push(copy);next.effects.push(...effects);
    objectId=copy.id;effectId=effects[0]?.id??null;anchorId=copy.anchors[0]?.id??null;
  },'object:'+copy.id+':duplicate',beforeAssets);
  if(!ok){
    previewObjects.delete(copy.id);
    for(const path of [replicated.asset,...replicated.layers.map(layer=>layer.asset)])
      assetReplacements.delete(path);
    return false;
  }
  setInspectorTab('visual');
  status('Bağımsız görsel nesnesi, katmanları ve efektleri çoğaltıldı.');
  return true;
}
function renderObjectInspector(){
  const host=$('#object-inspector'),hitHost=$('#hit-inspector'),item=object();
  host.replaceChildren();
  hitHost.replaceChildren();
  $('#hit-area-settings').hidden=!(item?.hitArea||item?.kind==='artwork');
  if(!item)return;
  if(item.kind==='artwork'){
    hitHost.append(checkField('Özel tıklama alanı',Boolean(item.hitArea),
      enabled=>mutate(s=>{
        const target=s.objects.find(o=>o.id===item.id);
        if(enabled)target.hitArea={
          x:target.pose.x,y:target.pose.y,width:target.pose.width,height:target.pose.height};
        else delete target.hitArea;
      },'hit:'+item.id+':toggle'),
      {id:'artwork-hit-enabled',title:'Kapatılırsa görselin tamamı etkileşim alanıdır.'}));
  }
  if(item.hitArea){
    hitHost.append(el('label',{class:'scene-visual-check'},
      el('input',{type:'checkbox',id:'hit-linked',checked:linkVisual,
        onchange:event=>{linkVisual=event.target.checked;}}),
      el('span',{text:'Nesne ve tıklama alanını birlikte düzenle'})));
    $('#hit-area-settings').title='Kesikli alanı sürükleyerek yerleştirin; efekt hedefi ayrı taşınır.';
    const visibleHit=deviceStageHit(presentation,item.id,item.hitArea);
    for(const [key,label] of [['x','Sol X %'],['y','Üst Y %'],['width','Genişlik %'],['height','Yükseklik %']]){
      hitHost.append(numberInput(label,round(visibleHit[key]*100),value=>{
        const stage={...deviceStageHit(presentation,item.id,item.hitArea),[key]:round(value/100)};
        updateHitArea(item.id,stage,'hit:'+item.id+':'+key);
      },{min:key==='x'||key==='y'?0:.1,max:100,step:.1,'data-testid':'scene-hit-'+key}));
    }
    hitHost.append(button('Tıklama alanını nesne alanına eşitle',
      ()=>syncArea(item.id,'hit-from-visual'),{
        id:'sync-hit-from-visual',class:'scene-area-sync-button',
        title:'Nesnenin mevcut görsel çerçevesini etkileşim alanına uygula. Geri alınabilir.'}));
    if(canSyncVisualArea(item))addVisualSyncAction(hitHost,item,'hit');
  }
  host.append(field('Grup',el('input',{id:'object-group',value:item.group??'',maxLength:80,
    placeholder:'Nesneler',title:'Boş bırakılırsa Nesneler grubunda görünür.',
    onchange:event=>mutate(s=>{const target=s.objects.find(o=>o.id===item.id),value=event.target.value.trim();
      if(value)target.group=value;else delete target.group;},'group:'+item.id)})));
  host.append(checkField('Yalnız önizlemede göster',!hiddenInRoom(item.id),
    shown=>{if(shown===hiddenInRoom(item.id))togglePreviewObject(item.id);},
    {id:'preview-object-visible'}));
  if(siteSource&&item.kind!=='artwork'){
    host.append(checkField('Sitede nesneyi göster',item.visible,
      checked=>{
        previewHiddenObjects.delete(item.id);
        previewShownObjects.delete(item.id);
        mutate(s=>{s.objects.find(o=>o.id===item.id).visible=checked;},
          'object:'+item.id+':visible');
      },{id:'site-object-visible',title:'Kaydedilip siteye hazırlandığında nesnenin görseli, tıklama alanı ve efektleri birlikte gizlenir. Yalnız önizleme ayarı değildir.'}));
    host.append(el('p',{class:'scene-visual-tip',text:FOCUS_OBJECT_IDS.includes(item.id)
      ?'Odak nesnesi için Görünüm sekmesindeki Oda görünürlüğü de geçerlidir; bu anahtar sahne nesnesini yönetir.'
      :'Gizleme, bağımsız nesneyi ve etkileşim/efektlerini kapatır. Oda fotoğrafına işlenmiş desen veya askılık pikselini silmez.'}));
    return;
  }
  host.append(
    field('Nesne adı',el('input',{value:item.name,maxlength:160,onchange:event=>mutate(s=>{s.objects.find(entry=>entry.id===item.id).name=event.target.value;},`object:${item.id}:name`)})),
    checkField('Görünür',item.visible,value=>mutate(s=>{s.objects.find(entry=>entry.id===item.id).visible=value;},`object:${item.id}:visible`))
  );
  if(item.kind!=='artwork')for(const [key,label,min,max,step] of [['x','X',0,1,.001],['y','Y',0,1,.001],['width','Genişlik',.001,1,.001],['height','Yükseklik',.001,1,.001],['rotation','Dönüş (derece)',-360,360,1],['depth','Derinlik',-100,100,1]]){
    host.append(numberInput(label,item.pose[key],value=>mutate(s=>{s.objects.find(entry=>entry.id===item.id).pose[key]=value;},`object:${item.id}:${key}`),{min,max,step}));
  }
  if(!siteSource&&item.kind!=='artwork')host.append(field('Hareketli katman kimlikleri',el('input',{value:(item.motionLayers??[]).join(','),'aria-label':'Hareketli katman kimlikleri',onchange:event=>mutate(s=>{s.objects.find(o=>o.id===item.id).motionLayers=event.target.value.split(',').map(v=>v.trim()).filter(Boolean);})})));
  if(item.kind==='artwork')host.append(button('Nesneyi çoğalt',
    ()=>duplicateArtwork(item),{id:'duplicate-artwork',title:'Bağımsız kaynak görselleri ve bağlı efektleriyle kopyala'}));
  if(item.kind==='artwork')host.append(button('Nesneyi sil',()=>{
    const removed=item.id,path=item.visual.asset;
    const ok=mutate(s=>{
      s.objects=s.objects.filter(o=>o.id!==removed);
      s.effects=s.effects.filter(effect=>effect.target.objectId!==removed);
      objectId=null;effectId=null;
    },'object:'+removed+':delete');
    if(ok){
      // Keep the detached image in the temporary registry for Undo.
      // The serialized draft excludes deleted art and unused custom files.
      draw();
    }
  },{class:'scene-danger',id:'delete-artwork',title:'Nesne ve bağlı efektlerini kaldır'}));
  if(!item.anchors.length)return;
  host.append(field('Bağlantı noktası',el('select',{'aria-label':'Adlandırılmış bağlantı noktası',onchange:event=>{anchorId=event.target.value;renderObjectInspector();}},
    ...item.anchors.map(entry=>el('option',{value:entry.id,text:entry.id,selected:entry.id===anchorId})))));
  const current=anchor();
  if(current){
    for(const key of ['x','y'])host.append(numberInput(`Bağlantı ${key.toUpperCase()}`,current[key],value=>mutate(s=>{s.objects.find(entry=>entry.id===item.id).anchors.find(entry=>entry.id===current.id)[key]=value;},`anchor:${item.id}:${current.id}:${key}`),{min:0,max:1,step:.001}));
    const point=anchorScenePoint(item,current.id);
    host.append(el('p',{class:'scene-location',text:`Görsel konum: ${Math.round(point.x*scene.viewport.width)} × ${Math.round(point.y*scene.viewport.height)} px (${scene.viewport.width} × ${scene.viewport.height})`}));
  }
}
function renderEffectInspector(){
  const host=$('#effect-inspector'),advanced=$('#effect-advanced'),item=effect();
  host.replaceChildren(el('h2',{text:'Efekt'}));advanced.replaceChildren();
  if(!item){host.append(el('p',{class:'scene-empty',text:'Bağlı efekt yok.'}));return;}
  const info=objectEffectRegistry[item.type];
  host.append(el('p',{class:'scene-effect-title',text:info.label,title:info.description}),
    checkField('Etkin',item.enabled,value=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).enabled=value;},`effect:${item.id}:enabled`),{id:'effect-enabled'}),
    el('div',{class:'scene-section-title'},el('h3',{text:'Parametre profili'}),el('span',{id:'effect-profile',class:'scene-profile-state',text:profileForEffect(item)})),
    el('div',{class:'scene-profiles'},...sceneProfiles.map(profile=>button(profile.label,()=>mutate(s=>applySceneProfile(s.effects.find(entry=>entry.id===item.id),profile.key)),{id:`profile-${profile.key}`,'aria-pressed':String(profileForEffect(item)===profile.label)})))
  );
  if(item.type==='chest-lid-open')host.append(el('p',{class:'scene-help',text:'Arka menteşe: archive-chest.rear-hinge. Bu hedef kapağın sabit dönüş eksenidir; hareket ön kenarda oluşur. Hedefler işaretiyle hizalayabilirsiniz.'}));
  const selectedTrigger=effectTrigger(item);
  const availableTriggers=allowedEffectTriggers(item.type);
  const labels={ambient:'Sürekli',click:'OnClick · Tıklama',hover:'OnHover · Üzerine gelme'};
  host.append(field('Tetikleme',el('select',{
    id:'effect-trigger','aria-label':'Tetikleme',title:'Efekt ne zaman çalışır: sürekli, tıklama veya üzerine gelme.',disabled:availableTriggers.length===1,
    onchange:event=>mutate(s=>{
      const target=s.effects.find(entry=>entry.id===item.id);
      target.trigger=event.target.value;
      if(event.target.value==='ambient')delete target.interaction;
    }),
  },...availableTriggers.map(trigger=>el('option',{value:trigger,text:labels[trigger],selected:trigger===selectedTrigger})))));
  if(['hover','click'].includes(selectedTrigger)&&item.type==='glow'){
    host.title=selectedTrigger==='hover'?'Hover: üstüne gelince çalışır, ayrılınca geri döner.':'Click: tıklanınca çalışır.';
    for(const [key,label,fallback] of [['enterMs','İleri hareket (ms)',240],['leaveMs','Geri hareket (ms)',190]]){
      host.append(numberInput(label,item.interaction?.[key]??fallback,value=>mutate(s=>{
        const target=s.effects.find(entry=>entry.id===item.id);
        target.interaction={enterMs:240,leaveMs:190,...target.interaction,[key]:value};
      }),{id:'interaction-'+key,min:80,max:2000,step:10}));
    }
  }
  for(const control of basicControls(item.type)){
    const id=`basic-${control.key}`,value=item.params[control.key];
    const format=value=>control.key==='amplitude'?`${Number(value).toFixed(1)}°`:control.key==='frequency'?`${Number(value).toFixed(1)} Hz`:control.key==='damping'?`${Number(value).toFixed(1)} s⁻¹`:control.key==='duration'?`${Number(value).toFixed(2)} s`:control.key==='speed'?`${Number(value).toFixed(2)} ×`:`${Math.round(Number(value)*100)} %`;
    const output=el('output',{htmlFor:id,text:format(value)});
    const input=el('input',{id,type:'range',min:control.min,max:control.max,step:control.step,value,'aria-label':control.label,
      oninput:event=>{output.textContent=format(event.target.value);},
      onchange:event=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).params[control.key]=event.target.valueAsNumber;})});
    host.append(el('div',{class:'scene-slider'},el('div',{class:'scene-slider-title'},el('label',{htmlFor:id,text:control.label}),output),input));
  }
  if(info.trigger==='pulse')host.append(button('Efekti dene',()=>bindPreview(item.id),{id:'preview-pulse',disabled:!item.enabled,title:'Kısa süreli efekti önizle'}));
  if(item.type==='glow'&&selectedTrigger==='click')host.append(button('Efekti dene',()=>previewHandle?.triggerEffect(item.id),{id:'preview-interaction-click',disabled:!item.enabled}));
  if(item.type==='glow'&&selectedTrigger==='hover')host.title='Üzerine gelerek efekti deneyin.';
  if(!siteSource||object()?.kind==='artwork'){
    advanced.append(field('Tür',el('select',{'aria-label':'Efekt türü',onchange:event=>mutate(s=>{const target=s.effects.find(entry=>entry.id===item.id);target.type=event.target.value;target.params=defaultObjectParams(target.type);if(objectEffectRegistry[target.type].output==='motion'){target.target.layerId=object().motionLayers?.[0];}else delete target.target.layerId;})},
      ...Object.entries(objectEffectRegistry).filter(([type,entry])=>
        type===item.type||entry.output!=='motion'||object().motionLayers?.length
      ).map(([type,entry])=>el('option',{value:type,text:entry.label,selected:type===item.type})))),
      field('Hedef bağlantı',el('select',{'aria-label':'Efekt hedef bağlantısı',onchange:event=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).target.anchorId=event.target.value;})},
      ...object().anchors.map(entry=>el('option',{value:entry.id,text:entry.id,selected:entry.id===item.target.anchorId})))));
  }
  if(info.output==='motion')advanced.append(field('Hareketli katman',el('select',{'aria-label':'Hareketli katman',disabled:Boolean(siteSource&&object()?.kind!=='artwork'),onchange:event=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).target.layerId=event.target.value;})},...object().motionLayers.map(id=>el('option',{value:id,text:id,selected:id===item.target.layerId})))));
  advanced.title='Hedef kaydırması nesne boyutuna göre normalize edilir.';
  for(const [key,label,min,max,step] of [['x','Kaydırma X',-5,5,.01],['y','Kaydırma Y',-5,5,.01]])advanced.append(numberInput(label,item.target.offset[key],value=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).target.offset[key]=value;}),{id:`effect-offset-${key}`,min,max,step}));
  for(const [key,label,min,max,step] of [['scale','Ölçek',.01,10,.01],['depth','Efekt derinliği',-100,100,1]])advanced.append(numberInput(label,item.target[key],value=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).target[key]=value;}),{min,max,step}));
  advanced.append(field('Efekt tohumu',el('input',{value:item.seed,maxlength:120,onchange:event=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).seed=event.target.value;})})));
  for(const control of info.controls)advanced.append(numberInput(control.label,item.params[control.key],value=>mutate(s=>{s.effects.find(entry=>entry.id===item.id).params[control.key]=value;}),{min:control.min,max:control.max,step:control.step,'aria-label':control.label}));
  if(!siteSource||object()?.kind==='artwork')advanced.append(el('div',{class:'scene-button-row'},
    button('Kopyala',()=>mutate(s=>{const copy=structuredClone(item);copy.id=uniqueEffectId(copy.type);copy.seed=`${copy.seed}-copy`;s.effects.push(copy);effectId=copy.id;})),
    button('Sil',()=>mutate(s=>{s.effects=s.effects.filter(entry=>entry.id!==item.id);effectId=null;}),{class:'scene-danger'})));
}

function buildObject(item){
  const node=el('div',{
    id:`stage-object-${item.id}`,class:`scene-object ${item.id===objectId?'selected':''} ${item.visible?'':'is-hidden'}`,
    'data-scene-object':item.id,'data-scene-object-id':item.id,'data-object-id':item.id,'data-scene-id':scene.sceneId,
    role:'button',tabindex:0,'aria-label':`${item.name} nesnesi`,
    title:`${item.name} · ${item.id}`
  });
  // Physical camera and drawing board derive their editor geometry from the
  // same room placement that moves the actual cutout, never a stale pose.
  const roomBox=deviceVisibleBox(presentation,item.id,roomObjects)
    ??(siteSource&&BOOK_OBJECT_IDS.includes(item.id)?selectedBookArea(item.id):null);
  const shownPose=roomBox??item.pose;
  if(roomBox)node.dataset.roomProjected='true';
  Object.assign(node.style,{
    left:`${shownPose.x*100}%`,top:`${shownPose.y*100}%`,width:`${shownPose.width*100}%`,height:`${shownPose.height*100}%`,
    transform:`rotate(${item.pose.rotation}deg)`,zIndex:String(100+Math.round(item.pose.depth))
  });
  node.dataset.visualEditable=String(editableVisual(item));
  if(item.editorArea)node.dataset.independentOutline='true';
  if(siteSource&&item.id==='stone-specimen')node.dataset.alphaTight='true';
  if(item.id==='ceremonial-robe')Object.assign(node.style,visualClipStyle(item));
  node.addEventListener('pointerdown',event=>{
    if(visualMode&&!item.editorArea&&editableVisual(item)&&event.button===0)beginVisualDrag(event,item,node);
  });
  const grounding=materialGroundingStyle(item.id);
  if(grounding){
    const shadow=el('span',{'data-contact-shadow':item.id,class:'scene-contact-shadow','aria-hidden':'true'});
    Object.assign(shadow.style,grounding);
    node.append(shadow);
  }
  const artwork=previewObjects.get(item.id);
  if(artwork && item.id==='ceremonial-robe'){
    const lens=el('canvas',{class:'scene-robe-preview-refraction','aria-hidden':'true'});
    Object.assign(lens.style,{position:'absolute',inset:0,width:'100%',height:'100%',
      pointerEvents:'none',opacity:previewRobeVeiled?'1':'0'});
    node.append(lens);
    const edge=el('canvas',{class:'scene-robe-preview-edge','aria-hidden':'true'});
    Object.assign(edge.style,{position:'absolute',inset:0,width:'100%',height:'100%',
      pointerEvents:'none',opacity:previewRobeVeiled?'1':'0'});
    node.append(edge);
  }
  if(artwork){
    const fixed=el('img',{src:replacementSource(artwork.asset,artwork.image),alt:'',class:'scene-motion-fixed'});
    Object.assign(fixed.style,{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none',
      filter:item.kind==='artwork'?'none':materialToneForStudio(item.id),
      ...(item.id==='ceremonial-robe'?{}:visualClipStyle(item)),
      ...(item.id==='archive-chest'?{zIndex:'1'}:{})});
    node.append(fixed);
  }
  for(const id of item.motionLayers??[]){
    const layer=el('span',{'data-effect-layer':id,'aria-hidden':'true'});
    Object.assign(layer.style,{position:'absolute',inset:0,width:'100%',
      height:'100%',pointerEvents:'none',...(item.id==='archive-chest'?{zIndex:'3',transformStyle:'preserve-3d'}:{}),...(item.id==='ceremonial-robe'?{}:visualClipStyle(item))});
    const picture=artwork?.layers.find(entry=>entry.id===id);
    if(item.kind==='artwork')Object.assign(layer.style,visualClipStyle(item));
    if(picture){const image=el('img',{src:replacementSource(picture.asset,picture.image),alt:''});
      const b=item.kind==='artwork'?item.visual.layers.find(entry=>entry.id===id)?.box??picture.box:picture.box;Object.assign(image.style,{position:'absolute',left:`${b.x*100}%`,top:`${b.y*100}%`,width:`${b.width*100}%`,height:`${b.height*100}%`,filter:item.kind==='artwork'?'none':materialToneForStudio(item.id,'motion')});layer.append(image);}
    else {const sample=el('span');Object.assign(sample.style,{position:'absolute',left:'49%',top:'10%',width:'2%',height:'50%',background:'#b68d4b',borderRadius:'50%'});layer.append(sample);}
    node.append(layer);
  }
  node.append(el('span',{class:'scene-object-label',text:item.name}));
  for(const point of item.anchors){
    const dot=el('span',{class:`scene-object-anchor ${point.id===anchorId?'is-selected':''}`,'data-anchor-id':point.id,'aria-hidden':'true'});
    // Native effect anchors still refer to the complete source canvas.
    // Convert their display coordinates into the Vefk's alpha-tight frame.
    const visibleHeight=item.id==='vefk-stand'&&roomBox?1203/1536:1;
    dot.style.left=`${point.x*100}%`;
    dot.style.top=`${point.y/visibleHeight*100}%`;node.append(dot);
  }
  if(editMode==='visual'&&item.id===objectId&&editableVisual(item)&&!isDragLocked(item.id)&&$('#hit-edit-mode')&&!item.editorArea&&!(siteSource&&item.id==='stone-specimen')){
    for(const corner of ['nw','ne','sw','se']){
      const handle=el('button',{type:'button',class:'scene-visual-resize-handle',
        'data-visual-corner':corner,'aria-label':item.name+' görsel boyutlandır '+corner,
        title:'Köşeden boyutlandır · Shift: en-boy oranını koru'});
      handle.addEventListener('pointerdown',event=>beginVisualDrag(event,item,node,corner));
      handle.addEventListener('click',event=>event.stopPropagation());
      node.append(handle);
    }
  }
  node.addEventListener('click',()=>selectObject(item.id));
  node.addEventListener('keydown',event=>{
    if(visualMode&&!item.editorArea&&editableVisual(item)&&!isDragLocked(item.id)&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){
      event.preventDefault();
      const step=event.shiftKey?.01:.001;
      const dx=(event.key==='ArrowRight'?step:event.key==='ArrowLeft'?-step:0);
      const dy=(event.key==='ArrowDown'?step:event.key==='ArrowUp'?-step:0);
      mutate(next=>moveVisual(next,item.id,{x:round(item.pose.x+dx),y:round(item.pose.y+dy)}),
        'visual:'+item.id+':keyboard');
    }else if(event.key==='Enter'||event.key===' '){event.preventDefault();selectObject(item.id);}
  });
  return node;
}
function renderMarkers(){
  const updated=renderEffectMarkerOverlay({
    host:$('#scene-markers'),scene,selectedEffectId:effectId,hiddenInRoom,
    editMode,legacyMode:!$('#effect-edit-mode'),
    stagePoint:(owner,point)=>siteSource&&BOOK_OBJECT_IDS.includes(owner.id)
      ?bookMarkerPoint(presentation.objects[owner.id].closedBook,owner.pose,point)
      :deviceStagePoint(presentation,owner.id,point),
    onDrag:(event,item)=>beginDrag(event,item),onSelect:item=>selectEffect(item.id),
    onArrow:(item,event)=>{
      const step=event.shiftKey?.05:.01;
      if(isDragLocked(item.target.objectId))return;
      mutate(s=>{
        const target=s.effects.find(entry=>entry.id===item.id);
        target.target.offset.x=round(clamp(target.target.offset.x+
          (event.key==='ArrowRight'?step:event.key==='ArrowLeft'?-step:0),-5,5));
        target.target.offset.y=round(clamp(target.target.offset.y+
          (event.key==='ArrowDown'?step:event.key==='ArrowUp'?-step:0),-5,5));
      },'effect:'+item.id+':offset');
    },
  });
  markerElements.clear();
  for(const [id,marker] of updated)markerElements.set(id,marker);
}
function renderStageSelection(){
  for(const [id,node] of objectElements)node.classList.toggle('selected',id===objectId);
  for(const [id,node] of markerElements)node.classList.toggle('is-selected',id===effectId);
}
function bindPreview(pulseId=null){
  previewHandle?.destroy();previewHandle=null;
  if(!scene)return;
  try{
    const selected={...scene,effects:scene.effects.filter(item=>
      !hiddenInRoom(item.target.objectId)&&
      (objectEffectRegistry[item.type].trigger!=='pulse'||item.id===pulseId))};
    // The Evren seal is painted on the same photographed cover in both
    // Studio and the site. Fall back to the abstract object host only if
    // the operator locally hides photographic room objects.
    previewHandle=bindObjectScene(selected,id=>BOOK_OBJECT_IDS.includes(id)
      ?$('#scene-room-objects [data-room-object="'+id+'"]')??objectElements.get(id)
      :objectElements.get(id),{expectedSceneId:scene.sceneId,interactive:true});
    const bladeMask=previewObjects.get('ceremonial-dagger')?.bladeMask;
    if(bladeMask){
      for(const canvas of objectElements.get('ceremonial-dagger')?.querySelectorAll('canvas.object-effect-overlay')??[]){
        canvas.style.maskImage='url("'+bladeMask+'")';
        canvas.style.webkitMaskImage='url("'+bladeMask+'")';
        canvas.style.maskSize='100% 100%';
        canvas.style.webkitMaskSize='100% 100%';
        canvas.style.maskRepeat='no-repeat';
        canvas.style.maskMode='alpha';
      }
    }
    const chestMask=previewObjects.get('archive-chest')?.lightMask;
    if(chestMask){
      for(const canvas of objectElements.get('archive-chest')?.querySelectorAll('canvas.object-effect-overlay')??[]){
        canvas.style.maskImage='url("'+chestMask+'")';
        canvas.style.webkitMaskImage='url("'+chestMask+'")';
        canvas.style.maskSize='100% 100%';
        canvas.style.webkitMaskSize='100% 100%';
        canvas.style.maskRepeat='no-repeat';
        canvas.style.maskMode='alpha';
        canvas.style.mixBlendMode='screen';
        canvas.style.zIndex='2';
      }
    }
    if(!playing)previewHandle.setPaused(true);
    previewHandle.setEnabled(showEffects);
  }catch(e){previewHandle=null;error(e);}
}
function refreshRobePreview(){
  const item=scene?.objects.find(o=>o.id==='ceremonial-robe');
  if(!item)return;
  const node=objectElements.get(item.id);
  const canvas=node?.querySelector('.scene-robe-preview-refraction');
  const edge=node?.querySelector('.scene-robe-preview-edge');
  const image=node?.querySelector('[data-effect-layer="fabric"] img');
  if(!node||!image)return;
  image.style.opacity=previewRobeVeiled?String(item.veil.residualOpacity):'1';
  if(!previewRobeVeiled||!canvas)return;
  const photo=$('#scene-photo');
  Promise.all([photo.decode(),image.decode()]).then(()=>{
    if(canvas.isConnected){
      drawRefractedSilhouette(canvas,photo,image,item.pose,item.veil.distortionPx);
      drawRobeSilhouetteEdge(edge,photo,image,item.pose,item.veil.edgeOpacity);
    }
  }).catch(()=>{});
}
/** Source-aligned room composition. These pixels are read from the exact
 * reviewed WebP assets already supplied for source editing. This is a static
 * room preview, never a second React/Grabfold/playback instance.
 */
function renderRoomObjects(){
  const host=$('#scene-room-objects');
  host.replaceChildren();
  host.hidden=!siteSource||!showRoomObjects||!roomObjects.size;
  if(host.hidden)return;
  const camera=roomObjects.get('camera'),owner=scene.objects.find(o=>o.id==='camera');
  if(camera?.foundation&&owner&&!hiddenInRoom('camera')){
    const rect=projectorLayout(presentation);
    const lens=owner.anchors.find(a=>a.id==='camera.lens');
    if(lens){
      const beam=projectorBeam(rect,roomDevicePlacement(presentation,'camera'),camera.foundation,lens);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('class','scene-projector-beam');svg.setAttribute('viewBox','0 0 2000 1000');
      svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');svg.style.opacity=beam.opacity;
      // Numeric validated geometry only; SVG paint is identical to web.
      svg.innerHTML=`<defs><linearGradient id="studio-beam-light" gradientUnits="userSpaceOnUse" x1="${beam.x}" y1="${beam.y}" x2="${beam.far}" y2="${beam.top}"><stop stop-color="#ffe6ab" stop-opacity=".37"/><stop offset=".33" stop-color="#fae6ba" stop-opacity=".14"/><stop offset="1" stop-color="#e4decc" stop-opacity=".03"/></linearGradient><filter id="studio-beam-soft"><feGaussianBlur stdDeviation="4"/></filter></defs><polygon points="${beam.points}" fill="url(#studio-beam-light)" filter="url(#studio-beam-soft)"/>`;
      host.append(svg);
    }
    const screen=el('button',{type:'button',class:'scene-projector-screen','aria-label':'Yansıtma perdesi',onclick:()=>selectObject('camera')});
    Object.assign(screen.style,{left:rect.x*100+'%',top:rect.y*100+'%',width:rect.width*100+'%',height:rect.height*100+'%'});
    if(previewCameraCover)screen.append(el('img',{src:previewCameraCover.url,alt:'',draggable:false}));
    if(objectId==='camera')screen.dataset.selected='true';
    host.append(screen);
  }
  const asset=(id,path)=>{
    const source=artworkSlots.get(id)?.find(entry=>entry.path===path);
    return source?replacementSource(path,source.image):null;
  };
  for(const [id,authored] of roomObjects){
    if(hiddenInRoom(id))continue;
    const record=authored.kind==='book'
      ?{...authored,...(presentation?.objects?.[id]?.closedBook??{})}:authored;
    const owner=scene.objects.find(entry=>entry.id===id);
    if(!owner)continue;
    const visualKind=record.kind==='device'?(id==='camera'?'camera':'vefk'):record.kind;
    const node=el('button',{type:'button',class:'scene-room-figure scene-room-figure--'+visualKind,
      'data-room-object':id,'data-selected':String(objectId===id),
      ...(BOOK_OBJECT_IDS.includes(id)?{'data-scene-object-id':id,'data-scene-id':scene.sceneId}:{}),
      'aria-label':owner.name+' · oda görünümünde seç',
      onclick:()=>selectObject(id)});
    const placement=record.kind==='device'?roomDevicePlacement(presentation,id):null;
    const coords=record.kind==='book'
      ?{x:record.x,y:record.y,width:record.width,height:record.width*2/1.5}
      :{x:placement.x,y:placement.y,
        width:record.foundation.width*placement.scale,
        height:record.foundation.height*placement.scale};
    Object.assign(node.style,{
      left:coords.x*100+'%',top:coords.y*100+'%',
      width:coords.width*100+'%',height:coords.height*100+'%',
      transform:'translate(-50%, -50%)'+(record.kind==='book'
        ?' rotate('+record.angle+'deg) scaleY('+record.surfaceScaleY+')'
        :id==='vefk-stand'?' perspective(800px) rotateY(-9deg)':''),
    });
    const append=(path,cls,styling={})=>{
      const source=asset(id,path);
      if(!source)return;
      const image=el('img',{src:source,class:cls,alt:'',decoding:'async',draggable:false});
      Object.assign(image.style,styling);
      node.append(image);
    };
    if(record.kind==='book')append(record.src,'scene-room-cover',{
      filter:'brightness('+(.81*(presentation.objects[id].book.coverBrightness??1))+') saturate(.78)'
    });
    else if(id==='camera'){
      append('/scene-assets/camera/research/camera-body.webp','scene-room-camera');
      const lens=owner.anchors.find(a=>a.id==='camera.lens');
      if(lens){const aperture=el('i',{class:'scene-projector-aperture','aria-hidden':'true'});Object.assign(aperture.style,{left:lens.x*100+'%',top:lens.y*100+'%'});node.append(aperture);}
    }
    else if(id==='vefk-stand'){
      const paper=presentation.objects[id].physical[presentationDevice];
      append('/scene-assets/vefk/vellum.webp','scene-room-paper',{
        left:(115+paper.paperX)/1024*100+'%',top:(170+paper.paperY)/1536*100+'%',
        transform:'scale('+paper.paperScale+')',
      });
      append('/scene-assets/vefk/chassis-tabletop.webp','scene-room-chassis');
      append('/scene-assets/vefk/quill.webp','scene-room-quill',{
        left:(62.2+paper.quillDockX/1024*100)+'%',
        top:(48.46+paper.quillDockY/1536*100)+'%',
        transform:'rotate('+(paper.quillRestAngle-14)+'deg)',
      });
      append('/scene-assets/vefk/inkwell.webp','scene-room-inkwell',{
        left:(80+paper.inkwellX)/1024*100+'%',top:(951+paper.inkwellY)/1536*100+'%',
      });
      // Apply one material-grade to all four cutouts, like the real room
      // Vefk device. Keeping it inside the selection button preserves the
      // marker highlight and pointer-drag hit surface.
      const material=el('span',{class:'scene-room-vefk-material','aria-hidden':'true'});
      material.append(...node.querySelectorAll('img'));
      node.append(material);
    }
    if(node.childElementCount){
      if(record.kind==='book'||record.kind==='device')node.addEventListener('pointerdown',event=>{
        if(!visualMode||owner.editorArea||event.button!==0)return;
        event.preventDefault();event.stopPropagation();objectId=id;
        if(record.kind==='book')beginBookDeskDrag(event,node,id,record);
        else beginDeviceRoomDrag(event,node,id,placement);
      });
      if(visualMode&&objectId===id&&!owner.editorArea&&!isDragLocked(id)){
        for(const corner of ['nw','ne','sw','se']){
          const handle=el('span',{class:'scene-visual-resize-handle',
            'data-room-corner':corner,'aria-label':owner.name+' nesne alanını boyutlandır'});
          handle.addEventListener('pointerdown',event=>record.kind==='book'
            ?beginBookDeskDrag(event,node,id,record,corner)
            :beginDeviceRoomDrag(event,node,id,placement,corner));
          node.append(handle);
        }
      }
      host.append(node);
    }
  }
}
// Like book drags, this updates only the canonical room presentation; no
// native effect-scene coordinates, close-up projection or image bytes move.
let deviceRoomDrag=null;
function beginDeviceRoomDrag(event,node,id,placement,corner=null){
  if(deviceRoomDrag||isDragLocked(id))return;
  event.preventDefault();event.stopPropagation();
  const viewport=$('#scene-viewport').getBoundingClientRect();
  const source=selectedDeviceArea(id);
  deviceRoomDrag={pointerId:event.pointerId,node,id,corner,
    x:event.clientX,y:event.clientY,source,width:viewport.width,height:viewport.height,
    latest:source,moved:false};
  node.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove',moveDeviceRoomDrag);
  window.addEventListener('pointerup',endDeviceRoomDrag);
  window.addEventListener('pointercancel',endDeviceRoomDrag);
}
function moveDeviceRoomDrag(event){
  const d=deviceRoomDrag;if(!d||event.pointerId!==d.pointerId)return;
  const dx=(event.clientX-d.x)/d.width,dy=(event.clientY-d.y)/d.height;
  const record=roomObjects.get(d.id),foundation=record.foundation,
    visibleFoundation=deviceVisibleFoundation(d.id,foundation);
  let next=d.corner
    ?sceneBoxResize(d.source,d.corner,dx,dy,{aspectLock:true,minSize:.04})
    :sceneBoxMove(d.source,dx,dy);
  if(d.corner){
    const scale=next.width/visibleFoundation.width;
    if(scale<.55||scale>1.75)return;
    // The visible artwork has uniform scaling; ignore its transparent padding.
    next={...next,height:visibleFoundation.height*scale};
    if(d.corner.includes('n'))next.y=d.source.y+d.source.height-next.height;
    if(next.y<0||next.y+next.height>1)return;
  }
  const placement=devicePlacementFromVisibleBox(presentation,d.id,next,roomObjects);
  try{
    const draft=structuredClone(presentation);
    draft.objects[d.id].roomPlacement=placement;
    validateScenePresentation(draft);
  }catch{return;}
  d.latest=next;d.moved=JSON.stringify(next)!==JSON.stringify(d.source);
  d.node.style.left=placement.x*100+'%';d.node.style.top=placement.y*100+'%';
  d.node.style.width=(foundation.width*placement.scale)*100+'%';
  d.node.style.height=(foundation.height*placement.scale)*100+'%';
}
function endDeviceRoomDrag(event){
  const d=deviceRoomDrag;if(!d||event.pointerId!==d.pointerId)return;
  deviceRoomDrag=null;
  window.removeEventListener('pointermove',moveDeviceRoomDrag);
  window.removeEventListener('pointerup',endDeviceRoomDrag);
  window.removeEventListener('pointercancel',endDeviceRoomDrag);
  if(d.moved)mutateDeviceArea(d.id,d.latest,'device:'+d.id+':drag');
  else draw();
}
let bookDeskDrag=null;
function beginBookDeskDrag(event,node,id,record,corner=null){
  if(bookDeskDrag||isDragLocked(id))return;
  event.preventDefault();event.stopPropagation();
  const viewport=$('#scene-viewport').getBoundingClientRect();
  const start=bookStageArea(record);
  bookDeskDrag={pointerId:event.pointerId,node,id,corner,
    x:event.clientX,y:event.clientY,source:start,
    width:viewport.width,height:viewport.height,latest:start,moved:false};
  node.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove',moveBookDeskDrag);
  window.addEventListener('pointerup',endBookDeskDrag);
  window.addEventListener('pointercancel',endBookDeskDrag);
}
function moveBookDeskDrag(event){
  const d=bookDeskDrag;if(!d||event.pointerId!==d.pointerId)return;
  const dx=(event.clientX-d.x)/d.width,dy=(event.clientY-d.y)/d.height;
  const next=d.corner?sceneBoxResize(d.source,d.corner,dx,dy,{aspectLock:event.shiftKey,minSize:.06})
    :sceneBoxMove(d.source,dx,dy);
  const placement=bookPlacementFromArea(presentation.objects[d.id].closedBook,next);
  try{
    const draft=structuredClone(presentation);
    Object.assign(draft.objects[d.id].closedBook,placement);
    validateScenePresentation(draft);
  }catch{return;}
  d.latest=next;d.moved=JSON.stringify(next)!==JSON.stringify(d.source);
  d.node.style.left=placement.x*100+'%';d.node.style.top=placement.y*100+'%';
  d.node.style.width=placement.width*100+'%';
  d.node.style.height=(placement.width*4/3)*100+'%';
  d.node.style.transform='translate(-50%, -50%) rotate('+placement.angle+'deg) scaleY('+placement.surfaceScaleY+')';
}
function endBookDeskDrag(event){
  const d=bookDeskDrag;if(!d||event.pointerId!==d.pointerId)return;
  bookDeskDrag=null;
  window.removeEventListener('pointermove',moveBookDeskDrag);
  window.removeEventListener('pointerup',endBookDeskDrag);
  window.removeEventListener('pointercancel',endBookDeskDrag);
  if(d.moved)mutateBookArea(d.id,d.latest,'book:'+d.id+':desk:drag');
  else draw();
}
function renderControlStage(){
  const host=$('#scene-controls');
  if(!host)return;
  host.replaceChildren();
  const layout=switchLayout();
  if(!layout)return;
  const mobile=controlDevice==='mobile',view=layout[controlDevice];
  const x=view.x;
  const y=mobile?(100-view.bottom/195*100):view.y;
  const width=(mobile?82/390*100:8.1)*view.hitWidth;
  const height=(mobile?44/195*100:8.55)*view.hitHeight;
  const node=el('button',{type:'button',id:'scene-language-switch',
    class:'scene-language-switch','data-scene-control':'languageSwitch',
    'data-selected':String(activeControl==='languageSwitch'),
    'aria-label':'Dil anahtarı · düzenleme önizlemesi',
    onclick:()=>{activeControl='languageSwitch';setInspectorTab('control');draw();}});
  Object.assign(node.style,{left:x+'%',top:y+'%',width:width+'%',height:height+'%'});
  // CSSStyleDeclaration custom properties must be set with setProperty.
  // Object.assign silently creates a JS expando that CSS ignores.
  node.style.setProperty('--scene-switch-skew',view.skew+'deg');
  node.style.setProperty('--scene-switch-scale',String(view.plateScale));
  node.style.setProperty('--scene-switch-hit-width',String(view.hitWidth));
  node.style.setProperty('--scene-switch-hit-height',String(view.hitHeight));
  const track=el('span',{class:'scene-switch-track','data-language':controlLanguage},el('i'));
  node.append(el('span',{class:'scene-switch-plate'},
    el('b',{text:'TR',class:controlLanguage==='tr'?'is-active':''}),
    track,
    el('b',{text:'EN',class:controlLanguage==='en'?'is-active':''})));
  node.addEventListener('pointerdown',event=>{
    if(!visualMode||event.button!==0)return;
    event.preventDefault();event.stopPropagation();
    activeControl='languageSwitch';setInspectorTab('control');
    beginControlDrag(event,node,view);
  });
  host.append(node);
}
function beginControlDrag(event,node,view){
  if(controlDrag)return;
  const box=$('#scene-viewport').getBoundingClientRect();
  controlDrag={id:event.pointerId,node,startX:event.clientX,startY:event.clientY,
    start:structuredClone(view),width:box.width,height:box.height,changed:false};
  node.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove',moveControlDrag);
  window.addEventListener('pointerup',endControlDrag);
  window.addEventListener('pointercancel',endControlDrag);
}
function moveControlDrag(event){
  const d=controlDrag;
  if(!d||event.pointerId!==d.id)return;
  const dx=(event.clientX-d.startX)/d.width*100;
  const dy=(event.clientY-d.startY)/d.height*100;
  const changed={
    x:round(clamp(d.start.x+dx,5,85)),
    ...(controlDevice==='mobile'
      ?{bottom:round(clamp(d.start.bottom-dy*195/100,22,90))}
      :{y:round(clamp(d.start.y+dy,60,96))}),
  };
  if(changed.x===d.start.x&&
    (controlDevice==='mobile'?changed.bottom===d.start.bottom:changed.y===d.start.y))return;
  d.latest=changed;d.changed=true;
  Object.assign(d.node.style,{left:changed.x+'%',top:(controlDevice==='mobile'
    ?(100-changed.bottom/195*100):changed.y)+'%'});
}
function endControlDrag(event){
  const d=controlDrag;
  if(!d||event.pointerId!==d.id)return;
  window.removeEventListener('pointermove',moveControlDrag);
  window.removeEventListener('pointerup',endControlDrag);
  window.removeEventListener('pointercancel',endControlDrag);
  controlDrag=null;
  if(d.changed)mutatePresentation(next=>{
    Object.assign(next.controls.languageSwitch[controlDevice],d.latest);
  },'control:languageSwitch:'+controlDevice+':drag');
  else draw();
}
function renderStoneVisibleOverlay(){
  // The site image stays at the native pose. Only the editor's interaction
  // outline is drawn above photographic books and the full-sized source host.
  const host=$('#scene-controls');
  if(!host)return;
  for(const item of scene?.objects??[]){
    if(hiddenInRoom(item.id))continue;
    if(!item.editorArea&&!(siteSource&&item.id==='stone-specimen'))continue;
    const region=item.editorArea??stoneVisibleArea(item.pose);
    const id=item.editorArea?'scene-independent-area-'+item.id:'scene-stone-visible';
    const node=el('span',{
      id,class:'scene-stone-visible-frame scene-independent-area'+(item.id===objectId?' selected':''),
      'data-stone-visible-frame':item.id==='stone-specimen'?'true':undefined,
      'data-editor-area':item.id,role:'button',
      tabIndex:editMode==='visual'&&item.id===objectId?0:-1,
      'aria-label':item.name+' bağımsız nesne alanı'});
    Object.assign(node.style,{left:region.x*100+'%',top:region.y*100+'%',
      width:region.width*100+'%',height:region.height*100+'%'});
    node.append(el('span',{class:'scene-object-label',text:item.name}));
    node.addEventListener('pointerdown',event=>{
      if(editMode==='visual'&&event.button===0)beginVisualDrag(event,item,node);
    });
    node.addEventListener('click',event=>{event.stopPropagation();selectObject(item.id);});
    node.addEventListener('keydown',event=>{
      if(editMode!=='visual'||!item.editorArea||isDragLocked(item.id)||
        !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      const step=event.shiftKey?.01:.001;
      mutateEditorArea(item.id,sceneBoxMove(item.editorArea,
        (event.key==='ArrowRight'?step:event.key==='ArrowLeft'?-step:0),
        (event.key==='ArrowDown'?step:event.key==='ArrowUp'?-step:0)));
    });
    if(editMode==='visual'&&item.id===objectId&&!isDragLocked(item.id)){
      for(const corner of ['nw','ne','sw','se']){
        const handle=el('button',{type:'button',class:'scene-visual-resize-handle',
          'data-visual-corner':corner,'aria-label':item.name+' nesne alanını boyutlandır '+corner,
          title:'Yalnız seçim alanını boyutlandır · Shift: oranı koru'});
        handle.addEventListener('pointerdown',event=>beginVisualDrag(event,item,node,corner));
        handle.addEventListener('click',event=>event.stopPropagation());
        node.append(handle);
      }
    }
    host.append(node);
  }
}
function renderStage(){
  previewHandle?.destroy();previewHandle=null;
  $('#scene-viewport').classList.toggle('hide-room-objects',!showRoomObjects);
  renderRoomObjects();
  renderCompositionGuide();
  const host=$('#scene-objects');host.replaceChildren();objectElements.clear();
  if(!scene)return;
  for(const item of scene.objects){
    const node=buildObject(item);
    if(hiddenInRoom(item.id)){
      node.hidden=true;node.setAttribute('aria-hidden','true');node.tabIndex=-1;
    }
    objectElements.set(item.id,node);host.append(node);
    if(item.hitArea&&!hiddenInRoom(item.id)){
      const shownHit=deviceStageHit(presentation,item.id,item.hitArea);
      const active=item.id===objectId;
      const area=el('span',{id:'scene-hit-'+item.id,
        class:'scene-hit-area'+(active?' selected':'')+
          (item.id==='ceremonial-robe'&&previewRobeVeiled?' robe-veil-preview':''),
        'data-hit-object':item.id,role:active?'button':'presentation',
        tabIndex:active&&editMode==='hit'?0:-1,
        'aria-label':item.name+' tıklama alanı'});
      Object.assign(area.style,{left:shownHit.x*100+'%',top:shownHit.y*100+'%',
        width:shownHit.width*100+'%',height:shownHit.height*100+'%'});
      if(active){
        area.addEventListener('pointerdown',event=>{
          if(!$('#hit-edit-mode')||editMode==='hit')beginHitDrag(event,item,area);
        });
        if(editMode==='hit'&&!isDragLocked(item.id)&&$('#hit-edit-mode')){
          for(const corner of ['nw','ne','sw','se']){
            const handle=el('span',{class:'scene-hit-resize-handle',
              'data-hit-corner':corner,title:'Tıklama alanını boyutlandır · Shift: oranı koru'});
            handle.addEventListener('pointerdown',event=>beginHitDrag(event,item,area,corner));
            area.append(handle);
          }
          area.addEventListener('keydown',event=>{
            if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
            event.preventDefault();
            const step=event.shiftKey?.01:.001;
            const dx=event.key==='ArrowRight'?step:event.key==='ArrowLeft'?-step:0;
            const dy=event.key==='ArrowDown'?step:event.key==='ArrowUp'?-step:0;
            if(isDragLocked(item.id))return;
            const visibleBox=deviceStageHit(presentation,item.id,item.hitArea);
            updateHitArea(item.id,sceneBoxMove(visibleBox,dx,dy),'hit:'+item.id+':keyboard');
          });
        }
      }
      host.append(area);
    }
  }
  bindPreview();
  renderMarkers();
  renderControlStage();
  renderStoneVisibleOverlay();
  refreshRobePreview();
}
function renderFocusToolbar(){
  const host=$('#scene-focus-toolbar');if(!host)return;
  const enabled=Boolean(siteSource&&!activeControl&&focusTargets.has(objectId)&&presentation);
  host.hidden=!enabled;
  if(!enabled)return;
  for(const button of host.querySelectorAll('[data-focus-state]'))
    button.setAttribute('aria-pressed',String(button.dataset.focusState===focusStage));
  const device=$('#focus-preview-device');
  if(device)device.value=presentationDevice;
  const real=$('#focus-real-capture');
  if(real){real.disabled=!options.onCapture||captureRunning;real.hidden=!options.onCapture;}
  const info=$('#focus-overflow');
  if(info){
    info.dataset.overflow='false';
    info.textContent=focusStage==='room'?'2B oda · yerleşim ve tıklama':
      focusStage==='open'?'Temsili açık görünüm · gerçek sayfa/oynatıcı değil':
      '2B kamera hareketi · gerçek fiziksel animasyon değil';
  }
}
function renderFocusSurface(){
  const host=$('#scene-focus-overlay');if(!host)return;
  const active=siteSource&&!activeControl&&focusTargets.has(objectId)&&focusStage==='open';
  host.hidden=!active;host.replaceChildren();
  if(!active)return;
  host.dataset.kind=objectId;host.dataset.device=presentationDevice;
  const profile=presentation.objects[objectId];
  const art=(path,extra='')=>{
    const asset=artworkSlots.get(objectId)?.find(entry=>entry.path===path);
    if(!asset)return null;
    return el('img',{src:replacementSource(path,asset.image),alt:'',class:extra,draggable:false,decoding:'async'});
  };
  const heading=el('span',{class:'scene-focus-watermark',text:'2B TEMSİLİ ÖNİZLEME'});
  const frame=el('div',{class:'scene-focus-object'});
  frame.style.setProperty('--near-scale',String(profile[presentationDevice].nearZoom));
  frame.style.setProperty('--near-x',profile[presentationDevice].nearShiftX+'%');
  frame.style.setProperty('--near-y',profile[presentationDevice].nearShiftY+'%');
  if(BOOK_OBJECT_IDS.includes(objectId)){
    frame.classList.add('scene-focus-book');
    const mobile=presentationDevice==='mobile',book=profile.book;
    const paperPath=objectId==='research-journal'
      ?'/scene-assets/books/research-rag-paper.webp'
      :'/scene-assets/books/community-rag-paper.webp';
    const left=el('div',{class:'scene-focus-leaf scene-focus-leaf--left'});
    const right=el('div',{class:'scene-focus-leaf scene-focus-leaf--right'});
    const ratio=mobile?book.mobilePageRatio:book.pageRatio;
    frame.style.setProperty('--leaf-ratio',String(ratio));
    frame.style.setProperty('--book-pad-x',book[mobile?'readingPadXMobile':'readingPadXDesktop']+'%');
    frame.style.setProperty('--book-pad-y',book[mobile?'readingPadYMobile':'readingPadYDesktop']+'%');
    frame.style.setProperty('--book-edge',book[mobile?'depthMobile':'depthDesktop']*.24+'px');
    if(objectId==='research-journal'){
      frame.style.setProperty('--ribbon-width',book.ribbon[mobile?'widthMobile':'widthDesktop']*.12+'px');
      frame.style.setProperty('--ribbon-offset',book.ribbon[mobile?'offsetMobile':'offsetDesktop']*.15+'px');
    }else{
      frame.style.setProperty('--index-top',book.indexes[mobile?'topMobile':'topDesktop']+'%');
      frame.style.setProperty('--index-gap',book.indexes[mobile?'gapMobile':'gapDesktop']+'px');
    }
    for(const leaf of [left,right]){
      const image=art(paperPath);
      if(image)leaf.append(image);
      leaf.append(el('div',{class:'scene-focus-leaf-inner'},
        el('span',{text:'SAYFA ALANI',class:'scene-focus-leaf-caption'})));
    }
    frame.append(left,right,el('i',{class:'scene-focus-spine'}));
    if(objectId==='research-journal'){
      frame.append(el('i',{class:'scene-focus-ribbon'}));
    }else{
      frame.append(el('i',{class:'scene-focus-index'}));
    }
  }else if(objectId==='camera'){
    frame.classList.add('scene-focus-projection');
    frame.style.transform='none';
    const rect=projectorLayout(presentation),pose=projectorFocusPose(rect);
    const area=projectorRect({left:0,top:0,width:1,height:1},pose,rect);
    if(presentationDevice==='mobile')Object.assign(frame.style,{width:'96%',height:'93%'});
    else Object.assign(frame.style,{width:area.width*100+'%',height:area.height*100+'%'});
    const film=el('div',{class:'scene-focus-projection-film'});
    if(previewCameraCover)film.append(el('img',{src:previewCameraCover.url,alt:'',draggable:false}));
    else film.append(el('span',{text:'Video alanı'}));
    frame.append(el('header',{text:'İzleme perdesi'}),el('div',{class:'scene-focus-projection-content'},film,el('aside',{text:'Bölüm özeti'})),el('footer',{text:'◀     Kayıtlar     Oynat     ▶'}));
  }else{
    frame.classList.add('scene-focus-vefk');
    const data=profile.physical[presentationDevice];
    const layer=(path,cls,left,top,width,height)=>{
      const image=art(path,cls);
      if(!image)return;
      Object.assign(image.style,{left,top,width,height});
      frame.append(image);
      return image;
    };
    const vellum=layer('/scene-assets/vefk/vellum.webp','scene-focus-paper',
      (11.23+data.paperX/1024*100)+'%',(11.07+data.paperY/1536*100)+'%',
      (77.15*data.paperScale)+'%',(47.26*data.paperScale)+'%');
    layer('/scene-assets/vefk/chassis-tabletop.webp','scene-focus-chassis','0','0','100%','100%');
    const quill=layer('/scene-assets/vefk/quill.webp','scene-focus-quill',
      (6.07+(data.quillDockX+data.inkwellX)/1024*100)+'%',
      (48.46+(data.quillDockY+data.inkwellY)/1536*100)+'%','15.87%','15.87%');
    if(quill)quill.style.transform='rotate('+(data.quillRestAngle-14)+'deg)';
    layer('/scene-assets/vefk/inkwell.webp','scene-focus-inkwell',
      (7.81+data.inkwellX/1024*100)+'%',
      (61.91+data.inkwellY/1536*100)+'%','10.94%','7.29%');
    if(vellum)vellum.dataset.material='paper';
  }
  host.append(frame,heading);
  // Layout measurement is purely diagnostic. No mutation to a saved scene.
  requestAnimationFrame(()=>{
    if(!host.isConnected||host.hidden||!frame.isConnected)return;
    const panel=$('#scene-screen-preview').getBoundingClientRect();
    const child=frame.getBoundingClientRect();
    const left=Math.max(0,panel.left-child.left),top=Math.max(0,panel.top-child.top);
    const right=Math.max(0,child.right-panel.right),bottom=Math.max(0,child.bottom-panel.bottom);
    const info=$('#focus-overflow'),spill=Math.max(left,top,right,bottom);
    if(info)info.textContent=spill>.5
      ?'Kadraj taşması · '+Math.round(spill)+' px (en fazla)'
      :'Kadraj içinde · temsili açık görünüm';
    if(info)info.dataset.overflow=String(spill>.5);
  });
}
function applyFocusPreview(){
  const target=focusTargets.get(objectId);
  const show=Boolean(focusPreview&&siteSource&&!activeControl&&target&&presentation);
  let transform='';
  if(show){
    const view=presentation.objects[objectId][presentationDevice];
    const weight=2/14;
    const progress=focusStage==='return'?.3:focusStage==='open'?1.4:1;
    const scale=1+((.025+(.06+weight*.003)*view.roomZoom)*progress);
    const x=((.5-target.x)*(5.4+weight*.3)+view.roomShiftX)*progress;
    const y=((.5-target.y)*(3+weight*.2)+view.roomShiftY)*progress;
    if(objectId==='camera'){
      const pose=projectorFocusPose(projectorLayout(presentation)),t=focusStage==='return'?.3:1;
      transform=`translate(${pose.x*t}%, ${pose.y*t}%) scale(${1+(pose.scale-1)*t})`;
    }else transform=`translate(${x}%, ${y}%) scale(${scale})`;
  }
  const root=$('#scene-viewport');
  root.classList.toggle('presentation-preview',show);
  for(const selector of ['#scene-photo','#scene-room-details','#scene-room-objects','#scene-objects','#scene-markers','#scene-controls']){
    const node=$(selector);
    if(!node)continue;
    node.style.transform=transform;
    node.style.transformOrigin='50% 50%';
    node.style.transition=show?'transform 450ms cubic-bezier(.22,.72,.22,1)':'transform 220ms ease';
    if(selector!=='#scene-photo')node.style.pointerEvents=show?'none':'';
  }
  $('#coordinate-help').textContent=show
    ?'2B oda kadraj denemesi · kitap, perde ve Çizim Atölyesi gerçek web görünümünde kendi geçişlerini kullanır. Değişiklikler yalnız Kaydet ile taslak olur.'
    :siteSource
      ?'Görsel Taşı: bağımsız taş, kaftan, hançer ve sandık katmanlarını yerleştir. Yakınlaştırma yalnız önizlemeyi büyütür.'
      :'Yerel önizleme; yakınlaştırma kaynak pozisyonlarını değiştirmez.';
}
function draw(){
  if(!scene)return;
  const focusId=document.activeElement?.id;
  // V4 Studio has nested scrolling pages: #inspector-panel itself is
  // overflow:hidden, so saving only .scene-panel scrollTop always records 0.
  // Keep the real scroll surface (and the tree) across render/rebuild/focus.
  const scrolls=[...root.querySelectorAll('.scene-panel, .scene-inspector-page, .scene-library .scene-list')]
    .map(node=>[node,node.scrollTop]);
  if(!object())objectId=scene.objects[0]?.id??null;
  const owner=object();
  if(!owner)objectId=scene.objects[0]?.id??null;
  if(anchorId&&!anchor())anchorId=owner?.anchors[0]?.id??null;
  if(!anchorId)anchorId=owner?.anchors[0]?.id??null;
  if(effectId&&!effectsForObject().some(item=>item.id===effectId))effectId=null;
  if(!effectId)effectId=effectsForObject()[0]?.id??null;
  if(effect()&&anchorId!==effect().target.anchorId)anchorId=effect().target.anchorId;
  $('#scene-name').value=scene.name;
  $('#scene-id-line').textContent=`sceneId: ${scene.sceneId} · ${scene.viewport.width} × ${scene.viewport.height}`;
  $('#scene-seed').value=scene.seed;
  renderLists();
  renderObjectInspector();
  renderObjectFamilyInspector();
  renderVisualInspector();
  renderPresentationInspector();
  renderControlInspector();
  renderSourceInspector();
  renderCropInspector();
  renderLayerInspector();
  syncBackgroundPhoto();
  syncAppearancePreview();
  syncRoomDetails();
  renderBackgroundInspector();
  renderVeilInspector();
  renderEffectInspector();
  renderStage();
  renderFocusToolbar();
  renderViewportToolbar();
  applyFocusPreview();
  renderFocusSurface();
  updateHistoryButtons();
  if(focusId)root.querySelector('#'+CSS.escape(focusId))?.focus({preventScroll:true});
  for(const [node,top] of scrolls)node.scrollTop=top;
}
function updateHistoryButtons(){
  $('#undo').disabled=!history.past.length;
  $('#redo').disabled=!history.future.length;
}
let drag=null,hitDrag=null,visualDrag=null;
function beginVisualDrag(event,item,node,corner=null){
  if(visualDrag||event.button!==0||!visualMode||isDragLocked(item.id))return;
  event.preventDefault();event.stopPropagation();
  objectId=item.id;effectId=scene.effects.find(e=>e.target.objectId===item.id)?.id??null;
  const rect=$('#scene-viewport').getBoundingClientRect();
  const detached=Boolean(item.editorArea);
  const stone=Boolean(!detached&&siteSource&&item.id==='stone-specimen');
  visualDrag={id:item.id,corner,pointerId:event.pointerId,
    original:structuredClone(detached?item.editorArea:stone?stoneVisibleArea(item.pose):item.pose),
    stone,detached,
    startX:event.clientX,startY:event.clientY,width:rect.width,height:rect.height,
    changed:false,before:structuredClone(scene),node};
  event.target.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove',moveVisualDrag);
  window.addEventListener('pointerup',endVisualDrag);
  window.addEventListener('pointercancel',endVisualDrag);
}
function moveVisualDrag(event){
  if(!visualDrag||event.pointerId!==visualDrag.pointerId)return;
  const d=visualDrag,dx=(event.clientX-d.startX)/d.width,dy=(event.clientY-d.startY)/d.height;
  const next=structuredClone(d.before);
  try{
    const box=d.corner
      ?sceneBoxResize(d.original,d.corner,dx,dy,{aspectLock:event.shiftKey,minSize:.003})
      :sceneBoxMove(d.original,dx,dy);
    if(d.detached){
      const owner=next.objects.find(o=>o.id===d.id);
      owner.editorArea=box;
      if(linkVisual&&owner.hitArea){
        const original=d.before.objects.find(o=>o.id===d.id);
        const hit=deviceStageHit(presentation,d.id,original.hitArea);
        owner.hitArea=deviceNativeHit(presentation,d.id,linkedArea(d.original,box,hit));
      }
    }else moveVisual(next,d.id,d.stone?
      stonePoseFromVisibleArea(d.before.objects.find(o=>o.id===d.id).pose,box):box);
    validateScene(next);
  }catch(e){error(e);return;}
  const changedObject=next.objects.find(o=>o.id===d.id);
  const changedBefore=scene.objects.find(o=>o.id===d.id);
  const pose=changedObject.pose;
  if(JSON.stringify(d.detached?changedObject.editorArea:pose)===
     JSON.stringify(d.detached?changedBefore.editorArea:changedBefore.pose))return;
  scene=next;d.changed=true;
  const display=d.detached?changedObject.editorArea:pose;
  Object.assign(d.node.style,{left:display.x*100+'%',top:display.y*100+'%',
    width:display.width*100+'%',height:display.height*100+'%'});
  if(d.stone){
    const tight=stoneVisibleArea(pose),overlay=$('#scene-stone-visible');
    if(overlay)Object.assign(overlay.style,{left:tight.x*100+'%',top:tight.y*100+'%',
      width:tight.width*100+'%',height:tight.height*100+'%'});
  }
  status('Görsel: '+Math.round(pose.x*1000)/10+'% / '+Math.round(pose.y*1000)/10+
    '% · '+Math.round(pose.width*1000)/10+' × '+Math.round(pose.height*1000)/10+'%');
}
function endVisualDrag(event){
  if(!visualDrag||event.pointerId!==visualDrag.pointerId)return;
  const d=visualDrag;visualDrag=null;
  window.removeEventListener('pointermove',moveVisualDrag);
  window.removeEventListener('pointerup',endVisualDrag);
  window.removeEventListener('pointercancel',endVisualDrag);
  if(d.changed){recordHistory(d.before,'visual:'+d.id+':drag');changed();}
  draw();
}
function beginHitDrag(event,item,node,corner=null){
  if(hitDrag||event.button!==0||isDragLocked(item.id))return;
  event.preventDefault();event.stopPropagation();
  const viewport=$('#scene-viewport').getBoundingClientRect();
  hitDrag={id:item.id,corner,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,
    original:structuredClone(deviceStageHit(presentation,item.id,item.hitArea)),
    before:structuredClone(scene),changed:false,
    width:viewport.width,height:viewport.height,node};
  event.target.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove',moveHitDrag);
  window.addEventListener('pointerup',endHitDrag);
  window.addEventListener('pointercancel',endHitDrag);
}
function moveHitDrag(event){
  if(!hitDrag||event.pointerId!==hitDrag.pointerId)return;
  const {id,corner,original,width,height,node}=hitDrag;
  const dx=(event.clientX-hitDrag.startX)/width,dy=(event.clientY-hitDrag.startY)/height;
  const box=corner?sceneBoxResize(original,corner,dx,dy,{aspectLock:event.shiftKey,minSize:.003})
    :sceneBoxMove(original,dx,dy);
  const old=deviceStageHit(presentation,id,scene.objects.find(item=>item.id===id).hitArea);
  if(Object.keys(box).every(key=>Math.abs(old[key]-box[key])<.000000001))return;
  const next=structuredClone(hitDrag.before);
  next.objects.find(item=>item.id===id).hitArea=deviceNativeHit(presentation,id,box);
  try{validateScene(next);}catch(e){error(e);return;}
  scene=next;hitDrag.changed=true;
  Object.assign(node.style,{left:box.x*100+'%',top:box.y*100+'%',
    width:box.width*100+'%',height:box.height*100+'%'});
  status('Tıklama alanı: '+Math.round(box.x*100)+'% / '+Math.round(box.y*100)+
    '% · '+Math.round(box.width*100)+' × '+Math.round(box.height*100)+'%');
}
function endHitDrag(event){
  if(!hitDrag||event.pointerId!==hitDrag.pointerId)return;
  window.removeEventListener('pointermove',moveHitDrag);
  window.removeEventListener('pointerup',endHitDrag);
  window.removeEventListener('pointercancel',endHitDrag);
  if(hitDrag.changed){
    const id=hitDrag.id,area=deviceStageHit(presentation,id,scene.objects.find(item=>item.id===id).hitArea);
    scene=hitDrag.before;
    updateHitArea(id,area,'hit:'+id+':drag');
  }else draw();
  hitDrag=null;
}
function beginDrag(event,item){
  if((event.button!==undefined&&event.button!==0)||isDragLocked(item.target.objectId))return;
  event.preventDefault();event.stopPropagation();
  selectForDrag(item);
  const owner=object(),element=objectElements.get(owner.id),marker=markerElements.get(item.id),rect=element?.getBoundingClientRect();
  if(!rect)return;
  // Effect offsets are measured in the native frame; physical devices are
  // projected into the room. Scale pointer movement back into the same units.
  const projected=Boolean(deviceRoomBox(presentation,owner.id,roomObjects));
  const viewport=projected?$('#scene-viewport').getBoundingClientRect():null;
  const scale=projected?roomDevicePlacement(presentation,owner.id).scale:1;
  drag={id:item.id,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,
    offsetX:item.target.offset.x,offsetY:item.target.offset.y,
    width:Math.max(1,projected?viewport.width*owner.pose.width*scale:rect.width),
    height:Math.max(1,projected?viewport.height*owner.pose.height*scale:rect.height),
    before:structuredClone(scene),changed:false,marker};
  marker?.setPointerCapture?.(event.pointerId);
  window.addEventListener('pointermove',moveDrag);
  window.addEventListener('pointerup',endDrag);
  window.addEventListener('pointercancel',endDrag);
}
function moveDrag(event){
  if(!drag||event.pointerId!==drag.pointerId)return;
  const x=round(clamp(drag.offsetX+(event.clientX-drag.startX)/drag.width,-5,5));
  const y=round(clamp(drag.offsetY+(event.clientY-drag.startY)/drag.height,-5,5));
  const current=effect();
  if(!current||(current.target.offset.x===x&&current.target.offset.y===y))return;
  const next=structuredClone(scene);
  const target=next.effects.find(entry=>entry.id===drag.id);
  target.target.offset={x,y};
  try{validateScene(next);}catch(e){error(e);return;}
  scene=next;drag.changed=true;
  const owner=next.objects.find(entry=>entry.target?.id===drag.id)??next.objects.find(entry=>entry.id===target.target.objectId);
  const point=deviceStagePoint(presentation,owner.id,effectScenePoint(owner,target));
  drag.marker.style.left=`${point.x*100}%`;drag.marker.style.top=`${point.y*100}%`;
  const ox=$('#effect-offset-x'),oy=$('#effect-offset-y');
  if(ox)ox.value=String(x);if(oy)oy.value=String(y);
  status(`Kaydırma: ${x.toFixed(2)} / ${y.toFixed(2)}`);
  if(!previewFrame)previewFrame=requestAnimationFrame(()=>{previewFrame=null;bindPreview();});
}
function endDrag(event){
  if(!drag||event.pointerId!==drag.pointerId)return;
  window.removeEventListener('pointermove',moveDrag);
  window.removeEventListener('pointerup',endDrag);
  window.removeEventListener('pointercancel',endDrag);
  if(drag.changed){recordHistory(drag.before);changed();status('Efekt hedef kaydırması güncellendi.');}
  drag=null;
  draw();
}
function install(next,message,{resetHistory=false}={}){
  validateScene(next);
  if(scene)recordHistory(scene);
  scene=next;
  if(resetHistory){history.past.length=0;history.future.length=0;}
  objectId=scene.objects[0]?.id??null;
  anchorId=scene.objects[0]?.anchors[0]?.id??null;
  effectId=scene.effects.find(item=>item.target.objectId===objectId)?.id??null;
  draw();
  status(message);
}
function installPreview(packet){
  const preview=packet.previewImage;
  backgroundMeta=packet.background??null;
  backgroundOriginal=preview??'';
  screenPreset='room';
  if(backgroundMeta&&(!/^\/scene-assets\/approved\/[a-z0-9-]+\.webp$/.test(backgroundMeta.asset)
    ||backgroundMeta.aspect!==2||backgroundMeta.width!==2*backgroundMeta.height))
    throw Error('Arka plan fotoğrafının kaynak bilgileri geçersiz.');
  previewObjects=new Map();
  for(const artwork of packet.previewObjects??[]){
    const owner=packet.scene.objects.find(o=>o.id===artwork.objectId);
    const validImage=value=>typeof value==='string'&&value.length<12*1024*1024&&/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(value);
    if(!owner||previewObjects.has(owner.id)||!validImage(artwork.image)||!Array.isArray(artwork.layers)||!/^\/scene-assets\/[a-z0-9/-]+\.webp$/.test(artwork.asset))throw Error('Geçersiz nesne görseli.');
    const ids=new Set();
    for(const layer of artwork.layers){
      const b=layer.box;
      if(!owner.motionLayers?.includes(layer.id)||ids.has(layer.id)||!validImage(layer.image)||!/^\/scene-assets\/[a-z0-9/-]+\.webp$/.test(layer.asset)||!b||Object.keys(b).length!==4||!['x','y','width','height'].every(k=>Number.isFinite(b[k])&&b[k]>=0&&b[k]<=1)||b.x+b.width>1||b.y+b.height>1)throw Error('Geçersiz hareket görseli.');
      ids.add(layer.id);
    }
    previewObjects.set(owner.id,artwork);
  }
  if(preview!==undefined&&(typeof preview!=='string'||!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(preview)))throw new Error('Site önizleme görseli geçersiz.');
  assetReplacements=new Map();assetPayloads.clear();assetChoices=new Map();
  artworkSlots=new Map();
  const approvedSources=new Set([...(backgroundMeta?[backgroundMeta.asset]:[]),
    ...[...previewObjects].filter(([id])=>canCropVisual(
      packet.scene.objects.find(o=>o.id===id))).flatMap(([,art])=>[
      art.asset,...art.layers.map(layer=>layer.asset)
    ])]);
  const usedArtPaths=new Set();
  for(const record of packet.previewArt??[]){
    const validImage=value=>typeof value==='string'&&value.length<12*1024*1024
      &&/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(value);
    if(!record||!(FOCUS_OBJECT_IDS.includes(record.objectId)||record.objectId==='stone-specimen')||
      !packet.scene.objects.some(o=>o.id===record.objectId)||
      typeof record.path!=='string'||
      !/^\/scene-assets\/[a-z0-9/-]+\.webp$/.test(record.path)||
      usedArtPaths.has(record.path)||approvedSources.has(record.path)||
      typeof record.label!=='string'||record.label.length>100||
      typeof record.warning!=='string'||record.warning.length>300||
      !validImage(record.image))
      throw Error('Geçersiz ana görsel önizleme kaynağı.');
    usedArtPaths.add(record.path);approvedSources.add(record.path);
    const list=artworkSlots.get(record.objectId)??[];
    list.push({path:record.path,label:record.label,warning:record.warning,image:record.image});
    artworkSlots.set(record.objectId,list);
  }
  for(const replacement of packet.assets??[]){
    if(!replacement||typeof replacement.path!=='string'||!approvedSources.has(replacement.path)
      ||typeof replacement.dataUrl!=='string'
      ||!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(replacement.dataUrl)
      ||replacement.dataUrl.length>12*1024*1024||assetReplacements.has(replacement.path))
      throw Error('Geçersiz kaynak görsel taslağı.');
    setAssetReplacement(replacement.path,replacement.dataUrl);
  }
  siteSource=packet.siteSource===true;
  objectVisualSources=Array.isArray(packet.objectVisuals)?structuredClone(packet.objectVisuals):[];
  if(siteSource&&objectVisualSources.length){
    const known=new Set(packet.scene.objects.map(item=>item.id));
    if(objectVisualSources.length!==OBJECT_FAMILIES_V4.length||objectVisualSources.some(v=>
      !v||typeof v.id!=='string'||!known.has(v.id)||!Array.isArray(v.layers)))
      throw Error('V4 kaynak manifest envanteri eksik veya geçersiz.');
    objectFamilyReport(packet.scene,objectVisualSources);
  }
  compositionMode='off';
  sourceScene=siteSource?structuredClone(packet.scene):null;
  previewHiddenObjects.clear();previewShownObjects.clear();
  dragLockedObjects.clear();soloObjectId=null;
  presentation=validateScenePresentation(structuredClone(packet.presentation??defaultScenePresentation()));
  previewRobeVeiled=false;
  const cover=packet.cameraCover;
  if(cover!=null&&(!cover||typeof cover.videoId!=='string'||
    trustedThumbnailUrl(cover.url,cover.videoId)!==cover.url||
    typeof cover.publishedAt!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(cover.publishedAt)))
    throw Error('Geçersiz kamera afiş önizlemesi.');
  previewCameraCover=cover??null;
  activeControl=null;controlDevice='desktop';controlLanguage='tr';
  focusPreview=false;focusStage='room';
  focusTargets=new Map();
  for(const target of packet.focusTargets??[]){
    if(!FOCUS_OBJECT_IDS.includes(target.id)||focusTargets.has(target.id)||
      !Number.isFinite(target.foundation?.x)||!Number.isFinite(target.foundation?.y)||
      target.foundation.x<0||target.foundation.x>1||target.foundation.y<0||target.foundation.y>1)
      throw Error('Geçersiz odak önizleme hedefi.');
    focusTargets.set(target.id,target.foundation);
  }
  roomObjects=new Map();
  for(const record of packet.roomObjects??[]){
    if(!record||!FOCUS_OBJECT_IDS.includes(record.id)||roomObjects.has(record.id)||
       !packet.scene.objects.some(item=>item.id===record.id)||
       !['book','device'].includes(record.kind))throw Error('Geçersiz oda nesnesi.');
    if(record.kind==='book'){
      const values=[record.x,record.y,record.width,record.angle,record.surfaceScaleY];
      if(!['research-journal','community-journal'].includes(record.id)||
         typeof record.src!=='string'||!artworkSlots.get(record.id)?.some(slot=>slot.path===record.src)||
         !values.every(Number.isFinite)||record.x<0||record.x>1||record.y<0||record.y>1||
         record.width<=0||record.width>.6||Math.abs(record.angle)>45||
         record.surfaceScaleY<.65||record.surfaceScaleY>1.35)
        throw Error('Geçersiz kitap önizleme konumu.');
    }else{
      const f=record.foundation;
      if(!['camera','vefk-stand'].includes(record.id)||
         !f||!['x','y','width','height'].every(key=>Number.isFinite(f[key]))||
         f.x<0||f.x>1||f.y<0||f.y>1||f.width<=0||f.width>1||f.height<=0||f.height>1)
        throw Error('Geçersiz donanım önizleme konumu.');
    }
    roomObjects.set(record.id,record);
  }
  if(siteSource&&packet.roomObjects!==undefined&&roomObjects.size!==4)
    throw Error('Oda önizlemesi dört ana nesneyi içermeli.');
  $('#show-room-objects').disabled=!siteSource||!roomObjects.size;
  $('#advanced-settings').open=false;
  const photo=$('#scene-photo');
  photo.alt=(packet.scene?.name??'Sahne')+' arka plan görseli';
  photo.onload=()=>{
    $('#scene-viewport').style.aspectRatio=String(photo.naturalWidth/photo.naturalHeight);
    fitStage();renderBackgroundInspector();
  };
  if(!preview)$('#scene-viewport').style.aspectRatio='';
  if(preview)photo.src=backgroundMeta?replacementSource(backgroundMeta.asset,preview):preview;
  else photo.removeAttribute('src');
  roomDetails?.destroy();
  roomDetails=null;
  if(siteSource&&backgroundMeta?.roomDetails){
    const art=backgroundMeta.roomDetails;
    if(Object.keys(roomDetailArt).some(key=>typeof art[key]!=='string'||
      art[key].length>1024*1024||!/^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(art[key])))
      throw Error('Akvaryumun önizleme kaynağı geçersiz.');
    roomDetails=mountRoomDetails(detailLayer,art);
  }
  photo.hidden=!preview||!showPhoto;
  $('#scene-viewport').classList.toggle('has-photo',Boolean(preview)&&showPhoto);
  $('#visual-edit-mode').disabled=!siteSource&&!packet.genericEditable;
  $('#show-photo').disabled=!preview;
  $('#visual-edit-mode').title='Bağımsız görsel katmanlarını sürükleyerek konumlandır. Efekt hedeflerini ayrıca değiştirebilirsin.';
}
function loadText(text,message,options){
  const next=importProject(text);
  if(!isObjectScene(next))throw new Error('Bu düzenleyici yalnız version 2 objectScene sahnelerini açar; v1 fotoğraf dosyası kabul edilmez.');
  install(next,message,options);
}
function travel(direction){
  if(!scene)return;
  const next=history[direction]({scene,presentation,assets:currentAssetRefs()});
  scene=validateScene(next.scene);
  presentation=validateScenePresentation(next.presentation);
  restoreAssetRefs(next.assets);
  if(!scene.objects.some(o=>o.id===objectId))objectId=scene.objects[0]?.id??null;
  if(!scene.effects.some(e=>e.id===effectId))effectId=scene.effects.find(e=>e.target.objectId===objectId)?.id??null;
  anchorId=scene.objects.find(o=>o.id===objectId)?.anchors[0]?.id??null;
  draw();
  pruneArtworkHistory();
  status(direction==='undo'?'Geri alındı.':'Yinelendi.');
  changed();
}

for(const [type,info]of Object.entries(objectEffectRegistry)){
  $('#add-effect-type').append(el('option',{value:type,text:info.label}));
}
$('#add-effect').onclick=()=>{
  const owner=object(),point=anchor();
  if((siteSource&&owner?.kind!=='artwork')||!owner||!point)return;
  const type=$('#add-effect-type').value;
  mutate(s=>{
    const id=uniqueEffectId(type);
    if(objectEffectRegistry[type].output==='motion'&&!owner.motionLayers?.length)throw Error('Nesnede önce hareketli katman kimliği tanımlayın.');
    s.effects.push({id,type,target:{kind:'sceneObject',objectId:owner.id,anchorId:point.id,...(objectEffectRegistry[type].output==='motion'?{layerId:owner.motionLayers[0]}:{}),offset:{x:0,y:0},scale:1,depth:0},enabled:true,seed:`${type}-${uid().slice(0,8)}`,params:defaultObjectParams(type)});
    effectId=id;
  });
};
async function localImageToWebp(file,selected,pathOverride=''){
  const target=pathOverride||selected?.path||'/scene-assets/custom/new-artwork.webp';
  if(selected?.image&&/^\/scene-assets\/(?:books|camera|vefk)\//.test(selected.path)
    &&!/^\/scene-assets\/books\/scene-closed\/(?:evren|topluluk)-master-closed(?:-en)?\.webp$/.test(selected.path)){
    const bitmap=await createImageBitmap(file);
    try{
      const reference=new Image();
      reference.src=selected.image;
      await reference.decode();
      const drift=Math.abs((bitmap.width/bitmap.height)/(reference.naturalWidth/reference.naturalHeight)-1);
      if(drift>.1)throw Error('Bu fiziksel görselin en/boy oranı orijinal dosyayla uyumlu olmalı.');
    }finally{bitmap.close();}
  }
  const result=await adaptSceneImage(file,target,imageOptimizationSettings);
  latestImageReport={path:target,report:result.report};
  return result.dataUrl;
}
if($('#add-artwork')&&$('#new-artwork-file')){
$('#add-artwork').onclick=()=>$('#new-artwork-file').click();
$('#new-artwork-file').onchange=async event=>{
  const file=event.target.files?.[0];event.target.value='';
  if(!file)return;
  try{
    const dataUrl=await localImageToWebp(file,null,'/scene-assets/custom/new-artwork.webp');
    const image=new Image();image.src=dataUrl;await image.decode();
    const id='artwork-'+uid().replaceAll('-','').slice(0,12);
    const asset='/scene-assets/custom/'+id+'.webp';
    if(latestImageReport)latestImageReport.path=asset;
    const aspect=image.naturalWidth/image.naturalHeight;
    const width=.16,height=round(clamp(width*scene.viewport.width/scene.viewport.height/aspect,.03,.45));
    const name=file.name.replace(/\.[^.]+$/,'').trim().slice(0,80)||'Görsel nesne';
    const item={id,name,kind:'artwork',visible:true,visual:{asset},
      pose:{x:round(.5-width/2),y:round(.5-height/2),width,height,rotation:0,depth:15},
      motionLayers:[],anchors:[{id:'center',x:.5,y:.5}]};
    const beforeAssets=currentAssetRefs();
    previewObjects.set(id,{objectId:id,asset,image:dataUrl,layers:[]});
    setAssetReplacement(asset,dataUrl);
    const ok=mutate(s=>{s.objects.push(item);objectId=id;effectId=null;},'object:create:'+id,beforeAssets);
    if(!ok){previewObjects.delete(id);assetReplacements.delete(asset);return;}
    selectObject(id);setInspectorTab('visual');
    status('Yeni görsel nesne taslağa eklendi. '+summarizeSceneImage(latestImageReport?.report)+' Kaydet → Siteye hazırla.');
  }catch(e){error(e);}
};
}
if($('#visual-layer-file'))$('#visual-layer-file').onchange=async event=>{
  const file=event.target.files?.[0];event.target.value='';
  const item=object();
  if(!file||item?.kind!=='artwork')return;
  try{
    if((item.visual.layers??[]).length>=8)throw Error('En fazla sekiz katman eklenebilir.');
    const dataUrl=await localImageToWebp(file,null,'/scene-assets/custom/new-layer.webp');
    const id='layer-'+uid().replaceAll('-','').slice(0,8);
    const asset='/scene-assets/custom/'+item.id+'-'+id+'.webp';
    if(latestImageReport)latestImageReport.path=asset;
    const box={x:0,y:0,width:1,height:1};
    const preview=previewObjects.get(item.id);
    if(!preview)throw Error('Görsel önizlemesi bulunamadı.');
    const beforeAssets=currentAssetRefs();
    preview.layers.push({id,asset,box:{...box},image:dataUrl});
    setAssetReplacement(asset,dataUrl);
    const ok=mutate(s=>{
      const target=s.objects.find(o=>o.id===item.id);
      target.visual.layers??=[];
      target.visual.layers.push({id,asset,box});
      target.motionLayers.push(id);
    },'layer:'+item.id+':create',beforeAssets);
    if(!ok){preview.layers.pop();assetReplacements.delete(asset);return;}
    $('#visual-layers-settings').open=true;
    status('Görsel alt katmanı eklendi. '+summarizeSceneImage(latestImageReport?.report));
  }catch(e){error(e);}
};
if($('#scene-background-file'))$('#scene-background-file').onchange=async event=>{
  const file=event.target.files?.[0];event.target.value='';
  if(!file)return;
  try{
    if(!backgroundMeta)throw Error('Arka plan kaynağı bağlı değil.');
    const bitmap=await createImageBitmap(file);
    try{
      if(bitmap.width!==bitmap.height*2||bitmap.width<1024)
        throw Error('Oda fotoğrafı 2:1 oranında ve en az 1024 piksel genişliğinde olmalı. Nesne koordinatları böyle korunur.');
    }finally{bitmap.close();}
    const dataUrl=await localImageToWebp(file,null,backgroundMeta.asset);
    const img=new Image();img.src=dataUrl;await img.decode();
    if(img.naturalWidth!==img.naturalHeight*2||img.naturalWidth<1024)
      throw Error('WebP dönüşümü sonrası fotoğrafın 2:1 oranı korunmalı.');
    recordHistory(scene,'asset:'+backgroundMeta.asset+':import');
    setAssetReplacement(backgroundMeta.asset,dataUrl);
    syncBackgroundPhoto();draw();pruneArtworkHistory();changed();
    status('Arka plan görseli taslağa alındı. '+summarizeSceneImage(latestImageReport?.report)+' Kaydet → Yerelde hazırla.');
  }catch(e){error(e);}
};
$('#visual-source-file').onchange=async event=>{
  const file=event.target.files?.[0],selected=selectedVisualAsset(object());
  event.target.value='';
  if(!file)return;
  try{
    if(!selected)throw Error('Değiştirilebilir bir görsel seçin.');
    const dataUrl=await localImageToWebp(file,selected);
    recordHistory(scene,'asset:'+selected.path+':import');
    setAssetReplacement(selected.path,dataUrl);
    changed();draw();pruneArtworkHistory();
    status('Görsel taslakta değiştirildi. '+summarizeSceneImage(latestImageReport?.report)+' Kaydet → Siteye hazırla.');
  }catch(e){error(e);}
};
$('#object-filter').onchange=event=>{objectFilter=event.target.value;renderLists();};
if($('#object-search')){
  $('#object-search').addEventListener('input',renderLists);
  for(const tab of root.querySelectorAll('[data-inspector-tab]'))tab.addEventListener('click',()=>setInspectorTab(tab.dataset.inspectorTab));
  const toggleSide=(side)=>{root.classList.toggle('scene-'+side+'-collapsed');fitStage();};
  $('#scene-toggle-tree').onclick=()=>toggleSide('tree');
  $('#scene-toggle-inspector').onclick=()=>toggleSide('inspector');
  const menu=$('#scene-context-menu');
  const closeMenu=()=>{menu.hidden=true;menu.replaceChildren();};
  const addMenuAction=(label,action)=>menu.append(el('button',{type:'button',role:'menuitem',text:label,onclick:()=>{closeMenu();action();}}));
  root.addEventListener('contextmenu',event=>{
    if(!event.target.closest('.scene-stage-well, #object-list'))return;
    if(event.target.closest('input,textarea,select'))return;
    event.preventDefault();closeMenu();
    const objectHit=event.target.closest('[data-tree-object],[data-room-object],[data-hit-object],.scene-object');
    const effectHit=event.target.closest('[data-tree-effect],.scene-marker');
    const selectedEffect=effectHit?.dataset.treeEffect??(effectHit?.classList.contains('scene-marker')?effectHit.id.slice('marker-'.length):null);
    const selectedObject=objectHit?.dataset.treeObject??objectHit?.dataset.roomObject??objectHit?.dataset.hitObject??(objectHit?.classList.contains('scene-object')?objectHit.id.slice('stage-object-'.length):null);
    const selected=selectedEffect?scene.effects.find(e=>e.id===selectedEffect):null;
    const owner=selected?scene.objects.find(o=>o.id===selected.target.objectId):scene.objects.find(o=>o.id===selectedObject);
    if(selected){
      addMenuAction('Efekti seç',()=>{selectEffect(selected.id);setInspectorTab('effect');});
      addMenuAction('Efekt hedefini taşı',()=>{selectEffect(selected.id);setEditMode('effect');});
      addMenuAction(selected.enabled?'Efekti kapat':'Efekti aç',()=>mutate(s=>{s.effects.find(e=>e.id===selected.id).enabled=!selected.enabled;}));
      addMenuAction('Efekti dene',()=>{selectEffect(selected.id);if(effectTrigger(selected)==='pulse')bindPreview(selected.id);else previewHandle?.triggerEffect(selected.id);});
    }else if(owner){
      addMenuAction(owner.name+' · Özellikler',()=>{selectObject(owner.id);setInspectorTab('visual');});
      addMenuAction('Tuvalde bul',()=>{
        selectObject(owner.id);
        requestAnimationFrame(()=>{
          const target=root.querySelector('[data-room-object="'+CSS.escape(owner.id)+'"]')??
            objectElements.get(owner.id);
          target?.scrollIntoView({block:'nearest',inline:'nearest'});
        });
      });
      // Click-through selection: list every eligible overlapping stage object.
      // The hit box/proxy can cover real artwork, so never guess from z-index alone.
      if(event.target.closest('.scene-stage-well')){
        const underneath=[...new Set(document.elementsFromPoint(event.clientX,event.clientY)
          .map(element=>element.closest?.('[data-room-object],[data-hit-object],.scene-object'))
          .filter(Boolean).map(element=>element.dataset.roomObject??element.dataset.hitObject??
            element.dataset.sceneObject).filter(Boolean))];
        for(const id of underneath.filter(id=>id!==owner.id&&!hiddenInRoom(id)).slice(0,7)){
          const candidate=scene.objects.find(entry=>entry.id===id);
          if(candidate)addMenuAction('Alt katman · '+candidate.name,()=>selectObject(candidate.id));
        }
      }
      addMenuAction(soloObjectId===owner.id?'Tüm nesneleri göster':'Yalnız bu nesneyi göster',()=>toggleSoloObject(owner.id));
      addMenuAction(isDragLocked(owner.id)?'Sürükleme kilidini aç':'Sürüklemeyi kilitle',()=>toggleDragLock(owner.id));
      addMenuAction(hiddenInRoom(owner.id)?'Önizlemede göster':'Yalnız önizlemede gizle',()=>togglePreviewObject(owner.id));
      if(siteSource&&FOCUS_OBJECT_IDS.includes(owner.id))
        addMenuAction(presentation.objects[owner.id].roomVisible===false?'Sitede göster':'Sitede gizle',
          ()=>{previewHiddenObjects.delete(owner.id);previewShownObjects.delete(owner.id);
            mutatePresentation(next=>{next.objects[owner.id].roomVisible=next.objects[owner.id].roomVisible===false;},
              'presentation:'+owner.id+':roomVisible');});
      if(editableVisual(owner)||roomObjects.has(owner.id))
        addMenuAction('Görseli düzenle',()=>{selectObject(owner.id);setEditMode('visual');});
      if(owner.hitArea)addMenuAction('Tıklama alanını düzenle',()=>{
        selectObject(owner.id);setEditMode('hit');$('#hit-area-settings').open=true;
      });
      if(canSyncVisualArea(owner))addMenuAction('Nesne alanını tıklama alanına eşitle',
        ()=>{selectObject(owner.id);syncArea(owner.id,'visual-from-hit');});
      if(owner.hitArea)addMenuAction('Tıklama alanını nesne alanına eşitle',
        ()=>{selectObject(owner.id);syncArea(owner.id,'hit-from-visual');});
      if(scene.effects.some(fx=>fx.target.objectId===owner.id))
        addMenuAction('Efekt hedeflerini düzenle',()=>{selectObject(owner.id);setEditMode('effect');});
      if(editableVisual(owner)&&visualAssetSlots(owner).length)
        addMenuAction('Kaynak görsel',()=>{selectObject(owner.id);setInspectorTab('visual');$('#visual-source-settings').open=true;});
      if(owner.kind==='artwork'){
        addMenuAction('Nesneyi çoğalt',()=>duplicateArtwork(owner));
        addMenuAction('Nesneyi sil',()=>{
          selectObject(owner.id);
          $('#delete-artwork')?.click();
        });
      }
      if(!siteSource||owner.kind==='artwork')
        addMenuAction(owner.visible?'Nesneyi gizle':'Nesneyi göster',
          ()=>mutate(s=>{s.objects.find(o=>o.id===owner.id).visible=!owner.visible;}));
    }else{
      addMenuAction('Sahne ayarları',()=>$('#open-background').click());
      addMenuAction('Seçim modu',()=>setEditMode('select'));
      if(soloObjectId)addMenuAction('Tüm nesneleri göster',()=>toggleSoloObject(soloObjectId));
      addMenuAction('Sahneye sığdır',()=>setZoom(1));
      addMenuAction('Efekt hedeflerini göster/gizle',()=>$('#show-markers').click());
      addMenuAction('Tıklama alanlarını göster/gizle',()=>$('#show-hit-areas').click());
    }
    const bounds=root.getBoundingClientRect();
    menu.hidden=false;
    const left=Math.min(event.clientX-bounds.left,Math.max(0,bounds.width-menu.offsetWidth-8));
    const top=Math.min(event.clientY-bounds.top,Math.max(0,bounds.height-menu.offsetHeight-8));
    Object.assign(menu.style,{left:left+'px',top:top+'px'});
    menu.querySelector('button')?.focus({preventScroll:true});
  });
  root.addEventListener('pointerdown',event=>{if(!menu.hidden&&!menu.contains(event.target))closeMenu();});
  root.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!menu.hidden){event.preventDefault();closeMenu();return;}
    if(event.target.closest('input,textarea,select,[contenteditable="true"]')||
       event.ctrlKey||event.metaKey||event.altKey||$('#scene-real-preview-dialog')?.open)return;
    const shortcuts={v:'select',g:'visual',a:'hit',h:'effect'};
    const mode=shortcuts[event.key.toLocaleLowerCase('tr')];
    if(mode&&$('#hit-edit-mode')){event.preventDefault();setEditMode(mode);}
    else if(event.key==='Escape'&&editMode!=='select'){event.preventDefault();setEditMode('select');}
  });
}

const panelTabs=[...root.querySelectorAll('[data-mobile-panel]')];
for(const tab of panelTabs){
  tab.onclick=()=>{
    surface.dataset.panel=tab.dataset.mobilePanel;
    for(const item of panelTabs){item.setAttribute('aria-selected',String(item===tab));item.tabIndex=item===tab?0:-1;}
  };
  tab.onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=panelTabs[event.key==='Home'?0:event.key==='End'?panelTabs.length-1:(panelTabs.indexOf(tab)+1)%panelTabs.length];
    next.click();next.focus();
  };
}
$('#scene-name').onchange=event=>mutate(s=>{s.name=event.target.value;});
$('#scene-seed').onchange=event=>mutate(s=>{s.seed=event.target.value;});
$('#undo').onclick=()=>travel('undo');
$('#redo').onclick=()=>travel('redo');
$('#play').onclick=()=>{
  playing=!playing;
  syncRoomDetails();
  previewHandle?.setPaused(!playing);
  $('#play').textContent=playing?'Ⅱ Duraklat':'▶ Oynat';
  $('#play').setAttribute('aria-pressed',String(playing));
  status(playing?'Önizleme oynatılıyor.':'Önizleme duraklatıldı; sahne değişiklikleri yine doğrulanır.');
};
if($('#scene-global-screen-preset'))$('#scene-global-screen-preset').onchange=event=>{
  applyScreenProfile(event.target.value);
};
if($('#scene-control-quick'))$('#scene-control-quick').onclick=()=>openLanguageInspector();
if($('#scene-real-quick'))$('#scene-real-quick').onclick=()=>void captureRealWeb();
if($('#open-background'))$('#open-background').onclick=()=>{
  setInspectorTab('background');
  if(root.classList.contains('scene-inspector-collapsed')){
    root.classList.remove('scene-inspector-collapsed');
    fitStage();
  }
};
$('#show-photo').onclick=()=>{
  showPhoto=!showPhoto;
  syncRoomDetails();
  $('#scene-photo').hidden=!showPhoto;
  $('#scene-viewport').classList.toggle('has-photo',showPhoto);
  $('#show-photo').setAttribute('aria-pressed',String(showPhoto));
};
$('#show-room-objects').onclick=()=>{
  showRoomObjects=!showRoomObjects;
  $('#show-room-objects').setAttribute('aria-pressed',String(showRoomObjects));
  $('#scene-viewport').classList.toggle('hide-room-objects',!showRoomObjects);
  renderRoomObjects();
};
$('#show-object-areas').onclick=()=>{
  const hidden=$('#scene-viewport').classList.toggle('hide-object-areas');
  $('#show-object-areas').setAttribute('aria-pressed',String(!hidden));
};
$('#show-hit-areas').onclick=()=>{
  const hidden=$('#scene-viewport').classList.toggle('hide-hit-areas');
  $('#show-hit-areas').setAttribute('aria-pressed',String(!hidden));
};
$('#show-effects').onclick=()=>{
  showEffects=!showEffects;previewHandle?.setEnabled(showEffects);
  syncRoomDetails();
  $('#show-effects').setAttribute('aria-pressed',String(showEffects));
};
$('#show-markers').onclick=()=>{
  const hidden=$('#scene-viewport').classList.toggle('hide-effect-markers');
  $('#show-markers').setAttribute('aria-pressed',String(!hidden));
};
// Editor-only interaction state. No mode is serialized into the scene or published.
function setEditMode(next,{announce=true}={}){
  editMode=sceneEditMode(next);
  visualMode=editMode==='visual'; // compatibility with book, device and switch dragging
  const viewport=$('#scene-viewport');
  viewport.classList.toggle('visual-edit-mode',visualMode);
  viewport.dataset.editMode=editMode;
  surface.dataset.editMode=editMode;
  for(const [id,mode] of [['select-mode','select'],['visual-edit-mode','visual'],
      ['hit-edit-mode','hit'],['effect-edit-mode','effect']]){
    const control=$('#'+id);
    if(control)control.setAttribute('aria-pressed',String(mode===editMode));
  }
  if(overlayBeforeClean&&editMode!=='select')$('#scene-clean-preview')?.click();
  if(editMode==='hit'){
    if($('#show-hit-areas')?.getAttribute('aria-pressed')==='false')$('#show-hit-areas').click();
    setInspectorTab('visual');
    if($('#hit-area-settings'))$('#hit-area-settings').open=true;
  }
  if(editMode==='effect'){
    if($('#show-markers')?.getAttribute('aria-pressed')==='false')$('#show-markers').click();
    setInspectorTab('effect');
  }
  if(editMode==='visual')setInspectorTab('visual');
  if(scene)draw();
  if(announce){
    const names={select:'Seçim · sürükleme kapalı',visual:'Görsel · sürükle, köşelerden boyutlandır',
      hit:'Tıklama alanı · kutuyu ve köşelerini sürükle',
      effect:'Efekt hedefi · numaralı işaretleri sürükle'};
    status(names[editMode]);
  }
}
if($('#select-mode'))$('#select-mode').onclick=()=>setEditMode('select');
$('#visual-edit-mode').onclick=()=>setEditMode(editMode==='visual'?'select':'visual');
if($('#hit-edit-mode'))$('#hit-edit-mode').onclick=()=>setEditMode(editMode==='hit'?'select':'hit');
if($('#effect-edit-mode'))$('#effect-edit-mode').onclick=()=>setEditMode(editMode==='effect'?'select':'effect');
let overlayBeforeClean=null;
if($('#scene-clean-preview'))$('#scene-clean-preview').onclick=()=>{
  const overlays=['show-object-areas','show-hit-areas','show-markers'];
  if(!overlayBeforeClean){
    overlayBeforeClean={states:overlays.map(id=>$('#'+id).getAttribute('aria-pressed')==='true'),plan:compositionMode};
    overlays.forEach(id=>{if($('#'+id).getAttribute('aria-pressed')==='true')$('#'+id).click();});
    compositionMode='off';renderCompositionGuide();
  }else{
    overlays.forEach((id,index)=>{
      if(($('#'+id).getAttribute('aria-pressed')==='true')!==overlayBeforeClean.states[index])$('#'+id).click();
    });
    compositionMode=overlayBeforeClean.plan;renderCompositionGuide();
    overlayBeforeClean=null;
  }
  $('#scene-clean-preview').setAttribute('aria-pressed',String(Boolean(overlayBeforeClean)));
  $('#scene-clean-preview').textContent=overlayBeforeClean?'İşaretleri göster':'Temiz görünüm';
};
function setZoom(value){
  zoom=clamp(value,.5,3);
  $('#zoom-fit').textContent=Math.round(zoom*100)+'%';
  $('#zoom-out').disabled=zoom<=.5;
  $('#zoom-in').disabled=zoom>=3;
  fitStage();
}
for(const button of root.querySelectorAll('#scene-focus-toolbar [data-focus-state]')){
  button.onclick=()=>{
    focusStage=button.dataset.focusState;focusPreview=focusStage!=='room';draw();
  };
}
if($('#focus-preview-device'))$('#focus-preview-device').onchange=event=>{
  presentationDevice=event.target.value;
  applyScreenProfile(presentationDevice==='mobile'?'390x844':'1366x768');
};
async function captureRealWeb(){
  if(!options.onCapture||captureRunning||!siteSource||
      !FOCUS_OBJECT_IDS.includes(objectId))return;
  const dialog=$('#scene-real-preview-dialog'),photo=$('#scene-real-preview-image');
  const message=$('#scene-real-preview-message'),meta=$('#scene-real-preview-meta');
  if(!dialog||!photo)return;
  const request={...sceneSnapshot(),objectId,stage:focusStage,device:presentationDevice};
  const sequence=++captureSequence;
  closeRealSession();
  captureRunning=true;
  photo.hidden=true;photo.removeAttribute('src');
  message.hidden=false;
  message.textContent='Gerçek web bileşenleri yerel tarayıcıda açılıyor…';
  meta.textContent='Yalnız anlık taslak yerleşimi · sentetik metin/video test verisi · ağ aktarımı yok';
  if(!dialog.open)dialog.showModal();
  renderFocusToolbar();
  try{
    const output=await options.onCapture(request);
    if(sequence!==captureSequence||!dialog.isConnected||!dialog.open){
      if(output?.sessionId)void options.onCaptureClose?.({sessionId:output.sessionId});
      return;
    }
    liveSessionId=typeof output.sessionId==='string'?output.sessionId:null;
    $('#scene-real-preview-navigation').hidden=!(liveSessionId&&options.onCaptureInteract);
    $('#scene-real-preview-refresh').hidden=!(liveSessionId&&options.onCaptureInteract);
    if(!/^data:image\/jpeg;base64,/.test(output.image))
      throw Error('Beklenmeyen gerçek web görüntüsü formatı.');
    photo.src=output.image;
    photo.width=output.width;photo.height=output.height;
    photo.hidden=false;message.hidden=true;
    const spill=output.overflow
      ?Math.round(Math.max(...Object.values(output.overflow)))
      :0;
    meta.textContent=output.width+'×'+output.height+' · '+output.object+
      ' · '+output.phase+(output.stage?' / '+output.stage:'')+
      (spill>0?' · '+spill+' px kadraj taşması':' · Kadraj içinde')+
      (output.temporarilyRevealed?' · Gizli nesne yalnız görüntü için gösterildi':'')+
      (output.timingSlowed?' · Geçiş yalnız yakalamada yavaşlatıldı':'')+
      (output.draftAssetsApplied?' · '+output.draftAssetLoads?.length+'/'+output.draftAssetsApplied+' taslak görsel kullanıldı':'')+
      ' · SENTETİK İÇERİK · '+output.note;
  }catch(reason){
    if(sequence===captureSequence&&dialog.isConnected){
      message.hidden=false;
      message.textContent='Gerçek web görüntüsü alınamadı: '+(reason?.message??String(reason));
    }
  }finally{
    captureRunning=false;renderFocusToolbar();
  }
}
function closeRealSession(){
  const id=liveSessionId;liveSessionId=null;
  if(id)void Promise.resolve(options.onCaptureClose?.({sessionId:id})).catch(()=>{});
  $('#scene-real-preview-navigation').hidden=true;
  $('#scene-real-preview-refresh').hidden=true;
}
async function interactRealWeb(action){
  if(!liveSessionId||captureRunning||!options.onCaptureInteract)return;
  const token=liveSessionId,dialog=$('#scene-real-preview-dialog');
  const message=$('#scene-real-preview-message'),photo=$('#scene-real-preview-image');
  captureRunning=true;message.hidden=false;
  message.textContent='Gerçek web etkileşimi işleniyor…';
  renderFocusToolbar();
  try{
    const next=await options.onCaptureInteract({sessionId:token,...action});
    if(liveSessionId!==token||!dialog.open)return;
    if(!/^data:image\/jpeg;base64,/.test(next.image))
      throw Error('Gerçek web oturumundan geçersiz kare alındı.');
    photo.src=next.image;
    photo.width=next.width;photo.height=next.height;
    message.hidden=true;
    const text=$('#scene-real-preview-meta').textContent;
    const info=' · Web durumu: '+next.phase+(next.stage?' / '+next.stage:'');
    const start=text.indexOf(' · Web durumu:');
    $('#scene-real-preview-meta').textContent=(start>=0?text.slice(0,start):text)+info;
  }catch(reason){
    if(liveSessionId===token){
      message.hidden=false;
      message.textContent='Oturum yenilenemedi: '+(reason?.message??String(reason));
      closeRealSession();
    }
  }finally{captureRunning=false;renderFocusToolbar();}
}
$('#focus-real-capture')?.addEventListener('click',()=>void captureRealWeb());
const realDialog=$('#scene-real-preview-dialog');
$('#scene-real-preview-close')?.addEventListener('click',()=>realDialog?.close());
$('#scene-real-preview-refresh')?.addEventListener('click',()=>void interactRealWeb({action:'refresh'}));
$('#scene-real-preview-image')?.addEventListener('click',event=>{
  if(!liveSessionId)return;
  const photo=event.currentTarget,rect=photo.getBoundingClientRect();
  if(!(rect.width>0&&rect.height>0))return;
  const x=Math.floor((event.clientX-rect.left)/rect.width*photo.width);
  const y=Math.floor((event.clientY-rect.top)/rect.height*photo.height);
  void interactRealWeb({action:'click',x,y});
});
realDialog?.addEventListener('keydown',event=>{
  if(!liveSessionId||!['Escape','ArrowLeft','ArrowRight','PageUp','PageDown'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();
  void interactRealWeb({action:'key',key:event.key});
});
realDialog?.addEventListener('close',()=>{
  captureSequence++;
  closeRealSession();
});
if($('#scene-plan-toggle'))$('#scene-plan-toggle').onclick=()=>{
  if(!siteSource||!backgroundMeta)return;
  compositionMode=COMPOSITION_MODES[(COMPOSITION_MODES.indexOf(compositionMode)+1)%COMPOSITION_MODES.length];
  renderCompositionGuide();
  status(compositionMode==='off'
    ?'Yerleşim planı kapatıldı.'
    :'Yerleşim planı: güncel taslak nesne alanları gösteriliyor. Yalnız Studio kılavuzudur; görsel veya site verisi oluşturmaz.');
};
$('#zoom-out').onclick=()=>setZoom(round(zoom-.25));
$('#zoom-in').onclick=()=>setZoom(round(zoom+.25));
$('#zoom-fit').onclick=()=>setZoom(1);
root.querySelector('.scene-stage-well').addEventListener('wheel',event=>{
  if(!(event.ctrlKey||event.metaKey))return;
  event.preventDefault();setZoom(round(zoom+(event.deltaY<0?.25:-.25)));
},{passive:false});
function fitStage(){
  layoutSceneViewport({
    well:root.querySelector('.scene-stage-well'),photo:$('#scene-photo'),
    frame:$('#scene-screen-preview'),viewport:$('#scene-viewport'),
    backgroundMeta,scene,screenPreset,screenWidth,screenHeight,zoom
  });
}
const stageResizeObserver=new ResizeObserver(fitStage);stageResizeObserver.observe(root.querySelector('.scene-stage-well'));
disposers.push(()=>stageResizeObserver.disconnect());
if(standalone){
$('#export').onclick=()=>{
  try{
    if(!scene)throw new Error('Önce sahne yükleyin.');
    const text=exportProject(validateScene(scene));
    if(new TextEncoder().encode(text).length>MAX_FILE_BYTES)throw new Error('Dışa aktarım 25 MB sınırını aşıyor.');
    download(text,'birdesengor-study-v2.scene.json');
    status('V2 JSON indirildi.');
  }catch(e){error(e);}
};
$('#open-project').onclick=()=>$('#project-file').click();
$('#project-file').onchange=async event=>{
  const file=event.target.files[0];if(!file)return;
  try{
    if(file.size>MAX_FILE_BYTES)throw new Error('Dosya 25 MB sınırını aşıyor.');
    loadText(await readFile(file),'V2 proje açıldı.');
  }catch(e){error(e);}finally{event.target.value='';}
};
$('#reset').onclick=async()=>{
  try{
    const response=await fetch('/examples/birdesengor-v2.scene.json');
    if(!response.ok)throw new Error('Yerel V2 fikstürü okunamadı.');
    loadText(await response.text(),'Yerel V2 fikstürü yüklendi.');
  }catch(e){error(e);}
};
}
const onEditorKeydown=event=>{
  if(!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='z'||event.target.matches('input,select,textarea'))return;
  event.preventDefault();travel(event.shiftKey?'redo':'undo');
};
document.addEventListener('keydown',onEditorKeydown);disposers.push(()=>document.removeEventListener('keydown',onEditorKeydown));
const statusInterval=setInterval(()=>{
  const info=previewHandle?.inspect();
  const overlays=info?.overlays??[];
  const running=overlays.some(item=>item.running);
  const frames=overlays.reduce((sum,item)=>sum+item.frames,0);
  const pixels=overlays.reduce((sum,item)=>sum+item.pixelCount,0);
  $('#preview-status').textContent=!scene?'Sahne yok':info?.unresolved?.length?`Eksik nesne: ${info.unresolved.join(', ')}`:`${running?'Çalışıyor':'Duraklatıldı'} · ${frames} kare · ${Math.round(pixels/1000)}k piksel`;
},600);disposers.push(()=>clearInterval(statusInterval));

// Small read-only surface for local browser smoke tests; never part of the JSON.
const sceneSnapshot=()=>{
  validateScene(scene);
  return {scene:structuredClone(scene),
    assets:currentAssetRefs().map(([path,version])=>({path,dataUrl:assetPayloads.get(version)})),
    presentation:structuredClone(presentation)};
};
window.__sceneEditor={
  getScene:()=>scene?structuredClone(scene):null,
  snapshot:sceneSnapshot,
  inspect:()=>previewHandle?.inspect()??null,
  selectObject,
  selectEffect,
  zoom:()=>zoom,
};

return {
  load(packet){
    const next=importProject(JSON.stringify(packet.scene));
    if(!isObjectScene(next))throw Error('Bu düzenleyici yalnız V2 sahnelerini açar.');
    installPreview(packet);
    loadText(JSON.stringify(packet.scene),'Sahne hazır.',{resetHistory:true});
    if($('#select-mode'))setEditMode('select',{announce:false});
  },
  snapshot(){
    validateScene(scene);
    const assets=currentAssetRefs().map(([path,version])=>({path,dataUrl:assetPayloads.get(version)}));
    return {scene:structuredClone(scene),assets,presentation:structuredClone(presentation)};
  },
  destroy(){
    roomDetails?.destroy();
    detailLayer.remove();
    captureSequence++;
    closeRealSession();
    $('#scene-real-preview-dialog')?.close();
    previewHandle?.destroy();previewHandle=null;
    if(previewFrame)cancelAnimationFrame(previewFrame);
    window.removeEventListener('pointermove',moveDrag);window.removeEventListener('pointerup',endDrag);window.removeEventListener('pointercancel',endDrag);
    window.removeEventListener('pointermove',moveVisualDrag);window.removeEventListener('pointerup',endVisualDrag);window.removeEventListener('pointercancel',endVisualDrag);
    window.removeEventListener('pointermove',moveHitDrag);window.removeEventListener('pointerup',endHitDrag);window.removeEventListener('pointercancel',endHitDrag);
    for(const dispose of disposers)dispose();
    if(window.__sceneEditor?.getScene)delete window.__sceneEditor;
  },
};
}
