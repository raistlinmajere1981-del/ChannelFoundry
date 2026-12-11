import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultScenePresentation,validateScenePresentation,focusProfile,FOCUS_OBJECT_IDS,aquariumSettings} from '../src/model/scene-presentation.mjs';
test('the ceiling aquarium is optional on existing presentations and validates its Studio controls',()=>{
 const scene=defaultScenePresentation();
 assert.equal(validateScenePresentation(scene).aquarium,undefined);
 for(const enabled of [false,true]){
  scene.aquarium={enabled,speed:.4,intensity:0};
  assert.equal(validateScenePresentation(scene),scene);
 }
 assert.equal(aquariumSettings(scene.aquarium).mantleSize,1);
 assert.equal(aquariumSettings(scene.aquarium).bubblesEnabled,true);
 assert.equal(aquariumSettings(scene.aquarium).bubbleDistance,42);
 assert.equal(aquariumSettings(scene.aquarium).bubbleSize,1.15);
 assert.equal(validateScenePresentation({...scene,aquarium:{...scene.aquarium,bubblesEnabled:false,bubbleIntensity:.4,bubbleFrequency:1.5}}).aquarium.bubblesEnabled,false);
 assert.deepEqual(['mantle','coil','veil'].map(k=>aquariumSettings(scene.aquarium)[k+'Count']),[1,2,1]);
 assert.equal(validateScenePresentation({...scene,aquarium:{...scene.aquarium,mantleCount:2,coilCount:4,veilCount:0}}).aquarium.coilCount,4);
 assert.equal(validateScenePresentation({...scene,aquarium:{...scene.aquarium,mantleSize:1.1,coilSpeed:.8,light:0,particles:0,body:1.2,depth:.5}}).aquarium.light,0);
 for(const change of [{bubbleDistance:11},{bubbleDistance:65},{bubbleSize:.69},{bubbleSize:1.61},{bubblesEnabled:1},{bubbleIntensity:-.1},{bubbleIntensity:1.01},{bubbleFrequency:.49},{bubbleFrequency:1.51},{mantleCount:3},{coilCount:5},{veilCount:-1},{coilCount:1.5},{mantleSize:1.16},{coilSpeed:.59},{particles:1.01},{depth:-.1},{body:NaN},{light:2},{veilSize:'1'},{enabled:1},{speed:0},{speed:1.61},{intensity:NaN},{intensity:1.51},{count:9}]){
  assert.throws(()=>validateScenePresentation({...scene,aquarium:{...scene.aquarium,...change}}));
 }
});
test('four-object presentation remains valid after live Studio calibration',()=>{
 const current=JSON.parse(readFileSync(new URL('../../../channels/birdesengor/web/src/scene/data/scene-presentation.v1.json',import.meta.url),'utf8'));
 const defaults=defaultScenePresentation();
 assert.equal(validateScenePresentation(current),current);
 assert.equal(validateScenePresentation(defaults),defaults);
 assert.deepEqual(Object.keys(current.objects).sort(),[...FOCUS_OBJECT_IDS].sort());
 for(const id of FOCUS_OBJECT_IDS)assert.equal(typeof current.objects[id].roomVisible,'boolean');
 for(const id of ['research-journal','community-journal']){
   assert.deepEqual(Object.keys(current.objects[id].closedBook).sort(),['x','y','width','angle','surfaceScaleY'].sort());
 }
 assert.equal(typeof focusProfile(current,'camera',true).nearZoom,'number');
 assert.equal(typeof focusProfile(current,'research-journal',false).roomShiftX,'number');
});
test('presentation rejects unknown ids, malformed devices, unknown controls and unsafe durations',()=>{
 const source=defaultScenePresentation();
 const changes=[
  value=>{value.sceneId='unknown';},
  value=>{value.objects.rogue=structuredClone(value.objects.camera);},
  value=>{delete value.objects.camera;},
  value=>{value.objects.camera.focusMs=100;},
  value=>{value.objects.camera.returnMs=500.4;},
  value=>{value.objects.camera.detailMs=4000;},
  value=>{value.objects['research-journal'].desktop.nearZoom=3;},
  value=>{value.objects['vefk-stand'].mobile.roomShiftY=99;},
  value=>{value.objects.camera.desktop.inject=true;},
  value=>{value.objects.camera.mobile.nearShiftX=NaN;},
  value=>{value.objects.camera.book={};},
  value=>{delete value.objects['research-journal'].book;},
  value=>{value.objects['research-journal'].book.pageRatio=1.1;},
  value=>{value.objects['research-journal'].book.mobilePageRatio=.42;},
  value=>{value.objects['research-journal'].book.depthDesktop=-1;},
  value=>{value.objects['community-journal'].book.indexes.topMobile=35;},
  value=>{value.objects['research-journal'].book.ribbon.widthMobile=100;},
  value=>{value.objects['research-journal'].book.ribbon.injected=1;},
  value=>{value.objects['community-journal'].book.turnMs=270.3;},
  value=>{value.objects['community-journal'].book.readingPadXMobile=2;},
  value=>{delete value.objects.camera.physical;},
  value=>{value.objects['vefk-stand'].physical.desktop.paperScale=1.6;},
  value=>{value.objects['vefk-stand'].physical.mobile.paperX=120;},
  value=>{value.objects.camera.physical.desktop.widthScale=1.5;},
  value=>{value.objects.camera.physical.mobile.archiveWidth=600;},
  value=>{value.objects.camera.physical.desktop.videoMinHeight=NaN;},
  value=>{value.objects.camera.physical.mobile.inject=true;},
  value=>{value.objects['vefk-stand'].physical.desktop.catalogY=-200;},
  value=>{value.objects.camera.physical.desktop.hingeAngle=45;},
  value=>{value.objects.camera.physical.desktop.coverX=120;},
  value=>{value.objects.camera.physical.mobile.coverScale=.5;},
  value=>{value.objects['vefk-stand'].physical.mobile.quillDockX=99;},
  value=>{value.objects['vefk-stand'].physical.desktop.quillRestAngle=-8;},
  value=>{value.objects['research-journal'].roomVisible='false';},
  value=>{value.objects.camera.roomVisible=0;},
  value=>{value.objects['research-journal'].closedBook.x=-1;},
  value=>{value.objects['research-journal'].closedBook.width=.9;},
  value=>{value.objects['community-journal'].closedBook.angle=90;},
  value=>{value.objects['community-journal'].closedBook.injected=true;},
  value=>{value.objects.camera.closedBook={};},
 ];
 for(const change of changes){
  const invalid=structuredClone(source);change(invalid);
  assert.throws(()=>validateScenePresentation(invalid));
 }
});

