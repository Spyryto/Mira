<?php
declare(strict_types=1);
// Local integration example: no public authentication or multi-user isolation.
require __DIR__ . '/../private/ledger-program.php';
require __DIR__ . '/../private/Rpc.php';
require __DIR__ . '/../private/database-host.php';
require __DIR__ . '/../private/database-program.php';

use Mira\Rpc\Fault;
use function Mira\Rpc\serve;

function databaseValue(array $result): mixed {
    if (($result['tag'] ?? null) !== 'Ok') throw new RuntimeException('database operation failed');
    return $result['value'];
}

function ledgerCommand(mixed $cmd): array {
    global $__miraModule_v_417070202F20726573756C74;
    $access = $__miraModule_v_417070202F20726573756C74;
    $action = is_array($cmd) ? ($cmd['action'] ?? null) : null;
    if (!in_array($action, ['load', 'add', 'hours', 'paid', 'remove'], true)) throw new Fault(400, 'invalid_action');
    if ($action !== 'load' && (!is_int($cmd['revision'] ?? null) || $cmd['revision'] < 0)) throw new Fault(400, 'invalid_revision');
    if ($action === 'add' && (!is_string($cmd['student'] ?? null) || trim($cmd['student']) === '' || strlen($cmd['student']) > 120)) throw new Fault(400, 'invalid_student');
    if (in_array($action, ['hours','paid','remove'], true) && (!is_int($cmd['id'] ?? null) || $cmd['id'] < 1)) throw new Fault(400, 'invalid_id');

    $db = new PDO('sqlite:' . __DIR__ . '/../private/ledger.sqlite', null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $db->exec('PRAGMA busy_timeout = 3000');
    $db->exec('CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY CHECK (id = 1), snapshot TEXT NOT NULL)');
    $GLOBALS['__miraHost'] = Mira\Database\statements($db, [
        'initialize'=>['sql'=>'INSERT OR IGNORE INTO ledger VALUES (1, ?)','mode'=>'execute','arity'=>1],
        'load'=>['sql'=>'SELECT snapshot FROM ledger WHERE id = 1','mode'=>'query','arity'=>0],
        'save'=>['sql'=>'UPDATE ledger SET snapshot = ? WHERE id = 1','mode'=>'execute','arity'=>1]
    ]);
    $db->exec('BEGIN IMMEDIATE');
    try {
        databaseValue($access['initialize'](json_encode(['revision'=>0, 'next id'=>1, 'lessons'=>[]], JSON_THROW_ON_ERROR)));
        $rows = databaseValue($access['load']());
        if (count($rows) !== 1 || count($rows[0]) !== 1) throw new RuntimeException('invalid ledger snapshot');
        $model = json_decode($rows[0][0], true, 32, JSON_THROW_ON_ERROR);
        if ($action !== 'load' && $cmd['revision'] !== $model['revision']) throw new Fault(409, 'revision_conflict');
        if ($action === 'add' && count($model['lessons']) >= 100) throw new Fault(422, 'maximum_lessons');
        if (in_array($action, ['hours','paid','remove'], true)) {
            $item = null;
            foreach ($model['lessons'] as $lesson) if ($lesson['id'] === $cmd['id']) { $item = $lesson; break; }
            if ($item === null) throw new Fault(404, 'unknown_lesson');
            if ($action === 'hours' && $item['hours'] >= 10000) throw new Fault(422, 'maximum_hours');
        }
        $result = $model;
        if ($action !== 'load') {
            $result = apply_command__command($model, $cmd);
            if (databaseValue($access['save'](json_encode($result, JSON_THROW_ON_ERROR))) !== 1)
                throw new RuntimeException('invalid ledger update count');
        }
        $db->exec('COMMIT');
        return $result;
    } catch (Throwable $error) {
        $db->exec('ROLLBACK');
        throw $error;
    }
}

serve(require __DIR__ . '/../private/rpc-methods.php');
