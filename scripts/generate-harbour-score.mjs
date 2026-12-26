// Original MonoTrade score: Harbour Lanterns. No recordings or samples used.
// Rebuild: node scripts/generate-harbour-score.mjs <path-to-lamejs-esm> [output]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const encoderPath=process.argv[2];
if(!encoderPath) throw Error('Provide the local @breezystack/lamejs ESM encoder path.');
const {Mp3Encoder}=await import(pathToFileURL(path.resolve(encoderPath)));
const output=process.argv[3]||'src/audio/harbour-lanterns.mp3';
const rate=44100, beat=2/3, seconds=64, N=rate*seconds, TAU=Math.PI*2;
const L=new Float32Array(N),R=new Float32Array(N);
let rng=0x73a839; const rand=()=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng/4294967296;};
const hz=m=>440*Math.pow(2,(m-69)/12);
function add(start,duration,pan,fn){
  const i0=Math.round(start*rate), len=Math.ceil(duration*rate);
  const gl=Math.cos((pan+1)*Math.PI/4),gr=Math.sin((pan+1)*Math.PI/4);
  for(let i=0;i<len;i++){const v=fn(i/rate,i);const j=(i0+i+N)%N;L[j]+=v*gl;R[j]+=v*gr;}
}
const edge=(t,d,a,r)=>Math.min(1,t/a,(d-t)/r);
function piano(m,start,vel,pan,hold=1.5){
  const f=hz(m),d=hold;
  add(start,d,pan,t=>{let e=edge(t,d,.009,.25)*Math.exp(-t*2.2);
    const fundamental=Math.sin(TAU*f*t), over=Math.sin(TAU*f*2.001*t)*.32*Math.exp(-t*2.8)+Math.sin(TAU*f*3.008*t)*.105*Math.exp(-t*5.4);
    const chorus=Math.sin(TAU*f*.9989*t)*.19;return vel*e*(fundamental+over+chorus);});
}
function pad(m,start,vel,pan,d){const f=hz(m);
  add(start,d,pan,t=>{const e=Math.sin(Math.PI*Math.min(1,t/d))**.65;
    const v=Math.sin(TAU*f*t+.1*Math.sin(TAU*.23*t))+.45*Math.sin(TAU*f*1.002*t)+.15*Math.sin(TAU*f*2*t);
    return vel*e*v*(.9+.1*Math.sin(TAU*.37*t));});}
function bass(m,start,vel,d=.9){const f=hz(m);add(start,d,0,t=>vel*edge(t,d,.035,.19)*Math.exp(-t*.9)*(Math.sin(TAU*f*t)+.18*Math.sin(TAU*f*2*t)));}
function brush(start,amp,pan){let prev=0;add(start,.12,pan,t=>{const n=rand()*2-1;prev=.64*prev+.36*n;return amp*edge(t,.12,.006,.035)*Math.exp(-t*28)*(n-prev);});}
// 24 bars, 4/4 at 90 BPM. Six short phrases, with restraint and variation.
// Each chord is a root and a close-voiced, airy upper structure.
const chords=[
 [42,57,61,64,68],[38,57,61,64,66],[45,57,59,64,69],[40,56,61,64,66],
 [42,57,61,64,68],[38,54,57,61,64],[47,57,62,66,69],[40,56,59,64,66],
 [33,57,61,64,71],[35,54,57,62,66],[38,54,57,61,64],[40,56,59,64,69],
 [42,57,61,64,68],[45,57,61,64,69],[38,54,57,61,66],[40,56,59,64,66],
 [47,57,62,66,69],[38,57,61,64,66],[45,57,59,64,69],[40,56,61,64,66],
 [42,57,61,64,68],[38,54,57,61,64],[40,56,59,64,69],[40,56,59,64,66]
];
const phrases=[
 [[.25,73],[1.25,76],[2.75,71]],[[.75,69],[2,66],[3.25,71]],[],[[1.5,68],[2.5,71]],
 [[.5,73],[2,76],[3.25,78]],[[.25,76],[1.75,73],[3,69]],[[1,74],[2.25,78]],[[.5,76],[2.75,71]],
 [[0,73],[1.25,71],[2.5,76]],[[.5,74],[2,69],[3.25,66]],[],[[1.5,71],[2.75,69]],
 [[.25,68],[1.5,73],[3,76]],[[.5,73],[2.25,71]],[[.75,69],[2.5,66]],[[1,68],[3,71]],
 [[.5,74],[1.75,78],[3.25,76]],[[.25,73],[2,69]],[[.75,71],[2.5,76]],[[1,68],[3.25,73]],
 [[.5,76],[2,73],[3.25,71]],[[.75,69],[2.25,66]],[[1.5,68],[2.75,71]],[]
];
for(let b=0;b<chords.length;b++){
 const time=b*4*beat, [root,...voicing]=chords[b];
 voicing.forEach((m,j)=>pad(m,time-.15,.0115,(j%2?-1:1)*(.22+j*.09),4*beat+.3));
 bass(root,time,.105,1.33);bass(root+12,time+2.25*beat,.055,.82);
 const pattern=b%4===3?[0,1.5,2.5]:[0,.75,1.5,2.5,3.25];
 pattern.forEach((t,j)=>piano(voicing[(j+b)%4],time+t*beat,.048*(.8+.2*rand()),j%2?.28:-.28,1.5));
 phrases[b].forEach(([t,m],j)=>piano(m,time+t*beat,.037*(.8+.2*rand()),.12+(j%2?-.18:.18),1.62));
 if(b>3 && b<21){brush(time+1.5*beat,.016,-.38);brush(time+3.5*beat,.012,.38);}
}
// Short circular stereo reflections; no abrupt tail at the loop boundary.
const dryL=L.slice(),dryR=R.slice();
for(const [delay,g] of [[.091,.09],[.163,.07],[.239,.045],[.317,.035]]){
 const offset=Math.round(delay*rate);for(let i=0;i<N;i++){const j=(i+N-offset)%N;L[i]+=dryR[j]*g;R[i]+=dryL[j]*g;}
}
let peak=0,square=0;for(let i=0;i<N;i++){peak=Math.max(peak,Math.abs(L[i]),Math.abs(R[i]));square+=L[i]*L[i]+R[i]*R[i];}
const rms=Math.sqrt(square/(N*2)),gain=Math.min(.69/peak,.095/rms);
const encoder=new Mp3Encoder(2,rate,112),chunks=[];let left=new Int16Array(1152),right=new Int16Array(1152);
for(let i=0;i<N;i+=1152){const n=Math.min(1152,N-i);for(let j=0;j<n;j++){
  // A short edge taper prevents encoder padding from making a loop click.
  const edgeGain=Math.min(1,(i+j)/(rate*.013),(N-1-i-j)/(rate*.013));
  left[j]=Math.round(Math.max(-1,Math.min(1,L[i+j]*gain*edgeGain))*32767);
  right[j]=Math.round(Math.max(-1,Math.min(1,R[i+j]*gain*edgeGain))*32767);
}const buf=encoder.encodeBuffer(left.subarray(0,n),right.subarray(0,n));if(buf.length)chunks.push(Buffer.from(buf));}
const tail=encoder.flush();if(tail.length)chunks.push(Buffer.from(tail));
fs.writeFileSync(output,Buffer.concat(chunks));console.log(JSON.stringify({output,seconds,peak:peak*gain,rms:rms*gain,bytes:fs.statSync(output).size}));
