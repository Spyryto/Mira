<?php
declare(strict_types=1);
namespace Mira\Database;

// Host owns the connection, statement catalog, migrations and transactions.
class DatabaseFault extends \RuntimeException {}

function statements(\PDO $db, array $catalog): array {
    if ($db->getAttribute(\PDO::ATTR_DRIVER_NAME) !== 'sqlite' ||
        $db->getAttribute(\PDO::ATTR_ERRMODE) !== \PDO::ERRMODE_EXCEPTION)
        throw new \InvalidArgumentException('Expected SQLite PDO in exception mode');
    foreach ($catalog as $name => $entry) {
        if (!is_string($name) || !preg_match('/^[a-z][a-z0-9_]{0,63}$/D', $name) ||
            !is_array($entry) || !is_string($entry['sql'] ?? null) || trim($entry['sql']) === '' ||
            !in_array($entry['mode'] ?? null, ['query','execute'], true) ||
            !is_int($entry['arity'] ?? null) || $entry['arity'] < 0 || $entry['arity'] > 64)
            throw new \InvalidArgumentException('Invalid trusted statement catalog');
    }
    $run = static function (string $mode, mixed $name, mixed $params) use ($db, $catalog): \PDOStatement {
        if (!is_string($name) || !isset($catalog[$name]) || $catalog[$name]['mode'] !== $mode)
            throw new DatabaseFault('invalid_statement');
        $entry = $catalog[$name];
        if (!is_array($params) || !array_is_list($params) || count($params) !== $entry['arity'])
            throw new DatabaseFault('invalid_parameters');
        foreach ($params as $param) {
            if (!is_string($param) || strlen($param) > 262144 || preg_match('//u', $param) !== 1)
                throw new DatabaseFault('invalid_parameters');
        }
        $statement = $db->prepare($entry['sql']);
        foreach ($params as $i => $param) $statement->bindValue($i + 1, $param, \PDO::PARAM_STR);
        $statement->execute();
        return $statement;
    };
    $attempt = static function (callable $action): array {
        try { return ['values'=>$action(), 'error'=>'']; }
        catch (DatabaseFault $e) { return ['values'=>[], 'error'=>$e->getMessage()]; }
        catch (\PDOException $e) { return ['values'=>[], 'error'=>'database_failure']; }
    };
    return [
        'sqlite query:with:' => static fn($name,$params) => $attempt(static function () use ($run,$name,$params): array {
            $stmt = $run('query',$name,$params);
            $rows = []; $bytes = 0;
            try {
                while (($row = $stmt->fetch(\PDO::FETCH_NUM)) !== false) {
                    if (count($rows) >= 1000 || count($row) > 64) throw new DatabaseFault('invalid_result');
                    foreach ($row as $cell) {
                        if (!is_string($cell) || preg_match('//u', $cell) !== 1) throw new DatabaseFault('invalid_result');
                        $bytes += strlen($cell);
                        if ($bytes > 1048576) throw new DatabaseFault('invalid_result');
                    }
                    $rows[] = $row;
                }
                return $rows;
            } finally { $stmt->closeCursor(); }
        }),
        'sqlite execute:with:' => static fn($name,$params) => $attempt(static function () use ($run,$name,$params): array {
            $stmt = $run('execute',$name,$params);
            try {
                if ($stmt->columnCount() !== 0) throw new DatabaseFault('invalid_result');
                return [$stmt->rowCount()];
            } finally { $stmt->closeCursor(); }
        })
    ];
}
