import * as THREE from '../assets/three.module.js';

const stage=document.querySelector('#stage'),host=document.querySelector('#webgl'),fallback=document.querySelector('#fallback'),preview=document.querySelector('#upload-preview'),starter=document.querySelector('#starter'),input=document.querySelector('#image-input'),pointCount=document.querySelector('#point-count'),status=document.querySelector('#status');
const controls={depth:document.querySelector('#depth'),spread:document.querySelector('#spread'),density:document.querySelector('#density')};
const outputs={depth:document.querySelector('#depth-out'),spread:document.querySelector('#spread-out'),density:document.querySelector('#density-out')};
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)'),densityNames=['LOW','HIGH','MAX'],smallScreen=matchMedia('(max-width: 760px)').matches,lowerPower=smallScreen||(navigator.hardwareConcurrency&&navigator.hardwareConcurrency<=4);
let renderer,scene,camera,cloud,geometry,positions,restPositions,activeImage,activeSource='../assets/character.webp',depthEstimator,requestId=0,userImage=false,modelActive=false,lastFrame=0;
let rendering=false,frameWidth=2.4,frameHeight=2.65;
let yaw=.16,pitch=-.05,zoom=1,pointerDown=false,previousPointer,burst=0,density=1,targetDepth=.58,scatter=0,points=[];

