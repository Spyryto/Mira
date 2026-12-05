<?php
declare(strict_types=1);
require $argv[1];
$specialized = require $argv[2];
$config = json_decode(file_get_contents($argv[3]),true,512,JSON_THROW_ON_ERROR);
$schema = $config['schema'];
$functions = [
    'interpreted' => static fn($value) => \Mira\TypedData\matchesType($value,$schema),
    'specialized' => $specialized
];
$scenarios = [];
foreach ($config['workloads'] as $s) {
    $times = ['interpreted'=>[], 'specialized'=>[]];
    $value = $s['value'];
    $iterations = $s['iterations'];
    foreach ($functions as $fn) if ($fn($value) !== $s['expected']) throw new RuntimeException('Invalid validator result');
    for ($i=0; $i<$config['warmups']+$config['samples']; $i++) {
        $order = $i%2 ? array_reverse(array_keys($functions)) : array_keys($functions);
        foreach ($order as $kind) {
            $fn = $functions[$kind];
            $start = hrtime(true);
            $checksum = 0;
            for ($n=0; $n<$iterations; $n++) $checksum += (int)$fn($value);
            $ns = (hrtime(true)-$start)/$iterations;
            if ($checksum !== ($s['expected']?$iterations:0)) throw new RuntimeException('Wrong checksum');
            if ($i >= $config['warmups']) $times[$kind][] = $ns;
        }
    }
    foreach ($times as $kind=>$values) {
        $sorted=$values; sort($sorted,SORT_NUMERIC);
        $scenarios[$s['id']][$kind]=['medianNs'=>(int)round($sorted[intdiv(count($sorted),2)]),'samplesNs'=>$values];
    }
}
echo json_encode(['version'=>PHP_VERSION,'scenarios'=>$scenarios],JSON_THROW_ON_ERROR);
