import {readLiteralDeclaration} from './rpc-contract.mjs';

const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;
const fail=msg=>{throw Error('SQLite table project: '+msg);};

// SQL is trusted application source, not a user-provided query or a new SQL DSL.
export function compileSQLiteTable(compiler,spec,source){
  if(!exact(spec,'database,statements')||typeof spec.database!=='string'||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}\.sqlite$/.test(spec.database)||
    typeof spec.statements!=='string'||!spec.statements.trim())fail('invalid database configuration');
  const entries=readLiteralDeclaration(compiler,source,'statements');
  if(!Array.isArray(entries)||!entries.length||entries.length>128)fail('expected 1–128 statements');
  const statements=Object.create(null);
  for(const entry of entries){
    if(!exact(entry,'arity,mode,name,sql')||typeof entry.name!=='string'||
      !/^[a-z][a-z0-9_]{0,63}$/.test(entry.name)||Object.hasOwn(statements,entry.name)||
      !['query','execute'].includes(entry.mode)||!Number.isSafeInteger(entry.arity)||
      entry.arity<0||entry.arity>64||typeof entry.sql!=='string'||!entry.sql.trim()||
      entry.sql.length>16384||entry.sql.includes('\0'))fail('invalid or duplicate statement');
    statements[entry.name]={mode:entry.mode,arity:entry.arity,sql:entry.sql};
  }
  return {version:1,database:spec.database,statements};
}
