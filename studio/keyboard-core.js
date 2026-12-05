// Generic keyboard actions; neither DOM nor language/compiler dependencies.
const insert=(text)=>({kind:'insert',text});
const command=(kind)=>({kind});
const key=(label,action)=>({label,action});
export function createLayout({symbols=[],letters=['qwertyuiop','asdfghjkl','zxcvbnm'],id='base-v1'}={}){
 return {id,symbols,letters:letters.map(row=>Array.from(row,c=>key(c,insert(c)))),
  controls:[key('←',command('left')),key('→',command('right')),key('spazio',insert(' ')),key('↵',command('enter')),key('⌫',command('backspace'))]};
}
export const miraLayout=createLayout({id:'mira-v1',symbols:['>>','~','::','{','}','[',']','(',')','=','|',':',';',',','.','+','-','*','/','_','<','>','"','?'].map(c=>key(c,insert(c)))});
// DOM offsets are UTF-16; preserve surrogate pairs on character movement/deletion.
// Grapheme-cluster navigation is not yet a goal of this prototype.
const previous=(text,pos)=>pos-Array.from(text.slice(0,pos)).at(-1)?.length||0;
const following=(text,pos)=>pos+(Array.from(text.slice(pos))[0]?.length||0);
export function editText(state,action,{singleLine=false}={}){
 const {text,start,end}=state;
 let a=start,b=end,added='';
 switch(action.kind){
 case 'left':a=start===end?previous(text,start):start;return {text,start:a,end:a};
 case 'right':a=start===end?following(text,end):end;return {text,start:a,end:a};
 case 'backspace':if(a===b)a=previous(text,a);break;
 case 'enter':if(singleLine)return state;added='\n';break;
 case 'insert':added=action.text;if(singleLine&&/[\r\n]/.test(added))return state;break;
 default:return state;
 }
 return {text:text.slice(0,a)+added+text.slice(b),start:a+added.length,end:a+added.length};
}
// No raw text, symbol names, candidate strings, clipboard content, or document
// snapshots. A session is explicitly started; clock is monotonic, relative.
export function createRecorder(clock=()=>performance.now()){
 let active=false,events=[],start=0,layout='';
 return {
  start(id){events=[];layout=id;start=clock();active=true;},
  stop(){active=false;},
  clear(){events=[];active=false;layout='';},
  get active(){return active;},
  record(event){
   if(!active)return;
   const row={ms:Math.max(0,Math.round(clock()-start)),source:event.source,action:event.action};
   for(const k of ['keyIndex','rank','prefixLength','inserted','removed','distance','durationMs','x','y'])
    if(Number.isFinite(event[k]))row[k]=event[k];
   if(['symbols','letters','numbers','controls','suggestions'].includes(event.section))row.section=event.section;
   events.push(row);
  },
  snapshot(){return {version:1,layout,events:events.map(e=>({...e}))};}
 };
}
export function summarize(events){
 const counts={};let inserted=0,removed=0;
 for(const e of events){counts[e.action]=(counts[e.action]||0)+1;inserted+=e.inserted||0;removed+=e.removed||0;}
 return {events:events.length,counts,inserted,removed};
}
export function analyzeCorpus(documents){
 const groups={};
 for(const {group,text} of documents){
  const g=groups[group]??={files:0,characters:0,grams:[new Map(),new Map(),new Map()]};
  const chars=Array.from(text);g.files++;g.characters+=chars.length;
  for(let n=1;n<=3;n++)for(let i=0;i+n<=chars.length;i++){
   const k=chars.slice(i,i+n).join(''),m=g.grams[n-1];m.set(k,(m.get(k)||0)+1);
  }
 }
 return Object.fromEntries(Object.entries(groups).sort(([a],[b])=>a.localeCompare(b)).map(([k,g])=>[k,{
  files:g.files,characters:g.characters,grams:g.grams.map(m=>[...m].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,40))
 }]));
}
