import {RangeSetBuilder,StateEffect,StateField} from '@codemirror/state';
import {EditorView,Decoration} from '@codemirror/view';
import {tokenizeMira} from '../syntax-highlight.js';
import {diagnosticRange} from './diagnostic-location.js';

function lexical(doc){
 const b=new RangeSetBuilder();let pos=0;
 for(const token of tokenizeMira(doc.toString())){
  const end=pos+token.text.length;
  if(token.kind!=='plain'&&end>pos)b.add(pos,end,Decoration.mark({class:'mira-syntax-'+token.kind}));
  pos=end;
 }
 return b.finish();
}
const categories=new Set(['comment','string','number','boolean','placeholder','word','operator','punctuation','selector-native','selector-declared','selector-host','selector-declaration','binding-parameter','binding-local','binding-global']);
function semantic(doc,report){
 if(report?.schemaVersion!==1||!Array.isArray(report.ranges))return lexical(doc);
 const b=new RangeSetBuilder();let last=0;
 for(const item of report.ranges){
  const range=diagnosticRange(doc,item);
  if(!categories.has(item.kind)||!range||range.from<last||range.to<=range.from)return lexical(doc);
  b.add(range.from,range.to,Decoration.mark({class:'mira-semantic-'+item.kind}));
  last=range.to;
 }
 return b.finish();
}
export const replaceSemantic=StateEffect.define();
export const miraSyntax=StateField.define({
 create:state=>lexical(state.doc),
 update(value,tr){
  if(tr.docChanged)value=lexical(tr.state.doc);
  for(const effect of tr.effects)if(effect.is(replaceSemantic))value=semantic(tr.state.doc,effect.value);
  return value;
 },
 provide:field=>EditorView.decorations.from(field)
});
