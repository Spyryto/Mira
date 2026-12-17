import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = resolve(root, 'dist/studio');
const read = path => readFileSync(resolve(site, path), 'utf8');

const compilerContext = {};
runInNewContext(read('compiler.js'), compilerContext);
const compiler = compilerContext.MiraStudioCompiler;
const reference = JSON.parse(read('reference.json'));
const manifest = read('host.json');
const demo = name => {
  const example = reference.examples.find(item => item.id === name);
  assert.ok(example, 'missing canonical example ' + name);
  return example;
};

class FakeElement {
  constructor(tag) {
    this.tagName = tag;
    this._text = '';
    this.children = [];
    this.listeners = new Map();
    this.parentNode = null;
    this.className = '';
    this.open = false;
    this.attributes = new Map();
    const properties = new Map();
    this.styleWrites = 0;
    this.style = {
      setProperty: (name, value) => { this.styleWrites++; properties.set(name, value); },
      removeProperty: name => { this.styleWrites++; properties.delete(name); },
      getPropertyValue: name => properties.get(name) ?? ''
    };
    this.value = '';
    this.selectionStart = null;
    this.selectionEnd = null;
  }
  set textContent(value) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = String(value);
  }
  get textContent() {
    return this._text + this.children.map(child => child.textContent).join('');
  }
  append(...nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
    }
  }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  insertBefore(next, before) {
    if (next === before) return next;
    if (next.parentNode) next.remove();
    const index = before === null ? this.children.length : this.children.indexOf(before);
    assert.ok(index >= 0);
    this.children.splice(index, 0, next);
    next.parentNode = this;
    return next;
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = '';
    this.append(...nodes);
  }
  replaceChild(next, previous) {
    const index = this.children.indexOf(previous);
    assert.ok(index >= 0);
    previous.parentNode = null;
    next.parentNode = this;
    this.children[index] = next;
    return previous;
  }
  addEventListener(event, fn) { this.listeners.set(event, fn); }
  click() { this.dispatch('click'); }
  dispatch(event, data = {}) { this.listeners.get(event)?.(data); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  focus() { this.ownerDocument.activeElement = this; }
  setSelectionRange(start, end, direction) {
    this.selectionStart = start;
    this.selectionEnd = end;
    this.selectionDirection = direction;
  }
  showModal() { this.open = true; }
  close() { this.open = false; }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter(c => c !== this);
      this.parentNode = null;
    }
  }
}

function findAll(node, tag) {
  const matches = [];
  if (node.tagName === tag) matches.push(node);
  for (const child of node.children) matches.push(...findAll(child, tag));
  return matches;
}
function findButtons(root) {
  return findAll(root, 'button');
}
function setup(nativeSlots,onRootCommit) {
  const context = {};
  runInNewContext(read('ui-host.js'), context);
  const root = new FakeElement('root');
  const document = {activeElement: null, created: 0, createElement(tag) {
    this.created++;
    const node = new FakeElement(tag);
    node.ownerDocument = this;
    return node;
  }};
  root.ownerDocument = document;
  const errors = [];
  const host = context.MiraUiHost.createUiHost(document, root, msg => errors.push(msg),undefined,onRootCommit,nativeSlots);
  return {host, root, errors, document};
}
function compileAndRun(example, host) {
  const compiled = compiler.compile(example.source, 'js', manifest);
  assert.equal(compiled.ok, true, example.id + ': ' + compiled.message);
  runInNewContext(compiled.output, {__miraHost: host});
  return compiled.output;
}

test('all UI examples are advertised in the canonical documentation and compile on JS and PHP', () => {
  for (const name of ['browser-alert', 'browser-view', 'browser-counter', 'gui-greeting', 'gui-lesson', 'gui-independent', 'gui-reset', 'gui-dashboard', 'gui-style-toggle']) {
    const sample = demo(name);
    assert.equal(sample.expect.kind, 'ui');
    assert.equal(sample.host, 'studio/host.json');
    for (const target of ['js', 'php']) {
      const compiled = compiler.compile(sample.source, target, manifest);
      assert.equal(compiled.ok, true, name + ' ' + target + ': ' + compiled.message);
    }
  }
});

test('alert uses an explicit host capability and opens a dialog', () => {
  const {host, root, errors} = setup();
  const js = compileAndRun(demo('browser-alert'), host);
  assert.match(js, /__miraHost\["alert"\]/);
  const dialog = findAll(root, 'dialog');
  assert.equal(dialog.length, 1);
  assert.equal(dialog[0].open, true);
  assert.match(dialog[0].textContent, /Ciao!/);
  assert.equal(findAll(root, 'p').length >= 2, true);
  findButtons(root)[0].click();
  assert.equal(findAll(root, 'dialog').length, 0);
  assert.deepEqual(errors, []);
});

test('Mira record produces a declarative view with an active button callback', () => {
  const {host, root, errors} = setup();
  compileAndRun(demo('browser-view'), host);
  assert.match(root.textContent, /Una view scritta in Mira/);
  assert.match(root.textContent, /Nessun accesso diretto al DOM/);
  const actions = findButtons(root);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].textContent, 'Salutami');
  actions[0].click();
  assert.equal(findAll(root, 'dialog').length, 1);
  assert.match(root.textContent, /Ciao dal pulsante Mira/);
  assert.deepEqual(errors, []);
});

test('stateful Mira view computes +1, +1, -1 and updates DOM each time', () => {
  const {host, root, errors} = setup();
  const code = compileAndRun(demo('browser-counter'), host);
  assert.match(code, /increment/);
  assert.match(code, /decrement/);
  const readValue = () => {
    const paragraphs = findAll(root, 'p');
    assert.equal(paragraphs.length, 1);
    return paragraphs[0].textContent;
  };
  assert.equal(readValue(), '0');
  findButtons(root).find(button => button.textContent === '+1').click();
  assert.equal(readValue(), '1');
  findButtons(root).find(button => button.textContent === '+1').click();
  assert.equal(readValue(), '2');
  findButtons(root).find(button => button.textContent === '-1').click();
  assert.equal(readValue(), '1');
  assert.deepEqual(errors, []);
});

test('host rejects unrecognized view types and never inserts HTML markup', () => {
  const {host, root} = setup();
  assert.throws(() => host.render({type: 'script', text: 'bad'}),
    /Unsupported view type/);
  host.render({type: 'text', text: '<img src=x onerror=alert(1)>'});
  assert.equal(findAll(root, 'img').length, 0);
  assert.equal(root.textContent, '<img src=x onerror=alert(1)>');
});

test('a button with update outside a state component reports a useful error', () => {
  const {host, root, errors} = setup();
  host.render({type: 'button', label: 'Bad', update: n => n + 1});
  findButtons(root)[0].click();
  assert.deepEqual(errors, ['button.update requires a state parent']);
});

test('UI preview is a script-enabled, opaque-origin iframe without direct Studio access', () => {
  const app = read('app.js');
  const index = read('index.html');
  const preview = read('ui-preview.html');
  const sw = read('sw.js');
  assert.match(app, /setAttribute\('sandbox', 'allow-scripts'\)/);
  assert.doesNotMatch(app, /setAttribute\('sandbox', 'allow-scripts allow-same-origin'\)/);
  assert.match(index, /id="previewUI"/);
  assert.match(preview, /ui-host\.js/);
  assert.match(preview, /ui-preview\.js/);
  for (const filename of ['ui-preview.html', 'ui-host.js', 'ui-preview.js']) {
    assert.ok(sw.includes('./' + filename), filename);
  }
});


test('0.15 greeting uses actual Mira constructors, input binding and nullary closure', () => {
  const {host, root, errors, document} = setup();
  const example = demo('gui-greeting');
  assert.equal(example.library,'lib/gui.mira');
  const library = readFileSync(resolve(fileURLToPath(new URL('../',import.meta.url)), example.library), 'utf8');
  assert.ok(example.source.startsWith(library));
  compileAndRun(example,host);
  let input = findAll(root,'input')[0];
  assert.equal(input.value,'Mira');
  const originalInput = input;
  input.focus();
  input.value = 'Ada';
  input.setSelectionRange(2,2,'none');
  input.dispatch('input',{isComposing:true});
  assert.equal(findAll(root,'p')[0].textContent,'Mira');
  input.dispatch('compositionend');
  input = findAll(root,'input')[0];
  assert.equal(input,originalInput);
  assert.equal(input.value,'Ada');
  assert.equal(findAll(root,'p')[0].textContent,'Ada');
  assert.equal(document.activeElement,input);
  assert.equal(input.selectionStart,2);
  input.value = 'Ada Lovelace';
  input.dispatch('input');
  assert.equal(findAll(root,'input')[0],originalInput);
  assert.equal(findAll(root,'p')[0].textContent,'Ada Lovelace');
  findButtons(root)[0].click();
  assert.match(findAll(root,'dialog')[0].textContent,/Ada Lovelace/);
  assert.deepEqual(errors,[]);
});

test('0.15 lesson form preserves all model fields across text, button, select and checkbox transitions', () => {
  const {host,root,errors} = setup();
  compileAndRun(demo('gui-lesson'),host);
  const textValues = () => findAll(root,'p').map(node=>node.textContent);
  assert.ok(textValues().includes('60'));
  let name = findAll(root,'input').find(node=>node.type==='text');
  name.value='Lia';
  name.dispatch('input');
  findButtons(root).find(node=>node.textContent==='+1 ora').click();
  const select = findAll(root,'select')[0];
  select.value='Online';
  select.dispatch('change');
  const checkbox = findAll(root,'input').find(node=>node.type==='checkbox');
  checkbox.checked=true;
  checkbox.dispatch('change');
  assert.ok(textValues().includes('Lia'));
  assert.ok(textValues().includes('Online'));
  assert.ok(textValues().includes('90'));
  assert.ok(textValues().includes('Saldato'));
  assert.equal(findAll(root,'input').find(node=>node.type==='text').value,'Lia');
  assert.equal(findAll(root,'input').find(node=>node.type==='checkbox').checked,true);
  assert.equal(findAll(root,'select')[0].value,'Online');
  assert.ok(findAll(root,'div').some(node=>node.className==='mira-ui-row'));
  for(let i=0;i<5;i++)findButtons(root).find(node=>node.textContent==='-1 ora').click();
  assert.ok(textValues().includes('30'));
  assert.deepEqual(errors,[]);
});

test('0.15 control validation and unsuccessful state refresh preserve prior state', () => {
  const {host,root,errors} = setup();
  assert.throws(()=>host.render({type:'input',label:'x',value:'a',update:()=>0}),/state parent/);
  assert.throws(()=>host.render({type:'state',initial:0,view:()=>({
    type:'select',value:'a',options:['a','a'],update:()=>0
  })}),/unique string options/);
  host.render({type:'state',initial:0,view:n=>n<0?{type:'unknown'}:{
    type:'column',children:[
      {type:'text',text:n},
      {type:'button',label:'bad',update:()=>-1},
      {type:'button',label:'good',update:old=>old+1}
    ]
  }});
  findButtons(root)[0].click();
  assert.match(errors[0],/Unsupported view type/);
  findButtons(root)[1].click();
  assert.equal(findAll(root,'p')[0].textContent,'1');
});

