<?php
declare(strict_types=1);
[$script,$program,$host,$kind,$raw,$iterations,$warmups]=$argv;
if($kind==='legacy')$GLOBALS['__miraHost']=require $host;
if($kind==='native') $p=require $program;
else { require $program; $p=$__miraModule_v_417070202F20726573756C74; }
$inputs=json_decode($raw,true,512,JSON_THROW_ON_ERROR);
$values=array_map($p['run'],$inputs);
$bad=hex2bin('eda080');
if($p['valid']($bad)!==false)throw new RuntimeException('Invalid scalar accepted');
try{$p['bytes']($bad);throw new RuntimeException('Invalid scalar accepted');}catch(InvalidArgumentException $e){}
try{$p['join']([$bad],'');throw new RuntimeException('Invalid scalar accepted');}catch(InvalidArgumentException $e){}
try{$p['join']([1=>'a'],'');throw new RuntimeException('Invalid list accepted');}catch(InvalidArgumentException $e){}
foreach([null,42,hex2bin('edb080')] as $invalid){
  if($p['valid']($invalid)!==false)throw new RuntimeException('Invalid scalar accepted');
  try{$p['bytes']($invalid);throw new RuntimeException('Invalid scalar accepted');}catch(InvalidArgumentException $e){}
}
try{$p['join']([],42);throw new RuntimeException('Invalid separator accepted');}catch(InvalidArgumentException $e){}
try{$p['run']($bad);throw new RuntimeException('Invalid run accepted');}catch(InvalidArgumentException $e){}
if($p['run'](str_repeat('é',33))['fits']!==false||$p['run'](str_repeat('é',32))['fits']!==true)throw new RuntimeException('Budget mismatch');
$fn=$p['run'];
for($sample=0;$sample<=(int)$warmups;$sample++){
  $sum=0;$start=hrtime(true);
  for($i=0;$i<(int)$iterations;$i++)$sum+=$fn($inputs[$i%count($inputs)])['bytes'];
  $ns=(hrtime(true)-$start)/(int)$iterations;
}
echo json_encode(['values'=>$values,'checksum'=>$sum,'ns'=>$ns,'version'=>PHP_VERSION],JSON_THROW_ON_ERROR);
