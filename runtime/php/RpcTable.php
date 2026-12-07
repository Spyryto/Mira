<?php
declare(strict_types=1);
namespace Mira\RpcTable;

// Build-generated private metadata, never selected by a remote request.
function contract(string $path): array {
    $source = file_get_contents($path);
    if ($source === false) throw new \RuntimeException('Missing table contract; assemble the RPC project first');
    $data = json_decode($source, true, 32, JSON_THROW_ON_ERROR);
    if (($data['version'] ?? null) !== 1 || !is_array($data['commands'] ?? null) ||
        !is_array($data['errors'] ?? null)) throw new \RuntimeException('Invalid table contract');
    return $data;
}

function accepts(array $contract, mixed $command, mixed $arguments): bool {
    if (!is_string($command) || !isset($contract['commands'][$command]) ||
        !is_array($arguments) || !array_is_list($arguments) ||
        count($arguments) !== $contract['commands'][$command]['arity']) return false;
    foreach ($arguments as $argument)
        if (!is_string($argument) || strlen($argument) > 262144 || preg_match('//u', $argument) !== 1) return false;
    return true;
}

// The caller decides the transaction boundary. Validate before COMMIT,
// including the application error mapping; do not silently coerce data.
function invoke(array $contract, array $app, string $command, array $arguments): array {
    if (!accepts($contract,$command,$arguments)) throw new \InvalidArgumentException('invalid command');
    $entry = $contract['commands'][$command];
    $handler = $app[$entry['handler']] ?? null;
    if (!is_callable($handler) || !is_callable($app['errorCode'] ?? null))
        throw new \RuntimeException('Missing table handler');
    $result = $handler(...$arguments);
    if (!is_array($result) || count($result) !== 2 || !array_key_exists('value',$result))
        throw new \RuntimeException('Invalid table result');
    if (($result['tag'] ?? null) === 'Err') {
        $code = $app['errorCode']($result['value']);
        if (!in_array($code,$contract['errors'],true)) throw new \RuntimeException('Unknown table error');
        return ['tag'=>'Err','code'=>$code];
    }
    if (($result['tag'] ?? null) !== 'Ok') throw new \RuntimeException('Invalid table result tag');
    $value = $result['value'];
    if ($entry['columns'] === 0) {
        if (!is_int($value) || $value < 0 || $value > 9007199254740991) throw new \RuntimeException('Invalid table count');
    } else {
        if (!is_array($value) || !array_is_list($value)) throw new \RuntimeException('Invalid table rows');
        $keys = [];
        foreach ($value as $row) {
            if (!is_array($row) || !array_is_list($row) || count($row) !== $entry['columns'])
                throw new \RuntimeException('Invalid table row width');
            foreach ($row as $cell)
                if (!is_string($cell) || preg_match('//u',$cell) !== 1) throw new \RuntimeException('Invalid table cell');
            if ($row[0] === '' || isset($keys['key:'.$row[0]])) throw new \RuntimeException('Invalid table key');
            $keys['key:'.$row[0]] = true;
        }
    }
    return $result;
}
