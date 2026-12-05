<?php
declare(strict_types=1);
// Handwritten reference for examples/soil-text-extern/App.mira.
function ref_valid($value): bool { return is_string($value) && preg_match('//u',$value) === 1; }
function ref_text($value): string {
    if (!ref_valid($value)) throw new InvalidArgumentException('Expected valid Unicode Text');
    return $value;
}
function ref_bytes($value): int { return strlen(ref_text($value)); }
function ref_join($parts,$separator): string {
    if (!is_array($parts) || !array_is_list($parts)) throw new InvalidArgumentException('Expected list of Text');
    $delimiter=ref_text($separator);
    foreach ($parts as $part) ref_text($part);
    return implode($delimiter,$parts);
}
function ref_points($value): int {
    $count=preg_match_all('/./us',ref_text($value));
    if ($count===false) throw new RuntimeException('Unicode count failed');
    return $count;
}
function ref_run($value): array {
    return [
        'points'=>ref_points($value),
        'bytes'=>ref_bytes($value),
        'contains'=>str_contains(ref_text($value),ref_text('🎸')),
        'starts'=>str_starts_with(ref_text($value),ref_text('Caffè')),
        'ends'=>str_ends_with(ref_text($value),ref_text('🎸')),
        'chars'=>preg_split('//u',ref_text($value),-1,PREG_SPLIT_NO_EMPTY),
        'joined'=>ref_join([$value,'ok'],'-'),
        'fits'=>ref_valid($value) && ref_bytes($value)<=64
    ];
}
return ['run'=>'ref_run','valid'=>'ref_valid','bytes'=>'ref_bytes','join'=>'ref_join'];
