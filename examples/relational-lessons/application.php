<?php
declare(strict_types=1);

// Shared application boundary, independent of CLI or HTTP.
function lessonCommand(array $contract, string $path, string $command, array $arguments): array {
    if (!Mira\RpcTable\accepts($contract,$command,$arguments)) throw new InvalidArgumentException('invalid command');
    $write = $contract['commands'][$command]['columns'] === 0;
    $db = new PDO('sqlite:' . $path, null, null, [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    $db->exec('PRAGMA foreign_keys = ON');
    $db->exec('PRAGMA busy_timeout = 3000');
    $db->exec(file_get_contents(__DIR__ . '/schema.sql'));
    $GLOBALS['__miraHost'] = Mira\Database\statements($db, [
        'add_student'=>['mode'=>'execute','arity'=>2,'sql'=>'INSERT INTO students(code,name) VALUES (?,?)'],
        'add_lesson'=>['mode'=>'execute','arity'=>3,'sql'=>'INSERT INTO lessons(code,student_code,minutes) VALUES (?,?,?)'],
        'pay_lesson'=>['mode'=>'execute','arity'=>1,'sql'=>'UPDATE lessons SET paid=1 WHERE code=?'],
        'remove_lesson'=>['mode'=>'execute','arity'=>1,'sql'=>'DELETE FROM lessons WHERE code=?'],
        'remove_student'=>['mode'=>'execute','arity'=>1,'sql'=>'DELETE FROM students WHERE code=?'],
        'students'=>['mode'=>'query','arity'=>0,'sql'=>'SELECT code,name FROM students ORDER BY code'],
        'lessons'=>['mode'=>'query','arity'=>0,'sql'=>'SELECT l.code,s.name,CAST(l.minutes AS TEXT),CAST(l.paid AS TEXT) FROM lessons l JOIN students s ON s.code=l.student_code ORDER BY l.code'],
        'totals'=>['mode'=>'query','arity'=>0,'sql'=>'SELECT s.code,s.name,CAST(COUNT(l.code) AS TEXT),CAST(COALESCE(SUM(l.minutes),0) AS TEXT),CAST(COALESCE(SUM(CASE WHEN l.paid=0 THEN l.minutes ELSE 0 END),0) AS TEXT) FROM students s LEFT JOIN lessons l ON l.student_code=s.code GROUP BY s.code,s.name ORDER BY s.code']
    ]);
    global $__miraModule_v_417070202F20726573756C74;
    $app = $__miraModule_v_417070202F20726573756C74;
    if ($write) $db->exec('BEGIN IMMEDIATE');
    try {
        $result = Mira\RpcTable\invoke($contract,$app,$command,$arguments);
        $ok = $result['tag'] === 'Ok';
        // Result errors are data, not exceptions: they too cause rollback.
        if ($write) $db->exec($ok ? 'COMMIT' : 'ROLLBACK');
    } catch (Throwable $e) {
        if ($write) $db->exec('ROLLBACK');
        throw $e;
    }
    return $result;
}
