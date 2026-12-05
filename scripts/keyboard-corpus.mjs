import {readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
// The generated keyboard program must exist before the corpus is analyzed.
import {pathToFileURL} from 'node:url';
export async function buildKeyboardCorpus(root,destination){
 const {analyzeCorpus}=await import(pathToFileURL(resolve(destination,'keyboard-statistics.js')).href);
 const documents=[];
 for(const group of ['catalog','docs','examples','lib','sdk','studio','test']){
  function visit(path){
   for(const entry of readdirSync(path,{withFileTypes:true})){
    const full=resolve(path,entry.name);
    if(entry.isDirectory())visit(full);
    else if(entry.isFile()&&entry.name.endsWith('.mira'))documents.push({group,text:readFileSync(full,'utf8')});
   }
  }
  visit(resolve(root,group));
 }
 writeFileSync(resolve(destination,'keyboard-corpus.json'),JSON.stringify(analyzeCorpus(documents)));
}