test('camera and drawing board room placement is optional, bounded and moves touch hit-area with one coordinate source',async()=>{
 const {roomDevicePlacement,defaultRoomDevicePlacement,placedDeviceHitArea}=await import('../src/model/scene-presentation.mjs');
 const config=defaultScenePresentation();
 for(const id of ['camera','vefk-stand']){
  const home=defaultRoomDevicePlacement(id);
  assert.deepEqual(roomDevicePlacement(config,id),home);
  const hit={x:home.x-.05,y:home.y-.15,width:.1,height:.3};
  assert.deepEqual(placedDeviceHitArea(config,id,hit),hit);
  config.objects[id].roomPlacement={x:home.x-.11,y:home.y+.09,scale:1.25};
  const updated=placedDeviceHitArea(config,id,hit);
  assert.ok(Math.abs(updated.x-(hit.x-.11-.0125))<.0001);
  assert.ok(Math.abs(updated.y-(hit.y+.09-.0375))<.0001);
  assert.ok(Math.abs(updated.width-.125)<1e-8);
  assert.ok(Math.abs(updated.height-.375)<1e-8);
 }
 validateScenePresentation(config);
 for(const id of ['camera','vefk-stand']){
  for(const invalid of [{x:2,y:.6,scale:1},{x:.4,y:-.1,scale:1},{x:.4,y:.4,scale:3},{x:.4,y:.4,scale:'huge'}]){
   const draft=structuredClone(config);draft.objects[id].roomPlacement=invalid;
   assert.throws(()=>validateScenePresentation(draft),id+' limits');
  }
 }
 const original=structuredClone(config);
 delete original.objects.camera.roomPlacement;
 delete original.objects['vefk-stand'].roomPlacement;
 assert.doesNotThrow(()=>validateScenePresentation(original),'legacy V4.9 data remains valid');
});
