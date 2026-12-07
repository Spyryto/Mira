<?php
declare(strict_types=1);
// Generated bundle entry. Only public/ is served.
require __DIR__ . '/../private/Rpc.php';
require __DIR__ . '/../private/SQLiteTable.php';
require __DIR__ . '/../private/program.php';

function miraTableRpc(mixed $params): array {
    $contract = Mira\RpcTable\contract(__DIR__ . '/../private/rpc-table-contract.json');
    if (!is_array($params) || count($params) !== 2 ||
        !array_key_exists('action',$params) || !array_key_exists('arguments',$params) ||
        !Mira\RpcTable\accepts($contract,$params['action'],$params['arguments']))
        throw new Mira\Rpc\Fault(400,'invalid_parameters');
    $config = Mira\SQLiteTable\config();
    return Mira\SQLiteTable\execute($config,$contract,__DIR__ . '/../private/'.$config['database'],$params['action'],$params['arguments']);
}
Mira\Rpc\serve(require __DIR__ . '/../private/rpc-methods.php');