test('0.15 GUI constructors have equivalent native JS and PHP output as ordinary Mira functions', () => {
  const library = readFileSync(resolve(root,'lib/gui.mira'),'utf8');
  const source = library + '\nresult = row: [title: "Mira", text: 42];';
  const js = compiler.compile(source,'js');
  assert.equal(js.ok,true,js.message);
  const actual = runInNewContext(js.output+'\nJSON.stringify(result)',{});
  const php = compiler.compile(source,'php');
  assert.equal(php.ok,true,php.message);
  const result = spawnSync('php',['-r',php.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout),JSON.parse(actual));
  assert.deepEqual(JSON.parse(actual),{type:'row',children:[{type:'title',text:'Mira'},{type:'text',text:42}]});
});


test('0.16 stable input and button identity, no redundant writes, current callback after refresh', () => {
  const {host, root, errors} = setup();
  compileAndRun(demo('gui-greeting'),host);
  const input = findAll(root,'input')[0];
  const button = findButtons(root)[0];
  const text = findAll(root,'p')[0];
  let writes = 0;
  let value = input.value;
  Object.defineProperty(input,'value',{get:()=>value,set:v=>{writes++;value=v;}});
  input.value='new';
  input.dispatch('input');
  assert.equal(writes,1,'only user write, no redundant DOM assignment');
  assert.equal(findAll(root,'input')[0],input);
  assert.equal(findButtons(root)[0],button);
  assert.equal(findAll(root,'p')[0],text);
  button.click();
  assert.match(findAll(root,'dialog')[0].textContent,/new/);
  assert.deepEqual(errors,[]);
});

test('0.16 independent child states survive parent refresh, with fresh outer closures', () => {
  const {host,root,errors}=setup();
  compileAndRun(demo('gui-independent'),host);
  const buttons=()=>findButtons(root);
  const press=label=>buttons().find(n=>n.textContent===label).click();
  const values=()=>findAll(root,'p').map(n=>n.textContent);
  const child=buttons().find(n=>n.textContent==='A +1');
  press('A +1'); press('A +1'); press('B +1');
  assert.deepEqual(values(),['1','2','1']);
  press('Cambia passo');
  assert.deepEqual(values(),['2','2','1']);
  assert.equal(buttons().find(n=>n.textContent==='A +1'),child);
  press('A +1');
  assert.deepEqual(values(),['2','4','1']);
  assert.deepEqual(errors,[]);
});

test('0.16 changing a state key resets just that subtree and deactivates removed callbacks', () => {
  const {host,root,errors}=setup();
  compileAndRun(demo('gui-reset'),host);
  const buttons=()=>findButtons(root);
  const press=label=>buttons().find(n=>n.textContent===label).click();
  const values=()=>findAll(root,'p').map(n=>n.textContent);
  const child=buttons().find(n=>n.textContent==='Incrementa');
  press('Incrementa'); press('Incrementa');
  assert.deepEqual(values(),['A','2']);
  press('Nuova sessione');
  assert.deepEqual(values(),['B','0']);
  assert.notEqual(buttons().find(n=>n.textContent==='Incrementa'),child);
  child.click();
  assert.deepEqual(values(),['B','0']);
  press('Incrementa');
  assert.deepEqual(values(),['B','1']);
  assert.deepEqual(errors,[]);
});

test('0.16 validation of nested updates is atomic and structural replacement works', () => {
  const {host,root,errors}=setup();
  host.render({type:'state',initial:0,view:n=>({type:'column',children:[
    {type:'text',text:n},
    {type:'button',label:'next',update:old=>old+1},
    n===1?{type:'title',text:'changed'}:n===2?{type:'unknown'}:{type:'text',text:'start'}
  ]})});
  const button=findButtons(root)[0];
  const stable=findAll(root,'p')[0];
  button.click();
  assert.equal(findAll(root,'p')[0],stable);
  assert.equal(stable.textContent,'1');
  assert.equal(findAll(root,'h2')[0].textContent,'changed');
  button.click();
  assert.equal(stable.textContent,'1');
  assert.match(errors[0],/Unsupported view type/);
  button.click();
  assert.equal(errors.length,2,'failed transition did not commit state');
});

test('0.16 select options and IME composition keep native controls and dispatch once', () => {
  const {host,root,errors}=setup();
  let transitions=0;
  host.render({type:'state',initial:{text:'',extra:false,choice:'A'},view:s=>({type:'column',children:[
    {type:'input',label:'Input',value:s.text,update:(old,text)=>{transitions++;return {...old,text};}},
    {type:'select',label:'Choose',value:s.choice,options:s.extra?['A','B']:['A'],update:(old,choice)=>({...old,choice})},
    {type:'button',label:'more',update:old=>({...old,extra:true})}
  ]})});
  const input=findAll(root,'input')[0];
  const select=findAll(root,'select')[0];
  input.dispatch('compositionstart');
  input.value='é';
  input.dispatch('input',{isComposing:true});
  findButtons(root)[0].click();
  assert.equal(input.value,'é');
  assert.equal(findAll(root,'select')[0],select);
  assert.equal(findAll(select,'option').length,2);
  input.dispatch('compositionend');
  input.dispatch('input');
  assert.equal(transitions,1);
  select.value='B';select.dispatch('change');
  assert.equal(select.value,'B');
  assert.equal(findAll(root,'input')[0],input);
  assert.deepEqual(errors,[]);
});


test('0.17 style composition, removal, validation and native identity', () => {
  const {host,root,errors}=setup();
  const decorate=(view,styles)=>({type:'styled',view,styles});
  host.render(decorate({type:'state',initial:0,view:n=>({
    type:'column',children:[
      decorate(decorate({type:'text',text:n},[{padding:6,color:'#000'}]),
        n===0?[{padding:12,background:'#fff',shadow:'hard'}]:[{padding:8}]),
      {type:'button',label:'next',update:old=>old+1}
    ]
  })},[{margin:10}]));
  const label=findAll(root,'p')[0];
  const slot=findAll(root,'section')[0];
  assert.equal(label.style.getPropertyValue('padding'),'12px');
  assert.equal(label.style.getPropertyValue('color'),'#000');
  assert.equal(label.style.getPropertyValue('background-color'),'#fff');
  findButtons(root)[0].click();
  assert.equal(findAll(root,'p')[0],label);
  assert.equal(label.style.getPropertyValue('padding'),'8px');
  assert.equal(label.style.getPropertyValue('background-color'),'');
  assert.equal(label.style.getPropertyValue('box-shadow'),'');
  assert.equal(slot.style.getPropertyValue('margin'),'10px');
  assert.equal(label.textContent,'1');
  const writes=label.styleWrites;
  findButtons(root)[0].click();
  assert.equal(label.styleWrites,writes,'identical style is not written again');
  for (const style of [{background:'url(https://example.com)'},{position:'fixed'},{padding:-1},{shadow:'toString'}]) {
    assert.throws(()=>host.render(decorate({type:'text',text:'bad'},[style])),/Invalid style value|Unsupported style property/);
  }
  assert.equal(findAll(root,'p')[0],label);
  assert.deepEqual(errors,[]);
});

test('0.17 invalid reactive style does not commit the view or state',()=>{
  const {host,root,errors}=setup();
  host.render({type:'state',initial:0,view:n=>({type:'column',children:[
    {type:'text',text:n},
    {type:'styled',view:{type:'text',text:'styled'},styles:[{padding:n===1?-1:5}]},
    {type:'button',label:'next',update:old=>old+1},
    {type:'button',label:'skip',update:old=>old+2}
  ]})});
  const value=findAll(root,'p')[0];
  findButtons(root)[0].click();
  assert.equal(value.textContent,'0');
  assert.match(errors[0],/Invalid style value/);
  findButtons(root)[1].click();
  assert.equal(value.textContent,'2');
});

test('0.17 grid and dashboard execute compiled Mira and preserve native identity',()=>{
  const {host,root,errors}=setup();
  compileAndRun(demo('gui-dashboard'),host);
  const grid=findAll(root,'div').find(n=>n.className==='mira-ui-grid');
  assert.equal(grid.style.getPropertyValue('grid-template-columns'),'repeat(2, minmax(0, 1fr))');
  const titles=findAll(root,'h2');
  assert.deepEqual(titles.map(n=>n.textContent),['Studio musicale','2','60']);
  findButtons(root)[0].click();
  assert.deepEqual(titles.map(n=>n.textContent),['Studio musicale','3','90']);
  assert.equal(findAll(root,'h2')[1],titles[1]);
  assert.deepEqual(errors,[]);
});

test('0.17 dynamic theme uses the same native view and removes unused style',()=>{
  const {host,root,errors}=setup();
  compileAndRun(demo('gui-style-toggle'),host);
  const panel=findAll(root,'div').find(n=>n.className==='mira-ui-column');
  const button=findButtons(root)[0];
  assert.equal(panel.style.getPropertyValue('background-color'),'#c1f1dc');
  button.click();
  assert.equal(panel.style.getPropertyValue('background-color'),'#202629');
  assert.notEqual(panel.style.getPropertyValue('box-shadow'),'');
  assert.equal(findButtons(root)[0],button);
  button.click();
  assert.equal(panel.style.getPropertyValue('background-color'),'#c1f1dc');
  assert.equal(panel.style.getPropertyValue('box-shadow'),'');
  assert.deepEqual(errors,[]);
});

test('0.17 styled grid constructors return identical records on JS and PHP',()=>{
  const source=readFileSync(resolve(root,'lib/gui.mira'),'utf8')+
    '\nresult = styled: (grid: 2, children: [title: "Mira"]), with: [{padding: 12}];';
  const js=compiler.compile(source,'js');
  const php=compiler.compile(source,'php');
  assert.equal(js.ok,true,js.message);
  assert.equal(php.ok,true,php.message);
  const value=JSON.parse(runInNewContext(js.output+'\nJSON.stringify(result)',{}));
  const executed=spawnSync('php',['-r',php.output.replace(/^<\?php/,'')+'\necho json_encode($result);'],{encoding:'utf8'});
  assert.equal(executed.status,0,executed.stderr);
  assert.deepEqual(JSON.parse(executed.stdout),value);
  assert.deepEqual(value,{type:'styled',view:{type:'grid',columns:2,children:[{type:'title',text:'Mira'}]},styles:[{padding:12}]});
});

test('0.17 synthetic GUI benchmark counts actual element allocations and style writes', t=>{
  const {host,root,document,errors}=setup();
  const decorate=(view,styles)=>({type:'styled',view,styles});
  const view=n=>({type:'column',children:[
    ...Array.from({length:100},(_,i)=>decorate({type:'text',text:i===0?n:i},[{padding:4}])),
    {type:'button',label:'next',update:old=>old+1}
  ]});
  host.render({type:'state',initial:0,view});
  const initial=document.created;
  const labels=findAll(root,'p');
  const beforeWrites=labels.reduce((n,x)=>n+x.styleWrites,0);
  const button=findButtons(root)[0];
  const start=performance.now();
  for(let i=0;i<100;i++)button.click();
  const incrementalMs=performance.now()-start;
  const incremental=document.created-initial;
  const incrementalStyleWrites=labels.reduce((n,x)=>n+x.styleWrites,0)-beforeWrites;
  assert.equal(labels[0].textContent,'100');
  const before=document.created;
  const fullStart=performance.now();
  let fullStyleWrites=0;
  for(let i=1;i<=100;i++){
    host.render({type:'state',initial:i,view});
    fullStyleWrites+=findAll(root,'p').reduce((n,x)=>n+x.styleWrites,0);
  }
  const fullMs=performance.now()-fullStart;
  const full=document.created-before;
  assert.equal(incremental,0);
  assert.equal(full,10300);
  assert.equal(incrementalStyleWrites,0);
  assert.equal(fullStyleWrites,10000);
  assert.deepEqual(errors,[]);
  t.diagnostic(JSON.stringify({updates:100,viewNodes:103,incremental,full,incrementalStyleWrites,fullStyleWrites,incrementalMs,fullMs,environment:'simulated DOM'}));
});


