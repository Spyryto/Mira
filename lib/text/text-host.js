(function(){
  'use strict';
  // Scalar Unicode strings only; reject lone UTF-16 surrogates at this boundary.
  const valid = value => typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value);
  function text(value){
    if(!valid(value))
      throw new TypeError('Expected valid Unicode Text');
    return value;
  }
  const host=Object.freeze({
    'native code points':value=>{let n=0;for(const _ of text(value))n++;return n;},
    'native contains:in:':(needle,value)=>text(value).includes(text(needle)),
    'native starts with:in:':(prefix,value)=>text(value).startsWith(text(prefix)),
    'native ends with:in:':(suffix,value)=>text(value).endsWith(text(suffix)),
    'native valid scalar text':valid,
    'native characters':value=>Array.from(text(value)),
    // Length of the initial run of characters in an explicit ASCII set.
    'native ascii span:in:':(value,alphabet)=>{
      const s=text(value),mask=text(alphabet);
      if(/[^\x00-\x7F]/.test(mask))throw new TypeError('Expected ASCII character set');
      let n=0;while(n<s.length&&mask.includes(s[n]))n++;
      return n;
    },
    'native utf8 bytes':value=>new TextEncoder().encode(text(value)).length,
    'native join text:with:':(parts,separator)=>{
      if(!Array.isArray(parts))throw new TypeError('Expected list of Text');
      const delim=text(separator);
      for(const part of parts)text(part);
      return parts.join(delim);
    }
  });
  globalThis.MiraTextHost=host;
})();
