import test from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticPath,diagnosticRange} from '../studio/ide/diagnostic-location.js';
const files=['App.mira','Music/Intervals.mira','Other/Intervals.mira'].map(path=>({path}));
const logical=path=>path.slice(0,-5).split('/').join(' / ');
test('diagnostic provenance resolves only exact workspace paths and logical keys',()=>{
 assert.equal(diagnosticPath({line:1},'App.mira',files,logical),'App.mira');
 assert.equal(diagnosticPath({file:'Music / Intervals'},'App.mira',files,logical),'Music/Intervals.mira');
 assert.equal(diagnosticPath({file:'Other/Intervals.mira'},'App.mira',files,logical),'Other/Intervals.mira');
 assert.equal(diagnosticPath({file:'Intervals.mira'},'App.mira',files,logical),null);
 assert.equal(diagnosticPath(null,'App.mira',files,logical),null);
});
const rows=[{from:0,length:3},{from:4,length:5}];
const doc={lines:2,line:n=>rows[n-1]};
test('diagnostic ranges preserve real anchors and reject impossible positions',()=>{
 assert.deepEqual(diagnosticRange(doc,{line:2,column:2,endLine:2,endColumn:4}),{from:5,to:7});
 assert.deepEqual(diagnosticRange(doc,{line:1,column:4}),{from:3,to:3});
 assert.equal(diagnosticRange(doc,{line:2,column:7}),null);
 assert.equal(diagnosticRange(doc,{line:0,column:1}),null);
 assert.equal(diagnosticRange(doc,{line:1,column:0}),null);
 assert.deepEqual(diagnosticRange(doc,{line:2,column:2,endLine:1,endColumn:1}),{from:5,to:5});
});
