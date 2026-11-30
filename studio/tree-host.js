// Native tree binding, independent of files and AST. No application policy.
// Mira owns the row projection; native details owns disclosure after mount.
export function createTreeHost(mount, onSelect = () => {}) {
 const doc=mount.ownerDocument, mounted=new Map();
 function render(rows) {
  const byId=new Map(),children=new Map();
  for(const row of rows){
   if(!row.id||byId.has(row.id))throw Error('Duplicate or empty tree identity: '+row.id);
   byId.set(row.id,row);
   if(!children.has(row.parent))children.set(row.parent,[]);
   children.get(row.parent).push(row);
  }
  for(const row of rows){
   if(row.parent&&(!byId.has(row.parent)||!byId.get(row.parent).branch))throw Error('Invalid tree parent: '+row.parent);
  }
  // Validate before DOM mutations; bounded depth prevents recursive overflow.
  const seen=new Set(), stack=(children.get('')||[]).map(row=>[row,0]);
  while(stack.length){
   const [row,depth]=stack.pop();
   if(depth>128||seen.has(row.id))throw Error('Invalid tree depth or cycle');
   seen.add(row.id);
   for(const child of children.get(row.id)||[])stack.push([child,depth+1]);
  }
  if(seen.size!==rows.length)throw Error('Unreachable tree nodes');
  // Detach changed-parent nodes before attaching any, including ancestor swaps.
  for(const [id,item] of mounted){const row=byId.get(id);if(!row||row.parent!==item.parent)item.element.remove();}
  function reconcile(parent,id){
   let cursor=parent.firstChild;
   for(const row of children.get(id)||[]){
    const kind=row.branch?(row.selectable?'selectable-branch':'branch'):row.selectable?'button':'leaf';
    const branch=row.branch;
    let item=mounted.get(row.id);
    if(!item||item.kind!==kind){
     if(item){if(cursor===item.element)cursor=item.element.nextSibling;item.element.remove();}
     const element=doc.createElement(branch?'details':kind==='button'?'button':'div');
     const label=branch?doc.createElement('summary'):element;
     const body=branch?doc.createElement('div'):null;
     let action=null;
     if(body){element.className='ast-branch';body.className='ast-children';element.open=row.initiallyOpen;element.append(label);
      if(row.selectable){action=doc.createElement('button');action.type='button';action.className='tree-select';action.textContent='Seleziona';action.onclick=()=>onSelect(row.id);element.append(action);}
      element.append(body);}
     else if(kind==='button'){element.type='button';element.onclick=()=>onSelect(row.id);}
     else element.className='ast-leaf';
     element.dataset.treeId=row.id;
     item={kind,element,label,body,action,parent:row.parent};mounted.set(row.id,item);
    }
    item.parent=row.parent;
    if(item.label.textContent!==row.label)item.label.textContent=row.label;
    if(row.selectable){
     item.element.classList.toggle('selected',row.selected);
     const control=item.action||item.element;
     control.setAttribute('aria-pressed',String(row.selected));
     if(item.action)control.setAttribute('aria-label','Seleziona '+row.label);
    }
    if(item.element!==cursor)parent.insertBefore(item.element,cursor);
    cursor=item.element.nextSibling;
    if(item.body)reconcile(item.body,row.id);
   }
   while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next;}
  }
  reconcile(mount,'');
  for(const id of mounted.keys())if(!byId.has(id))mounted.delete(id);
 }
 function reveal(id){let item=mounted.get(id);while(item&&item.parent){item=mounted.get(item.parent);if(item?.body)item.element.open=true;}}
 return {render,reveal};
}

// Normalize paths, not view state. Folder and file identities occupy distinct namespaces.
export function fileTreeNodes(files) {
 const rows=[],folders=new Set();
 for(const file of files.slice().sort((a,b)=>a.path.localeCompare(b.path))){
  const parts=file.path.split('/');let parent='',path='';
  for(const part of parts.slice(0,-1)){
   path=path?path+'/'+part:part;
   const id='folder:'+path;
   if(!folders.has(id)){folders.add(id);rows.push({id,parent,label:part,branch:true,initiallyOpen:true,selectable:false});}
   parent=id;
  }
  rows.push({id:'file:'+file.path,parent,label:file.path,branch:false,initiallyOpen:false,selectable:true});
 }
 return rows;
}