test('0.20 specialized styles preserve native nodes and reject invalid changes atomically',()=>{
  const {host,root,errors,document}=setup();
  const sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);
  runInNewContext(read('gui-specialize.js'),sandbox);
  const source='advance: model = {count: (model ~ count + 1)}; view: model = {type: "column", children: [{type: "text", text: (model ~ count)}, {type: "styled", view: {type: "styled", view: {type: "title", text: "Color"}, styles: [{padding: (if (model ~ count == 2) then 0 - 1 else 4)}]}, styles: [{padding: 8, background: (if (model ~ count == 0) then "#fff" else "#000")}]}, {type: "button", label: "Next", update: (advance: _)}]};';
  const compiled=sandbox.MiraGuiSpecialize.compile(compiler,source,'view:');
  const app=sandbox.MiraGuiSpecialize.mount(compiled,root,{count:0},message=>errors.push(message));
  const text=findAll(root,'p')[0], title=findAll(root,'h2')[0],button=findButtons(root)[0];
  assert.equal(title.style.getPropertyValue('padding'),'8px');
  assert.equal(title.style.getPropertyValue('background-color'),'#fff');
  const initial=document.created;
  button.click();
  assert.equal(text.textContent,'1');
  assert.equal(title.style.getPropertyValue('background-color'),'#000');
  assert.equal(title.style.getPropertyValue('padding'),'8px');
  assert.equal(findAll(root,'h2')[0],title);
  assert.equal(document.created,initial);
  const writes=title.styleWrites;
  button.click();
  assert.equal(app.getState().count,1);
  assert.equal(text.textContent,'1');
  assert.equal(title.styleWrites,writes);
  assert.match(errors[0],/Invalid style value/);
  host.render({type:'state',initial:{count:0},view:compiled.program.view});
  const normalButton=findButtons(root)[0];
  normalButton.click();normalButton.click();
  assert.equal(findAll(root,'p')[0].textContent,'1');
  assert.match(errors[1],/Invalid style value/);
});


test('0.21 specialized form keeps controls, current state, focus and IME',()=>{
  const {root,document,errors}=setup();
  const sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);
  runInNewContext(read('gui-specialize.js'),sandbox);
  runInNewContext(read('gui-benchmark.js'),sandbox);
  const compiled=sandbox.MiraGuiSpecialize.compile(compiler,sandbox.MiraGuiBench.formSource(1),'form view:');
  const app=sandbox.MiraGuiSpecialize.mount(compiled,root,{student:'Ada',paid:false,mode:'In presenza'},msg=>errors.push(msg));
  const [input,check]=findAll(root,'input'), select=findAll(root,'select')[0];
  const labels=findAll(root,'p'), reset=findButtons(root)[0], created=document.created;
  input.focus();
  let writes=0, value=input.value;
  Object.defineProperty(input,'value',{get:()=>value,set:v=>{writes++;value=v;}});
  input.value='Ada Lovelace';input.setSelectionRange(3,3);input.dispatch('input');
  assert.equal(writes,1);assert.equal(labels[0].textContent,'Ada Lovelace');
  assert.equal(document.activeElement,input);assert.equal(input.selectionStart,3);
  input.dispatch('compositionstart');input.value='新';input.dispatch('input',{isComposing:true});
  check.checked=true;check.dispatch('change');
  assert.equal(input.value,'新');assert.equal(app.getState().student,'Ada Lovelace');
  assert.equal(labels[1].textContent,'Saldato');
  input.dispatch('compositionend');input.dispatch('input');
  assert.equal(app.getState().student,'新');assert.equal(labels[0].textContent,'新');
  select.value='Online';select.dispatch('change');
  assert.equal(app.getState().paid,true);assert.equal(labels[2].textContent,'Online');
  reset.click();
  assert.equal(input.value,'Ada');assert.equal(check.checked,false);assert.equal(select.value,'In presenza');
  assert.equal(findAll(root,'input')[0],input);assert.equal(document.created,created);
  assert.deepEqual(errors,[]);
});

test('0.21 invalid controlled transition rolls back input and other slots',()=>{
  const {root,errors}=setup();
  const sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);
  runInNewContext(read('gui-specialize.js'),sandbox);
  const source='view: model = {type: "column", children: [{type: "text", text: (model ~ name)}, {type: "input", label: "Nome", value: (model ~ name), update: {old, entered | {name: (if (entered == "bad") then 42 else entered)}}}]};';
  const compiled=sandbox.MiraGuiSpecialize.compile(compiler,source,'view:');
  const app=sandbox.MiraGuiSpecialize.mount(compiled,root,{name:'Ada'},msg=>errors.push(msg));
  const input=findAll(root,'input')[0],label=findAll(root,'p')[0];
  input.value='bad';input.dispatch('input');
  assert.equal(app.getState().name,'Ada');assert.equal(label.textContent,'Ada');assert.equal(input.value,'Ada');
  assert.match(errors[0],/input.value must be a string/);
  input.value='OK';input.dispatch('input');assert.equal(label.textContent,'OK');
  // Detached controls cannot trigger a previous specialized application.
  sandbox.MiraGuiSpecialize.mount(compiled,root,{name:'New'},msg=>errors.push(msg));
  input.value='stale';input.dispatch('input');
  assert.equal(app.getState().name,'OK');assert.equal(findAll(root,'p')[0].textContent,'New');
});


test('0.22 canonical dashboard and lesson specialize without rewriting their views',()=>{
  const sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);
  runInNewContext(read('gui-specialize.js'),sandbox);
  const source=id=>{
    const full=demo(id).source;
    const end=full.lastIndexOf('\nrender ');
    assert.ok(end>0,'expected final render statement');
    return full.slice(0,end);
  };
  {
    const {root,errors,document}=setup();
    const compiled=sandbox.MiraGuiSpecialize.compile(compiler,source('gui-dashboard'),'dashboard:');
    const app=sandbox.MiraGuiSpecialize.mount(compiled,root,2,msg=>errors.push(msg));
    const titles=findAll(root,'h2'),created=document.created;
    assert.deepEqual(titles.map(n=>n.textContent),['Studio musicale','2','60']);
    findButtons(root)[0].click();
    assert.equal(app.getState(),3);
    assert.deepEqual(titles.map(n=>n.textContent),['Studio musicale','3','90']);
    assert.equal(findAll(root,'h2')[1],titles[1]);
    assert.equal(document.created,created);
    assert.deepEqual(errors,[]);
  }
  {
    const {root,errors,document}=setup();
    const compiled=sandbox.MiraGuiSpecialize.compile(compiler,source('gui-lesson'),'lesson view:');
    const app=sandbox.MiraGuiSpecialize.mount(compiled,root,{student:'Ada',hours:2,paid:false,mode:'In presenza'},msg=>errors.push(msg));
    const [input,check]=findAll(root,'input'),select=findAll(root,'select')[0];
    const created=document.created;
    input.value='Mira';input.dispatch('input');
    findButtons(root).find(n=>n.textContent==='+1 ora').click();
    check.checked=true;check.dispatch('change');
    select.value='Online';select.dispatch('change');
    assert.equal(app.getState().student,'Mira');
    assert.equal(app.getState().hours,3);
    assert.equal(app.getState().paid,true);
    assert.equal(app.getState().mode,'Online');
    assert.deepEqual(findAll(root,'p').map(p=>p.textContent),['3','Mira','Online','Compenso in euro (30 / ora)','90','Saldato']);
    assert.equal(document.created,created);
    assert.deepEqual(errors,[]);
  }
});


test('0.23 hybrid regions share root state, preserve nested state and replace generic shape',()=>{
  const {root,errors}=setup(),sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);
  runInNewContext(read('gui-specialize.js'),sandbox);
  const library=readFileSync(resolve(fileURLToPath(new URL('../',import.meta.url)),'lib/gui.mira'),'utf8');
  const source=library+'\n'+
    'fixed: n = column: [text: n, button: "Fixed", update: {old | old + 1}];\n'+
    'variable: n = column: [button: "Generic", update: {old | old + 1}, (if (n % 2 == 0) then (title: "Even") else (text: "Odd")), state: 0, view: {child | row: [text: child, button: "Local", update: {old | old + 1}]}];';
  const compiled=sandbox.MiraGuiSpecialize.compileHybrid(compiler,source,['fixed:','variable:']);
  assert.ok(compiled.regions[0].specialized);assert.equal(compiled.regions[1].specialized,null);
  let visits=0;const view=compiled.regions[0].view;
  compiled.regions[0].view=n=>{visits++;return view(n);};
  const app=sandbox.MiraGuiSpecialize.mountHybrid(compiled,root,0,msg=>errors.push(msg));
  const label=findAll(root,'p')[0],fixed=findButtons(root)[0];
  const local=findButtons(root).find(n=>n.textContent==='Local');
  local.click();local.click();fixed.click();
  assert.equal(app.getState(),1);assert.equal(label.textContent,'1');
  assert.equal(findAll(root,'p')[0],label);
  assert.equal(findAll(root,'p').at(-1).textContent,'2');
  assert.equal(findButtons(root).find(n=>n.textContent==='Local'),local);
  assert.ok(findAll(root,'p').some(p=>p.textContent==='Odd'));
  findButtons(root).find(n=>n.textContent==='Generic').click();
  assert.equal(app.getState(),2);assert.equal(label.textContent,'2');
  assert.equal(findAll(root,'h2')[0].textContent,'Even');
  assert.equal(findAll(root,'p').at(-1).textContent,'2');
  assert.equal(visits,1,'specialized view evaluated only at mount');
  assert.deepEqual(errors,[]);
});

test('0.23 invalid generic or specialized region rolls back all regions and model',()=>{
  const {root,errors}=setup(),sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
  const source='fixed: n = {type: "styled", view: {type: "text", text: n}, styles: [{padding: (if (n == 2) then (0 - 1) else 4)}]};\n'+
    'other: n = {type: "column", children: [{type: "button", label: "Bad generic", update: {old | 1}}, {type: "button", label: "Bad fixed", update: {old | 2}}, {type: "button", label: "Good", update: {old | 3}}, (if (n == 1) then {type: "unknown"} else {type: "text", text: n})]};';
  const compiled=sandbox.MiraGuiSpecialize.compileHybrid(compiler,source,['fixed:','other:']);
  const app=sandbox.MiraGuiSpecialize.mountHybrid(compiled,root,0,msg=>errors.push(msg));
  const [fixed,other]=findAll(root,'p');
  findButtons(root)[0].click();findButtons(root)[1].click();
  assert.equal(app.getState(),0);assert.equal(fixed.textContent,'0');assert.equal(other.textContent,'0');
  assert.match(errors[0],/Unsupported view type/);assert.match(errors[1],/Invalid style value/);
  findButtons(root)[2].click();
  assert.equal(app.getState(),3);assert.equal(fixed.textContent,'3');assert.equal(other.textContent,'3');
});

