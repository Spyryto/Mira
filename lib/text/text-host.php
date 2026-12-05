<?php
declare(strict_types=1);
// Validate Unicode scalar text at the host boundary, without mbstring.
$valid = static fn($value): bool => is_string($value) && preg_match('//u', $value) === 1;
$text = static function ($value) use ($valid): string {
    if (!$valid($value)) {
        throw new InvalidArgumentException('Expected valid Unicode Text');
    }
    return $value;
};
return [
    'native code points' => static function ($value) use ($text): int {
        $count = preg_match_all('/./us', $text($value));
        if ($count === false) throw new RuntimeException('Unicode count failed');
        return $count;
    },
    'native contains:in:' => static fn($needle, $value): bool => str_contains($text($value), $text($needle)),
    'native starts with:in:' => static fn($prefix, $value): bool => str_starts_with($text($value), $text($prefix)),
    'native ends with:in:' => static fn($suffix, $value): bool => str_ends_with($text($value), $text($suffix)),
    'native valid scalar text' => $valid,
    'native characters' => static fn($value): array => preg_split('//u', $text($value), -1, PREG_SPLIT_NO_EMPTY),
    'native ascii span:in:' => static function ($value, $alphabet) use ($text): int {
        $s = $text($value);
        $mask = $text($alphabet);
        if (preg_match('/[^\x00-\x7F]/', $mask)) throw new InvalidArgumentException('Expected ASCII character set');
        return strspn($s, $mask);
    },
    'native utf8 bytes' => static fn($value): int => strlen($text($value)),
    'native join text:with:' => static function ($parts, $separator) use ($text): string {
        if (!is_array($parts) || !array_is_list($parts)) throw new InvalidArgumentException('Expected list of Text');
        $delimiter = $text($separator);
        foreach ($parts as $part) $text($part);
        return implode($delimiter, $parts);
    },
];
