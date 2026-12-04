// Optional native editor adapter. No workspace, completion catalog or IDE shell.
import {basicSetup} from 'codemirror';
import {EditorState} from '@codemirror/state';
import {EditorView,keymap} from '@codemirror/view';
import {indentWithTab} from '@codemirror/commands';
import {indentUnit} from '@codemirror/language';
import {setDiagnostics} from '@codemirror/lint';
import {miraSyntax,replaceSemantic} from './mira-editor-core.js';
import {diagnosticRange} from './diagnostic-location.js';
export function createMiraEditor(parent,{source,onChange=()=>{}}){
 const view=new EditorView({parent,state:EditorState.create({
  doc:source,extensions:[basicSetup,miraSyntax,indentUnit.of('  '),keymap.of([indentWithTab]),
   EditorView.contentAttributes.of({'aria-label':'Codice sorgente Mira','spellcheck':'false','autocapitalize':'off'}),
   EditorView.theme({'&':{width:'100%',maxHeight:'24rem'},'.cm-scroller':{overflow:'auto',fontFamily:'ui-monospace,SFMono-Regular,Consolas,monospace'},'.cm-content':{fontSize:'16px',minHeight:'7rem'}}),
   EditorView.updateListener.of(update=>{if(update.docChanged)onChange(update.state.doc.toString());})
  ]
 })});
 return Object.freeze({
  source:()=>view.state.doc.toString(),
  replace(source){view.dispatch({changes:{from:0,to:view.state.doc.length,insert:source}});},
  analyze(report,diagnostic){
   const range=diagnostic&&!diagnostic.file?diagnosticRange(view.state.doc,diagnostic):null;
   view.dispatch({effects:replaceSemantic.of(report)});
   view.dispatch(setDiagnostics(view.state,range?[{...range,severity:'error',message:diagnostic.message||'Errore di compilazione'}]:[]));
  },
  clear(){view.dispatch(setDiagnostics(view.state,[]));},
  focus:()=>view.focus(),
  destroy:()=>view.destroy()
 });
}
