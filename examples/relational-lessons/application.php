<?php
declare(strict_types=1);

// Shared application boundary, independent of CLI or HTTP.
function lessonCommands(): array {
    return [
        'student'=>['addStudent',2,true], 'lesson'=>['addLesson',3,true],
        'enroll'=>['enroll',4,true], 'pay'=>['pay',1,true],
        'remove-lesson'=>['removeLesson',1,true], 'remove-student'=>['removeStudent',1,true],
        'students'=>['students',0,false], 'lessons'=>['lessons',0,false],
        'totals'=>['totals',0,false]
    ];
}

function validLessonCommand(mixed $command, mixed $arguments): bool {
    $commands = lessonCommands();
    if (!is_string($command) || !isset($commands[$command]) ||
        !is_array($arguments) || !array_is_list($arguments) ||
        count($arguments) !== $commands[$command][1]) return false;
    foreach ($arguments as $argument)
        if (!is_string($argument) || strlen($argument) > 262144 || preg_match('//u', $argument) !== 1) return false;
    return true;
}

function lessonCommand(string $path, string $command, array $arguments): array {
    if (!validLessonCommand($command,$arguments)) throw new InvalidArgumentException('invalid command');
    [$selector,, $write] = lessonCommands()[$command];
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
        $result = $app[$selector](...$arguments);
        $ok = $result['tag'] === 'Ok';
        // Result errors are data, not exceptions: they too cause rollback.
        if ($write) $db->exec($ok ? 'COMMIT' : 'ROLLBACK');
    } catch (Throwable $e) {
        if ($write) $db->exec('ROLLBACK');
        throw $e;
    }
    return $ok ? $result : ['tag'=>'Err','code'=>$app['errorCode']($result['value'])];
}
