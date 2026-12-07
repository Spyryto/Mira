<?php
declare(strict_types=1);
// Local demo only. Never serve the private directory.
require __DIR__ . '/../private/Rpc.php';
require __DIR__ . '/../private/RpcTable.php';
require __DIR__ . '/../private/database-host.php';
require __DIR__ . '/../private/application.php';
require __DIR__ . '/../private/program.php';

function lessonsRpc(mixed $params): array {
    $contract = Mira\RpcTable\contract(__DIR__ . '/../private/rpc-table-contract.json');
    if (!is_array($params) || count($params) !== 2 ||
        !array_key_exists('action',$params) || !array_key_exists('arguments',$params) ||
        !Mira\RpcTable\accepts($contract,$params['action'],$params['arguments']))
        throw new Mira\Rpc\Fault(400,'invalid_parameters');
    return lessonCommand($contract,__DIR__ . '/../private/lessons.sqlite',$params['action'],$params['arguments']);
}
Mira\Rpc\serve(require __DIR__ . '/../private/rpc-methods.php');