test('0.23 hybrid controlled input uses the same state and survives generic updates',()=>{
  const {root,errors,document}=setup(),sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
  const source='fixed: model = {type: "input", label: "Name", value: (model ~ name), update: {old, entered | {name: entered, count: (old ~ count)}}};\n'+
    'other: model = {type: "column", children: [{type: "button", label: "Next", update: {old | {name: (old ~ name), count: (old ~ count + 1)}}}, (if (model ~ count == 0) then {type: "title", text: (model ~ name)} else {type: "text", text: (model ~ name)})]};';
  const compiled=sandbox.MiraGuiSpecialize.compileHybrid(compiler,source,['fixed:','other:']);
  const app=sandbox.MiraGuiSpecialize.mountHybrid(compiled,root,{name:'Ada',count:0},msg=>errors.push(msg));
  const input=findAll(root,'input')[0];input.focus();input.value='Mira';input.setSelectionRange(2,2);input.dispatch('input');
  assert.equal(findAll(root,'h2')[0].textContent,'Mira');
  findButtons(root)[0].click();
  assert.equal(app.getState().count,1);assert.equal(findAll(root,'p')[0].textContent,'Mira');
  assert.equal(findAll(root,'input')[0],input);assert.equal(document.activeElement,input);assert.equal(input.selectionStart,2);
  assert.deepEqual(errors,[]);
});


