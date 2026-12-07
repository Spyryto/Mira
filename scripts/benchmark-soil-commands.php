<?php
declare(strict_types=1);
$program=require $argv[1];
$kind=$argv[2];$mode=$argv[3];$iterations=(int)$argv[4];
$unwrap=static fn($raw)=>str_starts_with($kind,'packed')?$raw['value']:$raw;
$build=$program['build'];
$reply=['hours'=>2,'total'=>60];
$command=$unwrap($build(2));
if($command['effect']!=['service'=>'quote','id'=>1,'reply'=>'quote reply','payload'=>['hours'=>2]]||
   $command['succeeded']($reply)!=61||$command['failed']('offline')!=1)
    throw new RuntimeException('Unexpected command result');
$run=static function()use($mode,$build,$unwrap,$iterations,$command,$reply){
    $checksum=0;$ring=[];$start=hrtime(true);
    if($mode==='callbacksOnly'){
        for($n=0;$n<$iterations;$n++)$checksum+=$command['succeeded']($reply)+$command['failed']('offline');
    }else{
        for($n=0;$n<$iterations;$n++){
            $hours=$n%2+1;$raw=$build($hours);$ring[$n%64]=$raw;$c=$unwrap($raw);
            $checksum+=$c['succeeded'](['hours'=>$hours,'total'=>60])+$c['failed']('offline');
        }
    }
    $ns=(hrtime(true)-$start)/$iterations;
    if($checksum!=$iterations*62)throw new RuntimeException('Wrong checksum');
    if($mode!=='callbacksOnly'&&$unwrap($ring[($iterations-1)%64])['effect']['payload']['hours']!=2)
        throw new RuntimeException('Wrong descriptor');
    return $ns;
};
$run();$run();
echo json_encode(['version'=>PHP_VERSION,'ns'=>$run()],JSON_THROW_ON_ERROR);
