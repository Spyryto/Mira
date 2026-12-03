// The static renderer owns the HTML structure; host adapters own text operations.
export const docStaticManifest=JSON.stringify({
 selectors:['doc join:','doc escape:'],
 types:{
  'doc join:':{parameters:[{list:'Text'}],result:'Text'},
  'doc escape:':{parameters:['Text'],result:'Text'}
 }
});
export const docStaticHost=Object.freeze({
 'doc join:':parts=>parts.join(''),
 'doc escape:':value=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
});
export const docStaticPhpHost=String.raw`$GLOBALS["__miraHost"]=[
 "doc join:"=>static fn(array $parts):string=>implode("",$parts),
 "doc escape:"=>static fn(string $value):string=>strtr($value,["&"=>"&amp;","<"=>"&lt;",">"=>"&gt;",'"'=>"&quot;","'"=>"&#39;"])
];`;