test('0.24 automatic partition matches original view through root updates and preserves identity',()=>{
  const {root,errors}=setup(), normal=setup(),sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
  runInNewContext(read('gui-benchmark.js'),sandbox);
  const source=sandbox.MiraGuiBench.hybridSource(5);
  const compiled=sandbox.MiraGuiSpecialize.compileAuto(compiler,source,'hybrid view:');
  assert.equal(compiled.mode,'hybrid');
  assert.deepEqual(Array.from(compiled.regions,r=>r.selector),['fixed panel:','changing panel:']);
  const app=sandbox.MiraGuiSpecialize.mountAuto(compiled,root,0,msg=>errors.push(msg));
  normal.host.render({type:'state',initial:0,view:compiled.view});
  const snapshot=node=>({tag:node.tagName,cls:node.className,text:node.textContent,children:node.children.map(snapshot)});
  const label=findAll(root,'p')[0],button=findButtons(root)[0];
  for(let n=0;n<6;n++){
    assert.deepEqual(snapshot(root),snapshot(normal.root));
    assert.equal(app.getState(),n);
    assert.equal(findAll(root,'p')[0],label);
    assert.equal(findButtons(root)[0],button);
    button.click();findButtons(normal.root)[0].click();
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(normal.errors,[]);
});

test('0.24 automatic generic fallback preserves actual constructor semantics and state',()=>{
  const {root,errors}=setup(),sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
  const source='column: items = {type: "row", children: items};\n'+
    'fixed: n = {type: "text", text: n};\n'+
    'changing: n = {type: "column", children: [{type: "button", label: "Next", update: {old | old + 1}}, (if (n == 0) then {type: "title", text: n} else {type: "text", text: n})]};\n'+
    'view: n = column: [fixed: n, changing: n];';
  const compiled=sandbox.MiraGuiSpecialize.compileAuto(compiler,source,'view:');
  assert.equal(compiled.mode,'generic');
  const app=sandbox.MiraGuiSpecialize.mountAuto(compiled,root,0,msg=>errors.push(msg));
  assert.equal(root.children[0].children[0].className,'mira-ui-row');
  findButtons(root)[0].click();assert.equal(app.getState(),1);
  assert.equal(findAll(root,'p')[0].textContent,'1');
  assert.deepEqual(errors,[]);
});

test('0.24 automatic fully specialized mode preserves root shape',()=>{
  const {root,errors}=setup(),sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
  const source='view: n = {type: "row", children: [{type: "text", text: n}, {type: "button", label: "Next", update: {old | old + 1}}]};';
  const compiled=sandbox.MiraGuiSpecialize.compileAuto(compiler,source,'view:');
  assert.equal(compiled.mode,'specialized');
  const app=sandbox.MiraGuiSpecialize.mountAuto(compiled,root,0,msg=>errors.push(msg));
  assert.equal(root.children[0].children[0].className,'mira-ui-row');
  findButtons(root)[0].click();
  assert.equal(app.getState(),1);assert.equal(findAll(root,'p')[0].textContent,'1');
  assert.deepEqual(errors,[]);
});


test('0.25 preview automatically specializes canonical examples and preserves ordinary fallback',()=>{
  const sandbox={};
  runInNewContext(read('gui-specialize.js'),sandbox);
  for(const [id,mode] of [['gui-dashboard','specialized'],['gui-lesson','specialized'],['gui-independent','generic'],['gui-style-toggle','generic'],['browser-alert','generic']]){
    const plan=sandbox.MiraGuiSpecialize.previewPlan(compiler,demo(id).source,manifest);
    assert.equal(plan.mode,mode,id+': '+plan.reason);
    const description=sandbox.MiraGuiSpecialize.describe(plan);
    assert.equal(description.mode,mode);
    if(mode==='specialized')assert.ok(description.regions[0].slots.length>0);
  }
  const library=readFileSync(resolve(root,'lib/gui.mira'),'utf8');
  const source=library+'\nfixed: n = text: n; changing: n = if (n == 0) then (title: n) else (text: n); view: n = column: [fixed: n, changing: n]; render (state: 0, view: (view: _));';
  const plan=sandbox.MiraGuiSpecialize.previewPlan(compiler,source,manifest);
  assert.equal(plan.mode,'hybrid',plan.reason);
  const description=sandbox.MiraGuiSpecialize.describe(plan);
  assert.equal(description.regions[0].mode,'specialized');
  assert.equal(description.regions[1].mode,'generic');
  assert.ok(description.regions[1].reason);
});

test('0.25 preview plans reject effects, multiple renders, keyed state and disguised constructors',()=>{
  const sandbox={};runInNewContext(read('gui-specialize.js'),sandbox);
  const library=readFileSync(resolve(root,'lib/gui.mira'),'utf8');
  const tail='view: n = text: n; render (state: 0, view: (view: _));';
  for(const source of [
    library+'\nlog "hello"; '+tail,
    library+'\nvalue = 1 + 2; '+tail,
    library+'\nview: n = text: n; render (state: 0, key: "x", view: (view: _));',
    library+'\nview: n = text: n; render (state: 0, view: (view: _)); render (state: 1, view: (view: _));',
    'state: initial, view: factory = {type: "state", initial: 10, view: factory}; view: n = {type: "text", text: n}; render (state: 0, view: (view: _));',
    library+'\nview: n = text: n; render (state: (1 + 2), view: (view: _));'
  ])assert.equal(sandbox.MiraGuiSpecialize.previewPlan(compiler,source,manifest).mode,'generic',source);
});

test('0.25 iframe protocol executes actual generated program and reports strategy and slots',()=>{
  const {root:mount,document}=setup();
  const nodes={ 'mira-root':mount, errors:document.createElement('div'),
    'renderer-status':document.createElement('summary'),'renderer-plan':document.createElement('pre')};
  document.getElementById=id=>nodes[id];
  let handler;const messages=[];
  const parent={postMessage(message){messages.push(message);}};
  const sandbox={document,window:{parent,addEventListener(type,fn){if(type==='message')handler=fn;}},
    performance:{now:()=>0}};
  for(const file of ['compiler.js','ui-host.js','gui-specialize.js','ui-preview.js'])runInNewContext(read(file),sandbox);
  const example=demo('gui-dashboard');
  const compiled=compiler.compile(example.source,'js',manifest);
  const send=mode=>handler({source:parent,data:{type:'mira-ui:run',source:example.source,code:compiled.output,hostJson:manifest,mode}});
  send('auto');
  assert.equal(nodes['renderer-status'].textContent,'Renderer: Specializzato');
  assert.match(nodes['renderer-plan'].textContent,/Slot dinamici/);
  assert.match(nodes['renderer-plan'].textContent,/Montaggio/);
  findButtons(mount)[0].click();
  assert.deepEqual(findAll(mount,'h2').map(n=>n.textContent),['Studio musicale','3','90']);
  send('generic');
  assert.equal(nodes['renderer-status'].textContent,'Renderer: Generico');
  findButtons(mount)[0].click();
  assert.deepEqual(findAll(mount,'h2').map(n=>n.textContent),['Studio musicale','3','90']);
  assert.ok(messages.some(m=>m.type==='mira-ui:ready'));
  assert.equal(messages.filter(m=>m.type==='mira-ui:error').length,0);
});


test('0.27 deferred commits preserve every transition, validation, and mount ownership',async()=>{
  const {root,errors}=setup(),sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
  const source='bad: n = {x: {| n}}; view: n = {type: "column", children: [{type: "text", text: n}, {type: "button", label: "Next", update: {old | old + 1}}, {type: "button", label: "Bad", update: (bad: _)}]};';
  const compiled=sandbox.MiraGuiSpecialize.compile(compiler,source,'view:');
  for(const mode of ['microtask','frame']){
    const scheduled=[],writes=[];
    const app=sandbox.MiraGuiSpecialize.mount(compiled,root,0,msg=>errors.push(msg),'content',
      {mode,schedule:fn=>scheduled.push(fn),onCommit:n=>writes.push(n)});
    const [button,bad]=findButtons(root),label=findAll(root,'p')[0];
    button.click();button.click();bad.click();button.click();
    assert.equal(app.getState(),3);
    assert.equal(label.textContent,'0');
    assert.equal(scheduled.length,1);
    const done=app.whenIdle();scheduled.shift()();await done;
    assert.equal(label.textContent,'3');assert.deepEqual(writes,[1]);
    button.click();
    const stale=app.whenIdle();
    sandbox.MiraGuiSpecialize.mount(compiled,root,42,msg=>errors.push(msg));
    scheduled.shift()();await stale;
    assert.equal(findAll(root,'p')[0].textContent,'42');
    assert.deepEqual(writes,[1]);
  }
  assert.equal(errors.length,2);
  assert.ok(errors.every(msg=>/data next state/.test(msg)));
});


test('0.30 imported GUI works with automatic preview and normal host',()=>{
  const {root,errors}=setup(),sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
  const source='import "lib/gui.mira";\nview: n = column: [text: n, button: "Next", update: {old | old + 1}];\nrender (state: 0, view: (view: _));';
  const built=compiler.compile(source,'js',manifest);
  assert.equal(built.ok,true,built.message);
  const plan=sandbox.MiraGuiSpecialize.previewPlan(compiler,source,manifest);
  assert.equal(plan.mode,'specialized',plan.reason);
  const app=sandbox.MiraGuiSpecialize.mountAuto(plan,root,0,msg=>errors.push(msg));
  findButtons(root)[0].click();
  assert.equal(app.getState(),1);assert.equal(findAll(root,'p')[0].textContent,'1');
  assert.deepEqual(errors,[]);
});


test('0.31 record patches preserve controlled form state and specialized rendering',()=>{
  const source=demo('record-update-form').source;
  const initial={student:'Ada',hours:2,paid:false};
  for(const mode of ['generic','specialized']){
    const {root,errors,host,document}=setup(),sandbox={};
    runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
    const head=source.slice(0,source.lastIndexOf('\nrender '));
    const compiled=compiler.compile(head,'js');
    assert.equal(compiled.ok,true,compiled.message);
    const view=runInNewContext(compiled.output+'\nview',{});
    const app=mode==='generic'?host.renderState(view,initial):
      sandbox.MiraGuiSpecialize.mountAuto(sandbox.MiraGuiSpecialize.compileAuto(compiler,head,'view:'),root,initial,msg=>errors.push(msg));
    if(mode==='specialized')assert.equal(sandbox.MiraGuiSpecialize.compileAuto(compiler,head,'view:').mode,'specialized');
    const [input,check]=findAll(root,'input');input.focus();input.value='Mira';input.setSelectionRange(2,2);input.dispatch('input');
    findButtons(root)[0].click();check.checked=true;check.dispatch('change');
    assert.equal(JSON.stringify(app.getState()),'{"student":"Mira","hours":3,"paid":true}');
    assert.equal(JSON.stringify(initial),'{"student":"Ada","hours":2,"paid":false}');
    assert.equal(findAll(root,'input')[0],input);assert.equal(document.activeElement,input);assert.equal(input.selectionStart,2);
    assert.deepEqual(errors,[]);
  }
});


test('0.32 native collections render a variable list without host collection callbacks',()=>{
  const {root,errors,host}=setup(),sandbox={};
  runInNewContext(read('gui-specialize.js'),sandbox);
  const source=demo('sequence-gui-list').source;
  const compiled=compiler.compile(source,'js',manifest);
  assert.equal(compiled.ok,true,compiled.message);
  assert.equal(sandbox.MiraGuiSpecialize.previewPlan(compiler,source,manifest).mode,'generic');
  new Function('__miraHost',compiled.output)(host);
  assert.deepEqual(findAll(root,'p').map(n=>n.textContent),['Ada','Lia']);
  findButtons(root)[0].click();
  assert.deepEqual(findAll(root,'p').map(n=>n.textContent),['Ada','Lia','Nuova lezione']);
  findButtons(root)[1].click();
  assert.deepEqual(findAll(root,'p').map(n=>n.textContent),['Lia','Nuova lezione']);
  assert.deepEqual(errors,[]);
});


test('0.33 each preserves DOM, independent child state, selection and callbacks on reorder',()=>{
  const {root,errors,host,document}=setup(),sandbox={};
  runInNewContext(read('gui-specialize.js'),sandbox);
  const sample=demo('gui-keyed-students');
  assert.equal(sandbox.MiraGuiSpecialize.previewPlan(compiler,sample.source,manifest).mode,'generic');
  compileAndRun(sample,host);
  const [ada,lia]=findAll(root,'input');
  const [adaCount,liaCount]=findButtons(root).filter(b=>b.textContent==='+1');
  const action=name=>findButtons(root).find(b=>b.textContent===name).click();
  ada.value='A';ada.dispatch('input');adaCount.click();
  lia.value='Lia note';lia.dispatch('input');liaCount.click();liaCount.click();
  lia.focus();lia.setSelectionRange(2,4,'forward');
  const created=document.created;
  action('Inverti');
  assert.deepEqual(findAll(root,'h2').map(n=>n.textContent),['Lia','Ada']);
  assert.deepEqual(findAll(root,'input'),[lia,ada]);
  assert.deepEqual(findAll(root,'p').map(n=>n.textContent),['2','1']);
  assert.equal(lia.value,'Lia note');assert.equal(ada.value,'A');
  assert.equal(document.activeElement,lia);assert.equal(lia.selectionStart,2);
  assert.equal(document.created,created);
  action('Mostra/nascondi Ada');
  assert.deepEqual(findAll(root,'input'),[lia]);
  adaCount.click();ada.value='stale';ada.dispatch('input');
  assert.deepEqual(findAll(root,'p').map(n=>n.textContent),['2']);
  action('Mostra/nascondi Ada');
  const inputs=findAll(root,'input');
  assert.equal(inputs[0],lia);assert.notEqual(inputs[1],ada);assert.equal(inputs[1].value,'');
  assert.deepEqual(findAll(root,'p').map(n=>n.textContent),['2','0']);
  assert.deepEqual(errors,[]);
});

test('0.33 identity keys are sibling-scoped, typed, transparent and validated atomically',()=>{
  const {host,root,errors}=setup();
  const key=(k,view)=>({type:'keyed',key:k,view});
  const text=value=>({type:'text',text:value});
  const column=children=>({type:'column',children});
  const styled=view=>({type:'styled',view,styles:[{color:'#123456'}]});
  const app=host.renderState(n=>column([
    column(n===0?[styled(key(1,text('numeric'))),key('1',text('string')),text('static')]:
      n===1?[key('1',text('string2')),key(1,{type:'title',text:'new type'}),text('static')]:
      [key('1',text('invalid')),key('1',text('duplicate'))]),
    column([key(1,text('other parent'))]),
    {type:'button',label:'Next',update:n=>n+1}
  ]),0);
  const [numeric,string,staticNode,other]=findAll(root,'p');
  assert.equal(numeric.style.getPropertyValue('color'),'#123456');
  findButtons(root)[0].click();
  assert.equal(app.getState(),1);
  assert.equal(findAll(root,'p')[0],string);
  assert.equal(string.textContent,'string2');
  assert.equal(findAll(root,'p')[1],staticNode);
  assert.equal(findAll(root,'p')[2],other);
  assert.equal(numeric.parentNode,null);
  const title=findAll(root,'h2')[0];
  findButtons(root)[0].click();
  assert.equal(app.getState(),1);
  assert.equal(findAll(root,'h2')[0],title);
  assert.equal(string.textContent,'string2');
  assert.match(errors[0],/Duplicate sibling identity/);
  for(const invalid of [null,'',1.5,Infinity,{},true]){
    assert.throws(()=>host.render(column([key(invalid,text('bad'))])),/Identity key must/);
  }
  assert.throws(()=>host.render(key(1,styled(key(2,text('bad'))))),/Multiple identity keys/);
  assert.equal(findAll(root,'h2')[0],title);
});

test('compiled effects demo dispatches through the real generic renderer', async () => {
  const {host,root,errors}=setup();
  const context={AbortController};
  runInNewContext(read('effects.js'),context);
  runInNewContext(read('effects-demo-program.js'),context);
  let app;
  const calls=[];
  context.MiraEffectsDemoProgram({
    start(spec) {
      app=context.MiraEffects.createApp(host,spec,{
        greeting(payload) {return new Promise((resolve,reject)=>calls.push({payload,resolve,reject}));}
      },error=>errors.push(String(error)));
    },
    send(message) {app.dispatch(message);}
  });
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const buttons=findButtons(root);
  buttons[0].click();
  buttons[2].click();
  buttons[1].click();
  await flush();
  assert.equal(calls.length,2);
  calls[1].reject(Error('offline'));
  await flush();
  calls[0].resolve({message:'stale'});
  await flush();
  assert.equal(app.getState().status,'offline');
  assert.equal(app.getState().count,1);
  assert.ok(root.textContent.includes('offline'));
  assert.equal(findButtons(root)[0],buttons[0]);
  assert.deepEqual(errors,[]);
});


test('Soil HTTP Lab mounts the real renderer and handles typed outcomes and cancellation',async()=>{
  const {host,root,errors,document}=setup();
  const errorNode=new FakeElement('p');
  document.getElementById=id=>id==='mount'?root:errorNode;
  const ctx={URL,AbortController,TextDecoder,Response,setTimeout,clearTimeout,document,
    window:{location:{href:'https://example.test/studio/http-lab.html'},addEventListener(){}},
    fetch:async()=>new Response('Real sample',{status:200}),
    MiraUiHost:{createUiHost:()=>host}};
  for(const name of ['effects.js','http-host.js','soil-http-program.js','http-lab-program.js','http-lab.js'])runInNewContext(read(name),ctx);
  const buttons=findButtons(root);
  assert.equal(buttons.length,5);
  const waitFor=async expected=>{
    for(let i=0;i<200&&!root.textContent.includes(expected);i++)await new Promise(r=>setTimeout(r,10));
    assert.ok(root.textContent.includes(expected),root.textContent+' / '+errorNode.textContent);
  };
  buttons[0].click();await waitFor('Real sample');
  buttons[1].click();await waitFor('http_status');assert.ok(root.textContent.includes('404'));
  buttons[2].click();await waitFor('http_timeout');
  buttons[3].click();await new Promise(r=>setImmediate(r));buttons[4].click();await waitFor('http_cancelled');
  buttons[3].click();await new Promise(r=>setImmediate(r));buttons[0].click();await waitFor('Real sample');
  assert.ok(!root.textContent.includes('http_cancelled'));
  assert.equal(findButtons(root)[0],buttons[0]);
  assert.deepEqual(errors,[]);assert.equal(errorNode.textContent,'');
  for(const name of ['http-lab.html','http-lab.mira','http-lab.js','http-lab-program.js','soil-http-program.js'])assert.ok(read('sw.js').includes('./'+name));
  assert.ok(read('index.html').includes('./http-lab.html'));
});

// 0.92 checked GUI regression tests; this file is executed by Studio CI.
{
const host=manifest;
const library=readFileSync(resolve(root,'lib/gui.mira'),'utf8');
const header='import "lib/gui.mira";\n';
const form=`view: model = column: [
  title: "Lezione",
  text: (model ~ hours),
  button: "+1", update: {old | {hours: (old ~ hours + 1), student: (old ~ student), paid: (old ~ paid)}},
  text input: "Nome", value: (model ~ student), update: {old, entered | {hours: (old ~ hours), student: entered, paid: (old ~ paid)}},
  checkbox: "Pagato", checked: (model ~ paid), update: {old, entered | {hours: (old ~ hours), student: (old ~ student), paid: entered}}
];
render (state: {hours: 2, student: "Ada", paid: false}, view: (view: _));`;
function ok(source,modules){
  const checked=compiler.check(source,host,modules);
  assert.equal(checked.ok,true,checked.message);
  return JSON.parse(checked.output);
}
function bad(source,pattern){
  const checked=compiler.check(header+source,host);
  assert.equal(checked.ok,false,source);
  assert.match(checked.message,pattern);
  for(const target of ['js','php']){
    const built=compiler.compile(header+source,target,host,false,undefined,true);
    assert.equal(built.ok,false,source);
  }
}
test('GUI checked: reusable heterogeneous view and immutable controlled form; zero emission overhead',()=>{
  const rows=ok(header+form);
  assert.match(rows.find(r=>r.name==='view:').type,/#GUI.View/);
  ok(library+'\n'+form);
  for(const target of ['js','php']){
    const checked=compiler.compile(header+form,target,host,false,undefined,true);
    const ordinary=compiler.compile(header+form,target,host);
    assert.equal(checked.ok,true,checked.message);
    assert.equal(ordinary.ok,true,ordinary.message);
    assert.equal(checked.output,ordinary.output);
  }
});
test('GUI checked: component polymorphism, independent child state and static root',()=>{
  ok(header+`label: n = text: n;
child: n = state: n, view: {old | button: "+1", update: {previous | previous + 1}};
parent: name = column: [label: name, label: 42, child: 0, text input: "Name", value: name, update: {old, entered | entered}];
render (state: "Ada", view: (parent: _));`);
  ok(header+'render (column: [title: "Static", text: 42]);');
  ok(header+'render (state: 0, view: {n | column: (each: [1, 2], identified by: {x | x}, view: {x | text: x})});');
});
test('GUI checked rejects wrong binding types, callbacks, child views and state escapes',()=>{
  bad('render (state: 0, view: {n | button: "Bad", update: {old | "wrong"}});',/expected .*got/);
  bad('render (state: 0, view: {n | checkbox: "Bad", checked: n, update: {old, x | old}});',/expected .*got/);
  bad('render (state: "a", view: {n | text input: "Bad", value: n, update: {old, x | x + 1}});',/expected .*got/);
  bad('render (state: "a", view: {n | choose: "Bad", value: n, options: [1, 2], update: {old, x | x}});',/expected .*got/);
  bad('render (state: 0, view: {n | button: "Bad", update: {old, extra | old}});',/arity/);
  bad('render (column: [text: "a", 42]);',/expected .*got/);
  bad('render (state: 0, view: {n | n});',/expected .*got/);
  bad('bad: x = button: "Bad", update: {old | old}; render (bad: 0);',/state owner/);
  bad('render {type: "text", text: "forged"};',/expected .*got/);
});
test('GUI ABI is pinned to exact library, not selector names or caller-controlled module paths',()=>{
  const fake=library.replace('type: "column"','type: "not a column"');
  const result=compiler.check(header+form,host,JSON.stringify({'lib/gui.mira':fake}));
  assert.equal(result.ok,false);
  const ordinary=compiler.check('column: xs = xs; result = column: [1, 2];');
  assert.equal(ordinary.ok,true,ordinary.message);
  assert.equal(JSON.parse(ordinary.output).find(r=>r.name==='result').type,'[Integer]');
});

}

test('GUI checked catalog forms actually mount and update using the ordinary and specialized renderers',()=>{
  for(const id of ['gui-checked-counter','gui-checked-form']){
    const source=demo(id).source;
    const checked=compiler.compile(source,'js',manifest,false,undefined,true);
    assert.equal(checked.ok,true,checked.message);
    const ordinary=compiler.compile(source,'js',manifest);
    assert.equal(checked.output,ordinary.output);
    const {root,host,errors}=setup();
    runInNewContext(checked.output,{__miraHost:host});
    const sandbox={};
    runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
    const plan=sandbox.MiraGuiSpecialize.previewPlan(compiler,source,manifest);
    assert.equal(plan.mode,'specialized',plan.reason);
    const specialized=setup();
    const initial=id==='gui-checked-counter'?0:{name:'Mira',active:true};
    const app=sandbox.MiraGuiSpecialize.mountAuto(plan,specialized.root,initial,msg=>specialized.errors.push(msg));
    for(const target of [root,specialized.root]){
      if(id==='gui-checked-counter'){
        findButtons(target)[0].click();
        assert.match(target.textContent,/1/);
      }else{
        const [input,check]=findAll(target,'input');
        input.value='Ada';input.dispatch('input');
        check.checked=false;check.dispatch('change');
        assert.match(target.textContent,/Ada/);
      }
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(specialized.errors,[]);
    assert.equal(JSON.stringify(app.getState()),JSON.stringify(id==='gui-checked-counter'?1:{name:'Ada',active:false}));
  }
});


test('GUI checked: independent style records in a literal layer list',()=>{
  const header='import "lib/gui.mira";\n';
  const source=header+`card: n = styled: (text: n), with: [{padding: 12}, {background: "#fff", radius: 4}];
render (state: 0, view: (card: _));`;
  const checked=compiler.check(source,manifest);
  assert.equal(checked.ok,true,checked.message);
  for(const target of ['js','php']){
    const built=compiler.compile(source,target,manifest,false,undefined,true);
    const ordinary=compiler.compile(source,target,manifest);
    assert.equal(built.ok,true,built.message);
    assert.equal(ordinary.ok,true,ordinary.message);
    assert.equal(built.output,ordinary.output);
    for(const invalid of [
      'render (styled: (text: "x"), with: [{padding: 12}, 42]);',
      'render (styled: 42, with: [{padding: 12}, {radius: 4}]);'
    ]){
      assert.equal(compiler.compile(header+invalid,target,manifest,false,undefined,true).ok,false,invalid);
    }
  }
  assert.equal(compiler.check(header+'render (styled: (text: "x"), with: []);',manifest).ok,true);
  assert.equal(compiler.check('result = [{padding: 12}, {radius: 4}];').ok,false);
  assert.equal(compiler.check('styled: x, with: ys = ys; result = styled: 0, with: [{padding: 12}, {radius: 4}];').ok,false);
  const {root,host,errors}=setup();
  const built=compiler.compile(source,'js',manifest,false,undefined,true);
  runInNewContext(built.output,{__miraHost:host});
  assert.match(root.textContent,/0/);
  assert.deepEqual(errors,[]);
});


test('GUI checked style vocabulary agrees with the actual host for known values',()=>{
  const header='import "lib/gui.mira";\n';
  const cases=[
    ['padding',0,true],['margin',4096,true],['gap',1.5,true],['radius',4097,false],
    ['paddingTop',8,true],['marginLeft',0,true],['rowGap',4,true],['columnGap',1.5,true],['paddingBottom',-1,false],['marginRight',4097,false],['height','auto',true],['minHeight',240,true],['maxHeight','fill',true],['height','20em',false],
    ['padding',-1,false],['borderWidth','12',false],['fontSize',true,false],
    ['fontWeight',100,true],['fontWeight',900,true],['fontWeight',450.5,false],['fontWeight',99,false],
    ['flex',100,true],['flex',101,false],['width','fill',true],['minWidth','auto',true],
    ['maxWidth',240,true],['width','100%',false],['width',false,false],
    ['background','#aBcD',true],['color','#12345678',true],['borderColor','currentColor',true],
    ['color','transparent',true],['background','red',false],['color','#12',false],
    ['borderStyle','dashed',true],['borderStyle','double',false],['align','baseline',true],
    ['justify','space-between',true],['wrap','nowrap',true],['textAlign','right',true],
    ['shadow','soft',true],['shadow','toString',false],['textAlign','justify',false],
    ['position','fixed',false]
  ];
  for(const [key,value,valid] of cases){
    const literal=typeof value==='number' && value<0 ? '(0 - '+Math.abs(value)+')' : JSON.stringify(value);
    const source=header+'render (styled: (text: "x"), with: [{'+key+': '+literal+'}]);';
    for(const target of ['js','php']){
      const checked=compiler.compile(source,target,manifest,false,undefined,true);
      assert.equal(checked.ok,valid,source+': '+checked.message);
      if(valid) assert.equal(checked.output,compiler.compile(source,target,manifest).output);
    }
    const {host}=setup();
    const spec={type:'styled',view:{type:'text',text:'x'},styles:[{[key]:value}]};
    if(valid) assert.doesNotThrow(()=>host.render(spec));
    else assert.throws(()=>host.render(spec),/Invalid style value|Unsupported style property/);
  }
});

test('GUI checked styles infer numeric parameters but leave computed domain checks to the host',()=>{
  const header='import "lib/gui.mira";\n';
  const source=header+'panel: n = styled: (text: "x"), with: [{padding: n}]; render (panel: 12);';
  assert.equal(compiler.check(source,manifest).ok,true);
  assert.equal(compiler.check(source.replace('panel: 12','panel: "wrong"'),manifest).ok,false);
  const unknown=source.replace('panel: 12','panel: 5000');
  const checked=compiler.compile(unknown,'js',manifest,false,undefined,true);
  assert.equal(checked.ok,true,checked.message);
  const {host}=setup();
  assert.throws(()=>runInNewContext(checked.output,{__miraHost:host}),/Invalid style value/);
  assert.equal(compiler.check(header+'render (styled: (text: "x"), with: [{notAStyle: 1}]);',manifest).ok,false);
  assert.equal(compiler.check('styled: x, with: y = y; result = styled: 0, with: [{notAStyle: 1}];').ok,true);
});


test('GUI checked style catalog example compiles and applies native CSS',()=>{
  const source=demo('gui-checked-styles').source;
  for(const target of ['js','php']){
    const compiled=compiler.compile(source,target,manifest,false,undefined,true);
    assert.equal(compiled.ok,true,compiled.message);
    assert.equal(compiled.output,compiler.compile(source,target,manifest).output);
  }
  const {root,host,errors}=setup();
  runInNewContext(compiler.compile(source,'js',manifest,false,undefined,true).output,{__miraHost:host});
  const panel=findAll(root,'div').find(n=>n.className==='mira-ui-column');
  assert.equal(panel.style.getPropertyValue('width'),'100%');
  assert.equal(panel.style.getPropertyValue('border-style'),'solid');
  assert.deepEqual(errors,[]);
});


test('GUI checked: widget domain checks agree with the native host on known inputs',()=>{
  const header='import "lib/gui.mira";\n';
  const cases=[
    ['grid: 1, children: []',{type:'grid',columns:1,children:[]},true],
    ['grid: 6, children: []',{type:'grid',columns:6,children:[]},true],
    ['grid: 0, children: []',{type:'grid',columns:0,children:[]},false],
    ['grid: 7, children: []',{type:'grid',columns:7,children:[]},false],
    ['grid: (3 + 4), children: []',{type:'grid',columns:7,children:[]},false],
    ['grid: 2.5, children: []',{type:'grid',columns:2.5,children:[]},false],
    ['keyed: "id", view: (text: "x")',{type:'keyed',key:'id',view:{type:'text',text:'x'}},true],
    ['keyed: 0, view: (text: "x")',{type:'keyed',key:0,view:{type:'text',text:'x'}},true],
    ['keyed: "", view: (text: "x")',{type:'keyed',key:'',view:{type:'text',text:'x'}},false],
    ['keyed: true, view: (text: "x")',{type:'keyed',key:true,view:{type:'text',text:'x'}},false],
    ['keyed: 1.5, view: (text: "x")',{type:'keyed',key:1.5,view:{type:'text',text:'x'}},false],
    ['keyed: 9007199254740992, view: (text: "x")',{type:'keyed',key:9007199254740992,view:{type:'text',text:'x'}},false],
    ['state: 0, key: "", view: {n | text: n}',{type:'state',initial:0,key:'',view:n=>({type:'text',text:n})},true],
    ['state: 0, key: 1, view: {n | text: n}',{type:'state',initial:0,key:1,view:n=>({type:'text',text:n})},false],
    ['styled: (text: "x"), with: ['+Array(33).fill('{padding: 1}').join(',')+']',{type:'styled',view:{type:'text',text:'x'},styles:Array(33).fill({padding:1})},false]
  ];
  for(const [expression,spec,valid] of cases){
    const source=header+'render ('+expression+');';
    for(const target of ['js','php']){
      const result=compiler.compile(source,target,manifest,false,undefined,true);
      assert.equal(result.ok,valid,source+': '+result.message);
      if(valid) assert.equal(result.output,compiler.compile(source,target,manifest).output);
    }
    const {host}=setup();
    if(valid) assert.doesNotThrow(()=>host.render(spec));
    else assert.throws(()=>host.render(spec));
  }
});

test('GUI checked: select options reject duplicate literals and missing literal selection',()=>{
  const header='import "lib/gui.mira";\n';
  const cases=[
    ['"A"','["A", "B"]',true],
    ['"A"','["A", "A"]',false],
    ['"C"','["A", "B"]',false],
    ['"A"','[]',false]
  ];
  for(const [value,options,valid] of cases){
    const source=header+'render (state: "A", view: {n | choose: "Choice", value: '+value+', options: '+options+', update: {old, entered | entered}});';
    for(const target of ['js','php']){
      const result=compiler.compile(source,target,manifest,false,undefined,true);
      assert.equal(result.ok,valid,source+': '+result.message);
      if(valid) assert.equal(result.output,compiler.compile(source,target,manifest).output);
    }
    const {host}=setup();
    const ordinary=compiler.compile(source,'js',manifest);
    assert.equal(ordinary.ok,true,ordinary.message);
    if(valid) assert.doesNotThrow(()=>runInNewContext(ordinary.output,{__miraHost:host}));
    else assert.throws(()=>runInNewContext(ordinary.output,{__miraHost:host}),/select requires/);
  }
  const dynamic=header+'panel: n = grid: n, children: []; render (panel: 7);';
  const compiled=compiler.compile(dynamic,'js',manifest,false,undefined,true);
  assert.equal(compiled.ok,true,compiled.message);
  const {host}=setup();
  assert.throws(()=>runInNewContext(compiled.output,{__miraHost:host}),/grid.columns/);
  assert.equal(compiler.check('grid: n, children: xs = n; result = grid: 7, children: [];').ok,true);
});


test('GUI checked widgets catalog mounts and changes selection without recreating the select',()=>{
  const source=demo('gui-checked-widgets').source;
  for(const target of ['js','php']){
    const compiled=compiler.compile(source,target,manifest,false,undefined,true);
    assert.equal(compiled.ok,true,compiled.message);
    assert.equal(compiled.output,compiler.compile(source,target,manifest).output);
  }
  const {root,host,errors}=setup();
  runInNewContext(compiler.compile(source,'js',manifest,false,undefined,true).output,{__miraHost:host});
  const select=findAll(root,'select')[0];
  assert.equal(select.value,'Chitarra');
  select.value='Basso';
  select.dispatch('change');
  assert.match(root.textContent,/Basso/);
  assert.equal(findAll(root,'select')[0],select);
  assert.deepEqual(errors,[]);
});


test('0.106 grammar-refined GUI colors agree with the legacy checker and renderer',()=>{
  const header='import "lib/gui.mira"; import "lib/gui-typed-styles.mira"; ';
  const samples=[['#abc',true],['#aBcD',true],['#123456',true],['#12345678',true],['transparent',true],['currentColor',true],['red',false],['#12',false],['#12345',false],['#ggg',false],['Transparent',false],['',false]];
  for(const [value,valid] of samples){
    const literal=JSON.stringify(value);
    const source=header+'ink (GUI Color) = '+literal+'; panel (GUI Style) = {background: ink, color: ink, borderColor: ink}; layers (Style Layers) = [panel]; render (styled: (text: "Mira"), with styles: layers);';
    const legacy='import "lib/gui.mira"; render (styled: (text: "Mira"), with: [{color: '+literal+'}]);';
    assert.equal(compiler.check(legacy,manifest).ok,valid,value);
    const checked=compiler.compile(source,'js',manifest,false,null,true,true);
    assert.equal(checked.ok,valid,value+': '+checked.message);
    const {host,root}=setup();
    if(valid){
      runInNewContext(checked.output,{__miraHost:host});
      const panel=findAll(root,'p').find(n=>n.style.getPropertyValue('color')===value);
      assert.ok(panel,'rendered color '+value);
      assert.equal(panel.style.getPropertyValue('background-color'),value);
      assert.equal(panel.style.getPropertyValue('border-color'),value);
    }else assert.throws(()=>host.render({type:'styled',view:{type:'text',text:'Mira'},styles:[{color:value}]}),/Invalid style value/);
  }
});


test('0.108 typed style layers specialize through native literal aliases',()=>{
  const source='import "lib/gui.mira"; import "lib/gui-typed-styles.mira"; ink (GUI Color) = "#234"; px (GUI Pixels) = 12; panel (GUI Style) = {color: ink, padding: px, width: Style Fill, align: Align Center}; layers (Style Layers) = [panel]; view: n (Number) = column: [(styled: (text: n), with styles: layers), (button: "Next", update: {old | old + 1})];';
  const checked=compiler.check(source,manifest);
  assert.equal(checked.ok,true,checked.message);
  const {root,document,errors}=setup();
  const sandbox={};
  runInNewContext(read('ui-host.js'),sandbox);
  runInNewContext(read('gui-specialize.js'),sandbox);
  const compiled=sandbox.MiraGuiSpecialize.compile(compiler,source,'view:');
  const app=sandbox.MiraGuiSpecialize.mount(compiled,root,0,msg=>errors.push(msg));
  const label=findAll(root,'p')[0],created=document.created;
  assert.equal(label.style.getPropertyValue('color'),'#234');
  assert.equal(label.style.getPropertyValue('padding'),'12px');
  assert.equal(label.style.getPropertyValue('width'),'100%');
  assert.equal(label.style.getPropertyValue('align-items'),'center');
  findButtons(root)[0].click();
  assert.equal(app.getState(),1);
  assert.equal(label.textContent,'1');
  assert.equal(findAll(root,'p')[0],label);
  assert.equal(document.created,created);
  assert.deepEqual(errors,[]);
  assert.throws(()=>sandbox.MiraGuiSpecialize.compile(compiler,source+'computed = append: 1, to: [2];','view:'),/only literal global data/);
});

test('0.108 legacy cardinality and colors are consistent with the typed domain',()=>{
  const base='import "lib/gui.mira"; ';
  for(const target of ['js','php']){
    for(const count of [0,1,32,33]){
      const source=base+'result = styled: (text: "x"), with: ['+Array(count).fill('{color: "#abc"}').join(',')+'];';
      const built=compiler.compile(source,target,manifest,false,null,true);
      assert.equal(built.ok,count<=32,built.message);
      if(built.ok)assert.equal(built.output,compiler.compile(source,target,manifest).output);
    }
    for(const color of ['#fff\n','#abcde','#abcDEF','transparent','currentColor','CurrentColor','é']){
      const source=base+'result = styled: (text: "x"), with: [{color: '+JSON.stringify(color)+'}];';
      const built=compiler.compile(source,target,manifest,false,null,true);
      assert.equal(built.ok,['#abcDEF','transparent','currentColor'].includes(color),color+': '+built.message);
    }
  }
});

test('Cozy controls use the same state and retained nodes in generic, specialized and hybrid rendering',()=>{
  const source=readFileSync(resolve(root,'lib/gui.mira'),'utf8')+`
cozy view: n = column: [
  slider: "Livello", value: (n ~ amount), update: {old, value | update: old, with: {amount: value}},
  toggle: "Attivo", checked: (n ~ enabled), update: {old, value | update: old, with: {enabled: value}},
  tabs: "Sezione", value: (n ~ tab), options: ["Uno", "Due"], update: {old, value | update: old, with: {tab: value}},
  stepper: "Numero", value: (n ~ count), update: {old, value | update: old, with: {count: value}},
  led: (n ~ tab)
];
`;
  const initial={amount:65,enabled:true,tab:'Uno',count:0};
  const compiled=compiler.compile(source,'js');
  assert.equal(compiled.ok,true,compiled.message);
  const view=runInNewContext(compiled.output+'\ncozy_view',{});
  for(const mode of ['generic','specialized','hybrid']){
    const {root:mount,host,errors,document}=setup(),sandbox={};
    runInNewContext(read('ui-host.js'),sandbox);runInNewContext(read('gui-specialize.js'),sandbox);
    const special=sandbox.MiraGuiSpecialize;
    const plan=special.compileAuto(compiler,source,'cozy view:');
    assert.equal(plan.mode,'specialized',plan.reason);
    const app=mode==='generic'?host.renderState(view,initial):
      mode==='specialized'?special.mountAuto(plan,mount,initial,msg=>errors.push(msg)):
      special.mountHybrid(special.compileHybrid(compiler,source,['cozy view:']),mount,initial,msg=>errors.push(msg));
    const [slider,toggle]=findAll(mount,'input');
    const buttons=findButtons(mount), [one,two,minus,plus]=buttons;
    const indicator=findAll(mount,'span').find(n=>n.className==='mira-ui-led');
    const output=findAll(mount,'output')[0],number=findAll(mount,'strong')[0];
    const created=document.created;
    slider.value='38';slider.dispatch('input');
    toggle.checked=false;toggle.dispatch('change');
    two.click();plus.click();plus.click();minus.click();
    assert.equal(JSON.stringify(app.getState()),JSON.stringify({amount:38,enabled:false,tab:'Due',count:1}),mode);
    assert.equal(output.textContent,'38%');assert.equal(slider.style.getPropertyValue('--pct'),'38%');
    assert.equal(indicator.textContent,'Due');assert.equal(number.textContent,'1');
    assert.equal(one.getAttribute('aria-pressed'),'false');assert.equal(two.getAttribute('aria-pressed'),'true');
    assert.equal(document.created,created,mode+' allocated new DOM nodes');
    slider.value='101';slider.dispatch('input');
    assert.equal(app.getState().amount,38);assert.equal(slider.value,'38');
    assert.equal(errors.length,1);assert.match(errors[0],/slider requires a safe integer/);
    assert.equal(findAll(mount,'input')[0],slider);
    assert.equal(findButtons(mount)[1],two);
    assert.deepEqual(initial,{amount:65,enabled:true,tab:'Uno',count:0});
  }
});
test('Cozy controls reject invalid descriptors before changing the mounted view',()=>{
  const {host,root}=setup();
  host.render({type:'led',text:'Pronto'});
  const old=root.children[0];
  for(const invalid of [
    {type:'slider',value:101},{type:'slider',value:1.5},
    {type:'stepper',value:Infinity},{type:'toggle',checked:1},
    {type:'tabs',value:'x',options:['a','b']},{type:'tabs',value:'a',options:['a','a']}
  ]){
    assert.throws(()=>host.render({type:'state',initial:0,view:()=>({...invalid,label:'X',update:old=>old})}));
    assert.equal(root.children[0],old);
  }
});

test('GUI callback aliases: catalog form mounts, keeps controlled nodes and updates state',()=>{
 const source=demo('gui-checked-callbacks').source;
 const expanded=source.replaceAll('Transition (Lesson State)','(Lesson State) -> Lesson State')
   .replaceAll('Binding (Lesson State, Text)','(Lesson State, Text) -> Lesson State')
   .replaceAll('Binding (Lesson State, Boolean)','(Lesson State, Boolean) -> Lesson State');
 for(const target of ['js','php']){
  const aliased=compiler.compile(source,target,manifest,false,undefined,true);
  const plain=compiler.compile(expanded,target,manifest,false,undefined,true);
  assert.equal(aliased.ok,true,aliased.message);assert.equal(plain.ok,true,plain.message);
  assert.equal(aliased.output,plain.output);
  assert.equal(aliased.output,compiler.compile(source,target,manifest).output);
  for(const bad of [
   source.replace('Binding (Lesson State, Text)','Binding (Lesson State, Number)'),
   source.replace('update: increment','update: rename student'),
   source.replace('update: rename student','update: set paid'),
   source.replace('update: old, with: {hours: (old ~ hours + 1)}','"wrong"')
  ])assert.equal(compiler.compile(bad,target,manifest,false,undefined,true).ok,false,bad);
 }
 const {root,host,errors}=setup();
 const compiled=compiler.compile(source,'js',manifest,false,undefined,true);
 runInNewContext(compiled.output,{__miraHost:host});
 const [input,checkbox]=findAll(root,'input');
 findButtons(root)[0].click();findButtons(root)[0].click();
 assert.match(root.textContent,/4/);
 input.value='Mira';input.dispatch('input');
 checkbox.checked=true;checkbox.dispatch('change');
 assert.match(root.textContent,/Mira/);assert.match(root.textContent,/Pagato/);
 assert.doesNotMatch(root.textContent,/Da pagare/);
 assert.equal(findAll(root,'input')[0],input);assert.equal(findAll(root,'input')[1],checkbox);
 assert.deepEqual(errors,[]);
});

test('GUI explicit View annotations preserve output and state ownership on both targets',()=>{
 const header='import "lib/gui.mira";\n';
 const body='View Factory (S) := (S) -> View (S); wrap (S): :: (View (S)) -> View (S); wrap: child = column: [child]; counter: n (Number) -> View (Number) = wrap: (button: "+1", update: {old | old+1}); factory (View Factory (Number)) = (counter: _); app (View (No State)) = state: 0, view: factory; render app;';
 for(const target of ['js','php']){
  const typed=compiler.compile(header+body,target,manifest,false,undefined,true);
  assert.equal(typed.ok,true,typed.message);
  assert.equal(typed.output,compiler.compile(header+body,target,manifest).output);
  for(const bad of [
   'fake (View (Number)) = {type:"button", label:"forged"};',
   'root (View (No State)) = button: "bad", update: {old | old}; render root;',
   'child: n (Number) -> View (Number) = button: "bad", update: {old | old+1}; render (child: 0);',
   'child: n (Text) -> View (Text) = text: n; render (state: 0, view: (child: _));',
   'fake (View (Number)) = validate: ({type:"text",text:"fake"}), as: (View (Number)), then: {v | v}, else: {e | text: e};'
  ])assert.equal(compiler.compile(header+bad,target,manifest,false,undefined,true).ok,false,bad);
 }
 const {root,host,errors}=setup();
 const compiled=compiler.compile(header+body,'js',manifest,false,undefined,true);
 runInNewContext(compiled.output,{__miraHost:host});
 const button=findButtons(root)[0];assert.ok(button);button.click();
 assert.equal(findButtons(root)[0],button);assert.deepEqual(errors,[]);
 // A source annotation is not a trust grant for a modified GUI library.
 const tampered=readFileSync(resolve(site,'../../lib/gui.mira'),'utf8').replace('type: "column"','type: "forged"');
 assert.equal(compiler.compile(header+body,'js',manifest,false,JSON.stringify({'lib/gui.mira':tampered}),true).ok,false);
});

// Native slots are opt-in and static. Names are checked before mounting.
test('native slot composition uses only explicit host capabilities',()=>{
 const registry={};
 const {root,host,document}=setup(registry);
 let created=0;registry.editor=()=>{created++;return document.createElement('editor');};
 registry.inspector=()=>document.createElement('aside');
 const slot=name=>({type:'native',slot:name});
 host.render({type:'row',children:[slot('editor'),slot('inspector')]});
 const layout=root.children[0];
 assert.equal(layout.children[0].tagName,'editor');assert.equal(layout.children[1].tagName,'aside');
 assert.equal(created,1);
 assert.throws(()=>host.render({type:'row',children:[slot('editor'),slot('unknown')]}),/Unknown native slot/);
 assert.throws(()=>host.render({type:'row',children:[slot('editor'),slot('editor')]}),/Duplicate native slot/);
 assert.throws(()=>host.render({type:'state',initial:0,view:()=>slot('editor')}),/static layout/);
 assert.equal(root.children[0],layout);assert.equal(created,1);
 const normal=setup();assert.throws(()=>normal.host.render(slot('editor')),/Unknown native slot/);
});

// Host-driven state updates keep the native button and block disabled clicks,
 // including synthetic events dispatched directly to the listener.
test('button enabled is checked, reconciled and enforced',()=>{
 const {host,root,errors}=setup();let clicks=0;
 const source='import "lib/gui.mira"; factory: available (Boolean) -> View (Boolean) = button: "Run", enabled: available, on click: {| 1};';
 for(const target of ['js','php']){
  assert.equal(compiler.compile(source,target,null,false,null,true).ok,true);
  assert.equal(compiler.compile(source.replace('enabled: available','enabled: "yes"'),target,null,false,null,true).ok,false);
 }
 const control=host.renderState(enabled=>({type:'button',label:'Run',enabled,onClick:()=>clicks++}),false);
 const button=findButtons(root)[0];assert.equal(button.disabled,true);button.click();assert.equal(clicks,0);
 control.dispatch(()=>true);assert.equal(findButtons(root)[0],button);assert.equal(button.disabled,false);button.click();assert.equal(clicks,1);
 control.dispatch(()=>false);assert.equal(findButtons(root)[0],button);button.click();assert.equal(clicks,1);
 assert.throws(()=>host.render({type:'button',label:'bad',enabled:1}),/button.enabled must be boolean/);
 assert.equal(findButtons(root)[0],button);assert.deepEqual(errors,[]);
});

// Disclosure's initial property is mount-only; later state changes keep the
// native open flag and the child identity, even when the panel is closed.
test('checked collapsible keeps child identity and native disclosure state',()=>{
 const source='import "lib/gui.mira"; factory: value (Number) -> View (Number) = collapsible: "Panel", initially open: false, content: (text: value);';
 for(const target of ['js','php']){
  assert.equal(compiler.compile(source,target,null,false,null,true).ok,true);
  assert.equal(compiler.compile(source.replace('initially open: false','initially open: 1'),target,null,false,null,true).ok,false);
 }
 const {host,root}=setup();
 const owner=host.renderState(value=>({type:'collapsible',label:'Panel',initial:false,content:{type:'text',text:value}}),1);
 const panel=root.children[0].children[0],child=panel.children[1];
 assert.equal(panel.tagName,'details');assert.equal(panel.children[0].tagName,'summary');assert.equal(panel.open,false);
 panel.open=true;owner.dispatch(()=>2);assert.equal(panel.open,true);assert.equal(panel.children[1],child);assert.equal(child.textContent,'2');
 panel.open=false;owner.dispatch(()=>3);assert.equal(panel.open,false);assert.equal(panel.children[1],child);assert.equal(child.textContent,'3');
 assert.throws(()=>host.render({type:'collapsible',label:'bad',initial:'true',content:{type:'text',text:'x'}}),/boolean initial/);
 assert.equal(root.children[0].children[0],panel);
});

test('asymmetric spacing layers respect later shorthand and longhand overrides',()=>{
 const {host,root}=setup();
 const view=styles=>({type:'styled',view:{type:'text',text:'x'},styles});
 host.render(view([{padding:12,paddingLeft:4},{padding:8},{paddingTop:2,gap:6,rowGap:3}]));
 let node=root.children[0];assert.equal(node.style.getPropertyValue('padding-left'),'8px');
 assert.equal(node.style.getPropertyValue('padding-top'),'2px');
 assert.equal(node.style.getPropertyValue('row-gap'),'3px');assert.equal(node.style.getPropertyValue('column-gap'),'6px');
});


test('native layout styles compose, remove and reject invalid values',()=>{
  const {host,root,errors}=setup();
  const view={type:'text',text:'panel'};
  const styled=styles=>({type:'styled',view,styles});
  host.render({type:'state',initial:0,view:n=>({type:'column',children:[
    styled(n===0?[{flexBasis:240,alignSelf:'stretch',overflow:'auto',minWidth:0},{flexBasis:180}]:[{flexBasis:'auto'}]),
    {type:'button',label:'next',update:old=>old+1}
  ]})});
  const node=findAll(root,'p')[0];
  assert.equal(node.style.getPropertyValue('flex-basis'),'180px');
  assert.equal(node.style.getPropertyValue('align-self'),'stretch');
  assert.equal(node.style.getPropertyValue('overflow'),'auto');
  findButtons(root)[0].click();
  assert.equal(findAll(root,'p')[0],node);
  assert.equal(node.style.getPropertyValue('flex-basis'),'auto');
  assert.equal(node.style.getPropertyValue('align-self'),'');
  assert.equal(node.style.getPropertyValue('overflow'),'');
  for(const style of [{flexBasis:-1},{alignSelf:'fixed'},{overflow:'url(x)'}])
    assert.throws(()=>host.render(styled([style])),/Invalid style value/);
  assert.equal(findAll(root,'p')[0],node);
  assert.deepEqual(errors,[]);
});


test('GUI explicit unmount invalidates root and nested callbacks and supports restoring a snapshot',()=>{
 const commits=[],{host,root,errors}=setup(undefined,next=>commits.push(next));
 let clicks=0,transitions=0,childTransitions=0;
 const view=model=>({type:'column',children:[
  {type:'text',text:model.count},
  {type:'button',label:'Next',update:old=>{transitions++;return {count:old.count+1};}},
  {type:'button',label:'Action',onClick:()=>clicks++},
  {type:'state',initial:0,view:n=>({type:'column',children:[
   {type:'text',text:n},
   {type:'button',label:'Child',update:old=>{childTransitions++;return old+1;}}
  ]})}
 ]});
 assert.equal(host.unmount(),false);
 const first=host.renderState(view,{count:0});
 const [next,action,child]=findButtons(root);
 next.click();action.click();child.click();
 assert.deepEqual(first.getState(),{count:1});
 assert.deepEqual(findAll(root,'p').map(n=>n.textContent),['1','1']);
 assert.equal(first.isActive(),true);
 const snapshot=first.getState();
 assert.equal(host.unmount(),true);
 assert.equal(root.children.length,0);
 assert.equal(first.isActive(),false);
 assert.equal(host.unmount(),false);
 next.click();action.click();child.click();
 assert.equal(first.dispatch(()=>{transitions++;return {count:999};}),false);
 assert.deepEqual([transitions,clicks,childTransitions],[1,1,1]);
 assert.equal(commits.length,1);
 const second=host.renderState(view,snapshot);
 assert.equal(second.isActive(),true);
 assert.deepEqual(findAll(root,'p').map(n=>n.textContent),['1','0'],'nested local state is deliberately not restored by a root snapshot');
 assert.notEqual(findButtons(root)[0],next);
 next.click();action.click();child.click();
 assert.deepEqual(second.getState(),{count:1});
 findButtons(root)[0].click();
 assert.deepEqual(second.getState(),{count:2});
 assert.equal(commits.length,2);
 assert.deepEqual(errors,[]);
});

test('GUI unmount invalidates hybrid and stateless views without erasing another host replacement',()=>{
 const {host,root,document,errors}=setup();
 let clicks=0;
 const view=n=>({type:'column',children:[
  {type:'text',text:n},
  {type:'button',label:'Next',update:old=>old+1}
 ]});
 const hybrid=host.renderHybrid([{view}],0,()=>{},()=>{});
 const stale=findButtons(root)[0];
 stale.click();assert.equal(hybrid.getState(),1);
 assert.equal(host.unmount(),true);
 stale.click();assert.equal(hybrid.getState(),1);assert.equal(root.children.length,0);
 host.render({type:'button',label:'Old',onClick:()=>clicks++});
 const old=findButtons(root)[0];
 const context={};runInNewContext(read('ui-host.js'),context);
 const other=context.MiraUiHost.createUiHost(document,root);
 other.render({type:'text',text:'New owner'});
 assert.equal(host.unmount(),true);
 assert.equal(root.textContent,'New owner');
 old.click();assert.equal(clicks,0);
 assert.equal(other.unmount(),true);
 assert.equal(root.children.length,0);
 assert.deepEqual(errors,[]);
});
