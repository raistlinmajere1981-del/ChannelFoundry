// Normalized coordinates on the 2:1 room photo. Older scenes keep their original linen.
export const DEFAULT_PROJECTOR_LAYOUT=Object.freeze({x:.371,y:.159,width:.383,height:.344,beamOpacity:1});
export function projectorLayout(presentation){
  return presentation?.objects?.camera?.projection??DEFAULT_PROJECTOR_LAYOUT;
}
export function validateProjectorLayout(value){
  if(!value||Object.keys(value).sort().join('|')!==Object.keys(DEFAULT_PROJECTOR_LAYOUT).sort().join('|'))throw Error('Perde ayarları geçersiz.');
  for(const key of Object.keys(DEFAULT_PROJECTOR_LAYOUT))if(!Number.isFinite(value[key])||value[key]<0||value[key]>1)throw Error('Perde alanı: '+key);
  if(value.width<.1||value.height<.08||value.x+value.width>1.000000001||value.y+value.height>1.000000001)throw Error('Perde oda sınırları içinde olmalı.');
  return value;
}
export function projectorFocusPose(rect){
  const scale=Math.min(.89622/rect.width,.90/rect.height);
  return {x:(.5-rect.x-rect.width/2)*scale*100,y:(.5-rect.y-rect.height/2)*scale*100,scale,angle:0};
}
export function projectorRect(frame,pose,rect){
  return {left:frame.left+frame.width*(.5+(rect.x-.5)*pose.scale+pose.x/100),
    top:frame.top+frame.height*(.5+(rect.y-.5)*pose.scale+pose.y/100),
    width:frame.width*rect.width*pose.scale,height:frame.height*rect.height*pose.scale};
}
export function projectorBeam(rect,placement,foundation,lens){
  const width=foundation.width*placement.scale,height=foundation.height*placement.scale;
  const x=(placement.x-width/2+lens.x*width)*2000,y=(placement.y-height/2+lens.y*height)*1000;
  const left=rect.x*2000,right=(rect.x+rect.width)*2000,top=rect.y*1000,bottom=(rect.y+rect.height)*1000;
  const apex=x+','+y,far=x>=((left+right)/2)?left:right,near=far===left?right:left;
  return {x,y,far,top,bottom,points:apex+' '+far+','+top+' '+far+','+bottom+' '+near+','+bottom,
    opacity:rect.beamOpacity};
}
