import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

// CodeMirror virtualizes its DOM. The ordinary source export reads the full
// editor.state.doc, including unmounted lines, without a test-only API.
export async function expectEditorSource(page,path,source){
 await page.waitForFunction(path=>document.querySelector('#active-file')?.textContent===path,path,{timeout:5000});
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download-source').click()]);
 try{
  assert.equal(download.suggestedFilename(),path.split('/').pop());
  assert.equal(await readFile(await download.path(),'utf8'),source,'Editor document mismatch for '+path);
  assert.equal(await page.locator('#active-file').textContent(),path);
 }finally{await download.delete();}
}
export async function replaceEditorSource(page,path,previous,next){
 const editor=page.locator('.cm-content');
 await expectEditorSource(page,path,previous);
 await editor.press('Escape');
 // Native editor commands, not a contenteditable DOM range. The full
 // document export after the edit detects any partial replacement.
 await editor.press('Control+a');
 await page.keyboard.insertText(next);
 await expectEditorSource(page,path,next);
}
