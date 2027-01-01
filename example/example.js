const query = new URLSearchParams(location.search);
const mode = query.get('mode') === 'selective' ? 'selective' : 'stock';
const count = [1,12,30].includes(Number(query.get('count'))) ? Number(query.get('count')) : 12;
// Fix backing pixel ratio for equal workloads on different display densities.
const pixelRatio = Number(query.get('dpr') || 1);
if (![1,2].includes(pixelRatio)) throw new Error('dpr must be 1 or 2');
for (const n of [1,12,30]) for (const m of ['stock','selective']) {
 const link=document.createElement('a'); link.href=`?mode=${m}&count=${n}&dpr=${pixelRatio}&published=${query.get('published') === '1' ? '1' : '0'}`;
 link.textContent=`${n} canvases / ${m}`;document.querySelector('#links').append(link);
}
document.querySelector('#theme').onclick=()=>document.body.classList.toggle('dark');
const contexts=new Set();
let contextLosses=0;
for(const prototype of [HTMLCanvasElement.prototype, ...(globalThis.OffscreenCanvas ? [OffscreenCanvas.prototype] : [])]) {
 const original=prototype.getContext;
 prototype.getContext=function(type,...args) {
  const context=original.call(this,type,...args);
  if(context && ['webgl','webgl2','experimental-webgl'].includes(type) && !contexts.has(context)) {
   contexts.add(context);this.addEventListener('webglcontextlost',()=>contextLosses++);
  }
  return context;
 };
}
const runtime = document.createElement('script');
const published = query.get('published') === '1';
const releaseRoot = 'https://cdn.jsdelivr.net/gh/wildlife-dynamics/deck.gl@v9.4.2-optimized-shared-context.1/';
const manifest = await fetch(published ? `${releaseRoot}manifest.json` : '../manifest.json').then(response => {
 if (!response.ok) throw new Error(`Manifest HTTP ${response.status}`);
 return response.json();
});
const stock = await fetch('./stock.json').then(response => response.json());
runtime.src = mode === 'selective'
 ? (published ? releaseRoot : '../') + manifest.bundle.file
 : stock.url;
