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
require $config['hostPath'];
$binding=$config['decoder'];
$hosts=['interpreted'=>\Mira\Json\host($binding),'specialized'=>\Mira\Json\host($binding,require $config['bundlePath'])];
$codecScenarios=[];
foreach($config['codecWorkloads'] as $s){
    $times=['interpreted'=>[], 'specialized'=>[]];
    $call=static function($host)use($binding,$s){
        $decode=$host[$binding['fallibleCapability']];
        $encode=$host[$binding['fallibleEncoderCapability']];
        if($s['mode']==='decode')return $decode($s['value']);
        $encoded=$encode($s['value']);
        if($s['mode']==='encode'||$encoded['error']!=='')return $encoded;
        return $decode($encoded['values'][0]);
    };
    $expected=$s['expected']===null?['values'=>[],'error'=>'invalid_json_data']:['values'=>[$s['expected']],'error'=>''];
    foreach($hosts as $h)if($call($h)!=$expected)throw new RuntimeException('Invalid codec result');
    for($i=0;$i<$config['warmups']+$config['samples'];$i++){
        $order=$i%2?array_reverse(array_keys($hosts)):array_keys($hosts);
        foreach($order as $kind){
            $h=$hosts[$kind];$start=hrtime(true);$checksum=0;
            for($n=0;$n<$s['iterations'];$n++)$checksum+=(int)($call($h)['error']==='');
            $ns=(hrtime(true)-$start)/$s['iterations'];
            if($checksum!==($s['expected']===null?0:$s['iterations']))throw new RuntimeException('Wrong codec checksum');
            if($i>=$config['warmups'])$times[$kind][]=$ns;
        }
    }
    foreach($times as $kind=>$values){
        $sorted=$values;sort($sorted,SORT_NUMERIC);
        $codecScenarios[$s['id']][$kind]=['medianNs'=>(int)round($sorted[intdiv(count($sorted),2)]),'samplesNs'=>$values];
    }
}
echo json_encode(['version'=>PHP_VERSION,'scenarios'=>$scenarios,'codecScenarios'=>$codecScenarios],JSON_THROW_ON_ERROR);