function setStatus(text){status.textContent=text}
function updateReadouts(){outputs.depth.value=controls.depth.value;outputs.spread.value=controls.spread.value;outputs.density.value=densityNames[controls.density.value];targetDepth=Number(controls.depth.value)/100;scatter=Number(controls.spread.value)/100;density=Number(controls.density.value)}
function setupRenderer(){try{renderer=new THREE.WebGLRenderer({alpha:true,antialias:false,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setClearColor(0x000000,0);host.replaceChildren(renderer.domElement);scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(48,1,.1,20);camera.position.z=4.3;resize();new ResizeObserver(resize).observe(stage);addEventListener('resize',resize,{passive:true});bindInteraction();return true}catch(error){console.warn('WebGL cloud unavailable',error);fallback.hidden=false;setStatus('3D MODE UNAVAILABLE // TRY A CURRENT BROWSER');return false}}
function resize(){if(!renderer||rendering)return;const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;fitCamera()}
function fitCamera(){
  if(!camera)return;
  camera.zoom=Math.min(1,3.04/Math.max(frameHeight,frameWidth/camera.aspect));
  camera.updateProjectionMatrix();
}
function bindInteraction(){
  const fingers=new Map();
  let moved=false,span=0;
  const clampZoom=z=>Math.max(.45,Math.min(3,z));
  const distance=()=>{const [a,b]=fingers.values();return Math.hypot(a.x-b.x,a.y-b.y)};
  host.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    host.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    moved=fingers.size>1;
    if(fingers.size===2)span=distance();
  });
  host.addEventListener('pointermove',e=>{
    const p=fingers.get(e.pointerId);if(!p)return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;
    if(!moved&&Math.hypot(dx,dy)<4)return;
    moved=true;fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(fingers.size===2){const next=distance();if(span>0)zoom=clampZoom(zoom*next/span);span=next}
    else if(fingers.size===1){yaw+=dx*.006;pitch=Math.max(-.72,Math.min(.72,pitch+dy*.006))}
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])host.addEventListener(type,e=>{
    if(!fingers.delete(e.pointerId))return;
    if(type==='pointerup'&&!moved)sendSignal();
  });
  host.addEventListener('wheel',e=>{
    if(e.ctrlKey)return;
    e.preventDefault();zoom=clampZoom(zoom*Math.exp(-e.deltaY*.001));
  },{passive:false});
}
function imageFromSource(source){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=source})}
async function useImage(source,message,showPreview=false){const token=++requestId;activeSource=source;userImage=showPreview;starter.hidden=showPreview;if(showPreview){preview.src=source;preview.hidden=false}else{preview.hidden=true;preview.removeAttribute('src')}setStatus('READING IMAGE // BUILDING POINT FIELD');try{const image=await imageFromSource(source);if(token!==requestId)return;activeImage=image;fallback.hidden=true;buildCloud(image,null);setStatus(`${message} // SIGNAL READY`);if(modelActive)await applyDepth(image,source,message,token)}catch(error){console.warn('Signal Cloud image/depth error',error);if(token!==requestId)return;if(!activeImage)fallback.hidden=false;setStatus(`${message} // FLAT POINT MODE`)}}
async function applyDepth(image,source,message,token=++requestId){setStatus(`${message} // ANALYSING LOCAL DEPTH`);try{const depth=await estimateDepth(source);if(token!==requestId)return;buildCloud(image,depth);setStatus(`${message} // AI DEPTH READY`)}catch(error){console.warn('Signal Cloud depth error',error);if(token!==requestId)return;setStatus(`${message} // FLAT POINT MODE`)}}
async function estimateDepth(source){setStatus('DOWNLOADING LOCAL DEPTH ENGINE // FIRST VISIT ONLY');const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2');env.allowLocalModels=false;env.useBrowserCache=true;if(!depthEstimator)depthEstimator=await pipeline('depth-estimation','onnx-community/depth-anything-v2-small',{dtype:'q8'});setStatus('READING DEPTH LOCALLY // KEEP THIS TAB OPEN');const result=await depthEstimator(source),depth=result.predicted_depth||result.depth;if(!depth?.data||!depth?.dims)throw new Error('Depth engine returned no map');return depth}
function sampleDepth(map,u,v){if(!map)return 0;const h=map.dims.at(-2),w=map.dims.at(-1),x=Math.max(0,Math.min(w-1,Math.round(u*(w-1)))),y=Math.max(0,Math.min(h-1,Math.round(v*(h-1))));return map.data[y*w+x]}
function buildCloud(image,depthMap){const w=(lowerPower?[64,92,120]:[82,126,166])[density],h=Math.max(72,Math.min(lowerPower?170:230,Math.round(w*image.naturalHeight/image.naturalWidth))),source=document.createElement('canvas');const ratio=image.naturalWidth/image.naturalHeight;
  frameWidth=2.8*Math.min(1,ratio);frameHeight=2.8*Math.min(1,1/ratio);fitCamera();
  source.width=w;source.height=h;const context=source.getContext('2d',{willReadFrequently:true});context.drawImage(image,0,0,w,h);const pixels=context.getImageData(0,0,w,h).data,step=density===2?1:2;let min=Infinity,max=-Infinity;if(depthMap)for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){const value=sampleDepth(depthMap,x/Math.max(1,w-1),y/Math.max(1,h-1));min=Math.min(min,value);max=Math.max(max,value)}points=[];for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){const i=(y*w+x)*4;if(pixels[i+3]<90)continue;const value=depthMap?sampleDepth(depthMap,x/Math.max(1,w-1),y/Math.max(1,h-1)):0,normal=depthMap&&max>min?(value-min)/(max-min)-.5:0;points.push({x:((x+.5)/w-.5)*frameWidth,y:-((y+.5)/h-.5)*frameHeight,z:normal*1.45,r:pixels[i]/255,g:pixels[i+1]/255,b:pixels[i+2]/255,seed:Math.random()*Math.PI*2})}pointCount.textContent=`${points.length.toLocaleString()} POINTS`;mountCloud()}
