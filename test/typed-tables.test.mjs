import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compile,execute} from '../scripts/knowledge-runner.mjs';

const library=readFileSync('lib/table/table.mira','utf8');
const example=readFileSync('examples/typed-tables/lessons.mira','utf8');
const source=library+'\n'+example+'\n';
function run(program,name){
  const js=execute(program,'js',name+'-js').value;
  const php=execute(program,'php',name+'-php').value;
  assert.deepEqual(php,js);
  return js;
}
test('typed tables: checked projection and grouped relation on JS/PHP',()=>{
  assert.deepEqual(run(source,'table-hours'),[
    {name:'Ada',hours:5},{name:'Bruno',hours:1},{name:'Carla',hours:0}
  ]);
});
test('typed tables: preserves duplicates, order, empty buckets and input',()=>{
  const program=source.replace(/result = collect:[\s\S]*$/, `
    empty (Table (Student)) = [];
    duplicate (Student) = {id:"a", name:"Ada"};
    twice (Table (Student)) = append: duplicate, to: students;
    result = {related: related, billable: billable, original: lessons,
      repeated: (relate rows: twice, by: (student key: _), using: lesson lookup),
      empty: (relate rows: empty, by: (student key: _), using: lesson lookup)};
  `);
  const value=run(program,'table-buckets');
  assert.deepEqual(value.related.map(x=>x.matches.map(l=>l.id)),[['l1','l3'],['l2'],[]]);
  assert.deepEqual(value.billable.map(x=>x.id),['l1','l3']);
  assert.deepEqual(value.original.map(x=>x.id),['l1','l2','l3']);
  assert.deepEqual(value.repeated.map(x=>x.row.id),['a','b','c','a']);
  assert.deepEqual(value.empty,[]);
});
test('typed tables: incompatible row, predicate, field and nominal lookup keys are rejected',()=>{
  const cases=[
    ['row','bad (Table (Lesson)) = [{id:"x",student:"a",hours:"two"}];'],
    ['predicate','bad = select: lessons, if: {l (Lesson) | l ~ hours};'],
    ['field','bad = collect: lessons, with: {l (Lesson) | l ~ price};'],
    ['key','wrong (Lesson Id) = "a"; bad = wrong >> lesson lookup;'],
    ['relation','wrong key: s (Student) -> Lesson Id = "a"; bad = relate rows: students, by: (wrong key: _), using: lesson lookup;']
  ];
  for(const target of ['js','php'])for(const [name,bad] of cases){
    const checked=compile(source+bad,target,'table-bad-'+name+'-'+target);
    assert.notEqual(checked.status,0,name);
    assert.match(checked.stderr,/Type check:/);
  }
});
