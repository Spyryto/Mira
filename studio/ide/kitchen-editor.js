// Isolated interactive IDE specimen. No access to real projects or storage.
import {basicSetup} from 'codemirror';
import {EditorState,RangeSetBuilder} from '@codemirror/state';
import {EditorView,Decoration,ViewPlugin} from '@codemirror/view';
import {undo,redo,indentMore,indentLess} from '@codemirror/commands';
import {openSearchPanel} from '@codemirror/search';
import {tokenizeMira} from '../syntax-highlight.js';
import {createTreeHost,fileTreeNodes} from '../tree-host.js';
import {tree_rows__selected} from '../../dist/ide/editor-services.js';
import {ide_editing_toolbar} from '../../dist/ide/ide-layout.js';

export function mountKitchenEditor(doc){
 const $=id=>doc.getElementById(id);
 const files=[
  {path:'App.mira',source:'# Sorgente dimostrativo\ndouble: x (Number) = x * 2;\nresult = double: 21;'},
  {path:'Music/Intervals.mira',source:'# Intervalli musicali\nsemitones = [0, 2, 4, 5, 7, 9, 11];\nresult = semitones;'}
 ];
 let active=files[0].path,worker=null,timer=null;
 const states=new Map();
 const status=(message,error=false)=>{$('status').textContent=message;$('status').classList.toggle('error',error);};
 const output=$('kitchen-output'),buttons=[...$('build-commands').querySelectorAll('button')];
 function stop(message){if(worker){worker.terminate();worker=null;clearTimeout(timer);buttons[3].disabled=true;if(message)$('build-status').textContent=message;}}
 const marks=state=>{
  const builder=new RangeSetBuilder();let offset=0;
  for(const token of tokenizeMira(state.doc.toString())){
   const end=offset+token.text.length;
   if(token.kind!=='plain'&&end>offset)builder.add(offset,end,Decoration.mark({class:'mira-syntax-'+token.kind}));
   offset=end;
  }
  return builder.finish();
 };
 const syntax=ViewPlugin.fromClass(class{
  constructor(view){this.decorations=marks(view.state);}
  update(update){if(update.docChanged)this.decorations=marks(update.state);}
 },{decorations:value=>value.decorations});
 const extensions=[basicSetup,syntax,EditorView.lineWrapping,
  EditorView.contentAttributes.of({'aria-label':'Editor dimostrativo Mira','spellcheck':'false','autocapitalize':'off'}),
  EditorView.updateListener.of(update=>{if(update.docChanged){stop();status('● Modificato · esempio');}})];
 $('editor').replaceChildren();
 const editor=new EditorView({parent:$('editor'),state:EditorState.create({doc:files[0].source,extensions})});
 const tree=createTreeHost($('files'),id=>{
  const path=id.slice(5);if(path===active)return;
  stop();states.set(active,editor.state);active=path;
  editor.setState(states.get(path)||EditorState.create({doc:files.find(f=>f.path===path).source,extensions}));
  $('active-file').textContent=path;drawTree();status('File dimostrativo aperto');
 });
 function drawTree(){tree.render(tree_rows__selected(fileTreeNodes(files),'file:'+active));}
 drawTree();
 const commands={undo,redo,indent:indentMore,dedent:indentLess,search:openSearchPanel};
 const toolbar=globalThis.MiraUiHost.createUiHost(doc,$('kitchen-editing-toolbar'),message=>status(String(message),true));
 toolbar.render(ide_editing_toolbar(command=>{commands[command]?.(editor);editor.focus();return command;}));
 function compile(target){
  stop();
  const result=globalThis.MiraStudioCompiler.compile(editor.state.doc.toString(),target);
  status(result.ok?'✓ Compilato · '+target.toUpperCase():result.message,!result.ok);
  $('build-status').textContent=result.ok?'Codice generato': 'Errore di compilazione';
  output.textContent=result.ok?result.output:result.message;
  return result;
 }
 buttons[0].onclick=()=>compile($('lab-target').value);
 buttons[1].onclick=()=>{
  const result=compile('js');if(!result.ok)return;
  const current=new Worker('./worker.js'+new URL(import.meta.url).search);worker=current;buttons[3].disabled=false;
  $('build-status').textContent='Esecuzione…';
  current.onmessage=event=>{if(worker!==current)return;const data=event.data;stop();$('build-status').textContent=data.ok?'Risultato':'Errore';output.textContent=data.ok?data.output:data.message;};
  current.onerror=()=>stop('Errore del worker');
  timer=setTimeout(()=>stop('Tempo di esecuzione esaurito'),5000);
  current.postMessage({code:result.output});
 };
 buttons[2].onclick=()=>{ $('build-status').textContent='Campione del controllo Anteprima UI; usa l’IDE per una vera anteprima.'; };
 buttons[3].onclick=()=>stop('Interrotto');
 for(const id of ['lab-target','gui-host'])$(id).addEventListener('change',()=>stop());
 $('api-search').addEventListener('input',()=>{
  const query=$('api-search').value.toLowerCase();
  for(const item of doc.querySelectorAll('.lab-specimens li'))item.hidden=!item.textContent.toLowerCase().includes(query);
 });
 return {editor};
}