function mountCloud(){if(!renderer)return;if(cloud){scene.remove(cloud);geometry.dispose();cloud.material.dispose()}geometry=new THREE.BufferGeometry();positions=new Float32Array(points.length*3);restPositions=new Float32Array(points.length*3);const colours=new Float32Array(points.length*3);points.forEach((point,index)=>{const i=index*3;restPositions[i]=positions[i]=point.x;restPositions[i+1]=positions[i+1]=point.y;restPositions[i+2]=positions[i+2]=point.z*(1+targetDepth*1.8);colours[i]=point.r;colours[i+1]=point.g;colours[i+2]=point.b});geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.BufferAttribute(colours,3));cloud=new THREE.Points(geometry,new THREE.PointsMaterial({size:.026,vertexColors:true,transparent:true,opacity:.94,depthWrite:false,sizeAttenuation:true,blending:THREE.AdditiveBlending}));scene.add(cloud)}
function sendSignal(){if(reduceMotion.matches&&!rendering){setStatus('REDUCED MOTION // RENDER TO ANIMATE');return}burst=1;setStatus('SIGNAL SENT // DRIFTING')}
function resetView(){burst=0;if(geometry){positions.set(restPositions);geometry.attributes.position.needsUpdate=true}yaw=.16;pitch=-.05;zoom=1;controls.spread.value=0;updateReadouts();setStatus('VIEW RESET // SIGNAL STABLE')}
function animate(now){requestAnimationFrame(animate);if(document.hidden||!renderer||!cloud||!geometry)return;const minFrame=lowerPower?33:16;if(now-lastFrame<minFrame)return;lastFrame=now;const drift=Math.max(scatter,burst*.48),dx=Math.cos(-.65),dy=Math.sin(-.65);if(drift===0&&cloud.userData.displaced){positions.set(restPositions);geometry.attributes.position.needsUpdate=true;cloud.userData.displaced=false}if(drift>.001){cloud.userData.displaced=true;for(let index=0;index<points.length;index++){const point=points[index],i=index*3,phase=point.seed+(reduceMotion.matches&&!rendering?0:now*.0008),side=Math.sin(point.x*4+point.y*3+point.seed)*.5+.5,amount=drift*(.25+side*.95);positions[i]=restPositions[i]+dx*amount*(1.35+Math.sin(phase)*.12);positions[i+1]=restPositions[i+1]+dy*amount*(1.35+Math.cos(phase*1.3)*.12);positions[i+2]=restPositions[i+2]+Math.sin(phase*1.7)*amount*.28}geometry.attributes.position.needsUpdate=true}cloud.rotation.set(pitch,yaw,0);cloud.scale.setScalar(zoom);burst=Math.max(0,burst-(lowerPower?.024:.012));if(burst===0&&scatter===0&&status.textContent==='SIGNAL SENT // DRIFTING')setStatus('SIGNAL STABLE');renderer.render(scene,camera)}
Object.values(controls).forEach(control=>control.addEventListener('input',()=>{const oldDensity=density;updateReadouts();if(control===controls.density&&activeImage&&oldDensity!==density)useImage(activeSource,'DENSITY UPDATED',userImage);else if(geometry&&control===controls.depth)mountCloud()}));
document.querySelector('#burst').addEventListener('click',sendSignal);document.querySelector('#reset').addEventListener('click',resetView);document.querySelector('#official').addEventListener('click',()=>useImage('../assets/character.webp','OFFICIAL SIGNAL LOADED'));document.querySelector('#depth-ai').addEventListener('click',()=>{if(!activeImage)return;modelActive=true;applyDepth(activeImage,activeSource,'AI DEPTH',requestId)});
function download(blob,name){const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)}
document.querySelector('#save-image').addEventListener('click',()=>{if(!renderer||!cloud)return;renderer.render(scene,camera);renderer.domElement.toBlob(blob=>{if(blob){download(blob,'khiangtevillain-signal-cloud.png');setStatus('PNG SAVED // YOUR DEVICE')}else setStatus('PNG EXPORT FAILED')},'image/png')});
const renderButton=document.querySelector('#save-video');
const meter=document.querySelector('#render-progress'),percent=document.querySelector('#render-percent');
const message=document.querySelector('#render-status'),save=document.querySelector('#render-download'),cancel=document.querySelector('#render-cancel');
function progress(label,value){
  if(!meter){setStatus(label);return}
  message.textContent=label;meter.value=value;percent.textContent=value+'%';
}
renderButton.addEventListener('click',()=>{
  if(rendering)return;
  if(!renderer||!cloud){progress('Load an image before rendering.',0);return}
  const canvas=renderer.domElement;
  if(!canvas.captureStream||!window.MediaRecorder){progress('Video rendering is unavailable here. Try another browser or save PNG.',0);return}
  let stream,encoder,timer,end,timeout,done=false,finalizing=false;
  const chunks=[],duration=6000;
  const locked=[...document.querySelectorAll('#controls input,#controls button')].filter(el=>el!==cancel&&!el.disabled);
  rendering=true;locked.forEach(el=>el.disabled=true);
  renderButton.textContent='Rendering…';
  if(save){if(save.href)URL.revokeObjectURL(save.href);save.removeAttribute('href');save.hidden=true}
  if(cancel){cancel.hidden=false;cancel.onclick=()=>finish('Render cancelled')}
  function finish(error){
    if(done)return;done=true;clearInterval(timer);clearTimeout(end);clearTimeout(timeout);
    if(encoder&&encoder.state!=='inactive'){try{encoder.stop()}catch{}}
    stream?.getTracks().forEach(t=>t.stop());
    rendering=false;resize();locked.forEach(el=>el.disabled=false);
    renderButton.textContent='Render & Download';
    if(cancel){cancel.hidden=true;cancel.onclick=null}
    if(error||!finalizing||!chunks.length){progress(error||'Render failed. Please try again.',0);return}
    const type=encoder.mimeType||chunks[0].type||'video/webm';
    const ext=type.includes('mp4')?'mp4':'webm',blob=new Blob(chunks,{type});
    const name='khiangtevillain-signal-cloud.'+ext;
    progress('Render complete · '+ext.toUpperCase()+' · '+(blob.size/1048576).toFixed(2)+' MB',100);
    if(save){save.href=URL.createObjectURL(blob);save.download=name;save.hidden=false;save.click()}
    else download(blob,name);
  }
  try{
    stream=canvas.captureStream(lowerPower?24:30);
    const mimeType=['video/mp4;codecs=avc1.42E01E','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
    encoder=new MediaRecorder(stream,mimeType?{mimeType,videoBitsPerSecond:8000000}:undefined);
    encoder.ondataavailable=e=>{if(!done&&e.data?.size)chunks.push(e.data)};
    encoder.onerror=()=>finish('Encoding failed. Try another browser.');
    encoder.onstop=()=>finish();
    encoder.start(200);sendSignal();
    const start=performance.now();
    progress('Rendering · Keep this tab visible',0);
    timer=setInterval(()=>{
      const elapsed=Math.min(duration,performance.now()-start);
      progress('Rendering · '+(elapsed/1000).toFixed(1)+' / 6 s',Math.min(99,Math.floor(elapsed/60)));
    },100);
    end=setTimeout(()=>{
      clearInterval(timer);finalizing=true;progress('Finalizing video…',99);
      timeout=setTimeout(()=>finish('Video encoding timed out.'),30000);
      try{encoder.stop()}catch{finish('Could not finish the video.')}
    },duration);
  }catch{finish('Could not start rendering. Try another browser.')}
});
input.addEventListener('change',event=>{const file=event.target.files?.[0];if(!file)return;if(file.size>25*1024*1024){setStatus('IMAGE TOO LARGE // 25 MB MAX');input.value='';return}const reader=new FileReader();reader.onerror=()=>setStatus('IMAGE COULD NOT BE READ');reader.onload=()=>useImage(reader.result,'YOUR SIGNAL LOADED // LOCAL ONLY',true);reader.readAsDataURL(file);input.value=''});
updateReadouts();if(!setupRenderer()){fallback.hidden=false;document.querySelectorAll('#controls input,#controls button').forEach(el=>el.disabled=true)}else{useImage(activeSource,'OFFICIAL SIGNAL LOADED');requestAnimationFrame(animate)}
