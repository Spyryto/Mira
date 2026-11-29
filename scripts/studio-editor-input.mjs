// Use CodeMirror's keyboard selection rather than Playwright fill()'s direct
// contenteditable DOM range. Check the visible document before touching disk.
export async function expectEditorSource(page,path,source){
 const active=page.locator('#active-file'),editor=page.locator('.cm-content');
 try{
  await page.waitForFunction(({path,source})=>document.querySelector('#active-file')?.textContent===path&&Array.from(document.querySelectorAll('.cm-content > .cm-line'),line=>line.textContent).join('\n')===source,{path,source},{timeout:5000});
 }catch(error){
  throw Error('Editor document mismatch for '+path+'; active='+JSON.stringify(await active.textContent())+'; expected='+JSON.stringify(source)+'; actual='+JSON.stringify(await editor.locator(':scope > .cm-line').allTextContents().then(lines=>lines.join('\n'))),{cause:error});
 }
}
export async function replaceEditorSource(page,path,previous,next){
 const editor=page.locator('.cm-content');
 await expectEditorSource(page,path,previous);
 await editor.press('Escape');
 await editor.press('Control+a');
 // Native editor key binding must select the current document before input.
 // Compare text without line breaks: browser DOM selections may normalize them.
 await page.waitForFunction(()=>{
  const content=document.querySelector('.cm-content'),selection=window.getSelection();
  return content&&selection&&content.contains(selection.anchorNode)&&content.contains(selection.focusNode)&&selection.toString().replace(/\r?\n/g,'')===content.textContent.replace(/\r?\n/g,'');
 },null,{timeout:5000});
 await page.keyboard.insertText(next);
 await expectEditorSource(page,path,next);
}
