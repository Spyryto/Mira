<?php
declare(strict_types=1);
namespace Mira\SQLiteTable;

require_once __DIR__ . '/database-host.php';
require_once __DIR__ . '/RpcTable.php';

// Trusted build-generated configuration. Neither schema, path nor SQL
// comes from the remote caller. PHP owns the connection and transaction.
function config(): array {
    $data = json_decode(file_get_contents(__DIR__ . '/sqlite-table.json'), true, 32, JSON_THROW_ON_ERROR);
    if (($data['version'] ?? null) !== 1 || !is_array($data['statements'] ?? null) ||
        !is_string($data['database'] ?? null) ||
        !preg_match('/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}\.sqlite$/D', $data['database']))
        throw new \RuntimeException('Invalid SQLite table configuration');
    return $data;
}

function execute(array $config, array $contract, string $path, string $command, array $arguments): array {
    if (!\Mira\RpcTable\accepts($contract,$command,$arguments))
        throw new \InvalidArgumentException('invalid command');
    $write = $contract['commands'][$command]['columns'] === 0;
    $db = new \PDO('sqlite:' . $path, null, null, [\PDO::ATTR_ERRMODE=>\PDO::ERRMODE_EXCEPTION]);
    $db->exec('PRAGMA foreign_keys = ON');
    $db->exec('PRAGMA busy_timeout = 3000');
    $db->exec(file_get_contents(__DIR__ . '/schema.sql'));
    $previous = $GLOBALS['__miraHost'] ?? null;
    $GLOBALS['__miraHost'] = \Mira\Database\statements($db,$config['statements']);
    global $__miraModule_v_417070202F20726573756C74;
    try {
        // Declared operation mode is not inferred purity. Prevent an
        // incorrectly declared read from modifying SQLite via the provider.
        if (!$write) $db->exec('PRAGMA query_only = ON');
        if ($write) $db->exec('BEGIN IMMEDIATE');
        try {
            $result = \Mira\RpcTable\invoke($contract,$__miraModule_v_417070202F20726573756C74,$command,$arguments);
            if ($write) $db->exec($result['tag'] === 'Ok' ? 'COMMIT' : 'ROLLBACK');
        } catch (\Throwable $error) {
            if ($write) {
                try { $db->exec('ROLLBACK'); }
                catch (\Throwable $rollback) { error_log((string)$rollback); }
            }
            throw $error;
        }
        return $result;
    } finally {
        if ($previous === null) unset($GLOBALS['__miraHost']);
        else $GLOBALS['__miraHost'] = $previous;
    }
}
