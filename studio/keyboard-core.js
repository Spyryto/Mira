// Generic keyboard actions; neither DOM nor language/compiler dependencies.
const insert=(text)=>({kind:'insert',text});
const command=(kind)=>({kind});
const key=(label,action)=>({label,action});
export function createLayout({symbols=[],letters=['qwertyuiop','asdfghjkl','zxcvbnm'],id='base-v1',controls=[key('←',command('left')),key('→',command('right')),key('spazio',insert(' ')),key('↵',command('enter')),key('⌫',command('backspace'))]}={}){
 return {id,symbols,letters:letters.map(row=>Array.from(row,c=>key(c,insert(c)))),
  controls};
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
