import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_PROJECTOR_LAYOUT,projectorLayout,projectorFocusPose,projectorRect,projectorBeam} from '../src/model/projector-layout.mjs';
import {defaultScenePresentation,validateScenePresentation} from '../src/model/scene-presentation.mjs';
test('old room defaults and Mezna rectangle share validated projection and focus geometry',()=>{
 const p=defaultScenePresentation();assert.equal(projectorLayout(p),DEFAULT_PROJECTOR_LAYOUT);
 const r={x:.303,y:.286,width:.263,height:.196,beamOpacity:.82};p.objects.camera.projection=r;
 assert.equal(validateScenePresentation(p),p);
 const pose=projectorFocusPose(r),screen=projectorRect({left:0,top:0,width:2000,height:1000},pose,r);
 assert.ok(Math.abs(screen.left+screen.width/2-1000)<1e-8);
 assert.ok(Math.abs(screen.top+screen.height/2-500)<1e-8);
 assert.ok(screen.width<2000&&screen.height<1000);
 const beam=projectorBeam(r,{x:.761,y:.758,scale:.67},{width:.16,height:.21333333333333335},{x:.022,y:.109});
 assert.equal(beam.opacity,.82);assert.equal(beam.far,606);assert.equal(beam.top,286);assert.equal(beam.bottom,482);
 assert.ok(beam.points.startsWith(beam.x+','+beam.y));
 p.objects.camera.projection={...r,width:.9};assert.throws(()=>validateScenePresentation(p),/Perde/);
});
