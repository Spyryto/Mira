<?php
declare(strict_types=1);
namespace Mira\Json;
require_once __DIR__ . '/../../runtime/php/TypedData.php';

function host(array $binding, ?array $specialization = null): array {
    $schema = $binding['schema'];
    // Only trusted, build-generated modules may be installed here.
    if ($specialization !== null && (($specialization['schema'] ?? null) !== $schema || !is_callable($specialization['validate'] ?? null)))
        throw new \InvalidArgumentException('JSON validator schema mismatch');
    $validate = $specialization === null ? null : $specialization['validate'];
    $decode = static fn($source) => \Mira\TypedData\decodeJson($source,$schema,$validate);
    $capabilities = [$binding['capability'] => $decode];
    if (isset($binding['fallibleCapability'])) {
        $capabilities[$binding['fallibleCapability']] = static function ($source) use ($decode): array {
            try { return ['values'=>[$decode($source)], 'error'=>'']; }
            catch (\Mira\TypedData\DataFault $error) {
                return ['values'=>[], 'error'=>'invalid_json_data'];
            }
        };
    }
    if (isset($binding['encoderCapability'])) {
        $encode = static fn($value) => \Mira\TypedData\encodeJson($value,$schema,$validate);
        $capabilities[$binding['encoderCapability']] = $encode;
        if (isset($binding['fallibleEncoderCapability'])) {
            $capabilities[$binding['fallibleEncoderCapability']] = static function ($value) use ($encode): array {
                try { return ['values'=>[$encode($value)], 'error'=>'']; }
                catch (\Mira\TypedData\DataFault $error) {
                    return ['values'=>[], 'error'=>'invalid_json_data'];
                }
            };
        }
    }
    return $capabilities;
}
