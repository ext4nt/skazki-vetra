<?php

/**
 * Runs Runware tasks with the botik project's API key (never printed).
 *
 *   php tools/runware.php jobs.json
 *
 * jobs.json: [{"out": "art/raw/rika_blush_klein.png", "model": "runware:400@2",
 *   "prompt": "...", "refs": ["art/refs/rika.png"], "width": 832, "height": 1248,
 *   "params": {...}}, {"out": "...png", "removeBackground": "art/raw/x.png", "model": "runware:112@5"}]
 * Paths are relative to this project. Runs all jobs in parallel; appends costs to art/costs.csv.
 */

define('BOTIK', getenv('BOTIK_PATH') ?: getenv('HOME').'/Herd/botik');
const ROOT = __DIR__.'/..';

require BOTIK.'/vendor/autoload.php';
$app = require BOTIK.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use Illuminate\Http\Client\Pool;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

$jobs = json_decode(file_get_contents($argv[1]), true, flags: JSON_THROW_ON_ERROR);
$key = config('services.runware.api_key') ?: exit("No Runware key\n");

$dataUri = function (string $path): string {
    $file = ROOT.'/'.$path;
    $mime = mime_content_type($file);

    return "data:{$mime};base64,".base64_encode(file_get_contents($file));
};

$tasks = [];
foreach ($jobs as $i => $job) {
    $format = strtoupper(pathinfo($job['out'], PATHINFO_EXTENSION)) === 'PNG' ? 'PNG' : 'WEBP';
    if (isset($job['removeBackground'])) {
        $task = [
            'taskType' => 'removeBackground',
            'taskUUID' => (string) Str::uuid(),
            'model' => $job['model'] ?? 'runware:112@5',
            'inputs' => ['image' => $dataUri($job['removeBackground'])],
            'outputType' => 'base64Data',
            'outputFormat' => $format,
            'includeCost' => true,
        ];
    } else {
        $task = [
            'taskType' => 'imageInference',
            'taskUUID' => (string) Str::uuid(),
            'model' => $job['model'],
            'positivePrompt' => $job['prompt'],
            'numberResults' => 1,
            'outputType' => 'base64Data',
            'outputFormat' => $format,
            'includeCost' => true,
        ];
        if (isset($job['width'])) {
            $task['width'] = $job['width'];
            $task['height'] = $job['height'];
        }
        if (! empty($job['refs'])) {
            $task['inputs'] = ['referenceImages' => array_map($dataUri, $job['refs'])];
        }
    }
    $tasks[$i] = array_replace_recursive($task, $job['params'] ?? []);
}

$started = microtime(true);
$responses = Http::pool(fn (Pool $pool) => collect($tasks)->map(
    fn ($task, $i) => $pool->as((string) $i)->timeout(300)->withToken($key)->post('https://api.runware.ai/v1', [$task])
)->all());

$total = 0;
foreach ($tasks as $i => $task) {
    $job = $jobs[$i];
    $response = $responses[(string) $i];
    if (! $response instanceof Illuminate\Http\Client\Response) {
        echo "FAIL {$job['out']}: ".$response->getMessage()."\n";

        continue;
    }
    $data = collect($response->json('data') ?? [])->firstWhere('taskUUID', $task['taskUUID']);
    $b64 = $data['imageBase64Data'] ?? null;
    if (! $b64) {
        echo "FAIL {$job['out']}: ".json_encode($response->json('errors'), JSON_UNESCAPED_UNICODE)."\n";

        continue;
    }
    $out = ROOT.'/'.$job['out'];
    @mkdir(dirname($out), 0777, true);
    file_put_contents($out, base64_decode($b64));
    $cost = (float) ($data['cost'] ?? 0);
    $total += $cost;
    file_put_contents(ROOT.'/art/costs.csv', date('c').",{$task['model']},{$job['out']},{$cost}\n", FILE_APPEND);
    printf("ok   %s  %s  $%.4f\n", $job['out'], $task['model'], $cost);
}
printf("total $%.4f in %.0fs\n", $total, microtime(true) - $started);
