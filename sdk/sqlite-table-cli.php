<?php
declare(strict_types=1);
require __DIR__ . '/SQLiteTable.php';
try {
    $contract = Mira\RpcTable\contract(__DIR__ . '/rpc-table-contract.json');
    $config = Mira\SQLiteTable\config();
    $command = $argv[2] ?? '';
    $arguments = array_slice($argv,3);
    if (!isset($argv[1]) || !Mira\RpcTable\accepts($contract,$command,$arguments)) {
        fwrite(STDERR,"Usage: php run.php private.sqlite <".implode('|',array_keys($contract['commands']))."> [args...]\n");
        exit(2);
    }
    require __DIR__ . '/program.php';
    $result = Mira\SQLiteTable\execute($config,$contract,$argv[1],$command,$arguments);
    echo json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE), PHP_EOL;
    exit($result['tag'] === 'Ok' ? 0 : 1);
} catch (Throwable $e) { fwrite(STDERR,"Database setup or execution failed\n"); exit(2); }
