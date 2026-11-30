import assert from 'node:assert/strict';
import {basicSetup} from 'codemirror';
import {EditorState} from '@codemirror/state';
import {undo,redo,undoDepth,redoDepth} from '@codemirror/commands';
// Check that commands can see the very history field installed by basicSetup.
let state=EditorState.create({doc:'result = 42;',extensions:[basicSetup]});
const target={get state(){return state},dispatch(tr){state=tr.state}};
target.dispatch(state.update({changes:{from:0,insert:'  '},userEvent:'input'}));
assert.equal(state.doc.toString(),'  result = 42;');
assert.equal(undoDepth(state),1);
assert.equal(undo(target),true);
assert.equal(state.doc.toString(),'result = 42;');
assert.equal(redoDepth(state),1);
assert.equal(redo(target),true);
assert.equal(state.doc.toString(),'  result = 42;');
console.log('Verified native CodeMirror history with the basicSetup extension.');
