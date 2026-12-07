<?php
declare(strict_types=1);
require __DIR__ . '/../../lib/database/database-host.php';
require __DIR__ . '/application.php';
require __DIR__ . '/../../runtime/php/RpcTable.php';
try {
    $command = $argv[3] ?? '';
    $arguments = array_slice($argv,4);
    $program = realpath($argv[1] ?? '');
    if ($program === false || !is_file($program)) throw new RuntimeException('missing program');
    $contract = Mira\RpcTable\contract(dirname($program) . '/rpc-table-contract.json');
    if (!Mira\RpcTable\accepts($contract,$command,$arguments)) {
        fwrite(STDERR, "Usage: php run.php program.php private.sqlite <student|lesson|enroll|pay|remove-lesson|remove-student|students|lessons|totals> [args...]\n");
        exit(2);
    }
    require $program;
    $result = lessonCommand($contract,$argv[2],$command,$arguments);
    echo json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE), PHP_EOL;
    exit($result['tag'] === 'Ok' ? 0 : 1);
} catch (Throwable $e) { fwrite(STDERR, "Database example setup or execution failed\n"); exit(2); }
