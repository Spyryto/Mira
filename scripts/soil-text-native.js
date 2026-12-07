// Handwritten reference for examples/soil-text-extern/App.mira.
// Same operations and validation, without host dispatch or generated wrappers.
const valid = value => typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value);
function text(value) {
  if (!valid(value)) throw new TypeError('Expected valid Unicode Text');
  return value;
}
function bytes(value) { return new TextEncoder().encode(text(value)).length; }
function join(parts, separator) {
  if (!Array.isArray(parts)) throw new TypeError('Expected list of Text');
  const delimiter = text(separator);
  for (const part of parts) text(part);
  return parts.join(delimiter);
}
function points(value) { let n=0; for (const _ of text(value)) n++; return n; }
function run(value) {
  return {
    points: points(value),
    bytes: bytes(value),
    contains: text(value).includes(text('🎸')),
    starts: text(value).startsWith(text('Caffè')),
    ends: text(value).endsWith(text('🎸')),
    chars: Array.from(text(value)),
    joined: join([value,'ok'],'-'),
    fits: valid(value) && bytes(value) <= 64
  };
}
return {run,valid,bytes,join};
