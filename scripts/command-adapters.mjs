// Build-time selection only. The catalog is trusted host configuration,
// not something that application code may extend or authorize.
export function selectCommandAdapters(requirements,catalog,legacy=[]){
  if(requirements?.version!==1||requirements.scope!=='retained-generated-command-constructors'||
     !Array.isArray(requirements.required)||!Array.isArray(legacy))
    throw Error('Expected command requirements and explicit legacy capabilities');
  const capabilities=[...new Set([...requirements.required,...legacy])].sort();
  const files=new Set();
  for(const name of capabilities){
    if(typeof name!=='string'||!Object.hasOwn(catalog,name)||!Array.isArray(catalog[name]))
      throw Error('No authorized adapter for '+name);
    for(const file of catalog[name]){
      if(typeof file!=='string'||!file)throw Error('Invalid adapter file for '+name);
      files.add(file);
    }
  }
  return {version:1,capabilities,files:[...files].sort()};
}
