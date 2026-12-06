<?php
declare(strict_types=1);
require $argv[1];
$GLOBALS['__miraHost'] = ($argv[5] === 'soilExtern' ? [] : (require $argv[2])) + ($argv[5] !== 'legacy'
    ? \Mira\Storage\soilFiles($argv[4]) : \Mira\Storage\files($argv[4]));
require $argv[3];
$p = $__miraModule_v_417070202F20726573756C74;
$scenarios = json_decode($argv[6], true, 512, JSON_THROW_ON_ERROR);
$warmups = (int)$argv[7];
$key = 'lesson';
$invalid = str_repeat('a', 63) . '!';
$out = [];
foreach ($scenarios as $scenario) {
    $id = $scenario['id'];
    $value = $id === 'large' ? str_repeat('é', 32768) : 'Caffè 🎸';
    $count = $scenario['php'];
    for ($sample = 0; $sample <= $warmups; $sample++) {
        $begin = hrtime(true);
        for ($i = 0; $i < $count; $i++) {
            if ($id === 'invalid') {
                $r = $p['read']($invalid);
                if ($r['tag'] !== 'Err' || $r['value']['tag'] !== 'InvalidKey')
                    throw new RuntimeException('Incorrect rejection');
            } elseif ($id === 'invalidText') {
                $r = $p['save']("\xFF", $key);
                if ($r['tag'] !== 'Err' || $r['value']['tag'] !== 'InvalidText')
                    throw new RuntimeException('Incorrect text rejection');
            } else {
                $s = $p['save']($value, $key);
                $r = $p['read']($key);
                $d = $p['remove']($key);
                if ($s['tag'] !== 'Ok' || $s['value'] !== true ||
                    $r['tag'] !== 'Ok' || $r['value']['tag'] !== 'Some' || $r['value']['value'] !== $value ||
                    $d['tag'] !== 'Ok' || $d['value'] !== true)
                    throw new RuntimeException('Storage roundtrip failed');
            }
        }
        $ns = (hrtime(true) - $begin) / $count;
        if (count(scandir($argv[4])) !== 2) throw new RuntimeException('Storage leaked files');
    }
    $out[$id] = $ns;
}
echo json_encode($out, JSON_THROW_ON_ERROR);