runtime.integrity = 'sha384-' + (mode === 'selective' ? manifest.bundle.sha384 : stock.sha384);
runtime.crossOrigin = 'anonymous';
await new Promise((resolve,reject)=>{runtime.onload=resolve;runtime.onerror=reject;document.head.append(runtime);});
const {Deck, MapView, ScatterplotLayer, PathLayer}=window.deck;
const cards=[];
const measurements={renderCalls:0,presentCalls:0,renderJsMs:0,presentJsMs:0,frames:0,lost:0};
const intervals=[];
let previousTime=0;
let lastActivity=performance.now();
let measuring=false;
let running=false;
const errors=[];
let deck;
let resolveData;
let released=false;
let instrumentationReady=false;
const delayedData=new Promise(resolve=>resolveData=resolve);
const points=Array.from({length:1000},(_,i)=>({position:[(i*0.61803398875%1-.5)*12,(i*0.41421356237%1-.5)*8],color:[40+i%180,100+i%120,170+i%70]}));
const grid=Array.from({length:17},(_,i)=>({path:[[-8,i-8],[8,i-8]]})).concat(Array.from({length:17},(_,i)=>({path:[[i-8,-8],[i-8,8]]})));
for(let i=0;i<count;i++) {
 const id=`view-${String(i+1).padStart(2,'0')}`;
 const article=document.createElement('article');
 article.innerHTML=`<p>${id}${i===0?' · delayed overlay':''}</p><div class="canvas"></div><div class="counts"></div>`;
 const canvas=document.createElement('canvas');canvas.id=`${id}-canvas`;canvas.setAttribute('aria-label',id);article.querySelector('.canvas').append(canvas);
 document.querySelector('#grid').append(article);
 cards.push({id,canvas,article,camera:{longitude:0,latitude:0,zoom:4,pitch:0,bearing:0},renders:0,presents:0});
}
const cameras=()=>Object.fromEntries(cards.map(card=>[card.id,card.camera]));
function updateCamera(id,camera) {
 cards.find(card=>card.id===id).camera={...camera};
 deck.setProps({viewState:cameras()});
}
const layers=cards.flatMap(card=>[
 new PathLayer({id:`${card.id}::grid`,data:grid,getPath:d=>d.path,getColor:[90,115,130],getWidth:1,widthUnits:'pixels'}),
 new ScatterplotLayer({id:`${card.id}::points`,data:points,getPosition:d=>d.position,getFillColor:d=>d.color,getRadius:2200,radiusMinPixels:2,pickable:true}),
 ...(card===cards[0]?[new ScatterplotLayer({id:`${card.id}::delayed`,data:delayedData,getPosition:d=>d.position,getFillColor:[255,60,70],getRadius:17000,radiusMinPixels:12})]:[])
]);
function instrument() {
 if(instrumentationReady) return;
 instrumentationReady=true;
 const renderer=deck.deckRenderer;
 const original=renderer.renderLayers;
 renderer.renderLayers=function(options) {
  const screen=options.pass==='screen';
  const start=performance.now();
  const result=original.call(this,options);
  if(screen) {
   measurements.renderCalls++;lastActivity=performance.now();
   measurements.renderJsMs+=performance.now()-start;
   const card=cards.find(c=>options.viewports.some(v=>v.id===c.id));
   if(card) card.renders++;
  }
  return result;
 };
 for(const card of cards) {
  const target=deck._canvasManager.targets[card.canvas.id];
  const context=target.presentationContext;
  const originalPresent=context.present;
  context.present=function(...args) {
   const start=performance.now();const result=originalPresent.apply(this,args);
   measurements.presentCalls++;measurements.presentJsMs+=performance.now()-start;card.presents++;return result;
  };
 }

}
function status() {
 const s=snapshot();
 document.querySelector('#status').textContent=`${s.mode} · ${s.count} canvases · backend ${s.deviceType || 'initializing'} · ${s.errors.length} errors · ${s.webglContextsCreated} WebGL context(s) · ${s.lost} lost\nRender ${s.renderCalls} / present ${s.presentCalls} · synchronous JS ${s.renderJsMs.toFixed(1)} / ${s.presentJsMs.toFixed(1)} ms · delayed data ${s.delayedDataReleased?'released':'pending'}`;
 cards.forEach(card=>card.article.querySelector('.counts').textContent=`render ${card.renders} / present ${card.presents}`);
}
function snapshot() {
 return {mode,count,pixelRatio,deviceType:deck?.device?.type||null,errors:[...errors],userAgent:navigator.userAgent,ready:instrumentationReady,webglContextsCreated:contexts.size,...measurements,lost:contextLosses,delayedDataReleased:released,
  frameP95Ms:intervals.length?intervals.slice().sort((a,b)=>a-b)[Math.ceil(intervals.length*.95)-1]:null,
  maps:cards.map(c=>({id:c.id,renders:c.renders,presents:c.presents,width:c.canvas.width,height:c.canvas.height,camera:{...c.camera}}))};
}
function reset() {
 for(const key of ['renderCalls','presentCalls','renderJsMs','presentJsMs','frames']) measurements[key]=0;
 cards.forEach(c=>{c.renders=0;c.presents=0;});intervals.length=0;previousTime=0;status();
}
function releaseData() {
 if(released) return;
 released=true;resolveData([{position:[0,0]},{position:[2,1]},{position:[-2,-1]}]);
}
async function settle() {
 // Ignore initial shader/upload activity; delayed overlay intentionally stays pending.
 const start=performance.now();
 while(!instrumentationReady || performance.now()-lastActivity<250) {
  if(performance.now()-start>15000) throw new Error('Renderer did not settle in 15 seconds');
  await new Promise(resolve=>setTimeout(resolve,50));
 }
}
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
async function runPan({steps=60,releaseAtStep=-1}={}) {
 if(running) throw new Error('A pan is already running');
 if(!Number.isInteger(steps)||steps<1||steps>600) throw new Error('steps must be 1 to 600');
 running=true;
 try {
 await settle();reset();measuring=true;const start=performance.now();
 const card=cards.at(-1);const initial={...card.camera};
 for(let i=1;i<=steps;i++) {
  if(i===releaseAtStep) releaseData();
  updateCamera(card.id,{...initial,longitude:initial.longitude+i*.006,latitude:initial.latitude+i*.002});
  await frame();
 }
 await settle();measuring=false;
 const result={...snapshot(),gestureSteps:steps,gestureAndSettleMs:performance.now()-start};status();return result;
 } finally {running=false;measuring=false;}
}
window.repro={snapshot,reset,runPan,releaseData,settle,updateCamera, toggle: value => deck.setProps({_selectiveRedraw:value}), force: () => deck.redraw('standalone forced full redraw'), pixels:()=>cards.map(c=>c.canvas.toDataURL())};
document.querySelector('#pan').onclick=()=>runPan().catch(showError);
document.querySelector('#reset').onclick=reset;
document.querySelector('#delayed-pan').onclick=()=>runPan({releaseAtStep:30}).catch(showError);
document.querySelector('#download').onclick=()=>{
 const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download=`${mode}-${count}-counters.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
document.querySelector('#delay').onclick=releaseData;
function showError(error) {errors.push(String(error.stack||error));document.querySelector('#status').textContent=String(error.stack||error);console.error(error);}
deck=new Deck({
 // Pin both source builds to the official bundled WebGL2 adapter.

 _canvases:cards.map(card=>card.canvas),
 views:cards.map(card=>new MapView({id:card.id,canvasId:card.canvas.id,controller:true})),
 viewState:cameras(),layers,useDevicePixels:pixelRatio,
 layerFilter:({layer,viewport})=>layer.id.startsWith(`${viewport.id}::`),
 onViewStateChange:({viewId,viewState})=>{updateCamera(viewId,viewState);return viewState;},
 ...(mode==='selective'?{_selectiveRedraw:true,_layerViewIds:Object.fromEntries(layers.map(layer=>[layer.id,layer.id.split('::')[0]]))}:{}),
 onError:showError
});
// Install observers after initialization without changing Deck render callbacks.
const instrumentationTimer=setInterval(()=>{
 if(deck.isInitialized&&Object.keys(deck._canvasManager.targets).length===count){
  clearInterval(instrumentationTimer);instrument();status();
 }
},10);
function track(time) {
 if(measuring) measurements.frames++;
 if(measuring&&previousTime) intervals.push(time-previousTime);
 previousTime=time;requestAnimationFrame(track);
}
requestAnimationFrame(track);setInterval(status,1000);
window.addEventListener('pagehide',()=>deck.finalize(),{once:true});
