// Native enumeration/ordering and UTF-16/Unicode boundary operations only.
// The frequency calculation and event totals run in compiled checked Mira.
import {keyboard_frequencies__keys,keyboard_totals,keyboard_action_frequencies__keys} from './keyboard-program.js';
const unique=items=>Array.from(new Set(items));
const order=(a,b)=>a.count===b.count?(a.key<b.key?-1:a.key>b.key?1:0):b.count-a.count;
export function frequencies(items){
 return keyboard_frequencies__keys(items,unique(items)).sort(order);
}
export function summarize(events){
 const rows=events.map(e=>({action:e.action,inserted:e.inserted??0,removed:e.removed??0}));
 const counts=Object.fromEntries(keyboard_action_frequencies__keys(rows,unique(rows.map(e=>e.action))).map(e=>[e.key,e.count]));
 const totals=keyboard_totals(rows);
 return {events:totals.events,counts,inserted:totals.inserted,removed:totals.removed};
}
export function analyzeCorpus(documents){
 const groups=new Map();
 for(const {group,text} of documents){
  if(!groups.has(group))groups.set(group,[]);
  groups.get(group).push(Array.from(text));
 }
 const result=[];
 for(const [group,docs] of groups){
  const grams=[];
  for(let n=1;n<=3;n++){
   const windows=[];
   for(const chars of docs)
    for(let i=0;i+n<=chars.length;i++)windows.push(chars.slice(i,i+n).join(''));
   grams.push(frequencies(windows).slice(0,40).map(row=>[row.key,row.count]));
  }
  result.push([group,{files:docs.length,characters:docs.reduce((sum,chars)=>sum+chars.length,0),grams}]);
 }
 return Object.fromEntries(result.sort(([a],[b])=>a<b?-1:a>b?1:0));
}
