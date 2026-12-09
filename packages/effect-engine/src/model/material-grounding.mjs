// A single geometry source for physical material-to-surface shadows.
// Coordinates are fractions of each scene object's canonical pose, never
// fixed pixels on the room master. The floor cast travels with its object.
const shadow=(x,y,width,height,rotation,opacity)=>Object.freeze({x,y,width,height,rotation,opacity});
export const ROOM_CONTACT_SHADOWS=Object.freeze({
  'candle':shadow(.08,.79,.79,.18,0,.61),
  'stone-specimen':shadow(.10,.84,.83,.12,0,.60),
  'incense-holder':shadow(.08,.49,.87,.16,-27,.44),
  'water-basin':shadow(.06,.77,.88,.20,0,.55),
  'metal-pendulum':shadow(.18,.86,.65,.13,0,.50),
  'ceremonial-dagger':shadow(.15,.51,.70,.13,0,.36),
});
export function materialGroundingStyle(id){
  const p=ROOM_CONTACT_SHADOWS[id];
  if(!p)return null;
  return {
    position:'absolute',
    left:(p.x*100)+'%',top:(p.y*100)+'%',
    width:(p.width*100)+'%',height:(p.height*100)+'%',
    transform:'rotate('+p.rotation+'deg)',borderRadius:'50%',
    background:'radial-gradient(ellipse at 50% 50%, rgba(1,4,8,'+p.opacity+') 0%, rgba(2,5,10,'+(p.opacity*.65).toFixed(3)+') 26%, transparent 76%)',
    pointerEvents:'none',userSelect:'none',
    zIndex:0,
  };
}
export function materialToneForStudio(id,role='body'){
  // Antique brass source art is already graded. Avoid double-darkening the
  // fixed frame and pendant against the detailed rug in the room preview.
  if(id==='metal-pendulum')return 'brightness(calc(1.08 * var(--scene-material-brightness,1))) saturate(1.08) contrast(1.06) drop-shadow(0 1px 1px rgba(16,8,2,.82)) drop-shadow(0 0 1px rgba(16,8,2,.48))';
  // The robe's fabric is its main material, so its moving layer shares the
  // body grade rather than the generic darkening for secondary moving parts.
  if(role==='motion'&&id!=='ceremonial-robe')return id==='stone-specimen'
    ?'brightness(calc(.78 * var(--scene-material-brightness,1))) saturate(.78)'
    :'brightness(calc(.7 * var(--scene-material-brightness,1))) saturate(.7)';
  const profiles={
    candle:[.86,.65],'incense-holder':[.83,.67],
    'water-basin':[.86,.86],
    'guardian-sword-left':[.62,.74],'guardian-sword-right':[.62,.74],
    'stone-specimen':[.86,.7],
    'ceremonial-robe':[.62,.77],
    'ceremonial-dagger':[.78,.86],
    'archive-chest':[.73,.78],
  };
  const [brightness,saturation]=profiles[id]??[.72,.72];
  return 'brightness(calc('+brightness+' * var(--scene-material-brightness,1))) saturate('+saturation+')';
}
